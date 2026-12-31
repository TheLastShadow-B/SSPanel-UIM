import { moment } from '@panel/dataset';
import { ask, report, type AnswerOf, type Case, type CaseFile, type Json } from '../../case.ts';
import { access } from '../access.ts';

/** What the panel told a node to measure. */
interface Config {
  readonly hash: string;
  readonly attempts: number;
  readonly targets: readonly { readonly id: number; readonly carrier: string }[];
}

const property = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;

/** Reads the settings from an answer of this file, as a node does before it reports. */
function configOf(answerOf: AnswerOf, node: number): Config {
  const data = property(JSON.parse(answerOf(`config-${node}`).body.toString()), 'data');
  const targets = property(data, 'targets');
  return {
    hash: String(property(data, 'config_hash')),
    attempts: Number(property(data, 'attempts')),
    targets: (Array.isArray(targets) ? targets : []).map((target: unknown) => ({
      id: Number(property(target, 'id')),
      carrier: String(property(target, 'carrier')),
    })),
  };
}

type Sample = Readonly<Record<'latency_ms' | 'error', Json>>;
const fine = (latency: number): Sample => ({ latency_ms: latency, error: null });
const failed = (error: string): Sample => ({ latency_ms: null, error });

/** The samples of one target; `index` counts the targets. */
type Measure = (attempt: number, target: { readonly id: number; readonly carrier: string }, index: number) => Sample;
const usual: Measure = (attempt, _, index) => fine(20 + index * 10 + attempt / 4);
const down: Measure = () => failed('timeout');
const slow: Measure = (attempt) => fine(300 + attempt);

const body = ({ hash, attempts, targets }: Config, measuredAt: number, measure: Measure = usual) => ({
  config_hash: hash,
  measured_at: measuredAt,
  results: targets.map((target, index) => ({
    target_id: target.id,
    samples: Array.from({ length: attempts }, (_, attempt) => measure(attempt, target, index)),
  })),
});
type Body = ReturnType<typeof body>;

export const path = (node: number): string => `/nodes/${node}/tcp-probe`;
/** A report of a node about a moment, which a case may then spoil. */
const send =
  (node: number, measuredAt = moment, measure: Measure = usual, change: (body: Body) => Json = (whole) => whole) =>
  (answerOf: AnswerOf) =>
    report(path(node), '', change(body(configOf(answerOf, node), measuredAt, measure)));

const errors = (name: string, about: string, change: (whole: Body) => Json): Case => ({
  name: `wrong-${name}`,
  about,
  request: send(3, moment, usual, change),
});
/** The first sample of a report, replaced. */
const sample = (name: string, about: string, value: Json): Case =>
  errors(`sample-${name}`, about, (whole) => ({
    ...whole,
    results: whole.results.map((result) => ({ ...result, samples: [value, ...result.samples.slice(1)] })),
  }));
/** The first result of a report, changed. */
const result = (name: string, about: string, change: (one: Body['results'][number]) => Json): Case =>
  errors(name, about, (whole) => ({ ...whole, results: whole.results.map(change) }));

/** A whole number of a report, written with a decimal point. */
const pointed = (name: string, about: string, key: 'measured_at' | 'target_id'): Case => ({
  name: `wrong-${name}`,
  about,
  shows: ['body-fractions'],
  request: (answerOf) => {
    const text = JSON.stringify(body(configOf(answerOf, 3), moment));
    return report(path(3), '', Buffer.from(text.replace(new RegExp(`("${key}":\\d+)`), '$1.0')));
  },
});

const without = (value: Readonly<Record<string, Json>>, key: string): Json =>
  Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));

/** A report that is so many bytes long. */
export const padded = (length: number) => (answerOf: AnswerOf) => {
  const text = JSON.stringify(body(configOf(answerOf, 3), moment));
  return report(path(3), '', Buffer.from(text + ' '.repeat(length - text.length)));
};

const rounds = (
  name: string,
  about: string,
  measures: readonly (readonly [seconds: number, measure: Measure, about: string])[],
): readonly Case[] =>
  measures.map(([seconds, measure, what], index) => ({
    name: `${name}-${index + 1}`,
    about: `${about}: ${what}`,
    shows: ['report-inserts'],
    ...(index > 0 && { follows: true }),
    clock: moment + seconds,
    request: send(1, moment + seconds, measure),
  }));

export const probeReport: CaseFile = {
  name: 'probe-report',
  cases: () => [
    ...[1, 3, 4, 5, 6, 7, 8].map((node) => ({
      name: `config-${node}`,
      about: `node ${node} asks what to measure; its reports in this file use the answer`,
      shows: ['route-probe-config'],
      request: ask(path(node)),
    })),
    ...access({ method: 'POST', path: path(1), body: {} }, (part) => `access-${part}`),

    {
      name: 'node-1',
      about: 'three carriers',
      shows: ['route-probe-report', 'report-inserts', 'probe-groups'],
      request: send(1),
    },
    {
      name: 'node-3',
      about: 'one carrier',
      shows: ['route-probe-report', 'report-inserts', 'probe-groups'],
      request: send(3),
    },
    { name: 'node-4', about: 'no targets', shows: ['probe-groups', 'body-empty-list'], request: send(4) },
    { name: 'node-5', about: '13 targets', shows: ['probe-groups'], request: send(5) },
    { name: 'node-8', about: 'a group that is not there', shows: ['probe-groups'], request: send(8) },
    {
      name: 'node-6',
      about: 'the last report was for other settings, so counting begins again',
      shows: ['report-inserts'],
      request: send(6),
    },
    { name: 'node-7', about: 'this minute is there already: nothing changes', request: send(7) },
    { name: 'node-2', about: 'measuring is switched off', request: report(path(2), '', {}) },
    { name: 'node-11', about: 'never set up for it', request: report(path(11), '', {}) },
    {
      name: 'node-68',
      about: 'a type that nobody knows',
      shows: ['type-unknown'],
      request: report(path(68), '', {}),
    },
    { name: 'node-51', about: 'a hidden node', shows: ['node-hidden'], request: report(path(51), '', {}) },
    {
      name: 'node-9',
      about: 'a node that is no longer there',
      shows: ['node-missing'],
      request: report(path(9), '', {}),
    },
    {
      name: 'node-999',
      about: 'a node that is not there',
      shows: ['node-missing'],
      request: report(path(999), '', {}),
    },
    { name: 'zone-utc', about: 'in another zone', shows: ['zone-utc'], zone: 'UTC', request: send(3) },

    // what is taken from the samples
    {
      name: 'some-fail',
      about: 'some connections fail, in every way',
      request: send(3, moment, (attempt) =>
        attempt < 4 ? failed(['timeout', 'refused', 'unreachable', 'other'][attempt] ?? '') : fine(attempt),
      ),
    },
    {
      name: 'one-target-down',
      about: 'one of two targets of a carrier does not answer',
      request: send(1, moment, (attempt, target, index) =>
        target.id === 1 ? failed('refused') : usual(attempt, target, index),
      ),
    },
    {
      name: 'one-target-slow',
      about: 'one of two targets of a carrier is slow',
      request: send(1, moment, (attempt, target, index) =>
        target.id === 1 ? slow(attempt, target, index) : usual(attempt, target, index),
      ),
    },
    {
      name: 'at-threshold',
      about: 'the middle value is exactly the threshold',
      request: send(3, moment, () => fine(100)),
    },
    {
      name: 'over-threshold',
      about: 'the middle value is just above the threshold',
      request: send(3, moment, () => fine(100.01)),
    },
    {
      name: 'middle-of-odd',
      about: 'an odd number of connections, and the middle value has to be rounded',
      request: send(3, moment, (attempt) => (attempt === 0 ? failed('timeout') : fine(attempt * 1.115))),
    },
    {
      name: 'middle-of-even',
      about: 'the middle value lies between two and has to be rounded',
      request: send(3, moment, (attempt) => fine(attempt * 0.33)),
    },
    {
      name: 'limits',
      about: 'the shortest and the longest time that is taken',
      request: send(3, moment, (attempt) => fine(attempt % 2 === 0 ? 0 : 2500)),
    },
    {
      name: 'other-order',
      about: 'the targets in another order',
      request: send(1, moment, usual, (whole) => ({ ...whole, results: whole.results.toReversed() })),
    },
    {
      name: 'more-keys',
      about: 'keys that nobody knows are not kept',
      request: send(3, moment, usual, (whole) => ({
        ...whole,
        extra: 1,
        results: whole.results.map((one) => ({
          ...one,
          label: 'other',
          samples: one.samples.map((s) => ({ ...s, extra: 1 })),
        })),
      })),
    },
    {
      name: 'numbers-with-point',
      about: 'whole numbers with a decimal point',
      shows: ['body-fractions'],
      request: (answerOf) => {
        const text = JSON.stringify(body(configOf(answerOf, 3), moment, () => fine(20)));
        return report(path(3), '', Buffer.from(text.replaceAll('"latency_ms":20', '"latency_ms":20.0')));
      },
    },

    // one report after the other
    ...rounds('good', 'every minute', [
      [0, usual, 'the first is not confirmed'],
      [60, usual, 'the second confirms it'],
      [120, usual, 'the third'],
      [180, usual, 'the count stays at three'],
      [240, down, 'everything fails'],
      [300, down, 'once more'],
      [360, down, 'the third time is needed to confirm it'],
      [420, slow, 'slow'],
      [480, slow, 'slow, confirmed'],
      [660, slow, 'after a gap counting begins again'],
    ]),
    {
      name: 'good-repeated',
      about: 'the last report comes once more: nothing changes',
      follows: true,
      clock: moment + 662,
      request: send(1, moment + 660),
    },
    {
      name: 'good-late',
      about: 'a report from the minute before comes late: nothing changes',
      follows: true,
      clock: moment + 663,
      request: send(1, moment + 600),
    },
    { name: 'long-1', about: 'a node that reports every two minutes', shows: ['report-inserts'], request: send(5) },
    {
      name: 'long-2',
      about: 'two minutes later: confirmed',
      shows: ['report-inserts'],
      follows: true,
      clock: moment + 120,
      request: send(5, moment + 120),
    },
    {
      name: 'long-3',
      about: 'only a minute later: counting begins again',
      shows: ['report-inserts'],
      follows: true,
      clock: moment + 180,
      request: send(5, moment + 180),
    },

    // the time of the measurement
    { name: 'time-120', about: '120 seconds old', request: send(3, moment - 120) },
    { name: 'time-121', about: '121 seconds old: too late', request: send(3, moment - 121) },
    {
      name: 'time-150',
      about: '150 seconds old, for a node that reports every two minutes',
      request: send(5, moment - 150),
    },
    { name: 'time-151', about: '151 seconds old: too late for it as well', request: send(5, moment - 151) },
    { name: 'time-ahead-30', about: '30 seconds ahead', request: send(3, moment + 30) },
    { name: 'time-ahead-31', about: '31 seconds ahead: too early', request: send(3, moment + 31) },
    errors('time-text', 'the time is a text', (whole) => ({ ...whole, measured_at: String(moment) })),
    errors('time-fraction', 'the time has decimals', (whole) => ({ ...whole, measured_at: moment + 0.5 })),
    pointed('time-point', 'the time is a whole number with a decimal point', 'measured_at'),
    errors('time-missing', 'no time', (whole) => without(whole, 'measured_at')),

    errors('hash', 'other settings', (whole) => ({ ...whole, config_hash: '0'.repeat(64) })),
    errors('hash-missing', 'no settings named', (whole) => without(whole, 'config_hash')),
    errors('hash-list', 'the settings are a list', (whole) => ({ ...whole, config_hash: [whole.config_hash] })),
    errors('results-missing', 'no results', (whole) => without(whole, 'results')),
    errors('results-map', 'the results are a map', (whole) => ({ ...whole, results: { a: whole.results[0] ?? null } })),
    errors('results-too-few', 'a target is missing', (whole) => ({ ...whole, results: [] })),
    errors('results-too-many', 'a target too many', (whole) => ({
      ...whole,
      results: [...whole.results, ...whole.results],
    })),
    errors('results-number', 'a result is a number', (whole) => ({ ...whole, results: [5] })),
    {
      name: 'wrong-target-twice',
      about: 'one target twice, and another not at all',
      request: send(1, moment, usual, (whole) => ({
        ...whole,
        results: [...whole.results.slice(1), ...whole.results.slice(1, 2)],
      })),
    },
    result('target-unknown', 'a target of another group', (one) => ({ ...one, target_id: 1 })),
    result('target-text', 'the number of a target as text', (one) => ({ ...one, target_id: String(one.target_id) })),
    pointed('target-point', 'the number of a target has a decimal point', 'target_id'),
    result('target-missing', 'no target named', (one) => without(one, 'target_id')),
    result('samples-missing', 'no samples', (one) => without(one, 'samples')),
    result('samples-map', 'the samples are a map', (one) => ({ ...one, samples: { a: 1 } })),
    result('samples-too-few', 'nine samples', (one) => ({ ...one, samples: one.samples.slice(1) })),
    result('samples-too-many', 'eleven samples', (one) => ({ ...one, samples: [...one.samples, fine(1)] })),
    sample('number', 'a sample is a number', 20),
    sample('no-error', 'a sample does not say whether it failed', { latency_ms: 20 }),
    sample('no-time', 'a sample has no time', { error: null }),
    sample('time-null', 'it did not fail and has no time', { latency_ms: null, error: null }),
    sample('time-text', 'the time of a sample is a text', { latency_ms: '20', error: null }),
    sample('time-negative', 'the time of a sample is negative', { latency_ms: -0.1, error: null }),
    sample('time-too-long', 'the time of a sample is too long', { latency_ms: 2500.1, error: null }),
    sample('error-unknown', 'an error that nobody knows', { latency_ms: null, error: 'broken' }),
    sample('error-false', 'the error is false', { latency_ms: 20, error: false }),
    sample('error-with-time', 'an error and a time', { latency_ms: 20, error: 'timeout' }),

    // the body
    { name: 'body-empty', about: 'no body', shows: ['body-empty'], request: report(path(3), '', '') },
    { name: 'body-not-json', about: 'no JSON', shows: ['body-not-json'], request: report(path(3), '', 'a=1') },
    {
      name: 'body-bytes',
      about: 'bytes that are no UTF-8',
      shows: ['body-not-json'],
      request: report(path(3), '', Buffer.from('7b2261223a22ff227d', 'hex')),
    },
    { name: 'body-number', about: 'a number', shows: ['body-other-shape'], request: report(path(3), '', 5) },
    { name: 'body-null', about: 'null', shows: ['body-other-shape'], request: report(path(3), '', null) },
    { name: 'body-list', about: 'an empty list', shows: ['body-other-shape'], request: report(path(3), '', []) },
    { name: 'body-map', about: 'an empty map', shows: ['body-other-shape'], request: report(path(3), '', {}) },
    {
      name: 'body-deep',
      about: 'lists inside each other, 15 deep',
      shows: ['body-other-shape'],
      request: report(path(3), '', '['.repeat(15) + ']'.repeat(15)),
    },
    {
      name: 'body-too-deep',
      about: 'lists inside each other, 16 deep',
      shows: ['body-other-shape'],
      request: report(path(3), '', '['.repeat(16) + ']'.repeat(16)),
    },
    { name: 'body-longest', about: 'as long as a report may be', request: padded(32_768) },
    { name: 'body-too-long', about: 'one byte more', request: padded(32_769) },
    {
      name: 'body-too-long-off',
      about: 'too long, for a node that does not measure',
      request: report(path(2), '', ' '.repeat(32_769)),
    },
  ],
};
