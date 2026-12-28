import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from '../db.js';

const here = dirname(fileURLToPath(import.meta.url));
const candidates = [resolve(here, '../../../db/schema.sql'), resolve(here, '../../db/schema.sql'), '/app/db/schema.sql'];
const file = candidates.find((f) => {
  try {
    readFileSync(f);
    return true;
  } catch {
    return false;
  }
});
if (!file) throw new Error('db/schema.sql not found');
await pool.query(readFileSync(file, 'utf8'));
console.log(`✅ Schema applied from ${file}`);
await pool.end();
