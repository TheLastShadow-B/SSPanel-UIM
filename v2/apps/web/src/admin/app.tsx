import type { ReactNode } from 'react';
import Document from 'reicon-react/icons/Document';
import Gear from 'reicon-react/icons/Gear';
import Message from 'reicon-react/icons/Message';
import Receipt from 'reicon-react/icons/Receipt';
import Server from 'reicon-react/icons/Server';
import Sun from 'reicon-react/icons/Sun';
import Users from 'reicon-react/icons/Users';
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
    { to: '/', label: wording.menu.today, icon: Sun },
    { to: '/nodes', label: wording.menu.nodes, icon: Server },
    { to: '/customers', label: wording.menu.customers, icon: Users },
    { to: '/sales', label: wording.menu.sales, icon: Receipt },
    { to: '/support', label: wording.menu.support, icon: Message },
    { to: '/records', label: wording.menu.records, icon: Document },
    { to: '/settings', label: wording.menu.settings, icon: Gear },
  ];
  return (
    <AdminShell items={items} wording={wording.shell} account={account}>
      {children}
    </AdminShell>
  );
}

export const adminApp: AppDefinition<Wording> = { wording: zh, WordingContext, Shell, pages, api: createClient() };
