// Runtime configuration, read once from environment variables. Secrets are never logged and
// never sent to the browser; /api/health reports only booleans.

export function loadConfig(env = process.env) {
  const gatewayId = env.LINGCODE_BACKEND_ID || '';
  const gateway = (env.LINGCODE_GATEWAY_URL || (gatewayId ? `https://lingcode.dev/api/cloud/be/${gatewayId}` : '')).replace(/\/$/, '');
  const anonKey = env.LINGCODE_ANON_KEY || '';
  const managed = !!(gateway && anonKey);
  const production = env.NODE_ENV === 'production';
  return {
    production,
    port: Number(env.PORT) || 3000,
    publicUrl: (env.PUBLIC_URL || '').replace(/\/$/, ''),
    gateway,
    anonKey,
    authMode: env.AUTH_MODE || (managed ? 'lingcode' : 'local'),
    storageMode: env.STORAGE_MODE || (managed ? 'lingcode' : 'local'),
    storageBucket: env.STORAGE_BUCKET || 'private',
    dataDir: env.DATA_DIR || './.data',
    databaseUrl: env.DATABASE_URL || '',
    databaseSsl: env.DATABASE_SSL || '', // "require" | "disable" | "" (auto)
    localAuthSecret: env.LOCAL_AUTH_SECRET || '',
    openaiKey: env.OPENAI_API_KEY || '',
    openaiModel: env.OPENAI_MODEL || 'gpt-4o-mini',
    contextKey: env.CONTEXT_DEV_API_KEY || '',
    runwareKey: env.RUNWARE_API_KEY || '', // reserved; Runware is intentionally not used (see README)
    paymentsEnabled: env.PAYMENTS_ENABLED === 'true',
    auditPriceCents: 999,
    maxUploadBytes: 5 * 1024 * 1024,
  };
}
