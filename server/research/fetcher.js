// Live retrieval of official pages.
//
// Order of preference for HTML pages:
//   1. Context.dev (if CONTEXT_DEV_API_KEY is set) — handles bot-protected publishers.
//   2. Direct HTTPS fetch.
// PDFs (the Rent Board rate table) are fetched directly and parsed with unpdf.
//
// Every attempt is reported in `diagnostics` so the UI/README can say exactly what worked.

import { extractText, getDocumentProxy } from 'unpdf';
import { htmlToText, markdownToText, getTitle } from './text.js';

const UA = 'Mozilla/5.0 (compatible; RentRightResearch/1.0; +https://github.com/yfandev/rentright)';

async function withTimeout(fetchImpl, url, opts = {}, ms = 12000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetchImpl(url, { ...opts, signal: ctrl.signal, redirect: 'follow' });
  } finally {
    clearTimeout(t);
  }
}

function looksLikeChallenge(status, body) {
  // 202 with an empty/HTML body is how some WAFs serve a JavaScript challenge to data-centre IPs.
  if (status === 403 || status === 429 || status === 503 || status === 202) return true;
  if (!body || body.trim().length < 200) return true;
  return /Just a moment\.\.\.|cf-challenge|Attention Required/i.test(body.slice(0, 2000));
}

export async function fetchViaContextDev(url, { apiKey, fetchImpl = fetch, base = 'https://api.context.dev/v1' }) {
  // NOTE: written against Context.dev's documented "scrape markdown" endpoint. It has not
  // been exercised against the live service in this repository's CI (no key available) —
  // failures fall through to direct fetching and are reported in diagnostics.
  const endpoint = `${base}/web/scrape/markdown?url=${encodeURIComponent(url)}`;
  const res = await withTimeout(fetchImpl, endpoint, { headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' } }, 25000);
  const raw = await res.text();
  if (!res.ok) throw new Error(`context.dev HTTP ${res.status}`);
  let md = raw;
  try {
    const j = JSON.parse(raw);
    md = j.markdown || j.content || (j.data && (j.data.markdown || j.data.content)) || '';
  } catch { /* plain text body */ }
  if (!md || md.length < 200) throw new Error('context.dev returned no content');
  return { raw: md, text: markdownToText(md), title: null, via: 'context.dev' };
}

export async function fetchDirect(url, { fetchImpl = fetch }) {
  const res = await withTimeout(fetchImpl, url, { headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' } });
  const body = await res.text();
  if (looksLikeChallenge(res.status, body) || !res.ok) {
    const err = new Error(`HTTP ${res.status}${looksLikeChallenge(res.status, body) ? ' (bot protection)' : ''}`);
    err.status = res.status;
    throw err;
  }
  return { raw: body, text: htmlToText(body), title: getTitle(body), via: 'direct' };
}

export async function fetchPdfText(url, { fetchImpl = fetch }) {
  const res = await withTimeout(fetchImpl, url, { headers: { 'User-Agent': UA, Accept: 'application/pdf' } }, 20000);
  if (!res.ok || res.status === 202) throw new Error(`HTTP ${res.status}${res.status === 202 ? ' (bot-protection challenge, no document returned)' : ''}`);
  const buf = new Uint8Array(await res.arrayBuffer());
  const bytes = buf.length;
  if (!bytes) throw new Error(`empty response body (HTTP ${res.status}, content-type ${res.headers.get('content-type')})`);
  const pdf = await getDocumentProxy(buf);
  const { text } = await extractText(pdf, { mergePages: true });
  return { raw: text, text, title: null, via: 'direct (pdf)', bytes };
}

/** Fetch one source; never throws. */
export async function fetchSource(source, { contextKey, fetchImpl = fetch } = {}) {
  const started = Date.now();
  const attempts = [];
  const finish = (r) => ({ ok: true, url: source.url, ...r, ms: Date.now() - started, attempts });
  if (source.binary) {
    try {
      return finish(await fetchPdfText(source.url, { fetchImpl }));
    } catch (e) {
      attempts.push(`pdf: ${e.message}`);
      return { ok: false, url: source.url, error: e.message, ms: Date.now() - started, attempts };
    }
  }
  if (contextKey) {
    try {
      return finish(await fetchViaContextDev(source.url, { apiKey: contextKey, fetchImpl }));
    } catch (e) {
      attempts.push(`context.dev: ${e.message}`);
    }
  }
  try {
    return finish(await fetchDirect(source.url, { fetchImpl }));
  } catch (e) {
    attempts.push(`direct: ${e.message}`);
    return { ok: false, url: source.url, error: e.message, ms: Date.now() - started, attempts };
  }
}
