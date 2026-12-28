import { JWT } from 'google-auth-library';
import { config } from '../config.js';
import { exec, many, one } from '../db.js';
import { logger } from '../logger.js';
import type { Client } from '../types.js';

/**
 * Google Sheets sync: every order becomes a row in the client's sheet (tab "Orders");
 * status / payment changes update the same row. Share the sheet with the service-account email.
 */
let jwt: JWT | null = null;
function auth(): JWT | null {
  if (!config.GOOGLE_SERVICE_ACCOUNT_JSON) return null;
  if (jwt) return jwt;
  const raw = config.GOOGLE_SERVICE_ACCOUNT_JSON.trim();
  const creds = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
  jwt = new JWT({ email: creds.client_email, key: creds.private_key, scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
  return jwt;
}

const HEADER = ['Order #', 'Date', 'Customer', 'Phone', 'Items', 'Subtotal', 'Delivery', 'Total', 'Currency', 'Type', 'Address', 'Payment', 'Payment status', 'Status', 'Updated'];
const TAB = 'Orders';

async function api(path: string, init: RequestInit = {}) {
  const a = auth()!;
  const { token } = await a.getAccessToken();
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(15000),
  });
  const body: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error?.message ?? `Sheets API ${res.status}`);
  return body;
}

function rowFor(o: any) {
  return [
    o.order_number,
    new Date(o.created_at).toISOString().replace('T', ' ').slice(0, 16),
    o.customer_name ?? '',
    `+${o.wa_id}`,
    o.items.map((i: any) => `${i.qty}x ${i.name}`).join(', '),
    o.subtotal,
    o.delivery_fee,
    o.total,
    o.currency,
    o.fulfilment,
    o.address ?? '',
    o.payment_method,
    o.payment_status,
    o.status,
    new Date().toISOString().replace('T', ' ').slice(0, 16),
  ];
}

async function ensureHeader(sheetId: string) {
  const r = await api(`${sheetId}/values/${TAB}!A1:A1`).catch(async (e: Error) => {
    if (/Unable to parse range/i.test(e.message)) {
      await api(`${sheetId}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests: [{ addSheet: { properties: { title: TAB } } }] }) });
      return { values: [] };
    }
    throw e;
  });
  if (!r.values?.length) {
    await api(`${sheetId}/values/${TAB}!A1:O1?valueInputOption=RAW`, { method: 'PUT', body: JSON.stringify({ values: [HEADER] }) });
  }
}

export async function syncOrder(client: Client, orderId: string): Promise<void> {
  if (!client.google_sheet_id || !auth()) return;
  const o = await one(
    `select o.*, c.name as customer_name, c.wa_id from orders o join customers c on c.id=o.customer_id where o.id=$1 and o.client_id=$2`,
    [orderId, client.id],
  );
  if (!o) return;
  try {
    if (o.sheet_row) {
      await api(`${client.google_sheet_id}/values/${TAB}!A${o.sheet_row}:O${o.sheet_row}?valueInputOption=USER_ENTERED`, {
        method: 'PUT',
        body: JSON.stringify({ values: [rowFor(o)] }),
      });
      await exec('update orders set sheet_synced_at=now() where id=$1', [o.id]);
    } else {
      await ensureHeader(client.google_sheet_id);
      const r = await api(`${client.google_sheet_id}/values/${TAB}!A:O:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, {
        method: 'POST',
        body: JSON.stringify({ values: [rowFor(o)] }),
      });
      const row = Number(/![A-Z]+(\d+)/.exec(r.updates?.updatedRange ?? '')?.[1]) || null;
      await exec('update orders set sheet_row=$2, sheet_synced_at=now() where id=$1', [o.id, row]);
    }
  } catch (err) {
    logger.warn({ err, order: o.order_number }, 'Google Sheets sync failed (will retry)');
  }
}

/** Scheduler: retry orders that changed since the last successful sync. */
export async function retryUnsynced(): Promise<void> {
  if (!auth()) return;
  const rows = await many<{ id: string; client_id: string }>(
    `select o.id, o.client_id from orders o join clients c on c.id=o.client_id
     where c.google_sheet_id is not null and (o.sheet_synced_at is null or o.sheet_synced_at < o.updated_at)
       and o.created_at > now() - interval '7 days' order by o.created_at limit 20`,
  );
  const { clientById } = await import('./repo.js');
  for (const r of rows) {
    const c = await clientById(r.client_id);
    if (c) await syncOrder(c, r.id);
  }
}
