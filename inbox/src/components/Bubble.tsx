'use client';

import { useState } from 'react';

/** Renders a stored message like WhatsApp does: text, buttons, list, pay link, template, location… */
export function Bubble({
  m,
  onReply,
}: {
  m: any;
  /** Simulator only: tap a button / list row as the customer. */
  onReply?: (r: { id: string; title: string; list: boolean }) => void;
}) {
  const out = m.direction === 'out';
  const note = m.direction === 'note';
  const p = m.payload ?? {};
  const isInteractive = out && p.kind;
  const ticks = { sent: '✓', delivered: '✓✓', read: '✓✓', failed: '⚠️', simulated: '◌', received: '' } as Record<string, string>;

  const body = isInteractive ? (p.text ?? p.caption ?? m.body) : m.body;

  return (
    <div className={`flex ${note ? 'justify-center' : out ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`max-w-[78%] rounded-lg px-3 py-1.5 text-[13.5px] shadow-sm ${
          note ? 'border border-amber-200 bg-amber-50 text-amber-900' : out ? 'bg-wa-out' : 'bg-white'
        }`}
      >
        {note && <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-600">Internal note · {m.staff_name ?? 'staff'}</div>}
        {out && m.sender !== 'bot' && (
          <div className="mb-0.5 text-[10px] font-semibold text-brand-700">
            {m.sender === 'staff' ? `👤 ${m.staff_name ?? 'Staff'}` : '⚙️ Automatic'}
          </div>
        )}
        {p.kind === 'image' && <img src={p.url} alt="" className="mb-1 max-h-48 rounded-md object-cover" />}
        {p.header && <div className="font-semibold">{p.header}</div>}
        <div className="whitespace-pre-wrap break-words">{fmt(body ?? '')}</div>
        {p.footer && <div className="mt-0.5 text-[11px] text-zinc-500">{p.footer}</div>}
        <div className="mt-0.5 flex items-center justify-end gap-1 text-[10px] text-zinc-500">
          {new Date(m.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
          {out && <span className={m.status === 'read' ? 'text-sky-500' : ''} title={m.error ?? m.status}>{ticks[m.status] ?? ''}</span>}
        </div>
        {m.status === 'failed' && m.error && <div className="mt-1 text-[11px] text-red-600">Not delivered: {m.error}</div>}

        {isInteractive && p.kind === 'buttons' && (
          <div className="-mx-3 mt-1 border-t border-black/5">
            {p.buttons.map((b: any) => (
              <button
                key={b.id}
                disabled={!onReply}
                onClick={() => onReply?.({ id: b.id, title: b.title, list: false })}
                className="block w-full border-b border-black/5 py-1.5 text-center text-[13px] font-medium text-sky-600 last:border-0 enabled:hover:bg-black/5"
              >
                {b.title}
              </button>
            ))}
          </div>
        )}
        {isInteractive && p.kind === 'list' && <ListMenu p={p} onReply={onReply} />}
        {isInteractive && p.kind === 'cta_url' && (
          <a href={p.url} target="_blank" rel="noreferrer" className="-mx-3 mt-1 block border-t border-black/5 py-1.5 text-center text-[13px] font-medium text-sky-600">
            🔗 {p.buttonText}
          </a>
        )}
        {isInteractive && p.kind === 'location_request' && (
          <button
            disabled={!onReply}
            onClick={() => onReply?.({ id: '__location__', title: 'location', list: false })}
            className="-mx-3 mt-1 block w-[calc(100%+1.5rem)] border-t border-black/5 py-1.5 text-center text-[13px] font-medium text-sky-600"
          >
            📍 Send location
          </button>
        )}
      </div>
    </div>
  );
}


function ListMenu({ p, onReply }: { p: any; onReply?: (r: { id: string; title: string; list: boolean }) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="-mx-3 mt-1 border-t border-black/5">
      <button onClick={() => setOpen(!open)} className="block w-full py-1.5 text-center text-[13px] font-medium text-sky-600 hover:bg-black/5">
        ☰ {p.button}
      </button>
      {open && (
        <div className="border-t border-black/5 bg-white/60 px-2 py-1">
          {p.sections.map((s: any) => (
            <div key={s.title}>
              <div className="px-1 pt-1 text-[10px] font-semibold uppercase text-brand-700">{s.title}</div>
              {s.rows.map((r: any) => (
                <button
                  key={r.id}
                  disabled={!onReply}
                  onClick={() => {
                    setOpen(false);
                    onReply?.({ id: r.id, title: r.title, list: true });
                  }}
                  className="block w-full rounded px-1 py-1 text-left enabled:hover:bg-brand-50"
                >
                  <div className="text-[13px]">{r.title}</div>
                  {r.description && <div className="text-[11px] text-zinc-500">{r.description}</div>}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** WhatsApp-style *bold* and _italic_. */
function fmt(s: string) {
  const parts = s.split(/(\*[^*\n]+\*|_[^_\n]+_)/g);
  return parts.map((x, i) =>
    x.startsWith('*') && x.endsWith('*') && x.length > 2 ? (
      <b key={i}>{x.slice(1, -1)}</b>
    ) : x.startsWith('_') && x.endsWith('_') && x.length > 2 ? (
      <i key={i}>{x.slice(1, -1)}</i>
    ) : (
      x
    ),
  );
}
