// HTTP API. All /api routes except health/config/auth require a signed-in user; every data
// route re-checks ownership in the store (user_id filter + row-level security).

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { AuthError, sessionCookie, rateLimiter } from './auth.js';
import * as store from './store.js';
import { objectPath, sniffMime } from './storage.js';
import { extractDocument } from './extraction/index.js';
import { extractFromText } from './extraction/heuristic.js';
import { normalizeFacts } from './engine/facts.js';
import { evaluate } from './engine/evaluate.js';
import { toCents } from './engine/money.js';
import { snapshotResearch } from './research/snapshot.js';
import { buildLetter, polishLetter } from './letter.js';
import { letterToPdf } from './pdf-letter.js';
import { pickFields, INPUT_KEYS, mergeInputsWithExtraction } from './validate.js';
import { SAMPLE_BANNER, SAMPLE_LINES } from '../samples/notice-content.js';
import { billingStatus, createCheckout } from './billing.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

class HttpError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}
const notFound = (what = 'Not found') => new HttpError(404, 'not_found', what);

export function createApp({ cfg, db, auth, storage, researcher, fetchImpl = fetch, logger = console }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  const secureCookie = (req) => cfg.production || req.secure;
  const authLimit = rateLimiter({ windowMs: 60_000, max: 15 });
  const heavyLimit = rateLimiter({ windowMs: 60_000, max: 30 });
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

  // ---- security headers ----
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
    if (cfg.production) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    res.setHeader('Content-Security-Policy', [
      "default-src 'self'", "script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'", "worker-src 'self' blob:", "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:", "font-src 'self'", "connect-src 'self' https://cdn.jsdelivr.net https://tessdata.projectnaptha.com data: blob:",
      "frame-src 'self' blob:", "object-src 'self'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
    ].join('; '));
    next();
  });

  app.use('/api', express.json({ limit: '300kb' }));

  // CSRF: browsers cannot attach a custom header cross-site without a CORS preflight (which we
  // never grant), so requiring one on state-changing cookie-authenticated requests blocks CSRF.
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (req.headers.authorization || req.headers['x-rr-client']) return next();
    next(new HttpError(403, 'csrf', 'Missing X-RR-Client header.'));
  });

  // ---- auth middleware ----
  const requireAuth = wrap(async (req, res, next) => {
    const bearer = /^Bearer (.+)$/i.exec(req.headers.authorization || '');
    const token = bearer ? bearer[1] : sessionCookie.read(req);
    const user = await auth.verify(token);
    if (!user) throw new HttpError(401, 'unauthenticated', 'Please sign in.');
    req.user = user;
    next();
  });
  const own = (req, fn) => db.withUser(req.user.id, (tx) => fn(tx, req.user.id));

  // ---- public ----
  app.get('/api/health', wrap(async (req, res) => {
    let dbOk = false;
    try { await db.system((tx) => tx.query('SELECT 1')); dbOk = true; } catch (e) { logger.error?.('health db', e.message); }
    res.status(dbOk ? 200 : 503).json({ status: dbOk ? 'ok' : 'degraded', db: db.kind, dbOk, auth: auth.mode, storage: storage.mode, version: '1.0.0' });
  }));

  app.get('/api/config', wrap(async (req, res) => {
    const providers = await auth.providers();
    res.json({
      providers,
      sponsors: {
        openai: { configured: !!cfg.openaiKey, usedFor: 'document understanding and letter wording' },
        contextDev: { configured: !!cfg.contextKey, usedFor: 'live page retrieval for sources that block plain HTTP clients' },
        runware: { configured: false, usedFor: 'not used' },
      },
      billing: billingStatus(cfg),
      maxUploadBytes: cfg.maxUploadBytes,
    });
  }));

  app.get('/api/research/status', wrap(async (req, res) => {
    if (!heavyLimit(`research:${req.ip}`)) throw new HttpError(429, 'rate_limited', 'Too many requests.');
    const r = await researcher.research();
    res.json({ retrievedAt: r.retrievedAt, mode: r.mode, rates: { retrieval: r.rates.retrieval, periods: r.rates.rows.length, newest: r.rates.rows[0], notes: r.rates.notes }, diagnostics: r.diagnostics.map(({ source, url, ok, via, error, ms }) => ({ source, url, ok, via, error, ms })) });
  }));

  // ---- auth routes ----
  // Native apps (X-RR-Client: ios or android) cannot rely on cookies, so they also receive the session token in the body and send it as a Bearer header (kept in the iOS Keychain).
  const startSession = (req, res, s) => { sessionCookie.set(res, s.token, secureCookie(req)); return ['ios', 'android'].includes(req.headers['x-rr-client']) ? { user: s.user, token: s.token } : { user: s.user }; };
  app.post('/api/auth/signup', wrap(async (req, res) => {
    if (!authLimit(`auth:${req.ip}`)) throw new HttpError(429, 'rate_limited', 'Too many attempts. Please wait a minute.');
    const s = await auth.signup(req.body?.email, req.body?.password);
    res.status(201).json(startSession(req, res, s));
  }));
  app.post('/api/auth/signin', wrap(async (req, res) => {
    if (!authLimit(`auth:${req.ip}`)) throw new HttpError(429, 'rate_limited', 'Too many attempts. Please wait a minute.');
    const s = await auth.signin(req.body?.email, typeof req.body?.password === 'string' ? req.body.password : '');
    res.json(startSession(req, res, s));
  }));
  app.post('/api/auth/signout', (req, res) => { sessionCookie.clear(res, secureCookie(req)); res.json({ ok: true }); });
  app.get('/api/auth/google', (req, res) => {
    const origin = cfg.publicUrl || `${req.protocol}://${req.get('host')}`;
    const url = auth.googleStartUrl?.(`${origin}/api/auth/callback`);
    const native = ['ios', 'android'].includes(req.query.app);
    if (!url) return native ? res.redirect('rentright://auth?error=google_unavailable') : res.redirect('/#/auth?error=google_unavailable');
    if (native) res.append('Set-Cookie', `rr_native=1; HttpOnly; SameSite=Lax; Path=/api/auth; Max-Age=600${secureCookie(req) ? '; Secure' : ''}`);
    res.redirect(url);
  });
  app.get('/api/auth/callback', wrap(async (req, res) => {
    const err = req.query.lc_error;
    const token = req.query.lc_session;
    if (/(^|; ?)rr_native=1/.test(req.headers.cookie || '')) {
      res.append('Set-Cookie', 'rr_native=; HttpOnly; SameSite=Lax; Path=/api/auth; Max-Age=0');
      const okUser = !err && typeof token === 'string' ? await auth.verify(token) : null;
      return res.redirect(okUser ? `rentright://auth?token=${encodeURIComponent(token)}` : `rentright://auth?error=${encodeURIComponent(String(err || 'google_failed').slice(0, 60))}`);
    }
    if (err || typeof token !== 'string') return res.redirect(`/#/auth?error=${encodeURIComponent(String(err || 'google_failed').slice(0, 60))}`);
    const user = await auth.verify(token);
    if (!user) return res.redirect('/#/auth?error=google_failed');
    sessionCookie.set(res, token, secureCookie(req));
    res.redirect('/#/');
  }));
  app.get('/api/me', requireAuth, (req, res) => res.json({ user: { id: req.user.id } }));

  // ---- analyses ----
  const serializeAnalysis = (a) => ({
    id: a.id, title: a.title, status: a.status, inputs: a.inputs, extracted: a.extracted, confirmed: a.confirmed, report: a.report,
    createdAt: a.created_at, updatedAt: a.updated_at, paidAt: a.paid_at,
    documents: (a.documents || []).map((d) => ({ id: d.id, filename: d.filename, mimeType: d.mime_type, sizeBytes: d.size_bytes, extractionMethod: d.extraction_method, createdAt: d.created_at })),
    letters: (a.letters || []).map(serializeLetter),
  });
  const serializeLetter = (l) => ({ id: l.id, analysisId: l.analysis_id, body: l.body, generatedBy: l.generated_by, saved: l.saved, createdAt: l.created_at, updatedAt: l.updated_at });

  app.post('/api/analyses', requireAuth, wrap(async (req, res) => {
    const inputs = pickFields(req.body?.inputs, INPUT_KEYS);
    const title = typeof req.body?.title === 'string' ? req.body.title.slice(0, 120) : undefined;
    const a = await own(req, (tx, uid) => store.createAnalysis(tx, uid, { title, inputs }));
    res.status(201).json(serializeAnalysis(a));
  }));

  app.get('/api/analyses', requireAuth, wrap(async (req, res) => {
    const rows = await own(req, (tx, uid) => store.listAnalyses(tx, uid));
    res.json({ analyses: rows.map((r) => ({ id: r.id, title: r.title, status: r.status, resultStatus: r.result_status, resultLabel: r.result_label, currentRentCents: r.current_cents ? Number(r.current_cents) : null, proposedRentCents: r.proposed_cents ? Number(r.proposed_cents) : null, percentBps: r.percent_bps ? Number(r.percent_bps) : null, address: r.address, documents: r.documents, letters: r.letters, createdAt: r.created_at, updatedAt: r.updated_at })) });
  }));

  const loadOr404 = async (req) => {
    const a = await own(req, (tx, uid) => store.getAnalysis(tx, uid, req.params.id));
    if (!a) throw notFound('Analysis not found');
    return a;
  };

  app.get('/api/analyses/:id', requireAuth, wrap(async (req, res) => {
    const a = await loadOr404(req);
    res.json(serializeAnalysis({ ...a, evidence: a.evidence }));
  }));

  app.put('/api/analyses/:id/inputs', requireAuth, wrap(async (req, res) => {
    const inputs = pickFields(req.body?.inputs, INPUT_KEYS);
    const ok = await own(req, (tx, uid) => store.touch(tx, uid, req.params.id, { inputs }));
    if (!ok) throw notFound('Analysis not found');
    res.json({ inputs });
  }));

  app.delete('/api/analyses/:id', requireAuth, wrap(async (req, res) => {
    const paths = await own(req, (tx, uid) => store.deleteAnalysis(tx, uid, req.params.id));
    if (!paths) throw notFound('Analysis not found');
    const failed = [];
    for (const p of paths) { try { await storage.remove(req.user.token, p); } catch (e) { failed.push(p); logger.error?.('storage remove failed', e.message); } }
    res.json({ deleted: true, documentsRemoved: paths.length - failed.length, documentsFailed: failed.length });
  }));

  // ---- documents ----
  const rawBody = express.raw({ type: () => true, limit: cfg.maxUploadBytes });
  app.post('/api/analyses/:id/documents', requireAuth, rawBody, wrap(async (req, res) => {
    if (!heavyLimit(`up:${req.user.id}`)) throw new HttpError(429, 'rate_limited', 'Too many uploads. Please wait a minute.');
    const a = await loadOr404(req);
    const buffer = req.body;
    if (!Buffer.isBuffer(buffer) || !buffer.length) throw new HttpError(400, 'empty_upload', 'No file was received.');
    const mime = sniffMime(buffer);
    if (!mime) throw new HttpError(415, 'unsupported_type', 'Upload a PDF, JPEG, PNG or WebP file.');
    let filename = 'notice';
    try { filename = decodeURIComponent(String(req.headers['x-filename'] || 'notice')).slice(0, 120); } catch { /* keep default */ }
    const docId = crypto.randomUUID();
    const p = objectPath(req.user.id, a.id, docId, filename);
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    await storage.put(req.user.token, p, buffer, mime);

    let extraction;
    try {
      extraction = await extractDocument({ buffer, mime, filename }, { openaiKey: cfg.openaiKey, openaiModel: cfg.openaiModel, fetchImpl });
    } catch (e) {
      logger.error?.('extraction failed', e.message);
      extraction = { method: 'none', fields: {}, missingInformation: [], confidence: 0, notes: [`Automatic reading failed (${e.message}). You can enter the details manually.`] };
    }
    const merged = mergeInputsWithExtraction(a.inputs, extraction.fields, toCents);
    const stored = { method: extraction.method, model: extraction.model || null, fields: extraction.fields, missingInformation: extraction.missingInformation, notes: extraction.notes, documentId: docId, extractedAt: new Date().toISOString() };
    try {
      const doc = await own(req, async (tx, uid) => {
        const d = await store.insertDocument(tx, uid, { id: docId, analysisId: a.id, bucket: storage.bucket, path: p, filename, mime, size: buffer.length, sha256, method: extraction.method, text: extraction.text ? extraction.text.slice(0, 100000) : null });
        await store.touch(tx, uid, a.id, { extracted: stored, status: a.status === 'analysed' ? 'analysed' : 'extracted' });
        return d;
      });
      res.status(201).json({ document: { id: doc.id, filename: doc.filename, mimeType: doc.mime_type, sizeBytes: doc.size_bytes }, extraction: { method: extraction.method, model: extraction.model || null, confidence: extraction.confidence, notes: extraction.notes, missingInformation: extraction.missingInformation, needsClientOcr: !!extraction.needsClientOcr, notNotice: !!extraction.notNotice }, fields: merged.fields, provenance: merged.provenance, conflicts: merged.conflicts });
    } catch (e) {
      await storage.remove(req.user.token, p).catch(() => {});
      throw e;
    }
  }));

  // Text read in the browser (tesseract.js OCR) -> rule-based extraction.
  app.post('/api/analyses/:id/extract-text', requireAuth, wrap(async (req, res) => {
    const a = await loadOr404(req);
    const text = typeof req.body?.text === 'string' ? req.body.text.slice(0, 100000) : '';
    if (text.replace(/\s/g, '').length < 20) throw new HttpError(422, 'no_text', 'No readable text was found in the image. Try a clearer, well-lit photo, or enter the details manually.');
    const docId = isUuidLike(req.body?.documentId) ? req.body.documentId : null;
    const heur = extractFromText(text);
    const merged = mergeInputsWithExtraction(a.inputs, heur.fields, toCents);
    const stored = { method: 'client-ocr+heuristic', fields: heur.fields, missingInformation: heur.missingInformation, notes: ['Text was read in your browser with OCR, then parsed by the built-in extractor. OCR can misread digits, so check every number.'], documentId: docId, extractedAt: new Date().toISOString() };
    await own(req, async (tx, uid) => {
      await store.touch(tx, uid, a.id, { extracted: stored, status: a.status === 'analysed' ? 'analysed' : 'extracted' });
      if (docId) await store.updateDocumentExtraction(tx, uid, docId, stored.method, text.slice(0, 100000));
    });
    res.json({ extraction: { method: stored.method, confidence: heur.confidence, notes: stored.notes, missingInformation: heur.missingInformation }, fields: merged.fields, provenance: merged.provenance, conflicts: merged.conflicts });
  }));

  app.get('/api/analyses/:id/documents/:docId', requireAuth, wrap(async (req, res) => {
    const d = await own(req, (tx, uid) => store.getDocument(tx, uid, req.params.id, req.params.docId));
    if (!d) throw notFound('Document not found');
    const bytes = await storage.get(req.user.token, d.storage_path);
    res.setHeader('Content-Type', d.mime_type);
    res.setHeader('Content-Disposition', `inline; filename="${d.filename.replace(/[^\w.\- ]/g, '_')}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'");
    res.send(bytes);
  }));

  app.delete('/api/analyses/:id/documents/:docId', requireAuth, wrap(async (req, res) => {
    const p = await own(req, (tx, uid) => store.deleteDocument(tx, uid, req.params.id, req.params.docId));
    if (!p) throw notFound('Document not found');
    let removed = true;
    try { await storage.remove(req.user.token, p); } catch (e) { removed = false; logger.error?.('storage remove failed', e.message); }
    res.json({ deleted: true, fileRemoved: removed });
  }));

  // ---- confirm + analyse ----
  const validateFields = (rawFields) => {
    const fields = pickFields(rawFields);
    const { facts, errors, warnings } = normalizeFacts(fields);
    return { fields, facts, errors, warnings };
  };

  app.put('/api/analyses/:id/confirmed', requireAuth, wrap(async (req, res) => {
    const { fields, errors } = validateFields(req.body?.fields);
    const ok = await own(req, (tx, uid) => store.touch(tx, uid, req.params.id, { confirmed: { fields, provenance: req.body?.provenance && typeof req.body.provenance === 'object' ? req.body.provenance : {}, savedAt: new Date().toISOString() } }));
    if (!ok) throw notFound('Analysis not found');
    res.json({ saved: true, errors });
  }));

  async function runResearch() {
    try {
      return { research: await researcher.research(), fellBack: false };
    } catch (e) {
      logger.error?.('research failed, using snapshot', e.message);
      return { research: snapshotResearch(), fellBack: true };
    }
  }

  app.post('/api/analyses/:id/analyse', requireAuth, wrap(async (req, res) => {
    if (!heavyLimit(`an:${req.user.id}`)) throw new HttpError(429, 'rate_limited', 'Too many analyses. Please wait a minute.');
    const a = await loadOr404(req);
    const source = req.body?.fields ?? a.confirmed?.fields;
    if (!source) throw new HttpError(422, 'no_fields', 'Review and confirm the details first.');
    const { fields, facts, errors, warnings } = validateFields(source);
    if (errors.length) throw new HttpError(422, 'validation', 'Some details need fixing.', { fields: errors });
    const { research, fellBack } = await runResearch();
    const report = evaluate(facts, research);
    report.facts = facts;
    report.warnings = warnings;
    report.research = {
      retrievedAt: research.retrievedAt, liveRules: research.mode.liveRules, totalRules: research.mode.totalRules, contextDev: research.mode.contextDev, offlineFallback: fellBack || !!research.mode.offline || research.mode.liveRules === 0,
      sources: research.diagnostics.map(({ source: s, url, ok, via, error }) => ({ source: s, url, ok, via, error })),
    };
    report.extractionMethod = a.extracted?.method || null;
    const title = (facts.address ? facts.address.split(',')[0] : 'Rent increase') + (facts.effectiveDate ? ` - effective ${facts.effectiveDate}` : '');
    await own(req, async (tx, uid) => {
      await store.touch(tx, uid, a.id, { confirmed: { fields, provenance: req.body?.provenance && typeof req.body.provenance === 'object' ? req.body.provenance : (a.confirmed?.provenance || {}), savedAt: new Date().toISOString() }, report, status: 'analysed', title: a.title === 'Rent increase analysis' ? title.slice(0, 120) : a.title });
      await store.replaceEvidence(tx, uid, a.id, report.evidence);
      await store.audit(tx, uid, 'analysis.run', a.id, { status: report.status });
    });
    res.json({ report });
  }));

  // ---- letters ----
  app.post('/api/analyses/:id/letters', requireAuth, wrap(async (req, res) => {
    if (!heavyLimit(`ltr:${req.user.id}`)) throw new HttpError(429, 'rate_limited', 'Too many requests. Please wait a minute.');
    const a = await loadOr404(req);
    if (!a.report?.facts) throw new HttpError(422, 'no_report', 'Run the analysis before drafting a letter.');
    if (a.letters.length >= 20) throw new HttpError(422, 'too_many_letters', 'This analysis already has 20 letters. Delete one first.');
    const opt = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : null);
    let body = buildLetter(a.report, a.report.facts, { today: new Date().toISOString().slice(0, 10), senderName: opt(req.body?.senderName), senderAddress: opt(req.body?.senderAddress) });
    let generatedBy = 'template';
    let note = null;
    if (req.body?.polish === true && cfg.openaiKey) {
      const p = await polishLetter(body, { apiKey: cfg.openaiKey, model: cfg.openaiModel, fetchImpl });
      body = p.body; generatedBy = p.generatedBy; note = p.note || null;
    } else if (req.body?.polish === true) note = 'OpenAI is not configured on this server, so the standard template was used.';
    const l = await own(req, (tx, uid) => store.insertLetter(tx, uid, a.id, body, generatedBy));
    res.status(201).json({ letter: serializeLetter(l), note });
  }));

  app.put('/api/letters/:letterId', requireAuth, wrap(async (req, res) => {
    const body = typeof req.body?.body === 'string' ? req.body.body.slice(0, 20000) : undefined;
    const saved = typeof req.body?.saved === 'boolean' ? req.body.saved : undefined;
    if (body !== undefined && body.trim().length < 20) throw new HttpError(422, 'empty_letter', 'The letter is too short to save.');
    const l = await own(req, (tx, uid) => store.updateLetter(tx, uid, req.params.letterId, { body, saved }));
    if (!l) throw notFound('Letter not found');
    res.json({ letter: serializeLetter(l) });
  }));

  app.delete('/api/letters/:letterId', requireAuth, wrap(async (req, res) => {
    const ok = await own(req, (tx, uid) => store.deleteLetter(tx, uid, req.params.letterId));
    if (!ok) throw notFound('Letter not found');
    res.json({ deleted: true });
  }));

  app.get('/api/letters/:letterId/pdf', requireAuth, wrap(async (req, res) => {
    const l = await own(req, (tx, uid) => store.getLetter(tx, uid, req.params.letterId));
    if (!l) throw notFound('Letter not found');
    const pdf = await letterToPdf(l.body);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="rentright-letter.pdf"');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(pdf);
  }));

  // ---- billing (architecture only) ----
  // ---- demo (no account, nothing stored) ----
  // Runs the fictional sample notice through the same extraction + rules engine + research as a real
  // analysis, but persists nothing and never touches storage. Rate limited per IP because extraction may
  // call OpenAI; the extraction of this one fixed document is cached so repeat runs cost nothing.
  const demoLimit = rateLimiter({ windowMs: 60_000, max: 8 });
  let demoExtraction = null;
  const DEMO_LAST_INCREASE = '2025-03-01';
  const demoNoticeText = () => [SAMPLE_BANNER, '', ...SAMPLE_LINES.map((l) => l.t)].join('\n');

  app.get('/api/demo', (req, res) => {
    res.json({ banner: SAMPLE_BANNER, filename: 'fictional-sample-notice.pdf', noticeText: demoNoticeText(), lastIncreaseDate: DEMO_LAST_INCREASE, pdfUrl: '/samples/fictional-notice.pdf', options: { rentControlled: ['unknown', 'yes', 'no'] } });
  });

  app.post('/api/demo/run', wrap(async (req, res) => {
    if (!demoLimit(`demo:${req.ip}`)) throw new HttpError(429, 'rate_limited', 'Too many demo runs. Please wait a minute.');
    const rc = ['unknown', 'yes', 'no'].includes(req.body?.rentControlled) ? req.body.rentControlled : 'unknown';
    if (!demoExtraction || Date.now() - demoExtraction.at > 3_600_000) {
      const buffer = await fs.readFile(path.join(ROOT, 'samples', 'fictional-notice.pdf'));
      let extraction;
      try {
        extraction = await extractDocument({ buffer, mime: 'application/pdf', filename: 'fictional-sample-notice.pdf' }, { openaiKey: cfg.openaiKey, openaiModel: cfg.openaiModel, fetchImpl });
      } catch (e) {
        logger.error?.('demo extraction failed', e.message);
        extraction = await extractDocument({ buffer, mime: 'application/pdf', filename: 'fictional-sample-notice.pdf' }, { fetchImpl });
        extraction.notes = [...(extraction.notes || []), `OpenAI extraction failed (${e.message}); the built-in extractor was used instead.`];
      }
      demoExtraction = { at: Date.now(), extraction };
    }
    const { extraction } = demoExtraction;
    const inputs = { lastIncreaseDate: DEMO_LAST_INCREASE };
    if (rc !== 'unknown') inputs.rentControlled = rc;
    const merged = mergeInputsWithExtraction(inputs, extraction.fields, toCents);
    const { fields, facts, errors, warnings } = validateFields(merged.fields);
    if (errors.length) throw new HttpError(422, 'validation', 'The sample could not be validated.', { fields: errors });
    const { research, fellBack } = await runResearch();
    const report = evaluate(facts, research);
    report.facts = facts;
    report.warnings = warnings;
    report.research = {
      retrievedAt: research.retrievedAt, liveRules: research.mode.liveRules, totalRules: research.mode.totalRules, contextDev: research.mode.contextDev, offlineFallback: fellBack || !!research.mode.offline || research.mode.liveRules === 0,
      sources: research.diagnostics.map(({ source: s, url, ok, via, error }) => ({ source: s, url, ok, via, error })),
    };
    report.extractionMethod = extraction.method;
    const letter = buildLetter(report, facts, { today: new Date().toISOString().slice(0, 10) });
    res.json({
      demo: true, rentControlled: rc,
      extraction: { method: extraction.method, model: extraction.model || null, notes: extraction.notes || [], missingInformation: extraction.missingInformation || [] },
      fields, provenance: merged.provenance, report, letter: { body: letter, generatedBy: 'template' },
    });
  }));

  app.get('/api/billing', (req, res) => res.json(billingStatus(cfg)));
  app.post('/api/analyses/:id/checkout', requireAuth, wrap(async () => { createCheckout(); }));

  // ---- static ----
  app.use('/samples', express.static(path.join(ROOT, 'samples'), { index: false, extensions: [], setHeaders: (res) => res.setHeader('Content-Disposition', 'inline') }));
  app.use(express.static(path.join(ROOT, 'public'), { maxAge: cfg.production ? '5m' : 0, index: 'index.html' }));
  app.use('/api', (req, res, next) => next(notFound('Unknown API route')));

  // ---- errors ----
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.too.large') err = new HttpError(413, 'too_large', `File is too large. The limit is ${Math.round(cfg.maxUploadBytes / 1048576)} MB.`);
    else if (err.type === 'entity.parse.failed') err = new HttpError(400, 'bad_json', 'Request body is not valid JSON.');
    const status = err.status && err.status < 600 ? err.status : 500;
    if (status >= 500) logger.error?.(`${req.method} ${req.path}`, err.stack || err.message);
    res.status(status).json({ error: { code: err.code || (status >= 500 ? 'server_error' : 'error'), message: status >= 500 ? 'Something went wrong on our side. Please try again.' : err.message, ...(err.extra || {}) } });
  });

  return app;
}

function isUuidLike(s) { return typeof s === 'string' && store.isUuid(s); }

export { AuthError };
