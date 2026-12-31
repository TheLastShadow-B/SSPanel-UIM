import {
  MessageSquareIcon,
  ReceiptIcon,
  ScrollTextIcon,
  ServerIcon,
  SettingsIcon,
  SunIcon,
  UsersIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { createClient } from '../api/client.ts';
import { AdminShell } from '../shell/admin-shell.tsx';
import type { AppDefinition } from '../shell/start.tsx';
import { pages } from './pages.ts';
import { useWording, WordingContext, type Wording } from './wording/index.ts';
import { zh } from './wording/zh.ts';

/** The frame with this app's menu. */
export function Shell({ account, children }: { readonly account?: ReactNode; readonly children: ReactNode }) {
  const wording = useWording();
  const items = [
    { to: '/', label: wording.menu.today, icon: SunIcon },
    { to: '/nodes', label: wording.menu.nodes, icon: ServerIcon },
    { to: '/customers', label: wording.menu.customers, icon: UsersIcon },
    { to: '/sales', label: wording.menu.sales, icon: ReceiptIcon },
    { to: '/support', label: wording.menu.support, icon: MessageSquareIcon },
    { to: '/records', label: wording.menu.records, icon: ScrollTextIcon },
    { to: '/settings', label: wording.menu.settings, icon: SettingsIcon },
  ];
  return (
    <AdminShell items={items} wording={wording.shell} account={account}>
      {children}
    </AdminShell>
  );
}

export const adminApp: AppDefinition<Wording> = { wording: zh, WordingContext, Shell, pages, api: createClient() };
