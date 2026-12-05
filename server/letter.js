// Landlord letter generation.
//
// The default letter is a deterministic template built from the analysis: professional,
// non-accusatory, specific questions, source citations. OpenAI can optionally polish the
// wording, but only if the polished text keeps every number, date and URL from the template
// and avoids accusatory language; otherwise the template is used. RentRight never sends a
// letter — the tenant copies it, downloads the PDF, or saves it.

import { formatCents, formatBps } from './engine/money.js';
import { formatDateLong } from './engine/dates.js';

const CITE_ORDER = ['rate_table', 'notice_period', 'twelve_month', 'banking_24_months', 'banking_calculation', 'base_rent_only', 'rent_increase_license', 'passthroughs', 'over_allowable', 'roommate', 'coverage_built_before_1979', 'coverage_eviction_only', 'exempt_units', 'ab1482_note'];
const ACCUSATORY = /\b(illegal|unlawful|violat\w*|fraud\w*|sue|lawsuit|litigation|penalt\w*|harass\w*|extort\w*|threat\w*|liable)\b/i;

export function citedEvidence(report, max = 6) {
  const byRule = new Map(report.evidence.map((e) => [e.ruleId, e]));
  const used = new Set();
  for (const c of [...report.needsChecking, ...report.checksOut]) for (const r of c.rules || []) used.add(r);
  const ordered = CITE_ORDER.filter((id) => used.has(id) && byRule.has(id));
  const seenUrl = new Set();
  const out = [];
  for (const id of ordered) {
    const e = byRule.get(id);
    if (e.passageKind === 'paraphrase') continue; // do not cite sources we did not retrieve as if they were quoted
    if (seenUrl.has(e.sourceUrl)) continue;
    seenUrl.add(e.sourceUrl);
    out.push(e);
    if (out.length >= max) break;
  }
  return out;
}

export function buildLetter(report, facts, { today, senderName = null, senderAddress = null } = {}) {
  const inc = report.increase;
  const tenant = senderName || facts.tenantName || '[Your name]';
  const addr = senderAddress || facts.address || '[Your address]';
  const landlord = facts.landlordName || '[Landlord or property manager name]';
  const date = formatDateLong(today || new Date().toISOString().slice(0, 10));
  const noticeRef = inc.noticeDate ? `dated ${formatDateLong(inc.noticeDate)}` : 'that I recently received';
  const eff = inc.effectiveDate ? ` taking effect on ${formatDateLong(inc.effectiveDate)}` : '';
  const amounts = inc.currentRentCents && inc.proposedRentCents
    ? ` The notice proposes changing my monthly rent from ${formatCents(inc.currentRentCents)} to ${formatCents(inc.proposedRentCents)}, an increase of ${formatCents(inc.increaseCents)} (${formatBps(inc.percentBps)}).`
    : '';

  const lines = [];
  lines.push(tenant, addr, '', date, '', landlord, '');
  lines.push(`Re: Rent increase notice ${noticeRef} - ${addr}`, '');
  lines.push(`Dear ${facts.landlordName ? landlord : 'Sir or Madam'},`, '');
  lines.push(`Thank you for the notice of a rent increase${eff}.${amounts} I would like to understand how the figures were determined so that I can plan accordingly, and I would appreciate your help with a few questions.`, '');

  if (report.calculation.maxIncreaseCents !== null && report.calculation.totalAllowableBps !== null) {
    const basis = `Using the Rent Board's published allowable annual increase of ${formatBps(report.calculation.annualBps)}${report.calculation.bankedBps ? ` and ${formatBps(report.calculation.bankedBps)} that appears to be bankable from the dates I have` : ''}, my own calculation of the maximum increase is ${formatCents(report.calculation.maxIncreaseCents)}. I may be missing information, which is why I am asking.`;
    lines.push(basis, '');
  }

  const qs = report.askLandlord.length ? report.askLandlord : ['Please confirm how the increase was calculated and provide your rent increase license information.'];
  lines.push('My questions:');
  qs.forEach((q, i) => lines.push(`${i + 1}. ${q}`));
  lines.push('');

  const cites = citedEvidence(report);
  if (cites.length) {
    lines.push('For reference, I have been relying on these public sources:');
    for (const c of cites) lines.push(`- ${c.sourceTitle} (${c.publisher}): ${c.sourceUrl} (retrieved ${c.retrievedAt.slice(0, 10)})`);
    lines.push('');
  }
  lines.push('I am not asserting that anything is incorrect; I would simply like to understand the basis for the increase. I would be grateful for a written reply within 14 days, and I am happy to discuss any of this in person or by phone.', '');
  lines.push('Thank you for your time.', '', 'Sincerely,', tenant);
  return lines.join('\n');
}

const tokens = (s) => [
  ...(s.match(/\$\d[\d,]*(?:\.\d+)?/g) || []),
  ...(s.match(/\d+(?:\.\d+)?%/g) || []),
  ...(s.match(/https?:\/\/[^\s)]+/g) || []),
  ...(s.match(/\b(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}\b/g) || []),
];

/** Pure check used by tests: does the rewrite preserve every fact and stay non-accusatory? */
export function polishIsSafe(original, polished) {
  if (!polished || polished.length < original.length * 0.5 || polished.length > original.length * 2) return false;
  if (ACCUSATORY.test(polished) && !ACCUSATORY.test(original)) return false;
  const have = new Set(tokens(polished));
  return tokens(original).every((t) => have.has(t));
}

export async function polishLetter(body, { apiKey, model = 'gpt-4o-mini', fetchImpl = fetch, timeoutMs = 45000 } = {}) {
  if (!apiKey) return { body, generatedBy: 'template' };
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl('https://api.openai.com/v1/chat/completions', {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model, temperature: 0.3,
        messages: [
          { role: 'system', content: 'You improve the tone and clarity of a tenant\'s letter to a landlord. Keep it professional, polite and non-accusatory. Do NOT add, remove or change any numbers, dollar amounts, percentages, dates, names, questions or URLs. Do not add legal claims or conclusions. Return only the letter text.' },
          { role: 'user', content: body },
        ],
      }),
    });
    const j = await res.json().catch(() => ({}));
    const out = j?.choices?.[0]?.message?.content?.trim();
    if (res.ok && out && polishIsSafe(body, out)) return { body: out, generatedBy: 'openai' };
    return { body, generatedBy: 'template', note: res.ok ? 'AI rewrite was discarded because it changed facts or tone.' : `OpenAI HTTP ${res.status}` };
  } catch (e) {
    return { body, generatedBy: 'template', note: `AI rewrite unavailable: ${e.message}` };
  } finally {
    clearTimeout(t);
  }
}
