// Normalise and validate the facts that feed the rules engine.
//
// Input is the loose JSON a form or extractor produces (strings, "$1,234.50", "7%", ...).
// Output is a typed facts object plus a list of field errors. Nothing is guessed: a value
// that cannot be parsed becomes null and (when the user supplied it) is reported as an error.

import { toCents, toBps } from './money.js';
import { isValidISO } from './dates.js';

const UNIT_TYPES = ['unknown', 'apartment', 'single_family', 'condo'];
const DELIVERY = ['unknown', 'personal', 'mail'];
const RC = ['yes', 'no', 'unknown'];
const MAX_CENTS = 100_000_00; // $100,000 / month is far beyond any residential rent
const MAX_TEXT = 500;

function str(v, max = MAX_TEXT) {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
  return s ? s.slice(0, max) : null;
}

function isoDate(v, field, errors) {
  const s = str(v, 40);
  if (!s) return null;
  // accept MM/DD/YYYY from forms as a convenience
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  const iso = us ? `${us[3]}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}` : s;
  if (!isValidISO(iso) || iso < '1900-01-01' || iso > '2100-12-31') {
    errors.push({ field, message: `"${s}" is not a valid date (use YYYY-MM-DD).` });
    return null;
  }
  return iso;
}

function money(v, field, errors, { positive = true } = {}) {
  if (v === null || v === undefined || v === '') return null;
  const c = toCents(v);
  if (c === null || c > MAX_CENTS || (positive && c <= 0) || (!positive && c < 0)) {
    errors.push({ field, message: `"${v}" is not a valid dollar amount.` });
    return null;
  }
  return c;
}

export function normalizeFacts(raw = {}, { thisYear = new Date().getUTCFullYear() } = {}) {
  const errors = [];
  const f = {};
  f.address = str(raw.address);
  f.zip = str(raw.zip, 10);
  if (f.zip && !/^\d{5}(-\d{4})?$/.test(f.zip)) {
    errors.push({ field: 'zip', message: 'ZIP code must be 5 digits.' });
    f.zip = null;
  }
  f.landlordName = str(raw.landlordName, 200);
  f.tenantName = str(raw.tenantName, 200);

  f.currentRentCents = money(raw.currentRent ?? raw.currentRentCents, 'currentRent', errors);
  f.proposedRentCents = money(raw.proposedRent ?? raw.proposedRentCents, 'proposedRent', errors);
  f.statedIncreaseCents = money(raw.increaseAmount ?? raw.statedIncreaseCents, 'increaseAmount', errors, { positive: false });

  const pctRaw = raw.increasePercent ?? raw.statedPercentBps;
  if (pctRaw !== null && pctRaw !== undefined && pctRaw !== '') {
    const bps = raw.statedPercentBps !== undefined && raw.increasePercent === undefined ? Number(pctRaw) : toBps(pctRaw);
    if (bps === null || !Number.isFinite(bps) || bps < 0 || bps > 100000) {
      errors.push({ field: 'increasePercent', message: `"${pctRaw}" is not a valid percentage.` });
      f.statedPercentBps = null;
    } else f.statedPercentBps = Math.round(bps);
  } else f.statedPercentBps = null;

  f.noticeDate = isoDate(raw.noticeDate, 'noticeDate', errors);
  f.effectiveDate = isoDate(raw.effectiveDate, 'effectiveDate', errors);
  f.lastIncreaseDate = isoDate(raw.lastIncreaseDate, 'lastIncreaseDate', errors);
  f.tenancyStartDate = isoDate(raw.tenancyStartDate, 'tenancyStartDate', errors);

  f.buildYear = null;
  if (raw.buildYear !== null && raw.buildYear !== undefined && raw.buildYear !== '') {
    const y = Number(raw.buildYear);
    if (!Number.isInteger(y) || y < 1800 || y > thisYear + 1) errors.push({ field: 'buildYear', message: `"${raw.buildYear}" is not a plausible construction year.` });
    else f.buildYear = y;
  }

  const rc = str(raw.rentControlled, 20)?.toLowerCase();
  f.rentControlled = RC.includes(rc) ? rc : 'unknown';
  const ut = str(raw.unitType, 30)?.toLowerCase();
  f.unitType = UNIT_TYPES.includes(ut) ? ut : 'unknown';
  const dm = str(raw.deliveryMethod, 20)?.toLowerCase();
  f.deliveryMethod = DELIVERY.includes(dm) ? dm : 'unknown';

  f.reasons = (Array.isArray(raw.reasons) ? raw.reasons : raw.reasons ? [raw.reasons] : []).map((r) => str(r, 300)).filter(Boolean).slice(0, 10);
  f.additionalCharges = (Array.isArray(raw.additionalCharges) ? raw.additionalCharges : [])
    .map((c) => (typeof c === 'string' ? { description: str(c, 200), amountCents: null } : { description: str(c?.description, 200), amountCents: money(c?.amount ?? c?.amountCents, 'additionalCharges', errors, { positive: false }) }))
    .filter((c) => c.description)
    .slice(0, 10);
  f.bankedReferenced = raw.bankedReferenced === true || raw.bankedReferenced === 'true' || raw.bankedReferenced === 'yes';
  f.statedBankedBps = null;
  if (raw.bankedPercent !== undefined && raw.bankedPercent !== null && raw.bankedPercent !== '') {
    const b = toBps(raw.bankedPercent);
    if (b === null || b < 0 || b > 100000) errors.push({ field: 'bankedPercent', message: 'Banked percentage is not valid.' });
    else {
      f.statedBankedBps = b;
      f.bankedReferenced = true;
    }
  }
  f.exemptionClaimed = str(raw.exemptionClaimed, 300);
  f.missingInformation = (Array.isArray(raw.missingInformation) ? raw.missingInformation : []).map((m) => str(m, 200)).filter(Boolean).slice(0, 10);

  // Cross-field sanity: reported as warnings; the engine also surfaces them as checks.
  const warnings = [];
  if (f.noticeDate && f.effectiveDate && f.effectiveDate < f.noticeDate) {
    warnings.push({ field: 'effectiveDate', message: 'The effective date is before the notice date.' });
  }
  if (f.lastIncreaseDate && f.effectiveDate && f.lastIncreaseDate > f.effectiveDate) {
    warnings.push({ field: 'lastIncreaseDate', message: 'The last increase date is after the effective date.' });
  }
  return { facts: f, errors, warnings };
}
