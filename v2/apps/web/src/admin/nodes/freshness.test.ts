// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProblem } from '../../api/problem.ts';
import { ComponentWordingProvider } from '../../components/wording.ts';
import { componentsZh } from '../../wording/shared.zh.ts';
import { WordingContext } from '../wording/index.ts';
import { zh } from '../wording/zh.ts';
import { Freshness } from './freshness.tsx';

const second = 1000;
const minute = 60 * second;
const now = Date.parse('2026-03-01T12:00:00+08:00');

beforeEach(() => {
  vi.useFakeTimers({ now });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const failure = (status: number, retryAfter: number | null = null): ApiProblem =>
  new ApiProblem({ title: '', status, code: 'x', errors: [], request_id: null }, retryAfter);
const wait = (milliseconds: number): void => {
  act(() => {
    vi.advanceTimersByTime(milliseconds);
  });
};

interface Given {
  readonly isAsking?: boolean;
  readonly isSigningIn?: boolean;
  readonly error?: unknown;
  readonly at?: number;
}

/** What the page says about an answer that is so old. */
function saying(age: number, given: Given = {}) {
  const element = (more: Given) => {
    const { isSigningIn = false, ...rest } = more;
    const asked = [{ at: now - age, isAsking: false, error: null, ...rest }];
    const sentence = createElement(Freshness, { nodes: [], asked, isSigningIn, onSignIn: () => undefined });
    const words = createElement(ComponentWordingProvider, { value: componentsZh }, sentence);
    return createElement(WordingContext, { value: zh }, words);
  };
  const page = render(element(given));
  return {
    text: () => screen.getByRole('status').textContent,
    change: (more: Given) => {
      page.rerender(element(more));
    },
  };
}

describe('old values', () => {
  it('are called old when the answer to the next question takes half a second, until it is there', () => {
    const page = saying(60 * minute);
    page.change({ isAsking: true });
    wait(499);
    expect(page.text()).toBe('');
    wait(1);
    expect(page.text()).toBe('正在更新，这是1 小时前的状态。');
    page.change({ isAsking: false, at: Date.now() });
    expect(page.text()).toBe('');
    // the next question begins from nothing
    page.change({ isAsking: true });
    wait(499);
    expect(page.text()).toBe('');
  });

  it('say nothing at any moment when each answer comes within half a second', () => {
    const page = saying(60 * minute);
    for (let question = 0; question < 20; question++) {
      page.change({ isAsking: true });
      for (let passed = 0; passed < 490; passed += 10) {
        wait(10);
        expect(page.text()).toBe('');
      }
      page.change({ isAsking: false });
      wait(200);
    }
  });

  it('are as good as new for a minute, and no longer', () => {
    const page = saying(50 * second, { isAsking: true });
    wait(10 * second);
    expect(page.text()).toBe('');
    wait(second);
    expect(page.text()).toBe('正在更新，这是1 分钟前的状态。');
  });
});

describe('a question without an answer', () => {
  it('is said at once, and stays while the next one is on its way', () => {
    const page = saying(15 * second, { error: failure(0) });
    expect(page.text()).toBe('连不上服务器，这是15 秒前的状态。');
    page.change({ error: failure(0), isAsking: true });
    wait(second);
    expect(page.text()).toBe('连不上服务器，这是16 秒前的状态。');
  });

  it('is no fault of a server that asks for a moment, until the values are a minute old', () => {
    const page = saying(30 * second, { error: failure(503, 5) });
    expect(page.text()).toBe('');
    wait(31 * second);
    expect(page.text()).toBe('服务器正忙，这是1 分钟前的状态。');
  });

  it('does not show a full time: how old it is says enough', () => {
    saying(60 * minute, { error: failure(500) });
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('a session that has ended', () => {
  const ended = new ApiProblem({ title: '', status: 401, code: 'not_signed_in', errors: [], request_id: null }, null);

  it('is said while the window asks for the password, and not that something is on its way', () => {
    const page = saying(60 * minute, { isAsking: true, isSigningIn: true });
    wait(second);
    expect(page.text()).toBe('登录已失效，这是1 小时前的状态。');
    // also when the server was away before
    page.change({ isAsking: true, isSigningIn: true, error: failure(0) });
    expect(page.text()).toBe('登录已失效，这是1 小时前的状态。');
  });

  it('is over when that window goes: an answer that takes long is on its way then, and none when it was only closed', () => {
    const page = saying(60 * minute, { isAsking: true, isSigningIn: true });
    wait(minute);
    page.change({ isAsking: true });
    wait(499);
    expect(page.text()).toBe('');
    wait(1);
    expect(page.text()).toBe('正在更新，这是1 小时前的状态。');
  });

  it('offers to sign in again once that window is closed', () => {
    const page = saying(60 * minute, { error: ended });
    expect(screen.getByRole('button', { name: '重新登录' })).toBeDefined();
    page.change({ error: ended, isAsking: true, isSigningIn: true });
    expect(screen.queryByRole('button')).toBeNull();
  });
});
