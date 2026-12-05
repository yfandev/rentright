// OpenAI-backed document understanding (server-side only; the key never reaches the browser).
//
// Uses the Chat Completions API with a strict JSON schema. Images are sent as data URLs and
// PDFs as file inputs. The model is told to return null for anything not on the document;
// the response is then validated and sanitised so a model error cannot inject a value that
// is not in the expected shape. Failures return { ok:false, error } and the caller falls
// back to the rule-based extractor.

const ENDPOINT = 'https://api.openai.com/v1/chat/completions';

const NULLABLE_STR = { type: ['string', 'null'] };
export const EXTRACTION_SCHEMA = {
  name: 'rent_notice',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['isRentIncreaseNotice', 'landlordName', 'tenantName', 'address', 'zip', 'noticeDate', 'effectiveDate', 'currentRent', 'proposedRent', 'increaseAmount', 'increasePercent', 'reasons', 'additionalCharges', 'bankedReferenced', 'bankedPercent', 'exemptionClaimed', 'deliveryMethod', 'missingInformation'],
    properties: {
      isRentIncreaseNotice: { type: 'boolean' },
      landlordName: NULLABLE_STR, tenantName: NULLABLE_STR, address: NULLABLE_STR, zip: NULLABLE_STR,
      noticeDate: { type: ['string', 'null'], description: 'YYYY-MM-DD' },
      effectiveDate: { type: ['string', 'null'], description: 'YYYY-MM-DD' },
      currentRent: { type: ['number', 'null'], description: 'Dollars per month' },
      proposedRent: { type: ['number', 'null'], description: 'Dollars per month' },
      increaseAmount: { type: ['number', 'null'], description: 'Dollars, as stated on the notice' },
      increasePercent: { type: ['number', 'null'], description: 'Percent, as stated on the notice (7.5 means 7.5%)' },
      reasons: { type: 'array', items: { type: 'string' } },
      additionalCharges: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['description', 'amount'], properties: { description: { type: 'string' }, amount: { type: ['number', 'null'] } } } },
      bankedReferenced: { type: 'boolean', description: 'true only if the notice itself mentions banked increases' },
      bankedPercent: { type: ['number', 'null'] },
      exemptionClaimed: NULLABLE_STR,
      deliveryMethod: { type: 'string', enum: ['personal', 'mail', 'unknown'] },
      missingInformation: { type: 'array', items: { type: 'string' } },
    },
  },
};

const SYSTEM = `You extract fields from a residential rent-increase notice for a tenant tool.
Rules:
- Report ONLY what is written on the document. Never infer, estimate or calculate a value that is not printed. Use null (or an empty array) when a field is absent or unreadable.
- Dates must be YYYY-MM-DD. Money values are plain numbers in dollars.
- increaseAmount and increasePercent are the figures STATED on the notice, not figures you compute.
- reasons: the landlord's stated reasons, short and verbatim where possible.
- additionalCharges: any other charges the notice adds (parking, utilities, pet, occupant fees...).
- bankedReferenced is true only if the notice itself mentions banked rent increases.
- missingInformation: things a rent-increase notice would normally state that are not on this document (for example the effective date, the dollar amount, the percentage).
- If the document is not a rent-increase notice, set isRentIncreaseNotice false and leave other fields null.
Do not give legal advice or opinions.`;

const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const strOrNull = (v, max = 300) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const dateOrNull = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

export function sanitizeModelOutput(o) {
  if (!o || typeof o !== 'object') return null;
  const fixed = (n) => (n === null ? null : n.toFixed(2));
  return {
    isRentIncreaseNotice: o.isRentIncreaseNotice !== false,
    fields: {
      landlordName: strOrNull(o.landlordName, 200), tenantName: strOrNull(o.tenantName, 200), address: strOrNull(o.address, 200),
      zip: /^\d{5}$/.test(o.zip || '') ? o.zip : null,
      noticeDate: dateOrNull(o.noticeDate), effectiveDate: dateOrNull(o.effectiveDate),
      currentRent: fixed(num(o.currentRent)), proposedRent: fixed(num(o.proposedRent)), increaseAmount: fixed(num(o.increaseAmount)),
      increasePercent: num(o.increasePercent) === null ? null : String(num(o.increasePercent)),
      reasons: (Array.isArray(o.reasons) ? o.reasons : []).map((r) => strOrNull(r)).filter(Boolean).slice(0, 8),
      additionalCharges: (Array.isArray(o.additionalCharges) ? o.additionalCharges : []).map((c) => ({ description: strOrNull(c?.description, 200), amount: num(c?.amount) === null ? null : num(c.amount).toFixed(2) })).filter((c) => c.description).slice(0, 8),
      bankedReferenced: o.bankedReferenced === true,
      bankedPercent: num(o.bankedPercent) === null ? null : String(num(o.bankedPercent)),
      exemptionClaimed: strOrNull(o.exemptionClaimed),
      deliveryMethod: ['personal', 'mail'].includes(o.deliveryMethod) ? o.deliveryMethod : 'unknown',
    },
    missingInformation: (Array.isArray(o.missingInformation) ? o.missingInformation : []).map((m) => strOrNull(m, 200)).filter(Boolean).slice(0, 10),
  };
}

export async function extractWithOpenAI({ buffer, mime, filename, text }, { apiKey, model = 'gpt-4o-mini', fetchImpl = fetch, timeoutMs = 60000 }) {
  const userContent = [{ type: 'text', text: 'Extract the fields from this rent-increase notice.' }];
  if (text) userContent.push({ type: 'text', text: `Document text:\n"""\n${text.slice(0, 20000)}\n"""` });
  if (buffer && mime?.startsWith('image/')) {
    userContent.push({ type: 'image_url', image_url: { url: `data:${mime};base64,${buffer.toString('base64')}`, detail: 'high' } });
  } else if (buffer && mime === 'application/pdf' && !text) {
    userContent.push({ type: 'file', file: { filename: filename || 'notice.pdf', file_data: `data:application/pdf;base64,${buffer.toString('base64')}` } });
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, temperature: 0, messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: userContent }], response_format: { type: 'json_schema', json_schema: EXTRACTION_SCHEMA } }),
      signal: ctrl.signal,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: `OpenAI HTTP ${res.status}: ${body?.error?.message || 'request failed'}`.slice(0, 300) };
    const content = body?.choices?.[0]?.message?.content;
    let parsed;
    try { parsed = JSON.parse(content); } catch { return { ok: false, error: 'OpenAI returned non-JSON content' }; }
    const clean = sanitizeModelOutput(parsed);
    if (!clean) return { ok: false, error: 'OpenAI returned an unexpected shape' };
    return { ok: true, model: body.model || model, ...clean };
  } catch (e) {
    return { ok: false, error: e.name === 'AbortError' ? 'OpenAI request timed out' : `OpenAI request failed: ${e.message}` };
  } finally {
    clearTimeout(timer);
  }
}
