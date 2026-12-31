import { describe, expect, test } from 'vitest';
import { ChoiceError, choose, readRecordings, type Chain } from './choose.ts';

const all = readRecordings();
const names = (chains: readonly Chain[], counted = true): string[] =>
  chains.flatMap(({ steps }) => steps.filter(({ counts }) => counts === counted).map(({ name }) => name));

test('every recording is there once, and one that starts from another comes behind it', () => {
  expect(names(all).length).toBeGreaterThan(800);
  expect(new Set(names(all)).size).toBe(names(all).length);
  for (const { steps } of all) {
    expect(steps.map(({ recording: { after } }) => after)).toEqual([
      undefined,
      ...steps.slice(0, -1).map(({ recording }) => recording.name),
    ]);
  }
});

describe('what a text stands for', () => {
  test('a group, a file, or the beginning of a name', () => {
    expect(names(choose(all, ['jobs']))).toEqual(['jobs/tool/reset-today-bandwidth']);
    expect(names(choose(all, ['mod_mu-read/ping']))).toEqual(
      names(all).filter((name) => name.startsWith('mod_mu-read/ping/')),
    );
    expect(names(choose(all, ['mod_mu-read/routing/ping-']))).toContain('mod_mu-read/routing/ping-head');
    expect(names(choose(all, ['all']))).toEqual(names(all));
    expect(names(choose(all, ['mod_mu-read', 'mod_mu-read/ping', 'jobs']))).toEqual(
      names(all).filter((name) => /^(mod_mu-read|jobs)\//.test(name)),
    );
  });

  test('a name that is there in full means only itself, although others begin with it', () => {
    const name = 'mod_mu-read/access/limit-of-key';
    expect(names(all)).toContain(`${name}-passed`);
    expect(names(choose(all, [name]))).toEqual([name]);
  });

  test('what comes before is sent as well, and does not count', () => {
    const chosen = choose(all, ['mod_mu-read/access/limit-passed']);
    expect(names(chosen)).toEqual(['mod_mu-read/access/limit-passed']);
    expect(names(chosen, false)).toEqual(['mod_mu-read/access/limit-reached']);
  });

  test.each(['mod_mu-raed', '', 'mod_mu-read/ping/ping/'])('nothing: "%s"', (text) => {
    expect(() => choose(all, [text])).toThrow(ChoiceError);
  });
});
