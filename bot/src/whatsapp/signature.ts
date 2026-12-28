import crypto from 'node:crypto';

/** Verify Meta's X-Hub-Signature-256 header (HMAC-SHA256 of the raw body with the app secret). */
export function verifySignature(rawBody: Buffer, header: string | undefined, appSecret: string): boolean {
  if (!header || !header.startsWith('sha256=')) return false;
  const expected = crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const given = header.slice('sha256='.length);
  if (given.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(given, 'hex'), Buffer.from(expected, 'hex'));
}

/** Sign/verify short tokens used in payment links (prevents order-id enumeration). */
export function signToken(value: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(value).digest('base64url').slice(0, 22);
}

export function verifyToken(value: string, token: string, secret: string): boolean {
  const expected = signToken(value, secret);
  return token.length === expected.length && crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected));
}
