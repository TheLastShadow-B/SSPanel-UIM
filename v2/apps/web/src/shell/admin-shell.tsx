import { useState, type ReactNode } from 'react';
import Menu from 'reicon-react/icons/Menu';
import { Icon } from '../components/icon.tsx';
import { useComponentWording } from '../components/wording.ts';
import { Button } from '../ui/button.tsx';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '../ui/sheet.tsx';
import type { ShellWording } from '../wording/create.ts';
import { SideMenu, type MenuItem } from './menu.tsx';
import { panelName } from './panel-name.ts';
import { SkipLink } from './skip-link.tsx';

/** The frame around every page of the operator: menu at the left, which slides in on a phone. */
export function AdminShell({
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
  const [open, setOpen] = useState(false);
  const { close } = useComponentWording();
  return (
    <div className="min-h-dvh lg:flex">
      <SkipLink text={wording.skip} />
      <header className="sticky top-0 hidden h-dvh w-58 shrink-0 flex-col gap-6 bg-sidebar p-4 lg:flex">
        <p className="mt-6 flex h-12 items-center truncate px-4 text-lg font-bold">{panelName()}</p>
        <SideMenu items={items} label={wording.menu} />
        <div className="mt-auto ml-1">{account}</div>
      </header>
      <header className="flex h-16 items-center gap-2 px-3 lg:hidden">
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger render={<Button variant="ghost" size="icon" aria-label={wording.openMenu} />}>
            <Icon of={Menu} />
          </SheetTrigger>
          <SheetContent closeLabel={close}>
            <SheetTitle>{panelName()}</SheetTitle>
            <SideMenu
              items={items}
              label={wording.menu}
              onChoose={() => {
                setOpen(false);
              }}
            />
          </SheetContent>
        </Sheet>
        <p className="min-w-0 flex-1 truncate text-base font-medium">{panelName()}</p>
        {account}
      </header>
      <main id="content" tabIndex={-1} className="min-w-0 flex-1 px-6 pt-4 pb-12 outline-none lg:px-12 lg:py-10">
        {children}
      </main>
    </div>
  );
}
