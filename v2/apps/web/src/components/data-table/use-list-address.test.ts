// @vitest-environment happy-dom
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { act, cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyList, type ListRules, type ListState } from './address.ts';
import { useListAddress, useOpenItem, useOpenPart } from './use-list-address.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const rules: ListRules = { sortable: ['name'], filters: { state: ['down', 'fine'] } };
const down: ListState = { ...emptyList, filters: { state: ['down'] } };

/** Somebody was at another page before the list, and goes on from there. */
async function open(address = '/list') {
  let page: { list: ListState; setList: (list: ListState) => void } & ReturnType<typeof useOpenItem> &
    ReturnType<typeof useOpenPart>;
  /** What the list had chosen, each time when it was drawn. */
  const drawn: string[] = [];
  function List() {
    const [list, setList] = useListAddress(rules);
    page = { list, setList, ...useOpenItem(), ...useOpenPart(['overview', 'settings']) };
    drawn.push(`${list.search}|${list.filters['state']?.join() ?? ''}`);
    return null;
  }
  const root = createRootRoute({ component: Outlet });
  const routeTree = root.addChildren([
    createRoute({ getParentRoute: () => root, path: '/', component: () => 'before' }),
    createRoute({ getParentRoute: () => root, path: '/list', component: List }),
  ]);
  const history = createMemoryHistory({ initialEntries: ['/', address] });
  const router = createRouter({ routeTree, history });
  // a browser goes back a moment after it was told to
  vi.spyOn(window.history, 'back').mockImplementation(() => {
    setTimeout(() => {
      history.back();
    }, 5);
  });
  const settle = (milliseconds = 50): Promise<void> =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(milliseconds);
    });
  render(createElement(RouterProvider, { router }));
  await settle();
  return {
    drawn,
    list: () => page.list,
    openId: () => page.openId,
    part: () => page.part,
    /** Everything in one moment, and then the time that it takes. */
    does: async (act_: (now: typeof page) => void, milliseconds?: number) => {
      act(() => {
        act_(page);
      });
      await settle(milliseconds);
    },
    back: async () => {
      act(() => {
        history.back();
      });
      await settle();
    },
    forward: async () => {
      act(() => {
        history.forward();
      });
      await settle();
    },
    /** Somebody presses a link. */
    goTo: async (to: string) => {
      act(() => {
        history.push(to);
      });
      await settle();
    },
    /** Where the browser is, and how many entries the history has. */
    at: () => `${history.location.href} of ${history.length}`,
  };
}

describe('the history of a list', () => {
  it('has one entry for the open item, whatever is opened after it, and closing it is a step back', async () => {
    const page = await open();
    await page.does(({ open: to }) => {
      to('a');
    });
    await page.does(({ open: to }) => {
      to('b');
    });
    expect(page.at()).toBe('/list?open=b of 3');
    await page.does(({ open: to }) => {
      to(null);
    });
    expect(page.at()).toBe('/list of 3');
    expect(page.openId()).toBeNull();
    await page.back();
    expect(page.at()).toBe('/ of 3');
  });

  it('goes one step back, however often "close" is pressed', async () => {
    const page = await open();
    await page.does(({ open: to }) => {
      to('a');
    });
    await page.does(({ open: to }) => {
      to(null);
      to(null);
    });
    expect(page.at()).toBe('/list of 3');
    // and the next one that is opened can be closed as well
    await page.does(({ open: to }) => {
      to('b');
    });
    await page.does(({ open: to }) => {
      to(null);
    });
    expect(page.at()).toBe('/list of 3');
  });

  it.each(['the button', '"back"'])(
    'keeps what was chosen while an item was open when %s closes it, and "back" then leaves the list',
    async (way) => {
      const page = await open('/list?q=hk');
      await page.does(({ open: to }) => {
        to('a');
      });
      await page.does(({ setList }) => {
        setList(down);
      });
      expect(page.at()).toBe('/list?open=a&state=down of 3');
      page.drawn.length = 0;
      if (way === '"back"') await page.back();
      else {
        await page.does(({ open: to }) => {
          to(null);
        });
      }
      expect(page.at()).toBe('/list?state=down of 3');
      expect(page.list()).toEqual(down);
      // and what was chosen before is not drawn for a moment
      expect(new Set(page.drawn)).toEqual(new Set(['|down']));
      await page.back();
      expect(page.at()).toBe('/ of 3');
    },
  );

  it('keeps letters that were typed right before the item was closed', async () => {
    const page = await open();
    await page.does(({ open: to }) => {
      to('a');
    });
    await page.does(({ setList }) => {
      setList({ ...emptyList, search: 'hk' });
    }, 100);
    await page.does(({ open: to }) => {
      to(null);
    }, 1000);
    expect(page.at()).toBe('/list?q=hk of 3');
    expect(page.list().search).toBe('hk');
  });

  it('follows the address again after that', async () => {
    const page = await open();
    await page.does(({ open: to }) => {
      to('a');
    });
    await page.does(({ setList }) => {
      setList(down);
    });
    await page.does(({ open: to }) => {
      to(null);
    });
    await page.does(({ setList }) => {
      setList(emptyList);
    });
    expect(page.at()).toBe('/list of 3');
    // the item was open beside another list, and going back from it changes nothing in this one
    await page.forward();
    expect(page.at()).toBe('/list?open=a&state=down of 3');
    expect(page.list()).toEqual(down);
    await page.back();
    expect(page.at()).toBe('/list of 3');
    expect(page.list()).toEqual(emptyList);
  });

  it('begins anew when a link leads to the list while an item is open', async () => {
    const page = await open();
    await page.does(({ open: to }) => {
      to('a');
    });
    await page.does(({ setList }) => {
      setList(down);
    });
    await page.goTo('/list');
    expect(page.at()).toBe('/list of 4');
    expect(page.list()).toEqual(emptyList);
  });

  it('leads from an item that a link has opened to its list, and not out of the page', async () => {
    const page = await open('/list?open=a');
    await page.does(({ setList }) => {
      setList(down);
    });
    await page.does(({ open: to }) => {
      to(null);
    });
    expect(page.at()).toBe('/list?state=down of 2');
  });
});

describe('the part of the open item', () => {
  it('has an address of its own, stays from one item to the next, and "back" closes the item', async () => {
    const page = await open('/list?q=hk');
    await page.does(({ open: to }) => {
      to('a');
    });
    expect([page.at(), page.part()]).toEqual(['/list?q=hk&open=a of 3', 'overview']);
    await page.does(({ show }) => {
      show('settings');
    });
    expect([page.at(), page.part()]).toEqual(['/list?q=hk&open=a&part=settings of 3', 'settings']);
    await page.does(({ open: to }) => {
      to('b');
    });
    expect([page.at(), page.part()]).toEqual(['/list?q=hk&open=b&part=settings of 3', 'settings']);
    await page.back();
    expect([page.at(), page.openId()]).toEqual(['/list?q=hk of 3', null]);
  });

  it('is the first again for an item that is opened from the list, and has no name then', async () => {
    const page = await open('/list?open=a&part=settings');
    expect(page.part()).toBe('settings');
    await page.does(({ show }) => {
      show('overview');
    });
    expect(page.at()).toBe('/list?open=a of 2');
    await page.does(({ show }) => {
      show('settings');
    });
    await page.does(({ open: to }) => {
      to(null);
    });
    expect(page.at()).toBe('/list of 2');
    await page.does(({ open: to }) => {
      to('b');
    });
    expect([page.at(), page.part()]).toEqual(['/list?open=b of 3', 'overview']);
  });

  it('is the first when the address names one that is not there', async () => {
    const page = await open('/list?open=a&part=prices');
    expect(page.part()).toBe('overview');
  });
});
