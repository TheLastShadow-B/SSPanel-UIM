import { expect, test } from 'vitest';
import { phpArray, phpQuery } from './query.ts';

// PHP 8.4.29 gave these answers: parse_str() of each query
test.each([
  ['key=a&node_id=7', { key: 'a', node_id: '7' }],
  ['key=wrong&key=right', { key: 'right' }],
  ['key', { key: '' }],
  ['key=', { key: '' }],
  ['key=a=b', { key: 'a=b' }],
  ['&&key=a&', { key: 'a' }],
  ['=a', {}],
  ['k%65y=a%2Db', { key: 'a-b' }],
  ['key=a+b%2Bc', { key: 'a b+c' }],
  ['key=100%&x=%4&y=%zz', { key: '100%', x: '%4', y: '%zz' }],
  ['key=%E4%B8%AD', { key: '中' }],
  ['node.id=1&node id=2', { node_id: '2' }],
  ['+ +key=a', { key: 'a' }],
  ['key%00more=a', { key: 'a' }],
  ['key[]=a', { key: phpArray }],
  ['key[x]=a', { key: phpArray }],
  ['key%5B%5D=a', { key: phpArray }],
  ['key=a&key[]=b', { key: phpArray }],
  ['key[]=a&key=b', { key: 'b' }],
  ['key[x=a', { key_x: 'a' }],
  ['key[x.y[z=a', { key_x_y_z: 'a' }],
  ['[x]=a', {}],
  ['[x=a', {}],
  ['KEY=a', { KEY: 'a' }],
])('%s', (query, expected) => {
  expect(Object.fromEntries(phpQuery(query))).toEqual(expected);
});
