import { makeDataset } from '@panel/dataset';
import { inSession } from '@panel/db/tools';
import { expect, test } from 'vitest';
import { Bench } from './bench.ts';
import { PlaceError } from './places.ts';

const part = (profile: string, name: string): string => `app_profile/${profile}/${name}`;
const clash = {
  [part('clash', 'config')]: '{"b":1.0,"7":{}}',
  [part('clash', 'group_indexes')]: '[0]',
  [part('clash', 'group_config')]: '[]',
};
const stash = {
  [part('stash', 'config')]: '{}',
  [part('stash', 'group_indexes')]: '[]',
  [part('stash', 'group_config')]: '{}',
};

test('the profiles are set and taken away, and are no change that a panel made', async () => {
  await Bench.with(makeDataset(1, 'small'), [], async (bench) => {
    const read = (what: string) =>
      inSession(bench.options, async (session) =>
        (await session.rows(what)).map((row) => Object.values(row).join(' ')),
      );
    const profiles = () => read('SELECT * FROM app_profile ORDER BY format');
    const name = () => read("SELECT value FROM config WHERE item = 'app_name'");

    await bench.setSettings({ ...clash, app_name: 'x' });
    expect(await profiles()).toEqual(['clash {"b":1.0,"7":{}} [0] []']);
    expect(await name()).toEqual(['x']);
    expect(await bench.changes()).toEqual([]);

    await bench.setSettings({ ...clash, ...stash });
    expect(await profiles()).toEqual(['clash {"b":1.0,"7":{}} [0] []', 'stash {} [] {}']);
    await bench.setSettings({ ...stash, [part('stash', 'group_indexes')]: '["a"]' });
    expect(await profiles()).toEqual(['stash {} ["a"] {}']);
    await bench.setSettings({});
    expect([await profiles(), await bench.changes()]).toEqual([[], []]);

    // what a panel does to them is seen, and put back like everything else
    await bench.setSettings(clash);
    await inSession(bench.options, (session) => session.run('DELETE FROM app_profile'));
    expect((await bench.changes()).map(({ table }) => table)).toEqual(['app_profile']);
    await bench.startOver();
    expect(await profiles()).toEqual([]);
    await bench.setSettings(clash);
    expect(await profiles()).toHaveLength(1);
    await bench.startOver();
    expect(await profiles()).toEqual([]);

    await expect(bench.setSettings({ nothing: '1' })).rejects.toThrow(PlaceError);
  });
  // it fills the database four times, which takes long on a busy machine
}, 60_000);

test('the row of a setting is taken away, and comes back as it was', async () => {
  const dataset = makeDataset(1, 'targets');
  let options: Bench['options'] | undefined;
  const stopped = Bench.with(dataset, [], async (bench) => {
    options = bench.options;
    const rows = () => inSession(bench.options, (session) => session.rows('SELECT * FROM config ORDER BY id'));
    const values = async (item: string) =>
      (await rows()).filter((row) => row['item'] === item).map(({ value }) => value);
    const before = await rows();
    const without = before.filter(({ item }) => item !== 'subscribe_log');
    expect(without).toHaveLength(before.length - 1);

    await bench.setSettings({ subscribe_log: null });
    expect(await rows()).toEqual(without);
    expect(await bench.changes()).toEqual([]);
    await bench.setSettings({ subscribe_log: null, app_name: 'x' });
    expect([await values('subscribe_log'), await values('app_name')]).toEqual([[], ['x']]);

    // with the next value, without any, and when everything starts again
    await bench.setSettings({ subscribe_log: '1' });
    expect([await values('subscribe_log'), await bench.changes()]).toEqual([['1'], []]);
    await bench.setSettings({ subscribe_log: null });
    await bench.setSettings({});
    expect(await rows()).toEqual(before);
    await bench.setSettings({ subscribe_log: null });
    await bench.startOver();
    expect(await rows()).toEqual(before);

    // one that cannot be set changes nothing at all
    await expect(bench.setSettings({ subscribe_log: null, nothing: '1' })).rejects.toThrow(PlaceError);
    expect(await rows()).toEqual(before);

    await bench.setSettings({ subscribe_log: null });
    throw new Error('the replay stops here');
  });
  await expect(stopped).rejects.toThrow('the replay stops here');
  // nobody can find the table without its row: the whole database is gone
  const gone = options && inSession(options, (session) => session.rows('SELECT 1'));
  await expect(gone).rejects.toThrow(/ER_BAD_DB_ERROR/);
}, 60_000);
