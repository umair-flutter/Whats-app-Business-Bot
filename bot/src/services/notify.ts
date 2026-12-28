import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { logger } from '../logger.js';
import { fmtMoney } from '../lib/time.js';
import type { Client } from '../types.js';
import { sendMessage } from '../whatsapp/cloudApi.js';

let transport: ReturnType<typeof nodemailer.createTransport> | null = null;
function mailer() {
  if (!config.SMTP_HOST) return null;
  return (transport ??= nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_PORT === 465,
    auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASSWORD } : undefined,
  }));
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Email every staff address + WhatsApp-ping staff numbers. Never throws (alerts must not break the bot). */
export async function notifyStaff(client: Client, subject: string, lines: string[], link?: string) {
  const text = [subject, '', ...lines, ...(link ? ['', link] : [])].join('\n');
  const m = mailer();
  if (m && client.staff_emails.length) {
    m.sendMail({
      from: config.SMTP_FROM,
      to: client.staff_emails.join(','),
      subject: `[${client.name}] ${subject}`,
      text,
      html: `<div style="font-family:system-ui,sans-serif;font-size:14px;line-height:1.5">
        <h2 style="margin:0 0 12px">${esc(subject)}</h2>
        ${lines.map((l) => `<div>${esc(l)}</div>`).join('')}
        ${link ? `<p><a href="${esc(link)}" style="display:inline-block;margin-top:12px;padding:10px 16px;background:#16a34a;color:#fff;border-radius:8px;text-decoration:none">Open in inbox</a></p>` : ''}
      </div>`,
    }).catch((err: unknown) => logger.warn({ err }, "staff email failed"));
  } else if (!m) {
    logger.info({ subject, lines }, '[notify] SMTP not configured — staff alert logged only');
  }
  // WhatsApp ping to staff phones (works when the staff member messaged the bot number in the last 24h).
  for (const phone of client.staff_whatsapp) {
    sendMessage(client, phone.replace(/\D/g, ''), { kind: 'text', text: `🔔 *${subject}*\n${lines.join('\n')}${link ? `\n${link}` : ''}` }).catch((err) =>
      logger.debug({ err }, 'staff WhatsApp ping failed'),
    );
  }
}

export function orderAlertLines(client: Client, o: any, customer: { name: string | null; wa_id: string }): string[] {
  return [
    `Order #${o.order_number} — ${fmtMoney(o.total, o.currency)} (${o.payment_method.toUpperCase()}, ${o.payment_status})`,
    `Customer: ${customer.name ?? 'Unknown'} (+${customer.wa_id})`,
    ...o.items.map((i: any) => `• ${i.qty} × ${i.name} — ${fmtMoney(i.price * i.qty, o.currency)}`),
    o.fulfilment === 'pickup' ? 'Pickup' : `Deliver to: ${o.address ?? '—'}${o.location ? ` (https://maps.google.com/?q=${o.location.latitude},${o.location.longitude})` : ''}`,
  ];
}
