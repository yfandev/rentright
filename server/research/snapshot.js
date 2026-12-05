// Offline research bundle built purely from the dated seeds in the registry. Used when live
// research throws unexpectedly and by the deterministic test-suite. Every record is labelled
// retrieval = "snapshot" (verbatim seed) or "reference" (paraphrase / link only).
import { SOURCES, RULES, SEED_DATE } from './registry.js';
import { SEED_RATES, SEED_RATES_RETRIEVED } from '../engine/rates.js';

export function snapshotResearch() {
  const rules = {};
  for (const [id, rule] of Object.entries(RULES)) {
    const src = SOURCES[rule.source];
    const verbatim = !!rule.seed;
    rules[id] = {
      ruleId: id, title: rule.title, sourceUrl: src.url, sourceTitle: src.title, publisher: src.publisher,
      retrievedAt: `${SEED_DATE}T00:00:00.000Z`, retrieval: verbatim ? 'snapshot' : 'reference',
      passage: rule.seed || rule.paraphrase, passageKind: verbatim ? 'verbatim' : 'paraphrase', note: null,
    };
  }
  const rt = SOURCES.rateTablePdf;
  rules.rate_table = { ruleId: 'rate_table', title: 'Allowable annual rent increase percentages by period', sourceUrl: rt.url, sourceTitle: rt.title, publisher: rt.publisher, retrievedAt: `${SEED_RATES_RETRIEVED}T00:00:00.000Z`, retrieval: 'snapshot', passage: null, passageKind: 'verbatim', note: null };
  const retrievedAt = `${SEED_RATES_RETRIEVED}T00:00:00.000Z`;
  return {
    retrievedAt,
    rates: { rows: SEED_RATES, retrieval: 'snapshot', retrievedAt, source: rt, notes: [] },
    rules, diagnostics: [], mode: { contextDev: false, liveRules: 0, totalRules: Object.keys(rules).length, offline: true },
  };
}
