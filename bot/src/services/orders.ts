import { exec, one } from '../db.js';
import { t } from '../bot/i18n.js';
import { fmtMoney } from '../lib/time.js';
import type { Client, Lang, Outbound } from '../types.js';
import { inServiceWindow, send } from './outbound.js';
import { publish } from './realtime.js';
import { sessionFor } from './repo.js';
import { syncOrder } from './sheets.js';

export const ORDER_STATUSES = ['pending', 'confirmed', 'preparing', 'ready', 'out_for_delivery', 'delivered', 'cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/**
 * Change an order's status, record the timeline event, and notify the customer:
 * free-form text inside the 24h window, otherwise the approved "order_update" template.
 */
export async function setOrderStatus(client: Client, orderId: string, status: OrderStatus, opts: { note?: string; actor?: string; notify?: boolean } = {}) {
  const order = await one(
    `update orders set status=$3, updated_at=now() where id=$1 and client_id=$2 returning *`,
    [orderId, client.id, status],
  );
  if (!order) return { order: null, notified: 'not_found' as const };
  await exec(`insert into order_events (order_id, client_id, status, note, actor) values ($1,$2,$3,$4,$5)`, [
    order.id, client.id, status, opts.note ?? null, opts.actor ?? 'staff',
  ]);
  if (status === 'cancelled') {
    // put reserved stock back
    for (const i of order.items) await exec(`update products set stock = stock + $2 where id=$1 and stock is not null`, [i.product_id, i.qty]);
  }
  publish(client.id, 'order', order);
  syncOrder(client, order.id).catch(() => {});

  let notified: 'text' | 'template' | 'skipped' | 'failed' = 'skipped';
  if (opts.notify !== false) {
    const cust = await one(`select * from customers where id=$1`, [order.customer_id]);
    const session = await sessionFor(client.id, cust.id);
    const lang: Lang = cust.language ?? client.default_language;
    const label = t(lang, `status_${status}` as any);
    const target = { client, customerId: cust.id, sessionId: session.id, waId: cust.wa_id };
    let m: Outbound | null = null;
    if (inServiceWindow(cust.last_inbound_at)) {
      let text = t(lang, 'order_update', { num: order.order_number, status: label, note: opts.note ? `\n${opts.note}` : '' });
      if (status === 'out_for_delivery' && order.payment_method === 'cod') text += `\n💵 ${fmtMoney(order.total, order.currency)}`;
      m = { kind: 'text', text };
      notified = 'text';
    } else if (client.template_config.order_update) {
      m = {
        kind: 'template',
        name: client.template_config.order_update,
        language: client.template_config.language || 'en',
        params: [String(order.order_number), t('en', `status_${status}` as any).replace(/^\S+\s/, '')],
      };
      notified = 'template';
    }
    if (m) {
      const row = await send(target, m, { sender: 'system' });
      if (row?.status === 'failed') notified = 'failed';
    }
  }
  return { order, notified };
}
