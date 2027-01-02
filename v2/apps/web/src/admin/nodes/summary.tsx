import { emptyList, sameList, type ListState } from '../../components/data-table/address.ts';
import { StateBadge, type State } from '../../components/state-badge.tsx';
import { Button } from '../../ui/button.tsx';
import { useWording } from '../wording/index.ts';
import { countOf, kinds, type Kind, type Node } from './condition.ts';

const looks: Record<Kind, State> = {
  offline: 'down',
  problem: 'trouble',
  fine: 'normal',
  hidden: 'hidden',
  awaited: 'waiting',
};

/**
 * How many nodes there are of each kind. Each node is counted once, so the numbers are a sum. Pressing one shows exactly
 * those, whatever was searched for before, and pressing it again shows all. Behind a zero there is nothing, so it is not
 * a button; and nodes are waited for so seldom that their number is only there while there are some.
 */
export function Summary({
  nodes,
  list,
  onListChange,
}: {
  readonly nodes: readonly Node[];
  readonly list: ListState;
  readonly onListChange: (list: ListState) => void;
}) {
  const words = useWording().nodes;
  const counts = countOf(nodes);
  const { sort } = list;
  return (
    <ul aria-label={words.counts.name} className="-ml-2 flex flex-wrap items-center text-sm tabular-nums lg:-ml-3">
      {kinds.map((kind) => {
        const text = words.counts.of(words.kinds[kind], counts[kind]);
        const only = { ...emptyList, sort, filters: { state: [kind] } };
        const isOn = sameList(list, only);
        if (kind === 'awaited' && counts[kind] === 0 && !isOn) return null;
        return (
          <li key={kind} className="flex h-10 items-center">
            {counts[kind] === 0 && !isOn ? (
              <span className="px-2 text-muted-foreground lg:px-3">{text}</span>
            ) : (
              <Button
                variant="ghost"
                aria-pressed={isOn}
                className="px-2 aria-pressed:bg-muted lg:px-3"
                onClick={() => {
                  onListChange(isOn ? { ...emptyList, sort } : only);
                }}
              >
                <StateBadge state={counts[kind] === 0 ? 'unknown' : looks[kind]} word={text} />
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
