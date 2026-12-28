'use client';

import { useEffect, useState } from 'react';
import { PageHeader, Shell, useMe } from '@/components/Shell';
import { api, money } from '@/lib/api';

export default function AnalyticsPage() {
  return (
    <Shell>
      <Analytics />
    </Shell>
  );
}

function Analytics() {
  const me = useMe();
  const [days, setDays] = useState(30);
  const [d, setD] = useState<any>(null);
  useEffect(() => {
    api(`/analytics?days=${days}`).then(setD);
  }, [days]);
  if (!d) return <div className="text-zinc-400">Loading…</div>;
  const cur = me.client.currency;
  const auto = d.messages.bot + d.messages.staff ? Math.round((d.messages.bot / (d.messages.bot + d.messages.staff)) * 100) : 0;
  const conv = d.funnel.chats ? Math.round((d.funnel.buyers / d.funnel.chats) * 100) : 0;

  return (
    <>
      <PageHeader title="Analytics" sub="How your WhatsApp channel is performing">
        <select className="input w-40" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
        </select>
      </PageHeader>

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Revenue" value={money(d.kpi.revenue, cur)} sub={`${d.kpi.orders} orders · avg ${money(Math.round(d.kpi.aov), cur)}`} />
        <Stat label="Chat → order conversion" value={`${conv}%`} sub={`${d.funnel.buyers} buyers from ${d.funnel.chats} chats`} />
        <Stat label="Handled by the bot" value={`${auto}%`} sub={`${d.messages.bot} bot vs ${d.messages.staff} staff replies · ${d.handoffs} handoffs`} />
        <Stat label="Bookings" value={String(d.bookings.bookings)} sub={`${d.bookings.cancelled} cancelled · ${d.bookings.no_show} no-shows`} />
        <Stat label="AI answers" value={String(d.ai.answers)} sub={`${(d.ai.tokens / 1000).toFixed(1)}k tokens`} />
        <Stat label="Customer rating" value={d.kpi.ratings ? `${Number(d.kpi.rating).toFixed(1)} ★` : '—'} sub={`${d.kpi.ratings} ratings`} />
        <Stat label="Open carts now" value={String(d.funnel.open_carts)} sub="Reminded automatically after 1h" />
        <Stat label="Messages received" value={String(d.messages.inbound)} sub={`${d.kpi.cancelled} orders cancelled`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="card p-4 lg:col-span-2">
          <h3 className="mb-0.5 text-sm font-semibold">Revenue per day</h3>
          <p className="mb-3 text-xs text-zinc-500">{cur}, cancelled orders excluded</p>
          <Bars data={d.daily.map((x: any) => ({ k: x.day, v: Number(x.revenue), tip: `${new Date(x.day).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}: ${money(x.revenue, cur)} · ${x.orders} orders · ${x.bookings} bookings` }))} />
        </div>
        <div className="card p-4">
          <h3 className="mb-3 text-sm font-semibold">Top products (units)</h3>
          {d.top.length === 0 && <p className="text-sm text-zinc-400">No orders yet.</p>}
          {d.top.map((p: any) => (
            <div key={p.name} className="mb-2.5 text-sm" title={`${p.qty} sold · ${money(p.revenue, cur)}`}>
              <div className="mb-0.5 flex justify-between">
                <span className="truncate">{p.name}</span>
                <span className="text-zinc-600 tabular-nums">{p.qty}</span>
              </div>
              <div className="h-2 rounded-full bg-zinc-100">
                <div className="h-2 rounded-full bg-brand-600" style={{ width: `${(p.qty / d.top[0].qty) * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="card p-4">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      <div className="mt-0.5 text-[11px] text-zinc-500">{sub}</div>
    </div>
  );
}

/** Single-series bar chart: one hue, 4px rounded tops on a baseline, 2px gaps, hover tooltip. */
function Bars({ data }: { data: { k: string; v: number; tip: string }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((x) => x.v));
  return (
    <div className="relative">
      <div className="flex h-48 items-end gap-[2px] border-b border-zinc-200">
        {data.map((x, i) => (
          <div key={x.k} className="flex h-full flex-1 cursor-default items-end" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            <div
              className={`w-full rounded-t-[4px] ${hover === i ? 'bg-brand-700' : 'bg-brand-600'}`}
              style={{ height: `${(x.v / max) * 100}%`, minHeight: x.v ? 2 : 0 }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-zinc-500">
        <span>{data[0] && new Date(data[0].k).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>
        <span>{data.length && new Date(data[data.length - 1]!.k).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>
      </div>
      {hover !== null && (
        <div className="pointer-events-none absolute -top-2 left-1/2 -translate-x-1/2 rounded-md bg-zinc-900 px-2 py-1 text-xs whitespace-nowrap text-white">{data[hover]!.tip}</div>
      )}
    </div>
  );
}
