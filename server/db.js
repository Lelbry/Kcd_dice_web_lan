// SQLite persistence for accounts, sessions, unlocks, gift codes and match history.
// Uses the built-in node:sqlite module (Node >= 22.13), no external dependencies.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCRYPT_KEYLEN = 64;
const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
const ELO_K = 24;
const MIN_RATING = 100;

function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(String(password), salt, SCRYPT_KEYLEN);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  if (typeof stored !== 'string') return false;
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const salt = Buffer.from(parts[0], 'hex');
  const expected = Buffer.from(parts[1], 'hex');
  if (salt.length === 0 || expected.length === 0) return false;
  const actual = scryptSync(String(password), salt, expected.length);
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

function hashToken(rawToken) {
  return createHash('sha256').update(String(rawToken)).digest('hex');
}

function parseLoadouts(json) {
  if (!json) return {};
  try {
    const parsed = JSON.parse(json);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch {
    // ignore malformed JSON — treat as empty loadouts
  }
  return {};
}

export function createDb(dbPath = process.env.KCD_DB_PATH || join(__dirname, '..', 'data', 'kcddice.db')) {
  const isMemory = dbPath === ':memory:';
  if (!isMemory) mkdirSync(dirname(dbPath), { recursive: true });

  const raw = new DatabaseSync(dbPath);
  raw.exec('PRAGMA foreign_keys = ON;');
  raw.exec('PRAGMA busy_timeout = 5000;');
  if (!isMemory) raw.exec('PRAGMA journal_mode = WAL;');

  raw.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#f4e8c1',
      badge_id TEXT NOT NULL DEFAULT 'none',
      loadouts_json TEXT,
      rating INTEGER NOT NULL DEFAULT 1000,
      wins_pvp INTEGER NOT NULL DEFAULT 0,
      losses_pvp INTEGER NOT NULL DEFAULT 0,
      wins_bot INTEGER NOT NULL DEFAULT 0,
      losses_bot INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_unlocks (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      item_type TEXT NOT NULL,
      item_id TEXT NOT NULL,
      granted_by TEXT,
      granted_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, item_type, item_id)
    );

    CREATE TABLE IF NOT EXISTS gift_codes (
      code TEXT PRIMARY KEY COLLATE NOCASE,
      item_type TEXT NOT NULL,
      item_id TEXT NOT NULL,
      max_uses INTEGER,
      uses_count INTEGER NOT NULL DEFAULT 0,
      greeting_text TEXT,
      created_at INTEGER NOT NULL,
      expires_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS matches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mode TEXT NOT NULL,
      target_score INTEGER NOT NULL,
      tier TEXT,
      is_bot INTEGER NOT NULL DEFAULT 0,
      p1_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      p2_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      p1_name TEXT NOT NULL,
      p2_name TEXT NOT NULL,
      p1_score INTEGER NOT NULL,
      p2_score INTEGER NOT NULL,
      winner_slot INTEGER NOT NULL,
      winner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      surrendered INTEGER NOT NULL DEFAULT 0,
      started_at INTEGER,
      finished_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_matches_finished ON matches(finished_at);
  `);

  const stmt = (sql) => raw.prepare(sql);

  function getUserUnlocks(userId) {
    const rows = stmt(
      'SELECT item_type, item_id, granted_by, granted_at FROM user_unlocks WHERE user_id = ? ORDER BY granted_at ASC, item_id ASC'
    ).all(userId);
    return rows.map((r) => ({
      itemType: r.item_type,
      itemId: r.item_id,
      grantedBy: r.granted_by,
      grantedAt: r.granted_at,
    }));
  }

  function getUserUnlockedDiceIds(userId) {
    const rows = stmt(
      "SELECT item_id FROM user_unlocks WHERE user_id = ? AND item_type = 'dice' ORDER BY item_id ASC"
    ).all(userId);
    return rows.map((r) => r.item_id);
  }

  function formatUser(row) {
    if (!row) return null;
    const winsPvp = Number(row.wins_pvp) || 0;
    const lossesPvp = Number(row.losses_pvp) || 0;
    const winsBot = Number(row.wins_bot) || 0;
    const lossesBot = Number(row.losses_bot) || 0;
    const stats = {
      rating: row.rating,
      gamesPlayed: winsPvp + lossesPvp + winsBot + lossesBot,
      winsPvp: row.wins_pvp,
      lossesPvp: row.losses_pvp,
      winsBot: row.wins_bot,
      lossesBot: row.losses_bot,
    };
    return {
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      color: row.color,
      badgeId: row.badge_id,
      loadouts: parseLoadouts(row.loadouts_json),
      unlocks: getUserUnlockedDiceIds(row.id),
      stats,
      rating: row.rating,
      winsPvp: row.wins_pvp,
      lossesPvp: row.losses_pvp,
      winsBot: row.wins_bot,
      lossesBot: row.losses_bot,
      createdAt: row.created_at,
      lastSeenAt: row.last_seen_at,
    };
  }

  function getRawUserById(id) {
    return stmt('SELECT * FROM users WHERE id = ?').get(id) || null;
  }

  function getRawUserByUsername(username) {
    return stmt('SELECT * FROM users WHERE username = ?').get(username) || null;
  }

  function createUser({ username, password, displayName } = {}) {
    if (typeof username !== 'string' || !username.trim()) throw new Error('invalid_username');
    if (typeof password !== 'string' || !password) throw new Error('invalid_password');
    const uname = username.trim();
    const name = (typeof displayName === 'string' && displayName.trim())
      ? displayName.trim().slice(0, 20)
      : uname.slice(0, 20);
    const now = Date.now();
    try {
      const res = stmt(
        `INSERT INTO users (username, display_name, password_hash, created_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?)`
      ).run(uname, name, hashPassword(password), now, now);
      return getUserById(Number(res.lastInsertRowid));
    } catch (err) {
      if (/UNIQUE constraint failed: users\.username/i.test(String(err && err.message))) {
        const e = new Error('username_taken');
        e.code = 'username_taken';
        throw e;
      }
      throw err;
    }
  }

  function getUserById(id) {
    if (id === null || id === undefined) return null;
    return formatUser(getRawUserById(id));
  }

  function getUserByUsername(username) {
    if (typeof username !== 'string') return null;
    return formatUser(getRawUserByUsername(username.trim()));
  }

  function verifyUserLogin(username, password) {
    if (typeof username !== 'string' || typeof password !== 'string') return null;
    const row = getRawUserByUsername(username.trim());
    if (!row) return null;
    if (!verifyPassword(password, row.password_hash)) return null;
    const now = Date.now();
    stmt('UPDATE users SET last_seen_at = ? WHERE id = ?').run(now, row.id);
    return getUserById(row.id);
  }

  function updateUserProfile(userId, patch = {}) {
    if (!getRawUserById(userId)) return null;
    const sets = [];
    const values = [];
    if (patch.displayName !== undefined) {
      sets.push('display_name = ?');
      values.push(String(patch.displayName).trim().slice(0, 20));
    }
    if (patch.color !== undefined) {
      sets.push('color = ?');
      values.push(String(patch.color));
    }
    if (patch.badgeId !== undefined) {
      sets.push('badge_id = ?');
      values.push(String(patch.badgeId));
    }
    if (patch.loadouts !== undefined) {
      sets.push('loadouts_json = ?');
      values.push(patch.loadouts === null ? null : JSON.stringify(patch.loadouts));
    }
    if (sets.length > 0) {
      values.push(userId);
      stmt(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...values);
    }
    return getUserById(userId);
  }

  function updateUserPassword(userId, newPassword) {
    if (typeof newPassword !== 'string' || newPassword.length === 0) return false;
    const res = stmt('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), userId);
    return Number(res.changes) > 0;
  }

  function createSession(userId, ttlMs = SESSION_TTL_MS) {
    if (!getRawUserById(userId)) throw new Error('user_not_found');
    const token = randomBytes(32).toString('base64url');
    const now = Date.now();
    const expiresAt = now + (Number.isFinite(ttlMs) ? ttlMs : SESSION_TTL_MS);
    stmt(
      'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
    ).run(hashToken(token), userId, expiresAt, now);
    return token;
  }

  function getSessionUser(rawToken) {
    if (typeof rawToken !== 'string' || !rawToken) return null;
    const tokenHash = hashToken(rawToken);
    const row = stmt(
      `SELECT s.token_hash, s.user_id, s.expires_at, u.*
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ?`
    ).get(tokenHash);
    if (!row) return null;
    if (row.expires_at <= Date.now()) {
      stmt('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
      return null;
    }
    const now = Date.now();
    stmt('UPDATE users SET last_seen_at = ? WHERE id = ?').run(now, row.user_id);
    const fresh = getRawUserById(row.user_id);
    return formatUser(fresh);
  }

  function deleteSession(rawToken) {
    if (typeof rawToken !== 'string' || !rawToken) return false;
    const res = stmt('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(rawToken));
    return Number(res.changes) > 0;
  }

  function pruneExpiredSessions() {
    const res = stmt('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
    return Number(res.changes);
  }

  function grantUnlock(userId, itemType, itemId, grantedBy = 'admin') {
    stmt(
      `INSERT INTO user_unlocks (user_id, item_type, item_id, granted_by, granted_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, item_type, item_id) DO NOTHING`
    ).run(userId, itemType, itemId, grantedBy, Date.now());
    return getUserUnlocks(userId);
  }

  function revokeUnlock(userId, itemType, itemId) {
    const res = stmt(
      'DELETE FROM user_unlocks WHERE user_id = ? AND item_type = ? AND item_id = ?'
    ).run(userId, itemType, itemId);
    return Number(res.changes) > 0;
  }

  function createGiftCode({
    code,
    itemType = 'dice',
    itemId,
    maxUses = null,
    greetingText = null,
    expiresAt = null,
  } = {}) {
    if (typeof code !== 'string' || !code.trim()) throw new Error('invalid_code');
    if (typeof itemId !== 'string' || !itemId) throw new Error('invalid_item');
    const normalizedCode = code.trim();
    const res = stmt(
      `INSERT INTO gift_codes (code, item_type, item_id, max_uses, uses_count, greeting_text, created_at, expires_at)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?)`
    ).run(
      normalizedCode,
      itemType,
      itemId,
      maxUses === null || maxUses === undefined ? null : Number(maxUses),
      greetingText === undefined ? null : greetingText,
      Date.now(),
      expiresAt === null || expiresAt === undefined ? null : Number(expiresAt)
    );
    return getGiftCode(normalizedCode) || { code: normalizedCode, itemType, itemId, maxUses, usesCount: 0, greetingText, expiresAt };
  }

  function mapGiftRow(row) {
    if (!row) return null;
    return {
      code: row.code,
      itemType: row.item_type,
      itemId: row.item_id,
      maxUses: row.max_uses,
      usesCount: row.uses_count,
      greetingText: row.greeting_text,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
    };
  }

  function getGiftCode(code) {
    if (typeof code !== 'string') return null;
    const row = stmt('SELECT * FROM gift_codes WHERE code = ?').get(code.trim());
    return mapGiftRow(row);
  }

  function listGiftCodes() {
    return stmt('SELECT * FROM gift_codes ORDER BY created_at DESC, code ASC').all().map(mapGiftRow);
  }

  function listUsers() {
    return stmt('SELECT * FROM users ORDER BY id ASC').all().map(formatUser);
  }

  function redeemGiftCode(userId, rawCode) {
    const code = typeof rawCode === 'string' ? rawCode.trim() : '';
    if (!code) return { ok: false, error: 'invalid_code' };
    raw.exec('BEGIN IMMEDIATE');
    let result;
    try {
      const row = stmt('SELECT * FROM gift_codes WHERE code = ?').get(code);
      if (!row) {
        result = { ok: false, error: 'invalid_code' };
      } else if (row.expires_at !== null && row.expires_at <= Date.now()) {
        result = { ok: false, error: 'expired' };
      } else if (row.max_uses !== null && row.uses_count >= row.max_uses) {
        result = { ok: false, error: 'exhausted' };
      } else {
        const existing = stmt(
          'SELECT 1 AS present FROM user_unlocks WHERE user_id = ? AND item_type = ? AND item_id = ?'
        ).get(userId, row.item_type, row.item_id);
        if (existing) {
          result = { ok: false, error: 'already_unlocked' };
        } else {
          const now = Date.now();
          stmt('UPDATE gift_codes SET uses_count = uses_count + 1 WHERE code = ?').run(row.code);
          stmt(
            `INSERT INTO user_unlocks (user_id, item_type, item_id, granted_by, granted_at)
             VALUES (?, ?, ?, ?, ?)`
          ).run(userId, row.item_type, row.item_id, `gift:${row.code}`, now);
          result = {
            ok: true,
            itemType: row.item_type,
            itemId: row.item_id,
            greeting: row.greeting_text === undefined ? null : row.greeting_text,
          };
        }
      }
      if (result.ok) raw.exec('COMMIT');
      else raw.exec('ROLLBACK');
    } catch (err) {
      try { raw.exec('ROLLBACK'); } catch { /* ignore rollback failure */ }
      throw err;
    }
    return result;
  }

  function recordMatch(matchData = {}) {
    const {
      mode,
      targetScore,
      tier = null,
      isBot = false,
      winnerSlot,
      winnerUserId = null,
      surrendered = false,
      startedAt = null,
      finishedAt = Date.now(),
    } = matchData;
    // Accept both the nested shape emitted by GameRoom ({ p1: {userId,name,score}, p2: {...} })
    // and a flat shape ({ p1UserId, p2UserId, ... }).
    const p1Data = matchData.p1 && typeof matchData.p1 === 'object' ? matchData.p1 : {};
    const p2Data = matchData.p2 && typeof matchData.p2 === 'object' ? matchData.p2 : {};
    const pick = (nestedValue, flatValue, fallback) => {
      if (nestedValue !== undefined && nestedValue !== null) return nestedValue;
      if (flatValue !== undefined && flatValue !== null) return flatValue;
      return fallback;
    };
    const p1Id = pick(p1Data.userId, matchData.p1UserId, null);
    const p2Id = pick(p2Data.userId, matchData.p2UserId, null);
    const p1Name = pick(p1Data.name, matchData.p1Name, 'Player 1');
    const p2Name = pick(p2Data.name, matchData.p2Name, 'Player 2');
    const p1Score = pick(p1Data.score, matchData.p1Score, 0);
    const p2Score = pick(p2Data.score, matchData.p2Score, 0);

    const rawSlot = Number(winnerSlot);
    const slot = rawSlot === 2 ? 2 : 1;
    const botFlag = isBot ? 1 : 0;
    const derivedWinner = slot === 1 ? p1Id : p2Id;
    const finalWinnerUserId = winnerUserId === null || winnerUserId === undefined ? derivedWinner : winnerUserId;
    const halfTarget = (Number(targetScore) || 0) / 2;
    const qualifies = !surrendered || Math.max(Number(p1Score) || 0, Number(p2Score) || 0) >= halfTarget;
    if (!qualifies) return { recorded: false, reason: 'below_half_target' };

    raw.exec('BEGIN IMMEDIATE');
    let matchId;
    try {
      const res = stmt(
        `INSERT INTO matches (
           mode, target_score, tier, is_bot, p1_user_id, p2_user_id,
           p1_name, p2_name, p1_score, p2_score, winner_slot, winner_user_id,
           surrendered, started_at, finished_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        String(mode),
        Number(targetScore),
        tier === undefined ? null : tier,
        botFlag,
        p1Id,
        p2Id,
        String(p1Name),
        String(p2Name),
        Number(p1Score),
        Number(p2Score),
        slot,
        finalWinnerUserId,
        surrendered ? 1 : 0,
        startedAt === undefined ? null : startedAt,
        finishedAt
      );
      matchId = Number(res.lastInsertRowid);

      const updatePlayerStats = (userId, isWinner) => {
        if (userId === null || userId === undefined) return;
        if (isBot) {
          if (isWinner) stmt('UPDATE users SET wins_bot = wins_bot + 1 WHERE id = ?').run(userId);
          else stmt('UPDATE users SET losses_bot = losses_bot + 1 WHERE id = ?').run(userId);
        } else if (isWinner) {
          stmt('UPDATE users SET wins_pvp = wins_pvp + 1 WHERE id = ?').run(userId);
        } else {
          stmt('UPDATE users SET losses_pvp = losses_pvp + 1 WHERE id = ?').run(userId);
        }
      };

      updatePlayerStats(p1Id, slot === 1);
      if (p2Id !== p1Id) updatePlayerStats(p2Id, slot === 2);

      if (!isBot && p1Id !== null && p1Id !== undefined && p2Id !== null && p2Id !== undefined && p1Id !== p2Id) {
        const r1row = getRawUserById(p1Id);
        const r2row = getRawUserById(p2Id);
        if (r1row && r2row) {
          const r1 = r1row.rating;
          const r2 = r2row.rating;
          const expected1 = 1 / (1 + Math.pow(10, (r2 - r1) / 400));
          const expected2 = 1 - expected1;
          const delta1 = slot === 1 ? ELO_K * (1 - expected1) : -ELO_K * expected1;
          const delta2 = slot === 2 ? ELO_K * (1 - expected2) : -ELO_K * expected2;
          const next1 = Math.max(MIN_RATING, Math.round(r1 + delta1));
          const next2 = Math.max(MIN_RATING, Math.round(r2 + delta2));
          stmt('UPDATE users SET rating = ? WHERE id = ?').run(next1, p1Id);
          stmt('UPDATE users SET rating = ? WHERE id = ?').run(next2, p2Id);
        }
      }
      raw.exec('COMMIT');
    } catch (err) {
      try { raw.exec('ROLLBACK'); } catch { /* ignore rollback failure */ }
      throw err;
    }
    return { recorded: true, id: matchId };
  }

  function close() {
    raw.close();
  }

  return {
    raw,
    createUser,
    verifyUserLogin,
    getUserById,
    getUserByUsername,
    updateUserProfile,
    updateUserPassword,
    createSession,
    getSessionUser,
    deleteSession,
    pruneExpiredSessions,
    getUserUnlocks,
    getUserUnlockedDiceIds,
    grantUnlock,
    revokeUnlock,
    createGiftCode,
    getGiftCode,
    listGiftCodes,
    listUsers,
    redeemGiftCode,
    recordMatch,
    close,
  };
}
