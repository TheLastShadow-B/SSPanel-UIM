import type { CarrierName } from '../../answers.ts';
import { carriersWith, conditionOf, type Condition, type Node } from '../../condition.ts';
import type { Connectivity } from '../answers.ts';

type Silence = Extract<Condition, 'offline' | 'late' | 'awaited'>;
type CarrierState = 'down' | 'slow';

/** Something that is wrong with a node, or was in the last 24 hours. */
export interface Trouble {
  readonly what: Silence | 'not_measured' | { readonly carrier: CarrierName; readonly state: CarrierState };
  /** As the API writes it. Null: nobody knows. */
  readonly from: string | null;
  /** It was so already when the 24 hours began, which is all that can be said. */
  readonly isFromBefore: boolean;
  /** Null: it goes on. */
  readonly to: string | null;
  /** Where it is not, no round came in time after `to`, and nobody knows how long it went on. */
  readonly isEndKnown: boolean;
}

/** Whether a trouble may have begun before the first round of the 24 hours: the round before it is not in them. */
export const isFromBefore = ({ from, interval_seconds }: Connectivity, trouble: string): boolean =>
  Date.parse(trouble) - Date.parse(from) < interval_seconds * 1000;

/** What is wrong now. That it is so comes from the list; since when, for a carrier, from its last 24 hours. */
function nowWrong(node: Node, day: Connectivity | undefined): readonly Trouble[] {
  const condition = conditionOf(node);
  const since = (what: Trouble['what'], from: string | null | undefined): Trouble => ({
    what,
    from: from ?? null,
    isFromBefore: false,
    to: null,
    isEndKnown: false,
  });
  switch (condition) {
    case 'offline':
    case 'late':
    case 'awaited':
      return [since(condition, node.status.last_check_in)];
    case 'not_measured':
      // without a round in the whole day there is a sentence for it
      return day?.last_measured === null ? [] : [since(condition, day?.last_measured)];
    case 'carrier_down':
    case 'carrier_slow':
    case 'out_of_traffic':
      return (['down', 'slow'] as const).flatMap((state) =>
        carriersWith(node, state).map((carrier) => {
          const from = day?.troubles.find(
            (one) => one.to === null && one.carrier === carrier && one.state === state,
          )?.from;
          return {
            ...since({ carrier, state }, from),
            isFromBefore: day !== undefined && from !== undefined && isFromBefore(day, from),
          };
        }),
      );
    case 'hidden':
    case 'never':
    case 'gone':
    case 'online':
      return [];
  }
}

/** What is wrong now, and then what was in the last 24 hours and is over as far as anybody knows, the newest first. */
export const troublesOf = (node: Node, day: Connectivity | undefined): readonly Trouble[] => [
  ...nowWrong(node, day),
  ...(day?.troubles ?? [])
    .filter(({ to }) => to !== null)
    .map(({ carrier, state, from, to, is_end_known: isEndKnown }): Trouble => ({
      what: { carrier, state },
      from,
      isFromBefore: day !== undefined && isFromBefore(day, from),
      to,
      isEndKnown,
    })),
];
