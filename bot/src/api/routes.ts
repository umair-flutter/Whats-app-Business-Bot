import { Router, json, type Request } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { exec, many, one } from '../db.js';
import { t } from '../bot/i18n.js';
import { countAudience, launchBroadcast } from '../services/broadcast.js';
import { setOrderStatus, ORDER_STATUSES } from '../services/orders.js';
import { inServiceWindow, send } from '../services/outbound.js';
import { createPaymentLink } from '../services/payments.js';
import { publish, subscribe } from '../services/realtime.js';
import { clientById, invalidateClient, pushSession, sessionFor } from '../services/repo.js';
import type { Client, Lang } from '../types.js';
import { listTemplates } from '../whatsapp/cloudApi.js';
import { processWebhook } from '../webhook/processor.js';
import { hashPassword, isPlatformAdmin, login, requireOwner, requireStaff } from './auth.js';

export const api = Router();
api.use(json({ limit: '1mb' }));

const cid = (req: Request) => req.staff!.cid;
const client = async (req: Request) => (await clientById(cid(req)))!;
const id = (req: Request) => {
  const v = String(req.params.id ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(v)) throw Object.assign(new Error('Bad id'), { status: 400 });
  return v;
};
const body = <T extends z.ZodType>(schema: T, req: Request): z.infer<T> => {
  const r = schema.safeParse(req.body);
  if (!r.success) throw Object.assign(new Error(r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')), { status: 400 });
  return r.data;
};

// ───────────── Auth ─────────────
api.post('/auth/login', async (req, res) => {
  const b = body(z.object({ email: z.string().email(), password: z.string().min(1) }), req);
  res.json(await login(b.email, b.password, req.ip ?? ''));
});

api.use(requireStaff);

api.get('/me', async (req, res) => {
  const user = await one(`select id, email, name, role from staff_users where id=$1`, [req.staff!.sid]);
  const c = await client(req);
  res.json({ user, client: publicClient(c), platformAdmin: isPlatformAdmin(req.staff!.email), dryRun: config.WA_DRY_RUN, simulator: config.SIMULATOR_ENABLED });
});

api.get('/stream', (req, res) => subscribe(cid(req), res));

// ───────────── Chats ─────────────
api.get('/chats', async (req, res) => {
  const filter = String(req.query.filter ?? 'open');
  const q = String(req.query.q ?? '').trim();
  const where = ['s.client_id=$1'];
  const params: unknown[] = [cid(req)];
  if (filter === 'human') where.push(`(s.needs_human or not s.bot_enabled) and s.status='open'`);
  else if (filter === 'bot') where.push(`s.bot_enabled and s.status='open'`);
  else if (filter === 'unread') where.push('s.unread_count > 0');
  else if (filter === 'mine') {
    params.push(req.staff!.sid);
    where.push(`s.assigned_to=$${params.length}`);
  } else if (filter === 'closed') where.push(`s.status='closed'`);
  else if (filter === 'open') where.push(`s.status='open'`);
  if (q) {
    params.push(`%${q}%`);
    where.push(`(c.name ilike $${params.length} or c.wa_id ilike $${params.length} or s.last_message_preview ilike $${params.length})`);
  }
  const rows = await many(
    `select s.id, s.state, s.bot_enabled, s.needs_human, s.handoff_reason, s.assigned_to, s.status, s.unread_count,
            s.last_message_at, s.last_message_preview, s.data->'cart' as cart,
            c.id as customer_id, c.wa_id, c.name, c.language, c.tags, c.last_inbound_at, c.opted_out
       from sessions s join customers c on c.id=s.customer_id
      where ${where.join(' and ')}
      order by s.needs_human desc, s.last_message_at desc limit 200`,
    params,
  );
  const counts = await one(
    `select count(*) filter (where status='open')::int as open,
            count(*) filter (where (needs_human or not bot_enabled) and status='open')::int as human,
            count(*) filter (where unread_count > 0)::int as unread
       from sessions where client_id=$1`,
    [cid(req)],
  );
  res.json({ chats: rows, counts });
});

api.get('/chats/:id', async (req, res) => {
  const s = await one(
    `select s.*, c.wa_id, c.name, c.language, c.tags, c.notes, c.last_inbound_at, c.opted_out, c.total_orders, c.total_spent,
            c.last_address, c.created_at as customer_since
       from sessions s join customers c on c.id=s.customer_id where s.id=$1 and s.client_id=$2`,
    [id(req), cid(req)],
  );
  if (!s) return void res.status(404).json({ error: 'Chat not found' });
  const messages = await many(
    `select m.*, su.name as staff_name from messages m left join staff_users su on su.id=m.staff_id
      where m.session_id=$1 order by m.created_at desc limit 300`,
    [s.id],
  );
  const orders = await many(`select * from orders where customer_id=$1 order by created_at desc limit 10`, [s.customer_id]);
  const bookings = await many(`select * from bookings where customer_id=$1 order by starts_at desc limit 10`, [s.customer_id]);
  res.json({ chat: { ...s, window_open: inServiceWindow(s.last_inbound_at) }, messages: messages.reverse(), orders, bookings });
});

api.post('/chats/:id/read', async (req, res) => {
  await exec(`update sessions set unread_count=0 where id=$1 and client_id=$2`, [id(req), cid(req)]);
  await pushSession(cid(req), id(req));
  res.json({ ok: true });
});

async function chatTarget(req: Request) {
  const s = await one(
    `select s.id, s.customer_id, s.assigned_to, c.wa_id, c.last_inbound_at, c.language from sessions s join customers c on c.id=s.customer_id
      where s.id=$1 and s.client_id=$2`,
    [id(req), cid(req)],
  );
  if (!s) throw Object.assign(new Error('Chat not found'), { status: 404 });
  const c = await client(req);
  return { s, c, target: { client: c, customerId: s.customer_id, sessionId: s.id, waId: s.wa_id } };
}

api.post('/chats/:id/messages', async (req, res) => {
  const b = body(z.object({ text: z.string().min(1).max(4096), note: z.boolean().optional() }), req);
  const { s, c, target } = await chatTarget(req);
  if (b.note) {
    const { insertMessage } = await import('../services/repo.js');
    const row = await insertMessage({ client_id: c.id, session_id: s.id, customer_id: s.customer_id, direction: 'note', sender: 'staff', staff_id: req.staff!.sid, type: 'note', body: b.text, status: 'sent' });
    return void res.json(row);
  }
  if (!inServiceWindow(s.last_inbound_at)) {
    return void res.status(409).json({ error: 'outside_window', message: 'The customer has not written in the last 24 hours. WhatsApp only allows an approved template now.' });
  }
  // A staff reply takes over the chat (bot pauses) and assigns it to the replier if unassigned.
  await exec(
    `update sessions set bot_enabled=false, needs_human=false, last_staff_reply_at=now(), unread_count=0,
       assigned_to=coalesce(assigned_to, $2) where id=$1`,
    [s.id, req.staff!.sid],
  );
  const row = await send(target, { kind: 'text', text: b.text }, { sender: 'staff', staffId: req.staff!.sid, throwOnError: true });
  res.json(row);
});

api.post('/chats/:id/template', async (req, res) => {
  const b = body(z.object({ name: z.string(), language: z.string(), params: z.array(z.string()).default([]) }), req);
  const { target } = await chatTarget(req);
  const row = await send(target, { kind: 'template', name: b.name, language: b.language, params: b.params }, { sender: 'staff', staffId: req.staff!.sid, throwOnError: true });
  res.json(row);
});

api.post('/chats/:id/bot', async (req, res) => {
  const b = body(z.object({ enabled: z.boolean(), announce: z.boolean().default(true) }), req);
  const { s, c, target } = await chatTarget(req);
  await exec(
    `update sessions set bot_enabled=$2, needs_human=case when $2 then false else needs_human end,
       handoff_at=case when $2 then null else coalesce(handoff_at, now()) end,
       state=case when $2 then 'MAIN_MENU' else state end where id=$1`,
    [s.id, b.enabled],
  );
  if (b.enabled && b.announce && inServiceWindow(s.last_inbound_at)) {
    await send(target, { kind: 'text', text: t((s.language ?? c.default_language) as Lang, 'bot_back') }, { sender: 'system' });
  }
  await pushSession(c.id, s.id);
  res.json({ ok: true });
});

api.post('/chats/:id/assign', async (req, res) => {
  const b = body(z.object({ staff_id: z.string().uuid().nullable() }), req);
  if (b.staff_id && !(await one(`select 1 from staff_users where id=$1 and client_id=$2`, [b.staff_id, cid(req)]))) {
    return void res.status(400).json({ error: 'Unknown staff member' });
  }
  await exec(`update sessions set assigned_to=$3 where id=$1 and client_id=$2`, [id(req), cid(req), b.staff_id]);
  await pushSession(cid(req), id(req));
  res.json({ ok: true });
});

api.post('/chats/:id/status', async (req, res) => {
  const b = body(z.object({ status: z.enum(['open', 'closed']) }), req);
  await exec(
    `update sessions set status=$3, unread_count=case when $3='closed' then 0 else unread_count end,
       needs_human=case when $3='closed' then false else needs_human end,
       bot_enabled=case when $3='closed' then true else bot_enabled end
     where id=$1 and client_id=$2`,
    [id(req), cid(req), b.status],
  );
  await pushSession(cid(req), id(req));
  res.json({ ok: true });
});

api.patch('/customers/:id', async (req, res) => {
  const b = body(z.object({ name: z.string().max(100).optional(), tags: z.array(z.string().max(30)).max(20).optional(), notes: z.string().max(5000).optional() }), req);
  const row = await one(
    `update customers set name=coalesce($3,name), tags=coalesce($4,tags), notes=coalesce($5,notes) where id=$1 and client_id=$2 returning *`,
    [id(req), cid(req), b.name ?? null, b.tags ?? null, b.notes ?? null],
  );
  res.json(row);
});

api.get('/tags', async (req, res) => {
  const rows = await many(`select distinct unnest(tags) as tag from customers where client_id=$1 order by 1`, [cid(req)]);
  res.json(rows.map((r) => r.tag));
});

// ───────────── Orders ─────────────
api.get('/orders', async (req, res) => {
  const params: unknown[] = [cid(req)];
  const where = ['o.client_id=$1'];
  if (req.query.status && req.query.status !== 'all') {
    params.push(String(req.query.status));
    where.push(`o.status=$${params.length}`);
  }
  if (req.query.q) {
    params.push(`%${String(req.query.q)}%`);
    where.push(`(o.order_number::text ilike $${params.length} or c.name ilike $${params.length} or c.wa_id ilike $${params.length})`);
  }
  const rows = await many(
    `select o.*, c.name as customer_name, c.wa_id, s.id as session_id
       from orders o join customers c on c.id=o.customer_id left join sessions s on s.customer_id=c.id
      where ${where.join(' and ')} order by o.created_at desc limit 300`,
    params,
  );
  res.json(rows);
});

api.get('/orders/:id', async (req, res) => {
  const o = await one(
    `select o.*, c.name as customer_name, c.wa_id, (select s.id from sessions s where s.customer_id=o.customer_id) as session_id
       from orders o join customers c on c.id=o.customer_id where o.id=$1 and o.client_id=$2`,
    [id(req), cid(req)],
  );
  if (!o) return void res.status(404).json({ error: 'Order not found' });
  const events = await many(`select * from order_events where order_id=$1 order by created_at`, [o.id]);
  res.json({ ...o, events });
});

api.patch('/orders/:id/status', async (req, res) => {
  const b = body(z.object({ status: z.enum(ORDER_STATUSES), note: z.string().max(500).optional(), notify: z.boolean().default(true) }), req);
  const r = await setOrderStatus(await client(req), id(req), b.status, { note: b.note, notify: b.notify, actor: req.staff!.email });
  if (!r.order) return void res.status(404).json({ error: 'Order not found' });
  res.json(r);
});

api.patch('/orders/:id/payment', async (req, res) => {
  const b = body(z.object({ payment_status: z.enum(['unpaid', 'pending', 'paid', 'failed', 'refunded']) }), req);
  const o = await one(`update orders set payment_status=$3, updated_at=now() where id=$1 and client_id=$2 returning *`, [id(req), cid(req), b.payment_status]);
  if (o) {
    await exec(`insert into order_events (order_id, client_id, status, note, actor) values ($1,$2,$3,'Payment status set manually',$4)`, [o.id, o.client_id, `payment_${b.payment_status}`, req.staff!.email]);
    publish(o.client_id, 'order', o);
  }
  res.json(o);
});

api.post('/orders/:id/payment-link', async (req, res) => {
  const c = await client(req);
  const o = await one(`select o.*, c.wa_id, c.last_inbound_at, c.language from orders o join customers c on c.id=o.customer_id where o.id=$1 and o.client_id=$2`, [id(req), c.id]);
  if (!o) return void res.status(404).json({ error: 'Order not found' });
  const method = (req.body?.method as string) || (o.payment_method === 'cod' ? null : o.payment_method);
  if (!method) return void res.status(400).json({ error: 'Choose an online payment method' });
  await exec(`update orders set payment_method=$2, payment_url=null where id=$1`, [o.id, method]);
  const url = await createPaymentLink(c, { ...o, payment_method: method, payment_url: null });
  if (!url) return void res.status(502).json({ error: 'Could not create a payment link — check the payment settings' });
  if (inServiceWindow(o.last_inbound_at)) {
    const session = await sessionFor(c.id, o.customer_id);
    const lang = (o.language ?? c.default_language) as Lang;
    await send(
      { client: c, customerId: o.customer_id, sessionId: session.id, waId: o.wa_id },
      { kind: 'cta_url', text: t(lang, 'pay_link_text', { total: `${o.currency} ${o.total}`, num: o.order_number }), buttonText: t(lang, 'btn_pay_now'), url },
      { sender: 'staff', staffId: req.staff!.sid },
    );
  }
  res.json({ url });
});

// ───────────── Bookings ─────────────
api.get('/bookings', async (req, res) => {
  const from = req.query.from ? new Date(String(req.query.from)) : new Date(Date.now() - 86400000);
  const to = req.query.to ? new Date(String(req.query.to)) : new Date(Date.now() + 30 * 86400000);
  const rows = await many(
    `select b.*, c.wa_id, c.name as customer_display, s.id as session_id from bookings b join customers c on c.id=b.customer_id
       left join sessions s on s.customer_id=c.id
      where b.client_id=$1 and b.starts_at between $2 and $3 order by b.starts_at`,
    [cid(req), from, to],
  );
  res.json(rows);
});

api.patch('/bookings/:id', async (req, res) => {
  const b = body(z.object({ status: z.enum(['confirmed', 'cancelled', 'completed', 'no_show']), notify: z.boolean().default(true) }), req);
  const c = await client(req);
  const bk = await one(`update bookings set status=$3 where id=$1 and client_id=$2 returning *`, [id(req), c.id, b.status]);
  if (!bk) return void res.status(404).json({ error: 'Booking not found' });
  publish(c.id, 'booking', bk);
  if (b.status === 'cancelled' && b.notify) {
    const cust = await one(`select * from customers where id=$1`, [bk.customer_id]);
    if (inServiceWindow(cust.last_inbound_at)) {
      const { fmtDate, fmtTime } = await import('../lib/time.js');
      const lang = (cust.language ?? c.default_language) as Lang;
      const session = await sessionFor(c.id, cust.id);
      await send(
        { client: c, customerId: cust.id, sessionId: session.id, waId: cust.wa_id },
        { kind: 'text', text: t(lang, 'booking_cancelled', { date: fmtDate(bk.starts_at, c.timezone, lang), time: fmtTime(bk.starts_at, c.timezone, lang) }) },
        { sender: 'staff', staffId: req.staff!.sid },
      );
    }
  }
  res.json(bk);
});

// ───────────── Catalog: products & services ─────────────
const productSchema = z.object({
  category: z.string().min(1).max(60),
  name: z.string().min(1).max(120),
  name_i18n: z.record(z.string(), z.string()).default({}),
  description: z.string().max(500).default(''),
  price: z.coerce.number().min(0),
  image_url: z.string().url().nullable().or(z.literal('')).default(null),
  is_available: z.boolean().default(true),
  stock: z.coerce.number().int().min(0).nullable().default(null),
  sort_order: z.coerce.number().int().default(0),
});

api.get('/products', async (req, res) => {
  res.json(await many(`select * from products where client_id=$1 order by category, sort_order, name`, [cid(req)]));
});
api.post('/products', async (req, res) => {
  const p = body(productSchema, req);
  res.json(
    await one(
      `insert into products (client_id, category, name, name_i18n, description, price, image_url, is_available, stock, sort_order)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *`,
      [cid(req), p.category, p.name, JSON.stringify(p.name_i18n), p.description, p.price, p.image_url || null, p.is_available, p.stock, p.sort_order],
    ),
  );
});
api.patch('/products/:id', async (req, res) => {
  const p = body(productSchema.partial(), req);
  const cur = await one(`select * from products where id=$1 and client_id=$2`, [id(req), cid(req)]);
  if (!cur) return void res.status(404).json({ error: 'Product not found' });
  const m = { ...cur, ...p };
  res.json(
    await one(
      `update products set category=$3, name=$4, name_i18n=$5, description=$6, price=$7, image_url=$8, is_available=$9, stock=$10, sort_order=$11
       where id=$1 and client_id=$2 returning *`,
      [cur.id, cid(req), m.category, m.name, JSON.stringify(m.name_i18n ?? {}), m.description, m.price, m.image_url || null, m.is_available, m.stock, m.sort_order],
    ),
  );
});
api.delete('/products/:id', async (req, res) => {
  await exec(`delete from products where id=$1 and client_id=$2`, [id(req), cid(req)]);
  res.json({ ok: true });
});

const serviceSchema = z.object({
  name: z.string().min(1).max(60),
  description: z.string().max(300).default(''),
  duration_min: z.coerce.number().int().min(5).max(600).default(30),
  price: z.coerce.number().min(0).nullable().default(null),
  is_active: z.boolean().default(true),
  sort_order: z.coerce.number().int().default(0),
});
api.get('/services', async (req, res) => {
  res.json(await many(`select * from services where client_id=$1 order by sort_order, name`, [cid(req)]));
});
api.post('/services', async (req, res) => {
  const s = body(serviceSchema, req);
  res.json(await one(`insert into services (client_id, name, description, duration_min, price, is_active, sort_order) values ($1,$2,$3,$4,$5,$6,$7) returning *`, [cid(req), s.name, s.description, s.duration_min, s.price, s.is_active, s.sort_order]));
});
api.patch('/services/:id', async (req, res) => {
  const s = body(serviceSchema.partial(), req);
  const cur = await one(`select * from services where id=$1 and client_id=$2`, [id(req), cid(req)]);
  if (!cur) return void res.status(404).json({ error: 'Service not found' });
  const m = { ...cur, ...s };
  res.json(await one(`update services set name=$3, description=$4, duration_min=$5, price=$6, is_active=$7, sort_order=$8 where id=$1 and client_id=$2 returning *`, [cur.id, cid(req), m.name, m.description, m.duration_min, m.price, m.is_active, m.sort_order]));
});
api.delete('/services/:id', async (req, res) => {
  await exec(`delete from services where id=$1 and client_id=$2`, [id(req), cid(req)]);
  res.json({ ok: true });
});

// ───────────── Quick replies ─────────────
api.get('/quick-replies', async (req, res) => {
  res.json(await many(`select * from quick_replies where client_id=$1 order by shortcut`, [cid(req)]));
});
api.post('/quick-replies', async (req, res) => {
  const b = body(z.object({ shortcut: z.string().min(1).max(30).regex(/^[\w-]+$/), body: z.string().min(1).max(2000) }), req);
  res.json(await one(`insert into quick_replies (client_id, shortcut, body) values ($1,$2,$3) on conflict (client_id, shortcut) do update set body=excluded.body returning *`, [cid(req), b.shortcut.toLowerCase(), b.body]));
});
api.delete('/quick-replies/:id', async (req, res) => {
  await exec(`delete from quick_replies where id=$1 and client_id=$2`, [id(req), cid(req)]);
  res.json({ ok: true });
});

// ───────────── Templates & broadcasts ─────────────
api.get('/templates', async (req, res) => {
  res.json(await many(`select * from wa_templates where client_id=$1 order by name, language`, [cid(req)]));
});
api.post('/templates/sync', async (req, res) => {
  const c = await client(req);
  const list = await listTemplates(c);
  for (const tpl of list) {
    const bodyComp = (tpl.components ?? []).find((x: any) => x.type === 'BODY');
    const text: string = bodyComp?.text ?? '';
    const params = new Set(text.match(/\{\{\s*\d+\s*\}\}/g) ?? []).size;
    await exec(
      `insert into wa_templates (client_id, name, language, category, status, body, param_count, synced_at) values ($1,$2,$3,$4,$5,$6,$7,now())
       on conflict (client_id, name, language) do update set category=excluded.category, status=excluded.status, body=excluded.body, param_count=excluded.param_count, synced_at=now()`,
      [c.id, tpl.name, tpl.language, tpl.category, tpl.status, text, params],
    );
  }
  res.json({ synced: list.length });
});

const audienceSchema = z.object({
  tags: z.array(z.string()).optional(),
  language: z.enum(['en', 'ur', 'ar']).nullable().optional(),
  ordered_within_days: z.coerce.number().int().positive().nullable().optional(),
  not_ordered_within_days: z.coerce.number().int().positive().nullable().optional(),
});
api.post('/broadcasts/preview', async (req, res) => {
  res.json({ count: await countAudience(cid(req), body(audienceSchema, req)) });
});
api.get('/broadcasts', async (req, res) => {
  res.json(await many(`select * from broadcasts where client_id=$1 order by created_at desc limit 100`, [cid(req)]));
});
api.post('/broadcasts', async (req, res) => {
  const b = body(
    z.object({
      name: z.string().min(1).max(100),
      template_name: z.string().min(1),
      template_language: z.string().min(2),
      params: z.array(z.string()).default([]),
      audience: audienceSchema.default({}),
      scheduled_at: z.string().datetime().nullable().optional(),
      launch: z.boolean().default(true),
    }),
    req,
  );
  const row = await one(
    `insert into broadcasts (client_id, name, template_name, template_language, params, audience, scheduled_at, created_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8) returning *`,
    [cid(req), b.name, b.template_name, b.template_language, JSON.stringify(b.params), JSON.stringify(b.audience), b.scheduled_at ?? null, req.staff!.sid],
  );
  res.json(b.launch ? await launchBroadcast(row.id, cid(req)) : row);
});
api.post('/broadcasts/:id/cancel', async (req, res) => {
  res.json(await one(`update broadcasts set status='cancelled' where id=$1 and client_id=$2 and status in ('draft','scheduled','sending') returning *`, [id(req), cid(req)]));
});

// ───────────── Analytics ─────────────
api.get('/analytics', async (req, res) => {
  const days = Math.min(365, Math.max(1, Number(req.query.days) || 30));
  const c = cid(req);
  const [kpi, daily, top, funnel, msgs, ai, sources] = await Promise.all([
    one(
      `select count(*)::int as orders, coalesce(sum(total) filter (where status <> 'cancelled'),0) as revenue,
              coalesce(avg(total) filter (where status <> 'cancelled'),0) as aov,
              count(*) filter (where status='cancelled')::int as cancelled,
              coalesce(avg(rating),0) as rating, count(rating)::int as ratings
         from orders where client_id=$1 and created_at > now() - make_interval(days => $2)`,
      [c, days],
    ),
    many(
      `select to_char(d, 'YYYY-MM-DD') as day,
              (select count(*) from orders o where o.client_id=$1 and o.created_at::date = d::date)::int as orders,
              (select coalesce(sum(total),0) from orders o where o.client_id=$1 and o.created_at::date = d::date and o.status <> 'cancelled') as revenue,
              (select count(*) from bookings b where b.client_id=$1 and b.created_at::date = d::date)::int as bookings
         from generate_series(current_date - ($2::int - 1), current_date, interval '1 day') d`,
      [c, days],
    ),
    many(
      `select i->>'name' as name, sum((i->>'qty')::int)::int as qty, sum((i->>'qty')::int * (i->>'price')::numeric) as revenue
         from orders o, jsonb_array_elements(o.items) i
        where o.client_id=$1 and o.status <> 'cancelled' and o.created_at > now() - make_interval(days => $2)
        group by 1 order by 2 desc limit 8`,
      [c, days],
    ),
    one(
      `select count(distinct s.id)::int as chats,
              count(distinct s.id) filter (where s.data ? 'cart' and jsonb_array_length(s.data->'cart') > 0)::int as open_carts,
              (select count(distinct customer_id) from orders where client_id=$1 and created_at > now() - make_interval(days => $2))::int as buyers
         from sessions s where s.client_id=$1 and s.last_message_at > now() - make_interval(days => $2)`,
      [c, days],
    ),
    one(
      `select count(*) filter (where direction='in')::int as inbound,
              count(*) filter (where sender='bot')::int as bot,
              count(*) filter (where sender='staff')::int as staff
         from messages where client_id=$1 and created_at > now() - make_interval(days => $2)`,
      [c, days],
    ),
    one(`select count(*)::int as answers, coalesce(sum(tokens_in+tokens_out),0)::int as tokens from ai_usage where client_id=$1 and created_at > now() - make_interval(days => $2)`, [c, days]),
    one(
      `select count(*)::int as bookings, count(*) filter (where status='cancelled')::int as cancelled, count(*) filter (where status='no_show')::int as no_show
         from bookings where client_id=$1 and created_at > now() - make_interval(days => $2)`,
      [c, days],
    ),
  ]);
  const handoffs = await one(`select count(*)::int as n from sessions where client_id=$1 and handoff_at > now() - make_interval(days => $2)`, [c, days]);
  res.json({ days, kpi, daily, top, funnel, messages: msgs, ai, bookings: sources, handoffs: handoffs?.n ?? 0 });
});

// ───────────── Settings (owner) ─────────────
const SECRET = '••••••••';
function publicClient(c: Client) {
  const mask = (v?: string) => (v ? SECRET : '');
  const p = c.payment_config;
  return {
    ...c,
    access_token: mask(c.access_token ?? undefined),
    payment_config: {
      ...p,
      stripe: p.stripe && { ...p.stripe, secret_key: mask(p.stripe.secret_key), webhook_secret: mask(p.stripe.webhook_secret) },
      jazzcash: p.jazzcash && { ...p.jazzcash, password: mask(p.jazzcash.password), integrity_salt: mask(p.jazzcash.integrity_salt) },
      easypaisa: p.easypaisa && { ...p.easypaisa, hash_key: mask(p.easypaisa.hash_key) },
    },
    webhook_url: `${config.PUBLIC_URL}/webhook`,
    stripe_webhook_url: `${config.PUBLIC_URL}/payments/stripe/webhook/${c.id}`,
  };
}

/** Merge incoming secrets: a masked value means "keep the stored one". */
function mergeSecrets(incoming: any, stored: any): any {
  if (incoming === SECRET) return stored;
  if (incoming && typeof incoming === 'object' && !Array.isArray(incoming)) {
    const out: any = { ...(stored ?? {}) };
    for (const k of Object.keys(incoming)) out[k] = mergeSecrets(incoming[k], stored?.[k]);
    return out;
  }
  return incoming;
}

api.get('/settings', async (req, res) => {
  res.json(publicClient(await client(req)));
});

api.patch('/settings', requireOwner, async (req, res) => {
  const cur = await client(req);
  const allowed = [
    'name', 'business_type', 'phone_number_id', 'waba_id', 'access_token', 'display_phone', 'currency', 'timezone', 'default_language',
    'features', 'welcome_message', 'faq_text', 'ai_engine', 'project1_url', 'project1_public_key', 'business_hours', 'booking_config',
    'delivery_config', 'payment_config', 'template_config', 'staff_emails', 'staff_whatsapp', 'google_sheet_id', 'auto_release_hours', 'monthly_ai_limit',
  ] as const;
  const sets: string[] = [];
  const params: unknown[] = [cur.id];
  for (const k of allowed) {
    if (!(k in req.body)) continue;
    let v = mergeSecrets(req.body[k], (cur as any)[k]);
    if (v === '' && ['phone_number_id', 'waba_id', 'access_token', 'google_sheet_id', 'project1_url', 'project1_public_key', 'welcome_message'].includes(k)) v = null;
    params.push(typeof v === 'object' && v !== null && !Array.isArray(v) ? JSON.stringify(v) : v);
    sets.push(`${k}=$${params.length}`);
  }
  if (sets.length) {
    try {
      await exec(`update clients set ${sets.join(', ')} where id=$1`, params);
    } catch (e: any) {
      if (e.code === '23505') return void res.status(409).json({ error: 'That phone number ID is already used by another business' });
      throw e;
    }
  }
  invalidateClient();
  res.json(publicClient((await clientById(cur.id))!));
});

// ───────────── Staff users ─────────────
api.get('/staff', async (req, res) => {
  res.json(await many(`select id, email, name, role, is_active, last_seen_at from staff_users where client_id=$1 order by created_at`, [cid(req)]));
});
api.post('/staff', requireOwner, async (req, res) => {
  const b = body(z.object({ email: z.string().email(), name: z.string().max(80).default(''), password: z.string().min(8), role: z.enum(['owner', 'agent']).default('agent') }), req);
  try {
    res.json(await one(`insert into staff_users (client_id, email, name, password_hash, role) values ($1,lower($2),$3,$4,$5) returning id, email, name, role, is_active`, [cid(req), b.email, b.name, await hashPassword(b.password), b.role]));
  } catch (e: any) {
    if (e.code === '23505') return void res.status(409).json({ error: 'A user with that email already exists' });
    throw e;
  }
});
api.patch('/staff/:id', requireOwner, async (req, res) => {
  const b = body(z.object({ name: z.string().optional(), role: z.enum(['owner', 'agent']).optional(), is_active: z.boolean().optional(), password: z.string().min(8).optional() }), req);
  if (id(req) === req.staff!.sid && (b.is_active === false || b.role === 'agent')) return void res.status(400).json({ error: "You can't demote or deactivate yourself" });
  res.json(
    await one(
      `update staff_users set name=coalesce($3,name), role=coalesce($4,role), is_active=coalesce($5,is_active), password_hash=coalesce($6,password_hash)
       where id=$1 and client_id=$2 returning id, email, name, role, is_active`,
      [id(req), cid(req), b.name ?? null, b.role ?? null, b.is_active ?? null, b.password ? await hashPassword(b.password) : null],
    ),
  );
});

// ───────────── Simulator (test the bot without a phone / Meta account) ─────────────
api.post('/simulator/send', async (req, res) => {
  if (!config.SIMULATOR_ENABLED) return void res.status(403).json({ error: 'Simulator disabled' });
  const b = body(
    z.object({
      from: z.string().regex(/^\d{8,15}$/),
      name: z.string().max(60).default('Test Customer'),
      text: z.string().max(4096).optional(),
      reply: z.object({ id: z.string(), title: z.string(), list: z.boolean().default(false) }).optional(),
      location: z.object({ latitude: z.number(), longitude: z.number(), name: z.string().optional(), address: z.string().optional() }).optional(),
    }),
    req,
  );
  const c = await client(req);
  if (!c.phone_number_id) return void res.status(400).json({ error: 'Set a phone number ID in Settings first (any value, e.g. DEMO_123, works for the simulator)' });
  const wamid = `sim.in.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
  const base = { from: b.from, id: wamid, timestamp: String(Math.floor(Date.now() / 1000)) };
  const message = b.reply
    ? { ...base, type: 'interactive', interactive: b.reply.list ? { type: 'list_reply', list_reply: { id: b.reply.id, title: b.reply.title } } : { type: 'button_reply', button_reply: { id: b.reply.id, title: b.reply.title } } }
    : b.location
      ? { ...base, type: 'location', location: b.location }
      : { ...base, type: 'text', text: { body: b.text ?? '' } };
  await processWebhook({
    object: 'whatsapp_business_account',
    entry: [{ id: c.waba_id ?? 'sim', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: c.phone_number_id, display_phone_number: c.display_phone ?? '' }, contacts: [{ wa_id: b.from, profile: { name: b.name } }], messages: [message] } }] }],
  });
  const s = await one(`select s.id from sessions s join customers cu on cu.id=s.customer_id where cu.client_id=$1 and cu.wa_id=$2`, [c.id, b.from]);
  res.json({ ok: true, session_id: s?.id ?? null });
});

api.post('/simulator/reset', async (req, res) => {
  const b = body(z.object({ from: z.string().regex(/^\d{8,15}$/) }), req);
  await exec(`delete from customers where client_id=$1 and wa_id=$2`, [cid(req), b.from]);
  res.json({ ok: true });
});

// ───────────── Platform admin: onboard a new business ─────────────
api.post('/admin/clients', async (req, res) => {
  if (!isPlatformAdmin(req.staff!.email)) return void res.status(403).json({ error: 'Platform admins only' });
  const b = body(
    z.object({
      name: z.string().min(2),
      slug: z.string().regex(/^[a-z0-9-]{2,40}$/),
      business_type: z.enum(['restaurant', 'shop', 'clinic', 'salon', 'real_estate', 'courier', 'other']).default('restaurant'),
      owner_email: z.string().email(),
      owner_password: z.string().min(8),
      currency: z.string().default('PKR'),
      timezone: z.string().default('Asia/Karachi'),
    }),
    req,
  );
  const c = await one(`insert into clients (name, slug, business_type, currency, timezone) values ($1,$2,$3,$4,$5) returning id`, [b.name, b.slug, b.business_type, b.currency, b.timezone]);
  await exec(`insert into staff_users (client_id, email, name, password_hash, role) values ($1,lower($2),'Owner',$3,'owner')`, [c.id, b.owner_email, await hashPassword(b.owner_password)]);
  res.json({ id: c.id });
});

