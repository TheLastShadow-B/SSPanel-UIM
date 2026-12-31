import { moment } from '@panel/dataset';
import { ask, type AnswerOf, type Case, type CaseFile } from '../../case.ts';

const tagOf = (answerOf: AnswerOf, name: string): string => {
  const tag = answerOf(name).headers.find((header) => header.name === 'ETag')?.value;
  if (tag === undefined) throw new Error(`the answer "${name}" has no ETag`);
  return tag;
};

const routes = [
  ['node-info', '/nodes/11/info', ''],
  ['users', '/users', 'node_id=7'],
  ['detect-rules', '/func/detect_rules', ''],
] as const;

const forms: readonly (readonly [name: string, about: string, form: (tag: string) => string, show?: string])[] = [
  ['wrong', 'another tag', () => 'W/"0123456789abcdef"', 'etag-wrong'],
  ['any', 'a star, which stands for any tag', () => '*', 'etag-wrong'],
  ['strong', 'the same tag without the sign for a weak one', (tag) => tag.slice(2), 'etag-wrong'],
  ['bare', 'the same tag without quotes', (tag) => tag.slice(3, -1), 'etag-wrong'],
  ['first-of-two', 'the same tag, then another', (tag) => `${tag}, "other"`, 'etag-several'],
  ['last-of-two', 'another tag, then the same', (tag) => `"other", ${tag}`, 'etag-several'],
  ['empty', 'no value', () => '', 'etag-wrong'],
];

export const etag: CaseFile = {
  name: 'etag',
  cases: () => [
    ...routes.flatMap(([route, path, query]): readonly Case[] => [
      { name: `${route}-first`, about: 'an answer with its tag', shows: ['etag-first'], request: ask(path, query) },
      {
        name: `${route}-same`,
        about: 'the same tag comes back',
        shows: ['etag-same'],
        request: (answerOf) => ask(path, query, { 'If-None-Match': tagOf(answerOf, `${route}-first`) }),
      },
    ]),
    ...forms.map(([name, about, form, show]): Case => ({
      name: `node-info-${name}`,
      about,
      shows: show === undefined ? [] : [show],
      request: (answerOf) => ask('/nodes/11/info', '', { 'If-None-Match': form(tagOf(answerOf, 'node-info-first')) }),
    })),
    {
      name: 'node-info-changed',
      about: 'the tag of an answer that has changed since',
      shows: ['etag-wrong'],
      config: { appName: 'Another name' },
      request: (answerOf) => ask('/nodes/11/info', '', { 'If-None-Match': tagOf(answerOf, 'node-info-first') }),
    },
    {
      name: 'users-changed',
      about: 'a second later the list is another one, so the tag does not fit',
      shows: ['etag-wrong'],
      clock: moment + 1,
      request: (answerOf) => ask('/users', 'node_id=7', { 'If-None-Match': tagOf(answerOf, 'users-first') }),
    },
    {
      name: 'users-head',
      about: 'HEAD with the same tag',
      shows: ['etag-same', 'head'],
      request: (answerOf) => ({
        ...ask('/users', 'node_id=7', { 'If-None-Match': tagOf(answerOf, 'users-first') }),
        method: 'HEAD',
      }),
    },
    {
      name: 'probe-config-any',
      about: 'the measuring settings have no tag',
      request: ask('/nodes/1/tcp-probe', '', { 'If-None-Match': '*' }),
    },
  ],
};
