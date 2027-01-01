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
