import { exec } from '../db.js';
import { send, type Target } from '../services/outbound.js';
import { pushSession, saveSession } from '../services/repo.js';
import type { Client, Customer, Lang, Outbound, Session, SessionData } from '../types.js';
import { t, type StringKey } from './i18n.js';

export const STATES = {
  START: 'START',
  MAIN_MENU: 'MAIN_MENU',
  BROWSE_CATALOG: 'BROWSE_CATALOG',
  PICK_QTY: 'PICK_QTY',
  CART: 'CART',
  PICK_FULFILMENT: 'PICK_FULFILMENT',
  ASK_ADDRESS: 'ASK_ADDRESS',
  PICK_PAYMENT: 'PICK_PAYMENT',
  CONFIRM_ORDER: 'CONFIRM_ORDER',
  PICK_SERVICE: 'PICK_SERVICE',
  PICK_DATE: 'PICK_DATE',
  PICK_SLOT: 'PICK_SLOT',
  ASK_BOOKING_NAME: 'ASK_BOOKING_NAME',
  CONFIRM_BOOKING: 'CONFIRM_BOOKING',
  ASK_AI: 'ASK_AI',
  TRACK_REF: 'TRACK_REF',
  FEEDBACK_TEXT: 'FEEDBACK_TEXT',
  RESUME: 'RESUME',
} as const;
export type State = (typeof STATES)[keyof typeof STATES];

export const ORDER_STATES: string[] = [STATES.BROWSE_CATALOG, STATES.PICK_QTY, STATES.CART, STATES.PICK_FULFILMENT, STATES.ASK_ADDRESS, STATES.PICK_PAYMENT, STATES.CONFIRM_ORDER];
export const BOOKING_STATES: string[] = [STATES.PICK_SERVICE, STATES.PICK_DATE, STATES.PICK_SLOT, STATES.ASK_BOOKING_NAME, STATES.CONFIRM_BOOKING];

/** Everything a flow handler needs: tenant, customer, session and reply helpers. */
export class Ctx {
  readonly target: Target;
  constructor(
    public client: Client,
    public customer: Customer,
    public session: Session,
    public lang: Lang,
  ) {
    this.target = { client, customerId: customer.id, sessionId: session.id, waId: customer.wa_id };
  }

  t(key: StringKey, vars?: Record<string, string | number>) {
    return t(this.lang, key, vars);
  }

  get data(): SessionData {
    return this.session.data;
  }

  async reply(m: Outbound) {
    await send(this.target, m, { sender: 'bot' });
  }

  async text(text: string) {
    await this.reply({ kind: 'text', text });
  }

  /** Move to a state and merge data. Persisted immediately so a crash never loses the step. */
  async go(state: State, patch: Partial<SessionData> = {}) {
    this.session.state = state;
    this.session.data = { ...this.session.data, ...patch };
    for (const k of Object.keys(this.session.data) as (keyof SessionData)[]) {
      if (this.session.data[k] === undefined) delete this.session.data[k];
    }
    await saveSession(this.session);
  }

  async handoff(reason: string) {
    await exec(
      `update sessions set bot_enabled=false, needs_human=true, handoff_reason=$2, handoff_at=now(), status='open' where id=$1`,
      [this.session.id, reason],
    );
    this.session.bot_enabled = false;
    await pushSession(this.client.id, this.session.id);
  }
}
