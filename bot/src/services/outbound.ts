import { config } from '../config.js';
import { logger } from '../logger.js';
import type { Client, Outbound } from '../types.js';
import { outboundToText, sendMessage, WhatsAppError } from '../whatsapp/cloudApi.js';
import { insertMessage, pushSession } from './repo.js';

export interface Target {
  client: Client;
  customerId: string;
  sessionId: string;
  waId: string;
}

interface SendOpts {
  sender?: 'bot' | 'staff' | 'system';
  staffId?: string | null;
  throwOnError?: boolean;
}

/** Send through the Cloud API and store the message so the inbox shows it (even in dry-run). */
export async function send(target: Target, m: Outbound, opts: SendOpts = {}) {
  const body = outboundToText(m);
  let waId: string | null = null;
  let status = 'sent';
  let error: string | null = null;
  try {
    waId = await sendMessage(target.client, target.waId, m);
    if (waId.startsWith('sim.')) status = 'simulated';
  } catch (e) {
    status = 'failed';
    error = e instanceof Error ? e.message : String(e);
    logger.warn({ err: e, to: target.waId, kind: m.kind }, 'WhatsApp send failed');
  }
  const row = await insertMessage({
    client_id: target.client.id,
    session_id: target.sessionId,
    customer_id: target.customerId,
    direction: 'out',
    sender: opts.sender ?? 'bot',
    staff_id: opts.staffId ?? null,
    type: m.kind === 'text' ? 'text' : m.kind === 'template' ? 'template' : m.kind === 'image' ? 'image' : 'interactive',
    body,
    payload: m,
    wa_message_id: waId,
    status,
    error,
  });
  await pushSession(target.client.id, target.sessionId);
  if (status === 'failed' && opts.throwOnError) throw new WhatsAppError(error ?? 'send failed', 502);
  return row;
}

/** True when a free-form (non-template) message is allowed: customer wrote within the last 24h. */
export function inServiceWindow(lastInboundAt: string | Date | null | undefined): boolean {
  if (config.WA_DRY_RUN) return true;
  if (!lastInboundAt) return false;
  return Date.now() - new Date(lastInboundAt).getTime() < 24 * 3600 * 1000 - 60_000;
}
