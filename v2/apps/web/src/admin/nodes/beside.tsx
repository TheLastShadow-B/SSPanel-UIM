import { useEffect, useEffectEvent, useRef, useState, type ReactNode, type RefCallback } from 'react';
import { isBusy, isLost, isSignedOut } from '../../api/ask-again.ts';
import { failedWith } from '../../api/problem.ts';
import type { Load } from '../../components/data-table/data-table.tsx';
import { useOpenPart } from '../../components/data-table/use-list-address.ts';
import { NewsReader, useNews } from '../../components/news.tsx';
import { SidePanel, type Neighbours } from '../../components/side-panel.tsx';
import { EmptyState, FailedState, LoadingRows } from '../../components/states.tsx';
import { useRoomBeside } from '../../components/use-media.ts';
import { useNow } from '../../components/use-now.ts';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../ui/tabs.tsx';
import { useWording } from '../wording/index.ts';
import type { Node } from './condition.ts';
import { Freshness } from './freshness.tsx';
import { NodeState } from './node-state.tsx';
import { notSaidByList, type Asked } from './one/how-old.ts';
import type { PartName } from './one/part.ts';
import { parts } from './one/parts.ts';
import { everyMinute, useConnectivity, useWhole, type Question } from './one/questions.ts';

const [firstPart, ...otherParts] = parts;
const partNames: readonly [PartName, ...PartName[]] = [firstPart.name, ...otherParts.map(({ name }) => name)];

/** The place beside the list, where one node is open: its name and its state, and one of its parts. */
export function Beside({
  openId,
  load,
  asked,
  isSigningIn,
  onSignIn,
  outage,
  onClose,
  neighbours,
  onStep,
  news,
}: {
  /** As the address has it, so it can be anything. */
  readonly openId: string | null;
  /** What the page knows about all nodes. */
  readonly load: Load<Node>;
  /** How old that is, once it is there. */
  readonly asked: Asked | undefined;
  /** The window is open that asks for the password, so nothing that was asked is on its way. */
  readonly isSigningIn: boolean;
  readonly onSignIn: () => void;
  /** Says that many nodes stopped together. It is seen here only where the node covers the list. */
  readonly outage: ReactNode;
  readonly onClose: () => void;
  readonly neighbours: Neighbours;
  readonly onStep: (id: string) => void;
  /** What is read out while the node is open. */
  readonly news: string;
}) {
  const words = useWording().nodes;
  const listed = load.state === 'ready' ? load.rows.find(({ id }) => String(id) === openId) : undefined;
  const whole = useWhole(listed?.id);
  // the list may hear only later that it is gone
  const node = failedWith(whole.error, 'not_found') ? undefined : listed;
  const { part, show } = useOpenPart(partNames);
  const shows = parts.find(({ name }) => name === part)?.shows ?? [];
  const connectivity = useConnectivity(node, shows.includes('connectivity'));
  const questions = { whole, connectivity };
  useTriesAgain(asked, [whole, connectivity]);

  // a node that goes while it is open keeps its name, so that it can be said which one is gone
  const [last, setLast] = useState<Node>();
  if (listed && listed !== last) setLast(listed);
  const gone = !node && last && String(last.id) === openId ? last : undefined;
  // a node is gone once, so its number tells this news from others as well as a time does
  const goneNews = useNews(gone?.id, gone ? words.news.gone(words.news.named([gone.label])) : '', true);

  const content = useContent(`${openId ?? ''} ${part}`);
  return (
    <SidePanel
      open={openId !== null}
      item={openId}
      onClose={onClose}
      neighbours={neighbours}
      onStep={onStep}
      notice={
        asked && (
          <HowOld
            nodes={load.state === 'ready' ? load.rows : []}
            list={asked}
            own={node ? shows.map((name) => questions[name]) : []}
            isSigningIn={isSigningIn}
            onSignIn={onSignIn}
            outage={outage}
          />
        )
      }
      title={(node ?? gone)?.label ?? words.node}
      status={node && <NodeState node={node} />}
    >
      <div {...content}>
        {node ? (
          <Tabs
            value={part}
            onValueChange={(value: PartName) => {
              show(value);
            }}
          >
            <TabsList>
              {parts.map(({ name }) => (
                <TabsTrigger key={name} value={name}>
                  {words.parts[name]}
                </TabsTrigger>
              ))}
            </TabsList>
            {parts.map(({ name, Part }) => (
              <TabsContent key={name} value={name}>
                <Part node={node} whole={whole} connectivity={connectivity} show={show} />
              </TabsContent>
            ))}
          </Tabs>
        ) : load.state === 'loading' ? (
          <LoadingRows rows={3} note={load.note} />
        ) : load.state === 'failed' ? (
          <FailedState title={words.failed} error={load.error} onRetry={load.retry} />
        ) : (
          <EmptyState title={gone ? words.open.gone : words.open.missing} />
        )}
      </div>
      <NewsReader text={news} />
      <NewsReader text={goneNews.text} />
    </SidePanel>
  );
}

/**
 * What was lost on the way is asked for again with the next answer of the list, and that once: the connection can be gone
 * for a moment between two questions of the list, which notices nothing then. After the list itself had no answer,
 * everything that failed is asked for again. Who is busy or signed out is left alone.
 */
export function useTriesAgain(list: Asked | undefined, own: readonly Question<unknown>[]): void {
  // each answer has a time of its own
  const answeredAt = list?.error === null ? list.at : undefined;
  const wasAway = useRef(false);
  const again = useEffectEvent(() => {
    for (const { isError, error, refetch } of own) {
      if (!isError || isBusy(error) || isSignedOut(error)) continue;
      if (wasAway.current || isLost(error)) void refetch();
    }
  });
  useEffect(() => {
    if (answeredAt !== undefined) again();
    wasAway.current = answeredAt === undefined;
  }, [answeredAt]);
}

/**
 * How old what is shown is. Where the node covers the list, that is the state of the nodes too, and what is said of many
 * of them stands here as well. Beside the list only what the node has alone is meant, as far as the list does not say it
 * already.
 */
function HowOld({
  nodes,
  list,
  own,
  isSigningIn,
  onSignIn,
  outage,
}: {
  readonly nodes: readonly Node[];
  readonly list: Asked;
  /** What the open part shows. What it does not show may be old, and nobody has to hear that. */
  readonly own: readonly Question<unknown>[];
  readonly isSigningIn: boolean;
  readonly onSignIn: () => void;
  readonly outage: ReactNode;
}) {
  const words = useWording().nodes.freshness;
  const isBeside = useRoomBeside();
  const now = useNow(1000);
  const ofNode = own.flatMap(({ data, isFetching, error }) =>
    data ? [{ at: data.at, isAsking: isFetching, error, every: everyMinute }] : [],
  );
  return (
    <Freshness
      // the list has a place of this name already
      name={isBeside ? words.ofOne : words.name}
      nodes={isBeside ? [] : nodes}
      asked={isBeside ? notSaidByList(ofNode, list, now) : [list, ...ofNode]}
      isSigningIn={isSigningIn}
      onSignIn={onSignIn}
      note={isBeside ? undefined : outage}
    />
  );
}

/**
 * What is open begins at its top. And what has the keyboard can go with the next answer or the next node: then the node
 * itself has it, so that the keys still work and a screen reader is not lost.
 */
function useContent(shown: string) {
  const content = useRef<HTMLDivElement | null>(null);
  const hasKeyboard = useRef(false);
  useEffect(() => {
    content.current?.closest('[data-slot="side-panel-content"]')?.scrollTo(0, 0);
  }, [shown]);
  const ref: RefCallback<HTMLDivElement> = (element) => {
    content.current = element;
    if (!element) return;
    const watcher = new MutationObserver(() => {
      if (!hasKeyboard.current || document.activeElement !== document.body) return;
      hasKeyboard.current = false;
      element.closest<HTMLElement>('[data-slot="side-panel"]')?.focus();
    });
    watcher.observe(element, { childList: true, subtree: true });
    return () => {
      watcher.disconnect();
      content.current = null;
    };
  };
  return {
    ref,
    onFocus: () => {
      hasKeyboard.current = true;
    },
    onBlur: () => {
      hasKeyboard.current = false;
    },
  };
}
