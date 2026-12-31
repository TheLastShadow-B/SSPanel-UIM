import { MenuIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useComponentWording } from '../components/wording.ts';
import { Button } from '../ui/button.tsx';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '../ui/sheet.tsx';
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
      <header className="sticky top-0 hidden h-dvh w-52 shrink-0 flex-col gap-4 border-r bg-sidebar p-3 lg:flex">
        <p className="truncate px-2.5 pt-2 text-base font-semibold">{panelName()}</p>
        <SideMenu items={items} label={wording.menu} />
        <div className="mt-auto">{account}</div>
      </header>
      <header className="flex h-14 items-center gap-2 border-b px-2 lg:hidden">
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger render={<Button variant="ghost" size="icon-lg" aria-label={wording.openMenu} />}>
            <MenuIcon aria-hidden />
          </SheetTrigger>
          <SheetContent side="left" closeLabel={close} className="bg-sidebar">
            <SheetHeader>
              <SheetTitle className="truncate pr-10">{panelName()}</SheetTitle>
            </SheetHeader>
            <div className="px-3">
              <SideMenu
                items={items}
                label={wording.menu}
                onChoose={() => {
                  setOpen(false);
                }}
              />
            </div>
          </SheetContent>
        </Sheet>
        <p className="min-w-0 flex-1 truncate text-base font-semibold">{panelName()}</p>
        {account}
      </header>
      <main id="content" tabIndex={-1} className="min-w-0 flex-1 px-4 py-5 outline-none lg:px-7 lg:py-6">
        {children}
      </main>
    </div>
  );
}
