// @vitest-environment happy-dom
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProblem } from '../api/problem.ts';
import { componentsZh } from '../wording/shared.zh.ts';
import { ActionButton, useAction } from './progress-button.tsx';
import { ComponentWordingProvider } from './wording.ts';

afterEach(cleanup);

const labels = { idle: 'save', working: 'saving', done: 'saved', failed: 'again' };

// an icon's drawing brings line breaks of its own
const words = (element: HTMLElement): string => element.textContent.trim();

function show(action: () => Promise<unknown>) {
  render(
    createElement(ComponentWordingProvider, { value: componentsZh }, createElement(ActionButton, { labels, action })),
  );
  return screen.getByRole('button');
}

describe('a button for a piece of work', () => {
  it('shows progress and the result, and does the work once however often it is pressed', async () => {
    let finish = (): void => undefined;
    const action = vi.fn(
      () =>
        new Promise<void>((done) => {
          finish = done;
        }),
    );
    const button = show(action);
    await userEvent.click(button);
    await userEvent.click(button);
    expect(words(button)).toBe('saving');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(action).toHaveBeenCalledTimes(1);
    act(() => {
      finish();
    });
    await vi.waitFor(() => {
      expect(words(button)).toBe('saved');
    });
  });

  it('says why it failed, with the number that leads to the log, and can be pressed again', async () => {
    const problem = new ApiProblem({ title: 'x', status: 500, code: 'internal', errors: [], request_id: '01J0' });
    const action = vi.fn(() => Promise.reject(problem));
    const button = show(action);
    await userEvent.click(button);
    expect(words(await screen.findByRole('alert'))).toBe('服务器出错了，请稍后再试。编\u2060号\u00a001J0');
    expect(words(button)).toBe('again');
    await userEvent.click(button);
    expect(action).toHaveBeenCalledTimes(2);
  });

  it('runs once even when it is asked twice before React has drawn', async () => {
    const work = vi.fn(() => Promise.resolve());
    const { result } = renderHook(() => useAction(work));
    await act(async () => {
      result.current.run();
      result.current.run();
      await Promise.resolve();
    });
    expect(work).toHaveBeenCalledTimes(1);
  });
});
