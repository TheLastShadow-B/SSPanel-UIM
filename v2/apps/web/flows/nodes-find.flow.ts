import type { Page } from 'playwright';
import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, namesNow, onlyNodes, toolsButton, type MadeUp } from './stage/nodes.ts';

const nodes: readonly MadeUp[] = [
  {
    id: 1,
    name: '香港一号',
    row: { server: 'first.example.com', country: 'HK', node_class: 1, node_group: 1, sort: 14 },
  },
  { id: 2, name: '香港二号', row: { server: 'second.example.com', country: 'HK', node_class: 2, sort: 0 } },
  { id: 3, name: '东京一号', row: { server: 'third.example.com', country: 'JP', node_class: 1, node_group: 2 } },
  { id: 4, name: '没有名字的地方', secondsAgo: 3600, row: { server: '192.0.2.7', node_class: 2, node_group: 2 } },
  { id: 5, name: '香港三号', row: { server: 'FIFTH.example.com', country: 'HK', type: 0, sort: 14 } },
];
/** The third one of Hong Kong is hidden, so it stands below the others. */
const all = ['没有名字的地方', '东京一号', '香港二号', '香港一号', '香港三号'];

/** On a phone, all filters are behind one button. */
async function showFilters(page: Page): Promise<void> {
  const tools = toolsButton(page);
  if ((await tools.getAttribute('aria-expanded')) === 'false') await tools.click();
}

/** Opens the menu of a filter and presses these choices. */
async function choose(page: Page, filter: string, ...choices: readonly string[]): Promise<void> {
  await page.getByRole('button', { name: new RegExp(`^${filter}.*筛选$`) }).click();
  for (const choice of choices) await page.getByRole('menuitemcheckbox', { name: choice, exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
}

export default flow({
  goal: 'An operator finds nodes by a few letters and by each filter, and comes back to the same list by its address.',
  run: async (stage) => {
    const { world, size, picture, named } = stage;
    await onlyNodes(world, nodes);
    const { page } = await atTheNodes(stage);
    const shows = (...names: readonly string[]) => expect.poll(() => namesNow(page)).toEqual(names);
    const search = page.getByRole('searchbox', { name: '搜索', exact: true });
    const clear = async (): Promise<void> => {
      await page.getByRole('button', { name: '清除筛选', exact: true }).click();
      await shows(...all);
      await expect(page).toHaveURL(/\/admin\/nodes$/);
      await expect(search).toBeFocused();
    };
    await shows(...all);

    // while typing: a part of a name, a part of an address, and two parts of both
    await search.pressSequentially('香港');
    await shows('香港二号', '香港一号', '香港三号');
    await search.fill('fifth');
    await shows('香港三号');
    await search.fill('一号 THIRD');
    await shows('东京一号');
    await expect(page).toHaveURL(/\/admin\/nodes\?q=%E4%B8%80%E5%8F%B7\+THIRD$/);
    await page.reload();
    await shows('东京一号');
    await expect(search).toHaveValue('一号 THIRD');
    // the words of the other columns are not searched
    await search.fill('离线');
    await shows();
    await expect(page.getByText('没有符合条件的内容。')).toBeVisible();
    await clear();

    for (const [filter, choice, parameter, names] of [
      ['状态', '离线', 'state=offline', ['没有名字的地方']],
      ['状态', '已隐藏', 'state=hidden', ['香港三号']],
      ['协议', 'Trojan', 'protocol=trojan', ['香港一号', '香港三号']],
      ['地区', '日本', 'country=JP', ['东京一号']],
      ['地区', '未标明', 'country=none', ['没有名字的地方']],
      ['等级', '等级 2', 'level=2', ['没有名字的地方', '香港二号']],
      ['分组', '分组 2', 'group=2', ['没有名字的地方', '东京一号']],
      ['分组', '所有分组', 'group=0', ['香港二号', '香港三号']],
      ['可见', '已隐藏', 'visible=false', ['香港三号']],
    ] as const) {
      if (size.isPhone) await showFilters(page);
      await choose(page, filter, choice);
      await shows(...names);
      await expect(page).toHaveURL(new RegExp(`/admin/nodes\\?${parameter}$`));
      await expect(page.getByText(`另有 ${nodes.length - names.length} 项被筛选隐藏。`)).toBeVisible();
      await clear();
    }

    // two filters with two choices, and an order
    await choose(page, '地区', '香港', '日本');
    await choose(page, '等级', '等级 1');
    await shows('东京一号', '香港一号');
    await page.goto('/admin/nodes?country=HK,JP&level=1&sort=-name');
    await shows('香港一号', '东京一号');
    if (size.isPhone) {
      // what is in use is counted while it is out of sight, and named when somebody looks
      await expect(toolsButton(page)).toHaveText('筛选和排序3 项');
      const level = page.getByRole('button', { name: /^等级/ });
      await expect(level).toBeHidden();
      await toolsButton(page).click();
      await expect(level).toHaveText('等级等级 1筛选');
      await expect(page.getByRole('button', { name: /^排序/ })).toHaveText('排序名称，从高到低');
      named('GB', 'ms');
      await picture(page, 'nodes-filters');
      await toolsButton(page).click();
      await expect(level).toBeHidden();
    }

    // an address that somebody has kept for too long, or has changed
    await page.goto('/admin/nodes?state=broken,offline&visible=maybe&sort=price&level=x&group=-1&country=hk&what=this');
    await shows('没有名字的地方');
    await page.goto('/admin/nodes?state=online');
    await shows(...all);
    // no node is there today: it says so, and the filter can be taken away
    await page.goto('/admin/nodes?country=KR');
    await shows();
    await expect(page.getByText('没有符合条件的内容。')).toBeVisible();
    if (size.isPhone) await toolsButton(page).click();
    await expect(page.getByRole('button', { name: /^地区\s*韩国\s*筛选$/ })).toBeVisible();
    await clear();
  },
});
