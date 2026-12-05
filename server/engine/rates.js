// San Francisco Rent Board allowable annual increase table.
//
// SOURCE: SF Rent Board "571 Allowable Annual Rent Increases" (11/26 edition), retrieved
// 2026-12-04 from https://www.sf.gov/documents/34344/571_Allowable_Annual_Increases_27-28_11.26.pdf
// This seed is only a FALLBACK. The research module re-fetches and re-parses the current
// official PDF and prefers those live values (see research/parsers.js).
//
// Rates are stored in bps (hundredths of a percent): 1.6% === 160.

import { parseISO, toISO } from './dates.js';

const RAW = `
3/1/27 – 2/29/28 2.3%
3/1/26 – 2/28/27 1.6%
3/1/25 – 2/28/26 1.4%
3/1/24 – 2/28/25 1.7%
3/1/23 – 2/29/24 3.6%
3/1/22 – 2/28/23 2.3%
3/1/21 – 2/28/22 0.7%
3/1/20 – 2/28/21 1.8%
3/1/19 – 2/29/20 2.6%
3/1/18 – 2/28/19 1.6%
3/1/17 – 2/28/18 2.2%
3/1/16 – 2/28/17 1.6%
3/1/15 – 2/29/16 1.9%
3/1/14 – 2/28/15 1.0%
3/1/13 – 2/28/14 1.9%
3/1/12 – 2/28/13 1.9%
3/1/11 – 2/29/12 0.5%
3/1/10 – 2/28/11 0.1%
3/1/09 – 2/28/10 2.2%
3/1/08 – 2/28/09 2.0%
3/1/07 – 2/29/08 1.5%
3/1/06 – 2/28/07 1.7%
3/1/05 – 2/28/06 1.2%
3/1/04 – 2/28/05 0.6%
3/1/03 – 2/29/04 0.8%
3/1/02 – 2/28/03 2.7%
3/1/01 – 2/28/02 2.8%
3/1/00 – 2/28/01 2.9%
3/1/99 – 2/29/00 1.7%
3/1/98 – 2/28/99 2.2%
3/1/97 – 2/28/98 1.8%
3/1/96 – 2/28/97 1.0%
3/1/95 – 2/29/96 1.1%
3/1/94 – 2/28/95 1.3%
3/1/93 – 2/28/94 1.9%
*12/8/92 – 2/28/93 1.6%
*3/1/92 – 12/7/92 4.0%
3/1/91 – 2/29/92 4.0%
3/1/90 – 2/28/91 4.0%
3/1/89 – 2/28/90 4.0%
3/1/88 – 2/28/89 4.0%
3/1/87 – 2/29/88 4.0%
3/1/86 – 2/28/87 4.0%
3/1/85 – 2/28/86 4.0%
3/1/84 – 2/28/85 4.0%
3/1/83 – 2/29/84 7.0%
4/1/82 – 2/28/83 7.0%
`;

function fullYear(yy) {
  const n = Number(yy);
  if (n >= 100) return n;
  return n >= 80 ? 1900 + n : 2000 + n;
}

function mdyToISO(s) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s.trim());
  if (!m) return null;
  const iso = `${fullYear(m[3])}-${String(m[1]).padStart(2, '0')}-${String(m[2]).padStart(2, '0')}`;
  return parseISO(iso) ? iso : null;
}

/**
 * Parse the text of the Rent Board's "571 Allowable Annual Rent Increases" table.
 * Accepts lines such as "3/1/26 – 2/28/27 1.6%" (an optional leading "*" marks the
 * 1992-93 overlap caution). Returns rows sorted newest first, or [] if nothing parsed.
 */
export function parseRateTable(text) {
  const rows = [];
  const re = /(\*?)\s*(\d{1,2}\/\d{1,2}\/\d{2,4})\s*[–—-]\s*(\d{1,2}\/\d{1,2}\/\d{2,4})\s+(\d{1,2}(?:\.\d+)?)\s*%/g;
  let m;
  while ((m = re.exec(text))) {
    const start = mdyToISO(m[2]);
    const end = mdyToISO(m[3]);
    if (!start || !end || end < start) continue;
    rows.push({ start, end, bps: Math.round(parseFloat(m[4]) * 100), caution: m[1] === '*' });
  }
  rows.sort((a, b) => (a.start < b.start ? 1 : -1));
  return rows;
}

export const SEED_RATES = parseRateTable(RAW);
export const SEED_RATES_RETRIEVED = '2026-12-04';

/** Validate a table: enough rows and continuous coverage (ignoring the 1992-93 overlap). */
export function validateRateTable(rows) {
  const problems = [];
  if (!rows || rows.length < 10) problems.push('table too short');
  const normal = (rows || []).filter((r) => !r.caution);
  const sorted = [...normal].sort((a, b) => (a.start < b.start ? -1 : 1));
  for (let i = 1; i < sorted.length; i++) {
    const prevEnd = sorted[i - 1].end;
    const next = new Date(parseISO(prevEnd).getTime() + 86400000);
    const gapStart = toISO(next);
    const coveredByCaution = (rows || []).some((r) => r.caution && r.start <= gapStart && r.end >= gapStart);
    if (gapStart !== sorted[i].start && !coveredByCaution) {
      problems.push(`gap/overlap between ${prevEnd} and ${sorted[i].start}`);
    }
  }
  return problems;
}

/** Rate row in effect on a date, or null. */
export function rateOn(rows, iso) {
  if (!parseISO(iso)) return null;
  const hits = rows.filter((r) => r.start <= iso && iso <= r.end);
  if (!hits.length) return null;
  return hits.find((r) => !r.caution) || hits[0];
}

/** True when a date range touches the 1992-93 period where two overlapping rows exist. */
export function overlapsCautionPeriod(rows, fromISO, toISODate) {
  return rows.some((r) => r.caution && r.start <= toISODate && r.end >= fromISO);
}
