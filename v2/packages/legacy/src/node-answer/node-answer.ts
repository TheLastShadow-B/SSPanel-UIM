import { etagOf } from '../etag/etag.ts';
import { toPhpJsonInside } from '../json/json.ts';
import type { PhpArrayValue } from '../value/value.ts';

export interface NodeAnswer {
  /** ASCII alone: json_encode writes every other character as \u and four digits. */
  readonly body: string;
  readonly etag: string;
}

const answerWith = (json: string): NodeAnswer => ({ body: `{"ret":1,"data":${json}}`, etag: etagOf(json) });

/**
 * The answer to a node (ResponseHelper::successWithDataEtag): json_encode(['ret' => 1, 'data' => $data])
 * and the ETag of the data part alone. The data is encoded once, for both.
 *
 * PHP encodes the data by itself for the ETag, and then again inside the body. Data of exactly 512
 * levels gets through the first and not the second, so the limit here is that of the body. (PHP
 * would still answer 304 to the ETag of such data, but it can never have sent one.)
 */
export const nodeAnswer = (data: PhpArrayValue): NodeAnswer => answerWith(toPhpJsonInside(1, data));

/**
 * The same for a list whose items were written before, each with toPhpJson: a long list is needed several times with
 * other items left out. An item may hold arrays, but this does not count how deep they are.
 */
export const nodeListAnswer = (items: readonly string[]): NodeAnswer => answerWith(`[${items.join(',')}]`);
