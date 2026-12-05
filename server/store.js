// History repository. Every function takes a transaction client and the signed-in user's id,
// and every statement filters by user_id (in addition to row-level security).

const j = (v) => JSON.stringify(v ?? null);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s) => typeof s === 'string' && UUID.test(s);

export async function audit(tx, userId, action, analysisId = null, detail = {}) {
  await tx.query('INSERT INTO audit_events (user_id, analysis_id, action, detail) VALUES ($1,$2,$3,$4::jsonb)', [userId, analysisId, action, j(detail)]);
}

export async function createAnalysis(tx, userId, { title, inputs }) {
  const r = await tx.query('INSERT INTO analyses (user_id, title, inputs) VALUES ($1,$2,$3::jsonb) RETURNING *', [userId, title || 'Rent increase analysis', j(inputs || {})]);
  await audit(tx, userId, 'analysis.create', r.rows[0].id);
  return r.rows[0];
}

export async function listAnalyses(tx, userId) {
  const r = await tx.query(
    `SELECT a.id, a.title, a.status, a.created_at, a.updated_at,
            a.report->>'status' AS result_status, a.report->>'statusLabel' AS result_label,
            a.report->'increase'->>'currentRentCents' AS current_cents, a.report->'increase'->>'proposedRentCents' AS proposed_cents,
            a.report->'increase'->>'percentBps' AS percent_bps, a.report->'increase'->>'address' AS address,
            (SELECT count(*) FROM documents d WHERE d.analysis_id = a.id AND d.user_id = $1)::int AS documents,
            (SELECT count(*) FROM letters l WHERE l.analysis_id = a.id AND l.user_id = $1)::int AS letters
       FROM analyses a WHERE a.user_id = $1 ORDER BY a.created_at DESC LIMIT 200`, [userId]);
  return r.rows;
}

export async function getAnalysis(tx, userId, id) {
  if (!isUuid(id)) return null;
  const a = (await tx.query('SELECT * FROM analyses WHERE id=$1 AND user_id=$2', [id, userId])).rows[0];
  if (!a) return null;
  const docs = (await tx.query('SELECT id, filename, mime_type, size_bytes, extraction_method, created_at FROM documents WHERE analysis_id=$1 AND user_id=$2 ORDER BY created_at', [id, userId])).rows;
  const letters = (await tx.query('SELECT * FROM letters WHERE analysis_id=$1 AND user_id=$2 ORDER BY created_at DESC', [id, userId])).rows;
  const evidence = (await tx.query('SELECT rule_id, title, source_url, source_title, retrieved_at, retrieval, passage, passage_kind FROM evidence WHERE analysis_id=$1 AND user_id=$2 ORDER BY created_at, rule_id', [id, userId])).rows;
  return { ...a, documents: docs, letters, evidence };
}

export async function touch(tx, userId, id, patch) {
  // patch: { title?, status?, inputs?, extracted?, confirmed?, report? }
  const sets = [];
  const vals = [];
  const add = (col, val, cast = '') => { vals.push(val); sets.push(`${col} = $${vals.length}${cast}`); };
  if (patch.title !== undefined) add('title', patch.title);
  if (patch.status !== undefined) add('status', patch.status);
  if (patch.inputs !== undefined) add('inputs', j(patch.inputs), '::jsonb');
  if (patch.extracted !== undefined) add('extracted', j(patch.extracted), '::jsonb');
  if (patch.confirmed !== undefined) add('confirmed', j(patch.confirmed), '::jsonb');
  if (patch.report !== undefined) add('report', j(patch.report), '::jsonb');
  sets.push('updated_at = now()');
  vals.push(id, userId);
  const r = await tx.query(`UPDATE analyses SET ${sets.join(', ')} WHERE id = $${vals.length - 1} AND user_id = $${vals.length} RETURNING id`, vals);
  return r.rows.length === 1;
}

export async function insertDocument(tx, userId, d) {
  const r = await tx.query(
    `INSERT INTO documents (id, user_id, analysis_id, storage_bucket, storage_path, filename, mime_type, size_bytes, sha256, extraction_method, extracted_text)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id, filename, mime_type, size_bytes, extraction_method, created_at`,
    [d.id, userId, d.analysisId, d.bucket, d.path, d.filename, d.mime, d.size, d.sha256, d.method || null, d.text || null]);
  await audit(tx, userId, 'document.upload', d.analysisId, { documentId: d.id, mime: d.mime, size: d.size });
  return r.rows[0];
}

export async function getDocument(tx, userId, analysisId, docId) {
  if (!isUuid(analysisId) || !isUuid(docId)) return null;
  return (await tx.query('SELECT * FROM documents WHERE id=$1 AND analysis_id=$2 AND user_id=$3', [docId, analysisId, userId])).rows[0] || null;
}

export async function updateDocumentExtraction(tx, userId, docId, method, text) {
  await tx.query('UPDATE documents SET extraction_method=$1, extracted_text=$2 WHERE id=$3 AND user_id=$4', [method, text, docId, userId]);
}

export async function replaceEvidence(tx, userId, analysisId, evidence) {
  await tx.query('DELETE FROM evidence WHERE analysis_id=$1 AND user_id=$2', [analysisId, userId]);
  for (const e of evidence) {
    await tx.query(
      `INSERT INTO evidence (user_id, analysis_id, rule_id, title, source_url, source_title, retrieved_at, retrieval, passage, passage_kind)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [userId, analysisId, e.ruleId, e.title, e.sourceUrl, e.sourceTitle, e.retrievedAt, e.retrieval, e.passage, e.passageKind]);
  }
}

export async function insertLetter(tx, userId, analysisId, body, generatedBy) {
  const r = await tx.query('INSERT INTO letters (user_id, analysis_id, body, generated_by) VALUES ($1,$2,$3,$4) RETURNING *', [userId, analysisId, body, generatedBy]);
  await audit(tx, userId, 'letter.generate', analysisId, { letterId: r.rows[0].id, generatedBy });
  return r.rows[0];
}

export async function getLetter(tx, userId, letterId) {
  if (!isUuid(letterId)) return null;
  return (await tx.query('SELECT * FROM letters WHERE id=$1 AND user_id=$2', [letterId, userId])).rows[0] || null;
}

export async function updateLetter(tx, userId, letterId, { body, saved }) {
  const r = await tx.query('UPDATE letters SET body = COALESCE($1, body), saved = COALESCE($2, saved), updated_at = now() WHERE id=$3 AND user_id=$4 RETURNING *', [body ?? null, saved ?? null, letterId, userId]);
  if (r.rows[0]) await audit(tx, userId, 'letter.update', r.rows[0].analysis_id, { letterId, saved: r.rows[0].saved });
  return r.rows[0] || null;
}

export async function deleteLetter(tx, userId, letterId) {
  const r = await tx.query('DELETE FROM letters WHERE id=$1 AND user_id=$2 RETURNING analysis_id', [letterId, userId]);
  if (r.rows[0]) await audit(tx, userId, 'letter.delete', r.rows[0].analysis_id, { letterId });
  return r.rows.length === 1;
}

/** Deletes the analysis (cascades to documents/evidence/letters) and returns the storage paths to purge. */
export async function deleteAnalysis(tx, userId, id) {
  if (!isUuid(id)) return null;
  const docs = (await tx.query('SELECT storage_path FROM documents WHERE analysis_id=$1 AND user_id=$2', [id, userId])).rows;
  const r = await tx.query('DELETE FROM analyses WHERE id=$1 AND user_id=$2 RETURNING id', [id, userId]);
  if (!r.rows.length) return null;
  await audit(tx, userId, 'analysis.delete', null, { analysisId: id, documents: docs.length });
  return docs.map((d) => d.storage_path);
}

export async function deleteDocument(tx, userId, analysisId, docId) {
  if (!isUuid(analysisId) || !isUuid(docId)) return null;
  const r = await tx.query('DELETE FROM documents WHERE id=$1 AND analysis_id=$2 AND user_id=$3 RETURNING storage_path', [docId, analysisId, userId]);
  if (!r.rows[0]) return null;
  await audit(tx, userId, 'document.delete', analysisId, { documentId: docId });
  return r.rows[0].storage_path;
}
