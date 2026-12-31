import type { Page } from 'playwright';

/** Says what is not as it should be. */
function expect(holds: boolean, what: string): void {
  if (!holds) throw new Error(what);
}

/** One thing to look at: a page, and what to do on it before looking. */
export interface Step {
  readonly name: string;
  /** Below the address of the app, without a slash at the start. */
  readonly path: string;
  readonly act?: (page: Page) => Promise<void>;
  /** Only in this width. */
  readonly only?: 390 | 1440;
  /** Of the whole page, or of what the window shows. After something was done there it is always the window. */
  readonly picture?: boolean | 'window';
  /**
   * A menu or a list of choices is open. It lies outside the regions of the page, as every pop-up does, and takes the
   * keyboard itself. The rule that wants everything inside a region has an exception for windows but none for these.
   */
  readonly popUp?: boolean;
}

const press = (name: string) => (page: Page) => page.getByRole('button', { name, exact: true }).click();

const components: Step = { name: 'components', path: 'sample', picture: true };

/** The windows and menus of that page. It is the same page in both apps, so they are opened in one of them. */
const windows: readonly Step[] = [
  {
    name: 'modal',
    path: 'sample',
    picture: true,
    act: async (page) => {
      await press('打开窗口')(page);
      await page.getByRole('dialog', { name: '添加分组' }).waitFor();
    },
  },
  {
    name: 'confirm',
    path: 'sample',
    picture: true,
    act: async (page) => {
      await press('打开确认')(page);
      await press('删除 HK 01')(page);
      await page.getByRole('alert').getByText('服务器出错了').waitFor();
    },
  },
  {
    name: 'panel',
    path: 'sample',
    picture: true,
    act: async (page) => {
      await press('打开侧栏')(page);
      await page.getByRole('dialog', { name: 'HK 01' }).waitFor();
    },
  },
  {
    name: 'menu',
    path: 'sample',
    popUp: true,
    picture: true,
    act: async (page) => {
      await press('更多操作')(page);
      await page.getByRole('menuitem', { name: '编辑' }).waitFor();
    },
  },
  {
    name: 'select',
    path: 'sample',
    popUp: true,
    picture: true,
    act: async (page) => {
      const field = page.getByRole('combobox', { name: '等级' });
      // axe tells that a layer covers the page by looking at a few points of it, the middle among them, and the layer
      // leaves the field out: the field must not stand in the middle
      await field.evaluate((element) => {
        element.scrollIntoView({ block: 'nearest' });
      });
      await field.click();
      await page.getByRole('option', { name: '等级 2' }).waitFor();
    },
  },
  {
    name: 'toasts',
    path: 'sample',
    picture: true,
    act: async (page) => {
      await press('可撤销的提示')(page);
      await press('出错的提示')(page);
      await page.getByRole('button', { name: '撤销', exact: true }).waitFor();
      await page.getByText('连不上服务器').last().waitFor();
    },
  },
  {
    name: 'results',
    path: 'sample',
    act: async (page) => {
      await press('保存')(page);
      await press('保存（会失败）')(page);
      await page.getByText('服务器出错了').first().waitFor();
    },
  },
  {
    // the session ends, the password is asked for, a wrong one is refused, and the request goes on after the right one
    name: 'sign-in-again',
    path: 'sample',
    picture: true,
    act: async (page) => {
      await press('登录失效')(page);
      const password = page.getByRole('textbox', { name: '密码' });
      await password.fill('wrong');
      await press('登录')(page);
      await page.getByText('密码不正确。').waitFor();
    },
  },
  {
    name: 'sign-in-and-go-on',
    path: 'sample',
    act: async (page) => {
      const note = page.getByRole('textbox', { name: '备注' });
      await note.fill('written before the session ended');
      await press('登录失效')(page);
      await page.getByRole('textbox', { name: '密码' }).fill('example');
      await press('登录')(page);
      await page.getByText('请求已完成').waitFor();
      expect((await note.inputValue()).startsWith('written'), 'what was typed is gone after signing in again');
    },
  },
  {
    name: 'undo',
    path: 'sample',
    act: async (page) => {
      await press('可撤销的提示')(page);
      await press('撤销')(page);
      await page.getByText('已撤销').waitFor();
    },
  },
  { name: 'no-page', path: 'nothing/here' },
];

export const steps: Readonly<Record<'customer-sample' | 'admin-sample', readonly Step[]>> = {
  'customer-sample': [
    components,
    { name: 'home', path: '', picture: true },
    {
      name: 'account-menu',
      path: '',
      popUp: true,
      act: async (page) => {
        await press('账户菜单')(page);
        await page.getByRole('menuitem', { name: '退出登录' }).waitFor();
      },
    },
  ],
  'admin-sample': [
    components,
    ...windows,
    { name: 'start', path: '' },
    { name: 'nodes', path: 'nodes/sample', picture: true },
    { name: 'nodes-filtered', path: 'nodes/sample?q=hk&sort=-users&state=late,online', picture: true },
    { name: 'nodes-nothing', path: 'nodes/sample?q=nothing' },
    { name: 'nodes-open', path: 'nodes/sample?open=hk-1', picture: 'window' },
    {
      name: 'nodes-selected',
      path: 'nodes/sample',
      picture: true,
      act: async (page) => {
        // a phone has no pointer that brings up the boxes, so it asks for them
        const begin = page.getByRole('button', { name: '选择', exact: true });
        if (await begin.isVisible()) await begin.click();
        await page.getByRole('checkbox', { name: '选择 HK 02' }).click();
        await page.getByRole('checkbox', { name: '选择 JP 01' }).click();
        await page.getByText('已选 2 项').waitFor();
      },
    },
    {
      name: 'nodes-filter-menu',
      path: 'nodes/sample',
      popUp: true,
      act: async (page) => {
        await press('状态 筛选')(page);
        await page.getByRole('menuitemcheckbox', { name: '离线' }).waitFor();
      },
    },
    {
      name: 'nodes-refused',
      path: 'nodes/sample?open=hk-1',
      picture: true,
      act: async (page) => {
        const name = page.getByRole('textbox', { name: '名称' });
        await name.fill('HK 02');
        await press('保存')(page);
        await page.getByText('已经有叫 HK 02 的节点了。').waitFor();
      },
    },
    {
      // the refusal goes away with the first change, and the button says that the second try was taken
      name: 'nodes-saved',
      path: 'nodes/sample?open=hk-1',
      picture: true,
      act: async (page) => {
        const name = page.getByRole('textbox', { name: '名称' });
        await name.fill('HK 02');
        await press('保存')(page);
        await page.getByText('已经有叫 HK 02 的节点了。').waitFor();
        // the wrong field gets the keyboard one frame after its message is on the page
        await name.and(page.locator(':focus')).waitFor();
        await name.fill('HK 09');
        await page.getByText('已经有叫 HK 02 的节点了。').waitFor({ state: 'detached' });
        await press('保存')(page);
        await press('已保存')(page);
      },
    },
    {
      // the list, its address and "back"
      name: 'nodes-address',
      path: 'nodes/sample',
      act: async (page) => {
        await page.getByRole('searchbox').pressSequentially('hk 0', { delay: 20 });
        await page.waitForURL(/[?&]q=hk\+0/);
        await page.getByText('另有 19 项被筛选隐藏。').waitFor();
        await page.locator('[data-row="hk-3"] [data-control="open"]').click();
        await page.getByRole('dialog', { name: 'HK 03' }).waitFor();
        await page.goBack();
        await page.getByRole('dialog', { name: 'HK 03' }).waitFor({ state: 'detached' });
        await page.reload();
        await page.getByText('另有 19 项被筛选隐藏。').waitFor();
        await press('清除筛选')(page);
        await page.getByText('共 24 项').waitFor({ state: 'attached' });
        expect(!page.url().includes('q='), 'the filters are still in the address');
      },
    },
    {
      // ten thousand rows: few are on the page, wherever it is scrolled to, and the keyboard reaches all of them
      name: 'many',
      path: 'nodes/many',
      act: async (page) => {
        const rows = page.locator('[data-row]');
        await rows.first().waitFor();
        const { most, slowest } = await page.evaluate<{ most: number; slowest: number }>(`(async () => {
          const frame = () => new Promise(requestAnimationFrame);
          const filled = () => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('[data-row]');
          let most = 0;
          let slowest = 0;
          for (let step = 1; step < 40; step++) {
            const start = performance.now();
            window.scrollTo(0, ((document.body.scrollHeight - innerHeight) * step) / 40);
            do await frame();
            while (!filled() && performance.now() - start < 2000);
            slowest = Math.max(slowest, performance.now() - start);
            most = Math.max(most, document.querySelectorAll('[data-row]').length);
          }
          return { most, slowest };
        })()`);
        expect(most <= 80, `${most} rows are on the page at once`);
        // about 35 ms when nothing else runs; the other checks run at the same time
        expect(slowest < 1000, `the rows were there only ${Math.round(slowest)} ms after a jump`);
        await page.evaluate('window.scrollTo(0, 0)');
        await page.locator('[data-control="open"]').first().focus();
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('End');
        await page.locator('[data-row="sg-2000"] :focus').waitFor();
        await page.keyboard.press('x');
        await page.getByText('已选 1 项').waitFor();
        await page.getByRole('searchbox').fill('us 1999');
        await page.getByText('共 1 项').waitFor({ state: 'attached' });
      },
    },
    {
      name: 'drawer',
      path: 'nodes/sample',
      only: 390,
      picture: true,
      act: async (page) => {
        await press('打开菜单')(page);
        await page.getByRole('dialog').getByRole('link', { name: '节点' }).waitFor();
      },
    },
  ],
};
