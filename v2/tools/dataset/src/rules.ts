import type { Random } from './random.ts';
import type { Row } from './table.ts';

/** What customers may not do over a node. The nodes get this list and look for the patterns. */
const written: readonly (readonly [name: string, text: string, regex: string, type: 0 | 1])[] = [
  ['BitTorrent', '不允许 BT 下载', String.raw`(torrent|\.torrent|peer_id=|info_hash|get_peers)`, 1],
  ['邮件 "垃圾"', '滥发邮件 / spam', String.raw`^(smtp|mail)\.example\.com:(25|465|587)$`, 1],
  ['Hexadecimal', 'bytes', '13426974546f7272656e74', 0],
  ['Characters', String.raw`it's "quoted" \ and / slashed`, String.raw`[\u4e00-\u9fa5]\/\\"'<&>🐰`, 1],
  ['', '', '', 0],
  ['2026-03-01', 'true', '007', 1],
  ['long', '长'.repeat(255), 'a'.repeat(255), 1],
];

export function rules(random: Random, count: number): readonly Row<'detect_list'>[] {
  const seeded = Array.from({ length: count }, (_, index): (typeof written)[number] => [
    `Rule ${index + 1}`,
    'made from the seed',
    String.raw`(^|\.)${random.pick(['ads', 'games', 'files'])}-${random.whole(1, 999)}\.example\.(com|net)$`,
    random.pick([0, 1]),
  ]);
  return [...written, ...seeded].map(([name, text, regex, type], index) => ({
    id: String(index + 1),
    name,
    text,
    regex,
    type: String(type),
  }));
}

/** Rules that were broken before. */
export const brokenRules = (moment: number): readonly Row<'detect_log'>[] =>
  [2, 3, 2].map((customer, index) => ({
    id: String(index + 1),
    user_id: String(customer),
    list_id: String(index + 1),
    datetime: String(moment - 3600 * (index + 1)),
    node_id: '5',
    status: '0',
  }));
