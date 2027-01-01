import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { accountMenu, expectSignInScreen, signIn } from './stage/steps.ts';

export default flow({
  goal: 'A banned account sees one sentence, the reason as plain text, and can sign out. Nothing else is loaded.',
  run: async ({ person, account, picture }) => {
    const reason = '<b>多人共用</b><img src="/x" onerror="document.title = 1">\n<script>alert(1)</script>';
    const [someone, own] = [await person(), await account({ banned: reason })];
    const page = await someone.open('/lines');
    await signIn(page, own);
    await expect(page.getByText('这个账户已被停用。')).toBeVisible();
    await expect(page.getByText(`原因：${reason}`)).toBeVisible();
    await expect(page.locator('main b, main img, main script')).toHaveCount(0);
    await expect(page.getByRole('navigation')).toHaveCount(0);
    await expect(accountMenu(page)).toHaveCount(0);
    await picture(page, 'banned');
    const asked = someone.requests.filter(
      (request) => request.includes('/api/') || /assets\/(?:home|lines)/.test(request),
    );
    expect(asked).toEqual(['GET /api/v1/session', 'POST /api/v1/session']);
    expect(someone.requests).not.toContain('GET /x');

    await page.reload();
    await expect(page.getByText('这个账户已被停用。')).toBeVisible();
    await page.getByRole('button', { name: '退出登录', exact: true }).click();
    await expectSignInScreen(page);

    const silent = await account({ banned: '' });
    await signIn(page, silent);
    await expect(page.getByText('这个账户已被停用。')).toBeVisible();
    await expect(page.getByText('原因')).toHaveCount(0);
  },
});
