import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { expectPage, signIn, signInForm } from './stage/steps.ts';

export default flow({
  goal: 'Redis is away: signing in says that the service is not available, keeps what was typed, and works once it is back.',
  run: async ({ person, account, world, picture }) => {
    const [someone, own] = [await person(), await account()];
    someone.expect('503 POST /api/v1/session');
    const page = await someone.open('/');
    const form = signInForm(page);
    await expect(form.button).toBeVisible();
    await world.redis.cut();
    await signIn(page, own);
    await expect(page.getByText('服务暂时不可用，请稍后再试。')).toBeVisible();
    await expect(form.email).toHaveValue(own.email);
    await expect(form.password).toHaveValue(own.password);
    await picture(page, 'redis-away');
    await world.redis.mend();
    await form.button.click();
    await expectPage(page, '首页');
  },
});
