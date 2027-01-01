import { Random } from '@panel/dataset';
import type { Row } from './rows.ts';

/** What a node measured in a day and a little more, made up, and the moment at which somebody asks for it. */
export interface History {
  readonly at: number;
  readonly probe: Row;
  readonly targets: readonly Row[];
  readonly rounds: readonly Row[];
}

const carriers = ['telecom', 'unicom', 'mobile'] as const;
const quarter = 900;

/** How many minutes lie between two rounds: 21.8 seconds for every six targets, 15 to spare, in whole minutes. */
export const minutesBetween = (targets: number): number => Math.ceil((Math.ceil(targets / 6) * 22 + 15) / 60);

type Mood = 'good' | 'slow' | 'bad';

function samplesOf(random: Random, mood: Mood): readonly object[] {
  const latency = () => random.whole(1000, mood === 'slow' ? 60_000 : 26_000) / 100;
  const failure = () => random.pick(['timeout', 'refused', 'unreachable', 'other']);
  return Array.from({ length: random.pick([1, 2, 3, 4]) }, () => {
    const fails = mood === 'bad' ? random.percent(90) : mood === 'slow' && random.percent(30);
    return fails ? { latency_ms: null, error: failure() } : { latency_ms: latency(), error: null };
  });
}

/**
 * One history for each way in which a day can go wrong. The states of the carriers and the results of the targets need
 * not fit each other: the panel stores both and reads both. With `ahead`, one more round is stamped so many seconds
 * after the moment: the old panel has another rule for those, so PHP is asked about days without one.
 */
export function madeUpHistory(
  seed: number,
  which: number,
  node: number,
  group: number,
  from: number,
  ahead?: number,
): History {
  const random = new Random(seed, `history ${which}`);
  const at = from + random.whole(0, 3 * quarter);
  const count = [3, 1, 13, 5, 26, 8][which % 6] ?? 3;
  const targets = Array.from({ length: count }, (_, index): Row => ({
    id: String(node * 100 + index),
    carrier: random.pick(carriers),
    label: `target ${index + 1} of node ${node}`,
    ip: `192.0.2.${index + 1}`,
    port: String(1000 + index),
    source: 'manual',
    source_key: null,
    source_host_id: null,
    group_id: String(group),
  }));

  const usual = minutesBetween(count);
  // the last round is fresh, just fresh enough, a second too old, or from hours ago
  const silence = [random.whole(0, 59), 3 * usual * 60, 3 * usual * 60 + 1, random.whole(3600, 20_000)][which % 4] ?? 0;
  const last = at - silence;
  const start = (Math.floor(at / quarter) - 95) * quarter;
  const moods = new Map<string, Mood>();
  /** Keeps its mood for a while, as a real line does. */
  const moodOf = (name: string, steady: number): Mood => {
    const mood = random.percent(steady) ? moods.get(name) : undefined;
    const next = mood ?? random.pick(['good', 'good', 'good', 'slow', 'bad']);
    moods.set(name, next);
    return next;
  };

  const rounds: Row[] = [];
  const add = (measuredAt: number, interval: number): void => {
    const states = Object.fromEntries(
      carriers.flatMap((carrier) => {
        if (random.percent(1)) return [];
        const mood = moodOf(carrier, 97);
        const attempts = random.percent(2) ? 0 : 10 * random.pick([1, 2, 3]);
        const success = mood === 'good' ? attempts : mood === 'slow' ? random.whole(0, attempts) : 0;
        const colour = { good: 'green', slow: 'yellow', bad: 'red' }[mood];
        const state = {
          raw: attempts === 0 ? 'gray' : colour,
          status: attempts === 0 || random.percent(3) ? 'gray' : random.percent(95) ? colour : 'green',
          streak: 1,
          success,
          attempts,
          latency_ms: success === 0 ? null : random.whole(1000, 40_000) / 100,
          targets: 1,
          // rounds from before it depended on the number of targets do not say it
          ...(!(interval === 60 && random.percent(20)) && { interval_seconds: interval }),
        };
        return [[carrier, state]];
      }),
    );
    const results = targets.flatMap((target) => {
      // added later, or its carrier was changed since
      if (random.percent(2)) return [];
      const carrier = random.percent(1) ? random.pick(carriers) : target['carrier'];
      const mood = moodOf(`target ${target['id'] ?? ''}`, 96);
      return [{ target_id: Number(target['id']), carrier, label: target['label'], samples: samplesOf(random, mood) }];
    });
    rounds.push({
      node_id: String(node),
      minute: String(Math.floor(measuredAt / 60)),
      measured_at: String(measuredAt),
      config_hash: 'x',
      results: JSON.stringify(random.percent(98) ? results : results.slice(1)),
      states: JSON.stringify(states),
    });
  };
  // from before the first cell until the last round
  for (let time = start - 3 * usual * 60; time < last - 60;) {
    add(time, usual * 60);
    // late, early after a change of the settings, or silent for hours
    const step = random.percent(1) ? random.whole(10, 200) : random.percent(3) ? 1 : usual;
    time += step * 60 + (random.percent(20) ? random.whole(0, 20) : 0);
  }
  add(last, usual * 60);
  // made up in any case, so that the rest of the day is the same with and without it
  add(at + (ahead ?? 61), usual * 60);
  if (ahead === undefined) rounds.pop();
  return {
    at,
    probe: {
      node_id: String(node),
      enabled: which % 7 === 5 ? '0' : '1',
      threshold_ms: String(random.pick([100, 250, 300])),
      group_id: String(group),
    },
    targets,
    rounds: rounds.filter((round, index) => round['minute'] !== rounds[index - 1]?.['minute']),
  };
}
