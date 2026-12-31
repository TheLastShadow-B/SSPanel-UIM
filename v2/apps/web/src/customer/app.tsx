import { HouseIcon, LifeBuoyIcon, ReceiptIcon, WaypointsIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { createClient } from '../api/client.ts';
import { CustomerShell } from '../shell/customer-shell.tsx';
import type { AppDefinition } from '../shell/start.tsx';
import { pages } from './pages.ts';
import { useWording, WordingContext, type Wording } from './wording/index.ts';
import { zh } from './wording/zh.ts';

/** The frame with this app's menu. */
export function Shell({ account, children }: { readonly account?: ReactNode; readonly children: ReactNode }) {
  const wording = useWording();
  const items = [
    { to: '/', label: wording.menu.home, icon: HouseIcon },
    { to: '/lines', label: wording.menu.lines, icon: WaypointsIcon },
    { to: '/billing', label: wording.menu.billing, icon: ReceiptIcon },
    { to: '/help', label: wording.menu.help, icon: LifeBuoyIcon },
  ];
  return (
    <CustomerShell items={items} wording={wording.shell} account={account}>
      {children}
    </CustomerShell>
  );
}

export const customerApp: AppDefinition<Wording> = { wording: zh, WordingContext, Shell, pages, api: createClient() };
