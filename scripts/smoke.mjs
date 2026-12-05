// End-to-end smoke test against a running deployment (local or hosted).
//   node scripts/smoke.mjs https://rentright-42a8fed2.apps.lingcode.app
// Creates two throwaway users, exercises the whole workflow, checks cross-user isolation,
// then deletes what it created. Exits non-zero on the first failed check.
import fs from 'node:fs';

const BASE = (process.argv[2] || 'http://localhost:8080').replace(/\/$/, '');
let failures = 0;
const ok = (cond, label, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!cond) failures++; };

class Client {
  constructor() { this.cookie = ''; }
  async call(method, url, body, headers = {}) {
    const opts = { method, headers: { 'X-RR-Client': 'smoke', ...headers } };
    if (this.cookie) opts.headers.Cookie = this.cookie;
    if (body instanceof Uint8Array) opts.body = body;
    else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    const res = await fetch(BASE + url, opts);
    const sc = res.headers.getSetCookie?.() || [];
    for (const c of sc) { const kv = c.split(';')[0]; if (kv.startsWith('rr_session=')) this.cookie = kv.endsWith('=') ? '' : kv; }
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json().catch(() => null) : Buffer.from(await res.arrayBuffer());
    return { status: res.status, data, headers: res.headers };
  }
}

const stamp = Date.now();
const pw = 'smoke-test-password-' + stamp;
const A = new Client();
const B = new Client();

const health = await A.call('GET', '/api/health');
ok(health.status === 200 && health.data.dbOk, 'health: database reachable', JSON.stringify(health.data));

for (const [c, tag] of [[A, 'a'], [B, 'b']]) {
  const r = await c.call('POST', '/api/auth/signup', { email: `smoke-${tag}-${stamp}@example.com`, password: pw });
  ok(r.status === 200 || r.status === 201, `signup user ${tag}`, `HTTP ${r.status}`);
}
const me = await A.call('GET', '/api/me');
ok(me.status === 200 && !!me.data?.user?.id, 'session cookie authenticates /api/me');
ok((await new Client().call('GET', '/api/analyses')).status === 401, 'anonymous request rejected (401)');

const created = await A.call('POST', '/api/analyses', {});
const id = created.data?.analysis?.id || created.data?.id;
ok(created.status < 300 && !!id, 'create analysis', `id=${id}`);

const pdf = fs.readFileSync(new URL('../samples/fictional-notice.pdf', import.meta.url));
const up = await A.call('POST', `/api/analyses/${id}/documents`, new Uint8Array(pdf), { 'Content-Type': 'application/pdf', 'X-Filename': 'fictional-notice.pdf' });
ok(up.status < 300, 'upload sample notice (private storage)', `HTTP ${up.status}`);
const docId = up.data?.document?.id || up.data?.docId;
const fields = up.data?.extraction?.fields || up.data?.fields || {};
console.log('      extraction method:', up.data?.extraction?.method || up.data?.method);
ok(Number(fields.currentRent) === 2500 && Number(fields.proposedRent) === 2625, 'extracted $2,500 -> $2,625 from the PDF', JSON.stringify({ c: fields.currentRent, p: fields.proposedRent }));

const conf = {
  ...fields, lastIncreaseDate: '2025-03-01', zip: fields.zip || '94110',
};
const an = await A.call('POST', `/api/analyses/${id}/analyse`, { fields: conf });
ok(an.status === 200, 'analyse', `HTTP ${an.status} ${an.status !== 200 ? JSON.stringify(an.data) : ''}`);
const report = an.data?.report || an.data;
console.log('      status:', report?.status, '| research:', JSON.stringify({ live: report?.research?.liveRules, total: report?.research?.totalRules, offline: report?.research?.offlineFallback }));
ok(['supported', 'needs_info', 'potential_issue'].includes(report?.status), 'report has a valid status');
ok(Array.isArray(report?.evidence) && report.evidence.length > 3, 'report has evidence', `${report?.evidence?.length} items`);
ok(report?.evidence?.every((e) => /^https:\/\//.test(e.sourceUrl)), 'every evidence item has an https source URL');

const letter = await A.call('POST', `/api/analyses/${id}/letters`, { senderName: 'Jordan Example' });
const lid = letter.data?.letter?.id || letter.data?.id;
ok(letter.status < 300 && !!lid, 'generate letter', `HTTP ${letter.status}`);
const lpdf = await A.call('GET', `/api/letters/${lid}/pdf`);
ok(lpdf.status === 200 && Buffer.isBuffer(lpdf.data) && lpdf.data.slice(0, 5).toString() === '%PDF-', 'letter PDF downloads and is a PDF', `${lpdf.data?.length} bytes`);
const dl = await A.call('GET', `/api/analyses/${id}/documents/${docId}`);
ok(dl.status === 200 && Buffer.isBuffer(dl.data) && dl.data.slice(0, 5).toString() === '%PDF-', 'stored document downloads back for its owner');

// ---- cross-user isolation ----
ok((await B.call('GET', `/api/analyses/${id}`)).status === 404, 'user B cannot read user A analysis');
ok((await B.call('GET', `/api/analyses/${id}/documents/${docId}`)).status === 404, 'user B cannot read user A document');
ok((await B.call('GET', `/api/letters/${lid}/pdf`)).status === 404, 'user B cannot read user A letter');
ok((await B.call('DELETE', `/api/analyses/${id}`)).status === 404, 'user B cannot delete user A analysis');
const listB = await B.call('GET', '/api/analyses');
ok(JSON.stringify(listB.data).indexOf(id) === -1, 'user B history does not list user A analysis');

ok((await A.call('POST', `/api/analyses/${id}/checkout`, {})).status === 501, 'checkout is not implemented (501), no fake payment');

// ---- cleanup: owner deletes everything ----
const del = await A.call('DELETE', `/api/analyses/${id}`);
ok(del.status < 300, 'owner deletes analysis (cascade)', `HTTP ${del.status}`);
ok((await A.call('GET', `/api/analyses/${id}`)).status === 404, 'deleted analysis is gone');

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll smoke checks passed');
process.exit(failures ? 1 : 0);
