// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { componentsZh } from '../wording/shared.zh.ts';
import { SidePanel } from './side-panel.tsx';
import { ComponentWordingProvider } from './wording.ts';

/** The window as the page asks for it: whether an item has room beside its list. */
let hasRoom = true;
const watchers = new Set<() => void>();
const resize = (isWide: boolean): void => {
  act(() => {
    hasRoom = isWide;
    for (const watcher of watchers) watcher();
  });
};
beforeEach(() => {
  hasRoom = true;
  vi.stubGlobal('matchMedia', () => ({
    matches: hasRoom,
    addEventListener: (_: string, changed: () => void) => watchers.add(changed),
    removeEventListener: (_: string, changed: () => void) => watchers.delete(changed),
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const onStep = vi.fn<(id: string) => void>();
const panel = (open: boolean, title: string, children: ReactNode = 'x', item = open ? title : null) =>
  createElement(
    ComponentWordingProvider,
    { value: componentsZh },
    createElement('button', null, 'in the list'),
    createElement(SidePanel, {
      open,
      item,
      title,
      neighbours: { previous: null, next: 'b' },
      onStep,
      onClose: () => undefined,
      children,
    }),
  );
/** What a screen reader says by itself: the name, each time when it is another one. */
function hearName() {
  const said: (string | null)[] = [];
  const name = screen.getByRole('heading');
  new MutationObserver(() => {
    if (name.isConnected && name.getAttribute('aria-live') === 'polite') said.push(name.textContent);
  }).observe(name, { childList: true, characterData: true, subtree: true });
  return said;
}
const settle = (): Promise<void> => act(() => new Promise<void>((done) => setTimeout(done, 20)));

describe('the place beside the list', () => {
  it('reads out the name of the next item, and nothing when it closes', async () => {
    const page = render(panel(true, 'HK 01'));
    const said = hearName();
    page.rerender(panel(true, 'HK 02'));
    await settle();
    expect(said).toEqual(['HK 02']);
    // the page has no item any more, so it has another word for the name
    page.rerender(panel(false, 'Node'));
    await settle();
    expect(said).toEqual(['HK 02']);
  });

  it('leads on with J, and nowhere with K when there is none before', () => {
    render(panel(true, 'HK 01'));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'j' });
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'k' });
    expect(onStep.mock.calls).toEqual([['b']]);
  });
});

describe('the keyboard, when an item is opened', () => {
  const inList = () => screen.getByRole('button', { name: 'in the list', hidden: true });
  const item = () => screen.getByRole('dialog');

  it('is in the item as soon as that is there, before the next frame', () => {
    const page = render(panel(false, 'HK 01'));
    inList().focus();
    page.rerender(panel(true, 'HK 01'));
    expect(document.activeElement).toBe(item());
  });

  it('is in another one too that is opened from the list', () => {
    const page = render(panel(true, 'HK 01'));
    inList().focus();
    page.rerender(panel(true, 'HK 02'));
    expect(document.activeElement).toBe(item());
  });

  it('stays where it is in the item when that leads on to the next one', async () => {
    const page = render(panel(true, 'HK 01'));
    await settle();
    const button = screen.getByRole('button', { name: '关闭' });
    button.focus();
    page.rerender(panel(true, 'HK 02'));
    await settle();
    expect(document.activeElement).toBe(button);
  });

  it('stays in the list when the item gets another name, and when it closes', async () => {
    const page = render(panel(true, 'HK 01', 'x', '1'));
    await settle();
    inList().focus();
    page.rerender(panel(true, 'HK 02', 'x', '1'));
    expect(document.activeElement).toBe(inList());
    page.rerender(panel(false, 'Node'));
    expect(document.activeElement).toBe(inList());
  });
});

describe('the keys that scroll', () => {
  /** An item with a text of 1000 pixels, of which 400 are seen, and where it is scrolled to. */
  const open = (children?: ReactNode) => {
    render(panel(true, 'HK 01', children));
    const item = screen.getByRole('dialog');
    const text = item.querySelector<HTMLElement>('[data-slot="side-panel-content"]');
    if (!text) throw new Error('there is no text');
    Object.defineProperties(text, { clientHeight: { value: 400 }, scrollHeight: { value: 1000 } });
    text.scrollTop = 500;
    /** Where the text is after this key, or null when the key is left to the browser. */
    const press = (from: Element, key: string, shiftKey = false): number | null => {
      text.scrollTop = 500;
      return fireEvent.keyDown(from, { key, shiftKey }) ? null : text.scrollTop;
    };
    return { item, press };
  };

  it('scroll the text while the keyboard is on the item', () => {
    const { item, press } = open();
    const keys = ['Home', 'End', 'PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', ' '];
    expect(keys.map((key) => press(item, key))).toEqual([0, 1000, 150, 850, 460, 540, 850]);
    expect(press(item, ' ', true)).toBe(150);
    for (const key of ['ArrowLeft', 'Tab', 'Enter', 'a']) expect(press(item, key)).toBeNull();
  });

  it('do so from a button above the text, which the space bar presses', () => {
    const { press } = open();
    const button = screen.getByRole('button', { name: '关闭' });
    expect(press(button, 'End')).toBe(1000);
    expect(press(button, ' ')).toBeNull();
  });

  it('are left to the browser in the text, and to a field', () => {
    const { press } = open([createElement('button', { key: 1 }, 'more'), createElement('input', { key: 2 })]);
    for (const key of ['End', ' ']) {
      expect(press(screen.getByRole('button', { name: 'more' }), key)).toBeNull();
      expect(press(screen.getByRole('textbox'), key)).toBeNull();
    }
  });
});

describe('the keyboard, when the window gets another width', () => {
  const item = () => screen.getByRole('dialog', { name: 'HK 01' });
  const button = (name: string) => screen.getByRole('button', { name, hidden: true });

  it.each([
    ['wider, and the button that had it goes', false, '返回'],
    ['narrower, and the button that had it goes', true, '关闭'],
    ['narrower, and the item covers the list that had it', true, 'in the list'],
  ])('is in the item when it gets %s', async (_name, isWide, name) => {
    hasRoom = isWide;
    render(panel(true, 'HK 01'));
    await settle();
    button(name).focus();
    expect(document.activeElement).toBe(button(name));
    resize(!isWide);
    expect(item().contains(document.activeElement)).toBe(true);
    await settle();
    expect(item().contains(document.activeElement)).toBe(true);
  });

  it('stays in the field where somebody types, with what they have typed', async () => {
    render(panel(true, 'HK 01', createElement('input')));
    await settle();
    const field = screen.getByRole('textbox');
    field.focus();
    fireEvent.input(field, { target: { value: 'half a wo' } });
    for (const isWide of [false, true]) {
      resize(isWide);
      await settle();
      expect(document.activeElement).toBe(field);
      expect(screen.getByRole('textbox')).toHaveProperty('value', 'half a wo');
    }
  });

  it('stays in a window that is open over all of it', async () => {
    render(panel(true, 'HK 01'));
    await settle();
    const other = document.body.appendChild(document.createElement('div'));
    other.setAttribute('role', 'dialog');
    other.tabIndex = -1;
    other.focus();
    resize(false);
    expect(document.activeElement).toBe(other);
    other.remove();
  });

  it('stays in the list while the item is beside it', async () => {
    hasRoom = false;
    render(panel(false, 'HK 01'));
    button('in the list').focus();
    resize(true);
    await settle();
    expect(document.activeElement).toBe(button('in the list'));
  });
});
