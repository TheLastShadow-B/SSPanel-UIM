import { useEffect, useRef, useState } from 'react';
import { sameList, type ListState } from './address.ts';

interface Local {
  readonly list: ListState;
  /** The address as it was at the last look. */
  readonly seen: ListState;
  /** What this list wrote last, to tell its own change of the address from one that came from outside. */
  readonly written: ListState;
  /** Counts the changes from outside. */
  readonly round: number;
}

/**
 * Keeps what is typed at once, and writes it to the address when the typing pauses: browsers refuse an address that
 * changes with every letter. A change of the address from outside, such as "back", wins over what is on the page.
 */
export function useListState(
  fromAddress: ListState,
  write: (list: ListState) => void,
  pause = 250,
): [ListState, (list: ListState) => void] {
  const [local, setLocal] = useState<Local>({ list: fromAddress, seen: fromAddress, written: fromAddress, round: 0 });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  if (!sameList(fromAddress, local.seen)) {
    setLocal(
      sameList(fromAddress, local.written)
        ? { ...local, seen: fromAddress }
        : { list: fromAddress, seen: fromAddress, written: fromAddress, round: local.round + 1 },
    );
  }

  // what was typed before a change from outside must not be written after it
  useEffect(
    () => () => {
      clearTimeout(timer.current);
    },
    [local.round],
  );

  const change = (list: ListState): void => {
    clearTimeout(timer.current);
    const save = (): void => {
      setLocal((now) => ({ ...now, written: list }));
      write(list);
    };
    setLocal((now) => ({ ...now, list }));
    if (list.search === local.list.search || list.search === '') save();
    else timer.current = setTimeout(save, pause);
  };
  return [local.list, change];
}
