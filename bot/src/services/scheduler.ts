import { config } from '../config.js';
import { exec, many, pool } from '../db.js';
import { logger } from '../logger.js';
import { t } from '../bot/i18n.js';
import { fmtDate, fmtMoney, fmtTime } from '../lib/time.js';
import type { Lang, Outbound } from '../types.js';
import { processBroadcasts } from './broadcast.js';
import { inServiceWindow, send } from './outbound.js';
import { clientById, pushSession, sessionFor } from './repo.js';
import { retryUnsynced } from './sheets.js';

/**
 * Background jobs, every minute. A Postgres advisory lock makes sure only one
 * instance runs them when you scale to several bot containers.
 */
const LOCK_KEY = 874_221_901;

async function withLock(fn: () => Promise<void>) {
  const c = await pool.connect();
  try {
    const r = await c.query('select pg_try_advisory_lock($1) as ok', [LOCK_KEY]);
    if (!r.rows[0].ok) return;
    try {
      await fn();
    } finally {
      await c.query('select pg_advisory_unlock($1)', [LOCK_KEY]);
    }
  } finally {
    c.release();
  }
}

const jobs: [string, () => Promise<void>][] = [
  ['booking reminders', bookingReminders],
  ['abandoned carts', cartReminders],
  ['auto-release handoffs', autoRelease],
  ['feedback requests', feedbackRequests],
  ['broadcasts', () => processBroadcasts()],
  ['sheets retry', retryUnsynced],
];

export function startScheduler() {
  if (!config.SCHEDULER_ENABLED) return;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await withLock(async () => {
        for (const [name, job] of jobs) {
          await job().catch((err) => logger.error({ err }, `scheduler: ${name} failed`));
        }
      });
    } finally {
      running = false;
    }
  };
  setTimeout(tick, 5000);
  setInterval(tick, 60_000);
  logger.info('⏱️  scheduler started');
}

async function targetFor(row: { client_id: string; customer_id: string; wa_id: string }) {
  const client = await clientById(row.client_id);
  if (!client) return null;
  const session = await sessionFor(client.id, row.customer_id);
  return { client, customerId: row.customer_id, sessionId: session.id, waId: row.wa_id };
}

/** 24h and 2h before an appointment. Uses the approved template when outside the 24h window. */
async function bookingReminders() {
  for (const [col, hours] of [['reminder_24h_at', 24], ['reminder_2h_at', 2]] as const) {
    const rows = await many(
      `select b.*, c.wa_id, c.language, c.last_inbound_at from bookings b join customers c on c.id=b.customer_id
        where b.status='confirmed' and b.${col} is null
          and b.starts_at > now() and b.starts_at <= now() + make_interval(hours => $1)
          and b.created_at < b.starts_at - make_interval(hours => $1) + interval '30 minutes'
        limit 50`,
      [hours],
    );
    for (const b of rows) {
      await exec(`update bookings set ${col}=now() where id=$1`, [b.id]); // claim first → never double-send
      const target = await targetFor(b);
      if (!target) continue;
      const { client } = target;
      const lang = (b.language ?? client.default_language) as Lang;
      const date = fmtDate(b.starts_at, client.timezone, lang);
      const time = fmtTime(b.starts_at, client.timezone, lang);
      let m: Outbound | null = null;
      if (inServiceWindow(b.last_inbound_at)) {
        m = {
          kind: 'buttons',
          text: t(lang, 'booking_reminder', { service: b.service_name ? ` (${b.service_name})` : '', date, time }),
          buttons: [
            { id: 'ok', title: t(lang, 'btn_ok') },
            { id: `bkx:resched:${b.id}`, title: t(lang, 'btn_reschedule') },
            { id: `bkx:cancel:${b.id}`, title: t(lang, 'btn_cancel_booking') },
          ],
        };
      } else if (client.template_config.booking_reminder) {
        m = { kind: 'template', name: client.template_config.booking_reminder, language: client.template_config.language || 'en', params: [b.customer_name ?? 'there', `${date} ${time}`] };
      }
      if (m) await send(target, m, { sender: 'system' });
    }
  }
}

/** Abandoned cart nudge — once, inside the 24h window, after CART_REMINDER_AFTER_MINUTES of silence. */
async function cartReminders() {
  const rows = await many(
    `select s.id as session_id, s.client_id, s.customer_id, s.data, c.wa_id, c.language, c.last_inbound_at
       from sessions s join customers c on c.id=s.customer_id
      where s.bot_enabled and jsonb_array_length(coalesce(s.data->'cart','[]'::jsonb)) > 0
        and s.last_message_at < now() - make_interval(mins => $1)
        and s.last_message_at > now() - interval '22 hours'
        and (s.cart_reminder_sent_at is null or s.cart_reminder_sent_at < s.last_message_at)
      limit 50`,
    [config.CART_REMINDER_AFTER_MINUTES],
  );
  for (const r of rows) {
    await exec(`update sessions set cart_reminder_sent_at=now() where id=$1`, [r.session_id]);
    const client = await clientById(r.client_id);
    if (!client || !inServiceWindow(r.last_inbound_at)) continue;
    const lang = (r.language ?? client.default_language) as Lang;
    const cart = r.data.cart as { qty: number; price: number }[];
    const n = cart.reduce((a, i) => a + i.qty, 0);
    const total = fmtMoney(cart.reduce((a, i) => a + i.qty * i.price, 0), client.currency);
    await send(
      { client, customerId: r.customer_id, sessionId: r.session_id, waId: r.wa_id },
      {
        kind: 'buttons',
        text: t(lang, 'cart_reminder', { n, total }),
        buttons: [
          { id: 'cart:checkout', title: t(lang, 'btn_checkout') },
          { id: 'cart:view', title: t(lang, 'btn_view_cart') },
          { id: 'cart:clear', title: t(lang, 'btn_clear') },
        ],
      },
      { sender: 'system' },
    );
    // sending updates last_message_at; keep the reminder marker after it so we never nudge twice
    await exec(`update sessions set cart_reminder_sent_at=now() where id=$1`, [r.session_id]);
  }
}

/** Hand chats back to the bot when staff has been silent for client.auto_release_hours. */
async function autoRelease() {
  const rows = await many(
    `select s.id, s.client_id from sessions s join clients cl on cl.id=s.client_id
      where not s.bot_enabled and cl.auto_release_hours > 0
        and greatest(coalesce(s.last_staff_reply_at, s.handoff_at), s.handoff_at) < now() - make_interval(hours => cl.auto_release_hours)
      limit 100`,
  );
  for (const r of rows) {
    await exec(`update sessions set bot_enabled=true, needs_human=false, state='MAIN_MENU' where id=$1`, [r.id]);
    await pushSession(r.client_id, r.id);
  }
}

/** Ask for a rating ~45 minutes after delivery (inside the 24h window only). */
async function feedbackRequests() {
  const rows = await many(
    `select o.id, o.order_number, o.client_id, o.customer_id, c.wa_id, c.language, c.last_inbound_at
       from orders o join customers c on c.id=o.customer_id
      where o.status='delivered' and not o.feedback_requested and o.updated_at < now() - interval '45 minutes'
        and o.updated_at > now() - interval '20 hours'
      limit 50`,
  );
  for (const o of rows) {
    await exec(`update orders set feedback_requested=true where id=$1`, [o.id]);
    const target = await targetFor(o);
    if (!target || !inServiceWindow(o.last_inbound_at)) continue;
    const lang = (o.language ?? target.client.default_language) as Lang;
    await send(
      target,
      {
        kind: 'buttons',
        text: t(lang, 'feedback_q', { num: o.order_number }),
        buttons: [
          { id: `fb:${o.id}:5`, title: t(lang, 'fb_great') },
          { id: `fb:${o.id}:3`, title: t(lang, 'fb_ok') },
          { id: `fb:${o.id}:1`, title: t(lang, 'fb_bad') },
        ],
      },
      { sender: 'system' },
    );
  }
}
