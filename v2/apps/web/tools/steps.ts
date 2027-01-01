import type { Page } from 'playwright';
import { nodeSteps, showFilters } from './node-steps.ts';

/** Says what is not as it should be. */
function expect(holds: boolean, what: string): void {
  if (!holds) throw new Error(what);
}

/**
 * How long a step or a flow waits for one thing. Everything is on this machine, so what is not there after this long will
 * not come. It is there for what hangs, and says nothing about how fast something has to be: a slow machine needs
 * seconds for what takes a moment on another.
 */
export const patienceMs = 20_000;

/** Asks until it holds. For what comes a moment after something else: how long that is depends on the machine. */
export async function until(holds: () => Promise<boolean>, what: string): Promise<void> {
  for (const end = performance.now() + patienceMs; !(await holds());) {
    expect(performance.now() < end, what);
    await new Promise((done) => setTimeout(done, 20));
  }
}

/**
 * Lets time pass in the page and not here. However slow the machine is, a timer of the page that had to be over before
 * is over then.
 */
const rest = (page: Page, milliseconds: number): Promise<void> =>
  page.evaluate(`new Promise((done) => setTimeout(() => done(null), ${milliseconds}))`);

/** A window takes the keyboard a moment after it can be seen, and what is typed before that goes elsewhere. */
const windowIsReady = (page: Page): Promise<void> =>
  page.getByRole('dialog').and(page.locator(':focus-within')).waitFor();

/** One thing to look at: a page, and what to do on it before looking. */
export interface Step {
  readonly name: string;
  /** Below the address of the app, without a slash at the start. */
  readonly path: string;
  readonly act?: (page: Page) => Promise<void>;
  /** One of the pages that are judged as a whole: how much of it is in colour, and that it has one main action. */
  readonly main?: boolean;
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
    // a submenu waits before it opens and before it closes, and is not lost on the way to it
    name: 'submenu',
    path: 'sample',
    only: 1440,
    popUp: true,
    picture: true,
    act: async (page) => {
      await press('更多操作')(page);
      const item = page.getByRole('menuitem', { name: '移到分组' });
      const submenu = page.getByRole('menuitem', { name: '测试' });
      const [parent, below] = [
        await item.boundingBox(),
        await page.getByRole('menuitem', { name: '删除' }).boundingBox(),
      ];
      if (!parent || !below) throw new Error('the menu is not there');
      const x = parent.x + parent.width / 2;
      const middle = parent.y + parent.height / 2;

      // the delays are measured in the page, so that a slow machine changes nothing
      const times = await page.evaluateHandle(() => {
        const seen = { over: 0, opened: 0, away: 0, closed: 0 };
        let [over, open] = [false, false];
        document.addEventListener(
          'pointermove',
          ({ target }) => {
            const menuItem = target instanceof Element ? target.closest('[role="menuitem"]') : null;
            const now = menuItem?.textContent.includes('移到分组') ?? false;
            if (now !== over) seen[now ? 'over' : 'away'] = performance.now();
            over = now;
          },
          true,
        );
        new MutationObserver(() => {
          const now = document.querySelectorAll('[role="menu"]').length > 1;
          if (now !== open) seen[now ? 'opened' : 'closed'] = performance.now();
          open = now;
        }).observe(document.body, { childList: true, subtree: true });
        return seen;
      });

      // Passing over it quickly opens nothing. Whether it was quick, the page says: a busy machine can hold the pointer
      // on the item for so long that it may open, and then the pointer passes again.
      const quick = 80;
      let passed = Infinity;
      for (let pass = 1; pass <= 10 && passed >= quick; pass++) {
        await page.mouse.move(x, parent.y - 20);
        await submenu.waitFor({ state: 'detached' });
        await page.mouse.move(x, below.y + 20, { steps: 4 });
        await rest(page, 400);
        const { over, away, opened } = await times.jsonValue();
        passed = over > 0 && away > over ? away - over : Infinity;
        // it may be closed again by now
        if (passed < quick) expect(opened < over, 'the submenu opened although the pointer only passed by');
      }
      expect(passed < quick, `the pointer never passed quickly, the last time it took ${Math.round(passed)} ms`);

      // resting on it opens it, but not at once
      await page.mouse.move(x, middle);
      await submenu.waitFor();
      const before = await times.evaluate(({ over, opened }) => opened - over);
      expect(before > 100, `the submenu opened after ${Math.round(before)} ms, too soon`);

      // straight down, away from it: it stays for a moment, then it closes
      await page.mouse.move(x - 40, below.y + below.height / 2, { steps: 6 });
      await submenu.waitFor({ state: 'detached' });
      const after = await times.evaluate(({ away, closed }) => closed - away);
      expect(after > 200, `the submenu closed after ${Math.round(after)} ms, too soon`);

      // slowly to its last item, over the other items of the menu: it stays, also when the pointer stops on the way
      await page.mouse.move(x, middle);
      await submenu.waitFor();
      const target = await submenu.boundingBox();
      if (!target) throw new Error('the submenu is not there');
      const [toX, toY] = [target.x + 20, target.y + target.height / 2];
      for (let part = 1; part <= 20; part++) {
        await page.mouse.move(x + ((toX - x) * part) / 20, middle + ((toY - middle) * part) / 20);
        await rest(page, part === 10 ? 400 : 20);
        expect((await submenu.count()) === 1, 'the submenu closed while the pointer was on its way to it');
      }
      await rest(page, 400);
      expect((await submenu.count()) === 1, 'the submenu closed under the pointer');
      await until(
        () => submenu.evaluate((one) => one.matches(':focus')),
        'the item under the pointer is not the chosen one',
      );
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
      // they go after 8 seconds, but not from under a pointer
      await page.getByText('连不上服务器').last().hover();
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
      await windowIsReady(page);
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
      await windowIsReady(page);
      await page.getByRole('textbox', { name: '密码' }).fill('example');
      await press('登录')(page);
      await page.getByText('请求已完成').waitFor();
      expect((await note.inputValue()).startsWith('written'), 'what was typed is gone after signing in again');
    },
  },
  {
    // whoever closes the window is told why nothing came of it, and finds the way back where they are told
    name: 'sign-in-later',
    path: 'sample',
    picture: true,
    act: async (page) => {
      await press('登录失效')(page);
      await press('关闭')(page);
      // in a message that goes after 8 seconds, and then below the button, where it stays
      await page.getByRole('button', { name: '重新登录', exact: true }).waitFor();
      await press('保存')(page);
      await press('关闭')(page);
      await page.getByRole('alert').getByRole('button', { name: '重新登录', exact: true }).waitFor();
    },
  },
  {
    name: 'sign-in-after-all',
    path: 'sample',
    act: async (page) => {
      // Everything that this one button says. Another on the page always says "已保存", and this one only for a moment,
      // so a look at the page could find the other one, or come too late
      const save = await page.getByRole('button', { name: '保存', exact: true }).evaluateHandle((button) => {
        const said: string[] = [];
        new MutationObserver(() => {
          // its icon has spaces in it
          said.push(button.textContent.trim());
        }).observe(button, { childList: true, characterData: true, subtree: true });
        return { button, said };
      });
      await press('登录失效')(page);
      await press('关闭')(page);
      await press('保存')(page);
      await press('关闭')(page);
      await page.getByRole('alert').getByRole('button', { name: '重新登录', exact: true }).click();
      await windowIsReady(page);
      await page.getByRole('textbox', { name: '密码' }).fill('example');
      await press('登录')(page);
      await until(
        () => save.evaluate(({ said }) => said.includes('已保存') && said.at(-1) === '保存'),
        'the button does not say that it was saved, and then what it said before',
      );
      expect(
        await save.evaluate(({ button }) => button === document.activeElement),
        'the keyboard is not at the button any more',
      );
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

/** Types a password into the screen and sends it. What the made-up server makes of each stands in sample/shared/fake.ts. */
const signInWith = (password: string) => async (page: Page) => {
  await page.getByRole('textbox', { name: '邮箱' }).fill('customer@example.com');
  await page.getByRole('textbox', { name: '密码' }).fill(password);
  await press('登录')(page);
};

/** What stands in place of a page: the screen to sign in and what it says, and those who cannot use the app. */
const alone: readonly Step[] = [
  { name: 'sign-in', path: '?session=nobody', picture: true, main: true },
  {
    name: 'sign-in-empty',
    path: '?session=nobody',
    picture: true,
    main: true,
    act: async (page) => {
      await press('登录')(page);
      await page.getByText('请填写邮箱。').waitFor();
      await page.getByText('请填写密码。').waitFor();
    },
  },
  {
    // the password stays, has the keyboard and is selected, so that the next letter begins a new one
    name: 'sign-in-refused',
    path: '?session=nobody',
    picture: true,
    main: true,
    act: async (page) => {
      await signInWith('wrong')(page);
      await page.getByText('邮箱或密码不正确。').waitFor();
      // a moment after the message
      const isChosen = `(({ name, value, selectionStart, selectionEnd }) =>
        name === 'password' && value.slice(selectionStart, selectionEnd) === 'wrong')(document.activeElement)`;
      await until(() => page.evaluate<boolean>(isChosen), 'after a refusal the password is not chosen');
    },
  },
  {
    name: 'sign-in-shown',
    path: '?session=nobody',
    picture: true,
    main: true,
    act: async (page) => {
      await page.getByRole('textbox', { name: '密码' }).fill('a made-up password');
      await press('显示密码')(page);
      await press('隐藏密码')(page);
      await press('显示密码')(page);
      await page.locator('input[name="password"][type="text"]').waitFor();
    },
  },
  {
    name: 'sign-in-limited',
    path: '?session=nobody',
    picture: true,
    main: true,
    act: async (page) => {
      await signInWith('limited')(page);
      await page.getByText('请在 12 分钟后再试').waitFor();
    },
  },
  {
    name: 'sign-in-waiting',
    path: '?session=nobody',
    picture: true,
    main: true,
    act: async (page) => {
      await signInWith('line')(page);
      // the first try is refused by now, which takes 300 milliseconds, and the page waits for its next turn
      await rest(page, 600);
      await page.getByRole('button', { name: '正在登录' }).waitFor();
    },
  },
  {
    name: 'sign-in-done',
    path: 'sample?session=nobody',
    act: async (page) => {
      await signInWith('example')(page);
      await page.getByRole('heading', { name: '按钮' }).waitFor();
    },
  },
  { name: 'banned', path: '?session=banned', picture: true, main: true },
  { name: 'away', path: '?session=away', picture: true, main: true },
];

export const steps: Readonly<Record<'customer-sample' | 'admin-sample', readonly Step[]>> = {
  'customer-sample': [
    components,
    { name: 'home', path: '', picture: true, main: true },
    {
      name: 'account-menu',
      path: '',
      popUp: true,
      act: async (page) => {
        await press('账户菜单')(page);
        await page.getByRole('menuitem', { name: '退出登录' }).waitFor();
      },
    },
    ...alone,
  ],
  'admin-sample': [
    components,
    ...windows,
    { name: 'start', path: '' },
    ...nodeSteps,
    { name: 'no-operator', path: 'nodes?session=customer', picture: true, main: true },
    {
      name: 'account-menu',
      path: 'nodes/sample',
      popUp: true,
      picture: true,
      act: async (page) => {
        await press('账户菜单')(page);
        await page.getByRole('menuitem', { name: '用户中心' }).waitFor();
        await page.getByText('user@example.com').waitFor();
      },
    },
    { name: 'sample-nodes', path: 'nodes/sample', picture: true, main: true },
    { name: 'sample-nodes-filtered', path: 'nodes/sample?q=hk&sort=-users&state=late,online', picture: true },
    { name: 'sample-nodes-nothing', path: 'nodes/sample?q=nothing' },
    { name: 'sample-nodes-open', path: 'nodes/sample?open=hk-1', picture: 'window', main: true },
    {
      name: 'sample-nodes-selected',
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
      name: 'sample-nodes-filter-menu',
      path: 'nodes/sample',
      popUp: true,
      act: async (page) => {
        await showFilters(page);
        await press('状态 筛选')(page);
        await page.getByRole('menuitemcheckbox', { name: '离线' }).waitFor();
      },
    },
    {
      name: 'sample-nodes-refused',
      path: 'nodes/sample?open=hk-1',
      picture: true,
      act: async (page) => {
        const name = page.getByRole('textbox', { name: '名称' });
        await windowIsReady(page);
        await name.fill('HK 02');
        await press('保存')(page);
        await page.getByText('已经有叫 HK 02 的节点了。').waitFor();
      },
    },
    {
      // the refusal goes away with the first change, and the button says that the second try was taken
      name: 'sample-nodes-saved',
      path: 'nodes/sample?open=hk-1',
      picture: true,
      act: async (page) => {
        const name = page.getByRole('textbox', { name: '名称' });
        await windowIsReady(page);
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
      name: 'sample-nodes-address',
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
        await until(() => Promise.resolve(!page.url().includes('q=')), 'the filters are still in the address');
      },
    },
    {
      // ten thousand rows: few are on the page, wherever it is scrolled to, and the keyboard reaches all of them
      name: 'many',
      path: 'nodes/many',
      act: async (page) => {
        const rows = page.locator('[data-row]');
        const top = (await rows.first().getAttribute('data-row')) ?? '';
        const { most, times } = await page.evaluate<{ most: number; times: number[] }>(`(async () => {
          const frame = () => new Promise(requestAnimationFrame);
          const filled = () => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('[data-row]');
          let most = 0;
          const times = [];
          for (let step = 1; step < 40; step++) {
            const start = performance.now();
            window.scrollTo(0, ((document.body.scrollHeight - innerHeight) * step) / 40);
            do await frame();
            while (!filled() && performance.now() - start < 5000);
            times.push(performance.now() - start);
            most = Math.max(most, document.querySelectorAll('[data-row]').length);
          }
          return { most, times: times.sort((a, b) => a - b) };
        })()`);
        expect(most <= 80, `${most} rows are on the page at once`);
        // a slow list is slow at every jump, a busy machine only at some: the middle one tells, about 35 ms on a quiet one
        const [middle = 0, slowest = 0] = [times[times.length >> 1], times.at(-1)];
        expect(middle < 500, `the rows were there only ${Math.round(middle)} ms after a usual jump`);
        expect(slowest < 5000, 'after a jump there were no rows for 5 seconds');
        // a key pressed while the list still moves: the rows on the page are the old ones and go away right after
        await page.evaluate('window.scrollTo(0, document.body.scrollHeight)');
        const last = page.locator('[data-row="sg-2000"]');
        await last.locator('[data-control="open"]').focus();
        await page.evaluate(`new Promise((done) => {
          addEventListener('scroll', () => {
            const key = new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true });
            document.activeElement.dispatchEvent(key);
            setTimeout(done, 500);
          }, { once: true });
          window.scrollTo(0, 0);
        })`);
        await last.locator(':focus').waitFor();
        await page.keyboard.press('Home');
        await page.locator(`[data-row="${top}"] :focus`).waitFor();
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('End');
        await last.locator(':focus').waitFor();
        await page.keyboard.press('x');
        await page.getByText('已选 1 项').waitFor();
        // scrolled far away with the pointer: the keyboard stays where it was
        await page.evaluate('window.scrollTo(0, 0)');
        await page.locator(`[data-row="${top}"]`).waitFor();
        expect(
          (await last.locator(':focus').count()) === 1,
          'the keyboard lost its row when the list was scrolled away',
        );
        await page.keyboard.press('ArrowUp');
        await page.locator('[data-row]:not([data-row="sg-2000"]) :focus').waitFor();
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
