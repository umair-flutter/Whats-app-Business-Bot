import pg from 'pg';
import { config } from './config.js';
import { logger } from './logger.js';

// numeric → JS number (prices are small enough; avoids string math everywhere)
pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));
pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v))); // bigint (order_number, counts)

export const pool = new pg.Pool({
  connectionString: config.DATABASE_URL,
  ssl: config.DATABASE_SSL ? { rejectUnauthorized: false } : undefined,
  max: 10,
});
pool.on('error', (err) => logger.error({ err }, 'postgres pool error'));

export type Queryable = Pick<pg.Pool, 'query'> | pg.PoolClient;

export async function many<T = any>(sql: string, params: unknown[] = [], db: Queryable = pool): Promise<T[]> {
  const r = await db.query(sql, params);
  return r.rows as T[];
}

export async function one<T = any>(sql: string, params: unknown[] = [], db: Queryable = pool): Promise<T | null> {
  const r = await db.query(sql, params);
  return (r.rows[0] as T) ?? null;
}

export async function exec(sql: string, params: unknown[] = [], db: Queryable = pool): Promise<number> {
  const r = await db.query(sql, params);
  return r.rowCount ?? 0;
}

export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    const out = await fn(c);
    await c.query('commit');
    return out;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
