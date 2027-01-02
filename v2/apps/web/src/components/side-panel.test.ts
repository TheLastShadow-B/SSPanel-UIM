// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { componentsZh } from '../wording/shared.zh.ts';
import { SidePanel } from './side-panel.tsx';
import { ComponentWordingProvider } from './wording.ts';

afterEach(cleanup);

const onStep = vi.fn<(id: string) => void>();
const panel = (open: boolean, title: string, neighbours = { previous: null, next: 'b' }) =>
  createElement(
    ComponentWordingProvider,
    { value: componentsZh },
    createElement(SidePanel, { open, title, neighbours, onStep, onClose: () => undefined, children: 'x' }),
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
