import xxhash from 'xxhash-wasm';

const hasher = await xxhash();

/**
 * The ETag of an answer (ResponseHelper::successWithDataEtag): the xxh64 of the JSON of its `data`
 * part alone. It takes that JSON, so that the caller encodes a long list only once.
 */
export const etagOf = (dataJson: string): string => `W/"${hasher.h64ToString(dataJson)}"`;

/**
 * Whether the answer is 304. The old panel compares the whole If-None-Match header with the ETag, so
 * a list of ETags, `*`, or the same ETag without `W/` does not match.
 */
export const matchesEtag = (etag: string, ifNoneMatch: string | null | undefined): boolean => ifNoneMatch === etag;
