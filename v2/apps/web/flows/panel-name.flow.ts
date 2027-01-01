import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { expectPage, heading, signIn } from './stage/steps.ts';
import { setSetting } from './stage/world.ts';

export default flow({
  goal: 'The operator gives the panel another name, and a moment later both apps have it when a page is loaded.',
  run: async ({ person, account, world, pass }) => {
    const name = '点心 & <b>铺子</b>';
    const [someone, own] = [await person(), await account({ operator: true })];
    const page = await someone.open('/');
    await expect(heading(page, 'Example Panel')).toBeVisible();
    await setSetting(world.database, 'app_name', name);
    // the server reads it every ten seconds at most
    await pass(0.2);
    await page.reload();
    await expect(heading(page, name)).toBeVisible();
    await expect(page).toHaveTitle(`登录 · ${name}`);
    await signIn(page, own);
    await expectPage(page, '首页');
    await expect(page).toHaveTitle(`首页 · ${name}`);
    // in the frame around the page, which has a place for it at either width
    await expect(page.getByText(name).filter({ visible: true })).toHaveCount(1);
    await page.goto('/admin/');
    await expectPage(page, '今天');
    await expect(page).toHaveTitle(`今天 · ${name}`);
  },
});
