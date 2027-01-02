import type { Locator, Page } from 'playwright';
import { until, type Step } from './steps.ts';

function expect(holds: boolean, what: string): void {
  if (!holds) throw new Error(what);
}

const open = (page: Page, id: number) => page.locator(`[data-row="${id}"] [data-control="open"]`).click();

/** The page asks for the nodes again when somebody comes back to it, so nobody has to wait for that here. */
const comeBack = (page: Page) =>
  page.evaluate('document.dispatchEvent(new Event("visibilitychange", { bubbles: true }))');

const listIsThere = (page: Page) => page.locator('[data-row]').first().waitFor();

/** A phone has the filters and the order behind one button. */
export async function showFilters(page: Page): Promise<void> {
  const button = page.getByRole('button', { name: /^筛选和排序/ });
  await page.getByRole('searchbox').waitFor();
  if (await button.isVisible()) await button.click();
}

/** The sentence that is seen. The one that is read out is another element. */
const stoppedTogether = (place: Page | Locator): Locator =>
  place.locator('p:not([role="status"])', { hasText: '几乎同时停止上报' });

/** The operator's list of nodes, with the made-up ones of sample/admin/fake-nodes.ts. */
export const nodeSteps: readonly Step[] = [
  { name: 'nodes', path: 'nodes', picture: true, main: true, act: listIsThere },
  {
    name: 'nodes-filtered',
    path: 'nodes?q=01&sort=-users&state=problem,fine&country=HK,JP,TW&level=0,1,2&protocol=vless,trojan',
    picture: true,
    act: async (page) => {
      await page.getByText(/另有 \d+ 项被筛选隐藏。/).waitFor();
    },
  },
  {
    name: 'nodes-filters-shown',
    path: 'nodes?sort=-users&state=problem,fine&country=HK,JP,TW&level=0',
    only: 390,
    picture: true,
    act: async (page) => {
      await showFilters(page);
      await page.getByRole('button', { name: /^排序\s*人数，从高到低$/ }).waitFor();
    },
  },
  {
    name: 'nodes-problems',
    path: 'nodes',
    picture: true,
    act: async (page) => {
      await page.getByRole('button', { name: /^有问题/ }).click();
      await page.getByText('共 6 项').waitFor({ state: 'attached' });
      await until(
        () => Promise.resolve(page.url().endsWith('/nodes?state=problem')),
        'the address does not say what is shown',
      );
    },
  },
  {
    name: 'nodes-filter-menu',
    path: 'nodes',
    popUp: true,
    picture: true,
    act: async (page) => {
      await showFilters(page);
      await page.getByRole('button', { name: '协议 筛选', exact: true }).click();
      await page.getByRole('menuitemcheckbox', { name: 'Hysteria2' }).waitFor();
    },
  },
  {
    name: 'nodes-open',
    path: 'nodes',
    picture: true,
    main: true,
    act: async (page) => {
      await open(page, 3);
      await page.getByRole('dialog', { name: '台北 01' }).getByText('中断', { exact: true }).waitFor();
    },
  },
  {
    name: 'nodes-open-long',
    path: 'nodes?open=12',
    picture: true,
    act: async (page) => {
      // the pointer brings up the buttons that lead to the next node, which must not be in the way of the name
      await page.getByRole('dialog', { name: '很长的名字' }).hover();
    },
  },
  {
    // the name fits beside the buttons, but not together with the state
    name: 'nodes-open-medium',
    path: 'nodes?open=9',
    picture: true,
    act: async (page) => {
      await page.getByRole('dialog', { name: '洛杉矶 精品专线 02' }).hover();
    },
  },
  {
    name: 'nodes-open-offline',
    path: 'nodes?open=8',
    picture: true,
    main: true,
    act: async (page) => {
      await page.getByRole('dialog').getByText('联通中断，90 分钟').waitFor();
    },
  },
  {
    name: 'nodes-open-hidden',
    path: 'nodes?open=17',
    picture: true,
    act: async (page) => {
      const node = page.getByRole('dialog');
      await node.getByText('客户看不到这个节点，它也不会上报。').waitFor();
      await node.getByText('电信缓慢，60 分钟').waitFor();
    },
  },
  {
    // more troubles than are shown, and one that began before the day
    name: 'nodes-open-unsteady',
    path: 'nodes?open=11',
    picture: true,
    act: async (page) => {
      await page.getByRole('dialog').getByRole('button', { name: '查看全部 12 次', exact: true }).waitFor();
    },
  },
  {
    // its rate changes in the course of a day
    name: 'nodes-open-rate',
    path: 'nodes?open=7',
    picture: true,
    act: async (page) => {
      await page.getByRole('dialog').getByText('22 点最高 2.5 倍，匀速变化').waitFor();
    },
  },
  {
    name: 'nodes-open-rate-unused',
    path: 'nodes?open=10',
    picture: true,
    act: async (page) => {
      await page.getByRole('dialog').getByText('时段设置有误，没有使用').waitFor();
    },
  },
  ...Object.entries({
    settings: [3, '短 ID'],
    // a group in a group
    'settings-nested': [2, '伪装网站'],
    'settings-long': [12, '可用域名'],
    'settings-none': [1, '没有协议设置。'],
    'settings-broken': [5, '协议设置读不出来，格式有误。'],
  }).map(([name, [node, last]]): Step => ({
    name: `nodes-open-${name}`,
    path: `nodes?open=${node}&part=settings`,
    picture: true,
    act: async (page) => {
      await page.getByRole('tabpanel', { name: '设置' }).getByText(String(last), { exact: true }).waitFor();
    },
  })),
  {
    name: 'nodes-open-connectivity',
    path: 'nodes?open=3&part=connectivity',
    picture: true,
    main: true,
    act: async (page) => {
      await page.getByRole('img', { name: /^联通最近 24 小时.*起，中断。$/ }).waitFor();
      await page.getByRole('row', { name: /上海电信/ }).waitFor();
    },
  },
  {
    // every trouble of a carrier that comes and goes
    name: 'nodes-open-connectivity-unsteady',
    path: 'nodes?open=11&part=connectivity',
    picture: true,
    act: async (page) => {
      await until(
        async () => (await page.getByRole('tabpanel').getByRole('listitem').getByText('电信中断').count()) === 12,
        'not every trouble is there',
      );
    },
  },
  {
    // times without a measurement, and targets that somebody else named
    name: 'nodes-open-connectivity-gaps',
    path: 'nodes?open=4&part=connectivity',
    picture: true,
    act: async (page) => {
      await until(
        async () => (await page.getByRole('list', { name: '数据不足的时段' }).getByRole('listitem').count()) === 2,
        'the gaps have no names',
      );
      await page.getByText('<img src=x onerror=alert(1)>', { exact: true }).waitFor();
    },
  },
  {
    name: 'nodes-open-connectivity-silent',
    path: 'nodes?open=8&part=connectivity',
    picture: true,
    act: async (page) => {
      await page.getByRole('tabpanel').getByText('起，离线，已').waitFor();
      await page.getByText(/移动中断，\d\d:\d\d\s后没有测量$/).waitFor();
    },
  },
  {
    // customers do not see it, so nothing is said of how it is reached now
    name: 'nodes-open-connectivity-hidden',
    path: 'nodes?open=17&part=connectivity',
    picture: true,
    act: async (page) => {
      await page.getByRole('row', { name: /上海电信/ }).waitFor();
      expect((await page.getByRole('columnheader', { name: '现在' }).count()) === 0, 'a hidden node has no now');
    },
  },
  {
    // a share says little where little was measured
    name: 'nodes-open-connectivity-first-hour',
    path: 'nodes?open=13&part=connectivity',
    picture: true,
    act: async (page) => {
      await page
        .getByText(/^可用率\s100\.00%，只测了\s[45]%\s的时间$/)
        .first()
        .waitFor();
      await page.getByRole('row', { name: /上海电信.*只测了\s1%/ }).waitFor();
    },
  },
  {
    name: 'nodes-open-connectivity-off',
    path: 'nodes?open=16&part=connectivity',
    picture: true,
    act: async (page) => {
      await page.getByText('这个节点没有开启线路测量。').waitFor();
    },
  },
  {
    name: 'nodes-open-loading',
    path: 'nodes?open=3&one=loading',
    picture: true,
    act: async (page) => {
      await until(
        async () => (await page.getByRole('dialog').getByText('加载中').count()) === 2,
        'nothing says that the node is loading',
      );
    },
  },
  {
    name: 'nodes-open-busy',
    path: 'nodes?open=3&one=busy',
    picture: true,
    act: async (page) => {
      await until(
        async () => (await page.getByRole('dialog').getByText('服务器正忙，正在重试。').count()) === 2,
        'nothing says that the server is busy',
      );
    },
  },
  {
    name: 'nodes-open-failed',
    path: 'nodes?open=3&one=failed',
    picture: true,
    act: async (page) => {
      // it tries twice more by itself, after one second and after two
      await page.getByText('节点详情没有加载成功').waitFor();
      await page.getByText('线路记录没有加载成功').waitFor();
    },
  },
  {
    // on a phone the sentence lies over the node, wherever that is scrolled to
    name: 'nodes-open-old',
    path: 'nodes?open=7&nodes=away',
    picture: 'window',
    act: async (page) => {
      await page.getByRole('dialog').getByText('22 点最高 2.5 倍，匀速变化').waitFor();
      await comeBack(page);
      // the list below says it too, where the node covers it
      await page
        .getByText(/^连不上服务器，这是\s*\d+ 秒前\s*的状态。$/)
        .last()
        .waitFor();
    },
  },
  {
    name: 'nodes-open-missing',
    path: 'nodes?open=999',
    picture: true,
    act: async (page) => {
      await page.getByRole('dialog').getByText('没有这个节点。').waitFor();
    },
  },
  {
    name: 'nodes-nothing-matches',
    path: 'nodes?q=nothing',
    picture: true,
    act: async (page) => {
      await page.getByText('没有符合条件的内容。').waitFor();
    },
  },
  {
    name: 'nodes-none',
    path: 'nodes?nodes=none',
    picture: true,
    act: async (page) => {
      await page.getByText('还没有节点。').waitFor();
    },
  },
  {
    name: 'nodes-failed',
    path: 'nodes?nodes=failed&open=1',
    picture: true,
    act: async (page) => {
      // it tries twice more by itself, after one second and after two
      await page.getByRole('dialog').getByText('节点没有加载成功').waitFor();
    },
  },
  {
    name: 'nodes-loading',
    path: 'nodes?nodes=loading',
    picture: true,
    act: async (page) => {
      await page.getByText('加载中').waitFor({ state: 'attached' });
    },
  },
  {
    name: 'nodes-busy',
    path: 'nodes?nodes=busy',
    picture: true,
    act: async (page) => {
      await page.getByText('服务器正忙，正在重试。').waitFor();
    },
  },
  {
    name: 'nodes-away',
    path: 'nodes?nodes=away',
    picture: 'window',
    act: async (page) => {
      await listIsThere(page);
      await comeBack(page);
      await page.getByText(/^连不上服务器，这是\s*\d+ 秒前\s*的状态。$/).waitFor();
    },
  },
  {
    name: 'nodes-signed-out',
    path: 'nodes?nodes=signed-out',
    picture: 'window',
    act: async (page) => {
      await listIsThere(page);
      await comeBack(page);
      await page.getByRole('button', { name: '关闭', exact: true }).click();
      await page.getByRole('status').getByText('登录已失效').waitFor();
    },
  },
  {
    name: 'nodes-waiting',
    path: 'nodes?nodes=waiting',
    picture: 'window',
    act: async (page) => {
      await listIsThere(page);
      await comeBack(page);
      await page.getByText('正在等待节点上报。').waitFor();
      await until(
        async () => (await page.locator('[data-row]').getByText('等待上报').count()) > 5,
        'the nodes are not waited for',
      );
    },
  },
  {
    // the same, for somebody who opens the list only then
    name: 'nodes-stopped-together',
    path: 'nodes?nodes=stopped',
    picture: true,
    act: async (page) => {
      await listIsThere(page);
      await stoppedTogether(page).waitFor();
    },
  },
  {
    // over an open node, where it covers the list
    name: 'nodes-stopped-open',
    path: 'nodes?nodes=stopped&open=2',
    only: 390,
    picture: 'window',
    act: async (page) => {
      await stoppedTogether(page.getByRole('dialog')).waitFor();
    },
  },
  {
    // five hundred nodes: few are on the page, and the list keeps up with the typing
    name: 'nodes-many',
    path: 'nodes?nodes=many',
    act: async (page) => {
      await listIsThere(page);
      const { most, times } = await page.evaluate<{ most: number; times: number[] }>(`(async () => {
        const field = document.querySelector('input[type="search"]');
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        const counted = () => document.querySelector('p[role="status"] .sr-only')?.textContent;
        const times = [];
        let most = 0;
        // each of them leaves another number of nodes than the one before
        for (const text of Array(5).fill(['1', '12', '12 h', '12', '1', '']).flat()) {
          const before = counted();
          const start = performance.now();
          set.call(field, text);
          field.dispatchEvent(new Event('input', { bubbles: true }));
          do await new Promise(requestAnimationFrame);
          while (counted() === before && performance.now() - start < 3000);
          times.push(performance.now() - start);
          most = Math.max(most, document.querySelectorAll('[data-row]').length);
        }
        return { most, times: times.sort((a, b) => a - b) };
      })()`);
      expect(most > 0 && most <= 60, `${most} rows are on the page at once`);
      // a slow list is slow at every letter, a busy machine only at some
      const quick = times[times.length >> 2] ?? Infinity;
      expect(quick < 100, `the list answers a letter after ${Math.round(quick)} ms`);
    },
  },
];
