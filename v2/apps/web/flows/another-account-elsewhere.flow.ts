import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { count, expectPage, expectSignInScreen, signIn, signOut } from './stage/steps.ts';

export default flow({
  goal: 'Another account signs in in a second tab: the first one begins anew as that account, and sends nothing in its name.',
  example: true,
  run: async ({ person, account, world }) => {
    const [someone, own, other] = [await person(), await account(), await account()];
    const first = await someone.open('/example');
    await signIn(first, own);
    await expectPage(first, '留言');
    await expect(first.getByText(own.email)).toBeVisible();
    const second = await someone.open('/');
    await expectPage(second, '首页');
    await signOut(second);
    await expectSignInScreen(second);
    await expectSignInScreen(first);
    await signIn(second, other);
    await expectPage(second, '首页');
    await expectPage(first, '首页');

    // and when the first tab does not hear of it, because it was not the page that changed the session
    await first.goto('/example');
    await expect(first.getByText(`${other.email}：还没有留言。`)).toBeVisible();
    await first.getByLabel('新留言').fill('只给自己看');
    const { email, password } = own;
    const answer = await someone.browser.request.post('/api/v1/session', {
      data: { email, password },
      headers: { origin: world.address },
    });
    expect(answer.status()).toBe(200);
    someone.expect('403 POST /api/v1/example');
    await first.getByRole('button', { name: '保存', exact: true }).click();
    await expect(first.getByText(`${own.email}：还没有留言。`)).toBeVisible();
    await expect(first.getByLabel('新留言')).toHaveValue('');
    await expect(first.getByText(other.email)).toHaveCount(0);
    expect(count(someone, 'POST /api/v1/example')).toBe(1);
  },
});
