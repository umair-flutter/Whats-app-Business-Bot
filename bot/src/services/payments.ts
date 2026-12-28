import crypto from 'node:crypto';
import Stripe from 'stripe';
import { config } from '../config.js';
import { exec, one } from '../db.js';
import { logger } from '../logger.js';
import { fmtMoney, partsInTz } from '../lib/time.js';
import { t } from '../bot/i18n.js';
import type { Client, Lang } from '../types.js';
import { signToken } from '../whatsapp/signature.js';
import { notifyStaff } from './notify.js';
import { send } from './outbound.js';
import { publish } from './realtime.js';
import { clientById, sessionFor } from './repo.js';
import { syncOrder } from './sheets.js';

export type PayMethod = 'cod' | 'stripe' | 'jazzcash' | 'easypaisa';

export function enabledMethods(client: Client): PayMethod[] {
  const p = client.payment_config;
  const out: PayMethod[] = [];
  if (p.cod !== false) out.push('cod');
  if (p.stripe?.enabled && p.stripe.secret_key) out.push('stripe');
  if (p.jazzcash?.enabled && p.jazzcash.merchant_id) out.push('jazzcash');
  if (p.easypaisa?.enabled && p.easypaisa.store_id) out.push('easypaisa');
  return out;
}

export const payPageUrl = (orderId: string) => `${config.PUBLIC_URL}/pay/${orderId}?t=${signToken(orderId, config.SIGNING_SECRET)}`;

/** Create (or reuse) the payment link for an online-payment order. */
export async function createPaymentLink(client: Client, order: any): Promise<string | null> {
  if (order.payment_method === 'cod') return null;
  if (order.payment_url) return order.payment_url;
  try {
    let url: string;
    if (order.payment_method === 'stripe') {
      const stripe = new Stripe(client.payment_config.stripe!.secret_key!);
      const s = await stripe.checkout.sessions.create({
        mode: 'payment',
        client_reference_id: order.id,
        metadata: { order_id: order.id, client_id: client.id },
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: order.currency.toLowerCase(),
              unit_amount: Math.round(order.total * 100),
              product_data: { name: `${client.name} — Order #${order.order_number}` },
            },
          },
        ],
        success_url: `${config.PUBLIC_URL}/pay/done?o=${order.order_number}&c=${client.id}`,
        cancel_url: `${config.PUBLIC_URL}/pay/done?o=${order.order_number}&c=${client.id}&cancelled=1`,
        expires_at: Math.floor(Date.now() / 1000) + 23 * 3600,
      });
      url = s.url!;
      await exec(`update orders set payment_ref=$2 where id=$1`, [order.id, s.id]);
    } else {
      url = payPageUrl(order.id); // our page auto-posts to JazzCash / Easypaisa hosted checkout
    }
    await exec(`update orders set payment_url=$2, payment_status='pending', updated_at=now() where id=$1`, [order.id, url]);
    return url;
  } catch (err) {
    logger.error({ err, order: order.order_number }, 'payment link creation failed');
    return null;
  }
}

async function finish(orderId: string, ok: boolean, ref: string | null, note: string) {
  const order = await one(
    `update orders set payment_status=$2, payment_ref=coalesce($3, payment_ref), updated_at=now(),
       status = case when $2='paid' and status='pending' then 'confirmed' else status end
     where id=$1 and payment_status <> 'paid' returning *`,
    [orderId, ok ? 'paid' : 'failed', ref],
  );
  if (!order) return; // already handled (gateways retry callbacks)
  await exec(`insert into order_events (order_id, client_id, status, note, actor) values ($1,$2,$3,$4,'payment')`, [
    order.id, order.client_id, ok ? 'paid' : 'payment_failed', note,
  ]);
  const client = (await clientById(order.client_id))!;
  const cust = await one(`select * from customers where id=$1`, [order.customer_id]);
  const session = await sessionFor(client.id, cust.id);
  const lang: Lang = cust.language ?? client.default_language;
  const total = fmtMoney(order.total, order.currency);
  await send(
    { client, customerId: cust.id, sessionId: session.id, waId: cust.wa_id },
    { kind: 'text', text: t(lang, ok ? 'payment_received' : 'payment_failed', { total, num: order.order_number }) },
    { sender: 'system' },
  );
  if (ok) {
    notifyStaff(client, `💰 Payment received — order #${order.order_number}`, [`${total} via ${order.payment_method}`, `Ref: ${ref ?? '-'}`]);
  }
  publish(client.id, 'order', order);
  syncOrder(client, order.id).catch(() => {});
}

export const markPaid = (orderId: string, ref: string | null, note = 'Payment confirmed') => finish(orderId, true, ref, note);
export const markFailed = (orderId: string, ref: string | null, note = 'Payment failed') => finish(orderId, false, ref, note);

// ───────────── Stripe ─────────────
export async function handleStripeWebhook(clientId: string, raw: Buffer, signature: string | undefined) {
  const client = await clientById(clientId);
  const st = client?.payment_config.stripe;
  if (!client || !st?.secret_key || !st.webhook_secret) throw new Error('Stripe not configured for this client');
  const stripe = new Stripe(st.secret_key);
  const event = stripe.webhooks.constructEvent(raw, signature ?? '', st.webhook_secret);
  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
    const s = event.data.object as Stripe.Checkout.Session;
    if (s.payment_status === 'paid' && s.metadata?.order_id) await markPaid(s.metadata.order_id, (s.payment_intent as string) ?? s.id, 'Stripe');
  } else if (event.type === 'checkout.session.async_payment_failed') {
    const s = event.data.object as Stripe.Checkout.Session;
    if (s.metadata?.order_id) await markFailed(s.metadata.order_id, s.id, 'Stripe async payment failed');
  }
}

// ───────────── JazzCash (hosted checkout, "Page Redirection" v1.1) ─────────────
// Verify field names against your JazzCash merchant integration guide — they are fixed by JazzCash.
const JAZZ_URL = () =>
  config.JAZZCASH_SANDBOX
    ? 'https://sandbox.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform/'
    : 'https://payments.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform/';

export function jazzHash(fields: Record<string, string>, salt: string): string {
  const str = Object.keys(fields)
    .filter((k) => (k.startsWith('pp_') || k.startsWith('ppmpf_')) && k !== 'pp_SecureHash' && fields[k] !== '' && fields[k] != null)
    .sort()
    .map((k) => fields[k])
    .join('&');
  return crypto.createHmac('sha256', salt).update(`${salt}&${str}`).digest('hex').toUpperCase();
}

const stamp = (d: Date) => {
  const p = partsInTz(d, 'Asia/Karachi');
  const s = String(d.getUTCSeconds()).padStart(2, '0');
  return `${p.ymd.replace(/-/g, '')}${String(p.hh).padStart(2, '0')}${String(p.mm).padStart(2, '0')}${s}`;
};

export function jazzcashForm(client: Client, order: any): { action: string; fields: Record<string, string> } {
  const j = client.payment_config.jazzcash!;
  const now = new Date();
  const fields: Record<string, string> = {
    pp_Version: '1.1',
    pp_TxnType: '',
    pp_Language: 'EN',
    pp_MerchantID: j.merchant_id!,
    pp_SubMerchantID: '',
    pp_Password: j.password!,
    pp_BankID: '',
    pp_ProductID: '',
    pp_TxnRefNo: `T${order.order_number}${stamp(now).slice(-6)}`,
    pp_Amount: String(Math.round(order.total * 100)), // in paisa
    pp_TxnCurrency: 'PKR',
    pp_TxnDateTime: stamp(now),
    pp_BillReference: `order${order.order_number}`,
    pp_Description: `${client.name} order ${order.order_number}`.slice(0, 100),
    pp_TxnExpiryDateTime: stamp(new Date(now.getTime() + 24 * 3600 * 1000)),
    pp_ReturnURL: `${config.PUBLIC_URL}/payments/jazzcash/return`,
    ppmpf_1: order.id,
    ppmpf_2: '',
    ppmpf_3: '',
    ppmpf_4: '',
    ppmpf_5: '',
  };
  fields.pp_SecureHash = jazzHash(fields, j.integrity_salt!);
  return { action: JAZZ_URL(), fields };
}

export async function handleJazzcashReturn(body: Record<string, string>): Promise<{ ok: boolean; order: any | null }> {
  const orderId = body.ppmpf_1;
  const order = orderId ? await one(`select * from orders where id=$1`, [orderId]) : null;
  if (!order) return { ok: false, order: null };
  const client = (await clientById(order.client_id))!;
  const salt = client.payment_config.jazzcash?.integrity_salt ?? '';
  if (!salt || jazzHash(body, salt) !== String(body.pp_SecureHash ?? '').toUpperCase()) {
    logger.warn({ order: order.order_number }, 'JazzCash return with invalid hash');
    return { ok: false, order };
  }
  const ok = body.pp_ResponseCode === '000' || body.pp_ResponseCode === '121';
  if (ok) await markPaid(order.id, body.pp_TxnRefNo ?? null, `JazzCash ${body.pp_ResponseMessage ?? ''}`);
  else await markFailed(order.id, body.pp_TxnRefNo ?? null, `JazzCash ${body.pp_ResponseCode}: ${body.pp_ResponseMessage ?? ''}`);
  return { ok, order };
}

// ───────────── Easypaisa (hosted checkout "Easypay") ─────────────
const EP_BASE = () => (config.EASYPAISA_SANDBOX ? 'https://easypaystg.easypaisa.com.pk/easypay' : 'https://easypay.easypaisa.com.pk/easypay');

export function easypaisaForm(client: Client, order: any, customerWaId: string): { action: string; fields: Record<string, string> } {
  const e = client.payment_config.easypaisa!;
  const exp = new Date(Date.now() + 24 * 3600 * 1000);
  const p = partsInTz(exp, 'Asia/Karachi');
  const fields: Record<string, string> = {
    amount: order.total.toFixed(1),
    autoRedirect: '1',
    emailAddr: '',
    expiryDate: `${p.ymd.replace(/-/g, '')} ${String(p.hh).padStart(2, '0')}${String(p.mm).padStart(2, '0')}00`,
    mobileNum: customerWaId.startsWith('92') ? `0${customerWaId.slice(2)}` : customerWaId,
    orderRefNum: String(order.order_number),
    paymentMethod: 'MA_PAYMENT_METHOD',
    postBackURL: `${config.PUBLIC_URL}/payments/easypaisa/return?o=${order.id}`,
    storeId: e.store_id!,
  };
  const plain = Object.keys(fields)
    .sort()
    .filter((k) => fields[k] !== '')
    .map((k) => `${k}=${fields[k]}`)
    .join('&');
  const cipher = crypto.createCipheriv('aes-128-ecb', Buffer.from(e.hash_key!, 'utf8').subarray(0, 16), null);
  fields.merchantHashedReq = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]).toString('base64');
  return { action: `${EP_BASE()}/Index.jsf`, fields };
}

export const easypaisaConfirmUrl = () => `${EP_BASE()}/Confirm.jsf`;

export async function handleEasypaisaResult(orderId: string, status: string | undefined, ref: string | undefined) {
  const order = await one(`select * from orders where id=$1`, [orderId]);
  if (!order) return { ok: false, order: null };
  // NOTE: for production also verify through Easypaisa's IPN / transaction inquiry API before shipping goods.
  const ok = status === '0000';
  if (ok) await markPaid(order.id, ref ?? null, 'Easypaisa');
  else await markFailed(order.id, ref ?? null, `Easypaisa status ${status ?? 'unknown'}`);
  return { ok, order };
}

export const fmtOrderTotal = (o: any) => fmtMoney(o.total, o.currency);
