// @vitest-environment happy-dom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyList } from './address.ts';
import { useSteadyRows, type Entry } from './steady.ts';

interface Item {
  readonly name: string;
  readonly value: number;
}

afterEach(cleanup);

/** A list that is sorted by the value, the highest first. */
function open(first: readonly Item[], firstVisit: number | null = null) {
  /** Each look at the list is an answer of its own, unless it says that it is not. */
  let answers = 0;
  const given = (
    items: readonly Item[],
    more: { isHeld?: boolean; search?: string; visit?: number | null; isSameAnswer?: boolean } = {},
  ) => {
    const { isHeld = false, search = '', visit = null, isSameAnswer = false } = more;
    if (!isSameAnswer) answers++;
    const fresh: Entry<Item>[] = items
      .filter(({ name }) => name.includes(search))
      .toSorted((a, b) => b.value - a.value)
      .map((item) => ({ id: item.name, item }));
    return {
      fresh,
      data: items,
      at: answers,
      idOf: ({ name }: Item): string => name,
      choice: { ...emptyList, search },
      isHeld,
      visit,
      gone: (item: Item): Item => ({ ...item, value: -1 }),
    };
  };
  const hook = renderHook(useSteadyRows<Item>, {
    initialProps: given(first, { visit: firstVisit }),
  });
  return {
    show: (...now: Parameters<typeof given>) => {
      hook.rerender(given(...now));
    },
    shown: () => hook.result.current.map(({ id, item }) => `${id}${item.value}`).join(' '),
  };
}

const [a, b, c] = [
  { name: 'a', value: 3 },
  { name: 'b', value: 2 },
  { name: 'c', value: 1 },
];
const risen = [a, b, { name: 'c', value: 9 }];

describe('the order of a list', () => {
  it('follows new values while nobody is there', () => {
    const list = open([a, b, c]);
    list.show(risen);
    expect(list.shown()).toBe('c9 a3 b2');
  });

  it('stays while somebody is there, with the new values in place', () => {
    const list = open([a, b, c]);
    list.show(risen, { isHeld: true });
    expect(list.shown()).toBe('a3 b2 c9');
  });

  it('does not move in the moment in which the list is left, but with the next values', () => {
    const list = open([a, b, c]);
    list.show(risen, { isHeld: true });
    list.show(risen, { isSameAnswer: true });
    expect(list.shown()).toBe('a3 b2 c9');
    // the very same values, and a new answer all the same
    list.show(risen);
    expect(list.shown()).toBe('c9 a3 b2');
  });

  it('does not take a new array for a new answer', () => {
    const list = open([a, b, c]);
    list.show(risen, { isHeld: true });
    list.show([...risen], { isSameAnswer: true });
    expect(list.shown()).toBe('a3 b2 c9');
    // what somebody has changed on the page is seen at once, where it stands
    list.show([a, { name: 'b', value: 99 }], { isSameAnswer: true });
    expect(list.shown()).toBe('a3 b99 c-1');
  });

  it('is right at once when the person chooses something', () => {
    const list = open([a, b, c]);
    list.show(risen, { isHeld: true });
    list.show(risen, { isHeld: true, search: 'c' });
    expect(list.shown()).toBe('c9');
    list.show(risen, { isHeld: true });
    expect(list.shown()).toBe('c9 a3 b2');
  });

  it('keeps the place of a row that is gone or no longer matches, and puts new ones at the end', () => {
    const list = open([a, b, c]);
    list.show([{ name: 'd', value: 7 }, a, c], { isHeld: true });
    expect(list.shown()).toBe('a3 b-1 c1 d7');
    list.show([{ name: 'd', value: 7 }, a, c]);
    expect(list.shown()).toBe('d7 a3 c1');
  });

  it('is right for somebody who has just come back to the page, also under a resting pointer, and only once', () => {
    const list = open([a, b, c]);
    list.show(risen, { isHeld: true, visit: 1 });
    expect(list.shown()).toBe('c9 a3 b2');
    list.show([a, b, c], { isHeld: true, visit: 1 });
    expect(list.shown()).toBe('c1 a3 b2');
    list.show([a, b, c], { isHeld: true, visit: 2 });
    expect(list.shown()).toBe('a3 b2 c1');
  });

  it('stays for somebody who came back a while ago and is at work by now', () => {
    const list = open([a, b, c]);
    list.show([a, b, c], { isHeld: true, visit: 1, isSameAnswer: true });
    list.show([a, b, c], { isHeld: true, isSameAnswer: true });
    list.show(risen, { isHeld: true });
    expect(list.shown()).toBe('a3 b2 c9');
    list.show(risen);
    expect(list.shown()).toBe('c9 a3 b2');
  });

  it('is right for them also when they choose something before the first answer', () => {
    const list = open([a, b, c]);
    list.show([a, b, c], { isHeld: true, visit: 1, search: 'a', isSameAnswer: true });
    list.show([a, b, c], { isHeld: true, visit: 1, isSameAnswer: true });
    list.show(risen, { isHeld: true, visit: 1 });
    expect(list.shown()).toBe('c9 a3 b2');
  });

  it('is right with the first answer when the list was known from an earlier visit, and only with that one', () => {
    const list = open([a, b, c], 0);
    list.show(risen, { isHeld: true, visit: 0 });
    expect(list.shown()).toBe('c9 a3 b2');
    list.show([a, b, c], { isHeld: true, visit: 0 });
    expect(list.shown()).toBe('c1 a3 b2');
  });
});
