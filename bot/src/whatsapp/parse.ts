import type { Inbound } from '../types.js';

export interface StatusUpdate {
  waMessageId: string;
  status: 'sent' | 'delivered' | 'read' | 'failed';
  recipient: string;
  timestamp: number;
  error?: string;
}

export interface ParsedChange {
  phoneNumberId: string;
  messages: Inbound[];
  statuses: StatusUpdate[];
}

/** Flatten Meta's webhook envelope (entry[] → changes[] → value) into simple objects. */
export function parseWebhook(body: any): ParsedChange[] {
  const out: ParsedChange[] = [];
  if (body?.object !== 'whatsapp_business_account') return out;
  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== 'messages') continue;
      const v = change.value ?? {};
      const phoneNumberId: string = v.metadata?.phone_number_id;
      if (!phoneNumberId) continue;
      const names = new Map<string, string>();
      for (const c of v.contacts ?? []) names.set(c.wa_id, c.profile?.name);

      const messages: Inbound[] = (v.messages ?? []).map((m: any): Inbound => {
        const base = {
          waMessageId: m.id,
          from: m.from,
          profileName: names.get(m.from),
          timestamp: Number(m.timestamp) * 1000,
          raw: m,
        };
        switch (m.type) {
          case 'text':
            return { ...base, type: 'text', text: m.text?.body ?? '' };
          case 'interactive': {
            const r = m.interactive?.button_reply ?? m.interactive?.list_reply;
            if (r) return { ...base, type: 'reply', replyId: r.id, replyTitle: r.title, text: r.title };
            if (m.interactive?.type === 'nfm_reply') return { ...base, type: 'text', text: m.interactive.nfm_reply?.body ?? '' };
            return { ...base, type: 'other' };
          }
          case 'button': // quick-reply button on a template (e.g. broadcast "Order now")
            return { ...base, type: 'reply', replyId: m.button?.payload, replyTitle: m.button?.text, text: m.button?.text };
          case 'location':
            return {
              ...base,
              type: 'location',
              location: {
                latitude: m.location.latitude,
                longitude: m.location.longitude,
                name: m.location.name,
                address: m.location.address,
              },
            };
          case 'audio':
            return { ...base, type: 'audio', mediaId: m.audio?.id };
          case 'image':
            return { ...base, type: 'image', mediaId: m.image?.id, text: m.image?.caption };
          default:
            return { ...base, type: 'other', text: m[m.type]?.caption };
        }
      });

      const statuses: StatusUpdate[] = (v.statuses ?? []).map((s: any) => ({
        waMessageId: s.id,
        status: s.status,
        recipient: s.recipient_id,
        timestamp: Number(s.timestamp) * 1000,
        error: s.errors?.[0] ? `${s.errors[0].code}: ${s.errors[0].title ?? s.errors[0].message}` : undefined,
      }));

      out.push({ phoneNumberId, messages, statuses });
    }
  }
  return out;
}
