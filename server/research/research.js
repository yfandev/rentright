// Official-source research: fetch the Rent Board pages (and the rate-table PDF), extract the
// supporting passage for every rule, and parse the allowable-increase table.
//
// This module only RETRIEVES and PARSES. It never decides legal outcomes — that is the
// deterministic engine's job — and it never invents text: when live retrieval fails the
// verbatim seed captured on SEED_DATE is returned and labelled retrieval = "snapshot".

import { SOURCES, RULES, SEED_DATE } from './registry.js';
import { fetchSource } from './fetcher.js';
import { extractPassage, canon } from './text.js';
import { SEED_RATES, SEED_RATES_RETRIEVED, parseRateTable, validateRateTable } from '../engine/rates.js';

const TTL_MS = 6 * 60 * 60 * 1000;

function findRatePdfUrl(rawPage, pageUrl) {
  if (!rawPage) return null;
  const re = /(?:https?:\/\/(?:www\.)?sf\.gov)?(\/documents\/\d+\/571_Allowable_Annual_Increases[^"'\s)<>]*?\.pdf)/gi;
  let m;
  while ((m = re.exec(rawPage))) {
    if (/_(SP|CH|FL|VI)_/i.test(m[1])) continue; // translated editions
    return new URL(m[1], pageUrl).toString();
  }
  return null;
}

export function createResearcher({ contextKey = null, fetchImpl = fetch, now = () => new Date(), logger = console } = {}) {
  let cache = null;
  let inflight = null;

  async function run() {
    const retrievedAt = now().toISOString();
    const diagnostics = [];
    const live = {}; // sourceKey -> fetch result

    const htmlKeys = ['learnIncreases', 'banked', 'currentRates', 'rentalLaws'];
    // Bot-protected publishers are only attempted when Context.dev is configured.
    const protectedKeys = contextKey ? ['civ1947_12'] : [];
    await Promise.all([...htmlKeys, ...protectedKeys].map(async (k) => {
      const r = await fetchSource(SOURCES[k], { contextKey, fetchImpl });
      live[k] = r;
      diagnostics.push({ source: k, url: SOURCES[k].url, ok: r.ok, via: r.via || null, error: r.error || null, attempts: r.attempts, ms: r.ms, chars: r.text ? r.text.length : 0, head: r.text ? r.text.slice(0, 120) : null });
    }));

    // ---- rate table (PDF discovered from the current-rates page, else last known URL) ----
    let ratePdfUrl = findRatePdfUrl(live.currentRates?.raw, SOURCES.currentRates.url) || SOURCES.rateTablePdf.url;
    const pdfSource = { ...SOURCES.rateTablePdf, url: ratePdfUrl };
    const pdf = await fetchSource(pdfSource, { fetchImpl });
    diagnostics.push({ source: 'rateTablePdf', url: ratePdfUrl, ok: pdf.ok, via: pdf.via || null, error: pdf.error || null, attempts: pdf.attempts, ms: pdf.ms, bytes: pdf.bytes || 0 });

    let rates = { rows: SEED_RATES, retrieval: 'snapshot', retrievedAt: `${SEED_RATES_RETRIEVED}T00:00:00.000Z`, source: pdfSource, notes: [] };
    if (pdf.ok) {
      const rows = parseRateTable(pdf.text);
      const problems = validateRateTable(rows);
      if (!problems.length) {
        rates = { rows, retrieval: 'live', retrievedAt, source: pdfSource, notes: [] };
        // Cross-check against the seed so a silent upstream change is visible.
        const seedMap = new Map(SEED_RATES.map((r) => [r.start, r.bps]));
        const changed = rows.filter((r) => seedMap.has(r.start) && seedMap.get(r.start) !== r.bps);
        if (changed.length) rates.notes.push(`Live table differs from the ${SEED_RATES_RETRIEVED} snapshot for: ${changed.map((c) => c.start).join(', ')}. Live values were used.`);
      } else {
        rates.notes.push(`Live rate table failed validation (${problems.join('; ')}); using the ${SEED_RATES_RETRIEVED} snapshot.`);
      }
    } else {
      rates.notes.push(`Could not retrieve the live rate table (${pdf.error}); using the ${SEED_RATES_RETRIEVED} snapshot.`);
    }
    // Cross-check with the current-rates web page, if we have it.
    if (live.currentRates?.ok && rates.retrieval === 'live') {
      const t = live.currentRates.text;
      const mm = /(\d+(?:\.\d+)?)%\s+for\s+March 1, (\d{4})\s*[-–]\s*February (\d+), (\d{4})/gi;
      let m;
      while ((m = mm.exec(t))) {
        const row = rates.rows.find((r) => r.start === `${m[2]}-03-01`);
        if (row && row.bps !== Math.round(parseFloat(m[1]) * 100)) {
          rates.notes.push(`The current-rates web page lists ${m[1]}% for March 1, ${m[2]} but the PDF table lists ${(row.bps / 100).toFixed(1)}%. Verify with the Rent Board.`);
        }
      }
    }

    // ---- rule passages ----
    const rules = {};
    for (const [id, rule] of Object.entries(RULES)) {
      const src = SOURCES[rule.source];
      const l = live[rule.source];
      let passage = null;
      let retrieval = 'snapshot';
      let passageKind = 'verbatim';
      let note = null;
      if (l?.ok && rule.find) {
        const p = extractPassage(l.text, rule.find);
        if (p) {
          passage = p;
          retrieval = 'live';
          if (rule.seed && canon(p) !== canon(rule.seed) && !canon(rule.seed).includes(canon(p).slice(0, 60))) {
            note = `Live wording differs from the ${SEED_DATE} snapshot.`;
          }
        } else if (rule.seed) {
          note = 'Page was retrieved but the expected passage was not found (the page may have changed); showing the snapshot.';
        }
      }
      if (!passage && rule.seed) {
        passage = rule.seed;
        retrieval = 'snapshot';
        passageKind = 'verbatim';
      }
      if (!passage && rule.paraphrase) {
        passage = rule.paraphrase;
        retrieval = 'reference';
        passageKind = 'paraphrase';
      }
      rules[id] = {
        ruleId: id,
        title: rule.title,
        sourceUrl: src.url,
        sourceTitle: (l?.ok && l.title) || src.title,
        publisher: src.publisher,
        retrievedAt: retrieval === 'live' ? retrievedAt : retrieval === 'snapshot' ? `${SEED_DATE}T00:00:00.000Z` : retrievedAt,
        retrieval,
        passage,
        passageKind,
        note,
      };
    }
    // The rate-table "rule" is evidence for whichever rows the engine uses; expose the table source.
    rules.rate_table = {
      ruleId: 'rate_table',
      title: 'Allowable annual rent increase percentages by period',
      sourceUrl: ratePdfUrl,
      sourceTitle: SOURCES.rateTablePdf.title,
      publisher: SOURCES.rateTablePdf.publisher,
      retrievedAt: rates.retrievedAt,
      retrieval: rates.retrieval,
      passage: null, // filled per-analysis with the exact rows used
      passageKind: 'verbatim',
      note: rates.notes.join(' ') || null,
    };

    const liveCount = Object.values(rules).filter((r) => r.retrieval === 'live').length;
    return { retrievedAt, rates, rules, diagnostics, mode: { contextDev: !!contextKey, liveRules: liveCount, totalRules: Object.keys(rules).length } };
  }

  async function research({ force = false } = {}) {
    if (!force && cache && now() - cache.at < TTL_MS) return cache.result;
    if (inflight) return inflight;
    inflight = run()
      .then((result) => {
        cache = { at: now(), result };
        return result;
      })
      .catch((e) => {
        logger.error?.('research failed', e);
        throw e;
      })
      .finally(() => { inflight = null; });
    return inflight;
  }

  return { research, peek: () => cache?.result || null };
}
