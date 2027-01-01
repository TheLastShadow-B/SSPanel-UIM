import { emptyList, sameList, type ListState } from '../../components/data-table/address.ts';
import { StateBadge, type State } from '../../components/state-badge.tsx';
import { Button } from '../../ui/button.tsx';
import { useWording } from '../wording/index.ts';
import { countOf, type Node } from './condition.ts';

const kinds = ['online', 'problem', 'offline', 'hidden'] as const;
type Kind = (typeof kinds)[number];

const looks: Record<Kind, State> = { online: 'normal', problem: 'trouble', offline: 'down', hidden: 'hidden' };
const filters: Record<Kind, ListState['filters']> = {
  online: { state: ['online'] },
  problem: { state: ['problem'] },
  offline: { state: ['offline'] },
  hidden: { visible: ['false'] },
};

/**
 * How many nodes are online, have a problem, are offline and are hidden. Pressing one shows exactly those, whatever was
 * searched for before, and pressing it again shows all. Behind a zero there is nothing, so it is not a button.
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
  const words = useWording().nodes.counts;
  const counts = countOf(nodes);
  const { sort } = list;
  return (
    <ul aria-label={words.name} className="-ml-2 flex flex-wrap items-center text-sm tabular-nums lg:-ml-3">
      {kinds.map((kind) => {
        const text = words[kind](counts[kind]);
        const only = { ...emptyList, sort, filters: filters[kind] };
        const isOn = sameList(list, only);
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
