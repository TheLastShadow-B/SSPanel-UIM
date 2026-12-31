import { expect, test } from 'vitest';
import { newPlaces } from '../new-panel.ts';
import { carryOver, PlaceError, readPlaces, splitSettings, type Place } from './places.ts';

test('the documentation says of the keys that recordings change where they went', () => {
  const places = readPlaces();
  expect(places.get('webAPI')).toEqual({ key: 'PANEL_NODE_API' });
  expect(places.get('webAPIUrl')).toEqual({ key: 'PANEL_NODE_API_URL' });
  expect(places.get('timeZone')).toEqual({ key: 'PANEL_TIME_ZONE' });
  expect(places.get('theme')).toEqual({ missing: 'the new panel has no such setting' });
  expect(places.size).toBe(83);
});

test('a database setting has a place once the documentation gives it a name', () => {
  const table = '## Where each key of the old panel went\n\n| Old key | Where it went | Note |\n| --- | --- | --- |\n';
  const places = readPlaces(
    `${table}| \`appName\` | database setting \`app_name\` | x |\n| \`locale\` | database setting | y |\n`,
  );
  expect(places.get('appName')).toEqual({ setting: 'app_name' });
  expect(places.get('locale')).toEqual({
    missing: 'docs/configuration.md says "database setting": the task that builds it writes there what it is called',
  });
  expect(() => readPlaces('nothing')).toThrow('does not say where');
});

test('values are written as each place reads them', () => {
  const places = new Map<string, Place>([
    ['on', { key: 'PANEL_ON' }],
    ['hosts', { key: 'PANEL_HOSTS' }],
    ['limited', { setting: 'limited' }],
    ['off', { setting: 'off' }],
    ['rate', { setting: 'rate' }],
    ['name', { setting: 'name' }],
    ['ips', { setting: 'ips' }],
    ['gone', { missing: 'it is gone' }],
  ]);
  const values = {
    on: 'false',
    hosts: '["a","b"]',
    limited: 'true',
    off: 'false',
    rate: '3',
    name: '"咖啡 \\"1\\""',
    ips: '["1",""]',
  };
  expect(carryOver(places, values)).toEqual({
    keys: { PANEL_ON: 'false', PANEL_HOSTS: 'a,b' },
    settings: { limited: '1', off: '0', rate: '3', name: '咖啡 "1"', ips: '["1",""]' },
  });
  expect(() => carryOver(places, { gone: 'true' })).toThrow(new PlaceError('gone = true cannot be set: it is gone'));
  expect(() => carryOver(places, { unknown: '1' })).toThrow('does not have this key');
});

test('a profile is a whole row: what a recording does not say is as the panel ships it', () => {
  const { settings } = carryOver(newPlaces(), {
    appName: '"x"',
    // as it was recorded: 1.0 is another number for PHP than 1, and 7 stays behind b
    Clash_Config: '{"b":1.0,"7":{},"a":[]}',
    Clash_Group_Indexes: '[0]',
    Stash_Group_Config: '{}',
  });
  const { config, profiles } = splitSettings(settings);
  expect(config).toEqual({ app_name: 'x' });
  expect([...profiles.keys()]).toEqual(['clash', 'stash']);
  const [clash, stash] = [profiles.get('clash') ?? {}, profiles.get('stash') ?? {}];
  expect([clash['config'], clash['group_indexes']]).toEqual(['{"b":1.0,"7":{},"a":[]}', '[0]']);
  expect(clash['group_config']).toMatch(/^\{"proxy-groups":\[/);
  expect([stash['group_indexes'], stash['group_config']]).toEqual(['[]', '{}']);
  expect(stash['config']).toMatch(/^\{"mode":/);
  expect(splitSettings(carryOver(newPlaces(), {}).settings)).toEqual({ config: {}, profiles: new Map() });
});
