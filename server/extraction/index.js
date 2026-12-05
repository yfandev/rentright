// Extraction orchestrator: PDF text -> OpenAI (if configured) -> rule-based fallback.
//
// Returns { method, fields, missingInformation, confidence, notes[], text?, needsClientOcr? }
//   method: "openai" | "openai+heuristic" | "heuristic" | "none"
// The caller stores `method` so the UI can say exactly how the fields were obtained.

import { extractText, getDocumentProxy } from 'unpdf';
import { extractFromText } from './heuristic.js';
import { extractWithOpenAI } from './openai.js';

export async function pdfToText(buffer) {
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const { text } = await extractText(pdf, { mergePages: true });
  return text || '';
}

function merge(primary, secondary) {
  const out = { ...secondary };
  for (const [k, v] of Object.entries(primary)) {
    const empty = v === null || v === undefined || (Array.isArray(v) && !v.length) || v === 'unknown';
    if (!empty) out[k] = v;
  }
  return out;
}

export async function extractDocument({ buffer, mime, filename, text: givenText }, { openaiKey, openaiModel, fetchImpl } = {}) {
  const notes = [];
  let text = givenText || '';
  if (!text && mime === 'application/pdf') {
    try { text = await pdfToText(buffer); } catch (e) { notes.push(`Could not read PDF text: ${e.message}`); }
  }
  const hasText = text.replace(/\s/g, '').length >= 60;
  const heur = hasText ? extractFromText(text) : null;

  if (openaiKey) {
    const r = await extractWithOpenAI({ buffer, mime, filename, text: hasText ? text : null }, { apiKey: openaiKey, model: openaiModel || undefined, fetchImpl });
    if (r.ok) {
      if (!r.isRentIncreaseNotice) notes.push('The document does not look like a rent-increase notice. Please check that you uploaded the right file.');
      const fields = heur ? merge(r.fields, heur.fields) : r.fields;
      return { method: heur ? 'openai+heuristic' : 'openai', model: r.model, fields, missingInformation: r.missingInformation, confidence: null, notes, text: hasText ? text : null, notNotice: !r.isRentIncreaseNotice };
    }
    notes.push(`OpenAI extraction failed (${r.error}); used the built-in extractor instead.`);
  }
  if (heur) {
    if (!openaiKey) notes.push('OpenAI is not configured on this server, so the built-in text extractor was used. Please review every field.');
    return { method: 'heuristic', fields: heur.fields, missingInformation: heur.missingInformation, confidence: heur.confidence, notes, text };
  }
  // No text and no model: images need OCR in the browser.
  if (mime?.startsWith('image/')) {
    notes.push('This is an image and no OpenAI key is configured. Reading the text in your browser instead (nothing is sent anywhere else).');
    return { method: 'none', fields: {}, missingInformation: [], confidence: 0, notes, needsClientOcr: true, text: null };
  }
  notes.push('No readable text was found in this PDF (it may be a scan). Enter the details manually or upload a photo of the page.');
  return { method: 'none', fields: {}, missingInformation: [], confidence: 0, notes, text: null };
}
