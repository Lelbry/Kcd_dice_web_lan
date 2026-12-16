// Authentication helpers: cookie sessions, rate limiting, and the /api router.
import express from 'express';
import { isValidHexColor } from './protocol.js';
import { validateLoadoutArray } from './engine/dice-types.js';
import { isValidBadge } from './engine/badges.js';
import { GAME_MODE_IDS } from './engine/rules.js';

export const SESSION_COOKIE = 'kcd_sid';
const SESSION_MAX_AGE_SECONDS = 30 * 24 * 3600;
const USERNAME_RE = /^[a-zA-Zа-яА-ЯёЁ0-9_.-]{2,24}$/;

export function parseCookies(cookieHeader) {
  const out = {};
  if (typeof cookieHeader !== 'string' || !cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    if (!key) continue;
    let value = part.slice(eq + 1).trim();
    if (value.length >= 2 && value[0] === '"' && value[value.length - 1] === '"') {
      value = value.slice(1, -1);
    }
    try {
      out[key] = decodeURIComponent(value);
    } catch {
      out[key] = value;
    }
  }
  return out;
}

function isSecureRequest(req) {
  if (req.secure) return true;
  const proto = req.headers && req.headers['x-forwarded-proto'];
  if (typeof proto !== 'string') return false;
  return proto.split(',')[0].trim().toLowerCase() === 'https';
}

export function setSessionCookie(req, res, token) {
  const value = encodeURIComponent(String(token));
  let cookie = `${SESSION_COOKIE}=${value}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_SECONDS}`;
  if (isSecureRequest(req)) cookie += '; Secure';
  res.setHeader('Set-Cookie', cookie);
}

export function clearSessionCookie(req, res) {
  let cookie = `${SESSION_COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`;
  if (isSecureRequest(req)) cookie += '; Secure';
  res.setHeader('Set-Cookie', cookie);
}

export function createRateLimiter({ windowMs = 5 * 60 * 1000, max = 20, maxEntries = 10_000 } = {}) {
  const buckets = new Map();
  let lastCleanup = 0;

  function cleanup(now) {
    if (now - lastCleanup < 1000 && buckets.size < maxEntries) return;
    lastCleanup = now;
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
    while (buckets.size >= maxEntries) {
      let oldestKey = null;
      let oldest = Infinity;
      for (const [key, bucket] of buckets) {
        if (bucket.resetAt < oldest) {
          oldest = bucket.resetAt;
          oldestKey = key;
        }
      }
      if (oldestKey === null) break;
      buckets.delete(oldestKey);
    }
  }

  return function rateLimiter(req, res, next) {
    const now = Date.now();
    cleanup(now);
    const ip = req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
    let bucket = buckets.get(ip);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(ip, bucket);
    }
    bucket.count += 1;
    if (bucket.count > max) {
      const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({ error: 'rate_limited' });
    }
    return next();
  };
}

export function resolveUserFromCookieHeader(db, cookieHeader) {
  const cookies = parseCookies(cookieHeader);
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;
  return db.getSessionUser(token);
}

function publicUser(user) {
  if (!user) return null;
  const stats = user.stats || {
    rating: user.rating,
    winsPvp: user.winsPvp,
    lossesPvp: user.lossesPvp,
    winsBot: user.winsBot,
    lossesBot: user.lossesBot,
  };
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    color: user.color,
    badgeId: user.badgeId,
    loadouts: user.loadouts || {},
    unlocks: Array.isArray(user.unlocks) ? user.unlocks : [],
    stats: {
      rating: stats.rating,
      winsPvp: stats.winsPvp,
      lossesPvp: stats.lossesPvp,
      winsBot: stats.winsBot,
      lossesBot: stats.lossesBot,
    },
  };
}

function requireAuth(db) {
  return function authMiddleware(req, res, next) {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (!token) return res.status(401).json({ error: 'unauthorized' });
    const user = db.getSessionUser(token);
    if (!user) return res.status(401).json({ error: 'unauthorized' });
    req.user = user;
    req.sessionToken = token;
    return next();
  };
}

export function createAuthRouter(db) {
  const router = express.Router();
  const registerLimiter = createRateLimiter({ windowMs: 5 * 60 * 1000, max: 20 });
  const loginLimiter = createRateLimiter({ windowMs: 5 * 60 * 1000, max: 20 });
  const giftLimiter = createRateLimiter({ windowMs: 5 * 60 * 1000, max: 20 });
  const auth = requireAuth(db);

  router.post('/auth/register', registerLimiter, (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!USERNAME_RE.test(username)) {
      return res.status(400).json({ error: 'invalid_username' });
    }
    if (password.length < 3 || password.length > 128) {
      return res.status(400).json({ error: 'invalid_password' });
    }
    let displayName;
    if (body.displayName !== undefined && body.displayName !== null) {
      if (typeof body.displayName !== 'string') {
        return res.status(400).json({ error: 'invalid_display_name' });
      }
      displayName = body.displayName.trim().slice(0, 20);
    }
    if (db.getUserByUsername(username)) {
      return res.status(409).json({ error: 'username_taken' });
    }
    let user;
    try {
      user = db.createUser({ username, password, displayName });
    } catch (err) {
      if (err && err.code === 'username_taken') {
        return res.status(409).json({ error: 'username_taken' });
      }
      throw err;
    }
    const token = db.createSession(user.id);
    setSessionCookie(req, res, token);
    return res.json({ user: publicUser(user) });
  });

  router.post('/auth/login', loginLimiter, (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const username = typeof body.username === 'string' ? body.username : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const user = db.verifyUserLogin(username, password);
    if (!user) return res.status(401).json({ error: 'invalid_credentials' });
    const token = db.createSession(user.id);
    setSessionCookie(req, res, token);
    return res.json({ user: publicUser(user) });
  });

  router.post('/auth/logout', (req, res) => {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (token) db.deleteSession(token);
    clearSessionCookie(req, res);
    return res.json({ ok: true });
  });

  router.get('/auth/me', (req, res) => {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    const user = token ? db.getSessionUser(token) : null;
    return res.json({ user: publicUser(user) });
  });

  router.patch('/profile', auth, (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const patch = {};
    if (body.displayName !== undefined) {
      if (typeof body.displayName !== 'string') {
        return res.status(400).json({ error: 'invalid_display_name' });
      }
      const name = body.displayName.trim();
      if (name.length < 1 || name.length > 20) {
        return res.status(400).json({ error: 'invalid_display_name' });
      }
      patch.displayName = name;
    }
    if (body.color !== undefined) {
      if (!isValidHexColor(body.color)) {
        return res.status(400).json({ error: 'invalid_color' });
      }
      patch.color = body.color;
    }
    if (body.badgeId !== undefined) {
      if (!isValidBadge(body.badgeId)) {
        return res.status(400).json({ error: 'invalid_badge' });
      }
      patch.badgeId = body.badgeId;
    }
    if (body.loadouts !== undefined) {
      if (!body.loadouts || typeof body.loadouts !== 'object' || Array.isArray(body.loadouts)) {
        return res.status(400).json({ error: 'invalid_loadout' });
      }
      const unlockedIds = new Set(db.getUserUnlockedDiceIds(req.user.id));
      const nextLoadouts = Object.assign({}, req.user.loadouts || {});
      for (const mode of Object.keys(body.loadouts)) {
        if (GAME_MODE_IDS.indexOf(mode) === -1) {
          return res.status(400).json({ error: 'invalid_loadout' });
        }
        const validated = validateLoadoutArray(body.loadouts[mode], mode, unlockedIds);
        if (!validated) return res.status(400).json({ error: 'invalid_loadout' });
        nextLoadouts[mode] = [...validated];
      }
      patch.loadouts = nextLoadouts;
    }
    const updated = db.updateUserProfile(req.user.id, patch);
    return res.json({ user: publicUser(updated) });
  });

  router.post('/gifts/redeem', giftLimiter, auth, (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    const result = db.redeemGiftCode(req.user.id, code);
    if (!result.ok) return res.status(400).json({ error: result.error });
    const unlocks = db.getUserUnlockedDiceIds(req.user.id);
    return res.json({
      ok: true,
      itemType: result.itemType,
      itemId: result.itemId,
      greeting: result.greeting === undefined ? null : result.greeting,
      unlocks,
    });
  });

  return router;
}
