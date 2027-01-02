import { useState } from 'react';
import { isBusy } from '../../api/ask-again.ts';
import { agoText } from '../../components/ago.tsx';
import { DataTable, type Load } from '../../components/data-table/data-table.tsx';
import { emptyList } from '../../components/data-table/address.ts';
import { rulesOf, useListAddress, useOpenItem } from '../../components/data-table/use-list-address.ts';
import { NewsReader, useNews } from '../../components/news.tsx';
import type { Neighbours } from '../../components/side-panel.tsx';
import { useComponentWording } from '../../components/wording.ts';
import { useIsSigningIn } from '../../session/context.ts';
import { PageHeader } from '../../shell/page-header.tsx';
import { useWording } from '../wording/index.ts';
import { Beside } from './beside.tsx';
import { columnsOf, filtersOf } from './columns.tsx';
import type { Node } from './condition.ts';
import { Freshness } from './freshness.tsx';
import { newsText } from './node-news.ts';
import { OutageNote } from './outage-note.tsx';
import { Summary } from './summary.tsx';
import { useNodes } from './use-nodes.ts';

const idOf = (node: Node): string => String(node.id);
const nameOf = (node: Node): string => node.label;
const searchIn = (node: Node): readonly string[] => [node.label, node.address];
const gone = (node: Node): Node => ({ ...node, isGone: true });

/** The operator's list of nodes: which of them need somebody, and any of them in a few letters. */
export function Page() {
  const wording = useWording();
  const words = wording.nodes;
  const componentWording = useComponentWording();
  const query = useNodes();
  const ask = (): void => {
    void query.refetch();
  };
  const known = query.data;
  const nodes = known?.nodes ?? [];
  const load: Load<Node> = known
    ? { state: 'ready', rows: known.nodes, at: known.at }
    : query.isError
      ? { state: 'failed', error: query.error, retry: ask }
      : { state: 'loading', note: isBusy(query.failureReason) ? words.busy : undefined };

  const columns = columnsOf(words);
  const [list, setList] = useListAddress(rulesOf(columns, filtersOf(words, [], emptyList)));
  const { openId, open } = useOpenItem();
  const [neighbours, setNeighbours] = useState<Neighbours>({ previous: null, next: null });
  const text = known ? newsText(known.news, openId, words, (time) => agoText(known.at - time, componentWording)) : '';
  const news = useNews(known?.at, text, openId !== null);

  const asked = known && { at: known.at, isAsking: query.isFetching, error: query.error };
  const isSigningIn = useIsSigningIn();
  const outage = known?.outage && <OutageNote outage={known.outage} />;
  return (
    <div className="flex">
      <div className="min-w-0 flex-1">
        <PageHeader title={wording.menu.nodes} />
        {nodes.length > 0 && (
          <div className="-mt-6">
            <Summary nodes={nodes} list={list} onListChange={setList} />
            {/* its room is always there: it comes and goes with an answer, and no row may move for that */}
            <div className="flex min-h-12 items-start">{outage}</div>
          </div>
        )}
        <DataTable
          name={wording.menu.nodes}
          load={load}
          columns={columns}
          filters={filtersOf(words, nodes, list)}
          searchIn={searchIn}
          rowId={idOf}
          rowName={nameOf}
          list={list}
          onListChange={setList}
          openId={openId}
          onOpen={(node) => {
            open(idOf(node));
          }}
          onNeighboursChange={setNeighbours}
          gone={gone}
          empty={{ title: words.none }}
          failedTitle={words.failed}
        />
        {asked && <Freshness nodes={nodes} asked={[asked]} isSigningIn={isSigningIn} onSignIn={ask} />}
        <NewsReader text={news.isInItem ? '' : news.text} />
      </div>
      <Beside
        openId={openId}
        load={load}
        onClose={() => {
          open(null);
        }}
        neighbours={neighbours}
        onStep={open}
        asked={asked}
        isSigningIn={isSigningIn}
        onSignIn={ask}
        outage={outage}
        news={news.isInItem ? news.text : ''}
      />
    </div>
  );
}
