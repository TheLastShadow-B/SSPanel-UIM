import { fixedClock } from '@panel/core';
import { createLog } from '@panel/program';
import { expect, test } from 'vitest';
import { z } from 'zod';
import { Unheard } from './unheard.ts';

const hour = 3600;
const now = 1_772_328_600;

function listen() {
  const lines: object[] = [];
  const write = (line: string): void => void lines.push(z.looseObject({}).parse(JSON.parse(line)));
  const unheard = new Unheard(createLog(fixedClock(new Date(now * 1000)), 'trace', { write }));
  const said = (): object[] => lines.splice(0);
  return { unheard, said };
}

test('that nobody is set is said once, and again when the reason is another one or somebody was set meanwhile', () => {
  const { unheard, said } = listen();
  for (let round = 0; round < 3; round++) unheard.nobody('no chat');
  expect(said()).toMatchObject([{ level: 40, reason: 'no chat' }]);
  unheard.nobody('no bot');
  expect(said()).toMatchObject([{ reason: 'no bot' }]);
  unheard.somebody();
  unheard.nobody('no bot');
  expect(said()).toMatchObject([{ reason: 'no bot' }]);
});

test('what was missed is said once for each thing, and again every six hours while it is so', () => {
  const { unheard, said } = listen();
  unheard.missed('no chat', { began: ['7'] }, now);
  expect(said()).toMatchObject([{ level: 50, reason: 'no chat', began: ['7'] }]);
  unheard.missed('no chat', { began: ['7', '8'], messages: ['7'] }, now + 15);
  // number 7 is a fault the first time and a message the second time
  expect(said()).toMatchObject([{ began: ['8'], messages: ['7'] }]);
  unheard.missed('no chat', { began: ['7', '8'] }, now + 6 * hour - 1);
  expect(said()).toEqual([]);
  unheard.missed('no chat', { began: ['7', '8'] }, now + 6 * hour);
  expect(said()).toMatchObject([{ began: ['7'] }]);
  unheard.missed('no chat', {}, now + 6 * hour);
  expect(said()).toEqual([]);
});

test('a clock that is set back does not keep it quiet', () => {
  const { unheard, said } = listen();
  unheard.missed('no chat', { began: ['7'] }, now);
  said();
  unheard.missed('no chat', { began: ['7'] }, now - hour);
  expect(said()).toHaveLength(1);
});

test('Telegram may be away for five minutes before it is said, and then it is said every hour', () => {
  const { unheard, said } = listen();
  unheard.away('503', { since: now, now: now + 299 });
  expect(said()).toEqual([]);
  unheard.away('503', { since: now, now: now + 300 });
  expect(said()).toMatchObject([{ level: 50, reason: '503', minutes: 5 }]);
  unheard.away('503', { since: now, now: now + 300 + hour - 1 });
  expect(said()).toEqual([]);
  unheard.away('503', { since: now, now: now + 300 + hour });
  expect(said()).toMatchObject([{ minutes: 65 }]);
});

test('when it was heard in between, the next time is said as soon as it has lasted five minutes', () => {
  const { unheard, said } = listen();
  unheard.away('503', { since: now, now: now + 300 });
  expect(said()).toHaveLength(1);
  unheard.heard();
  unheard.away('503', { since: now + 600, now: now + 899 });
  expect(said()).toEqual([]);
  unheard.away('503', { since: now + 600, now: now + 900 });
  expect(said()).toMatchObject([{ minutes: 5 }]);
});
