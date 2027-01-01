import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { expectPage, expectSignInScreen, heading, signIn } from './stage/steps.ts';

export default flow({
  goal: 'The old address "/auth/login" leads to "/". An unknown address asks to sign in like any other, and then says so.',
  run: async ({ person, account }) => {
    const own = await account();
    const first = await (await person()).open('/auth/login');
    await expectSignInScreen(first);
    expect(new URL(first.url()).pathname).toBe('/');
    await signIn(first, own);
    await expectPage(first, '首页');

    const second = await (await person()).open('/nothing/here');
    await expectSignInScreen(second);
    await expect(second.getByText('没有这个页面')).toHaveCount(0);
    await signIn(second, own);
    await expect(heading(second, '没有这个页面')).toBeVisible();
    expect(new URL(second.url()).pathname).toBe('/nothing/here');
  },
});
