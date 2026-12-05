// Integer-cent money helpers. All legal arithmetic uses integers (cents and
// hundredths of a percent, "bps") so results are exact and reproducible.

/** Parse "$1,234.50", "1234.5", 1234.5 into integer cents. Returns null if not parseable. */
export function toCents(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return null;
    return Math.round(v * 100);
  }
  const s = String(v).replace(/[$,\s]/g, '');
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) return null;
  const neg = s.startsWith('-');
  const [d, c = ''] = s.replace('-', '').split('.');
  const cents = Number(d) * 100 + Number((c + '00').slice(0, 2));
  return neg ? -cents : cents;
}

export function formatCents(cents) {
  if (cents === null || cents === undefined) return '—';
  const neg = cents < 0;
  const abs = Math.abs(cents);
  const d = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const c = String(abs % 100).padStart(2, '0');
  return `${neg ? '-' : ''}$${d}.${c}`;
}

/** Hundredths of a percent -> "1.60%" */
export function formatBps(bps) {
  if (bps === null || bps === undefined) return '—';
  return `${(bps / 100).toFixed(2)}%`;
}

/** Percent rate in bps applied to cents, rounded half up to a whole cent. */
export function applyBps(cents, bps) {
  // cents * bps / 10000, half-up, integer arithmetic (BigInt avoids overflow concerns)
  const n = BigInt(cents) * BigInt(bps);
  const d = 10000n;
  const q = (n * 2n + d) / (d * 2n);
  return Number(q);
}

/** Exact percentage change as bps, rounded half up: (new-old)/old in hundredths of a percent. */
export function pctChangeBps(oldCents, newCents) {
  if (!oldCents || oldCents <= 0) return null;
  const diff = BigInt(newCents - oldCents) * 10000n;
  const d = BigInt(oldCents);
  const neg = diff < 0n;
  const absDiff = neg ? -diff : diff;
  const q = (absDiff * 2n + d) / (d * 2n);
  return Number(neg ? -q : q);
}

/** Parse "7%", "7.0 %", 7, "7.25" into bps (integer hundredths of a percent). */
export function toBps(v) {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).replace(/[%\s]/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}
