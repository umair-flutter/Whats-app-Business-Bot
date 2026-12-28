'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, useState } from 'react';
import { api, getToken, setToken } from '@/lib/api';

export interface Me {
  user: { id: string; email: string; name: string; role: 'owner' | 'agent' };
  client: any;
  platformAdmin: boolean;
  dryRun: boolean;
  simulator: boolean;
}

const MeCtx = createContext<Me | null>(null);
export const useMe = () => useContext(MeCtx)!;

const NAV = [
  { href: '/', label: 'Inbox', icon: '💬' },
  { href: '/orders', label: 'Orders', icon: '🧾' },
  { href: '/bookings', label: 'Bookings', icon: '📅' },
  { href: '/catalog', label: 'Catalog', icon: '🍕' },
  { href: '/broadcasts', label: 'Broadcasts', icon: '📣' },
  { href: '/analytics', label: 'Analytics', icon: '📈' },
  { href: '/simulator', label: 'Simulator', icon: '📱' },
  { href: '/settings', label: 'Settings', icon: '⚙️' },
];

export function Shell({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  const [me, setMe] = useState<Me | null>(null);
  const [err, setErr] = useState('');
  const path = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!getToken()) {
      router.replace('/login');
      return;
    }
    api<Me>('/me').then(setMe).catch((e) => setErr(e.message));
  }, [router]);

  if (err) return <div className="p-10 text-red-600">Could not reach the bot server: {err}</div>;
  if (!me) return <div className="grid h-screen place-items-center text-zinc-400">Loading…</div>;

  return (
    <MeCtx.Provider value={me}>
      <div className="flex h-screen overflow-hidden">
        <aside className="flex w-16 shrink-0 flex-col items-center gap-1 border-r border-zinc-200 bg-white py-3 lg:w-52 lg:items-stretch lg:px-3">
          <div className="mb-3 flex items-center gap-2 px-1">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-brand-600 text-lg text-white">✆</div>
            <div className="hidden min-w-0 lg:block">
              <div className="truncate text-sm font-semibold">{me.client.name}</div>
              <div className="truncate text-[11px] text-zinc-500">{me.client.display_phone || 'WhatsApp Bot'}</div>
            </div>
          </div>
          {NAV.filter((n) => n.href !== '/simulator' || me.simulator).map((n) => {
            const active = n.href === '/' ? path === '/' : path.startsWith(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                title={n.label}
                className={`flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm ${active ? 'bg-brand-50 font-semibold text-brand-700' : 'text-zinc-600 hover:bg-zinc-100'}`}
              >
                <span className="text-lg">{n.icon}</span>
                <span className="hidden lg:inline">{n.label}</span>
              </Link>
            );
          })}
          <div className="mt-auto hidden px-1 text-[11px] text-zinc-500 lg:block">
            {me.dryRun && <div className="mb-2 rounded-md bg-amber-50 px-2 py-1 text-amber-700">Dry-run: messages are not sent to WhatsApp</div>}
            <div className="truncate">{me.user.name || me.user.email}</div>
            <button
              className="mt-1 text-zinc-400 hover:text-red-600"
              onClick={() => {
                setToken(null);
                router.replace('/login');
              }}
            >
              Sign out
            </button>
          </div>
        </aside>
        <main className={`min-w-0 flex-1 overflow-auto ${wide ? '' : 'p-6'}`}>{children}</main>
      </div>
    </MeCtx.Provider>
  );
}

export function PageHeader({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold">{title}</h1>
        {sub && <p className="text-sm text-zinc-500">{sub}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export const STATUS_STYLE: Record<string, string> = {
  pending: 'bg-amber-100 text-amber-800',
  confirmed: 'bg-sky-100 text-sky-800',
  preparing: 'bg-violet-100 text-violet-800',
  ready: 'bg-teal-100 text-teal-800',
  out_for_delivery: 'bg-indigo-100 text-indigo-800',
  delivered: 'bg-green-100 text-green-800',
  cancelled: 'bg-zinc-200 text-zinc-600',
  completed: 'bg-green-100 text-green-800',
  no_show: 'bg-red-100 text-red-700',
  paid: 'bg-green-100 text-green-800',
  unpaid: 'bg-zinc-100 text-zinc-600',
  failed: 'bg-red-100 text-red-700',
  refunded: 'bg-zinc-200 text-zinc-600',
};

export const label = (s: string) => s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
