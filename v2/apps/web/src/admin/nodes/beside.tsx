import { useState } from 'react';
import { amountOf } from '../../components/bytes.ts';
import { SidePanel, type Neighbours } from '../../components/side-panel.tsx';
import { EmptyState, FailedState, LoadingRows } from '../../components/states.tsx';
import { useWording } from '../wording/index.ts';
import { carrierNames } from './answers.ts';
import { carrierText } from './columns.tsx';
import { conditionOf, type Node } from './condition.ts';
import { CheckIn } from './freshness.tsx';
import { NodeState } from './node-state.tsx';

/** What the page knows about all nodes. */
export type Known =
  | { readonly state: 'loading'; readonly note?: string | undefined }
  | { readonly state: 'failed'; readonly error: unknown; readonly retry: () => void }
  | { readonly state: 'ready'; readonly rows: readonly Node[] };

/** The place beside the list, where one node is open. */
export function Beside({
  openId,
  known,
  onClose,
  neighbours,
}: {
  /** As the address has it, so it can be anything. */
  readonly openId: string | null;
  readonly known: Known;
  readonly onClose: () => void;
  readonly neighbours: Neighbours;
}) {
  const words = useWording().nodes;
  const node = known.state === 'ready' ? known.rows.find(({ id }) => String(id) === openId) : undefined;
  // a node that goes while it is open keeps its name, so that it can be said which one is gone
  const [last, setLast] = useState<Node>();
  if (node && node !== last) setLast(node);
  const gone = !node && last && String(last.id) === openId ? last : undefined;
  return (
    <SidePanel
      open={openId !== null}
      onClose={onClose}
      returnsFocus={false}
      neighbours={neighbours}
      title={(node ?? gone)?.label ?? words.node}
      status={node && <NodeState node={node} />}
    >
      {node ? (
        <Problem node={node} />
      ) : known.state === 'loading' ? (
        <LoadingRows rows={3} note={known.note} />
      ) : known.state === 'failed' ? (
        <FailedState title={words.failed} error={known.error} onRetry={known.retry} />
      ) : (
        <EmptyState title={gone ? words.open.gone : words.open.missing} />
      )}
    </SidePanel>
  );
}

/** What is wrong with the node, with what belongs to it. */
function Problem({ node }: { readonly node: Node }) {
  const words = useWording().nodes;
  const { status, traffic, carriers } = node;
  switch (conditionOf(node)) {
    case 'hidden':
      return words.open.hidden;
    case 'never':
      return words.open.never;
    case 'offline':
    case 'late':
    case 'awaited':
      return (
        status.last_check_in !== null && (
          <p className="flex min-h-10 items-center gap-2">
            {words.open.lastCheckIn}
            <CheckIn time={status.last_check_in} />
          </p>
        )
      );
    case 'out_of_traffic':
      return words.open.usedUp(amountOf(traffic.used_bytes), amountOf(traffic.limit_bytes ?? 0));
    case 'carrier_down':
    case 'carrier_slow':
      return (
        <dl className="grid max-w-48 grid-cols-2 gap-y-2">
          {carrierNames.map((name) => (
            <div key={name} className="col-span-2 grid grid-cols-subgrid">
              <dt className="text-muted-foreground">{words.carriers[name]}</dt>
              <dd className="text-right tabular-nums">{carrierText(carriers[name], words)}</dd>
            </div>
          ))}
        </dl>
      );
    case 'not_measured':
      return words.open.notMeasured;
    case 'online':
    case 'gone':
      return words.open.fine;
  }
}
