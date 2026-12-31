// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyList, type ListState } from './address.ts';
import { useListState } from './use-list-state.ts';

const searching = (search: string): ListState => ({ ...emptyList, search });

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function open() {
  const write = vi.fn<(list: ListState) => void>();
  const hook = renderHook(({ address }) => useListState(address, write), { initialProps: { address: emptyList } });
  return {
    write,
    shown: () => hook.result.current[0].search,
    type: (search: string) => {
      act(() => {
        hook.result.current[1](searching(search));
      });
    },
    pause: () => {
      act(() => {
        vi.advanceTimersByTime(300);
      });
    },
    address: (address: ListState) => {
      hook.rerender({ address });
    },
  };
}

describe('the state of a list', () => {
  it('shows letters at once and writes the address when the typing pauses', () => {
    const list = open();
    list.type('h');
    list.type('hk');
    expect(list.shown()).toBe('hk');
    expect(list.write).not.toHaveBeenCalled();
    list.pause();
    expect(list.write.mock.calls).toEqual([[searching('hk')]]);
  });

  it('keeps letters typed while the address is still on its way', () => {
    const list = open();
    list.type('hk');
    list.pause();
    list.type('hk 0');
    list.address(searching('hk'));
    expect(list.shown()).toBe('hk 0');
    list.pause();
    expect(list.write).toHaveBeenLastCalledWith(searching('hk 0'));
  });

  it('follows a change of the address from outside and forgets what was being typed', () => {
    const list = open();
    list.type('hk');
    list.address(searching('jp'));
    expect(list.shown()).toBe('jp');
    list.pause();
    expect(list.write).not.toHaveBeenCalled();
  });
});
