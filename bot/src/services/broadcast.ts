import { exec, many, one } from '../db.js';
import { logger } from '../logger.js';
import type { Client } from '../types.js';
import { sendMessage } from '../whatsapp/cloudApi.js';
import { publish } from './realtime.js';
import { clientById, insertMessage, sessionFor } from './repo.js';

export interface Audience {
  tags?: string[];
  ordered_within_days?: number | null;
  not_ordered_within_days?: number | null;
  language?: 'en' | 'ur' | 'ar' | null;
}

/** Build the audience SQL. Opted-out customers are ALWAYS excluded. */
export function audienceQuery(clientId: string, a: Audience) {
  const where = ['c.client_id = $1', 'c.opted_out = false'];
  const params: unknown[] = [clientId];
  if (a.tags?.length) {
    params.push(a.tags);
    where.push(`c.tags && $${params.length}::text[]`);
  }
  if (a.language) {
    params.push(a.language);
    where.push(`c.language = $${params.length}`);
  }
  if (a.ordered_within_days) {
    params.push(a.ordered_within_days);
    where.push(`exists (select 1 from orders o where o.customer_id=c.id and o.created_at > now() - make_interval(days => $${params.length}))`);
  }
  if (a.not_ordered_within_days) {
    params.push(a.not_ordered_within_days);
    where.push(`not exists (select 1 from orders o where o.customer_id=c.id and o.created_at > now() - make_interval(days => $${params.length}))`);
  }
  return { sql: `select c.id from customers c where ${where.join(' and ')}`, params };
}

export async function countAudience(clientId: string, a: Audience) {
  const q = audienceQuery(clientId, a);
  const r = await one<{ n: number }>(`select count(*)::int as n from (${q.sql}) x`, q.params);
  return r?.n ?? 0;
}

/** Materialise recipients and mark the broadcast ready to send. */
export async function launchBroadcast(broadcastId: string, clientId: string) {
  const b = await one(`select * from broadcasts where id=$1 and client_id=$2`, [broadcastId, clientId]);
  if (!b) throw new Error('Broadcast not found');
  const q = audienceQuery(clientId, b.audience);
  await exec(
    `insert into broadcast_recipients (broadcast_id, customer_id)
     select $${q.params.length + 1}, id from (${q.sql}) x on conflict do nothing`,
    [...q.params, broadcastId],
  );
  const total = await one<{ n: number }>(`select count(*)::int as n from broadcast_recipients where broadcast_id=$1`, [broadcastId]);
  const status = b.scheduled_at && new Date(b.scheduled_at) > new Date() ? 'scheduled' : 'sending';
  return one(`update broadcasts set total=$2, status=$3 where id=$1 returning *`, [broadcastId, total?.n ?? 0, status]);
}

/** Scheduler tick: send the next batch (~20 msgs/s keeps well under Cloud API throughput limits). */
export async function processBroadcasts(batch = 40) {
  await exec(`update broadcasts set status='sending' where status='scheduled' and scheduled_at <= now()`);
  const active = await many(`select * from broadcasts where status='sending' order by created_at limit 3`);
  for (const b of active) {
    const client = await clientById(b.client_id);
    if (!client) continue;
    const recips = await many(
      `select r.customer_id, c.wa_id, c.name, c.opted_out from broadcast_recipients r join customers c on c.id=r.customer_id
       where r.broadcast_id=$1 and r.status='pending' limit $2`,
      [b.id, batch],
    );
    if (!recips.length) {
      const done = await one(`update broadcasts set status='done' where id=$1 returning *`, [b.id]);
      publish(b.client_id, 'broadcast', done);
      continue;
    }
    for (const r of recips) await sendOne(client, b, r);
    const fresh = await one(
      `update broadcasts set
         sent = (select count(*) from broadcast_recipients where broadcast_id=$1 and status='sent'),
         failed = (select count(*) from broadcast_recipients where broadcast_id=$1 and status in ('failed','skipped'))
       where id=$1 returning *`,
      [b.id],
    );
    publish(b.client_id, 'broadcast', fresh);
  }
}

async function sendOne(client: Client, b: any, r: any) {
  if (r.opted_out) {
    await exec(`update broadcast_recipients set status='skipped', error='opted out' where broadcast_id=$1 and customer_id=$2`, [b.id, r.customer_id]);
    return;
  }
  const params = (b.params as string[]).map((p) => p.replace(/\{\{\s*name\s*\}\}/gi, r.name?.split(' ')[0] || 'there'));
  const m = { kind: 'template' as const, name: b.template_name, language: b.template_language, params };
  try {
    const wamid = await sendMessage(client, r.wa_id, m);
    await exec(`update broadcast_recipients set status='sent', wa_message_id=$3, sent_at=now() where broadcast_id=$1 and customer_id=$2`, [b.id, r.customer_id, wamid]);
    const session = await sessionFor(client.id, r.customer_id);
    await insertMessage({
      client_id: client.id, session_id: session.id, customer_id: r.customer_id, direction: 'out', sender: 'system',
      type: 'template', body: `📣 ${b.name}: template "${b.template_name}" (${params.join(', ')})`, payload: m, wa_message_id: wamid,
      status: wamid.startsWith('sim.') ? 'simulated' : 'sent',
    });
  } catch (err) {
    logger.warn({ err, broadcast: b.id }, 'broadcast send failed');
    await exec(`update broadcast_recipients set status='failed', error=$3 where broadcast_id=$1 and customer_id=$2`, [
      b.id, r.customer_id, err instanceof Error ? err.message.slice(0, 300) : 'failed',
    ]);
  }
}
