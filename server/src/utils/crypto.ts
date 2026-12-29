import crypto from 'node:crypto';

const ORDER_NO_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // avoids 0/O/1/I confusion

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hex] = parts;
  const expected = Buffer.from(hex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export function generateOrderNo(): string {
  const bytes = crypto.randomBytes(12);
  let out = '';
  for (let i = 0; i < 12; i++) {
    out += ORDER_NO_ALPHABET[bytes[i] % ORDER_NO_ALPHABET.length];
  }
  return out;
}

export function generatePickupCode(): string {
  const num = crypto.randomInt(0, 1_000_000);
  return String(num).padStart(6, '0');
}

export function computePickupCodeMac(secret: string, tenantId: string, pickupCode: string): Buffer {
  return crypto
    .createHmac('sha256', secret)
    .update(`pickup:${tenantId}:${pickupCode}`)
    .digest();
}

export function safeEqualBuffers(a: Buffer | Uint8Array | null, b: Buffer | Uint8Array | null): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.isBuffer(a) ? a : Buffer.from(a);
  const bufB = Buffer.isBuffer(b) ? b : Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function computeCreateFingerprint(secret: string, payload: unknown): Buffer {
  const canonical = JSON.stringify(payload);
  return crypto.createHmac('sha256', secret).update(`create:${canonical}`).digest();
}

export function generateSessionId(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function generateUuid(): string {
  return crypto.randomUUID();
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}
