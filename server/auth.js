// Authentication.
//
// "lingcode" mode (production): sign-up / sign-in / Google OAuth are handled by the LingCode
// Cloud auth gateway. The server never sees a JWT signing secret; it verifies a session token
// by asking the platform who it belongs to (the rr_whoami() SQL function evaluated with the
// token's identity) and caches the answer briefly. The token lives in an HttpOnly cookie.
//
// "local" mode (development and automated tests ONLY, refused when NODE_ENV=production):
// scrypt-hashed passwords in an embedded database and HMAC-signed tokens.

import crypto from 'node:crypto';

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;
const COOKIE = 'rr_session';
const MAX_AGE_S = 7 * 24 * 3600;

export class AuthError extends Error {
  constructor(message, status = 400, code = 'auth_error') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function validateCredentials(email, password) {
  if (typeof email !== 'string' || !EMAIL_RE.test(email.trim()) || email.length > 320) throw new AuthError('Enter a valid email address.', 400, 'invalid_email');
  if (typeof password !== 'string' || password.length < 8) throw new AuthError('Password must be at least 8 characters.', 400, 'weak_password');
  if (password.length > 200) throw new AuthError('Password is too long.', 400, 'weak_password');
  return { email: email.trim().toLowerCase(), password };
}

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export const sessionCookie = {
  name: COOKIE,
  read: (req) => parseCookies(req.headers.cookie)[COOKIE] || null,
  set: (res, token, secure) => res.append('Set-Cookie', `${COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${MAX_AGE_S}${secure ? '; Secure' : ''}`),
  clear: (res, secure) => res.append('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure ? '; Secure' : ''}`),
};

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

// ---------------------------------------------------------------------------------------
function lingcodeAuth(cfg, { fetchImpl = fetch } = {}) {
  const cache = new Map(); // sha256(token) -> { id, email?, exp }
  const headers = (token) => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${token || cfg.anonKey}` });

  async function call(pathname, body, token) {
    let res;
    try {
      res = await fetchImpl(`${cfg.gateway}${pathname}`, { method: 'POST', headers: headers(token), body: JSON.stringify(body) });
    } catch (e) {
      throw new AuthError('The sign-in service is unreachable. Please try again.', 503, 'auth_unavailable');
    }
    const j = await res.json().catch(() => ({}));
    return { res, j };
  }

  function session(j) {
    const d = j?.data || j;
    const token = d?.access_token || d?.token;
    const user = d?.user;
    if (!token || !user?.id) return null;
    return { token, user: { id: user.id, email: user.email } };
  }

  return {
    mode: 'lingcode',
    async providers() {
      try {
        const res = await fetchImpl(`${cfg.gateway}/auth/providers`, { headers: headers() });
        const j = await res.json();
        return { google: !!j?.providers?.google?.available };
      } catch {
        return { google: false };
      }
    },
    async signup(email, password) {
      const c = validateCredentials(email, password);
      const { res, j } = await call('/auth/signup', c);
      const s = session(j);
      if (!res.ok || !s) throw new AuthError(String(j?.error?.message || j?.error || 'Could not create the account. The email may already be registered.').slice(0, 200), res.status === 429 ? 429 : 400, 'signup_failed');
      return s;
    },
    async signin(email, password) {
      const c = validateCredentials(email, password.slice(0, 200));
      const { res, j } = await call('/auth/signin', c);
      const s = session(j);
      if (!res.ok || !s) throw new AuthError('Incorrect email or password.', res.status === 429 ? 429 : 401, 'signin_failed');
      return s;
    },
    googleStartUrl(redirectUrl) {
      return `${cfg.gateway}/auth/oauth/google/start?redirect_url=${encodeURIComponent(redirectUrl)}&apikey=${encodeURIComponent(cfg.anonKey)}`;
    },
    /** Returns { id } for a valid token, otherwise null. */
    async verify(token) {
      if (!token || token.length > 4096) return null;
      const key = sha(token);
      const hit = cache.get(key);
      if (hit && hit.exp > Date.now()) return hit.user;
      try {
        const { res, j } = await call('/rpc', { fn: 'rr_whoami', args: [] }, token);
        const id = j?.data?.[0]?.rr_whoami;
        if (!res.ok || !/^[0-9a-f-]{36}$/i.test(id || '')) {
          cache.delete(key);
          return null;
        }
        const user = { id, token };
        cache.set(key, { user, exp: Date.now() + 60_000 });
        if (cache.size > 500) cache.delete(cache.keys().next().value);
        return user;
      } catch {
        return null;
      }
    },
  };
}

// ---------------------------------------------------------------------------------------
function localAuth(cfg, db) {
  if (cfg.production) throw new Error('AUTH_MODE=local is for development and tests only and is refused when NODE_ENV=production.');
  const secret = cfg.localAuthSecret || crypto.randomBytes(32).toString('hex');
  const sign = (id) => {
    const payload = Buffer.from(JSON.stringify({ id, exp: Date.now() + MAX_AGE_S * 1000 })).toString('base64url');
    return `${payload}.${crypto.createHmac('sha256', secret).update(payload).digest('base64url')}`;
  };
  const hash = (pw) => {
    const salt = crypto.randomBytes(16);
    return `${salt.toString('hex')}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
  };
  const check = (pw, stored) => {
    const [salt, h] = stored.split(':');
    const a = crypto.scryptSync(pw, Buffer.from(salt, 'hex'), 64);
    return crypto.timingSafeEqual(a, Buffer.from(h, 'hex'));
  };
  return {
    mode: 'local',
    async providers() { return { google: false }; },
    async signup(email, password) {
      const c = validateCredentials(email, password);
      try {
        const r = await db.system((tx) => tx.query('INSERT INTO local_users (email, pw_hash) VALUES ($1,$2) RETURNING id', [c.email, hash(c.password)]));
        const id = r.rows[0].id;
        return { token: sign(id), user: { id, email: c.email } };
      } catch (e) {
        if (/unique|duplicate/i.test(e.message)) throw new AuthError('An account with that email already exists.', 400, 'signup_failed');
        throw e;
      }
    },
    async signin(email, password) {
      const c = validateCredentials(email, password);
      const r = await db.system((tx) => tx.query('SELECT id, pw_hash FROM local_users WHERE email=$1', [c.email]));
      const u = r.rows[0];
      if (!u || !check(c.password, u.pw_hash)) throw new AuthError('Incorrect email or password.', 401, 'signin_failed');
      return { token: sign(u.id), user: { id: u.id, email: c.email } };
    },
    googleStartUrl() { return null; },
    async verify(token) {
      if (!token || typeof token !== 'string') return null;
      const [payload, sig] = token.split('.');
      if (!payload || !sig) return null;
      const good = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
      if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
      try {
        const p = JSON.parse(Buffer.from(payload, 'base64url').toString());
        return p.exp > Date.now() ? { id: p.id, token } : null;
      } catch {
        return null;
      }
    },
  };
}

export function createAuth(cfg, db, opts) {
  return cfg.authMode === 'local' ? localAuth(cfg, db) : lingcodeAuth(cfg, opts);
}

/** Tiny fixed-window limiter (per key), enough to slow credential stuffing. */
export function rateLimiter({ windowMs = 60_000, max = 20 } = {}) {
  const hits = new Map();
  return (key) => {
    const now = Date.now();
    const h = hits.get(key);
    if (!h || h.reset < now) {
      hits.set(key, { n: 1, reset: now + windowMs });
      if (hits.size > 5000) hits.delete(hits.keys().next().value);
      return true;
    }
    h.n += 1;
    return h.n <= max;
  };
}
