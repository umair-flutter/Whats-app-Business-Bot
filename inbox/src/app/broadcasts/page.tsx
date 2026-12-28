'use client';

import { useEffect, useState } from 'react';
import { label, PageHeader, Shell } from '@/components/Shell';
import { api, fmtDateTime, openStream } from '@/lib/api';

export default function BroadcastsPage() {
  return (
    <Shell>
      <Broadcasts />
    </Shell>
  );
}

function Broadcasts() {
  const [list, setList] = useState<any[]>([]);
  const [tpls, setTpls] = useState<any[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState<any>(null);
  const load = () => Promise.all([api('/broadcasts').then(setList), api('/templates').then(setTpls), api('/tags').then(setTags)]);
  useEffect(() => {
    load();
    return openStream({ broadcast: (b) => setList((prev) => prev.map((x) => (x.id === b.id ? b : x))) });
  }, []);

  return (
    <>
      <PageHeader title="Broadcasts" sub="Send approved template messages to opted-in customers. Customers who reply STOP are always excluded.">
        <button
          className="btn-ghost"
          onClick={async () => {
            try {
              const r = await api('/templates/sync', { method: 'POST' });
              setMsg(`Synced ${r.synced} templates from Meta`);
              load();
            } catch (e: any) {
              setMsg(e.message);
            }
          }}
        >
          ⟳ Sync templates from Meta
        </button>
        <button className="btn-primary" onClick={() => setForm({ name: '', tpl: '', params: [], audience: { tags: [], ordered_within_days: null, not_ordered_within_days: null, language: null }, scheduled_at: '' })}>
          + New broadcast
        </button>
      </PageHeader>
      {msg && <div className="mb-4 rounded-lg bg-zinc-100 px-3 py-2 text-sm">{msg}</div>}

      <div className="card divide-y divide-zinc-100">
        {list.length === 0 && <div className="p-8 text-center text-sm text-zinc-400">No broadcasts yet.</div>}
        {list.map((b) => {
          const pct = b.total ? Math.round(((b.sent + b.failed) / b.total) * 100) : 0;
          return (
            <div key={b.id} className="flex flex-wrap items-center gap-4 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <div className="font-medium">{b.name}</div>
                <div className="text-xs text-zinc-500">
                  {b.template_name} ({b.template_language}) · {fmtDateTime(b.scheduled_at ?? b.created_at)}
                </div>
              </div>
              <div className="w-48">
                <div className="h-1.5 overflow-hidden rounded-full bg-zinc-100">
                  <div className="h-full bg-brand-500" style={{ width: `${pct}%` }} />
                </div>
                <div className="mt-1 text-xs text-zinc-500">
                  {b.sent} sent · {b.failed} failed · {b.total} total
                </div>
              </div>
              <span className="chip bg-zinc-100">{label(b.status)}</span>
              {['scheduled', 'sending'].includes(b.status) && (
                <button className="text-xs text-red-600" onClick={async () => (await api(`/broadcasts/${b.id}/cancel`, { method: 'POST' }), load())}>
                  Cancel
                </button>
              )}
            </div>
          );
        })}
      </div>

      {form && <NewBroadcast form={form} setForm={setForm} tpls={tpls} tags={tags} onDone={() => (setForm(null), load())} />}
    </>
  );
}

function NewBroadcast({ form, setForm, tpls, tags, onDone }: any) {
  const [count, setCount] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const approved = tpls.filter((t: any) => t.status === 'APPROVED');
  const tpl = approved.find((t: any) => `${t.name}|${t.language}` === form.tpl);

  useEffect(() => {
    const t = setTimeout(() => api('/broadcasts/preview', { body: form.audience }).then((r) => setCount(r.count)), 300);
    return () => clearTimeout(t);
  }, [form.audience]);

  const a = form.audience;
  const setA = (patch: any) => setForm({ ...form, audience: { ...a, ...patch } });

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4" onClick={() => setForm(null)}>
      <div className="card max-h-[90vh] w-full max-w-lg overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
        <h3 className="mb-4 font-semibold">New broadcast</h3>
        <label className="label">Campaign name</label>
        <input className="input mb-3" placeholder="Ramadan deal" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <label className="label">Approved template</label>
        <select
          className="input mb-2"
          value={form.tpl}
          onChange={(e) => {
            const t = approved.find((x: any) => `${x.name}|${x.language}` === e.target.value);
            setForm({ ...form, tpl: e.target.value, params: Array.from({ length: t?.param_count ?? 0 }, (_, i) => (i === 0 ? '{{name}}' : '')) });
          }}
        >
          <option value="">Choose…</option>
          {approved.map((t: any) => (
            <option key={t.id} value={`${t.name}|${t.language}`}>
              {t.name} ({t.language}) — {t.category}
            </option>
          ))}
        </select>
        {approved.length === 0 && <p className="mb-2 text-xs text-amber-700">No approved templates. Create one in Meta WhatsApp Manager, then “Sync templates”.</p>}
        {tpl && <p className="mb-2 whitespace-pre-wrap rounded-lg bg-zinc-50 p-2 text-xs text-zinc-600">{tpl.body}</p>}
        {form.params.map((p: string, i: number) => (
          <input key={i} className="input mb-2" placeholder={`Value for {{${i + 1}}} — {{name}} = customer's first name`} value={p} onChange={(e) => setForm({ ...form, params: form.params.map((x: string, j: number) => (j === i ? e.target.value : x)) })} />
        ))}

        <div className="mt-3 rounded-lg border border-zinc-200 p-3">
          <div className="label">Audience</div>
          <div className="mb-2 flex flex-wrap gap-1">
            {tags.length === 0 && <span className="text-xs text-zinc-400">No tags yet — tag customers from the inbox.</span>}
            {tags.map((t: string) => {
              const on = a.tags.includes(t);
              return (
                <button key={t} className={`chip border ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-zinc-200'}`} onClick={() => setA({ tags: on ? a.tags.filter((x: string) => x !== t) : [...a.tags, t] })}>
                  {t}
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="label">Ordered in last N days</label>
              <input className="input" type="number" min={1} value={a.ordered_within_days ?? ''} onChange={(e) => setA({ ordered_within_days: e.target.value ? Number(e.target.value) : null })} />
            </div>
            <div>
              <label className="label">Win-back: no order in N days</label>
              <input className="input" type="number" min={1} value={a.not_ordered_within_days ?? ''} onChange={(e) => setA({ not_ordered_within_days: e.target.value ? Number(e.target.value) : null })} />
            </div>
            <div>
              <label className="label">Language</label>
              <select className="input" value={a.language ?? ''} onChange={(e) => setA({ language: e.target.value || null })}>
                <option value="">Any</option>
                <option value="en">English</option>
                <option value="ur">Urdu</option>
                <option value="ar">Arabic</option>
              </select>
            </div>
            <div>
              <label className="label">Schedule (optional)</label>
              <input className="input" type="datetime-local" value={form.scheduled_at} onChange={(e) => setForm({ ...form, scheduled_at: e.target.value })} />
            </div>
          </div>
          <div className="mt-2 text-sm">
            👥 <b>{count ?? '…'}</b> opted-in customers match
          </div>
        </div>
        <p className="mt-2 text-[11px] text-zinc-500">Meta bills each template message (marketing rate). Only message people who agreed to hear from you.</p>
        {err && <p className="mt-2 text-sm text-red-600">{err}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button className="btn-ghost" onClick={() => setForm(null)}>
            Cancel
          </button>
          <button
            className="btn-primary"
            disabled={!form.name || !tpl || !count}
            onClick={async () => {
              try {
                await api('/broadcasts', {
                  body: {
                    name: form.name,
                    template_name: tpl.name,
                    template_language: tpl.language,
                    params: form.params,
                    audience: a,
                    scheduled_at: form.scheduled_at ? new Date(form.scheduled_at).toISOString() : null,
                  },
                });
                onDone();
              } catch (e: any) {
                setErr(e.message);
              }
            }}
          >
            {form.scheduled_at ? 'Schedule' : `Send to ${count ?? 0}`}
          </button>
        </div>
      </div>
    </div>
  );
}
