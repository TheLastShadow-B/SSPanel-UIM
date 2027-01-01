import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { expectPage, expectPath, expectSignInScreen, heading, signIn } from './stage/steps.ts';

export default flow({
  goal: 'The old addresses for signing in and out lead to "/", and none signs anybody out. An unknown address asks to sign in like any other, and then says so.',
  run: async ({ person, account }) => {
    const own = await account();
    const first = await (await person()).open('/auth/login');
    await expectSignInScreen(first);
    await expectPath(first, '/');
    await signIn(first, own);
    await expectPage(first, '首页');
    for (const old of ['/auth/logout', '/user/logout']) {
      await first.goto(new URL(old, first.url()).href);
      await expectPage(first, '首页');
      await expectPath(first, '/');
    }

    const second = await (await person()).open('/nothing/here');
    await expectSignInScreen(second);
    await expect(second.getByText('没有这个页面')).toHaveCount(0);
    await signIn(second, own);
    await expect(heading(second, '没有这个页面')).toBeVisible();
    await expectPath(second, '/nothing/here');
  },
});
