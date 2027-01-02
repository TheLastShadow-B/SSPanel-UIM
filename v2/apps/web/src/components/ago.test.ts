// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { componentsZh } from '../wording/shared.zh.ts';
import { Ago, agoText } from './ago.tsx';
import { ComponentWordingProvider } from './wording.ts';

const second = 1000;
const minute = 60 * second;
const hour = 60 * minute;
const day = 24 * hour;

describe('how long ago something was', () => {
  it.each([
    [0, '0 秒前'],
    [59 * second + 999, '59 秒前'],
    [minute, '1 分钟前'],
    [hour - 1, '59 分钟前'],
    [hour, '1 小时前'],
    [day - 1, '23 小时前'],
    [day, '1 天前'],
    [3 * day + 5 * hour, '3 天前'],
    // the clocks differ a little
    [-2 * second, '0 秒前'],
  ])('says for %i ms: %s', (milliseconds, text) => {
    expect(agoText(milliseconds, componentsZh)).toBe(text);
  });
});

describe('a moment in the past', () => {
  const now = Date.parse('2026-03-01T12:00:00+08:00');
  beforeEach(() => {
    vi.useFakeTimers({ now });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('grows older by itself, and shows the full time when it is pressed, and again how long ago', () => {
    const ago = createElement(Ago, { since: now - 58 * second, full: '2026-03-01 11:59:02' });
    render(createElement(ComponentWordingProvider, { value: componentsZh }, ago));
    const button = screen.getByRole('button');
    expect(button.textContent).toBe('58 秒前');
    expect(button.title).toBe('2026-03-01 11:59:02');
    act(() => {
      vi.advanceTimersByTime(2 * second);
    });
    expect(button.textContent).toBe('1 分钟前');
    fireEvent.click(button);
    expect(button.textContent).toBe('2026-03-01 11:59:02');
    fireEvent.click(button);
    expect(button.textContent).toBe('1 分钟前');
  });
});
