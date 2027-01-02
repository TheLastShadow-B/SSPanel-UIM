// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSomebodyThere } from './use-somebody-there.ts';

const second = 1000;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  look(true);
  vi.useRealTimers();
});

/** Somebody sees the page, or looks at something else. */
function look(isSeen: boolean): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: isSeen ? 'visible' : 'hidden' });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
}

function open({ isBack = false } = {}) {
  const hook = renderHook(() => useSomebodyThere(isBack));
  return {
    isThere: () => hook.result.current.isThere,
    visit: () => hook.result.current.visit,
    wait: (milliseconds: number) => {
      act(() => {
        vi.advanceTimersByTime(milliseconds);
      });
    },
    sees: (isSeen: boolean) => {
      act(() => {
        look(isSeen);
      });
    },
    gives: (sign: Event) => {
      act(() => {
        document.body.dispatchEvent(sign);
      });
    },
  };
}
const pointerAt = (x: number) => new PointerEvent('pointermove', { bubbles: true, screenX: x, screenY: 5 });
let way = 100;

describe('somebody at the page', () => {
  it('is there for a minute after the list has come', () => {
    const page = open();
    expect(page.isThere()).toBe(true);
    page.wait(60 * second - 1);
    expect(page.isThere()).toBe(true);
    page.wait(1);
    expect(page.isThere()).toBe(false);
  });

  it.each([
    ['the pointer moves', () => pointerAt(way++)],
    ['a button or a finger goes down', () => new PointerEvent('pointerdown', { bubbles: true })],
    ['a finger scrolls', () => new Event('touchmove', { bubbles: true })],
    ['the wheel turns', () => new Event('wheel', { bubbles: true })],
    ['a key is pressed', () => new KeyboardEvent('keydown', { bubbles: true, key: 'j' })],
  ])('is there for a minute after %s, and not longer', (_name, sign) => {
    const page = open();
    page.wait(90 * second);
    page.gives(sign());
    expect(page.isThere()).toBe(true);
    page.wait(40 * second);
    page.gives(sign());
    page.wait(40 * second);
    expect(page.isThere()).toBe(true);
    page.wait(20 * second);
    expect(page.isThere()).toBe(false);
  });

  it('is not there because the page moves below a pointer at rest, or scrolls by itself', () => {
    const page = open();
    page.gives(pointerAt(20));
    page.wait(60 * second);
    expect(page.isThere()).toBe(false);
    page.gives(pointerAt(20));
    page.gives(new Event('scroll', { bubbles: true }));
    expect(page.isThere()).toBe(false);
    page.gives(pointerAt(21));
    expect(page.isThere()).toBe(true);
  });

  it('is there although something on the page keeps the sign to itself', () => {
    const page = open();
    page.wait(60 * second);
    const menu = document.body.appendChild(document.createElement('div'));
    menu.addEventListener('keydown', (event) => {
      event.stopPropagation();
    });
    act(() => {
      menu.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' }));
    });
    menu.remove();
    expect(page.isThere()).toBe(true);
  });

  it('is not there while nobody sees the page, nor because it is seen again', () => {
    const page = open();
    page.sees(false);
    expect(page.isThere()).toBe(false);
    page.wait(60 * second);
    page.sees(true);
    expect(page.isThere()).toBe(false);
    page.gives(pointerAt(3));
    expect(page.isThere()).toBe(true);
  });

  it('is there again when the last sign of life is less than a minute old, until it is', () => {
    const page = open();
    page.gives(pointerAt(4));
    page.wait(10 * second);
    page.sees(false);
    page.wait(20 * second);
    page.sees(true);
    expect(page.isThere()).toBe(true);
    page.wait(30 * second - 1);
    expect(page.isThere()).toBe(true);
    page.wait(1);
    expect(page.isThere()).toBe(false);
  });

  it('has just come back for five seconds, each time anew', () => {
    const page = open();
    expect(page.visit()).toBeNull();
    for (const time of [1, 2]) {
      page.sees(false);
      page.sees(true);
      page.gives(pointerAt(way++));
      page.wait(5 * second - 1);
      expect(page.visit()).toBe(time);
      page.wait(1);
      expect(page.visit()).toBeNull();
    }
  });

  it('has just come back too when it comes from another page to a list that was known', () => {
    const page = open({ isBack: true });
    expect(page.visit()).toBe(0);
    page.wait(5 * second);
    expect(page.visit()).toBeNull();
  });

  it('is not there when the page was opened where nobody sees it', () => {
    look(false);
    const page = open();
    expect(page.isThere()).toBe(false);
  });
});
