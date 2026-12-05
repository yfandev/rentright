// Server-side input validation helpers (the browser is never trusted).

const SCALAR_KEYS = ['address', 'zip', 'landlordName', 'tenantName', 'currentRent', 'proposedRent', 'increaseAmount', 'increasePercent', 'noticeDate', 'effectiveDate', 'lastIncreaseDate', 'tenancyStartDate', 'buildYear', 'rentControlled', 'unitType', 'deliveryMethod', 'bankedPercent', 'exemptionClaimed'];
export const INPUT_KEYS = ['address', 'zip', 'currentRent', 'proposedRent', 'lastIncreaseDate', 'tenancyStartDate', 'buildYear', 'rentControlled', 'unitType'];

const clip = (v, n = 500) => String(v).slice(0, n);

/** Keep only known keys with bounded values. Output is still raw (normalizeFacts validates it). */
export function pickFields(raw, keys = SCALAR_KEYS) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const k of keys) {
    const v = raw[k];
    if (v === null || v === undefined) continue;
    if (typeof v === 'string' || typeof v === 'number') out[k] = clip(v);
  }
  if (keys === SCALAR_KEYS) {
    if (raw.bankedReferenced === true || raw.bankedReferenced === 'true') out.bankedReferenced = true;
    if (Array.isArray(raw.reasons)) out.reasons = raw.reasons.filter((r) => typeof r === 'string').slice(0, 10).map((r) => clip(r, 300));
    if (Array.isArray(raw.missingInformation)) out.missingInformation = raw.missingInformation.filter((r) => typeof r === 'string').slice(0, 10).map((r) => clip(r, 200));
    if (Array.isArray(raw.additionalCharges)) {
      out.additionalCharges = raw.additionalCharges.slice(0, 10).filter((c) => c && typeof c === 'object').map((c) => ({ description: clip(c.description ?? '', 200), amount: c.amount === null || c.amount === undefined || c.amount === '' ? null : clip(c.amount, 20) })).filter((c) => c.description);
    }
  }
  return out;
}

const isEmpty = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);

/**
 * Combine what the renter typed with what was read from the notice. The renter's entry wins,
 * but a disagreement on rent or date fields is reported so they can decide.
 */
export function mergeInputsWithExtraction(inputs, extracted, toCents) {
  const fields = { ...extracted };
  const conflicts = [];
  const provenance = {};
  for (const k of Object.keys(extracted)) if (!isEmpty(extracted[k]) && extracted[k] !== 'unknown') provenance[k] = 'notice';
  for (const [k, v] of Object.entries(inputs || {})) {
    if (isEmpty(v)) continue;
    const n = extracted[k];
    if (!isEmpty(n) && n !== 'unknown') {
      const money = k === 'currentRent' || k === 'proposedRent';
      const same = money ? toCents(v) === toCents(n) : String(v).trim().toLowerCase() === String(n).trim().toLowerCase();
      if (!same && (money || /Date$/.test(k))) conflicts.push({ field: k, notice: n, entered: v });
    }
    fields[k] = v;
    provenance[k] = 'entered';
  }
  return { fields, conflicts, provenance };
}
