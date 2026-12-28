import { config } from '../config.js';
import { logger } from '../logger.js';
import type { Client, Outbound } from '../types.js';

const GRAPH = 'https://graph.facebook.com';

export class WhatsAppError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: number,
    public details?: unknown,
  ) {
    super(message);
  }
  /** 131047 = re-engagement required (outside the 24h window) */
  get outsideWindow() {
    return this.code === 131047;
  }
}

const cut = (s: string | undefined, n: number) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s ?? '');

/** Build the Cloud API JSON body for an outbound message, enforcing Meta's length limits. */
export function toApiPayload(to: string, m: Outbound): Record<string, unknown> {
  const base = { messaging_product: 'whatsapp', recipient_type: 'individual', to };
  const header = (h?: string) => (h ? { header: { type: 'text', text: cut(h, 60) } } : {});
  const footer = (f?: string) => (f ? { footer: { text: cut(f, 60) } } : {});
  switch (m.kind) {
    case 'text':
      return { ...base, type: 'text', text: { body: cut(m.text, 4096), preview_url: !!m.previewUrl } };
    case 'buttons':
      return {
        ...base,
        type: 'interactive',
        interactive: {
          type: 'button',
          ...header(m.header),
          body: { text: cut(m.text, 1024) },
          ...footer(m.footer),
          action: {
            buttons: m.buttons.slice(0, 3).map((b) => ({ type: 'reply', reply: { id: cut(b.id, 256), title: cut(b.title, 20) } })),
          },
        },
      };
    case 'list': {
      // Meta allows max 10 rows in total across sections.
      let budget = 10;
      const sections = m.sections
        .map((s) => {
          const rows = s.rows.slice(0, Math.max(0, budget));
          budget -= rows.length;
          return {
            title: cut(s.title, 24),
            rows: rows.map((r) => ({
              id: cut(r.id, 200),
              title: cut(r.title, 24),
              ...(r.description ? { description: cut(r.description, 72) } : {}),
            })),
          };
        })
        .filter((s) => s.rows.length);
      return {
        ...base,
        type: 'interactive',
        interactive: {
          type: 'list',
          ...header(m.header),
          body: { text: cut(m.text, 4096) },
          ...footer(m.footer),
          action: { button: cut(m.button, 20), sections },
        },
      };
    }
    case 'image':
      return { ...base, type: 'image', image: { link: m.url, ...(m.caption ? { caption: cut(m.caption, 1024) } : {}) } };
    case 'cta_url':
      return {
        ...base,
        type: 'interactive',
        interactive: {
          type: 'cta_url',
          body: { text: cut(m.text, 1024) },
          ...footer(m.footer),
          action: { name: 'cta_url', parameters: { display_text: cut(m.buttonText, 20), url: m.url } },
        },
      };
    case 'location_request':
      return {
        ...base,
        type: 'interactive',
        interactive: { type: 'location_request_message', body: { text: cut(m.text, 1024) }, action: { name: 'send_location' } },
      };
    case 'template':
      return {
        ...base,
        type: 'template',
        template: {
          name: m.name,
          language: { code: m.language },
          ...(m.params.length
            ? { components: [{ type: 'body', parameters: m.params.map((text) => ({ type: 'text', text: cut(text, 1024) })) }] }
            : {}),
        },
      };
  }
}

/** Plain-text rendering of an outbound message (inbox previews, logs, AI history). */
export function outboundToText(m: Outbound): string {
  switch (m.kind) {
    case 'text':
      return m.text;
    case 'buttons':
      return `${m.text}\n${m.buttons.map((b) => `[${b.title}]`).join(' ')}`;
    case 'list':
      return `${m.text}\n[${m.button}]`;
    case 'image':
      return m.caption ? `🖼️ ${m.caption}` : '🖼️ Image';
    case 'cta_url':
      return `${m.text}\n🔗 ${m.buttonText}: ${m.url}`;
    case 'location_request':
      return `${m.text}\n📍 [Send location]`;
    case 'template':
      return `📄 Template "${m.name}" (${m.params.join(', ')})`;
  }
}

function tokenFor(client: Pick<Client, 'access_token'>) {
  const t = client.access_token || config.WA_ACCESS_TOKEN;
  if (!t) throw new WhatsAppError('No WhatsApp access token configured for this client', 500);
  return t;
}

async function graph(client: Pick<Client, 'access_token'>, path: string, init: RequestInit = {}, attempt = 0): Promise<any> {
  const res = await fetch(`${GRAPH}/${config.WA_API_VERSION}/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${tokenFor(client)}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(15000),
  });
  const body: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = body?.error ?? {};
    // Retry throttling (130429 / 80007 / 4) and 5xx with exponential backoff.
    const retryable = res.status >= 500 || [4, 80007, 130429, 131056].includes(err.code);
    if (retryable && attempt < 3) {
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt + Math.random() * 250));
      return graph(client, path, init, attempt + 1);
    }
    throw new WhatsAppError(err.error_data?.details || err.message || `Graph API ${res.status}`, res.status, err.code, err);
  }
  return body;
}

/** Send a message. Returns the WhatsApp message id ("wamid…"). In dry-run mode returns a fake id. */
export async function sendMessage(client: Client, to: string, m: Outbound): Promise<string> {
  const payload = toApiPayload(to, m);
  if (config.WA_DRY_RUN || !client.phone_number_id || client.phone_number_id.startsWith('DEMO')) {
    logger.debug({ to, kind: m.kind }, '[dry-run] outbound WhatsApp message');
    return `sim.${Date.now()}.${Math.random().toString(36).slice(2, 10)}`;
  }
  const r = await graph(client, `${client.phone_number_id}/messages`, { method: 'POST', body: JSON.stringify(payload) });
  return r.messages?.[0]?.id as string;
}

/** Blue ticks + "typing…" indicator while the bot thinks (best effort). */
export async function markReadAndTyping(client: Client, waMessageId: string): Promise<void> {
  if (config.WA_DRY_RUN || !client.phone_number_id || waMessageId.startsWith('sim.')) return;
  try {
    await graph(client, `${client.phone_number_id}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        status: 'read',
        message_id: waMessageId,
        typing_indicator: { type: 'text' },
      }),
    });
  } catch (err) {
    logger.debug({ err }, 'mark read failed');
  }
}

/** Download inbound media (voice note, image). */
export async function downloadMedia(client: Client, mediaId: string): Promise<{ data: Buffer; mime: string }> {
  const meta = await graph(client, mediaId);
  const res = await fetch(meta.url, {
    headers: { Authorization: `Bearer ${tokenFor(client)}` },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new WhatsAppError(`Media download failed: ${res.status}`, res.status);
  return { data: Buffer.from(await res.arrayBuffer()), mime: meta.mime_type ?? 'application/octet-stream' };
}

/** Fetch approved message templates of the WhatsApp Business Account. */
export async function listTemplates(client: Client): Promise<any[]> {
  if (!client.waba_id) throw new WhatsAppError('waba_id is not set for this client', 400);
  const out: any[] = [];
  let path = `${client.waba_id}/message_templates?limit=100&fields=name,language,status,category,components`;
  for (let i = 0; i < 10 && path; i++) {
    const r = await graph(client, path);
    out.push(...(r.data ?? []));
    const next: string | undefined = r.paging?.next;
    path = next ? next.split(`/${config.WA_API_VERSION}/`)[1] ?? '' : '';
  }
  return out;
}
