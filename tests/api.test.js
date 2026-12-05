import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../server/config.js';
import { createDb } from '../server/db.js';
import { createAuth } from '../server/auth.js';
import { createStorage } from '../server/storage.js';
import { createApp } from '../server/app.js';
import { snapshotResearch } from '../server/research/snapshot.js';

let server, base, db, dataDir;
const quiet = { error() {}, log() {} };

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-test-'));
  const cfg = loadConfig({ NODE_ENV: 'test', DATA_DIR: dataDir, AUTH_MODE: 'local', STORAGE_MODE: 'local' });
  db = await createDb(cfg); // in-memory PGlite with the non-superuser rr_app role => RLS enforced
  const app = createApp({ cfg, db, auth: createAuth(cfg, db), storage: createStorage(cfg), researcher: { research: async () => snapshotResearch() }, logger: quiet });
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await db.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  return async (method, url, body, headers = {}) => {
    const isBuf = Buffer.isBuffer(body);
    const res = await fetch(base + url, {
      method,
      headers: { 'X-RR-Client': 'web', ...(cookie ? { Cookie: cookie } : {}), ...(body && !isBuf ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body ? (isBuf ? body : JSON.stringify(body)) : undefined,
    });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const ct = res.headers.get('content-type') || '';
    const isJson = ct.includes('json');
    return { status: res.status, headers: res.headers, json: isJson ? await res.json() : null, buf: isJson ? null : Buffer.from(await res.arrayBuffer()) };
  };
}

const SAMPLE = fs.readFileSync(new URL('../samples/fictional-notice.pdf', import.meta.url));
let alice, bob, analysisId, docId, letterId;

test('health and config are public and expose no secrets', async () => {
  const c = client();
  const h = await c('GET', '/api/health');
  assert.equal(h.status, 200);
  assert.equal(h.json.dbOk, true);
  const cfg = await c('GET', '/api/config');
  assert.equal(cfg.json.billing.enabled, false);
  assert.equal(cfg.json.sponsors.openai.configured, false);
  assert.ok(!JSON.stringify(cfg.json).includes('sk-'));
});

test('unauthenticated requests are rejected', async () => {
  const c = client();
  assert.equal((await c('GET', '/api/analyses')).status, 401);
  assert.equal((await c('POST', '/api/analyses', { inputs: {} })).status, 401);
});

test('CSRF: cookie-authenticated writes without the custom header are refused', async () => {
  alice = client();
  const s = await alice('POST', '/api/auth/signup', { email: 'alice@example.com', password: 'correct horse battery' });
  assert.equal(s.status, 201);
  const raw = await fetch(base + '/api/analyses', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(raw.status, 403);
});

test('weak passwords and duplicate signups are rejected; wrong password fails', async () => {
  const c = client();
  assert.equal((await c('POST', '/api/auth/signup', { email: 'x@example.com', password: 'short' })).status, 400);
  assert.equal((await c('POST', '/api/auth/signup', { email: 'alice@example.com', password: 'correct horse battery' })).status, 400);
  assert.equal((await c('POST', '/api/auth/signin', { email: 'alice@example.com', password: 'wrong password!!' })).status, 401);
  const ok = await c('POST', '/api/auth/signin', { email: 'alice@example.com', password: 'correct horse battery' });
  assert.equal(ok.status, 200);
});

test('upload sample notice -> extraction -> analyse -> letter -> pdf', async () => {
  const a = await alice('POST', '/api/analyses', { inputs: { lastIncreaseDate: '2025-03-01' } });
  assert.equal(a.status, 201);
  analysisId = a.json.id;
  const up = await alice('POST', `/api/analyses/${analysisId}/documents`, SAMPLE, { 'Content-Type': 'application/pdf', 'X-Filename': 'fictional-notice.pdf' });
  assert.equal(up.status, 201, JSON.stringify(up.json));
  docId = up.json.document.id;
  assert.equal(up.json.extraction.method, 'heuristic');
  const f = up.json.fields;
  assert.equal(f.landlordName, 'Fictional Fog Properties LLC');
  assert.equal(Number(f.currentRent), 2500);
  assert.equal(Number(f.proposedRent), 2625);
  assert.equal(f.effectiveDate, '2027-03-01');
  assert.equal(up.json.provenance.lastIncreaseDate, 'entered');

  const r = await alice('POST', `/api/analyses/${analysisId}/analyse`, { fields: { ...f, rentControlled: 'unknown' } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const rep = r.json.report;
  assert.ok(['supported', 'needs_info', 'potential_issue'].includes(rep.status));
  assert.ok(rep.evidence.length > 3);
  assert.ok(rep.evidence.every((e) => /^https:\/\//.test(e.sourceUrl) && e.retrievedAt && e.passage));

  const l = await alice('POST', `/api/analyses/${analysisId}/letters`, { senderName: 'Jordan Example' });
  assert.equal(l.status, 201);
  letterId = l.json.letter.id;
  assert.match(l.json.letter.body, /Fictional Fog Properties/);
  assert.doesNotMatch(l.json.letter.body, /\billegal\b|\bunlawful\b/i);

  const edit = await alice('PUT', `/api/letters/${letterId}`, { body: l.json.letter.body + '\n\nThank you.', saved: true });
  assert.equal(edit.json.letter.saved, true);
  const pdf = await alice('GET', `/api/letters/${letterId}/pdf`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.buf.slice(0, 5).toString(), '%PDF-');

  const doc = await alice('GET', `/api/analyses/${analysisId}/documents/${docId}`);
  assert.equal(doc.status, 200);
  assert.ok(doc.buf.equals(SAMPLE));
  assert.equal(doc.headers.get('cache-control'), 'private, no-store');

  const full = await alice('GET', `/api/analyses/${analysisId}`);
  assert.equal(full.json.documents.length, 1);
  assert.equal(full.json.letters.length, 1);
  const list = await alice('GET', '/api/analyses');
  assert.equal(list.json.analyses.length, 1);
});

test('analyse refuses invalid figures instead of guessing', async () => {
  const a = await alice('POST', '/api/analyses', {});
  const r = await alice('POST', `/api/analyses/${a.json.id}/analyse`, { fields: { currentRent: 'abc', proposedRent: '-5' } });
  assert.equal(r.status, 422);
  assert.ok(r.json.error.fields.length >= 1);
  await alice('DELETE', `/api/analyses/${a.json.id}`);
});

test('uploads are validated by content, not by declared type', async () => {
  const a = await alice('POST', '/api/analyses', {});
  const bad = await alice('POST', `/api/analyses/${a.json.id}/documents`, Buffer.from('<html><script>alert(1)</script></html>'), { 'Content-Type': 'application/pdf', 'X-Filename': 'x.pdf' });
  assert.equal(bad.status, 415);
  await alice('DELETE', `/api/analyses/${a.json.id}`);
});

test('authorization: another user cannot read, modify, download or delete', async () => {
  bob = client();
  assert.equal((await bob('POST', '/api/auth/signup', { email: 'bob@example.com', password: 'another long passphrase' })).status, 201);
  assert.equal((await bob('GET', '/api/analyses')).json.analyses.length, 0);
  assert.equal((await bob('GET', `/api/analyses/${analysisId}`)).status, 404);
  assert.equal((await bob('PUT', `/api/analyses/${analysisId}/inputs`, { inputs: { zip: '94110' } })).status, 404);
  assert.equal((await bob('GET', `/api/analyses/${analysisId}/documents/${docId}`)).status, 404);
  assert.equal((await bob('DELETE', `/api/analyses/${analysisId}/documents/${docId}`)).status, 404);
  assert.equal((await bob('GET', `/api/letters/${letterId}/pdf`)).status, 404);
  assert.equal((await bob('PUT', `/api/letters/${letterId}`, { body: 'overwritten by bob, long enough' })).status, 404);
  assert.equal((await bob('DELETE', `/api/letters/${letterId}`)).status, 404);
  assert.equal((await bob('POST', `/api/analyses/${analysisId}/letters`, {})).status, 404);
  assert.equal((await bob('DELETE', `/api/analyses/${analysisId}`)).status, 404);
  assert.equal((await alice('GET', `/api/analyses/${analysisId}`)).status, 200); // still intact
});

test('row-level security blocks cross-user access even with an unfiltered query', async () => {
  const other = '00000000-0000-0000-0000-000000000001';
  const rows = await db.withUser(other, (tx) => tx.query('SELECT id FROM analyses'));
  assert.equal(rows.rows.length, 0);
  const total = await db.system((tx) => tx.query('SELECT count(*)::int AS n FROM analyses'));
  assert.ok(total.rows[0].n >= 1);
  await assert.rejects(db.withUser(other, (tx) => tx.query("INSERT INTO analyses (user_id, title) VALUES ('00000000-0000-0000-0000-000000000002','x')")));
});

test('checkout is not implemented and says so', async () => {
  const r = await alice('POST', `/api/analyses/${analysisId}/checkout`, {});
  assert.equal(r.status, 501);
  assert.equal(r.json.error.code, 'payments_not_enabled');
});

test('delete removes the analysis, its documents, letters and stored file', async () => {
  const uploads = path.join(dataDir, 'uploads');
  const files = () => (fs.existsSync(uploads) ? fs.readdirSync(uploads, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).length : 0);
  assert.equal(files(), 1);
  const d = await alice('DELETE', `/api/analyses/${analysisId}`);
  assert.equal(d.status, 200);
  assert.equal(files(), 0);
  assert.equal((await alice('GET', `/api/analyses/${analysisId}`)).status, 404);
  const left = await db.system((tx) => tx.query('SELECT (SELECT count(*) FROM documents WHERE analysis_id=$1)::int d, (SELECT count(*) FROM letters WHERE analysis_id=$1)::int l, (SELECT count(*) FROM evidence WHERE analysis_id=$1)::int e', [analysisId]));
  assert.deepEqual(left.rows[0], { d: 0, l: 0, e: 0 });
});

test('signing out clears the session cookie', async () => {
  const r = await alice('POST', '/api/auth/signout', {});
  const sc = r.headers.get('set-cookie') || '';
  assert.match(sc, /rr_session=;/);
  assert.match(sc, /Max-Age=0|Expires=/i);
  assert.equal((await fetch(base + '/api/analyses')).status, 401);
});

test('native mobile clients (ios, android): token is returned in the body and works as a Bearer header without cookies', async () => {
  const email = `ios-${Date.now()}@example.com`;
  const signup = await fetch(base + '/api/auth/signup', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-RR-Client': 'android' }, body: JSON.stringify({ email, password: 'a-long-test-password' }) });
  assert.equal(signup.status, 201);
  const { token, user } = await signup.json();
  assert.ok(token && user.id);
  const web = await fetch(base + '/api/auth/signin', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-RR-Client': 'web' }, body: JSON.stringify({ email, password: 'a-long-test-password' }) });
  assert.equal((await web.json()).token, undefined, 'browser clients never receive the token in JSON');
  const me = await fetch(base + '/api/me', { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).user.id, user.id);
  const created = await fetch(base + '/api/analyses', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(created.status, 201, 'Bearer auth satisfies the CSRF header requirement');
  const bad = await fetch(base + '/api/me', { headers: { Authorization: 'Bearer not-a-token' } });
  assert.equal(bad.status, 401);
});

test('native Google flow marks the browser session and redirects errors to the app scheme', async () => {
  const r = await fetch(base + '/api/auth/google?app=android', { redirect: 'manual' });
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), 'rentright://auth?error=google_unavailable'); // local auth has no Google provider
  const cb = await fetch(base + '/api/auth/callback?lc_error=access_denied', { redirect: 'manual', headers: { Cookie: 'rr_native=1' } });
  assert.equal(cb.status, 302);
  assert.equal(cb.headers.get('location'), 'rentright://auth?error=access_denied');
  const web = await fetch(base + '/api/auth/callback?lc_error=access_denied', { redirect: 'manual' });
  assert.match(web.headers.get('location'), /^\/#\/auth/);
});

test('demo: no account needed, runs the fictional sample, stores nothing, never calls it illegal', async () => {
  const c = client(); // no session
  const info = await c('GET', '/api/demo');
  assert.equal(info.status, 200);
  assert.match(info.json.banner, /FICTIONAL SAMPLE/);
  assert.match(info.json.noticeText, /Fictional Fog Properties LLC/);

  const run = await c('POST', '/api/demo/run', {});
  assert.equal(run.status, 200, JSON.stringify(run.json));
  const { fields, report, letter, extraction } = run.json;
  assert.equal(run.json.demo, true);
  assert.equal(fields.landlordName, 'Fictional Fog Properties LLC');
  // Independent arithmetic: 2500.00 -> 2625.00 is +125.00, exactly 5.00%.
  assert.equal(report.increase.currentRentCents, 250000);
  assert.equal(report.increase.proposedRentCents, 262500);
  assert.equal(report.increase.increaseCents, 12500);
  assert.equal(report.increase.percentBps, 500);
  assert.equal(report.status, 'needs_info', 'coverage was not given, so the engine must not decide');
  assert.ok(report.evidence.length > 0 && report.evidence.every((e) => /^https?:\/\//.test(e.sourceUrl)));
  assert.ok(!/illegal|unlawful/i.test(JSON.stringify(report.summary ?? report.statusLabel ?? '')));
  assert.match(letter.body, /Fictional Fog Properties LLC/);
  assert.equal(letter.generatedBy, 'template');
  assert.equal(extraction.method, 'heuristic'); // no OpenAI key in the test config, and it says so
  assert.ok(report.research.offlineFallback !== undefined);

  // Nothing was persisted for anyone, and the real routes still need a login.
  assert.equal((await c('GET', '/api/analyses')).status, 401);
});

test('demo: choosing "rent controlled" changes the analysis, using the user\'s stated assumption', async () => {
  const c = client();
  const unknown = await c('POST', '/api/demo/run', { rentControlled: 'unknown' });
  const yes = await c('POST', '/api/demo/run', { rentControlled: 'yes' });
  assert.equal(yes.status, 200);
  assert.equal(yes.json.rentControlled, 'yes');
  assert.equal(yes.json.fields.rentControlled, 'yes');
  const cov = (r) => r.json.report.checks.find((x) => x.id === 'coverage').result;
  assert.equal(cov(unknown), 'unknown');
  assert.equal(cov(yes), 'pass', 'an assumed coverage must change the coverage check');
  assert.equal(yes.json.report.coverage.level, 'established');
  assert.match(yes.json.report.coverage.basis.join(' '), /not independently verified/);
  // 5% is above the 3.90% supportable (2.30% + 1.60% banked, max $97.50). Once coverage is assumed, the roommate fee on the
  // notice is a concrete, sourced finding, so the status becomes a potential issue - "requires further review", never "illegal".
  const allowable = yes.json.report.checks.find((x) => x.id === 'allowable');
  assert.match(allowable.detail || allowable.text || '', /\$97\.50/);
  const charges = yes.json.report.checks.find((x) => x.id === 'additional_charges');
  assert.equal(charges.result, 'fail');
  assert.match(charges.detail, /roommate/i);
  assert.equal(yes.json.report.status, 'potential_issue');
  assert.ok(!/illegal|unlawful/i.test(JSON.stringify(yes.json.report.statusLabel ?? yes.json.report.summary ?? '')));
  // The same notice with coverage unknown must not reach that conclusion.
  assert.equal(unknown.json.report.checks.find((x) => x.id === 'additional_charges').result, 'unknown');
  assert.equal(unknown.json.report.status, 'needs_info');
  const bogus = await c('POST', '/api/demo/run', { rentControlled: 'maybe; drop table' });
  assert.equal(bogus.json.rentControlled, 'unknown', 'unrecognised values are ignored');
});

test('demo: rate limited per client', async () => {
  const c = client();
  let last;
  for (let i = 0; i < 9; i++) last = await c('POST', '/api/demo/run', {});
  assert.equal(last.status, 429);
});
