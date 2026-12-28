import crypto from 'node:crypto';
import { config } from '../config.js';
import { exec, many, one, tx } from '../db.js';
import { addDaysYmd, fmtDate, fmtTime, partsInTz } from '../lib/time.js';
import { notifyStaff } from '../services/notify.js';
import { publish } from '../services/realtime.js';
import { bookableDays, slotsForDay } from '../services/slots.js';
import { Ctx, STATES } from './context.js';
import { showMenu } from './menu.js';

const SLOT_PAGE = 9;

interface Service {
  id: string;
  name: string;
  description: string;
  duration_min: number;
  price: number | null;
}

async function serviceDuration(ctx: Ctx): Promise<number | undefined> {
  if (!ctx.data.serviceId) return undefined;
  const s = await one<Service>(`select * from services where id=$1 and client_id=$2`, [ctx.data.serviceId, ctx.client.id]);
  return s?.duration_min;
}

async function bookingsBetween(ctx: Ctx, from: Date, to: Date, excludeId?: string) {
  return many<{ starts_at: Date; ends_at: Date }>(
    `select starts_at, ends_at from bookings where client_id=$1 and status='confirmed' and starts_at < $3 and ends_at > $2
       and ($4::uuid is null or id <> $4)`,
    [ctx.client.id, from, to, excludeId ?? null],
  );
}

function dayLabel(ctx: Ctx, ymd: string) {
  const today = partsInTz(new Date(), ctx.client.timezone).ymd;
  if (ymd === today) return ctx.t('today');
  if (ymd === addDaysYmd(today, 1)) return ctx.t('tomorrow');
  return fmtDate(new Date(`${ymd}T12:00:00Z`), 'UTC', ctx.lang);
}

export async function startBooking(ctx: Ctx) {
  const services = await many<Service>(`select * from services where client_id=$1 and is_active order by sort_order, name limit 10`, [ctx.client.id]);
  if (services.length > 1) {
    await ctx.reply({
      kind: 'list',
      text: ctx.t('book_service_q'),
      button: ctx.t('services'),
      sections: [
        {
          title: ctx.t('services'),
          rows: services.map((s) => ({
            id: `svc:${s.id}`,
            title: s.name,
            description: `${s.duration_min} min${s.price ? ` · ${ctx.client.currency} ${s.price}` : ''}${s.description ? ` · ${s.description}` : ''}`,
          })),
        },
      ],
    });
    return ctx.go(STATES.PICK_SERVICE, { serviceId: undefined, serviceName: undefined, rescheduleBookingId: undefined });
  }
  const s = services[0];
  await ctx.go(STATES.PICK_DATE, { serviceId: s?.id ?? null, serviceName: s?.name ?? null, rescheduleBookingId: undefined });
  return showDates(ctx);
}

export async function pickService(ctx: Ctx, serviceId: string) {
  const s = await one<Service>(`select * from services where id=$1 and client_id=$2 and is_active`, [serviceId, ctx.client.id]);
  if (!s) return startBooking(ctx);
  await ctx.go(STATES.PICK_DATE, { serviceId: s.id, serviceName: s.name });
  return showDates(ctx);
}

export async function showDates(ctx: Ctx) {
  const days = bookableDays(ctx.client);
  if (!days.length) {
    await ctx.text(ctx.t('no_days'));
    return showMenu(ctx, false);
  }
  const from = new Date();
  const to = new Date(Date.now() + (ctx.client.booking_config.days_ahead + 1) * 86400000);
  const existing = await bookingsBetween(ctx, from, to, ctx.data.rescheduleBookingId);
  const dur = await serviceDuration(ctx);
  const rows = days
    .map((d) => ({ d, n: slotsForDay(ctx.client, d, existing, dur).length }))
    .filter((x) => x.n > 0)
    .slice(0, 10)
    .map(({ d, n }) => ({
      id: `date:${d}`,
      title: dayLabel(ctx, d),
      description: `${fmtDate(new Date(`${d}T12:00:00Z`), 'UTC', ctx.lang)} · ${ctx.t('slots_left', { n })}`,
    }));
  if (!rows.length) {
    await ctx.text(ctx.t('no_days'));
    return showMenu(ctx, false);
  }
  await ctx.reply({
    kind: 'list',
    text: ctx.t('book_date_q', { service: ctx.data.serviceName ? ` (${ctx.data.serviceName})` : '' }),
    button: ctx.t('dates'),
    sections: [{ title: ctx.t('dates'), rows }],
  });
  await ctx.go(STATES.PICK_DATE);
}

async function freeSlots(ctx: Ctx, ymd: string) {
  const dayStart = new Date(`${ymd}T00:00:00Z`).getTime() - 86400000;
  const existing = await bookingsBetween(ctx, new Date(dayStart), new Date(dayStart + 3 * 86400000), ctx.data.rescheduleBookingId);
  return slotsForDay(ctx.client, ymd, existing, await serviceDuration(ctx));
}

export async function showSlots(ctx: Ctx, ymd: string, page = 0, prefix?: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return showDates(ctx);
  const slots = await freeSlots(ctx, ymd);
  if (!slots.length) {
    await ctx.text(ctx.t('no_slots'));
    return showDates(ctx);
  }
  const tz = ctx.client.timezone;
  const slice = slots.slice(page * SLOT_PAGE, page * SLOT_PAGE + SLOT_PAGE);
  const rows = slice.map((s) => ({
    id: `slot:${s.start.toISOString()}`,
    title: fmtTime(s.start, tz, ctx.lang),
    description: ctx.client.booking_config.capacity > 1 ? ctx.t('slots_left', { n: s.free }) : '',
  }));
  if (slots.length > (page + 1) * SLOT_PAGE) rows.push({ id: `slotp:${page + 1}:${ymd}`, title: ctx.t('later_times'), description: '' });
  else rows.push({ id: 'book:dates', title: ctx.t('other_date'), description: '' });
  const label = dayLabel(ctx, ymd);
  await ctx.reply({
    kind: 'list',
    text: `${prefix ? prefix + '\n\n' : ''}${ctx.t('book_slot_q', { date: label })}`,
    button: ctx.t('times'),
    sections: [{ title: ctx.t('times'), rows }],
  });
  await ctx.go(STATES.PICK_SLOT, { date: ymd });
}

export async function pickSlot(ctx: Ctx, iso: string) {
  const start = new Date(iso);
  if (Number.isNaN(start.getTime()) || start.getTime() < Date.now()) return showDates(ctx);
  const ymd = partsInTz(start, ctx.client.timezone).ymd;
  await ctx.go(STATES.ASK_BOOKING_NAME, { slot: start.toISOString(), date: ymd });

  if (ctx.data.rescheduleBookingId) return confirmBooking(ctx, ctx.data.bookingNonce ?? 'resched');

  const known = ctx.customer.name?.trim();
  if (known) {
    await ctx.reply({
      kind: 'buttons',
      text: ctx.t('ask_name'),
      buttons: [{ id: 'bname:use', title: ctx.t('btn_use_name', { name: known.split(' ')[0]!.slice(0, 10) }) }],
    });
  } else {
    await ctx.text(ctx.t('ask_name'));
  }
}

export async function setBookingName(ctx: Ctx, name: string) {
  const clean = name.trim().slice(0, 60);
  if (clean.length < 2) return ctx.text(ctx.t('ask_name'));
  const nonce = crypto.randomBytes(6).toString('hex');
  await ctx.go(STATES.CONFIRM_BOOKING, { bookingName: clean, bookingNonce: nonce });
  const start = new Date(ctx.data.slot!);
  const tz = ctx.client.timezone;
  await ctx.reply({
    kind: 'buttons',
    text: ctx.t('booking_summary', {
      service: ctx.data.serviceName ? `💼 ${ctx.data.serviceName}\n` : '',
      date: fmtDate(start, tz, ctx.lang),
      time: fmtTime(start, tz, ctx.lang),
      name: clean,
    }),
    buttons: [
      { id: `bk:confirm:${nonce}`, title: ctx.t('btn_confirm_booking') },
      { id: 'bk:change', title: ctx.t('btn_change_time') },
      { id: 'menu:main', title: ctx.t('btn_cancel') },
    ],
  });
}

/**
 * Create (or move) the booking. A per-slot advisory lock + capacity re-check inside the
 * transaction prevents two customers grabbing the last place at the same moment.
 */
export async function confirmBooking(ctx: Ctx, nonce: string) {
  const reschedId = ctx.data.rescheduleBookingId;
  if (!reschedId) {
    const dup = await one(`select * from bookings where client_id=$1 and idempotency_key=$2`, [ctx.client.id, nonce]);
    if (dup) return showMenu(ctx, false);
    if (nonce !== ctx.data.bookingNonce || !ctx.data.slot) return showDates(ctx);
  }
  const start = new Date(ctx.data.slot!);
  const dur = (await serviceDuration(ctx)) ?? ctx.client.booking_config.slot_minutes;
  const end = new Date(start.getTime() + Math.max(dur, ctx.client.booking_config.slot_minutes) * 60000);

  const result = await tx(async (db) => {
    await db.query(`select pg_advisory_xact_lock(hashtext($1))`, [`${ctx.client.id}:${partsInTz(start, ctx.client.timezone).ymd}`]);
    const r = await db.query(
      `select count(*)::int as n from bookings where client_id=$1 and status='confirmed' and starts_at < $3 and ends_at > $2
         and ($4::uuid is null or id <> $4)`,
      [ctx.client.id, start, end, reschedId ?? null],
    );
    if (r.rows[0].n >= (ctx.client.booking_config.capacity || 1)) return 'taken' as const;
    if (reschedId) {
      return (await one(
        `update bookings set starts_at=$3, ends_at=$4, reminder_24h_at=null, reminder_2h_at=null
         where id=$1 and customer_id=$2 and status='confirmed' returning *`,
        [reschedId, ctx.customer.id, start, end],
        db,
      )) ?? ('taken' as const);
    }
    return one(
      `insert into bookings (client_id, customer_id, service_id, service_name, starts_at, ends_at, customer_name, idempotency_key)
       values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict (client_id, idempotency_key) do nothing returning *`,
      [ctx.client.id, ctx.customer.id, ctx.data.serviceId ?? null, ctx.data.serviceName ?? null, start, end, ctx.data.bookingName ?? ctx.customer.name, nonce],
      db,
    );
  });

  if (result === 'taken') return showSlots(ctx, ctx.data.date!, 0, ctx.t('slot_taken'));
  if (!result) return showMenu(ctx, false);

  const tz = ctx.client.timezone;
  const date = fmtDate(start, tz, ctx.lang);
  const time = fmtTime(start, tz, ctx.lang);
  if (ctx.data.bookingName && !ctx.customer.name) await exec(`update customers set name=$2 where id=$1`, [ctx.customer.id, ctx.data.bookingName]);
  await ctx.go(STATES.MAIN_MENU, { slot: undefined, date: undefined, bookingNonce: undefined, rescheduleBookingId: undefined });
  await ctx.reply({
    kind: 'buttons',
    text: reschedId ? ctx.t('booking_rescheduled', { date, time }) : ctx.t('booking_confirmed', { date, time }),
    buttons: [{ id: 'menu:main', title: ctx.t('btn_menu') }],
  });
  publish(ctx.client.id, 'booking', result);
  const staffDate = `${fmtDate(start, tz)} ${fmtTime(start, tz)}`;
  notifyStaff(
    ctx.client,
    reschedId ? `🔄 Booking rescheduled — ${staffDate}` : `📅 New booking — ${staffDate}`,
    [`${result.customer_name ?? ''} (+${ctx.customer.wa_id})`, ...(result.service_name ? [`Service: ${result.service_name}`] : [])],
    `${config.INBOX_URL}/bookings`,
  );
}

export async function myBookings(ctx: Ctx) {
  const rows = await many(
    `select * from bookings where customer_id=$1 and status='confirmed' and starts_at > now() order by starts_at limit 10`,
    [ctx.customer.id],
  );
  if (!rows.length) {
    await ctx.text(ctx.t('bookings_none'));
    return showMenu(ctx, false);
  }
  const tz = ctx.client.timezone;
  await ctx.reply({
    kind: 'list',
    text: ctx.t('bookings_title'),
    button: ctx.t('m_my_bookings').slice(0, 20),
    sections: [
      {
        title: ctx.t('m_my_bookings').slice(0, 24),
        rows: rows.map((b) => ({
          id: `mybk:${b.id}`,
          title: `${fmtDate(b.starts_at, tz, ctx.lang)} ${fmtTime(b.starts_at, tz, ctx.lang)}`,
          description: b.service_name ?? '',
        })),
      },
    ],
  });
}

export async function manageBooking(ctx: Ctx, id: string) {
  const b = await one(`select * from bookings where id=$1 and customer_id=$2 and status='confirmed'`, [id, ctx.customer.id]);
  if (!b) return myBookings(ctx);
  const tz = ctx.client.timezone;
  await ctx.reply({
    kind: 'buttons',
    text: ctx.t('booking_manage', {
      service: b.service_name ? `💼 ${b.service_name}\n` : '',
      date: fmtDate(b.starts_at, tz, ctx.lang),
      time: fmtTime(b.starts_at, tz, ctx.lang),
    }),
    buttons: [
      { id: `bkx:resched:${b.id}`, title: ctx.t('btn_reschedule') },
      { id: `bkx:cancel:${b.id}`, title: ctx.t('btn_cancel_booking') },
      { id: 'menu:main', title: ctx.t('btn_menu') },
    ],
  });
}

export async function cancelBooking(ctx: Ctx, id: string) {
  const b = await one(
    `update bookings set status='cancelled' where id=$1 and customer_id=$2 and status='confirmed' returning *`,
    [id, ctx.customer.id],
  );
  if (!b) return myBookings(ctx);
  const tz = ctx.client.timezone;
  await ctx.text(ctx.t('booking_cancelled', { date: fmtDate(b.starts_at, tz, ctx.lang), time: fmtTime(b.starts_at, tz, ctx.lang) }));
  publish(ctx.client.id, 'booking', b);
  notifyStaff(ctx.client, `❌ Booking cancelled — ${fmtDate(b.starts_at, tz)} ${fmtTime(b.starts_at, tz)}`, [`${b.customer_name ?? ''} (+${ctx.customer.wa_id})`]);
  await showMenu(ctx, false);
}

export async function startReschedule(ctx: Ctx, id: string) {
  const b = await one(`select * from bookings where id=$1 and customer_id=$2 and status='confirmed'`, [id, ctx.customer.id]);
  if (!b) return myBookings(ctx);
  await ctx.go(STATES.PICK_DATE, { rescheduleBookingId: b.id, serviceId: b.service_id, serviceName: b.service_name, bookingName: b.customer_name });
  return showDates(ctx);
}
