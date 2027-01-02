// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useNews } from './news.tsx';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

type Given = Parameters<typeof useNews>;
function open(...first: Given) {
  const hook = renderHook((given: Given) => useNews(...given), { initialProps: first });
  return {
    answer: (...given: Given) => {
      hook.rerender(given);
    },
    /** What is read out on the page, and what in the open item. */
    said: () => {
      const { text, isInItem } = hook.result.current;
      return isInItem ? ['', text] : [text, ''];
    },
    wait: (milliseconds: number) => {
      act(() => {
        vi.advanceTimersByTime(milliseconds);
      });
    },
  };
}

describe('the news', () => {
  it('are said when an answer brings them, and are gone after ten seconds', () => {
    const page = open(1, '', false);
    page.answer(2, 'HK is down.', false);
    expect(page.said()).toEqual(['HK is down.', '']);
    page.wait(9999);
    expect(page.said()).toEqual(['HK is down.', '']);
    page.wait(1);
    expect(page.said()).toEqual(['', '']);
    // the same words once more are said once more
    page.answer(3, 'HK is down.', false);
    expect(page.said()).toEqual(['HK is down.', '']);
  });

  it('are not what was known from an earlier visit, but can be what the first answer says', () => {
    expect(open(1, 'HK is down.', false).said()).toEqual(['', '']);
    cleanup();
    const page = open(undefined, '', false);
    page.answer(1, 'All of them stopped.', false);
    expect(page.said()).toEqual(['All of them stopped.', '']);
  });

  it('are not said again when an item is opened or closed', () => {
    const page = open(1, '', true);
    page.answer(2, 'HK is down.', true);
    expect(page.said()).toEqual(['', 'HK is down.']);
    page.answer(2, 'HK is down.', false);
    expect(page.said()).toEqual(['', 'HK is down.']);
    page.wait(10_000);
    page.answer(3, 'HK is back.', false);
    expect(page.said()).toEqual(['HK is back.', '']);
    page.answer(3, 'HK is back.', true);
    expect(page.said()).toEqual(['HK is back.', '']);
  });
});
