import { amountOf } from '../../components/bytes.ts';
import type { Column, Filter } from '../../components/data-table/column.ts';
import type { ListState } from '../../components/data-table/address.ts';
import { inOrder } from '../../components/in-order.ts';
import type { Wording } from '../wording/index.ts';
import type { Carrier, CarrierName } from './answers.ts';
import { kindOf, kinds, rankOf, type Node } from './condition.ts';
import { NodeState } from './node-state.tsx';

type Words = Wording['nodes'];

/** A carrier that does not answer takes longest of all. What nobody knows is not sorted. */
const delayOf = ({ state, latency_ms }: Carrier): number | null =>
  state === 'down' ? Number.MAX_SAFE_INTEGER : latency_ms;

/** How a carrier is reached: in milliseconds, or in a word when there are none. */
export function carrierText({ state, latency_ms }: Carrier, words: Words): string {
  if (state === 'down') return words.carrierDown;
  if (state === 'unknown') return words.unmeasured;
  if (state === 'not_tested') return words.notTested;
  if (latency_ms !== null) return `${Math.round(latency_ms)} ms`;
  return state === 'slow' ? words.carrierSlow : words.carrierOk;
}

function CarrierCell({ carrier, words }: { readonly carrier: Carrier; readonly words: Words }) {
  const text = carrierText(carrier, words);
  if (carrier.state !== 'down' && carrier.state !== 'slow') return text;
  return (
    <span className="font-medium text-foreground">
      {carrier.state === 'slow' && text !== words.carrierSlow && <span className="sr-only">{words.carrierSlow}</span>}
      {text}
    </span>
  );
}

/** An amount of traffic. Units are not equally wide, so they have a place of their own, and the numbers line up. */
function Amount({ bytes }: { readonly bytes: number }) {
  const text = amountOf(bytes);
  const end = text.lastIndexOf(' ');
  return (
    <>
      {text.slice(0, end)} <span className="inline-block w-5 text-left">{text.slice(end + 1)}</span>
    </>
  );
}

const carrier = (name: CarrierName, words: Words): Column<Node> => ({
  id: name,
  header: words.columns[name],
  // what was measured before a node was hidden is no alarm
  value: (node) => (node.visible ? delayOf(node.carriers[name]) : null),
  cell: (node) => (node.visible ? <CarrierCell carrier={node.carriers[name]} words={words} /> : '–'),
  sortable: true,
  numeric: true,
  width: 5.5,
  // one of them alone would look as if the others were fine
  givesWay: 3,
});

export const columnsOf = (words: Words): readonly Column<Node>[] => [
  {
    id: 'name',
    header: words.columns.name,
    value: (node) => node.label,
    // a name in letters that run from right to left stays in its place
    cell: (node) => <bdi>{node.label}</bdi>,
    sortable: true,
    phone: 'title',
  },
  {
    id: 'state',
    header: words.columns.state,
    value: rankOf,
    cell: (node) => <NodeState node={node} />,
    sortable: true,
    width: 8,
    phone: 'state',
  },
  carrier('telecom', words),
  carrier('unicom', words),
  carrier('mobile', words),
  {
    id: 'users',
    header: words.columns.users,
    value: (node) => node.status.users_online,
    sortable: true,
    numeric: true,
    width: 5,
    phone: 'detail',
    phoneText: (node) => words.users(node.status.users_online),
  },
  {
    id: 'traffic',
    header: words.columns.traffic,
    value: (node) => node.traffic.used_bytes,
    cell: (node) => <Amount bytes={node.traffic.used_bytes} />,
    sortable: true,
    numeric: true,
    width: 7,
    givesWay: 2,
  },
  {
    id: 'limit',
    header: words.columns.limit,
    value: (node) => node.traffic.limit_bytes,
    cell: ({ traffic: { limit_bytes: limit } }) => (limit === null ? words.noLimit : <Amount bytes={limit} />),
    numeric: true,
    width: 7,
    givesWay: 1,
  },
];

/** The countries in Chinese, as the browser knows them. One that it does not know stays a code. */
export const countries = new Intl.DisplayNames(['zh-CN'], { type: 'region', style: 'short', fallback: 'code' });

const isCountry = (value: string): boolean => /^([A-Z]{2}|none)$/.test(value);
const isNumber = (value: string): boolean => /^(0|[1-9]\d{0,4})$/.test(value);
const isKind = (value: string): boolean => kinds.some((kind) => kind === value);

/**
 * The filters. For a country, a level or a group there are as many choices as the nodes have, and what an address asks
 * for besides: a filter that finds nothing must still be there to be taken away. Nodes are seldom waited for, and that
 * is a choice only then.
 */
export function filtersOf(words: Words, nodes: readonly Node[], { filters: chosen }: ListState): Filter<Node>[] {
  const { filters } = words;
  const choices = (id: string, value: (node: Node) => string, label: (value: string) => string) => ({
    id,
    value,
    options: [...new Set([...nodes.map(value), ...(chosen[id] ?? [])])]
      .map((one) => ({ value: one, label: label(one) }))
      .sort((a, b) => inOrder(a.label, b.label)),
  });
  const fixed = (labels: Readonly<Record<string, string>>) =>
    Object.entries(labels).map(([value, label]) => ({ value, label }));
  return [
    {
      id: 'state',
      label: filters.state,
      value: (node) => kindOf(node) ?? [],
      options: kinds
        .filter((kind) => kind !== 'awaited' || [...(chosen['state'] ?? []), ...nodes.map(kindOf)].includes(kind))
        .map((kind) => ({ value: kind, label: words.kinds[kind] })),
      accepts: isKind,
    },
    { id: 'protocol', label: filters.protocol, value: (node) => node.protocol, options: fixed(filters.protocols) },
    {
      ...choices(
        'country',
        (node) => node.country ?? 'none',
        (code) => (code === 'none' ? filters.noCountry : isCountry(code) ? (countries.of(code) ?? code) : code),
      ),
      label: filters.country,
      accepts: isCountry,
    },
    { ...choices('level', (node) => String(node.level), filters.levelOf), label: filters.level, accepts: isNumber },
    { ...choices('group', (node) => String(node.group), filters.groupOf), label: filters.group, accepts: isNumber },
    {
      id: 'visible',
      label: filters.visible,
      value: (node) => String(node.visible),
      options: fixed({ true: filters.isVisible, false: filters.isHidden }),
    },
  ];
}
