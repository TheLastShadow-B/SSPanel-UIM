import { expect, test } from 'vitest';
import { phpHashes } from '../testing/php-hashes.ts';
import { checkPassword, pretendToCheck } from './password.ts';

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
