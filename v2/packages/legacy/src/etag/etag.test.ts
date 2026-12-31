import { expect, test } from 'vitest';
import { etagOf, matchesEtag } from './etag.ts';

test('an ETag is the same only when all of the header is', () => {
  const etag = etagOf('[]');
  expect(etag).toMatch(/^W\/"[0-9a-f]{16}"$/);
  expect(matchesEtag(etag, etag)).toBe(true);
  for (const header of [undefined, null, '', '*', etag.slice(2), `${etag}, ${etag}`]) {
    expect(matchesEtag(etag, header)).toBe(false);
  }
});
