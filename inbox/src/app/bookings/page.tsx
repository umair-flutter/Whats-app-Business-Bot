'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { label, PageHeader, Shell, STATUS_STYLE } from '@/components/Shell';
import { api, openStream } from '@/lib/api';

export default function BookingsPage() {
  return (
    <Shell>
      <Bookings />
    </Shell>
  );
}

function Bookings() {
  const [rows, setRows] = useState<any[]>([]);
  const [days, setDays] = useState(7);
  const load = useCallback(() => {
    const from = new Date();
    from.setHours(0, 0, 0, 0);
    const to = new Date(from.getTime() + days * 86400e3);
    return api(`/bookings?from=${from.toISOString()}&to=${to.toISOString()}`).then(setRows);
  }, [days]);
  useEffect(() => {
    load();
    return openStream({ booking: () => load() });
  }, [load]);

  const byDay = useMemo(() => {
    const m = new Map<string, any[]>();
    for (const b of rows) {
      const k = new Date(b.starts_at).toDateString();
      m.set(k, [...(m.get(k) ?? []), b]);
    }
    return [...m.entries()];
  }, [rows]);

  async function setStatus(id: string, status: string) {
    await api(`/bookings/${id}`, { method: 'PATCH', body: { status } });
    load();
  }

  return (
    <>
      <PageHeader title="Bookings" sub={`${rows.filter((r) => r.status === 'confirmed').length} upcoming`}>
        <select className="input w-40" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          <option value={1}>Today</option>
          <option value={7}>Next 7 days</option>
          <option value={30}>Next 30 days</option>
        </select>
      </PageHeader>
      {byDay.length === 0 && <div className="card p-10 text-center text-sm text-zinc-400">No bookings in this period.</div>}
      <div className="space-y-5">
        {byDay.map(([day, items]) => (
          <div key={day}>
            <h3 className="mb-2 text-sm font-semibold text-zinc-600">{new Date(day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
            <div className="card divide-y divide-zinc-100">
              {items.map((b) => (
                <div key={b.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                  <div className="w-20 font-semibold">{new Date(b.starts_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</div>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{b.customer_name || b.customer_display || `+${b.wa_id}`}</div>
                    <div className="text-xs text-zinc-500">
                      {b.service_name ?? 'Appointment'} · +{b.wa_id}
                    </div>
                  </div>
                  <span className={`chip ${STATUS_STYLE[b.status]}`}>{label(b.status)}</span>
                  {b.status === 'confirmed' && (
                    <div className="flex gap-1">
                      <button className="btn-ghost py-1 text-xs" onClick={() => setStatus(b.id, 'completed')}>
                        ✓ Done
                      </button>
                      <button className="btn-ghost py-1 text-xs" onClick={() => setStatus(b.id, 'no_show')}>
                        No-show
                      </button>
                      <button className="btn-ghost py-1 text-xs text-red-600" onClick={() => confirm('Cancel this booking and notify the customer?') && setStatus(b.id, 'cancelled')}>
                        Cancel
                      </button>
                    </div>
                  )}
                  {b.session_id && (
                    <Link href={`/?chat=${b.session_id}`} className="text-xs text-brand-700">
                      Chat →
                    </Link>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
