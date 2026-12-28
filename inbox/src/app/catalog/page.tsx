'use client';

import { useEffect, useState } from 'react';
import { PageHeader, Shell, useMe } from '@/components/Shell';
import { Field } from '@/components/Field';
import { api, money } from '@/lib/api';

export default function CatalogPage() {
  return (
    <Shell>
      <Catalog />
    </Shell>
  );
}

const EMPTY_P = { category: '', name: '', description: '', price: '', image_url: '', stock: '', is_available: true, sort_order: 0, name_i18n: { ur: '', ar: '' } };
const EMPTY_S = { name: '', description: '', duration_min: 30, price: '', is_active: true, sort_order: 0 };

function Catalog() {
  const me = useMe();
  const [tab, setTab] = useState<'products' | 'services'>('products');
  const [products, setProducts] = useState<any[]>([]);
  const [services, setServices] = useState<any[]>([]);
  const [edit, setEdit] = useState<any>(null);
  const [err, setErr] = useState('');
  const load = () => Promise.all([api('/products').then(setProducts), api('/services').then(setServices)]);
  useEffect(() => {
    load();
  }, []);

  const cats = [...new Set(products.map((p) => p.category))];

  async function save() {
    setErr('');
    try {
      const path = tab === 'products' ? '/products' : '/services';
      const body =
        tab === 'products'
          ? { ...edit, price: Number(edit.price), stock: edit.stock === '' || edit.stock === null ? null : Number(edit.stock), image_url: edit.image_url || null }
          : { ...edit, price: edit.price === '' || edit.price === null ? null : Number(edit.price), duration_min: Number(edit.duration_min) };
      delete body.id;
      delete body.client_id;
      delete body.created_at;
      if (edit.id) await api(`${path}/${edit.id}`, { method: 'PATCH', body });
      else await api(path, { body });
      setEdit(null);
      load();
    } catch (e: any) {
      setErr(e.message);
    }
  }

  async function toggle(p: any) {
    await api(`/products/${p.id}`, { method: 'PATCH', body: { is_available: !p.is_available } });
    load();
  }

  return (
    <>
      <PageHeader title="Catalog" sub="What customers can order and book on WhatsApp">
        <div className="flex rounded-lg border border-zinc-200 bg-white p-0.5">
          {(['products', 'services'] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={`btn ${tab === t ? 'bg-zinc-900 text-white' : 'text-zinc-600'}`}>
              {t === 'products' ? `Products (${products.length})` : `Bookable services (${services.length})`}
            </button>
          ))}
        </div>
        <button className="btn-primary" onClick={() => setEdit(tab === 'products' ? { ...EMPTY_P, category: cats[0] ?? '' } : { ...EMPTY_S })}>
          + Add
        </button>
      </PageHeader>

      {tab === 'products' ? (
        cats.map((c) => (
          <div key={c} className="mb-5">
            <h3 className="mb-2 text-sm font-semibold text-zinc-600">{c}</h3>
            <div className="card divide-y divide-zinc-100">
              {products
                .filter((p) => p.category === c)
                .map((p) => (
                  <div key={p.id} className={`flex items-center gap-3 px-4 py-2.5 text-sm ${p.is_available ? '' : 'opacity-50'}`}>
                    {p.image_url ? <img src={p.image_url} alt="" className="h-10 w-10 rounded-lg object-cover" /> : <div className="grid h-10 w-10 place-items-center rounded-lg bg-zinc-100">🍽️</div>}
                    <div className="min-w-0 flex-1">
                      <div className="font-medium">{p.name}</div>
                      <div className="truncate text-xs text-zinc-500">{p.description}</div>
                    </div>
                    {p.stock !== null && <span className={`chip ${p.stock > 5 ? 'bg-zinc-100' : 'bg-red-100 text-red-700'}`}>{p.stock} left</span>}
                    <div className="w-28 text-right font-semibold">{money(p.price, me.client.currency)}</div>
                    <button className={`chip cursor-pointer ${p.is_available ? 'bg-green-100 text-green-800' : 'bg-zinc-200'}`} onClick={() => toggle(p)} title="Toggle availability (e.g. sold out today)">
                      {p.is_available ? 'Available' : 'Sold out'}
                    </button>
                    <button className="text-xs text-brand-700" onClick={() => setEdit({ ...p, stock: p.stock ?? '', image_url: p.image_url ?? '', name_i18n: { ur: '', ar: '', ...p.name_i18n } })}>
                      Edit
                    </button>
                  </div>
                ))}
            </div>
          </div>
        ))
      ) : (
        <div className="card divide-y divide-zinc-100">
          {services.length === 0 && <div className="p-6 text-sm text-zinc-500">No services — customers just pick a date & time. Add services (e.g. “Haircut 30 min”, “Table for 4”) to let them choose.</div>}
          {services.map((s) => (
            <div key={s.id} className={`flex items-center gap-3 px-4 py-2.5 text-sm ${s.is_active ? '' : 'opacity-50'}`}>
              <div className="flex-1">
                <div className="font-medium">{s.name}</div>
                <div className="text-xs text-zinc-500">{s.description}</div>
              </div>
              <span className="chip bg-zinc-100">{s.duration_min} min</span>
              <div className="w-28 text-right">{s.price ? money(s.price, me.client.currency) : '—'}</div>
              <button className="text-xs text-brand-700" onClick={() => setEdit({ ...s, price: s.price ?? '' })}>
                Edit
              </button>
            </div>
          ))}
        </div>
      )}

      {edit && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4" onClick={() => setEdit(null)}>
          <div className="card w-full max-w-lg p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-4 font-semibold">{edit.id ? 'Edit' : 'Add'} {tab === 'products' ? 'product' : 'service'}</h3>
            {tab === 'products' ? (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Category" className="col-span-1">
                  <input className="input" list="cats" value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })} />
                  <datalist id="cats">{cats.map((c) => <option key={c} value={c} />)}</datalist>
                </Field>
                <Field label={`Price (${me.client.currency})`}>
                  <input className="input" type="number" min={0} value={edit.price} onChange={(e) => setEdit({ ...edit, price: e.target.value })} />
                </Field>
                <Field label="Name (max 24 chars shows fully on WhatsApp)" className="col-span-2">
                  <input className="input" maxLength={120} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
                </Field>
                <Field label="Name in Urdu">
                  <input className="input" dir="rtl" value={edit.name_i18n?.ur ?? ''} onChange={(e) => setEdit({ ...edit, name_i18n: { ...edit.name_i18n, ur: e.target.value } })} />
                </Field>
                <Field label="Name in Arabic">
                  <input className="input" dir="rtl" value={edit.name_i18n?.ar ?? ''} onChange={(e) => setEdit({ ...edit, name_i18n: { ...edit.name_i18n, ar: e.target.value } })} />
                </Field>
                <Field label="Description" className="col-span-2">
                  <input className="input" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
                </Field>
                <Field label="Image URL (optional)" className="col-span-2">
                  <input className="input" value={edit.image_url} onChange={(e) => setEdit({ ...edit, image_url: e.target.value })} placeholder="https://…" />
                </Field>
                <Field label="Stock (empty = unlimited)">
                  <input className="input" type="number" min={0} value={edit.stock} onChange={(e) => setEdit({ ...edit, stock: e.target.value })} />
                </Field>
                <Field label="Sort order">
                  <input className="input" type="number" value={edit.sort_order} onChange={(e) => setEdit({ ...edit, sort_order: Number(e.target.value) })} />
                </Field>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Name" className="col-span-2">
                  <input className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
                </Field>
                <Field label="Description" className="col-span-2">
                  <input className="input" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
                </Field>
                <Field label="Duration (minutes)">
                  <input className="input" type="number" min={5} value={edit.duration_min} onChange={(e) => setEdit({ ...edit, duration_min: e.target.value })} />
                </Field>
                <Field label={`Price (${me.client.currency}, optional)`}>
                  <input className="input" type="number" min={0} value={edit.price} onChange={(e) => setEdit({ ...edit, price: e.target.value })} />
                </Field>
                <label className="col-span-2 flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={edit.is_active} onChange={(e) => setEdit({ ...edit, is_active: e.target.checked })} /> Active
                </label>
              </div>
            )}
            {err && <p className="mt-3 text-sm text-red-600">{err}</p>}
            <div className="mt-5 flex justify-between">
              {edit.id ? (
                <button
                  className="btn-ghost text-red-600"
                  onClick={async () => {
                    if (!confirm('Delete permanently?')) return;
                    await api(`/${tab}/${edit.id}`, { method: 'DELETE' });
                    setEdit(null);
                    load();
                  }}
                >
                  Delete
                </button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <button className="btn-ghost" onClick={() => setEdit(null)}>
                  Cancel
                </button>
                <button className="btn-primary" onClick={save}>
                  Save
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

