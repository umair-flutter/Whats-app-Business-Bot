import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { detectLanguage, keywordIntent, t } from './bot/i18n.js';
import { fmtMoney, isOpen, zonedToUtc } from './lib/time.js';
import { bookableDays, slotsForDay } from './services/slots.js';
import { toApiPayload } from './whatsapp/cloudApi.js';
import { parseWebhook } from './whatsapp/parse.js';
import { signToken, verifySignature, verifyToken } from './whatsapp/signature.js';

describe('webhook signature', () => {
  const secret = 'app-secret';
  const body = Buffer.from('{"hello":"world"}');
  const good = 'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex');
  it('accepts a valid X-Hub-Signature-256', () => expect(verifySignature(body, good, secret)).toBe(true));
  it('rejects tampered body / missing header', () => {
    expect(verifySignature(Buffer.from('{"hello":"evil"}'), good, secret)).toBe(false);
    expect(verifySignature(body, undefined, secret)).toBe(false);
    expect(verifySignature(body, 'sha256=abc', secret)).toBe(false);
  });
  it('signs payment-link tokens', () => {
    const tok = signToken('order-1', 's');
    expect(verifyToken('order-1', tok, 's')).toBe(true);
    expect(verifyToken('order-2', tok, 's')).toBe(false);
  });
});

describe('time & slots (Asia/Karachi, UTC+5)', () => {
  const client = {
    timezone: 'Asia/Karachi',
    business_hours: { mon: [['10:00', '12:00']] as [string, string][] },
    booking_config: { slot_minutes: 30, capacity: 2, days_ahead: 7, min_notice_minutes: 0, hours: null },
  };
  it('converts wall-clock time to UTC', () => {
    expect(zonedToUtc('2026-12-07', '10:00', 'Asia/Karachi').toISOString()).toBe('2026-12-07T05:00:00.000Z');
  });
  it('generates slots and subtracts capacity', () => {
    const now = new Date('2026-12-06T00:00:00Z');
    const day = '2026-12-07'; // Monday
    expect(slotsForDay(client, day, [], undefined, now).map((s) => s.start.toISOString())).toEqual([
      '2026-12-07T05:00:00.000Z', '2026-12-07T05:30:00.000Z', '2026-12-07T06:00:00.000Z', '2026-12-07T06:30:00.000Z',
    ]);
    const full = [0, 1].map(() => ({ starts_at: new Date('2026-12-07T05:00:00Z'), ends_at: new Date('2026-12-07T05:30:00Z') }));
    const s = slotsForDay(client, day, full, undefined, now);
    expect(s[0]!.start.toISOString()).toBe('2026-12-07T05:30:00.000Z');
    // a 60-min service needs two grid slots
    expect(slotsForDay(client, day, [], 60, now)).toHaveLength(3);
  });
  it('only lists open days', () => {
    expect(bookableDays(client, new Date('2026-12-06T00:00:00Z'))).toEqual(['2026-12-07']);
  });
  it('knows opening hours incl. past midnight', () => {
    const h = { sat: [['18:00', '02:00']] as [string, string][] };
    expect(isOpen(h, 'UTC', new Date('2026-12-05T19:00:00Z'))).toBe(true); // Sat 19:00
    expect(isOpen(h, 'UTC', new Date('2026-12-06T01:00:00Z'))).toBe(true); // Sun 01:00
    expect(isOpen(h, 'UTC', new Date('2026-12-06T03:00:00Z'))).toBe(false);
  });
  it('formats money', () => expect(fmtMoney(1999, 'PKR')).toBe('PKR 1,999'));
});

describe('i18n', () => {
  it('detects Urdu vs Arabic vs English', () => {
    expect(detectLanguage('مجھے پیزا چاہیے')).toBe('ur');
    expect(detectLanguage('أريد بيتزا')).toBe('ar');
    expect(detectLanguage('I want pizza')).toBe('en');
  });
  it('maps keywords in any language', () => {
    expect(keywordIntent('Menu')).toBe('menu');
    expect(keywordIntent('STOP')).toBe('stop');
    expect(keywordIntent('can I talk to a human please')).toBe('human');
    expect(keywordIntent('موظف')).toBe('human');
    expect(keywordIntent('how much is a large pizza')).toBeNull();
  });
  it('interpolates', () => expect(t('en', 'added', { qty: 2, name: 'Fajita' })).toBe('✅ Added 2 × Fajita.'));
});

describe('Cloud API payloads', () => {
  it('enforces Meta limits (3 buttons, 20-char titles, 10 list rows)', () => {
    const p: any = toApiPayload('923001234567', {
      kind: 'buttons',
      text: 'x',
      buttons: [1, 2, 3, 4].map((i) => ({ id: `b${i}`, title: 'A very long button title here' })),
    });
    expect(p.interactive.action.buttons).toHaveLength(3);
    expect(p.interactive.action.buttons[0].reply.title.length).toBeLessThanOrEqual(20);
    const l: any = toApiPayload('1', {
      kind: 'list', text: 'x', button: 'Open',
      sections: [{ title: 'A', rows: Array.from({ length: 8 }, (_, i) => ({ id: `a${i}`, title: `r${i}` })) }, { title: 'B', rows: Array.from({ length: 8 }, (_, i) => ({ id: `b${i}`, title: `r${i}` })) }],
    });
    expect(l.interactive.action.sections.flatMap((s: any) => s.rows)).toHaveLength(10);
  });
});

describe('webhook parsing', () => {
  it('normalises text, button replies and statuses', () => {
    const out = parseWebhook({
      object: 'whatsapp_business_account',
      entry: [{ changes: [{ field: 'messages', value: {
        metadata: { phone_number_id: 'P1' },
        contacts: [{ wa_id: '92300', profile: { name: 'Ali' } }],
        messages: [
          { from: '92300', id: 'wamid.1', timestamp: '1700000000', type: 'text', text: { body: 'hi' } },
          { from: '92300', id: 'wamid.2', timestamp: '1700000001', type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: 'qty:2', title: '2' } } },
        ],
        statuses: [{ id: 'wamid.9', status: 'read', recipient_id: '92300', timestamp: '1700000002' }],
      } }] }],
    });
    expect(out[0]!.phoneNumberId).toBe('P1');
    expect(out[0]!.messages[0]).toMatchObject({ type: 'text', text: 'hi', profileName: 'Ali' });
    expect(out[0]!.messages[1]).toMatchObject({ type: 'reply', replyId: 'qty:2' });
    expect(out[0]!.statuses[0]).toMatchObject({ status: 'read', waMessageId: 'wamid.9' });
  });
});
