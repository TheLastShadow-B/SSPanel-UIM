import type { ReactNode } from 'react';
import Home from 'reicon-react/icons/Home';
import Lifebuoy from 'reicon-react/icons/Lifebuoy';
import Receipt from 'reicon-react/icons/Receipt';
import Routing from 'reicon-react/icons/Routing';
import { CustomerShell } from '../shell/customer-shell.tsx';
import { AccountCorner } from '../shell/late.tsx';
import type { AppDefinition } from '../shell/start.tsx';
import { pages } from './pages.ts';
import { useWording, WordingContext, type Wording } from './wording/index.ts';
import { zh } from './wording/zh.ts';

/** The frame with this app's menu. */
function Shell({ children }: { readonly children: ReactNode }) {
  const wording = useWording();
  const items = [
    { to: '/', label: wording.menu.home, icon: Home },
    { to: '/lines', label: wording.menu.lines, icon: Routing },
    { to: '/billing', label: wording.menu.billing, icon: Receipt },
    { to: '/help', label: wording.menu.help, icon: Lifebuoy },
  ];
  return (
    <CustomerShell
      items={items}
      wording={wording.shell}
      account={<AccountCorner wording={wording.shell} otherApp={{ href: '/admin/', label: wording.otherApp }} />}
    >
      {children}
    </CustomerShell>
  );
}

export const customerApp: AppDefinition<Wording> = {
  wording: zh,
  WordingContext,
  Shell,
  pages,
  // a link signs nobody out: the two old addresses for that lead to the start, which has the button
  moved: { '/auth/login': '/', '/auth/logout': '/', '/user/logout': '/' },
};
