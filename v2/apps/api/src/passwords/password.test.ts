import { argon2, createHash } from 'node:crypto';
import { verify } from '@node-rs/bcrypt';
import { afterEach, expect, test, vi } from 'vitest';
import { phpHashes } from '../testing/php-hashes.ts';
import { checkPassword, pretendToCheck } from './password.ts';

// they do what they always do, and it can be seen what they were asked for
vi.mock('node:crypto', { spy: true });
vi.mock('@node-rs/bcrypt', { spy: true });
afterEach(() => {
  vi.resetAllMocks();
});

// `panel check sign-in` tries every password of every hash that PHP made; this is a small part of it
const some = phpHashes().filter(
  ({ form, name }) => !form.includes('cost 12') && ['Chinese', '73 bytes'].includes(name),
);

test('says of a password what PHP says of it', async () => {
  expect(some).toHaveLength(14);
  await Promise.all(
    some.map(async ({ form, name, salt, hash, right, wrong }) => {
      const say = (passwords: readonly string[]) => Promise.all(passwords.map((one) => checkPassword(one, hash, salt)));
      expect([form, name, ...new Set(await say(right))]).toEqual([form, name, 'right']);
      expect([form, name, ...new Set(await say(wrong))]).toEqual([form, name, 'wrong']);
    }),
  );
});

test('the salt counts for the kinds that have none of their own, and only for them', async () => {
  for (const { form, salt, hash, right } of some.filter(({ name }) => name === 'Chinese')) {
    const result = await checkPassword(right[0] ?? '', hash, `${salt}x`);
    expect([form, result]).toEqual([form, form.startsWith('SHA') ? 'wrong' : 'right']);
  }
});

test('argon2 is read with the least and with the most work that is allowed, and not with any more or less', async () => {
  // PHP made them of this password, and says that it is the right one
  const [least, longest, largest, ten] = [
    '$argon2id$v=19$m=8,t=1,p=1$M1JDMTlIbVlFckcuQU41WA$Q/RniVCsTOzmV2W5ky2akdQiSAFiWPaMdFMAsPTJAL8',
    '$argon2i$v=19$m=128,t=16,p=16$UFBtQ09JM0xGa3JZLmVwOQ$Z0q3GeNGjJcg2trMXvbw7AM4RLLNaciUZItolxz6BOU',
    '$argon2id$v=19$m=262144,t=1,p=1$Wm40aWxvMkJES1NHNXpWUA$oCxLqlWXqcNOTC905VhrAaMclPyk5d8BWOg9P9VgKLw',
    '$argon2id$v=19$m=64,t=10,p=2$UjBNT0dPbGR3a0o1alBSUg$ITaOQ1DTgQhiLyXo3dlG8b2wt+m/Yx0lb880zohGJ64',
  ] as const;
  for (const hash of [least, longest, largest, ten]) {
    expect([hash, await checkPassword('兔子', hash, '')]).toEqual([hash, 'right']);
    expect([hash, await checkPassword('兔', hash, '')]).toEqual([hash, 'wrong']);
  }
  for (const hash of [
    least.replace('m=8,', 'm=7,'),
    least.replace('t=1,', 't=0,'),
    least.replace('p=1$', 'p=0$'),
    longest.replace('m=128,', 'm=127,'),
    longest.replace('t=16,', 't=17,'),
    longest.replace('m=128,t=16,p=16$', 'm=136,t=16,p=17$'),
    largest.replace('m=262144,', 'm=262145,'),
  ]) {
    expect([hash, await checkPassword('兔子', hash, '')]).toEqual([hash, 'unreadable']);
  }
});

test('bcrypt is read with 4 to 16 rounds, and not with any more or less', async () => {
  // PHP made them of this password, and says that it is the right one
  const least = '$2y$04$TpKg.QZsfDSWHm8H0fYP9OHfXiW9gMEMjPXHhZcdPeyD10YsRdqYa';
  const most = '$2y$16$xzxj.FFIu8tIhK6IU1N5OukufxIXI27nel7lA/WQGG7Diim2iiV7a';
  expect(await checkPassword('兔子', least, '')).toBe('right');
  // 16 rounds take seconds, and more take far longer, so from here on nothing is calculated
  vi.mocked(verify).mockClear().mockResolvedValue(true);
  expect(await checkPassword('兔子', most, '')).toBe('right');
  expect(vi.mocked(verify).mock.calls).toEqual([[Buffer.from('兔子'), most]]);
  for (const hash of [least.replace('$04$', '$03$'), most.replace('$16$', '$17$')]) {
    expect([hash, await checkPassword('兔子', hash, '')]).toEqual([hash, 'unreadable']);
  }
  expect(verify).toHaveBeenCalledTimes(1);
});

test('a hash with something before or behind it cannot be read', async () => {
  const hashes = some.filter(({ name }) => name === 'Chinese');
  for (const { form, hash, salt, right } of hashes) {
    for (const text of [` ${hash}`, `0${hash}`, `${hash}\n`, `${hash} `, `${hash}$`]) {
      expect([form, text, await checkPassword(right[0] ?? '', text, salt)]).toEqual([form, text, 'unreadable']);
    }
  }
  expect(hashes.map(({ form }) => form).sort()).toEqual(expect.arrayContaining(['SHA-256', 'argon2id']));
});

test('what is damaged, unknown, or would take the server hours cannot be read', async () => {
  const bcrypt = some.find(({ form }) => form.startsWith('bcrypt'))?.hash ?? '';
  const argon2 = some.find(({ form }) => form === 'argon2id')?.hash ?? '';
  const sha = some.find(({ form }) => form === 'SHA-256')?.hash ?? '';
  const damaged = [
    '',
    'none',
    bcrypt.slice(0, -1),
    `${bcrypt}x`,
    `${bcrypt}\n`,
    ` ${bcrypt}`,
    bcrypt.replace('$2y$', '$2x$'),
    bcrypt.replace('$10$', '$03$'),
    bcrypt.replace('$10$', '$31$'),
    bcrypt.replace('$10$', '$1$'),
    argon2.slice(0, 60),
    argon2.replace('argon2id', 'argon2d'),
    argon2.replace('v=19', 'v=16'),
    argon2.replace('m=65536', 'm=4'),
    argon2.replace('m=65536', 'm=9999999'),
    argon2.replace('t=4', 't=0'),
    argon2.replace('t=4', 't=999'),
    argon2.replace('p=1', 'p=0'),
    sha.slice(1),
    sha.toUpperCase(),
    '$1$abcdefgh$1234567890123456789012',
    '*0',
  ];
  for (const text of damaged) expect([text, await checkPassword('兔子', text, '')]).toEqual([text, 'unreadable']);
});

test('pretending works with the hash of any account, a damaged one, or none', async () => {
  const forms = ['bcrypt', 'argon2i', 'argon2id', 'sha256', 'sha3'] as const;
  for (const method of forms) {
    // without an account to be like, the configured kind is taken, and that must be one that can be read
    await expect(pretendToCheck('兔子', ['none'], { method, salt: '' })).resolves.toBeUndefined();
  }
  for (const { hash } of some) {
    await expect(pretendToCheck('兔子', ['none', hash], { method: 'sha3', salt: '' })).resolves.toBeUndefined();
  }
});

/** What the functions that do the work were asked for since the last time: which kind, and how much of it. */
function work(): readonly unknown[] {
  const done = [
    ...vi.mocked(verify).mock.calls.map(([, hash]) => ['bcrypt', hash.slice(0, 7), hash.length]),
    ...vi
      .mocked(argon2)
      .mock.calls.map(([kind, { nonce, memory, passes, parallelism, tagLength }]) => [
        kind,
        { nonce: Buffer.byteLength(nonce), memory, passes, parallelism, tagLength },
      ]),
    ...vi.mocked(createHash).mock.calls.map(([name]) => [name]),
  ];
  vi.clearAllMocks();
  return done;
}

/** Each of these works out many passwords, which is slow on purpose, and a busy machine has little time for it. */
const patient = 90_000;

test('pretending is the same work as a check of the first account that can be read', { timeout: patient }, async () => {
  for (const { form, hash, salt } of some) {
    await checkPassword('兔子', hash, salt);
    const real = work();
    expect([form, real.length > 0]).toEqual([form, true]);
    // the configuration names another kind, which has no say while there is an account to be like
    const method = form.startsWith('SHA') ? 'bcrypt' : 'sha3';
    const another = form.startsWith('bcrypt') ? 'argon2id' : 'bcrypt, cost 10';
    const later = some.find((one) => one.form === another)?.hash ?? '';
    await pretendToCheck('兔子', ['none', hash, later], { method, salt });
    expect([form, work()]).toEqual([form, real]);
  }
});

test(
  'without an account to be like it is the work of what PHP writes for the configured kind',
  { timeout: patient },
  async () => {
    for (const [method, form] of [
      ['bcrypt', 'bcrypt, cost 12'],
      ['argon2i', 'argon2i'],
      ['argon2id', 'argon2id'],
      ['sha256', 'SHA-256'],
      ['sha3', 'SHA3-256'],
    ] as const) {
      const { hash, salt } = phpHashes().find((one) => one.form === form) ?? { hash: '', salt: '' };
      await checkPassword('兔子', hash, salt);
      const real = work();
      expect([form, real.length > 0]).toEqual([form, true]);
      for (const likes of [[], ['none']]) {
        await pretendToCheck('兔子', likes, { method, salt });
        expect([form, work()]).toEqual([form, real]);
      }
    }
  },
);
