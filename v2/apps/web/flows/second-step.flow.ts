import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { expectSignInScreen, signIn } from './stage/steps.ts';

export default flow({
  goal: 'An account with a second step is told that it cannot sign in here yet.',
  run: async ({ person, account, picture }) => {
    const [someone, own] = [await person(), await account({ secondStep: true })];
    someone.expect('403 POST /api/v1/session');
    const page = await someone.open('/');
    await signIn(page, own);
    await expect(page.getByText('这个账户开启了两步验证，暂时不能在这里登录。')).toBeVisible();
    await expectSignInScreen(page);
    await picture(page, 'second-step');
  },
});
