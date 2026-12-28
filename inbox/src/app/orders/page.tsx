'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { label, PageHeader, Shell, STATUS_STYLE, useMe } from '@/components/Shell';
import { api, ago, fmtDateTime, money, openStream, ping } from '@/lib/api';

const COLUMNS = ['pending', 'confirmed', 'preparing', 'ready', 'out_for_delivery', 'delivered'] as const;
const NEXT: Record<string, string> = { pending: 'confirmed', confirmed: 'preparing', preparing: 'out_for_delivery', ready: 'delivered', out_for_delivery: 'delivered' };

export default function OrdersPage() {
  return (
    <Shell>
      <Orders />
    </Shell>
  );
}

function Orders() {
  const [orders, setOrders] = useState<any[]>([]);
  const [view, setView] = useState<'board' | 'list'>('board');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(() => api(`/orders?q=${encodeURIComponent(q)}`).then(setOrders), [q]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('o');
    if (id) setOpen(id);
    return openStream({
      order: (o) => {
        setOrders((prev) => {
          const exists = prev.some((x) => x.id === o.id);
          if (!exists) ping();
          return exists ? prev.map((x) => (x.id === o.id ? { ...x, ...o } : x)) : [o, ...prev];
        });
        if (!o.wa_id) load(); // new order from the stream lacks the customer join
      },
    });
  }, [load]);

  const today = orders.filter((o) => new Date(o.created_at).toDateString() === new Date().toDateString());
  const active = orders.filter((o) => o.status !== 'cancelled' && (o.status !== 'delivered' || Date.now() - +new Date(o.updated_at) < 12 * 3600e3));

  return (
    <>
      <PageHeader title="Orders" sub={`${today.length} today · ${money(today.filter((o) => o.status !== 'cancelled').reduce((a, o) => a + Number(o.total), 0), orders[0]?.currency ?? '')}`}>
        <input className="input w-56" placeholder="Search # / name / phone" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="flex rounded-lg border border-zinc-200 bg-white p-0.5">
          {(['board', 'list'] as const).map((v) => (
            <button key={v} onClick={() => setView(v)} className={`btn ${view === v ? 'bg-zinc-900 text-white' : 'text-zinc-600'}`}>
              {v === 'board' ? 'Board' : 'All orders'}
            </button>
          ))}
        </div>
      </PageHeader>

      {view === 'board' ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3 2xl:grid-cols-6">
          {COLUMNS.map((col) => {
            const items = active.filter((o) => o.status === col);
            return (
              <div key={col} className="rounded-xl bg-zinc-100/70 p-2">
                <div className="mb-2 flex items-center justify-between px-1 text-xs font-semibold text-zinc-600">
                  {label(col)} <span className="rounded-full bg-white px-2">{items.length}</span>
                </div>
                <div className="space-y-2">
                  {items.map((o) => (
                    <OrderCard key={o.id} o={o} onOpen={() => setOpen(o.id)} onChanged={load} />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-zinc-100 text-left text-xs text-zinc-500">
              <tr>
                {['#', 'Customer', 'Items', 'Total', 'Payment', 'Status', 'Placed'].map((h) => (
                  <th key={h} className="px-3 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id} className="cursor-pointer border-b border-zinc-50 hover:bg-zinc-50" onClick={() => setOpen(o.id)}>
                  <td className="px-3 py-2 font-semibold">#{o.order_number}</td>
                  <td className="px-3 py-2">{o.customer_name || `+${o.wa_id}`}</td>
                  <td className="max-w-xs truncate px-3 py-2 text-zinc-500">{o.items.map((i: any) => `${i.qty}× ${i.name}`).join(', ')}</td>
                  <td className="px-3 py-2">{money(o.total, o.currency)}</td>
                  <td className="px-3 py-2">
                    <span className={`chip ${STATUS_STYLE[o.payment_status]}`}>
                      {o.payment_method.toUpperCase()} · {label(o.payment_status)}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <span className={`chip ${STATUS_STYLE[o.status]}`}>{label(o.status)}</span>
                  </td>
                  <td className="px-3 py-2 text-zinc-500">{ago(o.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <OrderDrawer id={open} onClose={() => setOpen(null)} onChanged={load} />}
    </>
  );
}

function OrderCard({ o, onOpen, onChanged }: { o: any; onOpen: () => void; onChanged: () => void }) {
  const next = o.fulfilment === 'pickup' && o.status === 'preparing' ? 'ready' : NEXT[o.status];
  const late = o.status !== 'delivered' && Date.now() - +new Date(o.created_at) > 60 * 60e3;
  return (
    <div className={`card cursor-pointer p-2.5 text-sm shadow-sm hover:border-brand-500 ${late ? 'border-red-300' : ''}`} onClick={onOpen}>
      <div className="flex items-center justify-between">
        <b>#{o.order_number}</b>
        <span className={`text-[11px] ${late ? 'font-semibold text-red-600' : 'text-zinc-400'}`}>{ago(o.created_at)}</span>
      </div>
      <div className="truncate text-xs text-zinc-600">{o.customer_name || `+${o.wa_id ?? ''}`}</div>
      <div className="my-1 text-xs text-zinc-500">{o.items.map((i: any) => `${i.qty}× ${i.name}`).join(', ')}</div>
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold">{money(o.total, o.currency)}</span>
        <span className="text-[11px]">
          {o.fulfilment === 'pickup' ? '🏪' : '🛵'} {o.payment_method === 'cod' ? '💵' : o.payment_status === 'paid' ? '💳✅' : '💳⏳'}
        </span>
      </div>
      {next && (
        <button
          className="btn-primary mt-2 w-full py-1 text-xs"
          onClick={async (e) => {
            e.stopPropagation();
            await api(`/orders/${o.id}/status`, { method: 'PATCH', body: { status: next } });
            onChanged();
          }}
        >
          → {label(next)}
        </button>
      )}
    </div>
  );
}

function OrderDrawer({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const me = useMe();
  const [o, setO] = useState<any>(null);
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState('');
  const load = useCallback(() => api(`/orders/${id}`).then(setO), [id]);
  useEffect(() => {
    load();
  }, [load]);
  if (!o) return null;

  async function setStatus(status: string) {
    const r = await api(`/orders/${id}/status`, { method: 'PATCH', body: { status, note: note || undefined } });
    setMsg(
      r.notified === 'text' ? '✅ Customer notified on WhatsApp' : r.notified === 'template' ? '✅ Customer notified with template' : r.notified === 'failed' ? '⚠️ Notification failed' : 'ℹ️ Customer not notified (24h window closed and no order_update template set)',
    );
    setNote('');
    load();
    onChanged();
  }
  const methods = ['stripe', 'jazzcash', 'easypaisa'].filter((m) => me.client.payment_config?.[m]?.enabled);

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/20" onClick={onClose}>
      <div className="h-full w-full max-w-md overflow-y-auto bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Order #{o.order_number}</h2>
          <button className="text-zinc-400" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="mb-3 flex flex-wrap gap-2">
          <span className={`chip ${STATUS_STYLE[o.status]}`}>{label(o.status)}</span>
          <span className={`chip ${STATUS_STYLE[o.payment_status]}`}>
            {o.payment_method.toUpperCase()} · {label(o.payment_status)}
          </span>
          <span className="chip bg-zinc-100">{o.fulfilment === 'pickup' ? '🏪 Pickup' : '🛵 Delivery'}</span>
        </div>
        <div className="mb-3 text-sm">
          <div className="font-medium">{o.customer_name || 'Customer'}</div>
          <a className="text-brand-700" href={`https://wa.me/${o.wa_id}`} target="_blank" rel="noreferrer">
            +{o.wa_id}
          </a>
          {o.address && <div className="mt-1 text-zinc-600">📍 {o.address}</div>}
          {o.location && (
            <a className="text-xs text-sky-600" target="_blank" rel="noreferrer" href={`https://maps.google.com/?q=${o.location.latitude},${o.location.longitude}`}>
              Open in Google Maps
            </a>
          )}
        </div>
        <div className="mb-3 rounded-lg bg-zinc-50 p-3 text-sm">
          {o.items.map((i: any) => (
            <div key={i.product_id} className="flex justify-between">
              <span>
                {i.qty} × {i.name}
              </span>
              <span>{money(i.price * i.qty, o.currency)}</span>
            </div>
          ))}
          <div className="mt-2 flex justify-between border-t border-zinc-200 pt-2 text-zinc-500">
            <span>Delivery</span>
            <span>{money(o.delivery_fee, o.currency)}</span>
          </div>
          <div className="flex justify-between font-semibold">
            <span>Total</span>
            <span>{money(o.total, o.currency)}</span>
          </div>
        </div>
        {o.rating && (
          <div className="mb-3 text-sm">
            ⭐ {o.rating}/5 {o.feedback && <span className="text-zinc-600">— “{o.feedback}”</span>}
          </div>
        )}

        <div className="label">Update status (customer is notified)</div>
        <input className="input mb-2" placeholder="Optional note to customer, e.g. rider name / ETA" value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="mb-2 flex flex-wrap gap-1.5">
          {['confirmed', 'preparing', 'ready', 'out_for_delivery', 'delivered', 'cancelled'].map((s) => (
            <button key={s} disabled={o.status === s} className={s === 'cancelled' ? 'btn-ghost text-red-600' : 'btn-ghost'} onClick={() => setStatus(s)}>
              {label(s)}
            </button>
          ))}
        </div>
        {msg && <div className="mb-3 text-xs text-zinc-600">{msg}</div>}

        <div className="label mt-4">Payment</div>
        <div className="mb-4 flex flex-wrap gap-1.5">
          {o.payment_status !== 'paid' && (
            <button className="btn-ghost" onClick={async () => (await api(`/orders/${id}/payment`, { method: 'PATCH', body: { payment_status: 'paid' } }), load(), onChanged())}>
              Mark paid
            </button>
          )}
          {o.payment_status !== 'paid' &&
            methods.map((m) => (
              <button
                key={m}
                className="btn-ghost"
                onClick={async () => {
                  try {
                    await api(`/orders/${id}/payment-link`, { body: { method: m } });
                    setMsg(`🔗 ${m} payment link sent`);
                    load();
                  } catch (e: any) {
                    setMsg(e.message);
                  }
                }}
              >
                Send {m} link
              </button>
            ))}
          {o.payment_status === 'paid' && (
            <button className="btn-ghost" onClick={async () => (await api(`/orders/${id}/payment`, { method: 'PATCH', body: { payment_status: 'refunded' } }), load())}>
              Mark refunded
            </button>
          )}
        </div>

        <div className="label">Timeline</div>
        <ol className="space-y-1.5 border-l border-zinc-200 pl-3 text-xs">
          {o.events.map((e: any) => (
            <li key={e.id}>
              <b>{label(e.status)}</b> <span className="text-zinc-400">· {fmtDateTime(e.created_at)} · {e.actor}</span>
              {e.note && <div className="text-zinc-500">{e.note}</div>}
            </li>
          ))}
        </ol>
        <Link href={o.session_id ? `/?chat=${o.session_id}` : "/"} className="mt-5 block text-center text-xs text-brand-700">
          Open the chat in the inbox →
        </Link>
      </div>
    </div>
  );
}
