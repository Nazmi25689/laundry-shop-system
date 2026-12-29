/**
 * Normalize phone string: trim whitespace, strip hyphens/spaces, optional +86 prefix.
 */
export function normalizePhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let cleaned = raw.trim().replace(/[\s\-()]/g, '');
  if (cleaned.startsWith('+86')) {
    cleaned = cleaned.slice(3);
  }
  if (!/^\d{7,15}$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

export function getPhoneLast4(phone: string): string {
  return phone.slice(-4);
}

export function isValidPhoneLast4(raw: unknown): raw is string {
  return typeof raw === 'string' && /^\d{4}$/.test(raw.trim());
}

export function isValidPickupCode(raw: unknown): raw is string {
  return typeof raw === 'string' && /^\d{6}$/.test(raw.trim());
}
