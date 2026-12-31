import { ordinaryNode } from '../nodes.ts';
import type { Row, Values } from '../table.ts';

/** What JSON can hold. */
export type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };
export type Config = Readonly<Record<string, Json>>;

/** The names of the formats, as an app asks for them. */
export type Format = 'clash' | 'stash' | 'cmfa' | 'calsh-hako' | 'surge';
/** cmfa and calsh-hako put the nodes of clash into other profiles, so most themes are not asked for in them. */
export const clashes: readonly Format[] = ['clash', 'stash'];
export const all: readonly Format[] = [...clashes, 'surge'];
export const every: readonly Format[] = [...all, 'cmfa', 'calsh-hako'];

export interface ThemeNode {
  readonly name: string;
  readonly values: Values<'node'>;
}

/**
 * Some nodes in a group of their own and one customer who sees them and nothing else. So an answer is short, and
 * a difference in it points to one thing. The number is the group, and is part of the numbers of the nodes and of the
 * customer; once used, it stays with the theme.
 */
export interface Theme {
  readonly number: number;
  readonly name: string;
  readonly about: string;
  /** In which formats somebody has to look at it. */
  readonly formats: readonly Format[];
  /** What required.ts of the recorder calls it, without the format in front. */
  readonly shows: readonly string[];
  readonly nodes: readonly ThemeNode[];
  /** What is not usual about the customer. */
  readonly customer?: Values<'user'>;
  /** Settings of config/.config.php that the theme needs. */
  readonly config?: Config;
}

export const customerOf = ({ number }: Pick<Theme, 'number'>): number => 20_000 + number;
const nodeOf = (theme: number, index: number): number => theme * 100 + index + 1;

/** The nodes come one level higher each, because the panel sorts by the level and then by the name. */
export const nodesOf = ({ number, nodes }: Theme): readonly Row<'node'>[] => {
  if (nodes.length > 99) throw new Error(`the theme ${number} has more nodes than numbers`);
  return nodes.map(({ name, values }, index) => ({
    ...ordinaryNode(nodeOf(number, index)),
    name,
    node_group: String(number),
    node_class: String(index + 1),
    ...values,
  }));
};

export const kinds = {
  shadowsocks: '0',
  ss2022: '1',
  tuic: '2',
  wireguard: '3',
  vmess: '11',
  vless: '12',
  trojan: '14',
  hysteria2: '15',
  /** The old panel has no such kind. */
  unknown: '99',
} as const;
export type Kind = keyof typeof kinds;

export const node = (name: string, kind: Kind, config: Config | string, more: Values<'node'> = {}): ThemeNode => ({
  name,
  values: {
    sort: kinds[kind],
    custom_config: typeof config === 'string' ? config : JSON.stringify(config),
    ...more,
  },
});
