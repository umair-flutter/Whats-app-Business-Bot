import { config } from '../config.js';
import { one } from '../db.js';
import { isOpen } from '../lib/time.js';
import { notifyStaff } from '../services/notify.js';
import { Ctx, STATES } from './context.js';
import type { StringKey } from './i18n.js';

export async function showMenu(ctx: Ctx, withWelcome = true) {
  const c = ctx.client;
  const f = c.features;
  const rows: { id: string; title: string; description?: string }[] = [];
  const row = (id: string, title: StringKey, desc: StringKey) => rows.push({ id, title: ctx.t(title), description: ctx.t(desc) });

  if (f.ordering !== false) {
    if (c.business_type === 'restaurant') row('menu:order', 'm_order', 'm_order_d');
    else if (c.business_type === 'real_estate') row('menu:order', 'm_listings', 'm_listings_d');
    else row('menu:order', 'm_shop', 'm_shop_d');
    if (ctx.customer.total_orders > 0) row('menu:reorder', 'm_reorder', 'm_reorder_d');
  }
  if (f.booking !== false) {
    const title: StringKey = c.business_type === 'restaurant' ? 'm_book_table' : c.business_type === 'real_estate' ? 'm_book_viewing' : 'm_book';
    row('menu:book', title, 'm_book_d');
    const upcoming = await one<{ n: number }>(
      `select count(*)::int as n from bookings where customer_id=$1 and status='confirmed' and starts_at > now()`,
      [ctx.customer.id],
    );
    if (upcoming?.n) row('menu:mybookings', 'm_my_bookings', 'm_my_bookings_d');
  }
  if (f.tracking !== false) row('menu:track', 'm_track', 'm_track_d');
  if (f.ai !== false && c.ai_engine !== 'off') row('menu:ask', 'm_ask', 'm_ask_d');
  row('menu:staff', 'm_staff', 'm_staff_d');
  row('menu:lang', 'm_language', 'm_language_d');

  const name = ctx.customer.name?.split(' ')[0] ?? '';
  const welcome = c.welcome_message
    ? c.welcome_message.replace(/\{name\}/g, name).replace(/\{business\}/g, c.name)
    : ctx.t('welcome', { name, business: c.name }).replace(/ !/, '!');
  const cartN = ctx.data.cart?.reduce((a, i) => a + i.qty, 0) ?? 0;
  await ctx.reply({
    kind: 'list',
    header: withWelcome ? undefined : c.name,
    text: withWelcome ? welcome : ctx.t('menu_section'),
    footer: cartN ? `🛒 ${cartN}` : undefined,
    button: ctx.t('menu_button'),
    sections: [{ title: ctx.t('menu_section'), rows }],
  });
  await ctx.go(STATES.MAIN_MENU, { resumeState: undefined });
}

export async function startHandoff(ctx: Ctx, reason: string) {
  const open = isOpen(ctx.client.business_hours, ctx.client.timezone);
  await ctx.text(ctx.t(open ? 'handoff_open' : 'handoff_closed'));
  await ctx.handoff(reason);
  await notifyStaff(
    ctx.client,
    `🙋 ${ctx.customer.name ?? '+' + ctx.customer.wa_id} wants to talk to staff`,
    [`Reason: ${reason}`, `Phone: +${ctx.customer.wa_id}`],
    `${config.INBOX_URL}/?chat=${ctx.session.id}`,
  );
}

export async function askLanguage(ctx: Ctx) {
  await ctx.reply({
    kind: 'buttons',
    text: 'Choose your language · اپنی زبان منتخب کریں · اختر لغتك',
    buttons: [
      { id: 'lang:en', title: 'English' },
      { id: 'lang:ur', title: 'اردو' },
      { id: 'lang:ar', title: 'العربية' },
    ],
  });
}
