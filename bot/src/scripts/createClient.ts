/**
 * Onboard a new business (tenant) + its owner login.
 *   npm run create-client -- --name "Karachi Smiles Dental" --slug smiles --type clinic \
 *     --email owner@smiles.pk --password 'S3cure!pass' [--phone-id 1234567890] [--currency PKR] [--tz Asia/Karachi]
 */
import { parseArgs } from 'node:util';
import { hashPassword } from '../api/auth.js';
import { one, pool } from '../db.js';

const { values: a } = parseArgs({
  options: {
    name: { type: 'string' }, slug: { type: 'string' }, type: { type: 'string', default: 'restaurant' },
    email: { type: 'string' }, password: { type: 'string' }, 'phone-id': { type: 'string' },
    currency: { type: 'string', default: 'PKR' }, tz: { type: 'string', default: 'Asia/Karachi' },
  },
});
if (!a.name || !a.slug || !a.email || !a.password) {
  console.error('Required: --name --slug --email --password');
  process.exit(1);
}
const c = await one(
  `insert into clients (name, slug, business_type, phone_number_id, currency, timezone) values ($1,$2,$3,$4,$5,$6) returning id`,
  [a.name, a.slug, a.type, a['phone-id'] ?? null, a.currency, a.tz],
);
await one(`insert into staff_users (client_id, email, name, password_hash, role) values ($1, lower($2), 'Owner', $3, 'owner') returning id`, [
  c.id, a.email, await hashPassword(a.password!),
]);
console.log(`✅ Client created: ${c.id}\n   Login: ${a.email}`);
await pool.end();
