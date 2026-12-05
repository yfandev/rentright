// Calendar-date helpers that operate on ISO "YYYY-MM-DD" strings in UTC only,
// so results never depend on the server's time zone.

export function parseISO(s) {
  if (typeof s !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return dt;
}

export function toISO(dt) {
  return dt.toISOString().slice(0, 10);
}

export function isValidISO(s) {
  return parseISO(s) !== null;
}

export function daysBetween(aISO, bISO) {
  const a = parseISO(aISO), b = parseISO(bISO);
  if (!a || !b) return null;
  return Math.round((b - a) / 86400000);
}

/** Add whole months, clamping the day (Jan 31 + 1 month = Feb 28/29). */
export function addMonths(iso, n) {
  const dt = parseISO(iso);
  if (!dt) return null;
  const y = dt.getUTCFullYear(), m = dt.getUTCMonth(), d = dt.getUTCDate();
  const total = m + n;
  const ny = y + Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return toISO(new Date(Date.UTC(ny, nm, Math.min(d, last))));
}

/** Number of FULL months from a to b (b >= a). Negative if b < a. */
export function fullMonthsBetween(aISO, bISO) {
  const a = parseISO(aISO), b = parseISO(bISO);
  if (!a || !b) return null;
  let months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
  // If b falls before the (clamped) monthly anniversary, the last month isn't complete.
  if (addMonths(aISO, months) > bISO) months -= 1;
  return months;
}

export function todayISO() {
  return toISO(new Date());
}

export function formatDateLong(iso) {
  const dt = parseISO(iso);
  if (!dt) return '—';
  return dt.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
}
