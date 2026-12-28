import bcrypt from 'bcryptjs';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { exec, one } from '../db.js';

export interface StaffClaims {
  sid: string; // staff id
  cid: string; // client (tenant) id
  role: 'owner' | 'agent';
  email: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      staff?: StaffClaims;
    }
  }
}

export const hashPassword = (p: string) => bcrypt.hash(p, 10);

export function signStaff(c: StaffClaims) {
  return jwt.sign(c, config.JWT_SECRET, { expiresIn: '7d' });
}

/** Simple in-memory brute-force guard for the login endpoint. */
const attempts = new Map<string, { n: number; until: number }>();

export async function login(email: string, password: string, ip: string) {
  const key = `${ip}:${email.toLowerCase()}`;
  const a = attempts.get(key);
  if (a && a.until > Date.now()) throw Object.assign(new Error('Too many attempts — try again in a few minutes'), { status: 429 });
  const user = await one(`select * from staff_users where lower(email)=lower($1) and is_active`, [email]);
  const ok = user && (await bcrypt.compare(password, user.password_hash));
  if (!ok) {
    const n = (a?.n ?? 0) + 1;
    attempts.set(key, { n, until: n >= 5 ? Date.now() + 5 * 60000 : 0 });
    throw Object.assign(new Error('Invalid email or password'), { status: 401 });
  }
  attempts.delete(key);
  await exec(`update staff_users set last_seen_at=now() where id=$1`, [user.id]);
  const claims: StaffClaims = { sid: user.id, cid: user.client_id, role: user.role, email: user.email };
  return { token: signStaff(claims), user: { id: user.id, email: user.email, name: user.name, role: user.role } };
}

export function requireStaff(req: Request, res: Response, next: NextFunction) {
  const header = req.get('authorization');
  const token = header?.startsWith('Bearer ') ? header.slice(7) : typeof req.query.token === 'string' ? req.query.token : null;
  if (!token) {
    res.status(401).json({ error: 'Not signed in' });
    return;
  }
  try {
    req.staff = jwt.verify(token, config.JWT_SECRET) as StaffClaims;
    next();
  } catch {
    res.status(401).json({ error: 'Session expired — sign in again' });
  }
}

export function requireOwner(req: Request, res: Response, next: NextFunction) {
  if (req.staff?.role !== 'owner') {
    res.status(403).json({ error: 'Only the account owner can do this' });
    return;
  }
  next();
}

export const isPlatformAdmin = (email?: string) => !!email && config.platformAdmins.includes(email.toLowerCase());
