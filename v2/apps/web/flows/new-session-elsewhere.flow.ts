import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { count, expectPage, sessionRequest, signIn } from './stage/steps.ts';

export default flow({
  goal: 'The same account has a new session, which this tab does not know of. It gets the new token and sends once more.',
  example: true,
  run: async ({ person, account, world }) => {
    const [someone, own] = [await person(), await account()];
    const page = await someone.open('/example');
    await signIn(page, own);
    await expectPage(page, '留言');
    const { email, password } = own;
    const headers = { origin: world.address };
    const answer = await someone.browser.request.post('/api/v1/session', { data: { email, password }, headers });
    expect(answer.status()).toBe(200);
    someone.expect('403 POST /api/v1/example');
    const before = count(someone, sessionRequest);
    await page.getByLabel('新留言').fill('还在这里');
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await expect(page.getByText(`${own.email}：还在这里`)).toBeVisible();
    expect(count(someone, 'POST /api/v1/example')).toBe(2);
    expect(count(someone, sessionRequest)).toBe(before + 1);

    // with the right token once is enough
    await page.getByLabel('新留言').fill('还是我');
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await expect(page.getByText(`${own.email}：还是我`)).toBeVisible();
    expect(count(someone, 'POST /api/v1/example')).toBe(3);
  },
});
