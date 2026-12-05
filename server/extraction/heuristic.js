// Rule-based extraction from the plain text of a rent-increase notice.
//
// This is the no-API-key fallback (and a cross-check for the OpenAI extractor). It only
// reports what it can actually find in the text; anything it cannot find stays null and is
// listed in `missingInformation`. It never guesses a value.

import { toCents } from '../engine/money.js';
import { isValidISO } from '../engine/dates.js';

const MONTHS = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12, jan: 1, feb: 2, mar: 3, apr: 4, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const MONEY = '\\$\\s?(\\d{1,3}(?:,\\d{3})+(?:\\.\\d{2})?|\\d+(?:\\.\\d{2})?)';
const DATE = '((?:[A-Za-z]{3,9}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4})|(?:\\d{1,2}\\/\\d{1,2}\\/\\d{2,4})|(?:\\d{4}-\\d{2}-\\d{2}))';

export function parseDateText(s) {
  if (!s) return null;
  s = String(s).trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return isValidISO(s) ? s : null;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s);
  if (m) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const iso = `${y}-${String(m[1]).padStart(2, '0')}-${String(m[2]).padStart(2, '0')}`;
    return isValidISO(iso) ? iso : null;
  }
  m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/.exec(s);
  if (m) {
    const mo = MONTHS[m[1].toLowerCase()];
    if (!mo) return null;
    const iso = `${m[3]}-${String(mo).padStart(2, '0')}-${String(m[2]).padStart(2, '0')}`;
    return isValidISO(iso) ? iso : null;
  }
  return null;
}

const centsToStr = (c) => (c / 100).toFixed(2);
const first = (text, re, g = 1) => {
  const m = re.exec(text);
  return m ? m[g] : null;
};

function clean(text) {
  return String(text).replace(/\r/g, '\n').replace(/[ \t ]+/g, ' ').replace(/\n{3,}/g, '\n\n');
}

export function extractFromText(rawText) {
  const text = clean(rawText);
  const flat = text.replace(/\s+/g, ' ');
  const found = {};
  const missing = [];

  // --- money ---
  const fromTo = new RegExp(`from\\s+${MONEY}\\s+(?:per month\\s+)?to\\s+${MONEY}`, 'i').exec(flat);
  let current = null, proposed = null;
  if (fromTo) { current = toCents(fromTo[1]); proposed = toCents(fromTo[2]); }
  if (current === null) {
    const c = first(flat, new RegExp(`(?:current|present|existing)\\s+(?:monthly\\s+)?(?:base\\s+)?rent(?:\\s+is|\\s+of|:)?\\s*(?:currently\\s+)?${MONEY}`, 'i'))
      || first(flat, new RegExp(`(?:rent|currently)[^$.]{0,40}?(?:is|of|at|:)\\s+${MONEY}\\s*(?:per month|\\/month|monthly)?`, 'i'));
    if (c) current = toCents(c);
  }
  if (proposed === null) {
    const p = first(flat, new RegExp(`(?:new|proposed|increased|adjusted)\\s+(?:monthly\\s+)?(?:base\\s+)?rent(?:\\s+(?:will be|shall be|is|of|:))?\\s*${MONEY}`, 'i'))
      || first(flat, new RegExp(`(?:will be|shall be|will increase to|increase(?:d)? to)\\s+${MONEY}`, 'i'));
    if (p) proposed = toCents(p);
  }
  const inc = first(flat, new RegExp(`(?:an?\\s+)?increase\\s+of\\s+${MONEY}`, 'i')) || first(flat, new RegExp(`increase(?:\\s+amount)?\\s*(?:is|:)\\s*${MONEY}`, 'i'));
  const pct = first(flat, /(\d{1,3}(?:\.\d{1,3})?)\s*%\s*(?:\)|increase|rent increase)?/i);
  const incPctNearby = first(flat, /increase[^%]{0,80}?(\d{1,3}(?:\.\d{1,3})?)\s*%/i) || first(flat, /(\d{1,3}(?:\.\d{1,3})?)\s*%[^.]{0,40}increase/i);

  found.currentRent = current !== null ? centsToStr(current) : null;
  found.proposedRent = proposed !== null ? centsToStr(proposed) : null;
  found.increaseAmount = inc ? centsToStr(toCents(inc)) : null;
  found.increasePercent = incPctNearby || (pct && !/bank/i.test(flat.slice(Math.max(0, flat.indexOf(pct) - 40), flat.indexOf(pct))) ? pct : null);

  // --- dates ---
  const eff = first(flat, new RegExp(`(?:effective(?:\\s+(?:date|on|as of))?|beginning|commencing|starting|on and after|as of)[^A-Za-z0-9]{0,5}(?:on\\s+)?${DATE}`, 'i'))
    || first(flat, new RegExp(`(?:go(?:es)? into effect|take(?:s)? effect|become(?:s)? effective)\\s+(?:on\\s+)?${DATE}`, 'i'));
  const notice = first(flat, new RegExp(`(?:date of notice|notice date|date served|date)\\s*[:\\-]\\s*${DATE}`, 'i'))
    || first(flat, new RegExp(`(?:dated|served on|issued on)\\s+${DATE}`, 'i'));
  found.effectiveDate = parseDateText(eff);
  found.noticeDate = parseDateText(notice);
  if (!found.noticeDate) {
    // first date in the document that is not the effective date, only if near the top
    const head = flat.slice(0, 400);
    const m = new RegExp(DATE, 'i').exec(head);
    const d = m ? parseDateText(m[1]) : null;
    if (d && d !== found.effectiveDate) found.noticeDate = d;
  }

  // --- parties & address ---
  const line = (labelRe) => {
    const m = new RegExp(`^\\s*(?:${labelRe})\\s*[:\\-]\\s*(.+)$`, 'im').exec(text);
    return m ? m[1].trim() : null;
  };
  const tenantLine = line('tenants?(?:\\(s\\))?(?: name)?|to|resident');
  const landlordLine = line('landlord|owner|property manager|management company|from|lessor');
  const stripRole = (s) => (s ? s.replace(/\s*[,(-]\s*(tenants?|landlord|owner|resident|lessor)s?\)?\s*$/i, '').replace(/\s+at\s+\d.*$/i, '').trim() : null);
  found.tenantName = stripRole(tenantLine);
  found.landlordName = stripRole(landlordLine);
  const addr = line('premises|property address|rental address|unit address|address|re|property|location') || (tenantLine && /\d{1,5}\s+\w+/.test(tenantLine) ? tenantLine.replace(/^.*?(?=\d{1,5}\s)/, '') : null);
  found.address = addr ? addr.replace(/\s+/g, ' ').slice(0, 200) : null;
  const zip = first(found.address || flat, /\b(94\d{3})\b/) || first(flat, /San Francisco,?\s*(?:CA|California)\s*(\d{5})/i);
  found.zip = zip || null;

  // --- other content ---
  const reasonLine = line('reasons?(?: for increase)?|basis|justification');
  const reasonSentence = first(flat, /(?:reason(?:s)?(?: for (?:the )?increase)?(?: is| are| being)?|due to|because of|based on)[:\s]+([^.]{5,160})\./i);
  const reasons = [reasonLine, reasonSentence].filter(Boolean).map((r) => r.trim().replace(/[.\s]+$/, ''));
  found.reasons = [...new Set(reasons)].slice(0, 5);

  const charges = [];
  const chargeRe = new RegExp(`(parking|storage|pet(?: rent| fee)?|utilit(?:y|ies)|water|garbage|trash|laundry|additional (?:occupant|person|tenant)[^$]{0,20}|roommate[^$]{0,20}|cleaning|amenity|package|internet)[^$.\\n]{0,40}?${MONEY}`, 'gi');
  let cm;
  while ((cm = chargeRe.exec(flat))) {
    charges.push({ description: cm[1].trim().replace(/\s+/g, ' '), amount: centsToStr(toCents(cm[2])) });
    if (charges.length >= 6) break;
  }
  found.additionalCharges = charges;

  found.bankedReferenced = /\bbank(?:ed|ing)\b/i.test(flat);
  const bankedPct = first(flat, /(\d{1,2}(?:\.\d{1,3})?)\s*%\s*(?:of the increase\s*)?(?:is\s+)?(?:a\s+)?banked/i) || first(flat, /banked[^%.]{0,60}?(\d{1,2}(?:\.\d{1,3})?)\s*%/i);
  found.bankedPercent = bankedPct || null;
  found.exemptionClaimed = first(flat, /((?:this|the) (?:unit|property|dwelling)[^.]{0,60}(?:is|are) (?:exempt|not subject)[^.]{0,100})\./i);
  found.deliveryMethod = /\bby (?:first[- ]class |certified |u\.?s\. )?mail|mailed to|via (?:u\.?s\. )?mail\b/i.test(flat) ? 'mail' : /personally served|hand[- ]delivered|delivered in person|posted (?:and|&) mailed/i.test(flat) ? (/posted (?:and|&) mailed/i.test(flat) ? 'mail' : 'personal') : 'unknown';

  // Consistency: derive nothing, but report what is absent.
  const need = [['currentRent', 'current rent'], ['proposedRent', 'proposed rent'], ['effectiveDate', 'effective date'], ['noticeDate', 'notice date'], ['increaseAmount', 'dollar amount of the increase'], ['increasePercent', 'percentage of the increase'], ['address', 'rental unit address'], ['landlordName', 'landlord name'], ['tenantName', 'tenant name']];
  for (const [k, label] of need) if (!found[k]) missing.push(label);

  const found_n = need.filter(([k]) => found[k]).length;
  return { fields: found, method: 'heuristic', confidence: found_n / need.length, missingInformation: missing, textLength: text.length };
}
