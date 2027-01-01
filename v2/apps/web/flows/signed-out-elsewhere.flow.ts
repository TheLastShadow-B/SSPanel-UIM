import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { expectPage, expectSignInScreen, signIn, signOut } from './stage/steps.ts';

export default flow({
  goal: 'Somebody has three tabs. They sign in in one and out in another, and the others follow without a click.',
  run: async ({ person, account }) => {
    const [someone, own] = [await person(), await account({ operator: true })];
    const [home, lines, nodes] = [
      await someone.open('/'),
      await someone.open('/lines'),
      await someone.open('/admin/nodes'),
    ];
    for (const page of [home, lines, nodes]) await expectSignInScreen(page);
    await signIn(home, own);
    await expectPage(home, '首页');
    await expectPage(lines, '线路');
    await expectPage(nodes, '节点');

    await signOut(lines);
    for (const page of [home, lines, nodes]) await expectSignInScreen(page);
    expect(new URL(nodes.url()).pathname).toBe('/admin/');
  },
});
