import { afterEach, expect, test, vi } from 'vitest';
import { checkPassword, pretendToCheck } from '../../passwords/password.ts';
import { problemOf, Visitor } from '../../testing/visitor.ts';
import { storedPassword } from '../../testing/stored.ts';
import { testPanel } from './fixture.ts';

// it does what it always does, and it can be seen what it was asked for; timing.test.ts measures the time itself
vi.mock('../../passwords/password.ts', { spy: true });
const { app, db, account } = await testPanel();
const wrong = '401 wrong_email_or_password';

for (let i = 0; i < 20; i++) await account({ pass: await storedPassword(`password ${i}`) });
afterEach(() => {
  vi.clearAllMocks();
});

/** Somebody types a wrong password. Returns the stored ones that it was checked against, and those that were only to be like. */
async function tryWith(email: string) {
  vi.clearAllMocks();
  expect(await problemOf(await new Visitor(app).signIn(email, { password: 'x' }))).toBe(wrong);
  return {
    checked: vi.mocked(checkPassword).mock.calls.map(([, hash]) => hash),
    pretended: vi.mocked(pretendToCheck).mock.calls.map(([password, likes]) => ({ password, likes })),
  };
}

test('a wrong password is checked once, and nothing is pretended on top of it', async () => {
  const pass = await storedPassword('another password');
  const { email } = await account({ pass });
  expect(await tryWith(email)).toEqual({ checked: [pass], pretended: [] });
});

test('for an unknown account the typed password is checked like that of accounts that exist', async () => {
  const numbers: number[] = [];
  const stored = new Set((await db.selectFrom('user').select('pass').execute()).map(({ pass }) => pass));
  for (let i = 0; i < 20; i++) {
    const { checked, pretended } = await tryWith(`unknown-${i}@example.com`);
    expect([checked, pretended.length, pretended[0]?.password]).toEqual([[], 1, 'x']);
    const likes = pretended[0]?.likes ?? [];
    expect(likes.length).toBeGreaterThan(0);
    numbers.push(likes.length);
    expect(likes.filter((like) => !stored.has(like))).toEqual([]);
  }
  // several, because the first one may be damaged
  expect(Math.max(...numbers)).toBe(5);
});

test('the same accounts stand in for the same address every time, and others for other addresses', async () => {
  const firstFor = async (email: string): Promise<string> => {
    const [pretended] = (await tryWith(email)).pretended;
    return JSON.stringify(pretended?.likes);
  };
  const seen = new Set<string>();
  for (let i = 0; i < 20; i++) {
    const email = `nobody-${i}@example.com`;
    const first = await firstFor(email);
    expect(await firstFor(email.toUpperCase())).toBe(first);
    seen.add(first);
  }
  // where each address falls is as good as chance, and there are 20 accounts
  expect(seen.size).toBeGreaterThan(5);
});

test('for an account whose stored password cannot be read it is the same, once', async () => {
  const { email } = await account({ pass: 'none' });
  const { checked, pretended } = await tryWith(email);
  expect([checked, pretended.length]).toEqual([['none'], 1]);
});
