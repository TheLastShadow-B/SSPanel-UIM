import type { ReactNode } from 'react';
import type { ShellWording } from '../wording/create.ts';
import { BottomMenu, SideMenu, type MenuItem } from './menu.tsx';
import { panelName } from './panel-name.ts';
import { SkipLink } from './skip-link.tsx';

/** The frame around every page of a customer: menu at the left on a computer, at the bottom on a phone. */
export function CustomerShell({
  items,
  wording,
  account,
  children,
}: {
  readonly items: readonly MenuItem[];
  readonly wording: ShellWording;
  /** The account menu, once somebody is signed in. */
  readonly account?: ReactNode;
  readonly children: ReactNode;
}) {
  // what sticks to the bottom of the window stays above the menu
  return (
    <div className="min-h-dvh max-lg:[--bottom-menu:3.5rem] lg:flex">
      <SkipLink text={wording.skip} />
      <header className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col gap-4 border-r bg-sidebar p-3 lg:flex">
        <p className="truncate px-2.5 pt-2 text-base font-semibold">{panelName()}</p>
        <SideMenu items={items} label={wording.menu} />
        <div className="mt-auto">{account}</div>
      </header>
      <header className="flex h-14 items-center justify-between gap-3 border-b px-4 lg:hidden">
        <p className="truncate text-base font-semibold">{panelName()}</p>
        {account}
      </header>
      <main id="content" tabIndex={-1} className="min-w-0 flex-1 px-4 pt-5 pb-24 outline-none lg:px-8 lg:py-7">
        <div className="mx-auto w-full max-w-5xl">{children}</div>
      </main>
      <BottomMenu items={items} label={wording.menu} />
    </div>
  );
}
