import { etagOf } from '../etag/etag.ts';
import { toPhpJsonInside } from '../json/json.ts';
import type { PhpArrayValue } from '../value/value.ts';

/**
 * The answer to a node (ResponseHelper::successWithDataEtag): json_encode(['ret' => 1, 'data' => $data])
 * and the ETag of the data part alone. The data is encoded once, for both.
 *
 * PHP encodes the data by itself for the ETag, and then again inside the body. Data of exactly 512
 * levels gets through the first and not the second, so the limit here is that of the body. (PHP
 * would still answer 304 to the ETag of such data, but it can never have sent one.)
 */
export function nodeAnswer(data: PhpArrayValue): { readonly body: string; readonly etag: string } {
  const json = toPhpJsonInside(1, data);
  return { body: `{"ret":1,"data":${json}}`, etag: etagOf(json) };
}
