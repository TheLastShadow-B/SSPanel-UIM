import { cn } from 'cn';
import { EmptyState } from '../../../../components/states.tsx';
import { useNow } from '../../../../components/use-now.ts';
import { useComponentWording } from '../../../../components/wording.ts';
import { useWording, type Wording } from '../../../wording/index.ts';
import { carrierNames, type Carrier } from '../../answers.ts';
import { carrierText } from '../../columns.tsx';
import type { Node } from '../../condition.ts';
import { Answer } from '../answer.tsx';
import type { Connectivity as Day } from '../answers.ts';
import { troubleText } from '../overview/trouble-list.tsx';
import type { PartProps } from '../part.ts';
import { allTroublesOf, clockOf, dayText, gapsOf, gapText, hasDay, targetNames, type CellState } from './day.ts';

type Words = Wording['nodes'];

/** How the node reached each carrier in the last 24 hours. */
export function Connectivity({ node, connectivity }: PartProps) {
  return (
    <Answer to={connectivity} rows={3} failed={useWording().nodes.connectivity.failed}>
      {(day) => <LastDay node={node} day={day} />}
    </Answer>
  );
}

/** Why there is nothing, or nothing new. */
function reasonOf(node: Node, day: Day, { open, connectivity: words }: Words): string | undefined {
  if (!day.enabled) return words.off;
  if (carrierNames.every((name) => day.carriers[name].targets.length === 0)) return words.noTargets;
  if (!node.visible) return open.hidden;
  if (day.last_measured !== null) return undefined;
  return node.status.state === 'never' ? open.never : open.notMeasured;
}

function LastDay({ node, day }: { readonly node: Node; readonly day: Day }) {
  const words = useWording().nodes;
  const reason = reasonOf(node, day, words);
  if (day.last_measured === null && reason !== undefined) return <EmptyState title={reason} />;
  return (
    <div className="flex max-w-120 flex-col gap-8">
      {reason !== undefined && <p>{reason}</p>}
      <Lines node={node} day={day} />
      <Sentences node={node} day={day} />
      {day.enabled && <Targets day={day} />}
    </div>
  );
}

/** What is bad stands high and dark. What nobody knows is neither: it is hardly there. */
const looks: Record<CellState, string> = {
  ok: 'h-2 bg-outline',
  slow: 'h-5 bg-muted-foreground',
  down: 'h-8 bg-foreground',
  unknown: 'h-1 bg-muted-strong',
};

/** A carrier each: how it is reached now, and its day in cells of a quarter of an hour. */
function Lines({ node, day }: { readonly node: Node; readonly day: Day }) {
  const words = useWording().nodes;
  const wording = useComponentWording();
  const now = useNow(1000);
  return (
    <div>
      <ul aria-label={words.connectivity.lines} className="flex flex-col gap-6">
        {carrierNames.map((name) => {
          const { availability_percent: availability, cells } = day.carriers[name];
          return (
            <li key={name} className="flex flex-col gap-2">
              <div className="flex items-baseline gap-3 tabular-nums">
                <span className="font-medium">{words.carriers[name]}</span>
                {availability !== null && (
                  <span className="text-muted-foreground">
                    {words.connectivity.availability} {percentOf(availability)}
                  </span>
                )}
                {/* what was measured before a node was hidden says nothing about it now */}
                {node.visible && (
                  <span className="ml-auto">
                    <Reading line={node.carriers[name]} words={words} />
                  </span>
                )}
              </div>
              {hasDay(day, name) && (
                <div role="img" aria-label={dayText(day, name, now, words, wording)} className="flex h-8 items-center">
                  {cells.map(({ state }, index) => (
                    <span key={index} data-cell={state} className={cn('flex-1', looks[state])} />
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div aria-hidden data-slot="clock" className="relative mt-2 h-5 text-muted-foreground tabular-nums">
        {clockOf(day).map(({ at, time }) => (
          <span key={time} className="absolute -translate-x-1/2" style={{ left: `${at * 100}%` }}>
            {time}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Two digits, as for traffic, so that the numbers line up. */
const percentOf = (percent: number): string => `${percent.toFixed(2)}%`;

/** How something is reached now. A word goes with what is wrong, also where there are milliseconds. */
function Reading({ line, words }: { readonly line: Carrier; readonly words: Words }) {
  const isWrong = line.state === 'down' || line.state === 'slow';
  return (
    <span className={cn('whitespace-nowrap', isWrong && 'font-medium')}>
      {line.state === 'slow' && line.latency_ms !== null && `${words.carrierSlow} `}
      {carrierText(line, words)}
    </span>
  );
}

/** What was wrong and when, and of which times nobody knows it: to the minute what was measured, and the rest by cells. */
function Sentences({ node, day }: { readonly node: Node; readonly day: Day }) {
  const words = useWording().nodes;
  const wording = useComponentWording();
  const now = useNow(1000);
  const troubles = allTroublesOf(node, day);
  const gaps = gapsOf(day, troubles);
  if (troubles.length + gaps.length === 0) return null;
  const list = 'flex flex-col gap-3 text-balance break-keep wrap-anywhere';
  return (
    <div className="flex flex-col gap-6">
      {troubles.length > 0 && (
        <ul aria-label={words.overview.troubles.name} className={list}>
          {troubles.map((trouble, index) => (
            <li key={index} className={trouble.to === null ? 'font-medium' : 'text-muted-foreground'}>
              {troubleText(trouble, now, words, wording)}
            </li>
          ))}
        </ul>
      )}
      {gaps.length > 0 && (
        <ul aria-label={words.connectivity.gaps} className={cn(list, 'text-muted-foreground')}>
          {gaps.map((gap, index) => (
            <li key={index}>{gapText(gap, now, words, wording)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** What the node measures now, so that it can be seen which target drags its carrier down. */
function Targets({ day }: { readonly day: Day }) {
  const words = useWording().nodes;
  const { connectivity } = words;
  const targets = carrierNames.flatMap((carrier) => day.carriers[carrier].targets.map((one) => ({ ...one, carrier })));
  const names = targetNames(targets);
  if (targets.length === 0) return null;
  return (
    <table aria-label={connectivity.targets} className="w-full text-left tabular-nums">
      <thead className="text-muted-foreground">
        <tr>
          <Head>{connectivity.carrier}</Head>
          <Head>{connectivity.target}</Head>
          <Head isNumber>{connectivity.availability}</Head>
          <Head isNumber>{connectivity.now}</Head>
        </tr>
      </thead>
      <tbody>
        {targets.map((target, index) => (
          <tr key={target.id} className="align-baseline">
            <td className="py-2 pr-4 whitespace-nowrap text-muted-foreground">{words.carriers[target.carrier]}</td>
            <th scope="row" className="w-full py-2 font-normal wrap-anywhere">
              <bdi>{names[index]}</bdi>
            </th>
            <td className="py-2 pl-4 text-right">
              {target.availability_percent === null ? '–' : percentOf(target.availability_percent)}
            </td>
            <td className="py-2 pl-4 text-right">
              <Reading line={target} words={words} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const Head = ({ isNumber = false, children }: { readonly isNumber?: boolean; readonly children: string }) => (
  <th scope="col" className={cn('py-2 font-normal whitespace-nowrap', isNumber ? 'pl-4 text-right' : 'pr-4')}>
    {children}
  </th>
);
