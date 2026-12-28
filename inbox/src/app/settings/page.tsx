'use client';

import { useEffect, useState } from 'react';
import { Field } from '@/components/Field';
import { PageHeader, Shell, useMe } from '@/components/Shell';
import { api } from '@/lib/api';

export default function SettingsPage() {
  return (
    <Shell>
      <Settings />
    </Shell>
  );
}

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
const hoursToText = (h: [string, string][] = []) => h.map(([a, b]) => `${a}-${b}`).join(', ');
const textToHours = (s: string): [string, string][] =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
    .map((r) => r.split('-').map((t) => t.trim()) as [string, string])
    .filter(([a, b]) => /^\d{1,2}:\d{2}$/.test(a) && /^\d{1,2}:\d{2}$/.test(b))
    .map(([a, b]) => [a.padStart(5, '0'), b.padStart(5, '0')]);

function Settings() {
  const me = useMe();
  const owner = me.user.role === 'owner';
  const [s, setS] = useState<any>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    api('/settings').then(setS);
  }, []);
  if (!s) return <div className="text-zinc-400">Loading…</div>;

  const set = (patch: any) => setS({ ...s, ...patch });
  const setIn = (key: string, patch: any) => setS({ ...s, [key]: { ...s[key], ...patch } });
  const pay = s.payment_config;
  const setPay = (k: string, patch: any) => setIn('payment_config', { [k]: { ...(pay[k] ?? {}), ...patch } });

  async function save() {
    setMsg('');
    try {
      const { id, slug, created_at, is_active, webhook_url, stripe_webhook_url, ...body } = s;
      const r = await api('/settings', { method: 'PATCH', body });
      setS(r);
      setMsg('✅ Saved');
    } catch (e: any) {
      setMsg(`❌ ${e.message}`);
    }
  }

  return (
    <div className="max-w-4xl">
      <PageHeader title="Settings" sub={owner ? 'Changes apply to the bot immediately.' : 'Only the owner can change settings.'}>
        {msg && <span className="text-sm">{msg}</span>}
        {owner && (
          <button className="btn-primary" onClick={save}>
            Save changes
          </button>
        )}
      </PageHeader>

      <Section title="Business">
        <Field label="Business name">
          <input className="input" value={s.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="Type (changes menu wording)">
          <select className="input" value={s.business_type} onChange={(e) => set({ business_type: e.target.value })}>
            {['restaurant', 'shop', 'clinic', 'salon', 'real_estate', 'courier', 'other'].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </Field>
        <Field label="Currency">
          <input className="input" value={s.currency} onChange={(e) => set({ currency: e.target.value.toUpperCase() })} />
        </Field>
        <Field label="Timezone">
          <select className="input" value={s.timezone} onChange={(e) => set({ timezone: e.target.value })}>
            {['Asia/Karachi', 'Asia/Dubai', 'Asia/Riyadh', 'Asia/Kolkata', 'Asia/Qatar', 'Europe/London', 'UTC'].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </Field>
        <Field label="Default language">
          <select className="input" value={s.default_language} onChange={(e) => set({ default_language: e.target.value })}>
            <option value="en">English</option>
            <option value="ur">Urdu</option>
            <option value="ar">Arabic</option>
          </select>
        </Field>
        <Field label="Features">
          <div className="flex flex-wrap gap-3 pt-1 text-sm">
            {['ordering', 'booking', 'tracking', 'ai', 'voice_notes'].map((f) => (
              <label key={f} className="flex items-center gap-1.5">
                <input type="checkbox" checked={s.features[f] !== false} onChange={(e) => setIn('features', { [f]: e.target.checked })} /> {f.replace('_', ' ')}
              </label>
            ))}
          </div>
        </Field>
      </Section>

      <Section title="WhatsApp connection" hint="From Meta → WhatsApp → API Setup. Use a permanent System User token in production.">
        <Field label="Phone number ID">
          <input className="input" value={s.phone_number_id ?? ''} onChange={(e) => set({ phone_number_id: e.target.value })} />
        </Field>
        <Field label="WhatsApp Business Account ID">
          <input className="input" value={s.waba_id ?? ''} onChange={(e) => set({ waba_id: e.target.value })} />
        </Field>
        <Field label="Access token (blank = server default)">
          <input className="input" type="password" value={s.access_token ?? ''} onChange={(e) => set({ access_token: e.target.value })} />
        </Field>
        <Field label="Display phone (for wa.me links)">
          <input className="input" placeholder="+92 300 1234567" value={s.display_phone ?? ''} onChange={(e) => set({ display_phone: e.target.value })} />
        </Field>
        <Field label="Webhook URL (paste into Meta)" className="col-span-2">
          <input className="input bg-zinc-50" readOnly value={s.webhook_url} onFocus={(e) => e.target.select()} />
        </Field>
      </Section>

      <Section title="Bot & AI">
        <Field label="Welcome message ({name} = customer, {business} = your name)" className="col-span-2">
          <textarea className="input" rows={2} placeholder="Leave empty for the default greeting in the customer's language" value={s.welcome_message ?? ''} onChange={(e) => set({ welcome_message: e.target.value })} />
        </Field>
        <Field label="FAQ / knowledge for AI answers (prices, policies, location, deals…)" className="col-span-2">
          <textarea className="input font-mono text-xs" rows={10} value={s.faq_text} onChange={(e) => set({ faq_text: e.target.value })} />
        </Field>
        <Field label="AI engine">
          <select className="input" value={s.ai_engine} onChange={(e) => set({ ai_engine: e.target.value })}>
            <option value="builtin">Built-in (OpenAI / Claude + FAQ + catalog)</option>
            <option value="project1">Project 1 support agent (RAG over documents)</option>
            <option value="off">Off (offer staff instead)</option>
          </select>
        </Field>
        <Field label="Monthly AI answer limit">
          <input className="input" type="number" value={s.monthly_ai_limit} onChange={(e) => set({ monthly_ai_limit: Number(e.target.value) })} />
        </Field>
        {s.ai_engine === 'project1' && (
          <>
            <Field label="Project 1 API URL">
              <input className="input" placeholder="https://support-api.example.com" value={s.project1_url ?? ''} onChange={(e) => set({ project1_url: e.target.value })} />
            </Field>
            <Field label="Project 1 widget public key">
              <input className="input" value={s.project1_public_key ?? ''} onChange={(e) => set({ project1_public_key: e.target.value })} />
            </Field>
          </>
        )}
        <Field label="Give chats back to the bot after N hours of staff silence (0 = never)">
          <input className="input" type="number" min={0} value={s.auto_release_hours} onChange={(e) => set({ auto_release_hours: Number(e.target.value) })} />
        </Field>
      </Section>

      <Section title="Opening hours" hint='Per day, e.g. "10:00-14:00, 17:00-23:30". Empty = closed. Ranges may run past midnight.'>
        {DAYS.map((d) => (
          <Field key={d} label={d.toUpperCase()}>
            <input className="input" defaultValue={hoursToText(s.business_hours[d])} onBlur={(e) => setIn('business_hours', { [d]: textToHours(e.target.value) })} />
          </Field>
        ))}
      </Section>

      <Section title="Bookings">
        <Field label="Slot length (minutes)">
          <input className="input" type="number" value={s.booking_config.slot_minutes} onChange={(e) => setIn('booking_config', { slot_minutes: Number(e.target.value) })} />
        </Field>
        <Field label="Bookings per slot (staff / tables / chairs)">
          <input className="input" type="number" min={1} value={s.booking_config.capacity} onChange={(e) => setIn('booking_config', { capacity: Number(e.target.value) })} />
        </Field>
        <Field label="Days ahead customers can book">
          <input className="input" type="number" min={1} max={30} value={s.booking_config.days_ahead} onChange={(e) => setIn('booking_config', { days_ahead: Number(e.target.value) })} />
        </Field>
        <Field label="Minimum notice (minutes)">
          <input className="input" type="number" min={0} value={s.booking_config.min_notice_minutes} onChange={(e) => setIn('booking_config', { min_notice_minutes: Number(e.target.value) })} />
        </Field>
      </Section>

      <Section title="Delivery">
        <Field label={`Delivery fee (${s.currency})`}>
          <input className="input" type="number" value={s.delivery_config.fee} onChange={(e) => setIn('delivery_config', { fee: Number(e.target.value) })} />
        </Field>
        <Field label="Minimum order for delivery">
          <input className="input" type="number" value={s.delivery_config.min_order} onChange={(e) => setIn('delivery_config', { min_order: Number(e.target.value) })} />
        </Field>
        <Field label="Free delivery over (empty = never)">
          <input className="input" type="number" value={s.delivery_config.free_over ?? ''} onChange={(e) => setIn('delivery_config', { free_over: e.target.value ? Number(e.target.value) : null })} />
        </Field>
        <Field label="Pickup">
          <label className="flex items-center gap-2 pt-2 text-sm">
            <input type="checkbox" checked={s.delivery_config.pickup_enabled} onChange={(e) => setIn('delivery_config', { pickup_enabled: e.target.checked })} /> Customers can choose pickup
          </label>
        </Field>
      </Section>

      <Section title="Payments" hint="Credentials are stored per business and never shown again (••••).">
        <Field label="Cash on delivery">
          <label className="flex items-center gap-2 pt-2 text-sm">
            <input type="checkbox" checked={pay.cod !== false} onChange={(e) => setIn('payment_config', { cod: e.target.checked })} /> Enabled
          </label>
        </Field>
        <div />
        <Gateway title="💳 Stripe (cards — UK / UAE / KSA)" enabled={pay.stripe?.enabled} onToggle={(v) => setPay('stripe', { enabled: v })}>
          <input className="input" type="password" placeholder="Secret key sk_live_…" value={pay.stripe?.secret_key ?? ''} onChange={(e) => setPay('stripe', { secret_key: e.target.value })} />
          <input className="input" type="password" placeholder="Webhook signing secret whsec_…" value={pay.stripe?.webhook_secret ?? ''} onChange={(e) => setPay('stripe', { webhook_secret: e.target.value })} />
          <p className="text-[11px] text-zinc-500">Stripe webhook URL (event: checkout.session.completed): {s.stripe_webhook_url}</p>
        </Gateway>
        <Gateway title="📱 JazzCash (Pakistan)" enabled={pay.jazzcash?.enabled} onToggle={(v) => setPay('jazzcash', { enabled: v })}>
          <input className="input" placeholder="Merchant ID" value={pay.jazzcash?.merchant_id ?? ''} onChange={(e) => setPay('jazzcash', { merchant_id: e.target.value })} />
          <input className="input" type="password" placeholder="Password" value={pay.jazzcash?.password ?? ''} onChange={(e) => setPay('jazzcash', { password: e.target.value })} />
          <input className="input" type="password" placeholder="Integrity salt" value={pay.jazzcash?.integrity_salt ?? ''} onChange={(e) => setPay('jazzcash', { integrity_salt: e.target.value })} />
        </Gateway>
        <Gateway title="📱 Easypaisa (Pakistan)" enabled={pay.easypaisa?.enabled} onToggle={(v) => setPay('easypaisa', { enabled: v })}>
          <input className="input" placeholder="Store ID" value={pay.easypaisa?.store_id ?? ''} onChange={(e) => setPay('easypaisa', { store_id: e.target.value })} />
          <input className="input" type="password" placeholder="Hash key" value={pay.easypaisa?.hash_key ?? ''} onChange={(e) => setPay('easypaisa', { hash_key: e.target.value })} />
        </Gateway>
      </Section>

      <Section title="Templates for messages outside the 24h window" hint="Names of APPROVED templates. order_update: {{1}} order number, {{2}} status. booking_reminder: {{1}} name, {{2}} date & time.">
        <Field label="Order update template">
          <input className="input" value={s.template_config.order_update ?? ''} onChange={(e) => setIn('template_config', { order_update: e.target.value || null })} />
        </Field>
        <Field label="Booking reminder template">
          <input className="input" value={s.template_config.booking_reminder ?? ''} onChange={(e) => setIn('template_config', { booking_reminder: e.target.value || null })} />
        </Field>
        <Field label="Template language code">
          <input className="input" value={s.template_config.language ?? 'en'} onChange={(e) => setIn('template_config', { language: e.target.value })} />
        </Field>
      </Section>

      <Section title="Notifications & sync">
        <Field label="Staff emails (comma separated) — new orders, bookings, handoffs">
          <input className="input" value={s.staff_emails.join(', ')} onChange={(e) => set({ staff_emails: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />
        </Field>
        <Field label="Staff WhatsApp numbers for alerts (e.g. 923001234567)">
          <input className="input" value={s.staff_whatsapp.join(', ')} onChange={(e) => set({ staff_whatsapp: e.target.value.split(',').map((x) => x.replace(/\D/g, '')).filter(Boolean) })} />
        </Field>
        <Field label="Google Sheet ID for order sync (share the sheet with the service-account email)" className="col-span-2">
          <input className="input" placeholder="1AbC…xyz (from the sheet URL)" value={s.google_sheet_id ?? ''} onChange={(e) => set({ google_sheet_id: e.target.value })} />
        </Field>
      </Section>

      <Team owner={owner} />
      <QuickReplies />
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="card mb-4 p-5">
      <h2 className="font-semibold">{title}</h2>
      {hint && <p className="mb-3 text-xs text-zinc-500">{hint}</p>}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function Gateway({ title, enabled, onToggle, children }: { title: string; enabled?: boolean; onToggle: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <div className="col-span-2 rounded-lg border border-zinc-200 p-3">
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" checked={!!enabled} onChange={(e) => onToggle(e.target.checked)} /> {title}
      </label>
      {enabled && <div className="mt-2 grid gap-2 sm:grid-cols-2">{children}</div>}
    </div>
  );
}

function Team({ owner }: { owner: boolean }) {
  const [list, setList] = useState<any[]>([]);
  const [f, setF] = useState({ email: '', name: '', password: '', role: 'agent' });
  const [err, setErr] = useState('');
  const load = () => api('/staff').then(setList);
  useEffect(() => {
    load();
  }, []);
  return (
    <section className="card mb-4 p-5">
      <h2 className="mb-3 font-semibold">Team</h2>
      <div className="mb-3 divide-y divide-zinc-100 text-sm">
        {list.map((u) => (
          <div key={u.id} className="flex items-center gap-3 py-2">
            <div className="flex-1">
              <div className="font-medium">{u.name || u.email}</div>
              <div className="text-xs text-zinc-500">
                {u.email} · {u.role}
              </div>
            </div>
            {owner && (
              <button className="text-xs text-zinc-500" onClick={async () => (await api(`/staff/${u.id}`, { method: 'PATCH', body: { is_active: !u.is_active } }).catch((e) => setErr(e.message)), load())}>
                {u.is_active ? 'Deactivate' : 'Activate'}
              </button>
            )}
          </div>
        ))}
      </div>
      {owner && (
        <form
          className="grid gap-2 sm:grid-cols-5"
          onSubmit={async (e) => {
            e.preventDefault();
            setErr('');
            try {
              await api('/staff', { body: f });
              setF({ email: '', name: '', password: '', role: 'agent' });
              load();
            } catch (e: any) {
              setErr(e.message);
            }
          }}
        >
          <input className="input" placeholder="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <input className="input" type="email" placeholder="Email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required />
          <input className="input" type="password" placeholder="Password (8+)" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required />
          <select className="input" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
            <option value="agent">Agent</option>
            <option value="owner">Owner</option>
          </select>
          <button className="btn-primary">Add member</button>
        </form>
      )}
      {err && <p className="mt-2 text-sm text-red-600">{err}</p>}
    </section>
  );
}

function QuickReplies() {
  const [list, setList] = useState<any[]>([]);
  const [f, setF] = useState({ shortcut: '', body: '' });
  const load = () => api('/quick-replies').then(setList);
  useEffect(() => {
    load();
  }, []);
  return (
    <section className="card mb-4 p-5">
      <h2 className="font-semibold">Quick replies</h2>
      <p className="mb-3 text-xs text-zinc-500">Type “/shortcut” in the inbox. {'{{name}}'} = customer first name, {'{{agent}}'} = your name.</p>
      <div className="mb-3 divide-y divide-zinc-100 text-sm">
        {list.map((q) => (
          <div key={q.id} className="flex items-start gap-3 py-2">
            <b className="w-24 shrink-0">/{q.shortcut}</b>
            <span className="flex-1 text-zinc-600">{q.body}</span>
            <button className="text-xs text-red-600" onClick={async () => (await api(`/quick-replies/${q.id}`, { method: 'DELETE' }), load())}>
              Delete
            </button>
          </div>
        ))}
      </div>
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          await api('/quick-replies', { body: f });
          setF({ shortcut: '', body: '' });
          load();
        }}
      >
        <input className="input w-32" placeholder="shortcut" value={f.shortcut} onChange={(e) => setF({ ...f, shortcut: e.target.value })} required />
        <input className="input flex-1" placeholder="Message text" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} required />
        <button className="btn-primary">Add</button>
      </form>
    </section>
  );
}
