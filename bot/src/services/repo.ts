import { exec, many, one, type Queryable } from '../db.js';
import type { Client, Customer, Session, SessionData } from '../types.js';
import { publish } from './realtime.js';

// ───────────── Clients (cached; tenants change rarely) ─────────────
const cache = new Map<string, { at: number; client: Client | null }>();
const TTL = 60_000;

export async function clientByPhoneNumberId(phoneNumberId: string): Promise<Client | null> {
  const key = `p:${phoneNumberId}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.client;
  const client = await one<Client>('select * from clients where phone_number_id=$1 and is_active', [phoneNumberId]);
  cache.set(key, { at: Date.now(), client });
  return client;
}

export async function clientById(id: string): Promise<Client | null> {
  const key = `i:${id}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.client;
  const client = await one<Client>('select * from clients where id=$1', [id]);
  cache.set(key, { at: Date.now(), client });
  return client;
}

export function invalidateClient() {
  cache.clear();
}

// ───────────── Customers & sessions ─────────────
export async function upsertCustomer(clientId: string, waId: string, name?: string): Promise<Customer> {
  return (await one<Customer>(
    `insert into customers (client_id, wa_id, name) values ($1,$2,$3)
     on conflict (client_id, wa_id) do update set name = coalesce(customers.name, excluded.name)
     returning *`,
    [clientId, waId, name ?? null],
  ))!;
}

export async function sessionFor(clientId: string, customerId: string, db?: Queryable): Promise<Session> {
  return (await one<Session>(
    `insert into sessions (client_id, customer_id) values ($1,$2)
     on conflict (customer_id) do update set updated_at = sessions.updated_at
     returning *`,
    [clientId, customerId],
    db,
  ))!;
}

export async function saveSession(s: Pick<Session, 'id' | 'state' | 'data'>): Promise<void> {
  await exec('update sessions set state=$2, data=$3, updated_at=now() where id=$1', [s.id, s.state, JSON.stringify(s.data)]);
}

export async function setSessionData(sessionId: string, patch: Partial<SessionData>): Promise<void> {
  await exec(`update sessions set data = data || $2::jsonb, updated_at=now() where id=$1`, [sessionId, JSON.stringify(patch)]);
}

/** Inbox list row (session + customer) — used for realtime pushes. */
export async function inboxRow(sessionId: string) {
  return one(
    `select s.id, s.state, s.bot_enabled, s.needs_human, s.handoff_reason, s.assigned_to, s.status, s.unread_count,
            s.last_message_at, s.last_message_preview, s.data->'cart' as cart,
            c.id as customer_id, c.wa_id, c.name, c.language, c.tags, c.last_inbound_at, c.opted_out
       from sessions s join customers c on c.id = s.customer_id where s.id=$1`,
    [sessionId],
  );
}

export async function pushSession(clientId: string, sessionId: string) {
  const row = await inboxRow(sessionId);
  if (row) publish(clientId, 'session', row);
}

// ───────────── Messages ─────────────
export interface MessageInsert {
  client_id: string;
  session_id: string;
  customer_id: string;
  direction: 'in' | 'out' | 'note';
  sender: 'customer' | 'bot' | 'staff' | 'system';
  staff_id?: string | null;
  type: string;
  body: string | null;
  payload?: unknown;
  wa_message_id?: string | null;
  status: string;
  error?: string | null;
}

/** Insert a message. Returns null when the wa_message_id was already stored (duplicate webhook). */
export async function insertMessage(m: MessageInsert) {
  const row = await one(
    `insert into messages (client_id, session_id, customer_id, direction, sender, staff_id, type, body, payload, wa_message_id, status, error)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     on conflict (wa_message_id) where wa_message_id is not null do nothing
     returning *`,
    [
      m.client_id, m.session_id, m.customer_id, m.direction, m.sender, m.staff_id ?? null, m.type, m.body,
      m.payload === undefined ? null : JSON.stringify(m.payload), m.wa_message_id ?? null, m.status, m.error ?? null,
    ],
  );
  if (row) {
    if (m.direction !== 'note') {
      await exec(
        `update sessions set last_message_at=now(), last_message_preview=left($2, 140),
           unread_count = unread_count + $3, status = case when $3 > 0 then 'open' else status end
         where id=$1`,
        [m.session_id, m.body ?? '', m.direction === 'in' ? 1 : 0],
      );
    }
    publish(m.client_id, 'message', row);
  }
  return row;
}

export async function recentHistory(sessionId: string, limit = 10) {
  const rows = await many<{ direction: string; sender: string; body: string | null }>(
    `select direction, sender, body from messages where session_id=$1 and direction <> 'note' and body is not null
     order by created_at desc limit $2`,
    [sessionId, limit],
  );
  return rows.reverse();
}
