import { cn } from 'cn';
import type { ReactNode } from 'react';
import AlertTriangle from 'reicon-react/icons/AlertTriangle';
import Lock from 'reicon-react/icons/Lock';
import { Icon } from '../../../../components/icon.tsx';
import { EmptyState } from '../../../../components/states.tsx';
import { Empty, EmptyTitle } from '../../../../ui/empty.tsx';
import { useWording, type Wording } from '../../../wording/index.ts';
import { Answer } from '../answer.tsx';
import type { WholeNode } from '../answers.ts';
import type { PartProps } from '../part.ts';
import { settingsOf, type Setting, type Shown, type Single } from './shown.ts';

type Words = Wording['nodes']['settings'];

/** Where the address of a node leads to, and the settings of its protocol. What is secret the panel never sends. */
export function Settings({ whole }: PartProps) {
  const words = useWording().nodes.settings;
  return (
    <Answer to={whole} rows={5} failed={words.failed}>
      {(node) => (
        <div className="flex flex-col gap-6">
          <Resolved node={node} words={words} />
          <Protocol node={node} words={words} />
        </div>
      )}
    </Answer>
  );
}

function Resolved({ node, words }: { readonly node: WholeNode; readonly words: Words }) {
  const { ipv4, ipv6, none } = words.resolved;
  const addressOf = (address: string | null): Single =>
    address === null ? { is: 'word', word: none } : { is: 'text', text: address };
  return (
    <List
      settings={[
        { name: ipv4, shown: addressOf(node.resolved.ipv4) },
        { name: ipv6, shown: addressOf(node.resolved.ipv6) },
      ]}
      words={words}
    />
  );
}

function Protocol({ node, words }: { readonly node: WholeNode; readonly words: Words }) {
  const found = settingsOf(node, words);
  if ('settings' in found) return <List settings={found.settings} words={words} />;
  const title = words.problems[found.problem];
  if (found.problem === 'empty') return <EmptyState title={title} />;
  return (
    <Empty>
      <div className="flex flex-col items-center gap-2">
        <Icon of={AlertTriangle} />
        <EmptyTitle className="font-medium">{title}</EmptyTitle>
      </div>
    </Empty>
  );
}

/** What is further in than this stands no further in, so that a phone has room for it. */
const deepest = 3;

function List({
  settings,
  words,
  depth = 0,
}: {
  readonly settings: readonly Setting[];
  readonly words: Words;
  readonly depth?: number;
}) {
  return (
    // no wider than the eye gets from a name to its value
    <dl className="flex max-w-120 flex-col">
      {settings.map(({ name, shown }, index) =>
        shown.is === 'group' ? (
          <div key={index} className="pt-4">
            <dt className="py-2 font-medium wrap-anywhere">
              <bdi>{name}</bdi>
            </dt>
            <dd className={depth < deepest ? 'pl-4' : undefined}>
              <List settings={shown.settings} words={words} depth={depth + 1} />
            </dd>
          </div>
        ) : (
          // A value that does not fit beside its name stands below it. All of them end at the same edge, and only what
          // needs several lines has the whole width
          <div
            key={index}
            className={cn(
              'flex flex-wrap items-baseline gap-x-6 gap-y-1 py-2',
              settings[index - 1]?.shown.is === 'group' && 'mt-4',
            )}
          >
            <dt className="max-w-full text-muted-foreground wrap-anywhere">
              <bdi>{name}</bdi>
            </dt>
            <dd className="flex max-w-full grow flex-col items-end wrap-anywhere">
              <Value of={shown} words={words} />
            </dd>
          </div>
        ),
      )}
    </dl>
  );
}

function Value({
  of: shown,
  words,
}: {
  readonly of: Exclude<Shown, { is: 'group' }>;
  readonly words: Words;
}): ReactNode {
  switch (shown.is) {
    case 'text':
      // as it is stored, with every space and every line of it
      return <bdi className="whitespace-pre-wrap tabular-nums">{shown.text}</bdi>;
    case 'word':
      return <span className="text-muted-foreground">{shown.word}</span>;
    case 'hidden':
      return (
        <span className="flex flex-wrap items-baseline gap-x-2">
          {shown.host !== null && <bdi>{shown.host}</bdi>}
          {/* the icon is higher than a line, and its row is like the others */}
          <span className="flex h-5 items-baseline gap-1 text-muted-foreground">
            <Icon of={Lock} className="self-center" />
            {shown.host === null ? words.hidden : words.restHidden}
          </span>
        </span>
      );
    case 'list':
      return (
        <ul className="flex flex-col items-end gap-2">
          {shown.items.map((item, index) => (
            <li key={index}>
              <Value of={item} words={words} />
            </li>
          ))}
        </ul>
      );
  }
}
