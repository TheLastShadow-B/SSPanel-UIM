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
    <div className="min-h-dvh max-lg:[--bottom-menu:5rem] lg:flex">
      <SkipLink text={wording.skip} />
      <header className="sticky top-0 hidden h-dvh w-58 shrink-0 flex-col gap-6 bg-sidebar p-4 lg:flex">
        <p className="mt-6 flex h-12 items-center truncate px-4 text-lg font-bold">{panelName()}</p>
        <SideMenu items={items} label={wording.menu} />
        <div className="mt-auto ml-1">{account}</div>
      </header>
      <header className="flex h-16 items-center justify-between gap-2 pr-3 pl-6 lg:hidden">
        <p className="truncate text-base font-medium">{panelName()}</p>
        {account}
      </header>
      <main id="content" tabIndex={-1} className="min-w-0 flex-1 px-6 pt-4 pb-32 outline-none lg:px-12 lg:py-10">
        <div className="mx-auto w-full max-w-5xl">{children}</div>
      </main>
      <BottomMenu items={items} label={wording.menu} />
    </div>
  );
}
