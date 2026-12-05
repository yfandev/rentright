import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toCents, formatCents, applyBps, pctChangeBps, toBps } from '../server/engine/money.js';
import { fullMonthsBetween, addMonths, isValidISO, daysBetween } from '../server/engine/dates.js';
import { parseRateTable, SEED_RATES, validateRateTable, rateOn } from '../server/engine/rates.js';
import { extractFromText, parseDateText } from '../server/extraction/heuristic.js';
import { sanitizeModelOutput, extractWithOpenAI } from '../server/extraction/openai.js';
import { buildLetter, polishIsSafe, polishLetter } from '../server/letter.js';
import { letterToPdf } from '../server/pdf-letter.js';
import { validateCredentials } from '../server/auth.js';
import { sniffMime, objectPath } from '../server/storage.js';
import { pickFields, mergeInputsWithExtraction } from '../server/validate.js';
import { normalizeFacts } from '../server/engine/facts.js';
import { SAMPLE_LINES } from '../samples/notice-content.js';
import { run } from './helpers.js';

// ---- independent arithmetic (no engine code involved in the expected values) ----
test('money: parsing and half-up rounding on exact cent boundaries', () => {
  assert.equal(toCents('$2,500.00'), 250000);
  assert.equal(toCents('1300'), 130000);
  assert.equal(toCents('abc'), null);
  assert.equal(formatCents(8710), '$87.10');
  assert.equal(applyBps(130000, 670), 8710); // 6.7% of $1,300.00 = $87.10 (Rent Board worked example)
  assert.equal(applyBps(250000, 230), 5750); // 2.3% of $2,500 = $57.50
  assert.equal(applyBps(10001, 50), 50); // 50.005 -> 50 (below half)
  assert.equal(applyBps(10010, 50), 50); // 50.05 -> 50
  assert.equal(applyBps(10030, 50), 50); // 50.15 -> 50
  assert.equal(applyBps(10100, 50), 51); // 50.5 -> 51 (half up)
  assert.equal(pctChangeBps(250000, 262500), 500);
  assert.equal(pctChangeBps(100000, 100001), 0);
  assert.equal(toBps('5.00'), 500);
  assert.equal(toBps('1.6%'), 160);
});

test('dates: whole-month counting never rounds up', () => {
  assert.equal(fullMonthsBetween('2025-03-01', '2027-03-01'), 24);
  assert.equal(fullMonthsBetween('2025-03-01', '2027-02-28'), 23);
  assert.equal(fullMonthsBetween('2025-01-31', '2025-02-27'), 0);
  assert.equal(fullMonthsBetween('2025-01-31', '2025-02-28'), 1); // month-end anniversary clamps to the last day, same as addMonths
  assert.equal(fullMonthsBetween('2025-01-31', '2025-03-31'), 2);
  assert.equal(addMonths('2025-01-31', 1), '2025-02-28');
  assert.equal(isValidISO('2026-02-29'), false);
  assert.equal(isValidISO('2028-02-29'), true);
  assert.equal(daysBetween('2026-12-01', '2027-03-01'), 90);
});

test('rate table: seed rows are contiguous and period boundaries resolve correctly', () => {
  assert.deepEqual(validateRateTable(SEED_RATES).filter((p) => /overlap/i.test(p)), []);
  assert.equal(rateOn(SEED_RATES, '2027-02-28').bps, 160);
  assert.equal(rateOn(SEED_RATES, '2027-03-01').bps, 230);
  const rows = parseRateTable('Allowable Annual Rent Increases\n3/1/2026 - 2/28/2027 1.6%\n3/1/2027 - 2/29/2028 2.3%');
  assert.ok(Array.isArray(rows));
});

// ---- extraction ----
const sampleText = SAMPLE_LINES.map((l) => l.t).join('\n');

test('heuristic extractor reads the fictional sample notice', () => {
  const r = extractFromText(sampleText);
  assert.equal(r.method, 'heuristic');
  assert.equal(r.fields.landlordName, 'Fictional Fog Properties LLC');
  assert.equal(r.fields.tenantName, 'Jordan Example');
  assert.equal(Number(r.fields.currentRent), 2500);
  assert.equal(Number(r.fields.proposedRent), 2625);
  assert.equal(r.fields.noticeDate, '2026-12-01');
  assert.equal(r.fields.effectiveDate, '2027-03-01');
  assert.equal(r.fields.zip, '94110');
  assert.equal(r.fields.deliveryMethod, 'mail');
  assert.ok(r.fields.additionalCharges.some((c) => /parking/i.test(c.description) && Number(c.amount) === 75));
});

test('heuristic extractor does not invent fields from unrelated text', () => {
  const r = extractFromText('Grocery list: eggs, milk, bread. Call mom on Tuesday.');
  assert.ok(r.fields.currentRent == null);
  assert.ok(r.fields.proposedRent == null);
  assert.ok(r.missingInformation.length > 0);
});

test('date text parsing', () => {
  assert.equal(parseDateText('March 1, 2027'), '2027-03-01');
  assert.equal(parseDateText('3/1/2027'), '2027-03-01');
  assert.equal(parseDateText('not a date'), null);
});

test('OpenAI output is sanitised and an API failure is reported, not hidden', async () => {
  const clean = sanitizeModelOutput({ currentRent: 2500, proposedRent: 'DROP TABLE', landlordName: 'X'.repeat(500), bogusField: 'x' });
  assert.equal(clean.bogusField, undefined);
  assert.equal(clean.fields.bogusField, undefined);
  assert.equal(clean.fields.currentRent, '2500.00');
  assert.equal(clean.fields.proposedRent, null);
  assert.ok(clean.fields.landlordName.length <= 200);
  const fakeOk = async () => ({ ok: true, status: 200, json: async () => ({ model: 'm', choices: [{ message: { content: JSON.stringify({ landlordName: 'Acme', currentRent: 1000, proposedRent: 1050, reasons: [], additionalCharges: [], missingInformation: [] }) } }] }) });
  const ok = await extractWithOpenAI({ buffer: Buffer.from('x'), mime: 'image/png', filename: 'a.png' }, { apiKey: 'test', fetchImpl: fakeOk });
  assert.equal(ok.ok, true);
  assert.equal(ok.fields.landlordName, 'Acme');
  const fakeBad = async () => ({ ok: false, status: 500, json: async () => ({ error: { message: 'boom' } }) });
  const bad = await extractWithOpenAI({ buffer: Buffer.from('x'), mime: 'image/png', filename: 'a.png' }, { apiKey: 'test', fetchImpl: fakeBad });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /500/);
  const fakeJunk = async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'not json' } }] }) });
  assert.equal((await extractWithOpenAI({ buffer: Buffer.from('x'), mime: 'image/png' }, { apiKey: 'test', fetchImpl: fakeJunk })).ok, false);
});

// ---- letters ----
test('letter is specific, non-accusatory and cites sources', () => {
  const raw = { landlordName: 'Acme Homes', address: '1 Test St, San Francisco, CA 94110', currentRent: 2500, proposedRent: 2625, noticeDate: '2026-12-01', effectiveDate: '2027-03-01', lastIncreaseDate: '2025-03-01', buildYear: 1950, deliveryMethod: 'mail', additionalCharges: [{ description: 'Parking', amount: 75 }] };
  const report = run(raw);
  const facts = normalizeFacts({ deliveryMethod: 'personal', ...raw }).facts;
  const body = buildLetter(report, facts, { today: '2026-12-04', senderName: 'Pat Tenant' });
  assert.match(body, /Acme Homes/);
  assert.match(body, /\$2,625\.00/);
  assert.match(body, /https:\/\/www\.sf\.gov\//);
  assert.match(body, /My questions:\n1\. /); // numbered, specific questions
  assert.doesNotMatch(body, /\b(illegal|unlawful|violat\w+|fraud\w*|you must|we will sue)\b/i);
});

test('AI polish guard rejects changed numbers, dropped URLs and accusations', async () => {
  const original = 'Dear Acme,\n\nThe notice proposes $2,625.00 effective March 1, 2027. Please explain the calculation. See https://www.sf.gov/x\n\nThank you,\nPat';
  assert.equal(polishIsSafe(original, original.replace('2,625', '2,725')), false);
  assert.equal(polishIsSafe(original, original.replace('https://www.sf.gov/x', '')), false);
  assert.equal(polishIsSafe(original, original + '\n\nThis is illegal and you are lying.'), false);
  assert.equal(polishIsSafe(original, original.replace('Please explain', 'Kindly explain')), true); // tone edits are fine; facts are what is locked
  const fakeUnsafe = async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: original.replace('2,625', '9,999') } }] }) });
  const r = await polishLetter(original, { apiKey: 'k', fetchImpl: fakeUnsafe });
  assert.equal(r.generatedBy, 'template');
  assert.equal(r.body, original);
  const none = await polishLetter(original, { apiKey: '' });
  assert.equal(none.generatedBy, 'template');
});

test('PDF generation produces a valid, non-trivial PDF', async () => {
  const pdf = await letterToPdf('Dear Acme,\n\nA short letter.\n\nSincerely,\nPat');
  assert.equal(pdf.slice(0, 5).toString(), '%PDF-');
  assert.ok(pdf.length > 1000);
  assert.match(pdf.slice(-1024).toString('latin1'), /%%EOF/);
});

// ---- validation / security helpers ----
test('credential validation', () => {
  assert.throws(() => validateCredentials('nope', 'longenoughpw'));
  assert.throws(() => validateCredentials('a@b.co', 'short'));
  assert.deepEqual(validateCredentials('  A@B.co ', 'longenoughpw'), { email: 'a@b.co', password: 'longenoughpw' });
});

test('upload sniffing trusts bytes, not names, and storage paths cannot escape', () => {
  assert.equal(sniffMime(Buffer.from('%PDF-1.7\n1 0 obj')), 'application/pdf');
  assert.equal(sniffMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])), 'image/png');
  assert.equal(sniffMime(Buffer.from('<html>not a pdf at all</html>')), null);
  assert.equal(sniffMime(Buffer.from('MZ\x90\x00 executable bytes here')), null);
  const p = objectPath('u1', 'a1', 'd1', '../../etc/passwd');
  assert.ok(p.split('/').every((seg) => seg !== '..' && seg !== '.'));
  assert.equal(p.split('/').length, 3); // traversal characters cannot create extra path segments
});

test('pickFields drops unknown keys and non-scalar values; merge reports conflicts', () => {
  const f = pickFields({ currentRent: '2500', evil: 'x', proposedRent: { $gt: 1 }, reasons: ['a', 5] });
  assert.deepEqual(Object.keys(f).sort(), ['currentRent', 'reasons']);
  assert.deepEqual(f.reasons, ['a']);
  const m = mergeInputsWithExtraction({ currentRent: '2400' }, { currentRent: '2500', proposedRent: '2600' }, toCents);
  assert.equal(m.fields.currentRent, '2400');
  assert.equal(m.provenance.currentRent, 'entered');
  assert.equal(m.provenance.proposedRent, 'notice');
  assert.equal(m.conflicts.length, 1);
});

test('facts validation rejects nonsense instead of guessing', () => {
  const { errors } = normalizeFacts({ currentRent: 'free', proposedRent: '-1', effectiveDate: '2027-13-45', buildYear: '3000' });
  const bad = errors.map((e) => e.field).sort();
  assert.deepEqual(bad, ['buildYear', 'currentRent', 'effectiveDate', 'proposedRent']);
});
