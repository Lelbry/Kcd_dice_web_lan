// Backend persistence, auth API, unlockable dice and match recording.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createDb } from '../server/db.js';
import {
  createAuthRouter,
  resolveUserFromCookieHeader,
  createRateLimiter,
  setSessionCookie,
} from '../server/auth.js';
import { validateLoadoutArray, sanitizeLoadout, DICE_TYPES_MAP } from '../server/engine/dice-types.js';
import { validateLoadout } from '../server/protocol.js';
import { GameRoom } from '../server/room.js';
import { generateBotLoadout } from '../server/bot.js';

const N = 'normal';
const SUNNY = 'italia_sunny_edition';

function fakeSocket() {
  const sent = [];
  return { sent, send: (m) => sent.push(JSON.parse(m)) };
}

function errorsOf(player) {
  return player.socket.sent.filter((m) => m.type === 'error').map((m) => m.payload.code);
}

async function startApi(db) {
  const app = express();
  app.use(express.json({ limit: '16kb' }));
  app.use('/api', createAuthRouter(db));
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  return {
    base: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function request(base, path, { method = 'GET', body, cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  const res = await fetch(base + path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  const setCookie = res.headers.get('set-cookie');
  return {
    status: res.status,
    data,
    setCookie,
    cookie: setCookie ? setCookie.split(';')[0] : null,
  };
}

// --- DB: users & sessions ---------------------------------------------------

test('db: user registration, password hashing, login and profile updates', () => {
  const db = createDb(':memory:');
  const user = db.createUser({ username: 'Alice', password: 'secret1', displayName: 'Алиса' });
  assert.equal(user.username, 'Alice');
  assert.equal(user.displayName, 'Алиса');
  assert.equal(user.color, '#f4e8c1');
  assert.equal(user.badgeId, 'none');
  assert.deepEqual(user.loadouts, {});
  assert.deepEqual(user.unlocks, []);
  assert.deepEqual(user.stats, { rating: 1000, gamesPlayed: 0, winsPvp: 0, lossesPvp: 0, winsBot: 0, lossesBot: 0 });

  const row = db.raw.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id);
  assert.match(row.password_hash, /^[0-9a-f]{32}:[0-9a-f]{128}$/);
  assert.ok(!row.password_hash.includes('secret1'));

  assert.equal(db.verifyUserLogin('alice', 'wrong'), null);
  assert.equal(db.verifyUserLogin('nobody', 'secret1'), null);
  const loggedIn = db.verifyUserLogin('ALICE', 'secret1');
  assert.equal(loggedIn.id, user.id);

  assert.throws(
    () => db.createUser({ username: 'ALICE', password: 'other' }),
    (err) => err.code === 'username_taken'
  );

  const updated = db.updateUserProfile(user.id, {
    displayName: 'Новое имя',
    color: '#112233',
    badgeId: 'doubling',
    loadouts: { classic: [N, N, N, N, N, N] },
  });
  assert.equal(updated.displayName, 'Новое имя');
  assert.equal(updated.color, '#112233');
  assert.equal(updated.badgeId, 'doubling');
  assert.deepEqual(updated.loadouts.classic, [N, N, N, N, N, N]);

  assert.ok(db.updateUserPassword(user.id, 'newpass'));
  assert.equal(db.verifyUserLogin('Alice', 'secret1'), null);
  assert.equal(db.verifyUserLogin('Alice', 'newpass').id, user.id);
  db.close();
});

test('db: sessions resolve the user, expire, logout and prune', () => {
  const db = createDb(':memory:');
  const user = db.createUser({ username: 'bob', password: 'pass123' });
  const token = db.createSession(user.id);
  const session = db.getSessionUser(token);
  assert.equal(session.id, user.id);
  assert.ok(session.lastSeenAt >= user.createdAt);
  assert.equal(db.getSessionUser('not-a-token'), null);

  assert.equal(db.deleteSession(token), true);
  assert.equal(db.getSessionUser(token), null);
  assert.equal(db.deleteSession(token), false);

  const expired = db.createSession(user.id, -1000);
  assert.equal(db.getSessionUser(expired), null);
  const expired2 = db.createSession(user.id, -1000);
  assert.ok(db.pruneExpiredSessions() >= 1);
  assert.equal(db.getSessionUser(expired2), null);

  assert.deepEqual(db.listUsers().map((u) => u.username), ['bob']);
  db.close();
});

// --- DB: unlocks and gift codes --------------------------------------------

test('db: grant/get/revoke unlocks and unlocked dice helper', () => {
  const db = createDb(':memory:');
  const user = db.createUser({ username: 'carol', password: 'pass123' });
  assert.deepEqual(db.getUserUnlockedDiceIds(user.id), []);
  db.grantUnlock(user.id, 'dice', SUNNY, 'admin');
  db.grantUnlock(user.id, 'dice', SUNNY, 'admin'); // idempotent
  assert.deepEqual(db.getUserUnlockedDiceIds(user.id), [SUNNY]);
  const unlocks = db.getUserUnlocks(user.id);
  assert.equal(unlocks.length, 1);
  assert.equal(unlocks[0].itemType, 'dice');
  assert.equal(unlocks[0].itemId, SUNNY);
  assert.equal(unlocks[0].grantedBy, 'admin');
  assert.equal(db.getUserById(user.id).unlocks[0], SUNNY);
  assert.equal(db.revokeUnlock(user.id, 'dice', SUNNY), true);
  assert.equal(db.revokeUnlock(user.id, 'dice', SUNNY), false);
  assert.deepEqual(db.getUserUnlockedDiceIds(user.id), []);
  db.close();
});

test('db: gift code creation and redemption rules', () => {
  const db = createDb(':memory:');
  const u1 = db.createUser({ username: 'u1', password: 'pass123' });
  const u2 = db.createUser({ username: 'u2', password: 'pass123' });
  const u3 = db.createUser({ username: 'u3', password: 'pass123' });

  const gift = db.createGiftCode({
    code: 'Sunny-Edition-Gift',
    itemId: SUNNY,
    maxUses: 2,
    greetingText: 'Привет из Италии!',
  });
  assert.equal(gift.code, 'Sunny-Edition-Gift');
  assert.equal(gift.maxUses, 2);
  assert.equal(gift.usesCount, 0);

  const r1 = db.redeemGiftCode(u1.id, 'sunny-edition-gift');
  assert.deepEqual(r1, { ok: true, itemType: 'dice', itemId: SUNNY, greeting: 'Привет из Италии!' });
  assert.deepEqual(db.getUserUnlockedDiceIds(u1.id), [SUNNY]);

  const dup = db.redeemGiftCode(u1.id, 'SUNNY-EDITION-GIFT');
  assert.deepEqual(dup, { ok: false, error: 'already_unlocked' });
  assert.equal(db.listGiftCodes()[0].usesCount, 1);

  assert.deepEqual(db.redeemGiftCode(u2.id, 'sunny-edition-gift'), {
    ok: true, itemType: 'dice', itemId: SUNNY, greeting: 'Привет из Италии!',
  });
  assert.deepEqual(db.redeemGiftCode(u3.id, 'sunny-edition-gift'), { ok: false, error: 'exhausted' });
  assert.deepEqual(db.redeemGiftCode(u3.id, 'NO-SUCH-CODE'), { ok: false, error: 'invalid_code' });

  db.createGiftCode({ code: 'OLD', itemId: SUNNY, expiresAt: Date.now() - 1000 });
  assert.deepEqual(db.redeemGiftCode(u3.id, 'OLD'), { ok: false, error: 'expired' });

  db.createGiftCode({ code: 'UNLIMITED', itemId: SUNNY });
  assert.equal(db.redeemGiftCode(u3.id, 'UNLIMITED').ok, true);
  assert.equal(db.listGiftCodes().length, 3);
  db.close();
});

// --- Italia Sunny Edition unlockable die -----------------------------------

test('italia_sunny_edition: catalog entry and loadout validation/sanitize for guests vs unlocked', () => {
  const die = DICE_TYPES_MAP[SUNNY];
  assert.ok(die);
  assert.equal(die.special, false);
  assert.equal(die.unlockable, true);
  assert.deepEqual(die.weights, [1, 1, 1, 1, 1, 1]);
  assert.equal(die.color, '#b81d24');
  assert.equal(die.name, 'Кость благородного дона Грацимилле');
  assert.equal(die.faceGlyphs[1], 'prancing_horse');

  const withSunny = [SUNNY, N, N, N, N, N];
  assert.equal(validateLoadoutArray(withSunny, 'classic'), null);
  assert.equal(validateLoadoutArray(withSunny, 'pocket'), null);
  assert.equal(validateLoadoutArray(withSunny, 'classic', []), null);
  assert.equal(validateLoadoutArray(withSunny, 'classic', [N]), null);
  assert.deepEqual(validateLoadoutArray(withSunny, 'classic', [SUNNY]), withSunny);
  assert.deepEqual(validateLoadoutArray(withSunny, 'pocket', new Set([SUNNY])), withSunny);
  assert.deepEqual(validateLoadoutArray(withSunny, 'classic', new Set([SUNNY])), withSunny);
  assert.deepEqual(validateLoadoutArray(withSunny, 'badge', new Set([SUNNY])), withSunny);

  assert.deepEqual(sanitizeLoadout(withSunny, 'classic'), [N, N, N, N, N, N]);
  assert.deepEqual(sanitizeLoadout(withSunny, 'classic', []), [N, N, N, N, N, N]);
  assert.deepEqual(sanitizeLoadout(withSunny, 'classic', [SUNNY]), withSunny);
  assert.deepEqual(sanitizeLoadout(withSunny, 'pocket', new Set([SUNNY])), withSunny);

  assert.equal(validateLoadout({ loadout: withSunny, mode: 'classic' }), null);
  assert.deepEqual(validateLoadout({ loadout: withSunny, mode: 'classic' }, [SUNNY]), { loadout: withSunny, mode: 'classic' });

  for (let i = 0; i < 300; i++) {
    const l = generateBotLoadout('classic');
    assert.ok(!l.includes(SUNNY), `bot must not take unlockable die: ${l}`);
  }
});

test('GameRoom: italia_sunny_edition rejected for guest, accepted for unlocked player, sanitized at start', () => {
  const room = new GameRoom({ startCountdownMs: 0 });
  const guest = room.addPlayer('guest', 'Guest', fakeSocket(), undefined).player;
  room.handleMessage(guest, {
    type: 'set_loadout',
    payload: { mode: 'classic', loadout: [SUNNY, N, N, N, N, N] },
  });
  assert.deepEqual(errorsOf(guest), ['bad_loadout']);
  assert.equal(guest.loadout[0], N);

  const unlocked = room.addPlayer('friend', 'Friend', fakeSocket(), '#f4e8c1', {
    userId: 42,
    unlocks: [SUNNY],
  }).player;
  assert.equal(unlocked.userId, 42);
  assert.ok(unlocked.unlocks.has(SUNNY));
  room.handleMessage(unlocked, {
    type: 'set_loadout',
    payload: { mode: 'classic', loadout: [SUNNY, SUNNY, SUNNY, SUNNY, SUNNY, SUNNY] },
  });
  assert.deepEqual(errorsOf(unlocked), []);
  assert.equal(unlocked.loadout[0], SUNNY);

  // Even if a loadout is forced in, _startGame strips an unowned unlockable die.
  guest.loadout = [SUNNY, N, N, N, N, N];
  unlocked.loadout = [SUNNY, N, N, N, N, N];
  room.settings = { mode: 'classic', targetScore: 2000, tier: 'tin' };
  room._startGame();
  assert.equal(room.phase, 'playing');
  assert.equal(guest.gameLoadout[0], N);
  assert.equal(unlocked.gameLoadout[0], SUNNY);
  assert.ok(Number.isFinite(room.gameStartedAt));
});

// --- Match recording and GameRoom finish hook ------------------------------

test('db: recordMatch updates PvP/bot stats and PvP Elo', () => {
  const db = createDb(':memory:');
  const p1 = db.createUser({ username: 'p1', password: 'pass123' });
  const p2 = db.createUser({ username: 'p2', password: 'pass123' });

  db.recordMatch({
    mode: 'pocket',
    targetScore: 4000,
    tier: 'tin',
    isBot: false,
    p1: { userId: p1.id, name: 'p1', score: 4000 },
    p2: { userId: p2.id, name: 'p2', score: 1200 },
    winnerSlot: 1,
    winnerUserId: p1.id,
    surrendered: false,
    startedAt: 1000,
    finishedAt: 2000,
  });

  const after1 = db.getUserById(p1.id);
  const after2 = db.getUserById(p2.id);
  assert.equal(after1.stats.winsPvp, 1);
  assert.equal(after1.stats.lossesPvp, 0);
  assert.equal(after1.stats.gamesPlayed, 1);
  assert.equal(after2.stats.winsPvp, 0);
  assert.equal(after2.stats.lossesPvp, 1);
  assert.equal(after2.stats.gamesPlayed, 1);
  assert.ok(after1.stats.rating > 1000);
  assert.ok(after2.stats.rating < 1000);
  assert.equal(after1.stats.rating + after2.stats.rating, 2000);

  const matchRow = db.raw.prepare('SELECT * FROM matches ORDER BY id DESC LIMIT 1').get();
  assert.equal(matchRow.mode, 'pocket');
  assert.equal(matchRow.target_score, 4000);
  assert.equal(matchRow.winner_slot, 1);
  assert.equal(matchRow.p1_user_id, p1.id);
  assert.equal(matchRow.winner_user_id, p1.id);

  // Bot match: human loses when winnerSlot=2 (bot slot), wins when winnerSlot=1.
  db.recordMatch({
    mode: 'classic',
    targetScore: 2000,
    isBot: true,
    p1: { userId: p1.id, name: 'p1', score: 900 },
    p2: { userId: null, name: 'Bot', score: 2000 },
    winnerSlot: 2,
    finishedAt: 3000,
  });
  db.recordMatch({
    mode: 'classic',
    targetScore: 2000,
    isBot: true,
    p1: { userId: p1.id, name: 'p1', score: 2100 },
    p2: { userId: null, name: 'Bot', score: 900 },
    winnerSlot: 1,
    finishedAt: 4000,
  });
  const afterBot = db.getUserById(p1.id);
  assert.equal(afterBot.stats.winsBot, 1);
  assert.equal(afterBot.stats.lossesBot, 1);
  assert.equal(afterBot.stats.gamesPlayed, 3);
  assert.equal(afterBot.stats.rating, after1.stats.rating);

  // Rating floor is 100.
  db.raw.prepare('UPDATE users SET rating = 105 WHERE id = ?').run(p1.id);
  db.raw.prepare('UPDATE users SET rating = 105 WHERE id = ?').run(p2.id);
  db.recordMatch({
    mode: 'classic',
    targetScore: 2000,
    isBot: false,
    p1: { userId: p1.id, name: 'p1', score: 0 },
    p2: { userId: p2.id, name: 'p2', score: 2000 },
    winnerSlot: 2,
    finishedAt: 5000,
  });
  assert.equal(db.getUserById(p1.id).stats.rating, 100);
  db.close();
});

test('db: recordMatch half-target rule for surrendered matches', () => {
  const db = createDb(':memory:');
  const p1 = db.createUser({ username: 'half1', password: 'pass123' });
  const p2 = db.createUser({ username: 'half2', password: 'pass123' });

  // (a) Surrender below half the target: nothing is stored, stats and rating stay untouched.
  const lowResult = db.recordMatch({
    mode: 'classic',
    targetScore: 2000,
    isBot: false,
    p1: { userId: p1.id, name: 'half1', score: 900 },
    p2: { userId: p2.id, name: 'half2', score: 950 },
    winnerSlot: 2,
    surrendered: true,
    startedAt: 1000,
    finishedAt: 2000,
  });
  assert.deepEqual(lowResult, { recorded: false, reason: 'below_half_target' });
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM matches').get().n, 0);
  for (const u of [p1, p2]) {
    const stats = db.getUserById(u.id).stats;
    assert.deepEqual(
      {
        gamesPlayed: stats.gamesPlayed,
        winsPvp: stats.winsPvp,
        lossesPvp: stats.lossesPvp,
        winsBot: stats.winsBot,
        lossesBot: stats.lossesBot,
        rating: stats.rating,
      },
      { gamesPlayed: 0, winsPvp: 0, lossesPvp: 0, winsBot: 0, lossesBot: 0, rating: 1000 }
    );
  }

  // Bot surrender below half the target is not recorded either.
  const lowBot = db.recordMatch({
    mode: 'classic',
    targetScore: 2000,
    isBot: true,
    p1: { userId: p1.id, name: 'half1', score: 500 },
    p2: { userId: null, name: 'Bot', score: 999 },
    winnerSlot: 2,
    surrendered: true,
    finishedAt: 2500,
  });
  assert.deepEqual(lowBot, { recorded: false, reason: 'below_half_target' });
  assert.equal(db.getUserById(p1.id).stats.lossesBot, 0);
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM matches').get().n, 0);

  // (b) Surrender at or above half the target is stored and counts for stats and Elo.
  const highResult = db.recordMatch({
    mode: 'classic',
    targetScore: 2000,
    isBot: false,
    p1: { userId: p1.id, name: 'half1', score: 1000 },
    p2: { userId: p2.id, name: 'half2', score: 100 },
    winnerSlot: 2,
    surrendered: true,
    finishedAt: 3000,
  });
  assert.equal(highResult.recorded, true);
  assert.ok(Number.isInteger(highResult.id));
  const highRow = db.raw.prepare('SELECT * FROM matches WHERE id = ?').get(highResult.id);
  assert.ok(highRow);
  assert.equal(highRow.surrendered, 1);
  assert.equal(highRow.winner_slot, 2);
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM matches').get().n, 1);
  const p1AfterSurrender = db.getUserById(p1.id).stats;
  const p2AfterSurrender = db.getUserById(p2.id).stats;
  assert.equal(p1AfterSurrender.lossesPvp, 1);
  assert.equal(p1AfterSurrender.gamesPlayed, 1);
  assert.equal(p2AfterSurrender.winsPvp, 1);
  assert.equal(p2AfterSurrender.gamesPlayed, 1);
  assert.ok(p1AfterSurrender.rating < 1000);
  assert.ok(p2AfterSurrender.rating > 1000);

  // (c) A normal completion always counts, even with low scores.
  const p3 = db.createUser({ username: 'half3', password: 'pass123' });
  const normalResult = db.recordMatch({
    mode: 'classic',
    targetScore: 2000,
    isBot: true,
    p1: { userId: p3.id, name: 'half3', score: 0 },
    p2: { userId: null, name: 'Bot', score: 0 },
    winnerSlot: 1,
    surrendered: false,
    finishedAt: 4000,
  });
  assert.equal(normalResult.recorded, true);
  assert.equal(db.getUserById(p3.id).stats.winsBot, 1);
  assert.equal(db.getUserById(p3.id).stats.lossesBot, 0);
  assert.equal(db.getUserById(p3.id).stats.gamesPlayed, 1);
  db.close();
});

test('db: gift code with spaces and underscores creates and redeems cleanly', () => {
  const db = createDb(':memory:');
  const user = db.createUser({ username: 'italia', password: 'pass123' });
  const code = 'TEST-Gift code-With_underscores-2026';
  const gift = db.createGiftCode({
    code,
    itemId: SUNNY,
    maxUses: 2,
    greetingText: 'Grazie mille!',
  });
  assert.equal(gift.code, code);
  assert.equal(gift.usesCount, 0);
  assert.equal(db.getGiftCode(code).itemId, SUNNY);

  const redeemed = db.redeemGiftCode(user.id, code);
  assert.deepEqual(redeemed, {
    ok: true,
    itemType: 'dice',
    itemId: SUNNY,
    greeting: 'Grazie mille!',
  });
  assert.deepEqual(db.getUserUnlockedDiceIds(user.id), [SUNNY]);
  assert.equal(db.getGiftCode(code).usesCount, 1);
  assert.deepEqual(db.redeemGiftCode(user.id, code), { ok: false, error: 'already_unlocked' });
  db.close();
});

test('GameRoom: onMatchFinished fires once on surrender and records the match', () => {
  const db = createDb(':memory:');
  const u1 = db.createUser({ username: 'winner', password: 'pass123' });
  const u2 = db.createUser({ username: 'quitter', password: 'pass123' });

  // Surrender below half the target: the callback still fires, but the match is not recorded.
  const lowFinished = [];
  let lowResult = null;
  const lowRoom = new GameRoom({
    startCountdownMs: 0,
    onMatchFinished: (match) => {
      lowFinished.push(match);
      lowResult = db.recordMatch(match);
    },
  });
  const lp1 = lowRoom.addPlayer('a', 'Winner', fakeSocket(), '#f4e8c1', { userId: u1.id, unlocks: [] }).player;
  const lp2 = lowRoom.addPlayer('b', 'Quitter', fakeSocket(), '#f4e8c1', { userId: u2.id, unlocks: [] }).player;
  lowRoom.settings = { mode: 'pocket', targetScore: 4000, tier: 'silver' };
  lowRoom._startGame();
  const lowCurrent = lowRoom._currentPlayer();
  lowCurrent.totalScore = 500;
  lowRoom.handleMessage(lowCurrent, { type: 'surrender' });
  assert.equal(lowRoom.phase, 'finished');
  assert.equal(lowFinished.length, 1);
  assert.equal(lowFinished[0].surrendered, true);
  assert.deepEqual(lowResult, { recorded: false, reason: 'below_half_target' });
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM matches').get().n, 0);
  assert.equal(db.getUserById(u1.id).stats.gamesPlayed, 0);
  assert.equal(db.getUserById(u2.id).stats.gamesPlayed, 0);

  // Surrender at or above half the target: recorded with stats and Elo.
  const finished = [];
  let highResult = null;
  const room = new GameRoom({
    startCountdownMs: 0,
    onMatchFinished: (match) => {
      finished.push(match);
      highResult = db.recordMatch(match);
    },
  });
  const p1 = room.addPlayer('a', 'Winner', fakeSocket(), '#f4e8c1', { userId: u1.id, unlocks: [] }).player;
  const p2 = room.addPlayer('b', 'Quitter', fakeSocket(), '#f4e8c1', { userId: u2.id, unlocks: [] }).player;
  room.settings = { mode: 'pocket', targetScore: 4000, tier: 'silver' };
  room._startGame();
  const current = room._currentPlayer();
  const other = current.id === p1.id ? p2 : p1;
  current.totalScore = 2000;

  room.handleMessage(current, { type: 'surrender' });
  assert.equal(room.phase, 'finished');
  assert.equal(room.winnerId, other.id);
  assert.equal(finished.length, 1);
  const m = finished[0];
  assert.equal(m.mode, 'pocket');
  assert.equal(m.targetScore, 4000);
  assert.equal(m.tier, 'silver');
  assert.equal(m.isBot, false);
  assert.equal(m.surrendered, true);
  assert.equal(m.winnerUserId, other.id === p1.id ? u1.id : u2.id);
  assert.equal(m.winnerSlot, other.id === p1.id ? 1 : 2);
  assert.equal(m.p1.userId, u1.id);
  assert.equal(m.p2.userId, u2.id);
  assert.ok(typeof m.startedAt === 'number' && m.finishedAt >= m.startedAt);
  assert.equal(highResult.recorded, true);
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM matches').get().n, 1);

  // Any further actions cannot record the same match again.
  room.handleMessage(current, { type: 'surrender' });
  room._recordMatchFinished(other.id, true);
  assert.equal(finished.length, 1);

  const winnerStats = db.getUserById(u1.id).stats;
  const loserStats = db.getUserById(u2.id).stats;
  assert.equal(winnerStats.gamesPlayed, 1);
  assert.equal(loserStats.gamesPlayed, 1);
  if (other.id === p1.id) {
    assert.equal(winnerStats.winsPvp, 1);
    assert.equal(loserStats.lossesPvp, 1);
  } else {
    assert.equal(loserStats.winsPvp, 1);
    assert.equal(winnerStats.lossesPvp, 1);
  }
  db.close();
});

test('GameRoom: onMatchFinished fires on a bank win', () => {
  const finished = [];
  const room = new GameRoom({
    startCountdownMs: 0,
    onMatchFinished: (match) => finished.push(match),
  });
  const p1 = room.addPlayer('a', 'P1', fakeSocket(), '#f4e8c1', { userId: 11, unlocks: [] }).player;
  const p2 = room.addPlayer('b', 'P2', fakeSocket(), '#f4e8c1', { userId: 22, unlocks: [] }).player;
  room.settings = { mode: 'classic', targetScore: 2000, tier: 'tin' };
  room._startGame();
  room.currentPlayerIdx = 0;
  p1.totalScore = 1000;
  p2.totalScore = 0;
  room.turn.awaitingFirstRoll = false;
  room.turn.diceOnTable = [1, 1, 1];
  room.turn.diceTypeIds = [N, N, N];
  room.turn.roundScore = 0;
  room.handleMessage(p1, { type: 'score_and_bank', payload: { selection: [0, 1, 2] } });
  assert.equal(room.phase, 'finished');
  assert.equal(room.winnerId, p1.id);
  assert.equal(finished.length, 1);
  assert.equal(finished[0].winnerSlot, 1);
  assert.equal(finished[0].winnerUserId, 11);
  assert.equal(finished[0].surrendered, false);
  assert.equal(finished[0].p1.score, 2000);
  assert.equal(finished[0].isBot, false);
});

// --- Auth HTTP API ----------------------------------------------------------

test('api: register, me, duplicate username, login, wrong password, logout', async () => {
  const db = createDb(':memory:');
  const api = await startApi(db);
  try {
    const reg = await request(api.base, '/api/auth/register', {
      method: 'POST',
      body: { username: 'diana', password: 'secret', displayName: 'Диана' },
    });
    assert.equal(reg.status, 200);
    assert.equal(reg.data.user.username, 'diana');
    assert.equal(reg.data.user.displayName, 'Диана');
    assert.ok(reg.cookie && reg.cookie.startsWith('kcd_sid='));
    assert.match(reg.setCookie, /HttpOnly/);
    assert.match(reg.setCookie, /Path=\//);
    assert.match(reg.setCookie, /SameSite=Lax/);
    assert.match(reg.setCookie, /Max-Age=2592000/);
    assert.ok(!/Secure/.test(reg.setCookie));

    const token = reg.cookie.split('=')[1];
    assert.equal(db.getSessionUser(token).username, 'diana');
    assert.equal(resolveUserFromCookieHeader(db, reg.setCookie).username, 'diana');
    assert.equal(resolveUserFromCookieHeader(db, 'other=1'), null);

    const dup = await request(api.base, '/api/auth/register', {
      method: 'POST',
      body: { username: 'DIANA', password: 'otherpass' },
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.data.error, 'username_taken');

    const badUsername = await request(api.base, '/api/auth/register', {
      method: 'POST',
      body: { username: 'x', password: 'secret' },
    });
    assert.equal(badUsername.status, 400);
    assert.equal(badUsername.data.error, 'invalid_username');

    const wrong = await request(api.base, '/api/auth/login', {
      method: 'POST',
      body: { username: 'diana', password: 'wrong' },
    });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.data.error, 'invalid_credentials');

    const login = await request(api.base, '/api/auth/login', {
      method: 'POST',
      body: { username: 'diana', password: 'secret' },
    });
    assert.equal(login.status, 200);
    assert.equal(login.data.user.username, 'diana');
    assert.ok(login.cookie);

    const me = await request(api.base, '/api/auth/me', { cookie: login.cookie });
    assert.equal(me.status, 200);
    assert.equal(me.data.user.username, 'diana');
    assert.deepEqual(me.data.user.stats, { rating: 1000, winsPvp: 0, lossesPvp: 0, winsBot: 0, lossesBot: 0 });
    assert.deepEqual(me.data.user.unlocks, []);
    assert.equal(me.data.user.badgeId, 'none');

    const anon = await request(api.base, '/api/auth/me');
    assert.equal(anon.status, 200);
    assert.equal(anon.data.user, null);

    const logout = await request(api.base, '/api/auth/logout', { method: 'POST', cookie: login.cookie });
    assert.equal(logout.status, 200);
    assert.deepEqual(logout.data, { ok: true });
    assert.match(logout.setCookie, /Max-Age=0/);

    const meAfter = await request(api.base, '/api/auth/me', { cookie: login.cookie });
    assert.equal(meAfter.data.user, null);
  } finally {
    await api.close();
    db.close();
  }
});

test('api: profile validation and gift redemption update unlocks', async () => {
  const db = createDb(':memory:');
  const api = await startApi(db);
  try {
    const reg = await request(api.base, '/api/auth/register', {
      method: 'POST',
      body: { username: 'eve', password: 'secret' },
    });
    const cookie = reg.cookie;
    const userId = reg.data.user.id;

    const unauthorized = await request(api.base, '/api/profile', {
      method: 'PATCH',
      body: { displayName: 'Eve' },
    });
    assert.equal(unauthorized.status, 401);
    assert.equal(unauthorized.data.error, 'unauthorized');

    const badColor = await request(api.base, '/api/profile', {
      method: 'PATCH',
      cookie,
      body: { color: 'red' },
    });
    assert.equal(badColor.status, 400);
    assert.equal(badColor.data.error, 'invalid_color');

    const badBadge = await request(api.base, '/api/profile', {
      method: 'PATCH',
      cookie,
      body: { badgeId: 'nope' },
    });
    assert.equal(badBadge.status, 400);
    assert.equal(badBadge.data.error, 'invalid_badge');

    const sunnyLoadout = [SUNNY, N, N, N, N, N];
    const lockedLoadout = await request(api.base, '/api/profile', {
      method: 'PATCH',
      cookie,
      body: { loadouts: { classic: sunnyLoadout } },
    });
    assert.equal(lockedLoadout.status, 400);
    assert.equal(lockedLoadout.data.error, 'invalid_loadout');

    const okProfile = await request(api.base, '/api/profile', {
      method: 'PATCH',
      cookie,
      body: { displayName: 'Ева', color: '#123456', badgeId: 'doubling', loadouts: { pocket: [N, N, N, N, N, N] } },
    });
    assert.equal(okProfile.status, 200);
    assert.equal(okProfile.data.user.displayName, 'Ева');
    assert.equal(okProfile.data.user.color, '#123456');
    assert.equal(okProfile.data.user.badgeId, 'doubling');
    assert.deepEqual(okProfile.data.user.loadouts.pocket, [N, N, N, N, N, N]);

    db.createGiftCode({ code: 'HORSE', itemId: SUNNY, greetingText: 'Ciao!' });
    const redeem = await request(api.base, '/api/gifts/redeem', {
      method: 'POST',
      cookie,
      body: { code: 'horse' },
    });
    assert.equal(redeem.status, 200);
    assert.deepEqual(redeem.data, {
      ok: true,
      itemType: 'dice',
      itemId: SUNNY,
      greeting: 'Ciao!',
      unlocks: [SUNNY],
    });

    const again = await request(api.base, '/api/gifts/redeem', {
      method: 'POST',
      cookie,
      body: { code: 'HORSE' },
    });
    assert.equal(again.status, 400);
    assert.equal(again.data.error, 'already_unlocked');

    const unlockProfile = await request(api.base, '/api/profile', {
      method: 'PATCH',
      cookie,
      body: { loadouts: { classic: sunnyLoadout } },
    });
    assert.equal(unlockProfile.status, 200);
    assert.deepEqual(unlockProfile.data.user.loadouts.classic, sunnyLoadout);
    assert.deepEqual(unlockProfile.data.user.unlocks, [SUNNY]);
    assert.ok(db.getUserById(userId).unlocks.includes(SUNNY));

    const me = await request(api.base, '/api/auth/me', { cookie });
    assert.deepEqual(me.data.user.unlocks, [SUNNY]);
  } finally {
    await api.close();
    db.close();
  }
});

test('auth: cookie flags, secure cookie behind proxy, and rate limiter', () => {
  const headers = {};
  const req = { secure: false, headers: { 'x-forwarded-proto': 'https' } };
  const res = { setHeader: (k, v) => { headers[k] = v; } };
  setSessionCookie(req, res, 'abc');
  assert.match(headers['Set-Cookie'], /; Secure$/);

  const limiter = createRateLimiter({ windowMs: 60_000, max: 2 });
  const responses = [];
  const fakeRes = {
    statusCode: 200,
    headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  const next = () => responses.push('next');
  const fakeReq = { ip: '1.2.3.4', socket: {} };
  limiter(fakeReq, fakeRes, next);
  limiter(fakeReq, fakeRes, next);
  const blockedRes = {
    statusCode: 200,
    headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  limiter(fakeReq, blockedRes, next);
  assert.deepEqual(responses, ['next', 'next']);
  assert.equal(blockedRes.statusCode, 429);
  assert.deepEqual(blockedRes.body, { error: 'rate_limited' });
});
