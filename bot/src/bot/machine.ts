import { config } from '../config.js';
import { exec, one } from '../db.js';
import { answer } from '../services/ai.js';
import { notifyStaff } from '../services/notify.js';
import { recentHistory } from '../services/repo.js';
import type { Client, Customer, Inbound, Lang, Session } from '../types.js';
import * as B from './bookingFlow.js';
import { BOOKING_STATES, Ctx, ORDER_STATES, STATES } from './context.js';
import { detectLanguage, keywordIntent } from './i18n.js';
import { askLanguage, showMenu, startHandoff } from './menu.js';
import * as O from './orderFlow.js';

/**
 * The conversation brain. Order of precedence:
 *  1. compliance keywords (STOP/START) — always honoured
 *  2. staff takeover — bot stays silent
 *  3. session timeout → resume prompt / reset
 *  4. interactive replies (button/list ids carry their own intent, so stale taps still work)
 *  5. global keywords (menu, agent, cart, pay, track, cancel)
 *  6. step-specific free text (quantity, address, name…)
 *  7. AI fallback (answers + natural-language ordering)
 */
export async function handleInbound(client: Client, customer: Customer, session: Session, msg: Inbound, prevLastMessageAt: Date) {
  // Language: explicit choice wins, otherwise detect once from the first text.
  let lang: Lang = customer.language ?? client.default_language;
  if (!customer.language && msg.text && msg.type === 'text') {
    const detected = detectLanguage(msg.text);
    if (detected && detected !== 'en') {
      lang = detected;
      await exec('update customers set language=$2 where id=$1', [customer.id, detected]);
      customer.language = detected;
    }
  }
  const ctx = new Ctx(client, customer, session, lang);
  const text = (msg.text ?? '').trim();
  const kw = msg.type === 'text' ? keywordIntent(text) : null;

  // 1. Opt-out / opt-in (WhatsApp policy: always honour STOP)
  if (kw === 'stop') {
    await exec('update customers set opted_out=true, opted_out_at=now() where id=$1', [customer.id]);
    return ctx.text(ctx.t('opted_out'));
  }
  if (kw === 'start' && customer.opted_out) {
    await exec('update customers set opted_out=false, opted_out_at=null where id=$1', [customer.id]);
    await ctx.text(ctx.t('opted_in'));
    return showMenu(ctx, false);
  }

  // 2. A human has taken over this chat.
  if (!session.bot_enabled) return;

  // 3. Customer went quiet and came back.
  const gapMin = (Date.now() - prevLastMessageAt.getTime()) / 60000;
  if (session.state !== STATES.START && gapMin > config.SESSION_EXPIRE_HOURS * 60) {
    await ctx.go(STATES.START, { cart: [], orderNonce: undefined, bookingNonce: undefined, resumeState: undefined });
  } else if (
    msg.type === 'text' &&
    !kw &&
    gapMin > config.SESSION_RESUME_MINUTES &&
    [...ORDER_STATES, ...BOOKING_STATES].includes(session.state)
  ) {
    const inOrder = ORDER_STATES.includes(session.state);
    await ctx.go(STATES.RESUME, { resumeState: session.state });
    return ctx.reply({
      kind: 'buttons',
      text: ctx.t('resume_q', { what: ctx.t(inOrder ? 'what_order' : 'what_booking') }),
      buttons: [
        { id: 'resume:continue', title: ctx.t('btn_continue') },
        { id: 'resume:restart', title: ctx.t('btn_restart') },
      ],
    });
  }

  // 4. Button / list replies
  if (msg.type === 'reply' && msg.replyId) return handleReply(ctx, msg.replyId);

  // Location pin
  if (msg.type === 'location' && msg.location) {
    if (session.state === STATES.ASK_ADDRESS || (ctx.data.cart?.length && ORDER_STATES.includes(session.state))) {
      await ctx.go(STATES.ASK_ADDRESS, { fulfilment: 'delivery' });
      return O.setAddress(ctx, null, msg.location);
    }
    return ctx.text('📍 ✅');
  }

  if (!text) return ctx.text(ctx.t('unsupported_media'));

  // 5. Global keywords
  switch (kw) {
    case 'menu':
    case 'start':
      return showMenu(ctx, true);
    case 'human':
      return startHandoff(ctx, 'Customer asked for a person');
    case 'cancel':
      await ctx.text(ctx.t('order_cancelled_flow'));
      return showMenu(ctx, false);
    case 'cart':
      return O.showCart(ctx);
    case 'pay':
      return O.resendPayment(ctx);
    case 'track':
      return O.trackOrders(ctx);
  }

  // 6. Step-specific text input
  switch (session.state) {
    case STATES.START:
      // First contact (or after expiry): greet with the menu. If they asked a real question, answer it too.
      await showMenu(ctx, true);
      if (text.length > 12 && !/^(hi|hello|salam|assalam|hey)\b/i.test(text)) return aiFallback(ctx, text);
      return;
    case STATES.PICK_QTY: {
      const n = parseInt(text.replace(/[^\d٠-٩۰-۹]/g, '').replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0)), 10);
      if (Number.isFinite(n)) return O.addToCart(ctx, n);
      break;
    }
    case STATES.ASK_ADDRESS:
      if (text.length >= 8) return O.setAddress(ctx, text);
      return ctx.text(ctx.t('bad_address'));
    case STATES.ASK_BOOKING_NAME:
      return B.setBookingName(ctx, text);
    case STATES.TRACK_REF:
      await ctx.go(STATES.MAIN_MENU);
      return O.trackOrders(ctx, text);
    case STATES.FEEDBACK_TEXT: {
      const orderId = ctx.data.feedbackOrderId;
      if (orderId) await exec(`update orders set feedback=left($2, 1000) where id=$1 and customer_id=$3`, [orderId, text, customer.id]);
      await ctx.go(STATES.MAIN_MENU, { feedbackOrderId: undefined });
      await ctx.text(ctx.t('feedback_thanks'));
      notifyStaff(client, `💬 Feedback from ${customer.name ?? '+' + customer.wa_id}`, [text], `${config.INBOX_URL}/?chat=${session.id}`);
      return;
    }
  }

  // 7. AI
  return aiFallback(ctx, text);
}

async function aiFallback(ctx: Ctx, text: string) {
  const history = await recentHistory(ctx.session.id, 10);
  const r = await answer(ctx.client, ctx.lang, history.slice(0, -1), text, ctx.session.id);
  if (!r || !r.reply) {
    return ctx.reply({
      kind: 'buttons',
      text: ctx.t(r === null && ctx.client.ai_engine !== 'off' ? 'ai_unavailable' : 'not_understood'),
      buttons: [
        { id: 'menu:staff', title: ctx.t('m_staff').slice(0, 20) },
        { id: 'menu:main', title: ctx.t('btn_menu') },
      ],
    });
  }
  switch (r.intent) {
    case 'human':
      await ctx.text(r.reply);
      return startHandoff(ctx, `AI escalation: "${text.slice(0, 120)}"`);
    case 'order':
      if (r.items.length && ctx.client.features.ordering !== false) {
        for (const i of r.items.slice(0, 10)) await O.addToCart(ctx, i.qty, i.product_id, true);
        return O.showCart(ctx, r.reply);
      }
      break;
    case 'book':
      if (ctx.client.features.booking !== false) {
        await ctx.text(r.reply);
        return B.startBooking(ctx);
      }
      break;
    case 'track':
      await ctx.text(r.reply);
      return O.trackOrders(ctx);
    case 'menu':
      return showMenu(ctx, false);
  }
  if (!r.confident) {
    return ctx.reply({
      kind: 'buttons',
      text: r.reply,
      buttons: [
        { id: 'menu:staff', title: ctx.t('m_staff').slice(0, 20) },
        { id: 'menu:main', title: ctx.t('btn_menu') },
      ],
    });
  }
  // Keep the customer's place in a flow: after answering, re-offer the current step via a menu button.
  if (ctx.data.cart?.length && ORDER_STATES.includes(ctx.session.state)) {
    return ctx.reply({ kind: 'buttons', text: r.reply, buttons: [{ id: 'cart:view', title: ctx.t('btn_view_cart') }, { id: 'menu:main', title: ctx.t('btn_menu') }] });
  }
  return ctx.text(r.reply);
}

async function handleReply(ctx: Ctx, id: string) {
  const [kind, a = '', ...rest] = id.split(':');
  const b = rest.join(':');
  switch (kind) {
    case 'menu':
      switch (a) {
        case 'order':
          return O.showCategories(ctx);
        case 'reorder':
          return O.reorder(ctx);
        case 'book':
          return B.startBooking(ctx);
        case 'mybookings':
          return B.myBookings(ctx);
        case 'track':
          return O.trackOrders(ctx);
        case 'ask':
          await ctx.go(STATES.ASK_AI);
          return ctx.text(ctx.t('ask_prompt'));
        case 'staff':
          return startHandoff(ctx, 'Customer tapped "Talk to staff"');
        case 'lang':
          return askLanguage(ctx);
        default:
          return showMenu(ctx, false);
      }
    case 'lang': {
      const l = (['en', 'ur', 'ar'] as const).find((x) => x === a) ?? 'en';
      await exec('update customers set language=$2 where id=$1', [ctx.customer.id, l]);
      ctx.lang = l;
      await ctx.text(ctx.t('lang_set'));
      return showMenu(ctx, false);
    }
    case 'cat':
      return O.showProducts(ctx, [a, b].filter(Boolean).join(':'), 0);
    case 'catp':
      return O.showProducts(ctx, b, Number(a) || 0);
    case 'prod':
      return O.pickProduct(ctx, a);
    case 'qty':
      return O.addToCart(ctx, Number(a));
    case 'cart':
      if (a === 'checkout') return O.checkout(ctx);
      if (a === 'add') return O.showCategories(ctx);
      if (a === 'clear') return O.clearCart(ctx);
      return O.showCart(ctx);
    case 'ful':
      return O.chooseFulfilment(ctx, a === 'pickup' ? 'pickup' : 'delivery');
    case 'addr':
      if (a === 'last' && ctx.customer.last_address) return O.setAddress(ctx, ctx.customer.last_address);
      return O.askAddress(ctx);
    case 'pay':
      if (a === 'resend') return O.resendPayment(ctx);
      return O.showSummary(ctx, a as any);
    case 'ord':
      if (a === 'confirm') return O.confirmOrder(ctx, b);
      await ctx.go(STATES.CART, { orderNonce: undefined });
      await ctx.text(ctx.t('order_cancelled_flow'));
      return showMenu(ctx, false);
    case 'svc':
      return B.pickService(ctx, a);
    case 'date':
      return B.showSlots(ctx, a, 0);
    case 'slotp':
      return B.showSlots(ctx, b, Number(a) || 0);
    case 'slot':
      return B.pickSlot(ctx, [a, b].filter(Boolean).join(':'));
    case 'book':
      return B.showDates(ctx);
    case 'bname':
      return B.setBookingName(ctx, ctx.customer.name ?? '');
    case 'bk':
      if (a === 'confirm') return B.confirmBooking(ctx, b);
      return B.showDates(ctx);
    case 'mybk':
      return B.manageBooking(ctx, a);
    case 'bkx':
      if (a === 'cancel') return B.cancelBooking(ctx, b);
      return B.startReschedule(ctx, b);
    case 'resume': {
      const prev = ctx.data.resumeState;
      if (a === 'continue' && prev) {
        if (ORDER_STATES.includes(prev)) return ctx.data.cart?.length ? O.showCart(ctx) : O.showCategories(ctx);
        if (BOOKING_STATES.includes(prev)) return ctx.data.date ? B.showSlots(ctx, ctx.data.date) : B.showDates(ctx);
      }
      if (ctx.data.cart?.length) {
        await ctx.text(ctx.t('resume_cart', { n: ctx.data.cart.reduce((x, i) => x + i.qty, 0) }));
      }
      return showMenu(ctx, false);
    }
    case 'fb': {
      // fb:<orderId>:<rating>
      const rating = Number(b);
      const o = await one(`update orders set rating=$2 where id=$1 and customer_id=$3 returning order_number`, [a, rating, ctx.customer.id]);
      if (rating <= 2 && o) {
        await ctx.go(STATES.FEEDBACK_TEXT, { feedbackOrderId: a });
        notifyStaff(ctx.client, `⚠️ Unhappy customer — order #${o.order_number}`, [`${ctx.customer.name ?? ''} (+${ctx.customer.wa_id}) rated ${rating}/5`], `${config.INBOX_URL}/?chat=${ctx.session.id}`);
        return ctx.text(ctx.t('feedback_sorry'));
      }
      return ctx.text(ctx.t('feedback_thanks'));
    }
    case 'ok':
      return ctx.text('👍');
    default:
      return showMenu(ctx, false);
  }
}
