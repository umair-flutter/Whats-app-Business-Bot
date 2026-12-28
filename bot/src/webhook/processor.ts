import { exec, one } from '../db.js';
import { logger } from '../logger.js';
import { handleInbound } from '../bot/machine.js';
import { t } from '../bot/i18n.js';
import { transcribe } from '../services/ai.js';
import { publish } from '../services/realtime.js';
import { clientByPhoneNumberId, insertMessage, pushSession, sessionFor, upsertCustomer } from '../services/repo.js';
import { send } from '../services/outbound.js';
import type { Client, Inbound } from '../types.js';
import { downloadMedia, markReadAndTyping } from '../whatsapp/cloudApi.js';
import { parseWebhook, type StatusUpdate } from '../whatsapp/parse.js';

/**
 * Per-customer serial queue: messages from the same phone are processed one at a time, in order,
 * so a fast double-tap can't race the state machine. Different customers run in parallel.
 * (Single instance. For several instances, move this to a Redis/BullMQ queue keyed by phone.)
 */
const chains = new Map<string, Promise<void>>();
function enqueue(key: string, job: () => Promise<void>) {
  const prev = chains.get(key) ?? Promise.resolve();
  const next = prev
    .then(job)
    .catch((err) => logger.error({ err, key }, 'message processing failed'))
    .finally(() => {
      if (chains.get(key) === next) chains.delete(key);
    });
  chains.set(key, next);
  return next;
}

export async function processWebhook(body: unknown): Promise<void> {
  const changes = parseWebhook(body);
  const jobs: Promise<void>[] = [];
  for (const ch of changes) {
    const client = await clientByPhoneNumberId(ch.phoneNumberId);
    if (!client) {
      logger.warn({ phoneNumberId: ch.phoneNumberId }, 'webhook for unknown phone_number_id — add it to clients');
      continue;
    }
    for (const s of ch.statuses) jobs.push(applyStatus(client, s));
    for (const m of ch.messages) jobs.push(enqueue(`${client.id}:${m.from}`, () => processMessage(client, m)));
  }
  await Promise.all(jobs);
}

async function processMessage(client: Client, msg: Inbound) {
  // Ignore stale deliveries (Meta can redeliver for up to days after an outage).
  if (Date.now() - msg.timestamp > 2 * 24 * 3600 * 1000) return;

  const customer = await upsertCustomer(client.id, msg.from, msg.profileName);
  const session = await sessionFor(client.id, customer.id);
  const prevLastMessageAt = new Date(session.last_message_at);

  // Voice note → transcribe, then treat as text (very common in Pakistan / Gulf markets).
  const isVoice = msg.type === 'audio';
  if (isVoice && msg.mediaId && client.features.voice_notes !== false) {
    try {
      const media = await downloadMedia(client, msg.mediaId);
      const text = await transcribe(media.data, media.mime);
      if (text) msg = { ...msg, type: 'text', text };
    } catch (err) {
      logger.warn({ err }, 'voice note download failed');
    }
  }

  const body =
    msg.type === 'location'
      ? `📍 ${msg.location?.name ?? ''} ${msg.location?.address ?? ''} (${msg.location?.latitude}, ${msg.location?.longitude})`.trim()
      : isVoice
        ? msg.type === 'text' ? `🎙️ ${msg.text}` : '🎙️ Voice note'
        : msg.type === 'image'
          ? `🖼️ ${msg.text ?? 'Image'}`
          : msg.text ?? `[${(msg.raw as any)?.type ?? 'message'}]`;

  // Idempotency: a duplicate webhook (same wamid) inserts nothing → stop here.
  const stored = await insertMessage({
    client_id: client.id,
    session_id: session.id,
    customer_id: customer.id,
    direction: 'in',
    sender: 'customer',
    type: msg.type,
    body,
    payload: msg.raw,
    wa_message_id: msg.waMessageId,
    status: 'received',
  });
  if (!stored) {
    logger.debug({ wamid: msg.waMessageId }, 'duplicate webhook ignored');
    return;
  }
  await exec(`update customers set last_inbound_at=now(), name=coalesce(name, $2) where id=$1`, [customer.id, msg.profileName ?? null]);
  customer.last_inbound_at = new Date().toISOString();
  await pushSession(client.id, session.id);

  if (!session.bot_enabled) return; // staff is handling this chat — the inbox shows the new message
  markReadAndTyping(client, msg.waMessageId);

  if (isVoice && msg.type === 'audio') {
    const lang = customer.language ?? client.default_language;
    await send({ client, customerId: customer.id, sessionId: session.id, waId: customer.wa_id }, { kind: 'text', text: t(lang, 'voice_failed') });
    return;
  }
  await handleInbound(client, customer, session, msg, prevLastMessageAt);
}

async function applyStatus(client: Client, s: StatusUpdate) {
  // Never downgrade (read → delivered can arrive out of order).
  const rank = { sent: 1, delivered: 2, read: 3, failed: 4 } as const;
  const row = await one(
    `update messages set status=$2, error=coalesce($3, error)
      where wa_message_id=$1 and client_id=$4 and
        (case status when 'sent' then 1 when 'delivered' then 2 when 'read' then 3 when 'failed' then 4 else 0 end) < $5
      returning id, session_id, status, error`,
    [s.waMessageId, s.status, s.error ?? null, client.id, rank[s.status] ?? 0],
  );
  if (row) publish(client.id, 'message_status', row);
  // Broadcast delivery tracking
  if (s.status === 'failed') {
    await exec(`update broadcast_recipients set status='failed', error=$2 where wa_message_id=$1`, [s.waMessageId, s.error ?? 'failed']);
  }
}
