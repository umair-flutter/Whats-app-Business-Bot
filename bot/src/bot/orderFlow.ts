import crypto from 'node:crypto';
import { config } from '../config.js';
import { exec, many, one, tx } from '../db.js';
import { logger } from '../logger.js';
import { fmtMoney, isOpen } from '../lib/time.js';
import { notifyStaff, orderAlertLines } from '../services/notify.js';
import { createPaymentLink, enabledMethods, type PayMethod } from '../services/payments.js';
import { publish } from '../services/realtime.js';
import { syncOrder } from '../services/sheets.js';
import type { CartItem, SessionData } from '../types.js';
import { Ctx, STATES } from './context.js';
import { showMenu } from './menu.js';

const PAGE = 8;

interface Product {
  id: string;
  category: string;
  name: string;
  name_i18n: Record<string, string>;
  description: string;
  price: number;
  image_url: string | null;
  is_available: boolean;
  stock: number | null;
}

const pname = (ctx: Ctx, p: Pick<Product, 'name' | 'name_i18n'>) => p.name_i18n?.[ctx.lang] || p.name;
const money = (ctx: Ctx, n: number) => fmtMoney(n, ctx.client.currency);

// ───────────── Catalog ─────────────
export async function showCategories(ctx: Ctx): Promise<void> {
  const cats = await many<{ category: string; n: number }>(
    `select category, count(*)::int as n from products where client_id=$1 and is_available and (stock is null or stock > 0)
     group by category order by min(sort_order), category`,
    [ctx.client.id],
  );
  if (!cats.length) {
    await ctx.text(ctx.t('empty_catalog'));
    return showMenu(ctx, false);
  }
  if (cats.length === 1) return showProducts(ctx, cats[0]!.category, 0);
  const rows = cats.slice(0, 9).map((c) => ({ id: `cat:${c.category}`, title: c.category, description: `${c.n} items` }));
  if (ctx.data.cart?.length) rows.push({ id: 'cart:view', title: ctx.t('btn_view_cart'), description: cartSummaryLine(ctx) });
  await ctx.reply({ kind: 'list', text: ctx.t('choose_category'), button: ctx.t('categories'), sections: [{ title: ctx.t('categories'), rows }] });
  await ctx.go(STATES.BROWSE_CATALOG);
}

export async function showProducts(ctx: Ctx, category: string, page: number): Promise<void> {
  const products = await many<Product>(
    `select * from products where client_id=$1 and category=$2 and is_available and (stock is null or stock > 0)
     order by sort_order, name`,
    [ctx.client.id, category],
  );
  if (!products.length) return showCategories(ctx);
  const slice = products.slice(page * PAGE, page * PAGE + PAGE);
  const rows = slice.map((p) => ({
    id: `prod:${p.id}`,
    title: pname(ctx, p),
    description: `${money(ctx, p.price)}${p.description ? ' · ' + p.description : ''}`,
  }));
  if (products.length > (page + 1) * PAGE) rows.push({ id: `catp:${page + 1}:${category}`, title: ctx.t('more_items'), description: '' });
  else rows.push({ id: 'menu:order', title: ctx.t('back_categories'), description: '' });
  if (ctx.data.cart?.length) rows.push({ id: 'cart:view', title: ctx.t('btn_view_cart'), description: cartSummaryLine(ctx) });
  await ctx.reply({
    kind: 'list',
    text: ctx.t('choose_item', { category }),
    button: ctx.t('view'),
    sections: [{ title: category.slice(0, 24), rows }],
  });
  await ctx.go(STATES.BROWSE_CATALOG, { category, page });
}

export async function pickProduct(ctx: Ctx, productId: string) {
  const p = await one<Product>(`select * from products where id=$1 and client_id=$2`, [productId, ctx.client.id]);
  if (!p) return showCategories(ctx);
  if (!p.is_available || (p.stock !== null && p.stock <= 0)) {
    await ctx.text(ctx.t('out_of_stock', { name: pname(ctx, p) }));
    return showProducts(ctx, p.category, 0);
  }
  if (p.image_url) await ctx.reply({ kind: 'image', url: p.image_url, caption: `*${pname(ctx, p)}* — ${money(ctx, p.price)}\n${p.description}` });
  await ctx.reply({
    kind: 'buttons',
    text: ctx.t('ask_qty', { name: pname(ctx, p), price: money(ctx, p.price) }),
    buttons: [
      { id: 'qty:1', title: '1' },
      { id: 'qty:2', title: '2' },
      { id: 'qty:3', title: '3' },
    ],
  });
  await ctx.go(STATES.PICK_QTY, { pendingProductId: p.id, category: p.category });
}

export async function addToCart(ctx: Ctx, qty: number, productId = ctx.data.pendingProductId, silent = false) {
  if (!productId) return showCategories(ctx);
  if (!Number.isInteger(qty) || qty < 1 || qty > 50) return ctx.text(ctx.t('bad_qty'));
  const p = await one<Product>(`select * from products where id=$1 and client_id=$2 and is_available`, [productId, ctx.client.id]);
  if (!p) return showCategories(ctx);
  const cart: CartItem[] = [...(ctx.data.cart ?? [])];
  const existing = cart.find((i) => i.product_id === p.id);
  const want = (existing?.qty ?? 0) + qty;
  if (p.stock !== null && want > p.stock) {
    await ctx.text(ctx.t('out_of_stock', { name: `${pname(ctx, p)} (max ${p.stock})` }));
    return;
  }
  if (existing) existing.qty = want;
  else cart.push({ product_id: p.id, name: pname(ctx, p), price: p.price, qty });
  await ctx.go(STATES.CART, { cart, pendingProductId: undefined });
  if (!silent) await showCart(ctx, ctx.t('added', { qty, name: pname(ctx, p) }));
}

// ───────────── Cart ─────────────
export function cartTotals(ctx: Ctx, data: SessionData = ctx.data) {
  const subtotal = (data.cart ?? []).reduce((a, i) => a + i.price * i.qty, 0);
  const d = ctx.client.delivery_config;
  const delivery = data.fulfilment === 'pickup' ? 0 : d.free_over && subtotal >= d.free_over ? 0 : d.fee || 0;
  return { subtotal, delivery, total: subtotal + delivery };
}

function cartSummaryLine(ctx: Ctx) {
  const n = ctx.data.cart?.reduce((a, i) => a + i.qty, 0) ?? 0;
  return `${n} · ${money(ctx, cartTotals(ctx).subtotal)}`;
}

function cartLines(ctx: Ctx) {
  return (ctx.data.cart ?? []).map((i) => `• ${i.qty} × ${i.name} — ${money(ctx, i.price * i.qty)}`).join('\n');
}

export async function showCart(ctx: Ctx, prefix?: string) {
  const cart = ctx.data.cart ?? [];
  if (!cart.length) {
    await ctx.text(ctx.t('cart_empty'));
    return showCategories(ctx);
  }
  const { subtotal } = cartTotals(ctx, { ...ctx.data, fulfilment: 'pickup' });
  const free = ctx.client.delivery_config.free_over;
  const hint = free && subtotal < free ? `\n\n${ctx.t('free_delivery_hint', { amount: money(ctx, free - subtotal) })}` : '';
  await ctx.reply({
    kind: 'buttons',
    text: `${prefix ? prefix + '\n\n' : ''}${ctx.t('cart_title')}\n${cartLines(ctx)}\n\n*${ctx.t('subtotal')}: ${money(ctx, subtotal)}*${hint}`,
    buttons: [
      { id: 'cart:checkout', title: ctx.t('btn_checkout') },
      { id: 'cart:add', title: ctx.t('btn_add_more') },
      { id: 'cart:clear', title: ctx.t('btn_clear') },
    ],
  });
  await ctx.go(STATES.CART);
}

export async function clearCart(ctx: Ctx) {
  await ctx.go(STATES.MAIN_MENU, { cart: [], orderNonce: undefined });
  await ctx.text(ctx.t('cart_cleared'));
  await showMenu(ctx, false);
}

// ───────────── Checkout ─────────────
export async function checkout(ctx: Ctx) {
  if (!ctx.data.cart?.length) return showCart(ctx);
  if (ctx.client.delivery_config.pickup_enabled) {
    await ctx.reply({
      kind: 'buttons',
      text: ctx.t('fulfil_q'),
      buttons: [
        { id: 'ful:delivery', title: ctx.t('btn_delivery') },
        { id: 'ful:pickup', title: ctx.t('btn_pickup') },
      ],
    });
    return ctx.go(STATES.PICK_FULFILMENT);
  }
  return chooseFulfilment(ctx, 'delivery');
}

export async function chooseFulfilment(ctx: Ctx, f: 'delivery' | 'pickup') {
  await ctx.go(ctx.session.state as any, { fulfilment: f });
  if (f === 'pickup') return askPayment(ctx);
  const { subtotal } = cartTotals(ctx);
  const min = ctx.client.delivery_config.min_order || 0;
  if (subtotal < min) {
    await ctx.text(ctx.t('min_order', { min: money(ctx, min) }));
    return showCategories(ctx);
  }
  if (ctx.customer.last_address) {
    await ctx.reply({
      kind: 'buttons',
      text: ctx.t('use_last_address', { address: ctx.customer.last_address }),
      buttons: [
        { id: 'addr:last', title: ctx.t('btn_yes_address') },
        { id: 'addr:new', title: ctx.t('btn_new_address') },
      ],
    });
    return ctx.go(STATES.ASK_ADDRESS);
  }
  return askAddress(ctx);
}

export async function askAddress(ctx: Ctx) {
  await ctx.reply({ kind: 'location_request', text: ctx.t('ask_address') });
  await ctx.go(STATES.ASK_ADDRESS);
}

export async function setAddress(ctx: Ctx, address: string | null, location?: SessionData['location']) {
  if (!location && (!address || address.trim().length < 8)) return ctx.text(ctx.t('bad_address'));
  const addr = address?.trim() || [location?.name, location?.address].filter(Boolean).join(', ') || `📍 ${location!.latitude.toFixed(5)}, ${location!.longitude.toFixed(5)}`;
  await ctx.go(STATES.PICK_PAYMENT, { address: addr, location });
  return askPayment(ctx);
}

const PAY_KEYS = { cod: 'pay_cod', stripe: 'pay_stripe', jazzcash: 'pay_jazzcash', easypaisa: 'pay_easypaisa' } as const;

export async function askPayment(ctx: Ctx) {
  const methods = enabledMethods(ctx.client);
  if (methods.length <= 1) return showSummary(ctx, methods[0] ?? 'cod');
  const title = (m: PayMethod) => (m === 'cod' && ctx.data.fulfilment === 'pickup' ? ctx.t('pay_cash_pickup') : ctx.t(PAY_KEYS[m]));
  if (methods.length <= 3) {
    await ctx.reply({ kind: 'buttons', text: ctx.t('pay_q'), buttons: methods.map((m) => ({ id: `pay:${m}`, title: title(m) })) });
  } else {
    await ctx.reply({
      kind: 'list',
      text: ctx.t('pay_q'),
      button: ctx.t('choose'),
      sections: [{ title: ctx.t('pay_methods'), rows: methods.map((m) => ({ id: `pay:${m}`, title: title(m) })) }],
    });
  }
  await ctx.go(STATES.PICK_PAYMENT);
}

export async function showSummary(ctx: Ctx, method: PayMethod) {
  if (!enabledMethods(ctx.client).includes(method)) method = 'cod';
  const nonce = crypto.randomBytes(6).toString('hex');
  await ctx.go(STATES.CONFIRM_ORDER, { paymentMethod: method, orderNonce: nonce });
  const { subtotal, delivery, total } = cartTotals(ctx);
  const where = ctx.data.fulfilment === 'pickup' ? `🏪 ${ctx.t('summary_pickup')}` : `📍 ${ctx.t('summary_deliver_to')}: ${ctx.data.address}`;
  const closed = isOpen(ctx.client.business_hours, ctx.client.timezone) ? '' : `\n\n${ctx.t('closed_note')}`;
  await ctx.reply({
    kind: 'buttons',
    text:
      `${ctx.t('summary_title')}\n${cartLines(ctx)}\n\n` +
      `${ctx.t('subtotal')}: ${money(ctx, subtotal)}\n` +
      (ctx.data.fulfilment === 'pickup' ? '' : `${ctx.t('delivery')}: ${delivery ? money(ctx, delivery) : ctx.t('free')}\n`) +
      `*${ctx.t('total')}: ${money(ctx, total)}*\n\n${where}\n💳 ${ctx.t('summary_payment')}: ${ctx.t(PAY_KEYS[method])}${closed}`,
    buttons: [
      { id: `ord:confirm:${nonce}`, title: ctx.t('btn_confirm') },
      { id: 'cart:view', title: ctx.t('btn_edit_cart') },
      { id: 'ord:cancel', title: ctx.t('btn_cancel') },
    ],
  });
}

/**
 * Place the order. Idempotent: the confirm button carries a nonce stored on the order as
 * idempotency_key (unique per client), so double taps and webhook retries never create two orders.
 */
export async function confirmOrder(ctx: Ctx, nonce: string) {
  const existing = await one(`select * from orders where client_id=$1 and idempotency_key=$2`, [ctx.client.id, nonce]);
  if (existing) return ctx.text(ctx.t('order_duplicate', { num: existing.order_number }));
  if (nonce !== ctx.data.orderNonce || !ctx.data.cart?.length) return showCart(ctx);

  const order = await tx(async (db) => {
    // Re-price from the database (never trust prices stored in the session) and reserve stock.
    const items: CartItem[] = [];
    for (const i of ctx.data.cart!) {
      const p = await one<Product>(
        `update products set stock = case when stock is null then null else stock - $3 end
         where id=$1 and client_id=$2 and is_available and (stock is null or stock >= $3) returning *`,
        [i.product_id, ctx.client.id, i.qty],
        db,
      );
      if (!p) throw new OutOfStock(i.name);
      items.push({ product_id: p.id, name: pname(ctx, p), price: p.price, qty: i.qty });
    }
    const priced = { ...ctx.data, cart: items };
    const { subtotal, delivery, total } = cartTotals(ctx, priced);
    const o = await one(
      `insert into orders (client_id, customer_id, items, subtotal, delivery_fee, total, currency, fulfilment, address, location,
                           payment_method, idempotency_key)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       on conflict (client_id, idempotency_key) do nothing returning *`,
      [
        ctx.client.id, ctx.customer.id, JSON.stringify(items), subtotal, delivery, total, ctx.client.currency,
        ctx.data.fulfilment ?? 'delivery', ctx.data.fulfilment === 'pickup' ? null : ctx.data.address ?? null,
        ctx.data.location ? JSON.stringify(ctx.data.location) : null, ctx.data.paymentMethod ?? 'cod', nonce,
      ],
      db,
    );
    if (!o) return null;
    await exec(`insert into order_events (order_id, client_id, status, note, actor) values ($1,$2,'pending','Order placed on WhatsApp','customer')`, [o.id, ctx.client.id], db);
    await exec(
      `update customers set total_orders = total_orders + 1, total_spent = total_spent + $2,
         last_address = coalesce($3, last_address) where id=$1`,
      [ctx.customer.id, o.total, ctx.data.fulfilment === 'pickup' ? null : ctx.data.address ?? null],
      db,
    );
    return o;
  }).catch(async (e) => {
    if (e instanceof OutOfStock) {
      await ctx.text(ctx.t('out_of_stock', { name: e.item }));
      await ctx.go(STATES.CART, { cart: ctx.data.cart!.filter((i) => i.name !== e.item) });
      await showCart(ctx);
      return undefined;
    }
    throw e;
  });
  if (order === undefined) return;
  if (order === null) return ctx.text(ctx.t('order_duplicate', { num: '' }));

  await ctx.go(STATES.MAIN_MENU, { cart: [], orderNonce: undefined, pendingProductId: undefined, fulfilment: undefined, paymentMethod: undefined });
  ctx.customer.total_orders += 1;

  const total = money(ctx, order.total);
  await ctx.reply({
    kind: 'buttons',
    text: ctx.t('order_placed', { num: order.order_number, total }),
    buttons: [
      { id: 'menu:track', title: ctx.t('m_track').slice(0, 20) },
      { id: 'menu:main', title: ctx.t('btn_menu') },
    ],
  });
  if (order.payment_method !== 'cod') await sendPaymentLink(ctx, order);

  publish(ctx.client.id, 'order', order);
  notifyStaff(ctx.client, `🛒 New order #${order.order_number}`, orderAlertLines(ctx.client, order, ctx.customer), `${config.INBOX_URL}/orders?o=${order.id}`);
  syncOrder(ctx.client, order.id).catch((err) => logger.warn({ err }, 'sheet sync'));
}

class OutOfStock extends Error {
  constructor(public item: string) {
    super(`out of stock: ${item}`);
  }
}

export async function sendPaymentLink(ctx: Ctx, order: any) {
  const url = await createPaymentLink(ctx.client, order);
  if (!url) return ctx.text(ctx.t('pay_link_failed'));
  await ctx.reply({
    kind: 'cta_url',
    text: ctx.t('pay_link_text', { total: money(ctx, order.total), num: order.order_number }),
    buttonText: ctx.t('btn_pay_now'),
    url,
  });
}

/** "pay" keyword: resend the link for the newest unpaid online order (fresh link if the old one failed). */
export async function resendPayment(ctx: Ctx) {
  const o = await one(
    `select * from orders where customer_id=$1 and payment_method <> 'cod' and payment_status in ('unpaid','pending','failed')
       and status <> 'cancelled' order by created_at desc limit 1`,
    [ctx.customer.id],
  );
  if (!o) return showMenu(ctx, false);
  if (o.payment_status === 'failed' || Date.now() - new Date(o.created_at).getTime() > 20 * 3600 * 1000) {
    await exec(`update orders set payment_url=null where id=$1`, [o.id]);
    o.payment_url = null;
  }
  return sendPaymentLink(ctx, o);
}

// ───────────── Tracking & reorder ─────────────
export async function trackOrders(ctx: Ctx, ref?: string) {
  if (ref) {
    const o = await one(`select * from orders where client_id=$1 and order_number=$2`, [ctx.client.id, Number(ref.replace(/\D/g, '')) || -1]);
    // Only show details of someone else's order number without personal data.
    if (!o) return ctx.text(ctx.t('track_not_found', { ref }));
    const st = ctx.t(`status_${o.status}` as any);
    return ctx.text(`📦 #${o.order_number}: *${st}*${o.customer_id === ctx.customer.id ? ` — ${money(ctx, o.total)}` : ''}`);
  }
  const orders = await many(`select * from orders where customer_id=$1 order by created_at desc limit 3`, [ctx.customer.id]);
  if (!orders.length) {
    if (ctx.client.business_type === 'courier') {
      await ctx.text(ctx.t('track_ref_q'));
      return ctx.go(STATES.TRACK_REF);
    }
    await ctx.reply({ kind: 'buttons', text: ctx.t('track_none'), buttons: [{ id: 'menu:order', title: ctx.t('m_order').slice(0, 20) }, { id: 'menu:main', title: ctx.t('btn_menu') }] });
    return;
  }
  const lines = orders.map((o) => {
    const st = ctx.t(`status_${o.status}` as any);
    const pay = o.payment_method === 'cod' ? '' : o.payment_status === 'paid' ? ' · 💳 ✅' : ' · 💳 ⏳';
    return `*#${o.order_number}* — ${st}\n${o.items.map((i: CartItem) => `${i.qty}× ${i.name}`).join(', ')}\n${money(ctx, o.total)}${pay}`;
  });
  const unpaid = orders.find((o) => o.payment_method !== 'cod' && o.payment_status !== 'paid' && o.status !== 'cancelled');
  await ctx.reply({
    kind: 'buttons',
    text: `${ctx.t('track_title')}\n\n${lines.join('\n\n')}`,
    buttons: [
      ...(unpaid ? [{ id: 'pay:resend', title: ctx.t('btn_pay_now') }] : []),
      { id: 'menu:staff', title: ctx.t('m_staff').slice(0, 20) },
      { id: 'menu:main', title: ctx.t('btn_menu') },
    ],
  });
}

export async function reorder(ctx: Ctx) {
  const last = await one(`select items from orders where customer_id=$1 and status <> 'cancelled' order by created_at desc limit 1`, [ctx.customer.id]);
  if (!last) {
    await ctx.text(ctx.t('reorder_none'));
    return showCategories(ctx);
  }
  const ids = (last.items as CartItem[]).map((i) => i.product_id);
  const available = await many<Product>(
    `select * from products where client_id=$1 and id = any($2::uuid[]) and is_available and (stock is null or stock > 0)`,
    [ctx.client.id, ids],
  );
  const cart: CartItem[] = [];
  for (const i of last.items as CartItem[]) {
    const p = available.find((x) => x.id === i.product_id);
    if (p) cart.push({ product_id: p.id, name: pname(ctx, p), price: p.price, qty: i.qty });
  }
  await ctx.go(STATES.CART, { cart });
  await showCart(ctx, cart.length < (last.items as CartItem[]).length ? ctx.t('reorder_partial') : undefined);
}
