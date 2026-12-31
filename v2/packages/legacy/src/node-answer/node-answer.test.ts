import { expect, test } from 'vitest';
import { etagOf, nodeAnswer, PhpEncodeError, toPhpJson, type PhpArrayValue } from '../index.ts';

/** Lists in lists, so many levels in all. */
function nested(levels: number): PhpArrayValue {
  let value: PhpArrayValue = [];
  for (let level = 1; level < levels; level++) value = [value];
  return value;
}

test('the body holds the data, and the ETag is that of the data alone', () => {
  const data = [{ id: 1, passwd: 'a/b' }];
  expect(nodeAnswer(data)).toEqual({
    body: String.raw`{"ret":1,"data":[{"id":1,"passwd":"a\/b"}]}`,
    etag: etagOf(toPhpJson(data)),
  });
});

test('the body is one level deeper than the data, and that level counts', () => {
  expect(nodeAnswer(nested(511)).body).toBe(`{"ret":1,"data":${'['.repeat(511)}${']'.repeat(511)}}`);
  expect(toPhpJson(nested(512))).toHaveLength(1024);
  expect(() => nodeAnswer(nested(512))).toThrow(PhpEncodeError);
});
