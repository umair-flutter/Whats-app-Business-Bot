'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bubble } from '@/components/Bubble';
import { label, Shell, STATUS_STYLE, useMe } from '@/components/Shell';
import { ago, api, ApiError, fmtDateTime, money, openStream, ping } from '@/lib/api';

export default function InboxPage() {
  return (
    <Shell wide>
      <Inbox />
    </Shell>
  );
}

const FILTERS = [
  { id: 'open', label: 'Open' },
  { id: 'human', label: 'Needs human' },
  { id: 'unread', label: 'Unread' },
  { id: 'mine', label: 'Mine' },
  { id: 'closed', label: 'Closed' },
];

function Inbox() {
  const me = useMe();
  const [filter, setFilter] = useState('open');
  const [q, setQ] = useState('');
  const [chats, setChats] = useState<any[]>([]);
  const [counts, setCounts] = useState<any>({});
  const [activeId, setActiveId] = useState<string | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [staff, setStaff] = useState<any[]>([]);
  const activeRef = useRef<string | null>(null);
  activeRef.current = activeId;

  const loadChats = useCallback(async () => {
    const r = await api(`/chats?filter=${filter}&q=${encodeURIComponent(q)}`);
    setChats(r.chats);
    setCounts(r.counts);
  }, [filter, q]);

  const loadDetail = useCallback(async (id: string) => {
    const d = await api(`/chats/${id}`);
    setDetail(d);
    if (d.chat.unread_count) api(`/chats/${id}/read`, { method: 'POST' }).catch(() => {});
  }, []);

  useEffect(() => {
    const t = setTimeout(loadChats, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [loadChats, q]);

  useEffect(() => {
    const id = new URLSearchParams(location.search).get('chat');
    if (id) setActiveId(id);
    api('/staff').then(setStaff).catch(() => {});
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
  }, []);

  useEffect(() => {
    if (activeId) loadDetail(activeId).catch(() => setActiveId(null));
    else setDetail(null);
  }, [activeId, loadDetail]);

  // Live updates
  useEffect(
    () =>
      openStream({
        session: (row) => {
          setChats((prev) => {
            const rest = prev.filter((c) => c.id !== row.id);
            return [row, ...rest].sort((a, b) => Number(b.needs_human) - Number(a.needs_human) || +new Date(b.last_message_at) - +new Date(a.last_message_at));
          });
          if (row.id === activeRef.current) setDetail((d: any) => (d ? { ...d, chat: { ...d.chat, ...row } } : d));
        },
        message: (m) => {
          if (m.session_id === activeRef.current) {
            setDetail((d: any) => (d && !d.messages.some((x: any) => x.id === m.id) ? { ...d, messages: [...d.messages, m] } : d));
            if (m.direction === 'in' && document.hasFocus()) api(`/chats/${m.session_id}/read`, { method: 'POST' }).catch(() => {});
          }
          if (m.direction === 'in') {
            setChats((prev) => {
              const c = prev.find((x) => x.id === m.session_id);
              if (c && (!c.bot_enabled || c.needs_human)) {
                ping();
                if ('Notification' in window && Notification.permission === 'granted' && !document.hasFocus()) {
                  new Notification(c.name ?? `+${c.wa_id}`, { body: m.body ?? '' });
                }
              }
              return prev;
            });
          }
        },
        message_status: (s) =>
          setDetail((d: any) => (d && s.session_id === d.chat.id ? { ...d, messages: d.messages.map((m: any) => (m.id === s.id ? { ...m, status: s.status, error: s.error } : m)) } : d)),
      }),
    [],
  );

  const visible = useMemo(() => {
    // Live inserts may not match the current filter — re-apply it client-side.
    return chats.filter((c) => {
      if (filter === 'human') return (c.needs_human || !c.bot_enabled) && c.status === 'open';
      if (filter === 'unread') return c.unread_count > 0;
      if (filter === 'mine') return c.assigned_to === me.user.id;
      if (filter === 'closed') return c.status === 'closed';
      return c.status === 'open';
    });
  }, [chats, filter, me.user.id]);

  return (
    <div className="flex h-full">
      {/* Chat list */}
      <div className="flex w-80 shrink-0 flex-col border-r border-zinc-200 bg-white">
        <div className="border-b border-zinc-100 p-3">
          <input className="input" placeholder="Search name, number, message…" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="mt-2 flex flex-wrap gap-1">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                onClick={() => setFilter(f.id)}
                className={`chip border ${filter === f.id ? 'border-brand-600 bg-brand-600 text-white' : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50'}`}
              >
                {f.label}
                {f.id === 'human' && counts.human ? <span className="ml-1 rounded-full bg-red-500 px-1.5 text-white">{counts.human}</span> : null}
                {f.id === 'unread' && counts.unread ? <span className="ml-1 opacity-70">{counts.unread}</span> : null}
              </button>
            ))}
          </div>
        </div>
        <div className="flex-1 overflow-y-auto">
          {visible.length === 0 && <div className="p-6 text-center text-sm text-zinc-400">No chats here yet.</div>}
          {visible.map((c) => (
            <button
              key={c.id}
              onClick={() => setActiveId(c.id)}
              className={`flex w-full gap-3 border-b border-zinc-50 px-3 py-2.5 text-left hover:bg-zinc-50 ${activeId === c.id ? 'bg-brand-50' : ''}`}
            >
              <Avatar name={c.name} wa={c.wa_id} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium">{c.name || `+${c.wa_id}`}</span>
                  <span className="shrink-0 text-[11px] text-zinc-400">{ago(c.last_message_at)}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-xs text-zinc-500">{c.last_message_preview}</span>
                  {c.unread_count > 0 && <span className="ml-auto rounded-full bg-brand-600 px-1.5 text-[10px] font-semibold text-white">{c.unread_count}</span>}
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {c.needs_human && <span className="chip bg-red-100 text-red-700">🙋 needs human</span>}
                  {!c.bot_enabled && !c.needs_human && <span className="chip bg-sky-100 text-sky-700">👤 staff</span>}
                  {Array.isArray(c.cart) && c.cart.length > 0 && <span className="chip bg-amber-100 text-amber-800">🛒 {c.cart.length}</span>}
                  {(c.tags ?? []).slice(0, 2).map((t: string) => (
                    <span key={t} className="chip bg-zinc-100 text-zinc-600">
                      {t}
                    </span>
                  ))}
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Conversation */}
      {detail ? (
        <Conversation key={detail.chat.id} detail={detail} staff={staff} reload={() => loadDetail(detail.chat.id)} setDetail={setDetail} />
      ) : (
        <div className="wa-pattern grid flex-1 place-items-center text-sm text-zinc-500">Select a chat to start</div>
      )}
    </div>
  );
}

function Avatar({ name, wa }: { name?: string; wa: string }) {
  const initials = (name || wa).replace(/[^\p{L}\p{N} ]/gu, '').split(' ').map((x) => x[0]).slice(0, 2).join('').toUpperCase() || '#';
  const hue = [...wa].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  return (
    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-semibold text-white" style={{ background: `hsl(${hue} 55% 45%)` }}>
      {initials}
    </div>
  );
}

function Conversation({ detail, staff, reload, setDetail }: { detail: any; staff: any[]; reload: () => void; setDetail: (f: any) => void }) {
  const me = useMe();
  const { chat, messages, orders, bookings } = detail;
  const [text, setText] = useState('');
  const [note, setNote] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [quick, setQuick] = useState<any[]>([]);
  const [showTpl, setShowTpl] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length]);
  useEffect(() => {
    api('/quick-replies').then(setQuick).catch(() => {});
  }, []);

  const windowOpen = chat.window_open || (chat.last_inbound_at && Date.now() - new Date(chat.last_inbound_at).getTime() < 24 * 3600 * 1000);
  const hoursLeft = chat.last_inbound_at ? Math.max(0, 24 - (Date.now() - new Date(chat.last_inbound_at).getTime()) / 3600000) : 0;
  const slash = text.startsWith('/') ? quick.filter((q) => q.shortcut.startsWith(text.slice(1).toLowerCase())) : [];

  const fill = (body: string) =>
    body.replace(/\{\{\s*name\s*\}\}/gi, chat.name?.split(' ')[0] ?? '').replace(/\{\{\s*agent\s*\}\}/gi, me.user.name?.split(' ')[0] || 'our team');

  async function sendMsg() {
    if (!text.trim()) return;
    setBusy(true);
    setErr('');
    try {
      await api(`/chats/${chat.id}/messages`, { body: { text: text.trim(), note } });
      setText('');
    } catch (e) {
      if (e instanceof ApiError && e.body?.error === 'outside_window') setShowTpl(true);
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleBot() {
    await api(`/chats/${chat.id}/bot`, { body: { enabled: !chat.bot_enabled } });
    reload();
  }

  return (
    <>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-zinc-200 bg-white px-4 py-2.5">
          <Avatar name={chat.name} wa={chat.wa_id} />
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium">{chat.name || `+${chat.wa_id}`}</div>
            <div className="text-xs text-zinc-500">
              +{chat.wa_id} · {chat.bot_enabled ? `🤖 Bot is replying (${label(chat.state.toLowerCase())})` : '👤 Staff is handling this chat'}
            </div>
          </div>
          <button onClick={toggleBot} className={chat.bot_enabled ? 'btn-primary' : 'btn-ghost'} title="When off, the bot stays silent and you reply">
            {chat.bot_enabled ? 'Take over' : '🤖 Give back to bot'}
          </button>
          <select
            className="input w-36"
            value={chat.assigned_to ?? ''}
            onChange={async (e) => {
              await api(`/chats/${chat.id}/assign`, { body: { staff_id: e.target.value || null } });
              reload();
            }}
          >
            <option value="">Unassigned</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.id === me.user.id ? 'Me' : s.name || s.email}
              </option>
            ))}
          </select>
          <button
            className="btn-ghost"
            onClick={async () => {
              await api(`/chats/${chat.id}/status`, { body: { status: chat.status === 'open' ? 'closed' : 'open' } });
              reload();
            }}
          >
            {chat.status === 'open' ? '✓ Resolve' : 'Reopen'}
          </button>
        </header>

        {chat.needs_human && (
          <div className="flex items-center justify-between bg-red-50 px-4 py-2 text-sm text-red-700">
            <span>🙋 {chat.handoff_reason || 'Customer asked for a person'} — the bot is paused.</span>
          </div>
        )}

        <div className="wa-pattern flex-1 space-y-1.5 overflow-y-auto px-6 py-4">
          {messages.map((m: any) => (
            <Bubble key={m.id} m={m} />
          ))}
          <div ref={endRef} />
        </div>

        <div className="border-t border-zinc-200 bg-white p-3">
          {!windowOpen && !note ? (
            <div className="mb-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              ⏰ The 24-hour reply window is closed — WhatsApp only allows an approved template.{' '}
              <button className="font-semibold underline" onClick={() => setShowTpl(true)}>
                Send template
              </button>
            </div>
          ) : (
            !note && <div className="mb-1 text-[11px] text-zinc-400">Reply window: {hoursLeft.toFixed(0)}h left · type / for quick replies</div>
          )}
          {slash.length > 0 && (
            <div className="mb-2 max-h-40 overflow-y-auto rounded-lg border border-zinc-200">
              {slash.map((q) => (
                <button key={q.id} className="block w-full px-3 py-1.5 text-left text-sm hover:bg-brand-50" onClick={() => setText(fill(q.body))}>
                  <b>/{q.shortcut}</b> <span className="text-zinc-500">{q.body.slice(0, 80)}</span>
                </button>
              ))}
            </div>
          )}
          {err && <div className="mb-2 text-xs text-red-600">{err}</div>}
          <div className="flex items-end gap-2">
            <button
              onClick={() => setNote(!note)}
              className={`btn ${note ? 'bg-amber-100 text-amber-800' : 'border border-zinc-200 text-zinc-500'}`}
              title="Internal note — the customer never sees it"
            >
              📝
            </button>
            <textarea
              className={`input min-h-[42px] flex-1 resize-none ${note ? 'bg-amber-50' : ''}`}
              rows={Math.min(5, text.split('\n').length)}
              placeholder={note ? 'Internal note for your team…' : chat.bot_enabled ? 'Type to reply — sending will take over from the bot' : 'Type a reply…'}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  if (slash.length === 1) setText(fill(slash[0].body));
                  else sendMsg();
                }
              }}
            />
            <button className="btn-primary h-[42px] px-4" onClick={sendMsg} disabled={busy || !text.trim()}>
              {note ? 'Add note' : 'Send'}
            </button>
          </div>
        </div>
      </div>

      <CustomerPanel chat={chat} orders={orders} bookings={bookings} setDetail={setDetail} />
      {showTpl && <TemplateDialog chatId={chat.id} name={chat.name} onClose={() => setShowTpl(false)} />}
    </>
  );
}

function CustomerPanel({ chat, orders, bookings, setDetail }: { chat: any; orders: any[]; bookings: any[]; setDetail: (f: any) => void }) {
  const me = useMe();
  const [tag, setTag] = useState('');
  const [notes, setNotes] = useState(chat.notes ?? '');
  const cur = me.client.currency;
  const save = async (patch: any) => {
    const c = await api(`/customers/${chat.customer_id}`, { method: 'PATCH', body: patch });
    setDetail((d: any) => ({ ...d, chat: { ...d.chat, name: c.name, tags: c.tags, notes: c.notes } }));
  };
  const cart = (chat.data?.cart ?? []) as any[];

  return (
    <aside className="hidden w-72 shrink-0 overflow-y-auto border-l border-zinc-200 bg-white p-4 text-sm xl:block">
      <div className="mb-4">
        <input className="input font-medium" defaultValue={chat.name ?? ''} placeholder="Customer name" onBlur={(e) => e.target.value !== chat.name && save({ name: e.target.value })} />
        <div className="mt-1 text-xs text-zinc-500">
          +{chat.wa_id} · {chat.language?.toUpperCase() ?? '—'} · since {new Date(chat.customer_since).toLocaleDateString()}
        </div>
        {chat.opted_out && <div className="chip mt-1 bg-zinc-200 text-zinc-700">Opted out of broadcasts</div>}
      </div>

      <div className="mb-4 grid grid-cols-2 gap-2">
        <div className="rounded-lg bg-zinc-50 p-2">
          <div className="text-[11px] text-zinc-500">Orders</div>
          <div className="font-semibold">{chat.total_orders}</div>
        </div>
        <div className="rounded-lg bg-zinc-50 p-2">
          <div className="text-[11px] text-zinc-500">Spent</div>
          <div className="font-semibold">{money(chat.total_spent, cur)}</div>
        </div>
      </div>

      <div className="mb-4">
        <div className="label">Tags</div>
        <div className="flex flex-wrap gap-1">
          {(chat.tags ?? []).map((t: string) => (
            <button key={t} className="chip bg-zinc-100 text-zinc-700 hover:bg-red-100" title="Remove" onClick={() => save({ tags: chat.tags.filter((x: string) => x !== t) })}>
              {t} ✕
            </button>
          ))}
        </div>
        <form
          className="mt-1"
          onSubmit={(e) => {
            e.preventDefault();
            const v = tag.trim().toLowerCase();
            if (v && !(chat.tags ?? []).includes(v)) save({ tags: [...(chat.tags ?? []), v] });
            setTag('');
          }}
        >
          <input className="input py-1 text-xs" placeholder="+ add tag (vip, wholesale…)" value={tag} onChange={(e) => setTag(e.target.value)} />
        </form>
      </div>

      <div className="mb-4">
        <div className="label">Notes</div>
        <textarea className="input text-xs" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== chat.notes && save({ notes })} placeholder="Allergies, preferences…" />
      </div>

      {cart.length > 0 && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-2">
          <div className="mb-1 text-xs font-semibold text-amber-800">🛒 Open cart</div>
          {cart.map((i) => (
            <div key={i.product_id} className="flex justify-between text-xs">
              <span>
                {i.qty} × {i.name}
              </span>
              <span>{money(i.price * i.qty, cur)}</span>
            </div>
          ))}
        </div>
      )}

      <div className="mb-4">
        <div className="label">Recent orders</div>
        {orders.length === 0 && <div className="text-xs text-zinc-400">None yet</div>}
        {orders.map((o) => (
          <Link key={o.id} href={`/orders?o=${o.id}`} className="mb-1.5 block rounded-lg border border-zinc-100 p-2 hover:bg-zinc-50">
            <div className="flex items-center justify-between">
              <b>#{o.order_number}</b>
              <span className={`chip ${STATUS_STYLE[o.status]}`}>{label(o.status)}</span>
            </div>
            <div className="text-xs text-zinc-500">
              {money(o.total, o.currency)} · {o.payment_method.toUpperCase()} {o.payment_status === 'paid' ? '✅' : ''}
            </div>
          </Link>
        ))}
      </div>

      <div>
        <div className="label">Bookings</div>
        {bookings.length === 0 && <div className="text-xs text-zinc-400">None</div>}
        {bookings.map((b) => (
          <div key={b.id} className="mb-1.5 rounded-lg border border-zinc-100 p-2 text-xs">
            <div className="flex items-center justify-between">
              <span>{fmtDateTime(b.starts_at)}</span>
              <span className={`chip ${STATUS_STYLE[b.status]}`}>{label(b.status)}</span>
            </div>
            {b.service_name && <div className="text-zinc-500">{b.service_name}</div>}
          </div>
        ))}
      </div>
    </aside>
  );
}

function TemplateDialog({ chatId, name, onClose }: { chatId: string; name?: string; onClose: () => void }) {
  const [tpls, setTpls] = useState<any[]>([]);
  const [sel, setSel] = useState<any>(null);
  const [params, setParams] = useState<string[]>([]);
  const [err, setErr] = useState('');
  useEffect(() => {
    api('/templates').then((t) => setTpls(t.filter((x: any) => x.status === 'APPROVED')));
  }, []);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4" onClick={onClose}>
      <div className="card w-full max-w-md p-5" onClick={(e) => e.stopPropagation()}>
        <h3 className="mb-3 font-semibold">Send approved template</h3>
        {tpls.length === 0 && <p className="text-sm text-zinc-500">No approved templates yet. Sync them on the Broadcasts page.</p>}
        <select
          className="input mb-3"
          value={sel ? `${sel.name}|${sel.language}` : ''}
          onChange={(e) => {
            const t = tpls.find((x) => `${x.name}|${x.language}` === e.target.value);
            setSel(t);
            setParams(Array.from({ length: t?.param_count ?? 0 }, (_, i) => (i === 0 ? name?.split(' ')[0] ?? '' : '')));
          }}
        >
          <option value="">Choose…</option>
          {tpls.map((t) => (
            <option key={t.id} value={`${t.name}|${t.language}`}>
              {t.name} ({t.language})
            </option>
          ))}
        </select>
        {sel && <p className="mb-3 whitespace-pre-wrap rounded-lg bg-zinc-50 p-2 text-xs text-zinc-600">{sel.body}</p>}
        {params.map((p, i) => (
          <input key={i} className="input mb-2" placeholder={`{{${i + 1}}}`} value={p} onChange={(e) => setParams(params.map((x, j) => (j === i ? e.target.value : x)))} />
        ))}
        {err && <p className="mb-2 text-sm text-red-600">{err}</p>}
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn-primary"
            disabled={!sel}
            onClick={async () => {
              try {
                await api(`/chats/${chatId}/template`, { body: { name: sel.name, language: sel.language, params } });
                onClose();
              } catch (e: any) {
                setErr(e.message);
              }
            }}
          >
            Send
          </button>
        </div>
      </div>
    </div>
  );
}
