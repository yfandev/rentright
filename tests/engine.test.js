// Rules-engine tests. Expected values are computed by hand in the tests (plain arithmetic),
// not by calling the engine's own helpers, so they are independent checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { run, byId, research } from './helpers.js';
import { rateOn } from '../server/engine/rates.js';

const base = { currentRent: '2500', proposedRent: '2540', noticeDate: '2026-12-01', effectiveDate: '2027-03-01', lastIncreaseDate: '2026-03-01', rentControlled: 'yes', buildYear: 1965 };

test('1. rent-controlled, increase within the annual allowable amount -> supported', () => {
  const r = run(base);
  assert.equal(r.status, 'supported');
  assert.equal(byId(r, 'allowable').result, 'pass');
  assert.equal(r.calculation.annualBps, 230);
  assert.equal(r.calculation.maxIncreaseCents, 5750); // 2500 * 2.3% = 57.50
});

test('2. increase above allowable with no basis -> potential issue (never "illegal")', () => {
  const r = run({ ...base, proposedRent: '2700' }); // +8%
  assert.equal(r.status, 'potential_issue');
  assert.equal(byId(r, 'allowable').result, 'fail');
  const text = JSON.stringify(r).replace(/unlawful rent increase/gi, '');
  assert.ok(!/\billegal/i.test(text), 'report must not call the increase illegal');
  assert.ok(r.askLandlord.length > 0);
});

test('3. official banking example: 3.6% + 1.7% banked + 1.4% annual = 6.7% of $1,300 = $87.10', () => {
  const raw = { currentRent: '1300', proposedRent: '1387.10', noticeDate: '2025-05-01', effectiveDate: '2025-08-01', lastIncreaseDate: '2022-08-01', rentControlled: 'yes' };
  const ok = run(raw);
  assert.equal(ok.calculation.annualBps, 140);
  assert.equal(ok.calculation.bankedBps, 530);
  assert.equal(ok.calculation.totalAllowableBps, 670);
  assert.equal(ok.calculation.maxIncreaseCents, 8710);
  assert.equal(ok.status, 'supported');
  const over = run({ ...raw, proposedRent: '1387.11' });
  assert.equal(over.status, 'potential_issue'); // one cent over
});

test('4. banking claimed with fewer than 24 full months since last increase -> not banked', () => {
  const r = run({ ...base, lastIncreaseDate: '2025-09-01', proposedRent: '2600', bankedPercent: '3' }); // 18 months
  assert.equal(r.calculation.bankedBps, 0);
  assert.equal(byId(r, 'banked_claim').result, 'unknown');
  assert.equal(r.status, 'potential_issue');
});

test('4b. exactly 24 full months banks exactly one skipped increase (3/1/2026 rate)', () => {
  const r = run({ ...base, lastIncreaseDate: '2025-03-01' });
  assert.equal(r.calculation.banking.anniversaries, 2);
  assert.equal(r.calculation.banking.skipped.length, 1);
  assert.equal(r.calculation.banking.skipped[0].date, '2026-03-01');
  assert.equal(r.calculation.bankedBps, 160); // 1.6% in effect 3/1/26 - 2/28/27
  assert.equal(r.calculation.totalAllowableBps, 160 + 230);
});

test('5. missing current rent -> needs more information', () => {
  const r = run({ ...base, currentRent: '' });
  assert.equal(r.status, 'needs_info');
  assert.equal(byId(r, 'information').result, 'unknown');
});

test('6. built after 1979 with a large increase -> local limit not used, needs information', () => {
  const r = run({ ...base, rentControlled: 'unknown', buildYear: 1988, proposedRent: '2700' });
  assert.equal(r.coverage.level, 'not_covered');
  assert.equal(r.status, 'needs_info');
  assert.equal(byId(r, 'state_cap').result, 'unknown');
  assert.equal(byId(r, 'allowable').result, 'info');
});

test('7. notice period too short -> potential issue', () => {
  const r = run({ ...base, noticeDate: '2027-02-10' }); // 19 days
  assert.equal(byId(r, 'notice_period').result, 'fail');
  assert.equal(r.status, 'potential_issue');
});

test('8. increase above 10% needs 90 days notice (and +5 if mailed)', () => {
  const big = { ...base, proposedRent: '2800', lastIncreaseDate: '2020-03-01' }; // 12%
  assert.equal(byId(run({ ...big, noticeDate: '2026-12-30' }), 'notice_period').result, 'fail'); // 61 days
  assert.equal(byId(run({ ...big, noticeDate: '2026-12-01' }), 'notice_period').result, 'pass'); // 90 days
  const mailed = run({ ...base, deliveryMethod: 'mail', noticeDate: '2027-01-28' }); // 32 days, mailed needs 35
  assert.equal(byId(mailed, 'notice_period').result, 'fail');
});

test('9. less than 12 months since the last increase -> potential issue', () => {
  const r = run({ ...base, lastIncreaseDate: '2026-04-15' });
  assert.equal(byId(r, 'twelve_month').result, 'fail');
  assert.equal(r.status, 'potential_issue');
});

test('10. effective date picks the rate in effect that day (boundary at March 1)', () => {
  assert.equal(rateOn(research.rates.rows, '2027-02-28').bps, 160);
  assert.equal(rateOn(research.rates.rows, '2027-03-01').bps, 230);
  const before = run({ ...base, effectiveDate: '2027-02-28', lastIncreaseDate: '2026-02-28' });
  assert.equal(before.calculation.annualBps, 160);
  assert.equal(before.calculation.maxIncreaseCents, 4000);
});

test('unknown coverage never assumes rent control; shows what applies if covered', () => {
  const r = run({ ...base, rentControlled: 'unknown', buildYear: '' });
  assert.equal(r.coverage.level, 'unknown');
  assert.match(byId(r, 'allowable').title, /if rent controlled/);
  assert.notEqual(byId(r, 'coverage').result, 'pass');
});

test('location alone (no year, no status) is not coverage', () => {
  const r = run({ ...base, rentControlled: 'unknown', buildYear: '', address: '100 Main St, San Francisco', zip: '94110', proposedRent: '2700' });
  assert.equal(r.coverage.level, 'unknown');
  assert.equal(r.status, 'needs_info');
});

test('single-family home with tenancy from 1996 is not rent controlled', () => {
  const r = run({ ...base, rentControlled: 'unknown', buildYear: 1950, unitType: 'single_family', tenancyStartDate: '2005-06-01' });
  assert.equal(r.coverage.level, 'not_covered');
});

test('user says rent controlled but building is from 1990 -> conflict, needs info', () => {
  const r = run({ ...base, buildYear: 1990 });
  assert.equal(r.coverage.level, 'unknown');
  assert.ok(r.coverage.conflicts.length);
  assert.notEqual(r.status, 'supported');
});

test('rounding up to the next whole dollar is flagged', () => {
  const raw = { currentRent: '1234.57', proposedRent: '1255', noticeDate: '2026-12-01', effectiveDate: '2027-03-01', lastIncreaseDate: '2026-03-01', rentControlled: 'yes' };
  // 1234.57 * 2.3% = 28.39511 -> 28.40; max rent 1262.97; rounded up = 1263.00
  assert.equal(byId(run(raw), 'rounding'), undefined);
  const r2 = run({ ...raw, proposedRent: '1263' });
  assert.equal(r2.calculation.maxRentCents, 126297);
  assert.equal(byId(r2, 'rounding').result, 'fail');
});

test('roommate surcharge on a covered unit is flagged; other charges are only questions', () => {
  const a = run({ ...base, additionalCharges: [{ description: 'Additional occupant fee', amount: '75' }] });
  assert.equal(byId(a, 'additional_charges').result, 'fail');
  const b = run({ ...base, additionalCharges: [{ description: 'Parking', amount: '75' }] });
  assert.equal(byId(b, 'additional_charges').result, 'unknown');
});

test('exemption claims are never accepted or rejected, only questioned', () => {
  const r = run({ ...base, rentControlled: 'unknown', buildYear: '', proposedRent: '2700', exemptionClaimed: 'Landlord says unit is exempt' });
  assert.equal(r.coverage.level, 'exempt_claimed');
  assert.equal(r.status, 'needs_info');
});

test('banked increases are not invented when dates are missing', () => {
  const r = run({ ...base, lastIncreaseDate: '', proposedRent: '2700' });
  assert.equal(r.calculation.bankedBps, 0);
  assert.equal(r.calculation.banking, null);
});

test('stated figures that disagree with the rents are surfaced, not silently trusted', () => {
  const r = run({ ...base, increaseAmount: '50', increasePercent: '2' });
  assert.equal(byId(r, 'figures').result, 'unknown');
  assert.equal(r.status, 'needs_info');
});

test('every evidence record carries source, date and passage; paraphrases are labelled', () => {
  const r = run({ ...base, rentControlled: 'unknown', buildYear: 1990, proposedRent: '2700' });
  assert.ok(r.evidence.length > 0);
  for (const e of r.evidence) {
    assert.match(e.sourceUrl, /^https:\/\//);
    assert.ok(e.retrievedAt && e.sourceTitle && e.passage);
    if (e.passageKind === 'paraphrase') assert.equal(e.retrieval, 'reference');
  }
  const rt = r.evidence.find((e) => e.ruleId === 'rate_table');
  assert.match(rt.passage, /2027-03-01 to 2028-02-29: 2\.30%/);
});

test('pending (not enacted) 10% banked cap is mentioned but not applied', () => {
  const r = run({ currentRent: '1300', proposedRent: '1387.10', noticeDate: '2025-05-01', effectiveDate: '2025-08-01', lastIncreaseDate: '2022-08-01', rentControlled: 'yes', bankedPercent: '5.3' });
  assert.equal(r.calculation.totalAllowableBps, 670);
  assert.equal(byId(r, 'pending_cap').result, 'info');
  assert.equal(byId(r, 'banked_claim').result, 'pass');
});

test('hypothetical: no effective date illustrates with todays rate and is labelled', () => {
  const r = run({ currentRent: '2000', proposedRent: '2030', rentControlled: 'yes' }, '2026-12-04');
  assert.equal(r.calculation.hypothetical, true);
  assert.equal(r.status, 'needs_info');
  assert.equal(r.calculation.annualBps, 160);
});
