// Deterministic San Francisco rent-increase rules engine.
//
// Pure function: (facts, research bundle) -> report. No network, no LLM, no randomness.
// All arithmetic is integer (cents / hundredths of a percent).
//
// Conclusions are deliberately conservative:
//   supported       - no problem found with the information available
//   needs_info      - something required to reach a conclusion is missing or contradictory
//   potential_issue - a figure or date appears inconsistent with a retrieved rule
// The engine never says an increase is "illegal", never assumes rent control from location
// alone, never treats "above the annual allowable" as proof of a violation, and never
// invents banked increases, exemptions or violations.

import { applyBps, pctChangeBps, formatCents, formatBps } from './money.js';
import { addMonths, daysBetween, fullMonthsBetween, formatDateLong, todayISO } from './dates.js';
import { rateOn, overlapsCautionPeriod } from './rates.js';

export const STATUS = {
  supported: 'Supported by available evidence',
  needs_info: 'Needs more information',
  potential_issue: 'Potential issue requiring further review',
};

const BUILT_CUTOFF_YEAR = 1979; // units built before June 14, 1979 may have rent control
const ROOMMATE_RE = /roommate|room-mate|additional (occupant|person|tenant|resident)|extra (occupant|person|tenant)|new occupant|guest/i;

/**
 * Banking per the Rent Board's worked example (Aug 1 2022 -> Aug 1 2025 = 3.6% + 1.7% banked,
 * plus the 1.4% in effect on the effective date = 6.7%):
 *   n = whole 12-month anniversaries between the last increase and the effective date;
 *   skipped anniversaries = L+12, L+24, ... , L+12(n-1)  (the n-th is the "current" annual increase);
 *   banking requires at least 24 full months without an increase (n >= 2);
 *   percentages are added, never compounded or prorated.
 */
export function computeBanking(rows, lastISO, effectiveISO) {
  const months = fullMonthsBetween(lastISO, effectiveISO);
  if (months === null || months < 0) return { months, anniversaries: 0, eligible: false, skipped: [], bankedBps: 0, incomplete: false };
  const n = Math.floor(months / 12);
  const skipped = [];
  let incomplete = false;
  let bankedBps = 0;
  if (n >= 2) {
    for (let k = 1; k <= n - 1; k++) {
      const date = addMonths(lastISO, 12 * k);
      const row = rateOn(rows, date);
      if (!row) incomplete = true;
      else {
        skipped.push({ date, bps: row.bps, period: `${row.start} to ${row.end}` });
        bankedBps += row.bps;
      }
    }
  }
  return { months, anniversaries: n, eligible: n >= 2, skipped, bankedBps, incomplete, cautionOverlap: overlapsCautionPeriod(rows, lastISO, effectiveISO) };
}

function assessCoverage(f) {
  const basis = [];
  const conflicts = [];
  const rules = [];
  const sfhCondo = f.unitType === 'single_family' || f.unitType === 'condo';
  const builtAfter = f.buildYear !== null && f.buildYear > BUILT_CUTOFF_YEAR;
  const builtBefore = f.buildYear !== null && f.buildYear < BUILT_CUTOFF_YEAR;
  const builtCutoffYear = f.buildYear === BUILT_CUTOFF_YEAR;
  const sfhPost1996 = sfhCondo && f.tenancyStartDate && f.tenancyStartDate >= '1996-01-01';
  const sfhPre1996 = sfhCondo && f.tenancyStartDate && f.tenancyStartDate < '1996-01-01';

  if (f.exemptionClaimed) {
    rules.push('exempt_units');
    return { level: 'exempt_claimed', applies: null, basis: [`The notice or your entry says the unit is exempt: "${f.exemptionClaimed}". RentRight cannot verify an exemption claim.`], conflicts, rules };
  }
  if (builtAfter) {
    basis.push(`You entered a construction year of ${f.buildYear}, which is after the June 13, 1979 cutoff on the Rent Board's page.`);
    rules.push('coverage_built_before_1979', 'coverage_eviction_only');
  }
  if (sfhPost1996) {
    basis.push(`A ${f.unitType === 'condo' ? 'condo' : 'single-family home'} where the tenancy began on ${formatDateLong(f.tenancyStartDate)} (on or after Jan 1, 1996) is described by the Rent Board as having eviction protection but not rent control.`);
    rules.push('coverage_eviction_only');
  }
  if ((builtAfter || sfhPost1996) && f.rentControlled === 'yes') {
    conflicts.push('You said the unit is known to be rent controlled, but the construction year or tenancy start suggests otherwise. One of these entries may be wrong.');
    return { level: 'unknown', applies: null, basis, conflicts, rules };
  }
  if (builtAfter || sfhPost1996) return { level: 'not_covered', applies: false, basis, conflicts, rules };
  if (f.rentControlled === 'no') {
    basis.push('You indicated the unit is not rent controlled.');
    if (builtBefore && !sfhCondo) conflicts.push(`The unit was built in ${f.buildYear}, before the 1979 cutoff, so it may still have rent control. Please verify.`);
    rules.push('coverage_built_before_1979', 'coverage_eviction_only');
    if (conflicts.length) return { level: 'unknown', applies: null, basis, conflicts, rules };
    return { level: 'not_covered', applies: false, basis, conflicts, rules };
  }
  if (f.rentControlled === 'yes') {
    basis.push('You said the unit is known to be rent controlled (not independently verified).');
    rules.push('coverage_built_before_1979');
    return { level: 'established', applies: true, basis, conflicts, rules };
  }
  if (builtBefore && sfhPre1996) {
    basis.push(`Built in ${f.buildYear} and the tenancy began before Jan 1, 1996, so the single-family/condo exclusion does not appear to apply.`);
    rules.push('coverage_built_before_1979');
    return { level: 'likely', applies: true, basis, conflicts, rules };
  }
  if (builtBefore && sfhCondo) {
    basis.push(`Built in ${f.buildYear}, but single-family homes and condos are treated differently depending on when the tenancy began, which was not provided.`);
    rules.push('coverage_built_before_1979', 'coverage_eviction_only');
    return { level: 'unknown', applies: null, basis, conflicts, rules };
  }
  if (builtBefore) {
    basis.push(`Built in ${f.buildYear}, before the June 14, 1979 cutoff; the Rent Board says such units may have rent control unless an exclusion applies.`);
    rules.push('coverage_built_before_1979');
    return { level: 'likely', applies: true, basis, conflicts, rules };
  }
  if (builtCutoffYear) basis.push('A 1979 construction year is too close to the June 14, 1979 cutoff to decide without the exact date.');
  else basis.push('The construction year and rent-control status were not provided, so coverage cannot be determined.');
  rules.push('coverage_built_before_1979', 'coverage_eviction_only');
  return { level: 'unknown', applies: null, basis, conflicts, rules };
}

export function evaluate(factsIn, research, { today = todayISO() } = {}) {
  const f = factsIn;
  const rows = research.rates.rows;
  const checks = [];
  const calc = [];
  const used = new Set(); // rule ids actually relied on
  const add = (c) => { checks.push({ blocking: false, rules: [], ...c }); c.rules?.forEach((r) => used.add(r)); };
  const row = (label, value, note = null) => calc.push({ label, value, note });

  const haveCore = f.currentRentCents && f.proposedRentCents;
  const increaseCents = haveCore ? f.proposedRentCents - f.currentRentCents : null;
  const pctBps = haveCore ? pctChangeBps(f.currentRentCents, f.proposedRentCents) : null;
  const cov = assessCoverage(f);
  cov.rules.forEach((r) => used.add(r));

  // ---------- Section 1: the increase ----------
  const increase = {
    currentRentCents: f.currentRentCents, proposedRentCents: f.proposedRentCents, increaseCents, percentBps: pctBps,
    noticeDate: f.noticeDate, effectiveDate: f.effectiveDate, lastIncreaseDate: f.lastIncreaseDate,
    statedIncreaseCents: f.statedIncreaseCents, statedPercentBps: f.statedPercentBps,
    address: f.address, zip: f.zip, landlordName: f.landlordName, tenantName: f.tenantName,
    reasons: f.reasons, additionalCharges: f.additionalCharges,
  };

  // ---------- Information sufficiency ----------
  const missing = [];
  if (!f.currentRentCents) missing.push('current rent');
  if (!f.proposedRentCents) missing.push('proposed rent');
  if (!f.effectiveDate) missing.push('effective date of the increase');
  if (!f.noticeDate) missing.push('date the notice was served or dated');
  add({
    id: 'information', title: 'Information needed for the analysis', blocking: missing.length > 0,
    result: missing.length ? 'unknown' : 'pass',
    detail: missing.length ? `Missing: ${missing.join(', ')}. The analysis below is limited accordingly.` : 'Current rent, proposed rent, notice date and effective date were all provided.',
  });
  if (increaseCents !== null && increaseCents < 0) {
    add({ id: 'decrease', title: 'Proposed rent is lower than current rent', result: 'info', detail: 'The proposed rent is lower than the current rent, so this is not a rent increase. Check that the figures were entered in the right order.', blocking: true });
  }

  // ---------- Coverage ----------
  const covText = {
    established: 'Treated as rent controlled based on what you told us (not independently verified).',
    likely: 'The unit may be covered by San Francisco rent control based on its construction year.',
    not_covered: 'Local rent control coverage is not indicated by the information provided.',
    exempt_claimed: 'An exemption has been claimed; its basis has not been verified.',
    unknown: 'Rent-control coverage cannot be determined from the information provided.',
  }[cov.level];
  add({
    id: 'coverage', title: 'Rent-control coverage',
    result: cov.level === 'established' || cov.level === 'likely' ? 'pass' : cov.level === 'not_covered' ? 'info' : 'unknown',
    blocking: cov.conflicts.length > 0,
    detail: [covText, ...cov.basis, ...cov.conflicts].join(' '),
    rules: cov.rules,
  });
  const covered = cov.applies === true;
  const notCovered = cov.applies === false;

  // ---------- Allowable amount ----------
  let annualRow = null, maxIncreaseCents = null, maxRentCents = null, banking = null, totalAllowableBps = null;
  if (f.effectiveDate) annualRow = rateOn(rows, f.effectiveDate);
  const refDate = f.effectiveDate || today; // hypothetical illustration when no effective date
  const refRow = annualRow || (!f.effectiveDate ? rateOn(rows, refDate) : null);
  if (f.effectiveDate && !annualRow) {
    add({ id: 'allowable_rate', title: 'Annual allowable percentage for the effective date', result: 'unknown', blocking: true, detail: `No allowable-increase percentage is published for ${formatDateLong(f.effectiveDate)} in the Rent Board table retrieved ${research.rates.retrievedAt.slice(0, 10)}. Rates for later periods are published by the Rent Board before each March 1.`, rules: ['rate_table'] });
  }
  if (refRow) {
    row('Annual allowable increase', formatBps(refRow.bps), `Rent Board table row ${refRow.start} to ${refRow.end}${f.effectiveDate ? ' (in effect on the effective date)' : ' (illustration: no effective date was provided, so today\'s rate is shown)'}`);
    used.add('rate_table');
    used.add('base_rent_only');
  }

  if (refRow && f.currentRentCents) {
    totalAllowableBps = refRow.bps;
    const baseMax = applyBps(f.currentRentCents, refRow.bps);
    row('Current base rent', formatCents(f.currentRentCents));
    row(`Annual allowable (${formatBps(refRow.bps)} x ${formatCents(f.currentRentCents)})`, formatCents(baseMax), 'Rounded to the nearest cent; not rounded up to a whole dollar.');

    if (f.lastIncreaseDate || f.tenancyStartDate) {
      const anchor = f.lastIncreaseDate || f.tenancyStartDate;
      const anchorLabel = f.lastIncreaseDate ? 'last increase' : 'start of tenancy';
      if (f.effectiveDate) {
        banking = computeBanking(rows, anchor, f.effectiveDate);
        banking.anchor = anchor;
        banking.anchorLabel = anchorLabel;
        used.add('banking_24_months');
        if (banking.eligible && !banking.incomplete) {
          used.add('banking_calculation');
          row(`Time since ${anchorLabel} (${formatDateLong(anchor)})`, `${banking.months} full months`, `${banking.anniversaries} anniversary dates have passed; banking requires at least 24 full months without an increase.`);
          for (const s of banking.skipped) row(`Skipped anniversary ${formatDateLong(s.date)}`, formatBps(s.bps), `Rent Board table row ${s.period}`);
          row('Banked total (added, not compounded)', formatBps(banking.bankedBps));
          totalAllowableBps = refRow.bps + banking.bankedBps;
        } else if (banking.months !== null && banking.months >= 0) {
          row(`Time since ${anchorLabel} (${formatDateLong(anchor)})`, `${banking.months} full months`, banking.eligible ? 'A rate for a skipped anniversary is missing from the table, so banking cannot be computed.' : 'Fewer than 24 full months, so no increase has been banked on these dates.');
        }
      }
    }
    maxIncreaseCents = applyBps(f.currentRentCents, totalAllowableBps);
    maxRentCents = f.currentRentCents + maxIncreaseCents;
    row(banking?.eligible ? 'Maximum increase supportable from these dates (annual + banked)' : 'Maximum increase supportable from these dates (annual only)', formatCents(maxIncreaseCents), `${formatBps(totalAllowableBps)} of ${formatCents(f.currentRentCents)}`);
    row('Maximum rent after increase', formatCents(maxRentCents));
  }
  if (haveCore) {
    row('Proposed rent', formatCents(f.proposedRentCents));
    row('Proposed increase', formatCents(increaseCents), `${formatBps(pctBps)} of current rent`);
  }

  // ---------- Allowable comparison ----------
  const claimsOther = f.reasons.length > 0 || f.additionalCharges.length > 0 || f.bankedReferenced;
  let allowableOutcome = null; // 'within' | 'within_annual' | 'above' | 'unknown_coverage_above'
  if (haveCore && maxRentCents !== null && increaseCents > 0) {
    const withinAnnual = increaseCents <= applyBps(f.currentRentCents, refRow.bps);
    const within = f.proposedRentCents <= maxRentCents;
    const hypo = !f.effectiveDate ? ' (illustration based on today\'s rate because no effective date was provided)' : '';
    if (covered) {
      if (withinAnnual) {
        allowableOutcome = 'within_annual';
        add({ id: 'allowable', title: 'Amount compared with the annual allowable increase', result: 'pass', blocking: !f.effectiveDate, detail: `The proposed increase of ${formatCents(increaseCents)} (${formatBps(pctBps)}) is within the annual allowable amount of ${formatBps(refRow.bps)}${hypo}.`, rules: ['rate_table', 'base_rent_only'] });
      } else if (within && banking?.eligible) {
        allowableOutcome = 'within';
        add({ id: 'allowable', title: 'Amount compared with the annual allowable increase', result: 'pass', blocking: !f.effectiveDate, detail: `The proposed increase of ${formatCents(increaseCents)} (${formatBps(pctBps)}) is above the annual allowable ${formatBps(refRow.bps)} but within ${formatBps(totalAllowableBps)} (annual plus banked) supportable from the dates provided. This depends on no increase having been imposed since ${formatDateLong(banking.anchor)}.`, rules: ['rate_table', 'banking_24_months', 'banking_calculation'] });
      } else {
        allowableOutcome = 'above';
        const unverifiable = f.reasons.length || f.additionalCharges.length;
        add({
          id: 'allowable', title: 'Amount compared with the annual allowable increase',
          result: unverifiable ? 'unknown' : 'fail', blocking: !!unverifiable,
          detail: `The proposed increase of ${formatCents(increaseCents)} (${formatBps(pctBps)}) is above the ${formatBps(totalAllowableBps)} supportable from the dates provided (maximum ${formatCents(maxIncreaseCents)}). ${unverifiable ? 'The notice cites other reasons or charges that RentRight cannot verify.' : 'The notice does not give a basis for the difference.'} An increase above the allowable percentage can be lawful in some circumstances, so this is a reason to ask questions, not a finding of a violation.`,
          rules: ['rate_table', 'over_allowable', 'passthroughs', ...(banking ? ['banking_24_months'] : [])],
        });
      }
    } else {
      // Coverage unknown / not covered / exemption claimed: show what would apply if covered.
      const wouldBeWithin = within;
      if (cov.level === 'unknown' || cov.level === 'exempt_claimed') {
        allowableOutcome = wouldBeWithin ? 'within_if_covered' : 'above_if_covered';
        add({
          id: 'allowable', title: 'Amount compared with the annual allowable increase (if rent controlled)',
          result: wouldBeWithin ? 'pass' : 'unknown', blocking: !wouldBeWithin,
          detail: wouldBeWithin
            ? `Coverage is not established, but the proposed ${formatBps(pctBps)} is within the ${formatBps(totalAllowableBps)} that would be allowable if the unit is rent controlled${hypo}.`
            : `If the unit is rent controlled, the amount supportable from the dates provided is ${formatBps(totalAllowableBps)} (${formatCents(maxIncreaseCents)}); the proposed ${formatBps(pctBps)} is higher. Whether that matters depends on coverage, which is not established.`,
          rules: ['rate_table'],
        });
      } else {
        allowableOutcome = 'not_covered';
        add({
          id: 'allowable', title: 'Local annual allowable increase', result: 'info', blocking: false,
          detail: `The information provided does not indicate that San Francisco's annual allowable limit applies to this unit, so it is not used as a limit. For reference, it would be ${formatBps(refRow.bps)}.`,
          rules: ['rate_table'],
        });
        if (pctBps > 500) {
          add({
            id: 'state_cap', title: 'California statewide cap (AB 1482)', result: 'unknown', blocking: true,
            detail: `A different limit may apply under California's Tenant Protection Act, which for covered units limits increases over 12 months to 5% plus the change in the cost of living (not more than 10%). The proposed ${formatBps(pctBps)} is above 5%, and RentRight did not retrieve the statute text or compute the cost-of-living figure, so it cannot say whether the cap is exceeded. Whether the Act covers this unit also depends on exemptions (for example, building age and some single-family homes and condos).`,
            rules: ['ab1482_note', 'state_cap_reference'],
          });
        } else {
          add({ id: 'state_cap', title: 'California statewide cap (AB 1482)', result: 'info', detail: 'The proposed percentage is at or below 5%, the base of the statewide formula, so it does not appear to exceed that cap if it applies. RentRight did not compute the cost-of-living figure.', rules: ['ab1482_note', 'state_cap_reference'] });
        }
      }
    }
  } else if (haveCore && increaseCents === 0) {
    add({ id: 'allowable', title: 'Amount compared with the annual allowable increase', result: 'info', detail: 'The proposed rent equals the current rent, so there is no increase to compare.' });
  }

  // ---------- Rounding up ----------
  if (covered && haveCore && maxRentCents !== null && increaseCents > 0 && f.proposedRentCents > maxRentCents) {
    const roundedUp = Math.ceil(maxRentCents / 100) * 100;
    if (f.proposedRentCents === roundedUp && roundedUp !== maxRentCents) {
      add({ id: 'rounding', title: 'Rounding', result: 'fail', detail: `The proposed rent of ${formatCents(f.proposedRentCents)} equals the maximum of ${formatCents(maxRentCents)} rounded up to the next whole dollar. The Rent Board states that rent increases cannot be rounded up to the nearest dollar.`, rules: ['base_rent_only'] });
    }
  }

  // ---------- Banked claim on the notice ----------
  if (f.bankedReferenced) {
    used.add('banking_notice_content');
    if (f.statedBankedBps !== null && banking && banking.eligible && !banking.incomplete) {
      const ok = f.statedBankedBps <= banking.bankedBps;
      add({ id: 'banked_claim', title: 'Banked increase claimed on the notice', result: ok ? 'pass' : 'fail', detail: ok ? `The notice states ${formatBps(f.statedBankedBps)} banked; the dates provided support up to ${formatBps(banking.bankedBps)}.` : `The notice states ${formatBps(f.statedBankedBps)} banked, but the dates provided support only ${formatBps(banking.bankedBps)}. A larger banked amount may be supportable by history not shown here (for example an earlier partial increase), so ask the landlord for the calculation.`, rules: ['banking_24_months', 'banking_calculation'] });
    } else {
      add({ id: 'banked_claim', title: 'Banked increase claimed on the notice', result: 'unknown', blocking: covered || cov.level === 'unknown', detail: `The notice refers to a banked increase${f.statedBankedBps !== null ? ` (${formatBps(f.statedBankedBps)})` : ''}, but ${banking && !banking.eligible ? 'the dates provided show fewer than 24 full months without an increase' : 'the date of the last increase or tenancy start was not provided'}, so it cannot be verified. Banking requires at least 24 full months without an increase and the landlord should show the calculation.`, rules: ['banking_24_months', 'banking_calculation', 'banking_notice_content'] });
    }
    if (research.rules.pending_cap) {
      add({ id: 'pending_cap', title: 'Pending legislation on banked increases', result: 'info', detail: 'The Rent Board notes proposed legislation (File No. 261020) that would limit combined banked and capital-improvement increases to 10% per year for notices on or after September 15, 2026. It states the legislation has not been enacted, so RentRight does not apply it.', rules: ['pending_cap'] });
    }
  }

  // ---------- Stated figures consistent ----------
  if (haveCore && (f.statedIncreaseCents !== null || f.statedPercentBps !== null)) {
    const problems = [];
    if (f.statedIncreaseCents !== null && f.statedIncreaseCents !== increaseCents) problems.push(`the notice states an increase of ${formatCents(f.statedIncreaseCents)} but the rents differ by ${formatCents(increaseCents)}`);
    if (f.statedPercentBps !== null && Math.abs(f.statedPercentBps - pctBps) > 5) problems.push(`the notice states ${formatBps(f.statedPercentBps)} but the rents differ by ${formatBps(pctBps)}`);
    add({ id: 'figures', title: 'Notice figures agree with each other', result: problems.length ? 'unknown' : 'pass', blocking: problems.length > 0, detail: problems.length ? `Inconsistent: ${problems.join('; ')}. Check whether a figure was misread or the notice contains an error.` : 'The stated dollar and percentage increase match the difference between current and proposed rent (percentages compared to the nearest 0.05%).', rules: ['notice_period'] });
  }

  // ---------- 12-month rule ----------
  if (f.effectiveDate && f.lastIncreaseDate) {
    const earliest = addMonths(f.lastIncreaseDate, 12);
    const ok = f.effectiveDate >= earliest;
    if (covered || cov.level === 'unknown') {
      add({ id: 'twelve_month', title: 'At least 12 months since the last increase', result: ok ? 'pass' : (covered ? 'fail' : 'unknown'), blocking: !ok && !covered, detail: ok ? `The last increase took effect ${formatDateLong(f.lastIncreaseDate)}; the earliest date for another increase is ${formatDateLong(earliest)}, which is on or before the effective date.` : `The last increase took effect ${formatDateLong(f.lastIncreaseDate)}, so the earliest date for another increase is ${formatDateLong(earliest)}, which is after the proposed effective date of ${formatDateLong(f.effectiveDate)}.${covered ? '' : ' This rule applies if the unit is rent controlled.'}`, rules: ['twelve_month'] });
    }
  } else if (covered && f.effectiveDate) {
    add({ id: 'twelve_month', title: 'At least 12 months since the last increase', result: 'unknown', detail: 'The date of the last rent increase was not provided, so the 12-month rule cannot be checked.', rules: ['twelve_month'] });
  }

  // ---------- Notice period ----------
  if (f.noticeDate && f.effectiveDate) {
    const days = daysBetween(f.noticeDate, f.effectiveDate);
    const big = pctBps !== null && pctBps > 1000;
    const base = big ? 90 : 30;
    const mailed = f.deliveryMethod === 'mail';
    const required = base + (mailed ? 5 : 0);
    let result, detail;
    if (days < required) {
      result = 'fail';
      detail = `The notice is dated ${formatDateLong(f.noticeDate)} and the increase takes effect ${formatDateLong(f.effectiveDate)}: ${days} days. The Rent Board's page says ${base}-day written notice is required${big ? ' because the increase is more than 10%' : ''}${mailed ? ', plus 5 more days if mailed' : ''} (${required} days).`;
      if (f.deliveryMethod === 'unknown' && days >= base) { result = 'unknown'; detail += ' How the notice was delivered is unknown; if it was handed over personally the minimum is met.'; }
    } else if (f.deliveryMethod === 'unknown' && days < base + 5) {
      result = 'unknown';
      detail = `${days} days between the notice date and effective date meets the ${base}-day minimum, but if the notice was mailed 5 more days are required (${base + 5}). The delivery method was not provided.`;
    } else {
      result = 'pass';
      detail = `${days} days between the notice date and effective date meets the ${required}-day requirement${big ? ' (more than 10%)' : ''}.`;
    }
    add({ id: 'notice_period', title: 'Notice period', result, blocking: false, detail: detail + ' The date the notice was actually served may differ from the date printed on it.', rules: ['notice_period', 'state_notice_reference'] });
  } else if (f.effectiveDate || f.noticeDate) {
    add({ id: 'notice_period', title: 'Notice period', result: 'unknown', detail: 'Both the notice date and the effective date are needed to check the notice period.', rules: ['notice_period'] });
  }

  // ---------- Notice contents ----------
  {
    const missingBits = [];
    if (f.statedIncreaseCents === null) missingBits.push('the dollar amount of the increase');
    if (f.statedPercentBps === null) missingBits.push('the percentage of the increase');
    if (!f.effectiveDate) missingBits.push('the effective date');
    if (f.bankedReferenced && f.statedBankedBps === null) missingBits.push('which part of the increase is banked');
    add({ id: 'notice_contents', title: 'Information the notice should state', result: missingBits.length ? 'unknown' : 'pass', blocking: false, detail: missingBits.length ? `The Rent Board's page says a notice should include the dollar amount, the percentage and the effective date (and which part is banked, if any). Not found in the information provided: ${missingBits.join('; ')}. It may be missing from the notice or just not captured.` : 'The dollar amount, percentage and effective date are all stated.', rules: ['notice_period', ...(f.bankedReferenced ? ['banking_notice_content'] : [])] });
  }

  // ---------- Additional charges ----------
  if (f.additionalCharges.length) {
    const roommate = f.additionalCharges.filter((c) => ROOMMATE_RE.test(c.description));
    if (roommate.length && covered) {
      add({ id: 'additional_charges', title: 'Additional charges on the notice', result: 'fail', detail: `The notice lists a charge that appears to relate to an additional occupant or roommate (${roommate.map((c) => `"${c.description}"`).join('; ')}). The Rent Board states a landlord cannot charge additional rent simply because a new or additional roommate has moved in, even if the lease provides for it.`, rules: ['roommate', 'base_rent_only'] });
    } else {
      add({ id: 'additional_charges', title: 'Additional charges on the notice', result: 'unknown', blocking: false, detail: `The notice lists additional charges (${f.additionalCharges.map((c) => `${c.description}${c.amountCents ? ` ${formatCents(c.amountCents)}` : ''}`).join('; ')}). The annual allowable increase applies to base rent only and excludes temporary passthroughs; ask what each charge is based on.`, rules: ['base_rent_only', 'passthroughs'] });
    }
  }
  if (f.reasons.length) {
    add({ id: 'stated_reasons', title: 'Reasons given for the increase', result: 'unknown', blocking: false, detail: `The notice gives these reasons: ${f.reasons.map((r) => `"${r}"`).join('; ')}. A stated reason does not by itself change the allowable amount; claims beyond the annual allowable amount have separate requirements that RentRight cannot verify from a notice.`, rules: ['passthroughs', 'over_allowable'] });
  }

  // ---------- Rent increase license (cannot be verified from a notice) ----------
  if (covered || cov.level === 'unknown') {
    add({ id: 'license', title: 'Rent increase license', result: 'info', detail: 'A landlord must hold a rent increase license before imposing annual allowable or banked increases. A notice does not show this, so RentRight cannot verify it; you can ask the landlord for the license information.', rules: ['rent_increase_license'] });
  }

  if (f.missingInformation.length) {
    add({ id: 'extractor_missing', title: 'Information the notice did not show', result: 'info', detail: `Not found on the notice: ${f.missingInformation.join('; ')}.` });
  }

  // ---------- Overall status ----------
  const fails = checks.filter((c) => c.result === 'fail');
  const blockers = checks.filter((c) => c.result === 'unknown' && c.blocking);
  const decreaseOnly = checks.some((c) => c.id === 'decrease');
  let status;
  if (fails.length) status = 'potential_issue';
  else if (blockers.length || decreaseOnly || !haveCore) status = 'needs_info';
  else status = 'supported';

  // ---------- Questions for the landlord ----------
  const ask = [];
  const has = (id, r) => checks.some((c) => c.id === id && (!r || r.includes(c.result)));
  if (has('allowable', ['fail', 'unknown'])) ask.push(`Please explain how the proposed increase of ${formatCents(increaseCents)} (${formatBps(pctBps)}) was calculated, including the annual allowable percentage and any banked or other permitted increases you are relying on.`);
  if (has('banked_claim', ['fail', 'unknown']) || (f.bankedReferenced && has('allowable'))) ask.push('Please provide the date of the last rent increase and a breakdown of any banked increase, showing each year banked and the percentage used.');
  if (has('twelve_month', ['fail', 'unknown'])) ask.push('Please confirm the date of the most recent rent increase and the date my current rent took effect.');
  if (has('notice_period', ['fail', 'unknown'])) ask.push('Please confirm the date and method by which the notice was served, so I can confirm the notice period.');
  if (has('notice_contents', ['unknown'])) ask.push('Please confirm the dollar amount, percentage and effective date of the increase, and which part (if any) is banked.');
  if (has('additional_charges', ['fail', 'unknown'])) ask.push('Please explain what each additional charge on the notice is for and the basis on which it is added to my rent.');
  if (has('stated_reasons')) ask.push('Please provide supporting documentation for the reasons stated on the notice.');
  if (has('figures', ['unknown'])) ask.push('The figures on the notice do not agree with each other; please confirm the correct amounts.');
  if (has('coverage', ['unknown']) || has('state_cap') || cov.level === 'exempt_claimed') ask.push(cov.level === 'exempt_claimed' ? 'Please explain the basis on which the unit is considered exempt, including any supporting documents.' : 'Please confirm whether you consider my unit subject to the San Francisco Rent Ordinance and, if not, the basis for that position (for example, the building\'s certificate of occupancy date or any exemption relied upon).');
  if (has('rounding', ['fail'])) ask.push('Please confirm how the new rent was calculated, since it appears to have been rounded up to a whole dollar.');
  if (covered || cov.level === 'unknown') ask.push('Please provide your rent increase license information.');

  // ---------- Evidence ----------
  const evidence = [];
  for (const id of used) {
    const rr = research.rules[id];
    if (!rr) continue;
    const e = { ...rr, usedBy: checks.filter((c) => c.rules?.includes(id)).map((c) => c.id) };
    if (id === 'rate_table') {
      const rowsUsed = [];
      if (refRow) rowsUsed.push(refRow);
      for (const s of banking?.skipped || []) {
        const r2 = rateOn(rows, s.date);
        if (r2 && !rowsUsed.includes(r2)) rowsUsed.push(r2);
      }
      e.passage = rowsUsed.length
        ? `Rows used from the Rent Board's Allowable Annual Rent Increases table: ${rowsUsed.map((r) => `${r.start} to ${r.end}: ${formatBps(r.bps)}`).join('; ')}.`
        : 'Allowable Annual Rent Increases table (no row was needed for this analysis).';
    }
    evidence.push(e);
  }
  evidence.sort((a, b) => (a.ruleId === 'rate_table' ? -1 : b.ruleId === 'rate_table' ? 1 : 0));

  // ---------- Narrative ----------
  const summary = buildSummary({ status, f, cov, increaseCents, pctBps, allowableOutcome, refRow, totalAllowableBps, banking, fails, blockers, haveCore });
  const checksOut = checks.filter((c) => c.result === 'pass');
  const needsChecking = checks.filter((c) => c.result === 'fail' || c.result === 'unknown');
  const notes = checks.filter((c) => c.result === 'info');

  const nextAction = {
    supported: 'No problem was found with the information provided. Keep a copy of the notice and proof of when and how you received it. If you want more certainty, you can ask the landlord for their rent increase license information and calculation using the optional letter.',
    needs_info: 'Add or correct the missing information shown under "What needs checking", then re-run the analysis. If the missing details are only available from your landlord, you can review and send the optional information-request letter yourself.',
    potential_issue: 'Review the items under "What needs checking". A reasonable next step is to ask the landlord in writing to explain their calculation (RentRight can draft this for you to edit and send yourself), and to contact the San Francisco Rent Board for free information before agreeing to or paying the increase.',
  }[status];

  return {
    engineVersion: '1.0.0',
    evaluatedAt: new Date().toISOString(),
    status, statusLabel: STATUS[status], summary,
    increase,
    coverage: { level: cov.level, applies: cov.applies, basis: cov.basis, conflicts: cov.conflicts },
    calculation: { rows: calc, annualBps: refRow?.bps ?? null, bankedBps: banking?.eligible && !banking.incomplete ? banking.bankedBps : 0, totalAllowableBps, maxIncreaseCents, maxRentCents, banking, hypothetical: !f.effectiveDate, rateRetrieval: research.rates.retrieval, rateRetrievedAt: research.rates.retrievedAt, rateNotes: research.rates.notes || [] },
    checks, checksOut, needsChecking, notes,
    evidence,
    askLandlord: ask,
    nextAction,
    disclaimer: 'RentRight provides general information based on the facts you entered and public sources. It is not legal advice and does not decide whether a rent increase is lawful.',
  };
}

function buildSummary({ status, f, cov, increaseCents, pctBps, allowableOutcome, refRow, totalAllowableBps, banking, fails, blockers, haveCore }) {
  if (!haveCore) return 'RentRight needs both the current and proposed rent to compare the increase with the rules.';
  if (increaseCents <= 0) return 'The proposed rent is not higher than the current rent, so there is no increase to analyse. Check that the figures are in the right order.';
  const inc = `${formatCents(increaseCents)} (${formatBps(pctBps)})`;
  if (status === 'supported') {
    if (allowableOutcome === 'not_covered') return `The proposed increase of ${inc} is not above the 5% base of California's statewide formula, and San Francisco's annual limit is not indicated to apply to this unit. No problem was found with the information provided.`;
    return `The proposed increase of ${inc} is within the ${formatBps(totalAllowableBps)} supportable from the dates provided${banking?.eligible ? ' (annual plus banked)' : ''}, and no problem was found with the other items checked. Some items cannot be verified from a notice; see below.`;
  }
  if (status === 'potential_issue') {
    return `The proposed increase of ${inc} has ${fails.length === 1 ? 'one item' : `${fails.length} items`} that appear${fails.length === 1 ? 's' : ''} inconsistent with the retrieved rules: ${fails.map((c) => c.title.toLowerCase()).join('; ')}. This is a reason to ask your landlord questions and review further, not a finding that the increase is unlawful.`;
  }
  return `A conclusion cannot be reached yet for the proposed increase of ${inc}: ${blockers.map((c) => c.title.toLowerCase()).join('; ') || 'more information is needed'}.`;
}
