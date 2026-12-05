// Private document storage.
//   lingcode: LingCode Cloud PRIVATE bucket, accessed with the signed-in user's token so the
//             platform namespaces and access-gates objects per user.
//   local:    files under DATA_DIR/uploads/<userId>/ (development and tests).
// Documents are never public; the browser only ever receives bytes through an authenticated
// API route that first checks ownership.

import fs from 'node:fs';
import path from 'node:path';

function safeSegment(s) {
  return String(s).replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '_').slice(0, 120) || 'file';
}

export function objectPath(userId, analysisId, docId, filename) {
  return `${safeSegment(userId)}/${safeSegment(analysisId)}/${safeSegment(docId)}-${safeSegment(filename)}`;
}

export function createStorage(cfg, { fetchImpl = fetch } = {}) {
  if (cfg.storageMode === 'local') {
    const root = path.resolve(cfg.dataDir, 'uploads');
    const full = (p) => {
      const f = path.resolve(root, p);
      if (!f.startsWith(root + path.sep)) throw new Error('invalid storage path');
      return f;
    };
    return {
      mode: 'local',
      bucket: 'local',
      async put(_token, p, buffer) { const f = full(p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, buffer); },
      async get(_token, p) { return fs.readFileSync(full(p)); },
      async remove(_token, p) { fs.rmSync(full(p), { force: true }); },
    };
  }
  const bucket = cfg.storageBucket;
  const hdr = (token) => ({ Authorization: `Bearer ${token}` });
  return {
    mode: 'lingcode',
    bucket,
    async put(token, p, buffer, mime) {
      const res = await fetchImpl(`${cfg.gateway}/storage/upload`, { method: 'POST', headers: { ...hdr(token), 'Content-Type': 'application/json' }, body: JSON.stringify({ bucket, path: p, content_type: mime, data_b64: buffer.toString('base64') }) });
      if (!res.ok) throw new Error(`storage upload failed (HTTP ${res.status})`);
    },
    async get(token, p) {
      const res = await fetchImpl(`${cfg.gateway}/storage/object?bucket=${encodeURIComponent(bucket)}&path=${encodeURIComponent(p)}`, { headers: hdr(token), redirect: 'follow' });
      if (!res.ok) throw new Error(`storage read failed (HTTP ${res.status})`);
      return Buffer.from(await res.arrayBuffer());
    },
    async remove(token, p) {
      const res = await fetchImpl(`${cfg.gateway}/storage/remove`, { method: 'POST', headers: { ...hdr(token), 'Content-Type': 'application/json' }, body: JSON.stringify({ bucket, path: p }) });
      if (!res.ok) throw new Error(`storage remove failed (HTTP ${res.status})`);
    },
  };
}

const SIGNATURES = [
  { mime: 'application/pdf', test: (b) => b.slice(0, 5).toString('latin1') === '%PDF-' },
  { mime: 'image/png', test: (b) => b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: 'image/jpeg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/webp', test: (b) => b.slice(0, 4).toString('latin1') === 'RIFF' && b.slice(8, 12).toString('latin1') === 'WEBP' },
];

/** Identify an upload by its bytes (never trust the client-declared type). */
export function sniffMime(buffer) {
  if (!buffer || buffer.length < 12) return null;
  return SIGNATURES.find((s) => s.test(buffer))?.mime || null;
}
