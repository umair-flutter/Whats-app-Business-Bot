import { Router, raw, urlencoded } from 'express';
import { config } from '../config.js';
import { one } from '../db.js';
import { logger } from '../logger.js';
import {
  easypaisaConfirmUrl,
  easypaisaForm,
  fmtOrderTotal,
  handleEasypaisaResult,
  handleJazzcashReturn,
  handleStripeWebhook,
  jazzcashForm,
} from '../services/payments.js';
import { clientById } from '../services/repo.js';
import { verifyToken } from '../whatsapp/signature.js';

export const paymentsRouter = Router();

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function page(title: string, body: string) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>
body{font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#f0fdf4;margin:0;display:grid;place-items:center;min-height:100vh;color:#14532d}
.card{background:#fff;border-radius:16px;box-shadow:0 10px 30px rgba(0,0,0,.08);padding:32px;max-width:380px;width:90%;text-align:center}
h1{font-size:22px;margin:8px 0}.big{font-size:48px}p{color:#3f3f46;line-height:1.5}
a.btn,button{display:inline-block;margin-top:16px;background:#16a34a;color:#fff;border:0;border-radius:999px;padding:12px 24px;font-size:16px;text-decoration:none;cursor:pointer}
</style></head><body><div class="card">${body}</div></body></html>`;
}

function autoPost(action: string, fields: Record<string, string>, label: string) {
  return page(
    'Redirecting to payment…',
    `<div class="big">🔒</div><h1>${esc(label)}</h1><p>Taking you to the secure payment page…</p>
     <form id="f" method="post" action="${esc(action)}">${Object.entries(fields)
       .map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`)
       .join('')}<button type="submit">Continue</button></form>
     <script>document.getElementById('f').submit()</script>`,
  );
}

const waLink = (phone?: string | null) => (phone ? `https://wa.me/${phone.replace(/\D/g, '')}` : null);

function resultPage(ok: boolean, order: any, client: any) {
  const back = waLink(client?.display_phone);
  return page(
    ok ? 'Payment received' : 'Payment not completed',
    ok
      ? `<div class="big">✅</div><h1>Payment received</h1><p>Order #${esc(order?.order_number)} — ${esc(order ? fmtOrderTotal(order) : '')}<br>A confirmation was sent to you on WhatsApp.</p>${back ? `<a class="btn" href="${back}">Back to WhatsApp</a>` : ''}`
      : `<div class="big">⚠️</div><h1>Payment not completed</h1><p>No money was taken. Reply <b>pay</b> on WhatsApp to get a new link, or choose cash on delivery.</p>${back ? `<a class="btn" href="${back}">Back to WhatsApp</a>` : ''}`,
  );
}

// Stripe webhook (raw body for signature check). One endpoint per tenant (each has its own Stripe account).
paymentsRouter.post('/payments/stripe/webhook/:clientId', raw({ type: '*/*' }), async (req, res) => {
  try {
    await handleStripeWebhook(String(req.params.clientId), req.body as Buffer, req.get('stripe-signature'));
    res.json({ received: true });
  } catch (err) {
    logger.warn({ err }, 'stripe webhook rejected');
    res.status(400).send('Webhook error');
  }
});

// Public pay page: signed link → redirect/auto-post to the gateway.
paymentsRouter.get('/pay/done', async (req, res) => {
  const client = req.query.c ? await clientById(String(req.query.c)).catch(() => null) : null;
  const order = client && req.query.o ? await one(`select * from orders where client_id=$1 and order_number=$2`, [client.id, Number(req.query.o) || -1]) : null;
  const ok = !req.query.cancelled && order?.payment_status === 'paid';
  // Stripe redirects before the webhook may have landed — show a friendly "processing" state.
  if (!req.query.cancelled && order && !ok) {
    return void res.send(page('Processing payment', `<div class="big">⏳</div><h1>Confirming your payment…</h1><p>You'll get a WhatsApp confirmation in a moment.</p>${waLink(client?.display_phone) ? `<a class="btn" href="${waLink(client?.display_phone)}">Back to WhatsApp</a>` : ''}`));
  }
  res.send(resultPage(ok, order, client));
});

paymentsRouter.get('/pay/:orderId', async (req, res) => {
  const orderId = String(req.params.orderId);
  if (!/^[0-9a-f-]{36}$/.test(orderId) || !verifyToken(orderId, String(req.query.t ?? ''), config.SIGNING_SECRET)) {
    return void res.status(404).send(page('Not found', '<h1>Link not valid</h1>'));
  }
  const order = await one(`select o.*, c.wa_id from orders o join customers c on c.id=o.customer_id where o.id=$1`, [orderId]);
  if (!order) return void res.status(404).send(page('Not found', '<h1>Order not found</h1>'));
  const client = (await clientById(order.client_id))!;
  if (order.payment_status === 'paid') return void res.send(resultPage(true, order, client));
  if (order.status === 'cancelled') return void res.send(page('Cancelled', '<h1>This order was cancelled</h1>'));
  try {
    if (order.payment_method === 'jazzcash') {
      const f = jazzcashForm(client, order);
      return void res.send(autoPost(f.action, f.fields, `Pay ${fmtOrderTotal(order)} with JazzCash`));
    }
    if (order.payment_method === 'easypaisa') {
      const f = easypaisaForm(client, order, order.wa_id);
      return void res.send(autoPost(f.action, f.fields, `Pay ${fmtOrderTotal(order)} with Easypaisa`));
    }
    if (order.payment_method === 'stripe' && order.payment_url && !order.payment_url.includes('/pay/')) return void res.redirect(order.payment_url);
  } catch (err) {
    logger.error({ err }, 'pay page failed');
  }
  res.status(400).send(page('Payment unavailable', '<h1>Online payment is unavailable</h1><p>Please reply on WhatsApp — we will help you.</p>'));
});

// JazzCash posts the result back here.
paymentsRouter.post('/payments/jazzcash/return', urlencoded({ extended: false }), async (req, res) => {
  const { ok, order } = await handleJazzcashReturn(req.body ?? {});
  const client = order ? await clientById(order.client_id) : null;
  res.send(resultPage(ok, order, client));
});

// Easypaisa: step 1 returns auth_token → we post it to Confirm.jsf; step 2 returns the final status.
paymentsRouter.all('/payments/easypaisa/return', urlencoded({ extended: false }), async (req, res) => {
  const q = { ...(req.query as Record<string, string>), ...(req.body ?? {}) };
  const orderId = String(q.o ?? '');
  if (q.auth_token) {
    return void res.send(autoPost(easypaisaConfirmUrl(), { auth_token: q.auth_token, postBackURL: `${config.PUBLIC_URL}/payments/easypaisa/return?o=${orderId}` }, 'Confirming with Easypaisa'));
  }
  if (!/^[0-9a-f-]{36}$/.test(orderId)) return void res.status(400).send(page('Error', '<h1>Invalid request</h1>'));
  const { ok, order } = await handleEasypaisaResult(orderId, q.status, q.orderRefNumber ?? q.transactionRefNumber);
  const client = order ? await clientById(order.client_id) : null;
  res.send(resultPage(ok, order, client));
});
