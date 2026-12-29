const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Format a Date into YYYY-MM-DD in Asia/Shanghai (UTC+8, no DST).
 */
export function formatStoreDate(date: Date | string, _timezone = 'Asia/Shanghai'): string {
  if (typeof date === 'string' && DATE_RE.test(date.trim())) {
    return date.trim();
  }
  const d = typeof date === 'string' ? new Date(date) : date;
  // Asia/Shanghai is permanently UTC+8
  const shanghaiMs = d.getTime() + 8 * 60 * 60 * 1000;
  const shifted = new Date(shanghaiMs);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatStoreDateTime(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  const shanghaiMs = d.getTime() + 8 * 60 * 60 * 1000;
  const shifted = new Date(shanghaiMs);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

export function isValidIsoDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Return UTC Date bounds [startUtc, endUtc) for a given store YYYY-MM-DD in Asia/Shanghai.
 */
export function getStoreDayBoundsUtc(storeDate: string): { startUtc: Date; endUtc: Date } {
  const [y, m, d] = storeDate.split('-').map(Number);
  // 00:00:00+08:00 == previous day 16:00:00Z
  const startMs = Date.UTC(y, m - 1, d, 0, 0, 0, 0) - 8 * 60 * 60 * 1000;
  const endMs = startMs + 24 * 60 * 60 * 1000;
  return { startUtc: new Date(startMs), endUtc: new Date(endMs) };
}

export function diffDays(dateA: string, dateB: string): number {
  const [ay, am, ad] = dateA.split('-').map(Number);
  const [by, bm, bd] = dateB.split('-').map(Number);
  const msA = Date.UTC(ay, am - 1, ad);
  const msB = Date.UTC(by, bm - 1, bd);
  return Math.floor((msA - msB) / (24 * 60 * 60 * 1000));
}

/**
 * Overdue days rule (locked):
 * Only READY orders with ready_at can be overdue.
 * Base date = max(expected_pickup_date, storeDate(ready_at)).
 * Overdue starts the NEXT calendar day after base date.
 */
export function calculateOverdueDays(
  status: string,
  expectedPickupDate: Date | string,
  readyAt: Date | string | null,
  now: Date,
): number {
  if (status !== 'READY' || !readyAt) return 0;
  const today = formatStoreDate(now);
  const expectedStr = formatStoreDate(expectedPickupDate);
  const readyStr = formatStoreDate(readyAt);
  const baseDate = expectedStr >= readyStr ? expectedStr : readyStr;
  const diff = diffDays(today, baseDate);
  return diff > 0 ? diff : 0;
}
