/**
 * Parse a decimal yuan string (e.g. "39.90", "39.9", "40") into exact integer fen
 * WITHOUT ever doing floating-point multiplication (e.g. avoids 39.9 * 100 float traps).
 */
export function parseYuanToFen(raw: string): number | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) {
    return null;
  }
  const [yuanPart, fracPart = ''] = cleaned.split('.');
  const yuan = Number.parseInt(yuanPart, 10);
  const fenPart = Number.parseInt(fracPart.padEnd(2, '0'), 10);
  if (!Number.isSafeInteger(yuan) || yuan > 1_000_000) return null;
  return yuan * 100 + fenPart;
}

/**
 * Format exact integer fen into "39.90" using integer division/modulo only.
 */
export function formatFenToYuan(fen: number): string {
  const safe = Math.max(0, Math.trunc(fen));
  const yuan = Math.floor(safe / 100);
  const rem = String(safe % 100).padStart(2, '0');
  return `${yuan}.${rem}`;
}

export function getTodayStoreDate(): string {
  const now = new Date();
  const shanghaiMs = now.getTime() + 8 * 60 * 60 * 1000;
  const d = new Date(shanghaiMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function formatShanghaiDate(date: Date | string = new Date()): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  const shanghaiMs = d.getTime() + 8 * 60 * 60 * 1000;
  const s = new Date(shanghaiMs);
  const y = s.getUTCFullYear();
  const m = String(s.getUTCMonth() + 1).padStart(2, '0');
  const day = String(s.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatShanghaiDateTime(date: Date | string = new Date()): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  const shanghaiMs = d.getTime() + 8 * 60 * 60 * 1000;
  const s = new Date(shanghaiMs);
  const y = s.getUTCFullYear();
  const m = String(s.getUTCMonth() + 1).padStart(2, '0');
  const day = String(s.getUTCDate()).padStart(2, '0');
  const hh = String(s.getUTCHours()).padStart(2, '0');
  const mm = String(s.getUTCMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

export function getPhoneTail4(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return '';
  return digits.slice(-4);
}

export function computeGarmentTagNo(phone: string, index: number, totalCount: number): string {
  const tail = getPhoneTail4(phone);
  if (!tail) return '';
  return totalCount > 1 ? `${tail}-${index + 1}` : tail;
}

export function generateRequestUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
