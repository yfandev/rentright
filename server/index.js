import path from 'node:path';
import { loadConfig } from './config.js';
import { createDb } from './db.js';
import { createAuth } from './auth.js';
import { createStorage } from './storage.js';
import { createResearcher } from './research/research.js';
import { createApp } from './app.js';

const cfg = loadConfig();
if (!cfg.databaseUrl) cfg.pgliteDir = path.resolve(cfg.dataDir, 'pglite');
if (cfg.production && cfg.authMode === 'local') {
  console.error('Refusing to start: local auth is not allowed in production. Set LINGCODE_BACKEND_ID and LINGCODE_ANON_KEY.');
  process.exit(1);
}
const db = await createDb(cfg);
const auth = createAuth(cfg, db);
const storage = createStorage(cfg);
const researcher = createResearcher({ contextKey: cfg.contextKey || null });
const app = createApp({ cfg, db, auth, storage, researcher });
const server = app.listen(cfg.port, '0.0.0.0', () => console.log(`RentRight listening on :${cfg.port} (db=${db.kind}, auth=${auth.mode}, storage=${storage.mode})`));
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    server.close(() => db.close().finally(() => process.exit(0)));
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
