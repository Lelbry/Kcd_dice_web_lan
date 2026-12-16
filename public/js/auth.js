import { dieElement } from './ui.js';
import { DICE_TYPES_MAP } from './engine/dice-types.js';
import { t } from './i18n.js';
import { localizedDieName } from './i18n-catalog.js';

const PRESET_COLORS = ['#f4e8c1', '#c83232', '#d9a422', '#2e9e5b', '#3b7dd8', '#9b59b6', '#d97236', '#6c7a89'];
const API = {
  register: '/api/auth/register',
  login: '/api/auth/login',
  logout: '/api/auth/logout',
  me: '/api/auth/me',
  profile: '/api/profile',
};
const GIFT_ENDPOINTS = [
  '/api/gift/redeem',
  '/api/gifts/redeem',
  '/api/profile/gift',
  '/api/gift',
  '/api/redeem-gift',
];

function apiRequest(method, url, body) {
  const opts = { method: method, credentials: 'same-origin', headers: {} };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  return fetch(url, opts).then(function (res) {
    return res.text().then(function (text) {
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
      if (!res.ok) {
        const err = new Error((data && (data.error || data.message || data.code)) || ('HTTP ' + res.status));
        err.status = res.status;
        err.data = data;
        throw err;
      }
      return data;
    });
  });
}

function getErrorText(err) {
  const data = err && err.data ? err.data : null;
  const code = data ? (data.code || data.error || data.message) : (err && err.message);
  const map = {
    invalid_credentials: 'auth.error.invalid_credentials',
    bad_credentials: 'auth.error.invalid_credentials',
    wrong_password: 'auth.error.invalid_credentials',
    user_not_found: 'auth.error.invalid_credentials',
    username_taken: 'auth.error.username_taken',
    duplicate_username: 'auth.error.username_taken',
    user_exists: 'auth.error.username_taken',
    invalid_username: 'auth.error.invalid_username',
    weak_password: 'auth.error.weak_password',
    password_too_short: 'auth.error.weak_password',
    invalid_password: 'auth.error.weak_password',
    invalid_display_name: 'auth.error.invalid_display_name',
    rate_limited: 'auth.error.rate_limited',
    too_many_requests: 'auth.error.rate_limited',
    invalid_code: 'auth.error.invalid_code',
    gift_not_found: 'auth.error.invalid_code',
    code_not_found: 'auth.error.invalid_code',
    unknown_gift: 'auth.error.invalid_code',
    gift_already_used: 'auth.error.gift_used',
    already_redeemed: 'auth.error.gift_used',
    code_used: 'auth.error.gift_used',
    exhausted: 'auth.error.gift_used',
    already_unlocked: 'auth.error.already_unlocked',
    unauthorized: 'auth.error.unauthorized',
    not_logged_in: 'auth.error.unauthorized',
  };
  if (code && map[code]) return t(map[code]);
  if (data && typeof data.error === 'string' && data.error.length < 180 && !/^HTTP\s/i.test(data.error)) return data.error;
  if (data && typeof data.message === 'string' && data.message.length < 180 && !/^HTTP\s/i.test(data.message)) return data.message;
  if (err && err.message === 'Failed to fetch') return t('auth.error.network');
  if (err && /^HTTP\s5/.test(err.message || '')) return t('auth.error.server');
  return t('auth.error.generic');
}

function normalizeColor(color) {
  return typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color) ? color : null;
}

function contrastColor(hex) {
  if (!normalizeColor(hex)) return '#f4e8c1';
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) < 140 ? '#fff8e7' : '#1a1208';
}

function initialOf(label) {
  const s = String(label || '?').trim();
  return s ? s.charAt(0).toUpperCase() : '?';
}

function extractUser(data) {
  if (!data || typeof data !== 'object') return null;
  let user = data.user || data.profile || null;
  if (!user && (data.username || (data.id && data.displayName))) user = data;
  if (!user || typeof user !== 'object') return null;
  const copy = Object.assign({}, user);
  if (data.stats && !copy.stats) copy.stats = data.stats;
  const extra = ['rating', 'pvpWins', 'pvpGames', 'botWins', 'botGames', 'elo', 'pvp_wins', 'pvp_games', 'bot_wins', 'bot_games'];
  for (let i = 0; i < extra.length; i++) {
    const k = extra[i];
    if (copy[k] === undefined && data[k] !== undefined) copy[k] = data[k];
  }
  return copy;
}

function addUnlockValues(out, v) {
  if (!v) return;
  if (typeof v === 'string') { out.push(v); return; }
  if (Array.isArray(v)) { v.forEach(function (x) { addUnlockValues(out, x); }); return; }
  if (typeof v === 'object') {
    if (typeof v.id === 'string') out.push(v.id);
    else if (typeof v.diceId === 'string') out.push(v.diceId);
    else if (typeof v.dieId === 'string') out.push(v.dieId);
    else if (typeof v.unlockId === 'string') out.push(v.unlockId);
  }
}

function extractUnlocks(data, user) {
  const out = [];
  if (data && typeof data === 'object') {
    addUnlockValues(out, data.unlocks);
    addUnlockValues(out, data.unlocked);
    addUnlockValues(out, data.unlockedDice);
    if (data.user) {
      addUnlockValues(out, data.user.unlocks);
      addUnlockValues(out, data.user.unlocked);
      addUnlockValues(out, data.user.unlockedDice);
    }
  }
  if (user) {
    addUnlockValues(out, user.unlocks);
    addUnlockValues(out, user.unlocked);
    addUnlockValues(out, user.unlockedDice);
  }
  const seen = {};
  return out.filter(function (id) {
    if (!id || seen[id]) return false;
    seen[id] = true;
    return true;
  });
}

function parseRedeemResponse(data) {
  let greeting = '';
  const ids = [];
  let rewardId = '';
  if (data && typeof data === 'object') {
    if (typeof data.greeting === 'string' && data.greeting.trim()) greeting = data.greeting.trim();
    else if (typeof data.message === 'string' && data.message.trim()) greeting = data.message.trim();
    if (typeof data.itemId === 'string' && data.itemId) rewardId = data.itemId;
    else if (typeof data.diceId === 'string' && data.diceId) rewardId = data.diceId;
    else if (typeof data.unlockId === 'string' && data.unlockId) rewardId = data.unlockId;
    else if (typeof data.unlock === 'string' && data.unlock) rewardId = data.unlock;
    else if (typeof data.reward === 'string' && data.reward) rewardId = data.reward;
    else if (data.gift && typeof data.gift === 'object' && typeof data.gift.itemId === 'string') rewardId = data.gift.itemId;
    addUnlockValues(ids, rewardId);
    addUnlockValues(ids, data.unlock);
    addUnlockValues(ids, data.reward);
    addUnlockValues(ids, data.rewarded);
    addUnlockValues(ids, data.unlockId);
    addUnlockValues(ids, data.diceId);
    addUnlockValues(ids, data.unlockIds);
    addUnlockValues(ids, data.unlocks);
    if (data.gift && typeof data.gift === 'object') {
      addUnlockValues(ids, data.gift.unlock);
      addUnlockValues(ids, data.gift.id);
      addUnlockValues(ids, data.gift.diceId);
    }
    if (data.user) {
      addUnlockValues(ids, data.user.unlocks);
      addUnlockValues(ids, data.user.unlocked);
    }
  }
  if (!ids.length) ids.push('italia_sunny_edition');
  return { greeting: greeting || t('gift.default_greeting'), rewardId: rewardId || ids[0] || 'italia_sunny_edition', unlockIds: ids };
}

function readNumber() {
  for (let i = 0; i < arguments.length; i++) {
    const v = arguments[i];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  }
  return null;
}

function readStats(user) {
  const stats = (user && user.stats) || {};
  const pvp = (user && user.pvp) || stats.pvp || {};
  const bot = (user && (user.bots || user.bot)) || stats.bots || stats.bot || {};
  const pvpWinsRaw = readNumber(
    user && user.pvpWins, user && user.pvp_wins, user && user.winsPvp, user && user.wins_pvp,
    stats.pvpWins, stats.pvp_wins, stats.winsPvp, stats.wins_pvp, pvp.wins, pvp.win
  );
  const pvpGames = readNumber(
    user && user.pvpGames, user && user.pvp_games, stats.pvpGames, stats.pvp_games, pvp.games, pvp.played
  );
  const pvpLossesRaw = readNumber(
    user && user.pvpLosses, user && user.pvp_losses, user && user.lossesPvp, user && user.losses_pvp,
    stats.pvpLosses, stats.pvp_losses, stats.lossesPvp, stats.losses_pvp, pvp.losses, pvp.loss
  );
  const botWinsRaw = readNumber(
    user && user.botWins, user && user.bot_wins, user && user.botsWins, user && user.bots_wins,
    user && user.winsBot, user && user.wins_bot,
    stats.botWins, stats.bot_wins, stats.botsWins, stats.bots_wins, stats.winsBot, stats.wins_bot,
    bot.wins, bot.win
  );
  const botGames = readNumber(
    user && user.botGames, user && user.bot_games, user && user.botsGames, user && user.bots_games,
    stats.botGames, stats.bot_games, stats.botsGames, stats.bots_games, bot.games, bot.played
  );
  const botLossesRaw = readNumber(
    user && user.botLosses, user && user.bot_losses, user && user.lossesBot, user && user.losses_bot,
    stats.botLosses, stats.bot_losses, stats.lossesBot, stats.losses_bot, bot.losses, bot.loss
  );
  const pvpWins = pvpWinsRaw === null ? 0 : pvpWinsRaw;
  const botWins = botWinsRaw === null ? 0 : botWinsRaw;
  const pvpLosses = pvpLossesRaw !== null ? pvpLossesRaw : (pvpGames !== null ? Math.max(0, pvpGames - pvpWins) : 0);
  const botLosses = botLossesRaw !== null ? botLossesRaw : (botGames !== null ? Math.max(0, botGames - botWins) : 0);
  const wins = pvpWins + botWins;
  const losses = pvpLosses + botLosses;
  const gamesPlayedRaw = readNumber(user && user.gamesPlayed, stats.gamesPlayed);
  return {
    pvpWins: pvpWins,
    pvpGames: pvpGames === null ? pvpWins + pvpLosses : pvpGames,
    pvpLosses: pvpLosses,
    botWins: botWins,
    botGames: botGames === null ? botWins + botLosses : botGames,
    botLosses: botLosses,
    wins: wins,
    losses: losses,
    gamesPlayed: gamesPlayedRaw === null ? wins + losses : gamesPlayedRaw,
    rating: readNumber(user && user.rating, user && user.elo, user && user.eloRating, stats.rating, stats.elo, stats.eloRating),
  };
}

export function initAuth(options) {
  const store = options.store;
  const net = options.net || null;
  const onIdentityChange = options.onIdentityChange || function () {};
  const onSessionChange = options.onSessionChange || function () {};

  const loginBtn = document.getElementById('auth-login-btn');
  const avatarBtn = document.getElementById('auth-avatar-btn');
  const authModal = document.getElementById('auth-modal');
  const authForm = document.getElementById('auth-form');
  const authCloseBtn = document.getElementById('auth-close-btn');
  const authTitle = document.getElementById('auth-title');
  const authTabs = authModal ? authModal.querySelectorAll('[data-auth-tab]') : [];
  const authUsername = document.getElementById('auth-username');
  const authPassword = document.getElementById('auth-password');
  const authDisplayField = document.getElementById('auth-display-name-field');
  const authDisplayName = document.getElementById('auth-display-name');
  const authSubmitBtn = document.getElementById('auth-submit-btn');
  const authError = document.getElementById('auth-error');
  const authGiftNote = document.getElementById('auth-gift-note');

  const profileModal = document.getElementById('profile-modal');
  const profileCloseBtn = document.getElementById('profile-close-btn');
  const profileAvatarBig = document.getElementById('profile-avatar-big');
  const profileNameInput = document.getElementById('profile-name-input');
  const profileNameSave = document.getElementById('profile-name-save');
  const profileUsername = document.getElementById('profile-username');
  const profileColorInput = document.getElementById('profile-color-input');
  const profileColorSwatches = document.getElementById('profile-color-swatches');
  const profileColorCustom = document.getElementById('profile-color-custom');
  const statGames = document.getElementById('stat-games');
  const statWins = document.getElementById('stat-wins');
  const statLosses = document.getElementById('stat-losses');
  const profileStatus = document.getElementById('profile-status');
  const profileGiftsLink = document.getElementById('profile-gifts-link');
  const giftCodeInput = document.getElementById('gift-code-input');
  const giftRedeemBtn = document.getElementById('gift-redeem-btn');
  const giftStatus = document.getElementById('gift-status');
  const logoutBtn = document.getElementById('logout-btn');

  const activatedGiftsModal = document.getElementById('activated-gifts-modal');
  const activatedGiftsList = document.getElementById('activated-gifts-list');
  const activatedGiftsCloseBtn = document.getElementById('activated-gifts-close-btn');
  const activatedGiftsClosePrimary = document.getElementById('activated-gifts-close-primary');

  const giftModal = document.getElementById('gift-reveal-modal');
  const giftInner = giftModal ? giftModal.querySelector('.gift-reveal-inner') : null;
  const giftConfetti = document.getElementById('gift-confetti');
  const giftPreview = document.getElementById('gift-preview');
  const giftDieName = document.getElementById('gift-die-name');
  const giftGreeting = document.getElementById('gift-greeting');
  const giftTakeBtn = document.getElementById('gift-take-btn');
  const giftLaterBtn = document.getElementById('gift-later-btn');

  let authTab = 'login';
  let pendingGift = '';
  let syncing = false;
  let lastBadge = store.myBadge;
  let lastLoadoutsSig = JSON.stringify(store.loadouts);
  let refreshTimer = null;
  let giftOpenTimer = null;
  let activeGiftItemId = 'italia_sunny_edition';

  try {
    const params = new URLSearchParams(location.search);
    pendingGift = (params.get('gift') || '').trim();
  } catch (e) {}

  function profileVisible() {
    return !!profileModal && !profileModal.hidden;
  }

  function isActiveGame() {
    return !!(store && store.state && store.state.phase === 'playing');
  }

  function syncProfileMode() {
    if (!profileModal) return;
    const inGame = isActiveGame();
    profileModal.classList.toggle('in-game', inGame);
    if (profileNameInput) {
      profileNameInput.readOnly = inGame;
      profileNameInput.title = inGame ? t('profile.name.locked') : '';
    }
  }

  function buildColorSwatches() {
    if (!profileColorSwatches || !profileColorCustom) return;
    for (let i = 0; i < PRESET_COLORS.length; i++) {
      (function (color) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'profile-color-swatch';
        btn.setAttribute('data-profile-color', color);
        btn.setAttribute('aria-label', t('profile.color.aria', { color: color }));
        btn.title = color;
        btn.style.background = color;
        btn.addEventListener('click', function () {
          saveProfileColor(color);
        });
        profileColorSwatches.insertBefore(btn, profileColorCustom);
      })(PRESET_COLORS[i]);
    }
  }

  function updateColorSwatches(color) {
    const active = (normalizeColor(color) || '').toLowerCase();
    let matchedPreset = false;
    if (profileModal) {
      const swatches = profileModal.querySelectorAll('[data-profile-color]');
      for (let i = 0; i < swatches.length; i++) {
        const sw = swatches[i];
        const preset = (sw.getAttribute('data-profile-color') || '').toLowerCase();
        const on = !!active && preset === active;
        if (on) matchedPreset = true;
        sw.classList.toggle('active', on);
        sw.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    }
    if (profileColorCustom) {
      profileColorCustom.classList.toggle('active', !!active && !matchedPreset);
    }
  }

  function paintProfileAvatar(color) {
    if (!profileAvatarBig || !store.user) return;
    const name = store.user.displayName || store.user.display_name || store.user.username || '';
    const c = normalizeColor(color) || normalizeColor(store.user.color) || '#6e4d1f';
    profileAvatarBig.textContent = initialOf(name);
    profileAvatarBig.style.background = c;
    profileAvatarBig.style.color = contrastColor(c);
  }

  function saveProfileColor(rawColor) {
    const color = normalizeColor(rawColor);
    if (!color || !store.user) return;
    if (profileColorInput) profileColorInput.value = color;
    paintProfileAvatar(color);
    updateColorSwatches(color);
    store.setColor(color);
    renderHeader();
    onIdentityChange(store);
    pushWsProfile({ color: color });
    patchProfile({ color: color }).then(function () {
      showProfileStatus(t('profile.color.saved'), false);
      renderProfile();
    }).catch(function () {});
  }

  function showProfileStatus(text, isError) {
    if (!profileStatus) return;
    profileStatus.textContent = text || '';
    profileStatus.className = 'profile-status' + (isError ? ' error' : (text ? ' ok' : ''));
    profileStatus.hidden = !text;
  }

  function setGiftStatus(text, isError) {
    if (!giftStatus) return;
    giftStatus.textContent = text || '';
    giftStatus.className = 'gift-status' + (isError ? ' error' : (text ? ' ok' : ''));
    giftStatus.hidden = !text;
  }

  function showAuthError(text) {
    if (!authError) return;
    authError.textContent = text || '';
    authError.hidden = !text;
  }

  function setAuthTab(tab) {
    authTab = tab === 'register' ? 'register' : 'login';
    for (let i = 0; i < authTabs.length; i++) {
      const b = authTabs[i];
      const active = b.getAttribute('data-auth-tab') === authTab;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
    }
    if (authTitle) authTitle.textContent = authTab === 'register' ? t('auth.title.register') : t('auth.title.login');
    if (authDisplayField) authDisplayField.hidden = authTab !== 'register';
    if (authSubmitBtn) authSubmitBtn.textContent = authTab === 'register' ? t('auth.submit.register') : t('auth.submit.login');
    if (authPassword) authPassword.setAttribute('autocomplete', authTab === 'register' ? 'new-password' : 'current-password');
    showAuthError('');
  }

  function showGiftNote(code) {
    if (!authGiftNote) return;
    if (!code) {
      authGiftNote.hidden = true;
      authGiftNote.textContent = '';
      return;
    }
    authGiftNote.hidden = false;
    authGiftNote.textContent = t('auth.gift_note', { code: code });
  }

  function renderHeader() {
    if (!loginBtn || !avatarBtn) return;
    const user = store.user;
    if (user) {
      loginBtn.hidden = true;
      avatarBtn.hidden = false;
      const label = user.displayName || user.display_name || user.username || '?';
      avatarBtn.textContent = initialOf(label);
      avatarBtn.title = label + (user.username ? ' (@' + user.username + ')' : '');
      avatarBtn.setAttribute('aria-label', t('auth.profile.aria', { name: label }));
      const color = normalizeColor(user.color) || '#6e4d1f';
      avatarBtn.style.background = color;
      avatarBtn.style.color = contrastColor(color);
    } else {
      loginBtn.hidden = false;
      avatarBtn.hidden = true;
      avatarBtn.textContent = '';
    }
  }

  function removeGiftParam() {
    try {
      const url = new URL(location.href);
      if (!url.searchParams.has('gift')) return;
      url.searchParams.delete('gift');
      history.replaceState(null, '', url.toString());
    } catch (e) {}
  }

  function applyUserData(data, opts) {
    const user = extractUser(data);
    if (!user) return null;
    const unlockList = extractUnlocks(data, user);
    const prevSync = syncing;
    syncing = true;
    store.setAuthUser(user, unlockList);
    lastBadge = store.myBadge;
    lastLoadoutsSig = JSON.stringify(store.loadouts);
    syncing = prevSync;
    renderHeader();
    if (!opts || opts.identity !== false) onIdentityChange(store);
    if (!opts || !opts.noSessionSync) onSessionChange(store);
    if (profileVisible()) renderProfile();
    return user;
  }

  function clearUser() {
    const prevSync = syncing;
    syncing = true;
    store.setAuthUser(null);
    lastBadge = store.myBadge;
    lastLoadoutsSig = JSON.stringify(store.loadouts);
    syncing = prevSync;
    renderHeader();
    onIdentityChange(store);
  }

  function patchProfile(patch) {
    if (!store.user) return Promise.resolve(null);
    return apiRequest('PATCH', API.profile, patch).then(function (data) {
      if (extractUser(data)) applyUserData(data, { noSessionSync: true });
      return data;
    }).catch(function (err) {
      showProfileStatus(getErrorText(err), true);
      throw err;
    });
  }

  function pushWsProfile(payload) {
    if (!net || !net.isOpen || !net.isOpen()) return;
    if (!store.state) return;
    net.send({ type: 'set_profile', payload: payload });
  }

  function readGiftRequest(code) {
    let lastErr = null;
    function tryAt(i) {
      if (i >= GIFT_ENDPOINTS.length) return Promise.reject(lastErr || new Error('gift_failed'));
      return apiRequest('POST', GIFT_ENDPOINTS[i], { code: code }).catch(function (err) {
        lastErr = err;
        if (err && (err.status === 404 || err.status === 405)) return tryAt(i + 1);
        throw err;
      });
    }
    return tryAt(0);
  }

  function spawnConfetti() {
    if (!giftConfetti || !giftConfetti.parentNode) return;
    giftConfetti.innerHTML = '';
    const colors = ['#f4c63d', '#d8a938', '#fff3c4', '#d63a3a', '#9e1818', '#6fc06f', '#6fa7e6', '#fff8e7'];
    for (let i = 0; i < 34; i++) {
      const p = document.createElement('span');
      p.className = i % 3 === 0 ? 'gift-sparkle' : 'gift-confetti-piece';
      const angle = (Math.PI * 2 * i) / 34 + (Math.random() - 0.5) * 0.55;
      const dist = 55 + Math.random() * 88;
      const tx = Math.round(Math.cos(angle) * dist);
      const ty = Math.round(Math.sin(angle) * dist) - 18;
      p.style.background = colors[i % colors.length];
      p.style.setProperty('--tx', tx + 'px');
      p.style.setProperty('--ty', ty + 'px');
      p.style.setProperty('--rot', Math.round(Math.random() * 720 - 360) + 'deg');
      p.style.animationDelay = Math.round(320 + Math.random() * 220) + 'ms';
      p.style.animationDuration = Math.round(750 + Math.random() * 550) + 'ms';
      giftConfetti.appendChild(p);
    }
  }

  function showGiftReveal(parsed) {
    if (!giftModal || !giftInner) return;
    const id = (parsed && parsed.rewardId && DICE_TYPES_MAP[parsed.rewardId]) ? parsed.rewardId : 'italia_sunny_edition';
    activeGiftItemId = id;
    if (giftDieName) giftDieName.textContent = localizedDieName(DICE_TYPES_MAP[id]);
    if (giftGreeting) giftGreeting.textContent = parsed.greeting || t('gift.default_greeting');
    if (giftPreview) {
      giftPreview.innerHTML = '';
      giftPreview.appendChild(dieElement(1, ['gift-showcase'], id));
      giftPreview.appendChild(dieElement(6, ['gift-showcase'], id));
    }
    if (giftConfetti) giftConfetti.innerHTML = '';
    giftInner.classList.remove('revealed');
    giftModal.hidden = false;
    void giftInner.offsetWidth;
    if (giftOpenTimer) clearTimeout(giftOpenTimer);
    giftOpenTimer = setTimeout(function () {
      if (giftInner) giftInner.classList.add('revealed');
      spawnConfetti();
    }, 60);
  }

  function closeGiftReveal() {
    if (!giftModal) return;
    if (giftOpenTimer) { clearTimeout(giftOpenTimer); giftOpenTimer = null; }
    giftModal.hidden = true;
  }

  function redeemGift(code, opts) {
    const clean = String(code || '').trim();
    if (!clean) {
      setGiftStatus(t('profile.gift.enter'), true);
      return Promise.resolve(false);
    }
    setGiftStatus(t('profile.gift.activating'), false);
    if (giftRedeemBtn) giftRedeemBtn.disabled = true;
    return readGiftRequest(clean).then(function (data) {
      const parsed = parseRedeemResponse(data);
      if (extractUser(data)) applyUserData(data, { noSessionSync: true });
      store.addUnlocks(parsed.unlockIds);
      lastBadge = store.myBadge;
      lastLoadoutsSig = JSON.stringify(store.loadouts);
      removeGiftParam();
      if (giftCodeInput) giftCodeInput.value = '';
      setGiftStatus(t('profile.gift.activated'), false);
      if (profileVisible()) renderProfile();
      renderHeader();
      showGiftReveal(parsed);
      fetchMeNow();
      onSessionChange(store);
      return true;
    }).catch(function (err) {
      const msg = getErrorText(err);
      setGiftStatus(msg, true);
      if (opts && opts.fromAuth) {
        if (giftCodeInput) giftCodeInput.value = clean;
        onSessionChange(store);
        openProfile();
      } else if (opts && opts.fromUrl) {
        if (giftCodeInput) giftCodeInput.value = clean;
        openProfile();
        setGiftStatus(msg, true);
      }
      return false;
    }).then(function (ok) {
      if (giftRedeemBtn) giftRedeemBtn.disabled = false;
      return ok;
    });
  }

  function renderGifts() {
    if (!activatedGiftsList) return;
    activatedGiftsList.innerHTML = '';
    const ids = Array.from(store.unlocks);
    if (!ids.length) {
      const empty = document.createElement('div');
      empty.className = 'profile-gift-empty';
      empty.textContent = t('profile.gift.empty');
      activatedGiftsList.appendChild(empty);
      return;
    }
    ids.forEach(function (id) {
      const dt = DICE_TYPES_MAP[id];
      const row = document.createElement('div');
      row.className = 'profile-gift-item';
      const badge = document.createElement('span');
      badge.className = 'profile-gift-badge';
      badge.textContent = t('profile.gift.badge');
      const name = document.createElement('span');
      name.className = 'profile-gift-name';
      name.textContent = dt ? localizedDieName(dt) : id;
      row.appendChild(badge);
      row.appendChild(name);
      activatedGiftsList.appendChild(row);
    });
  }

  function openActivatedGifts() {
    if (!activatedGiftsModal) return;
    renderGifts();
    activatedGiftsModal.hidden = false;
  }

  function closeActivatedGifts() {
    if (activatedGiftsModal) activatedGiftsModal.hidden = true;
  }

  function renderProfile() {
    if (!store.user) return;
    syncProfileMode();
    const user = store.user;
    const name = user.displayName || user.display_name || user.username || '';
    paintProfileAvatar(user.color);
    if (profileNameInput && document.activeElement !== profileNameInput) profileNameInput.value = name;
    if (profileUsername) profileUsername.textContent = user.username ? '@' + user.username : '';
    const color = normalizeColor(user.color) || '#d9b35a';
    if (profileColorInput) profileColorInput.value = color;
    updateColorSwatches(color);
    const stats = readStats(user);
    if (statGames) statGames.textContent = String(stats.gamesPlayed);
    if (statWins) statWins.textContent = String(stats.wins);
    if (statLosses) statLosses.textContent = String(stats.losses);
    renderGifts();
    renderHeader();
  }

  function refreshLanguage() {
    renderHeader();
    if (store.user) renderProfile();
    if (authModal && !authModal.hidden) {
      if (authTitle) authTitle.textContent = authTab === 'register' ? t('auth.title.register') : t('auth.title.login');
      if (authSubmitBtn) authSubmitBtn.textContent = authTab === 'register' ? t('auth.submit.register') : t('auth.submit.login');
      if (pendingGift) showGiftNote(pendingGift);
    }
    if (giftModal && !giftModal.hidden) {
      const dieObj = DICE_TYPES_MAP[activeGiftItemId] || DICE_TYPES_MAP.italia_sunny_edition;
      if (giftDieName) giftDieName.textContent = localizedDieName(dieObj);
    }
  }

  function openAuth(tab, giftNote) {
    if (!authModal) return;
    if (profileVisible()) profileModal.hidden = true;
    setAuthTab(tab || 'login');
    showAuthError('');
    if (giftNote || pendingGift) showGiftNote(giftNote || pendingGift);
    else showGiftNote('');
    authModal.hidden = false;
    if (authUsername) {
      setTimeout(function () {
        try { authUsername.focus(); } catch (e) {}
      }, 30);
    }
  }

  function closeAuth() {
    if (authModal) authModal.hidden = true;
    showAuthError('');
  }

  function openProfile() {
    if (!store.user) { openAuth('login'); return; }
    if (!profileModal) return;
    if (authModal) authModal.hidden = true;
    closeActivatedGifts();
    showProfileStatus('', false);
    renderProfile();
    profileModal.hidden = false;
    syncProfileMode();
  }

  function closeProfile() {
    closeActivatedGifts();
    if (profileModal) profileModal.hidden = true;
  }

  function handleAuthSubmit(e) {
    if (e) e.preventDefault();
    const username = authUsername ? authUsername.value.trim() : '';
    const password = authPassword ? authPassword.value : '';
    const displayName = authDisplayName ? authDisplayName.value.trim() : '';
    if (!username || !password) {
      showAuthError(t('auth.err.enter_both'));
      return;
    }
    showAuthError('');
    const originalLabel = authTab === 'register' ? t('auth.submit.register') : t('auth.submit.login');
    if (authSubmitBtn) {
      authSubmitBtn.disabled = true;
      authSubmitBtn.textContent = t('auth.submit.wait');
    }
    const body = { username: username, password: password };
    if (authTab === 'register' && displayName) body.displayName = displayName;
    const url = authTab === 'register' ? API.register : API.login;
    apiRequest('POST', url, body).then(function (data) {
      if (authUsername) authUsername.value = '';
      if (authPassword) authPassword.value = '';
      if (authDisplayName) authDisplayName.value = '';
      if (authModal) authModal.hidden = true;
      showGiftNote('');
      applyUserData(data, { noSessionSync: true });
      if (pendingGift) {
        const code = pendingGift;
        pendingGift = '';
        redeemGift(code, { fromAuth: true });
      } else {
        onSessionChange(store);
      }
    }).catch(function (err) {
      showAuthError(getErrorText(err));
    }).then(function () {
      if (authSubmitBtn) {
        authSubmitBtn.disabled = false;
        authSubmitBtn.textContent = originalLabel;
      }
    });
  }

  function saveProfileName() {
    if (!store.user || !profileNameInput || isActiveGame()) return;
    const clean = profileNameInput.value.replace(/\s+/g, ' ').trim().slice(0, 24);
    if (!clean) {
      showProfileStatus(t('profile.name.empty'), true);
      return;
    }
    profileNameInput.value = clean;
    if (!store.setDisplayName(clean)) return;
    onIdentityChange(store);
    pushWsProfile({ name: clean });
    patchProfile({ displayName: clean }).then(function () {
      showProfileStatus(t('profile.name.saved'), false);
      renderProfile();
    }).catch(function () {});
  }

  function logout() {
    if (!store.user) return;
    if (logoutBtn) logoutBtn.disabled = true;
    apiRequest('POST', API.logout).then(function () {
      closeProfile();
      clearUser();
      onSessionChange(store);
    }).catch(function (err) {
      if (err && err.status && err.status < 500) {
        closeProfile();
        clearUser();
        onSessionChange(store);
      } else {
        showProfileStatus(getErrorText(err), true);
      }
    }).then(function () {
      if (logoutBtn) logoutBtn.disabled = false;
    });
  }

  function fetchMeNow() {
    return apiRequest('GET', API.me).then(function (data) {
      const user = extractUser(data);
      if (user) {
        applyUserData(data, { noSessionSync: true });
        if (profileVisible()) renderProfile();
      }
      return data;
    }).catch(function () { return null; });
  }

  function refreshMe() {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(function () {
      refreshTimer = null;
      fetchMeNow();
    }, 350);
  }

  function updateDisplayName(name) {
    if (!store.user) return false;
    if (!store.setDisplayName(name)) return false;
    onIdentityChange(store);
    pushWsProfile({ name: store.displayName });
    patchProfile({ displayName: store.displayName }).then(function () {
      if (profileVisible()) renderProfile();
    }).catch(function () {});
    return true;
  }

  // --- Wiring ---
  if (loginBtn) {
    loginBtn.addEventListener('click', function () { openAuth('login'); });
  }
  if (avatarBtn) {
    avatarBtn.addEventListener('click', function (e) {
      if (e) e.stopPropagation();
      if (profileVisible()) closeProfile();
      else openProfile();
    });
  }
  if (authCloseBtn) authCloseBtn.addEventListener('click', closeAuth);
  if (authModal) {
    authModal.addEventListener('click', function (e) {
      if (e.target === authModal) closeAuth();
    });
  }
  if (authTabs && authTabs.length) {
    for (let i = 0; i < authTabs.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () { setAuthTab(btn.getAttribute('data-auth-tab')); });
      })(authTabs[i]);
    }
  }
  if (authForm) authForm.addEventListener('submit', handleAuthSubmit);
  if (profileCloseBtn) profileCloseBtn.addEventListener('click', closeProfile);
  if (profileNameSave) profileNameSave.addEventListener('click', saveProfileName);
  if (profileNameInput) {
    profileNameInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        saveProfileName();
      }
    });
    profileNameInput.addEventListener('blur', function () {
      if (!store.user || isActiveGame()) return;
      const clean = profileNameInput.value.replace(/\s+/g, ' ').trim().slice(0, 24);
      const current = store.user.displayName || store.user.display_name || store.user.username || '';
      if (clean && clean !== current) saveProfileName();
    });
  }
  if (profileColorInput) {
    profileColorInput.addEventListener('input', function () {
      const color = normalizeColor(profileColorInput.value);
      if (!color || !store.user) return;
      paintProfileAvatar(color);
      updateColorSwatches(color);
    });
    profileColorInput.addEventListener('change', function () {
      saveProfileColor(profileColorInput.value);
    });
  }
  if (profileGiftsLink) {
    profileGiftsLink.addEventListener('click', function (e) {
      if (e) e.stopPropagation();
      openActivatedGifts();
    });
  }
  if (activatedGiftsCloseBtn) activatedGiftsCloseBtn.addEventListener('click', closeActivatedGifts);
  if (activatedGiftsClosePrimary) activatedGiftsClosePrimary.addEventListener('click', closeActivatedGifts);
  if (activatedGiftsModal) {
    activatedGiftsModal.addEventListener('click', function (e) {
      if (e.target === activatedGiftsModal) closeActivatedGifts();
    });
  }
  if (giftRedeemBtn) {
    giftRedeemBtn.addEventListener('click', function () {
      redeemGift(giftCodeInput ? giftCodeInput.value : '', { fromProfile: true });
    });
  }
  if (giftCodeInput) {
    giftCodeInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (giftRedeemBtn) giftRedeemBtn.click();
      }
    });
  }
  if (logoutBtn) logoutBtn.addEventListener('click', logout);
  if (giftTakeBtn) {
    giftTakeBtn.addEventListener('click', function () {
      if (store.fillLoadoutWith(activeGiftItemId)) {
        if (profileVisible()) {
          showProfileStatus(t('profile.gift.added'), false);
          renderProfile();
        }
        closeGiftReveal();
      }
    });
  }
  if (giftLaterBtn) giftLaterBtn.addEventListener('click', closeGiftReveal);
  if (giftModal) {
    giftModal.addEventListener('click', function (e) {
      if (e.target === giftModal) closeGiftReveal();
    });
  }

  document.addEventListener('click', function (e) {
    if (!profileModal || profileModal.hidden) return;
    if (giftModal && !giftModal.hidden) return;
    if (activatedGiftsModal && !activatedGiftsModal.hidden) {
      if (activatedGiftsModal.contains(e.target)) return;
      closeActivatedGifts();
      if (profileModal.contains(e.target)) return;
    }
    if (profileModal.contains(e.target)) return;
    if (avatarBtn && (e.target === avatarBtn || avatarBtn.contains(e.target))) return;
    closeProfile();
  });

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' && e.code !== 'Escape') return;
    if (giftModal && !giftModal.hidden) { closeGiftReveal(); return; }
    if (activatedGiftsModal && !activatedGiftsModal.hidden) { closeActivatedGifts(); return; }
    if (authModal && !authModal.hidden) { closeAuth(); return; }
    if (profileModal && !profileModal.hidden) closeProfile();
  });

  store.subscribe(function () {
    if (!syncing && profileVisible()) syncProfileMode();
    if (syncing || !store.user) return;
    if (store.myBadge !== lastBadge) {
      lastBadge = store.myBadge;
      patchProfile({ badge: store.myBadge }).catch(function () {});
    }
    const sig = JSON.stringify(store.loadouts);
    if (sig !== lastLoadoutsSig) {
      lastLoadoutsSig = sig;
      patchProfile({ loadouts: store.loadouts }).catch(function () {});
    }
  });

  // --- Bootstrap: restore session and handle ?gift=CODE ---
  buildColorSwatches();
  renderHeader();
  apiRequest('GET', API.me).then(function (data) {
    const user = extractUser(data);
    if (user) {
      applyUserData(data, { noSessionSync: true, identity: true });
      if (pendingGift) {
        const code = pendingGift;
        pendingGift = '';
        redeemGift(code, { fromUrl: true });
      }
    } else {
      clearUser();
      if (pendingGift) openAuth('login', pendingGift);
    }
  }).catch(function () {
    renderHeader();
    if (pendingGift) openAuth('login', pendingGift);
  });

  return {
    openAuth: openAuth,
    openProfile: openProfile,
    refreshMe: refreshMe,
    refreshLanguage: refreshLanguage,
    updateDisplayName: updateDisplayName,
    fetchMeNow: fetchMeNow,
  };
}
