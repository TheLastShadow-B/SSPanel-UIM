import { expect, test } from 'vitest';
import { testDatabase } from '../testing/test-database.ts';
import { readSettings, SettingError } from './settings.ts';

const { database } = await testDatabase();
const put = (item: string, value: string) => database.unit().insertInto('config').values({ item, value }).execute();
const read = <const Name extends string>(...names: Name[]) => readSettings(database.unit(), names);

test('each type as the old panel stores it', async () => {
  await put('t_yes', '1');
  await put('t_no', '0');
  await put('t_number', '-12');
  await put('t_text', ' 0.20 盐 ');
  await put('t_list', '["a", "", 7, -1001234567890]');
  const settings = await read('t_yes', 't_no', 't_number', 't_text', 't_list');
  expect(settings.yesOrNo('t_yes', false)).toBe(true);
  expect(settings.yesOrNo('t_no', true)).toBe(false);
  expect(settings.number('t_number', 5)).toBe(-12);
  expect(settings.text('t_text', 'x')).toBe(' 0.20 盐 ');
  expect(settings.list('t_list', [])).toEqual(['a', '', '7', '-1001234567890']);
});

test('a row that is missing leaves it to the caller; an empty one is no, 0, nothing', async () => {
  await put('t_empty', '');
  const settings = await read('t_missing', 't_empty');
  expect(settings.yesOrNo('t_missing', true)).toBe(true);
  expect(settings.number('t_missing', 7, { min: 1 })).toBe(7);
  expect(settings.text('t_missing', 'x')).toBe('x');
  expect(settings.list('t_missing', ['x'])).toEqual(['x']);
  expect(settings.yesOrNo('t_empty', true)).toBe(false);
  expect(settings.number('t_empty', 7)).toBe(0);
  expect(settings.text('t_empty', 'x')).toBe('');
  expect(settings.list('t_empty', ['x'])).toEqual([]);
});

test('a value of another type is an error that names the setting, and not the value', async () => {
  const wrong = 'a-value-nobody-may-see';
  await put('t_wrong', wrong);
  await put('t_decimal', '1.5');
  await put('t_large', '9007199254740993');
  await put('t_object', '{"a": ["b"]}');
  await put('t_nested', '["a", ["b"]]');
  await put('t_two', '2');
  const settings = await read('t_wrong', 't_decimal', 't_large', 't_object', 't_nested', 't_two');
  for (const [name, use] of [
    ['t_wrong', () => settings.number('t_wrong', 1)],
    ['t_decimal', () => settings.number('t_decimal', 1)],
    ['t_large', () => settings.number('t_large', 1)],
    ['t_two', () => settings.number('t_two', 5, { min: 3, max: 9 })],
    ['t_wrong', () => settings.list('t_wrong', [])],
    ['t_object', () => settings.list('t_object', [])],
    ['t_nested', () => settings.list('t_nested', [])],
  ] as const) {
    expect(use).toThrow(SettingError);
    expect(use).toThrow(`the setting ${name} must be`);
    expect(use).not.toThrow(wrong);
  }
});

test('every text but 0 and an empty one is yes, as in the old panel', async () => {
  for (const [value, expected] of [
    ['1', true],
    ['true', true],
    ['false', true],
    ['on', true],
    ['2', true],
    [' ', true],
    ['00', true],
    ['0', false],
    ['', false],
  ] as const) {
    await database.unit().deleteFrom('config').where('item', '=', 't_text_as_yes').execute();
    await put('t_text_as_yes', value);
    expect([value, (await read('t_text_as_yes')).yesOrNo('t_text_as_yes', !expected)]).toEqual([value, expected]);
  }
});

test('a number that does not fit is the default of the caller, when somebody is told', async () => {
  await put('t_misfit', 'a-value-nobody-may-see');
  const told: SettingError[] = [];
  const settings = await readSettings(database.unit(), ['t_misfit', 't_number'], { onMisfit: (one) => told.push(one) });
  expect(settings.number('t_misfit', 7, { min: 1, max: 9 })).toBe(7);
  expect(settings.number('t_number', 5)).toBe(-12);
  expect(told.map(({ setting, message }) => [setting, message])).toEqual([
    ['t_misfit', 'the setting t_misfit must be a whole number from 1 to 9'],
  ]);
});

test('a change counts at the next look, and the first of two rows counts', async () => {
  await put('t_changed', '1');
  await put('t_changed', '0');
  expect((await read('t_changed')).yesOrNo('t_changed', false)).toBe(true);
  await database.unit().updateTable('config').set({ value: '0' }).where('item', '=', 't_changed').execute();
  expect((await read('t_changed')).yesOrNo('t_changed', true)).toBe(false);
});
