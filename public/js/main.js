import { Net } from './net.js';
import { Store } from './state.js';
import { render, relayoutDice, showOverlay } from './ui.js';
import { openBadgePicker, activationState, renderBadgeHelp } from './badges.js';
import { BADGES_MAP } from './engine/badges.js';
import { hideInfoCard } from './infocard.js';
import { MusicPlayer } from './music.js';
import { initAuth } from './auth.js';
import { applyI18n, getLang, onLangChange, setLang, t } from './i18n.js';

function getClientId() {
  let id = localStorage.getItem('kcd2_client_id');
  if (!id) {
    id = (crypto.randomUUID && crypto.randomUUID()) || (Date.now() + '-' + Math.random().toString(36).slice(2));
    localStorage.setItem('kcd2_client_id', id);
  }
  return id;
}

function getName() {
  return localStorage.getItem('kcd2_player_name') || 'Player';
}

function getDiceBrightness() {
  const v = parseFloat(localStorage.getItem('kcd2_dice_brightness'));
  return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 50;
}

const store = new Store();
const clientId = getClientId();
let name = getName();

let lobbyCode = null;
let lobbyJoined = false;
let botWanted = false; // «Играть с ботом»: add the bot as soon as the new lobby is there

function loadVolume() {
  const v = parseFloat(localStorage.getItem('kcd2_music_volume'));
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.5;
}
function loadMuted() {
  return localStorage.getItem('kcd2_music_muted') === '1';
}
const music = new MusicPlayer({ initialVolume: loadVolume(), initialMuted: loadMuted() });

const wsScheme = location.protocol === 'https:' ? 'wss' : 'ws';
const wsUrl = `${wsScheme}://${location.host}`;

const net = new Net(wsUrl, {
  onOpen: () => {
    store.setConnected(true);
    if (lobbyCode && !lobbyJoined) {
      net.send({ type: 'join_lobby', payload: { code: lobbyCode } });
    }
  },
  onClose: () => {
    store.setConnected(false);
    // Rejoin the same lobby once the socket is back (onOpen sends join_lobby again).
    lobbyJoined = false;
  },
  onState: (snapshot) => {
    store.setSnapshot(snapshot);
  },
  onEvent: (ev) => {
    store.setLastEvent(ev);
    handleEvent(ev);
  },
  onError: (err) => {
    console.warn('server error:', err);
    if (err && err.code === 'room_full') {
      showLobbyError(t('lobby.error.room_full'));
    } else if (err && err.code === 'lobby_not_found') {
      lobbyCode = null;
      lobbyJoined = false;
      store.setSnapshot(null);
      store.setMyPlayerId(null);
      const url = new URL(location.href);
      url.searchParams.delete('lobby');
      history.replaceState(null, '', url.toString());
      showLobbySelect();
      showLobbyError(t('lobby.error.not_found'));
    } else if (err && err.code === 'invalid_lobby_code') {
      showLobbyError(t('lobby.error.invalid_code'));
    }
  },
  onLobbyInfo: (payload) => {
    lobbyCode = payload.code;
    lobbyJoined = true;
    const url = new URL(location.href);
    url.searchParams.set('lobby', payload.code);
    history.replaceState(null, '', url.toString());
    showLobbyWaiting(payload.code);
    const helloName = store.displayName || name;
    name = helloName;
    const helloPayload = { name: helloName, clientId };
    const helloColor = store.user && store.user.color;
    if (typeof helloColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(helloColor)) helloPayload.color = helloColor;
    net.send({ type: 'hello', payload: helloPayload });
    // The creator brings the mode they played last; whoever joins follows the lobby's settings.
    if (payload.action === 'created') net.send({ type: 'set_settings', payload: { mode: store._selectedMode } });
    sendLoadout();
    net.send({ type: 'set_badge', payload: { badgeId: store.myBadge } });
    if (botWanted && payload.action === 'created') net.send({ type: 'add_bot' });
    botWanted = false;
  },
});

const auth = initAuth({
  store,
  net,
  onIdentityChange: () => {
    const next = store.displayName || (store.user && (store.user.displayName || store.user.username));
    if (!next) return;
    name = next;
    const input = document.getElementById('name-input');
    if (input && document.activeElement !== input) input.value = next;
  },
  onSessionChange: () => {
    if (!net || !net.ws) return;
    lobbyJoined = false;
    net.reconnect();
  },
});

function showLobbyError(text) {
  const el = document.getElementById('lobby-select-error');
  if (el) {
    el.textContent = text;
    el.hidden = false;
  }
}

function showLobbySelect() {
  document.getElementById('lobby-select').hidden = false;
  document.getElementById('lobby-waiting').hidden = true;
  document.getElementById('game').hidden = true;
  document.getElementById('finished-modal').hidden = true;
}

function showLobbyWaiting(code) {
  document.getElementById('lobby-select').hidden = true;
  document.getElementById('lobby-waiting').hidden = false;

  document.getElementById('lobby-code-text').textContent = code;
  document.getElementById('topbar-code-text').textContent = code;
  document.getElementById('lobby-link-input').value = `${location.origin}/?lobby=${code}`;
}

function leaveLobby() {
  lobbyCode = null;
  lobbyJoined = false;
  store.setSnapshot(null);
  store.setMyPlayerId(null);
  const url = new URL(location.href);
  url.searchParams.delete('lobby');
  history.replaceState(null, '', url.toString());
  showLobbySelect();
  net.reconnect();
}

// --- Roll animation ---
const ROLL_DURATION_MS = 2000;
let rollAnimTimer = null;
let rollSwapInterval = null;
let rollAudio = null;

function triggerRollAnimation() {
  try {
    if (rollAudio) {
      try { rollAudio.pause(); } catch {}
    }
    if (!music.isMuted()) {
      rollAudio = new Audio('/sounds/ShakeAndThrow.mp3');
      rollAudio.volume = music.getVolume() * 0.9;
      rollAudio.play().catch(() => {});
    }
  } catch {}

  store.setRolling(true);

  if (rollSwapInterval) clearInterval(rollSwapInterval);
  rollSwapInterval = setInterval(() => {
    store._notify();
  }, 80);

  if (rollAnimTimer) clearTimeout(rollAnimTimer);
  rollAnimTimer = setTimeout(() => {
    if (rollSwapInterval) {
      clearInterval(rollSwapInterval);
      rollSwapInterval = null;
    }
    store.setRolling(false);
  }, ROLL_DURATION_MS);
}

function handleEvent(ev) {
  if (!ev || !ev.type) return;
  if (ev.type === 'joined') {
    store.setMyPlayerId(ev.playerId);
    return;
  }
  if (ev.type === 'rolled') {
    triggerRollAnimation();
    return;
  }
  if (ev.type === 'farkle') {
    setTimeout(() => showOverlay(t('overlay.farkle'), 'farkle', 1400), ROLL_DURATION_MS);
    return;
  }
  if (ev.type === 'hotdice') {
    triggerRollAnimation();
    return;
  }
  if (ev.type === 'won') {
    const winner = store.state && store.state.players.find((p) => p.id === ev.playerId);
    const txt = winner ? t('overlay.won', { name: winner.name }) : t('overlay.win.generic');
    showOverlay(txt, 'won', 2500);
    auth.refreshMe();
    return;
  }
  if (ev.type === 'surrendered') {
    auth.refreshMe();
    return;
  }
  if (ev.type === 'select_preview') {
    store.setOpponentSelection(ev.selection || []);
    return;
  }
  if (ev.type === 'banked') {
    return;
  }
  if (ev.type === 'badge_activated') {
    const badge = BADGES_MAP[ev.badgeId];
    const flashKey = 'badge.flash.' + ev.badgeId;
    const flash = t(flashKey);
    showOverlay(flash !== flashKey ? flash : ((badge && badge.flash) || t('overlay.badge.generic')), 'badge', 1300);
    store.flashBadge(ev.playerId, ev.diceIndex);
    if (ev.badgeId === 'resurrection') triggerRollAnimation();
    return;
  }
  if (ev.type === 'badge_blocked') {
    showOverlay(t('overlay.badge_blocked'), 'badge-blocked', 1500);
    store.flashBadge(ev.byPlayerId);
    return;
  }
  if (ev.type === 'reconnected') {
    showOverlay(t('overlay.reconnected'), 'info', 1000);
  }
}

store.subscribe(() => render(store, lobbyCode));

// Rotation or a new window width: move the dice once the size settles, not on every pixel.
const RELAYOUT_DELAY_MS = 150;
// phone.css sizes the score and the buttons by the phone itself, not by the window: the window changes
// height when the browser's bar hides, and the buttons must not. On a computer the window is the "phone".
function markPhoneSize() {
  let a = Math.min(screen.width, screen.height);
  let b = Math.max(screen.width, screen.height);
  if (a > 600) {
    a = Math.min(window.innerWidth, window.innerHeight + 70);
    b = Math.max(window.innerWidth, window.innerHeight + 70);
  }
  const sideways = window.matchMedia('(orientation: landscape)').matches;
  const root = document.documentElement.classList;
  root.toggle('phone-short', sideways ? a <= 340 : b <= 700);
  root.toggle('phone-tall', sideways && a >= 400);
}
markPhoneSize();
window.addEventListener('resize', markPhoneSize);

let relayoutTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(relayoutTimer);
  relayoutTimer = setTimeout(() => relayoutDice(store), RELAYOUT_DELAY_MS);
});

onLangChange(() => {
  applyI18n();
  const helpBadges = document.getElementById('help-badges');
  if (helpBadges) renderBadgeHelp(helpBadges);
  if (auth && auth.refreshLanguage) auth.refreshLanguage();
  render(store, lobbyCode);
});

function sendLoadout() {
  const mode = store._selectedMode;
  net.send({ type: 'set_loadout', payload: { loadout: store.getLoadout(mode), mode } });
}

let _prevLoadoutKey = '';
store.subscribe(() => {
  const key = `${store._selectedMode}:${store.getLoadout().join(',')}`;
  if (key === _prevLoadoutKey) return;
  _prevLoadoutKey = key;
  if (lobbyJoined) sendLoadout();
});

let _prevInfoTurn = null;
store.subscribe(() => {
  const s = store.state;
  const key = s ? `${s.phase}:${s.currentPlayerId}` : '';
  if (key !== _prevInfoTurn) hideInfoCard();
  _prevInfoTurn = key;
});

let _prevBadge = null;
store.subscribe(() => {
  if (store.myBadge === _prevBadge) return;
  _prevBadge = store.myBadge;
  if (lobbyJoined) net.send({ type: 'set_badge', payload: { badgeId: store.myBadge } });
});

function useBadge() {
  if (store.badgeTargeting) {
    // Fortune / Wedding: the second press rerolls the picked dice; with nothing picked it cancels.
    const picks = [...store.badgePicks];
    store.setBadgeTargeting(false);
    if (picks.length) net.send({ type: 'activate_badge', payload: { diceIndices: picks } });
    return;
  }
  const act = store.state && activationState(store.state, store);
  if (!act) return;
  if (act.needsDie || act.needsDice) {
    store.setBadgeTargeting(true);
    return;
  }
  net.send({ type: 'activate_badge', payload: {} });
}

store.onUseBadge = useBadge;
store.onBadgeTarget = (diceIndex) => {
  const act = store.state && activationState(store.state, store);
  if (act && act.needsDice) {
    store.toggleBadgePick(diceIndex, act.maxDice);
    return;
  }
  store.setBadgeTargeting(false);
  net.send({ type: 'activate_badge', payload: { diceIndex } });
};

let _prevSelKey = '';
let _prevTurnPlayer = null;
store.subscribe(() => {
  const curPlayer = store.state && store.state.currentPlayerId;
  if (curPlayer !== _prevTurnPlayer) {
    _prevSelKey = '';
    _prevTurnPlayer = curPlayer;
  }
  if (!store.isMyTurn()) return;
  const sel = store.getSelectionArray();
  const key = sel.join(',');
  if (key === _prevSelKey) return;
  _prevSelKey = key;
  net.send({ type: 'select_preview', payload: { selection: sel } });
});

// --- Music lifecycle ---
const LACRIMOSA_THRESHOLD_FRAC = 0.9;
let _prevPhase = null;
store.subscribe(() => {
  const state = store.state;
  if (!state) return;

  if (state.phase === 'playing' && _prevPhase !== 'playing') {
    music.startGame();
  } else if (_prevPhase === 'playing' && state.phase !== 'playing') {
    music.stopGame();
  }
  _prevPhase = state.phase;

  if (state.phase === 'playing' && store.myPlayerId) {
    const me = state.players.find((p) => p.id === store.myPlayerId);
    const opp = state.players.find((p) => p.id !== store.myPlayerId);
    if (me && opp && opp.totalScore >= state.targetScore * LACRIMOSA_THRESHOLD_FRAC) {
      music.triggerLacrimosa();
    }
  }
});

function bindUI() {
  // --- Lobby select ---
  document.getElementById('create-lobby-btn').addEventListener('click', () => {
    botWanted = false;
    net.send({ type: 'create_lobby' });
  });
  document.getElementById('play-bot-btn').addEventListener('click', () => {
    botWanted = true;
    net.send({ type: 'create_lobby' });
  });

  document.getElementById('join-lobby-btn').addEventListener('click', () => {
    const code = document.getElementById('join-code-input').value.trim().toUpperCase();
    if (!code) return;
    document.getElementById('lobby-select-error').hidden = true;
    lobbyCode = code;
    lobbyJoined = false;
    net.send({ type: 'join_lobby', payload: { code } });
  });

  document.getElementById('join-code-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') document.getElementById('join-lobby-btn').click();
  });

  document.getElementById('leave-lobby-btn').addEventListener('click', () => {
    leaveLobby();
  });

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(() => copyFallback(text));
    } else {
      copyFallback(text);
    }
  }
  function copyFallback(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }

  document.getElementById('copy-code-btn').addEventListener('click', () => {
    copyText(document.getElementById('lobby-code-text').textContent);
  });

  document.getElementById('copy-link-btn').addEventListener('click', () => {
    copyText(document.getElementById('lobby-link-input').value);
  });

  // Phones: the invitation goes through the phone's own «share» list; without one the link is copied.
  let toastTimer = null;
  function showToast(text) {
    const el = document.getElementById('phone-toast');
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 1800);
  }
  function inviteFriend() {
    const url = document.getElementById('lobby-link-input').value;
    const copy = () => { copyText(url); showToast(t('lobby.copied.link')); };
    if (!navigator.share) {
      copy();
      return;
    }
    navigator.share({ title: t('lobby.title'), url }).catch((err) => {
      if (!err || err.name !== 'AbortError') copy(); // AbortError: the player closed the list
    });
  }
  document.getElementById('topbar-code').addEventListener('click', () => {
    copyText(document.getElementById('lobby-code-text').textContent);
    showToast(t('lobby.copied.code'));
  });

  // Phones: the goal is «− 9000 +» instead of the list
  document.getElementById('goal-step').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-goal]');
    if (!btn || btn.disabled) return;
    const select = document.getElementById('target-select');
    const next = select.options[select.selectedIndex + Number(btn.dataset.goal)];
    if (next) net.send({ type: 'set_settings', payload: { targetScore: Number(next.value) } });
  });

  // Phones sideways: the terms of the game open in a window
  const settingsWindow = document.getElementById('lobby-settings');
  document.getElementById('lobby-cond').addEventListener('click', () => settingsWindow.classList.add('open'));
  document.getElementById('settings-close').addEventListener('click', () => settingsWindow.classList.remove('open'));
  settingsWindow.addEventListener('click', (e) => {
    if (e.target === settingsWindow) settingsWindow.classList.remove('open');
  });

  // Phones: my name opens over the lobby
  const nameRow = document.getElementById('name-row');
  function openNameRow() {
    nameRow.classList.add('open');
    const input = document.getElementById('name-input');
    input.focus();
    input.select();
  }
  nameRow.addEventListener('click', (e) => {
    if (e.target === nameRow || e.target.id === 'set-name-btn') nameRow.classList.remove('open');
  });
  document.getElementById('name-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && nameRow.classList.contains('open')) document.getElementById('set-name-btn').click();
  });

  // --- Game lobby ---
  document.getElementById('ready-btn').addEventListener('click', () => {
    const me = store.state && store.state.players.find((p) => p.id === store.myPlayerId);
    net.send({ type: 'set_ready', payload: { ready: !(me && me.ready) } });
  });

  // Mode, target and badge tier are shared: send the change, the server's snapshot updates both players.
  document.getElementById('mode-selector').addEventListener('change', (e) => {
    const radio = e.target.closest('input[type="radio"]');
    if (!radio) return;
    if (radio.name === 'game-mode') net.send({ type: 'set_settings', payload: { mode: radio.value } });
    if (radio.name === 'badge-tier') net.send({ type: 'set_settings', payload: { tier: radio.value } });
  });
  document.getElementById('target-select').addEventListener('change', (e) => {
    net.send({ type: 'set_settings', payload: { targetScore: Number(e.target.value) } });
  });

  document.getElementById('lobby-players').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    if (btn.dataset.action === 'add-bot') {
      net.send({ type: 'add_bot' });
    } else if (btn.dataset.action === 'remove-bot') {
      net.send({ type: 'remove_bot' });
    } else if (btn.dataset.action === 'invite') {
      inviteFriend();
    } else if (btn.dataset.action === 'edit-name') {
      openNameRow();
    }
  });

  const phoneMenu = document.getElementById('phone-menu');
  const onAction = (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn || btn.disabled) return;
    const a = btn.dataset.action;
    if (a === 'roll') {
      net.send({ type: 'roll' });
    } else if (a === 'score-and-roll') {
      const sel = store.getSelectionArray();
      if (sel.length) net.send({ type: 'score_and_roll', payload: { selection: sel } });
    } else if (a === 'score-and-bank') {
      const sel = store.getSelectionArray();
      if (sel.length) net.send({ type: 'score_and_bank', payload: { selection: sel } });
    } else if (a === 'surrender') {
      if (confirm(t('confirm.surrender'))) {
        net.send({ type: 'surrender' });
      }
    } else if (a === 'badge') {
      useBadge();
    } else if (a === 'help') {
      toggleHelp(true);
    } else if (a === 'new-game') {
      net.send({ type: 'new_game' });
    } else if (a === 'sound') {
      document.getElementById('sound-panel').hidden = false;
    } else if (a === 'lang') {
      setLang(getLang() === 'it' ? 'ru' : 'it');
    } else if (a === 'leave') {
      leaveLobby();
    }
  };
  document.getElementById('actions-panel').addEventListener('click', onAction);

  // Phones: the menu with what is not needed on every turn. A tap anywhere closes it.
  for (const id of ['phone-menu-btn', 'lobby-menu-btn']) {
    document.getElementById(id).addEventListener('click', () => { phoneMenu.hidden = false; });
  }
  phoneMenu.addEventListener('click', (e) => {
    phoneMenu.hidden = true;
    onAction(e);
  });

  document.getElementById('badge-slot').addEventListener('click', () => {
    openBadgePicker(store, (store.state && store.state.settings && store.state.settings.tier) || 'tin');
  });
  renderBadgeHelp(document.getElementById('help-badges'));
  document.querySelector('.help-tabs').addEventListener('click', (e) => {
    const tab = e.target.closest('[data-help-tab]');
    if (tab) showHelpTab(tab.dataset.helpTab);
  });
  document.getElementById('badge-bar').addEventListener('click', (e) => {
    if (e.target.closest('[data-action="badge"]')) useBadge();
  });

  document.getElementById('new-game-btn').addEventListener('click', () => {
    net.send({ type: 'new_game' });
  });

  document.querySelectorAll('[data-close-modal]').forEach((el) => {
    el.addEventListener('click', () => {
      toggleHelp(false);
      const pickerModal = document.getElementById('dice-picker-modal');
      if (pickerModal) pickerModal.hidden = true;
      document.getElementById('badge-picker-modal').hidden = true;
    });
  });
  const badgeModal = document.getElementById('badge-picker-modal');
  badgeModal.addEventListener('click', (e) => {
    if (e.target === badgeModal) badgeModal.hidden = true;
  });

  const langButtons = document.querySelectorAll('#lang-switch .lang-btn');
  langButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const lang = btn.getAttribute('data-lang');
      if (lang) setLang(lang);
    });
  });

  // --- Music controls ---
  // The top bar has the sliders on desktop; on a phone they live in #sound-panel. Both copies stay in sync.
  const muteBtn = document.getElementById('mute-btn');
  const panelMuteBtn = document.getElementById('panel-mute-btn');
  const soundPanel = document.getElementById('sound-panel');
  const volumeSliders = document.querySelectorAll('.volume-input');
  const phoneLayout = window.matchMedia('(max-width: 600px)');

  function updateMuteIcon() {
    const icon = music.isMuted() || music.getVolume() === 0 ? '🔇' : '🔊';
    if (muteBtn) muteBtn.textContent = icon;
    if (panelMuteBtn) panelMuteBtn.textContent = icon;
  }
  function toggleMute() {
    const next = !music.isMuted();
    music.setMuted(next);
    localStorage.setItem('kcd2_music_muted', next ? '1' : '0');
    updateMuteIcon();
  }
  volumeSliders.forEach((slider) => {
    slider.value = String(Math.round(music.getVolume() * 100));
    slider.addEventListener('input', (e) => {
      const v = Number(e.target.value) / 100;
      music.setVolume(v);
      localStorage.setItem('kcd2_music_volume', String(v));
      if (v > 0 && music.isMuted()) {
        music.setMuted(false);
        localStorage.setItem('kcd2_music_muted', '0');
      }
      volumeSliders.forEach((other) => { if (other !== slider) other.value = e.target.value; });
      updateMuteIcon();
    });
  });
  if (muteBtn) {
    muteBtn.addEventListener('click', () => {
      if (phoneLayout.matches && soundPanel) soundPanel.hidden = !soundPanel.hidden;
      else toggleMute();
    });
  }
  if (panelMuteBtn) panelMuteBtn.addEventListener('click', toggleMute);
  if (soundPanel) {
    document.addEventListener('click', (e) => {
      if (soundPanel.hidden || e.target.closest('#sound-panel, #mute-btn, #phone-menu')) return;
      soundPanel.hidden = true;
    });
    document.addEventListener('keydown', (e) => {
      if (e.code === 'Escape') soundPanel.hidden = true;
    });
    phoneLayout.addListener(() => { soundPanel.hidden = true; });
  }
  updateMuteIcon();

  const prevBtn = document.getElementById('prev-btn');
  if (prevBtn) {
    prevBtn.addEventListener('click', () => {
      music.prevTrack();
      const name = music.getCurrentTrackName();
      const base = t('topbar.prev');
      prevBtn.title = name ? `${base} (${name})` : base;
    });
  }

  const skipBtn = document.getElementById('skip-btn');
  if (skipBtn) {
    skipBtn.addEventListener('click', () => {
      music.skipTrack();
      const name = music.getCurrentTrackName();
      const base = t('topbar.skip');
      skipBtn.title = name ? `${base} (${name})` : base;
    });
  }

  // Phones in a game: the top bar is hidden, its track buttons are repeated in the sound panel.
  document.getElementById('panel-prev-btn').addEventListener('click', () => prevBtn.click());
  document.getElementById('panel-skip-btn').addEventListener('click', () => skipBtn.click());

  const setNameBtn = document.getElementById('set-name-btn');
  const nameInput = document.getElementById('name-input');
  if (nameInput && setNameBtn) {
    nameInput.value = name;
    setNameBtn.addEventListener('click', () => {
      const newName = (nameInput.value || '').trim().slice(0, 24);
      if (newName) {
        localStorage.setItem('kcd2_player_name', newName);
        name = newName;
        if (store.user && auth.updateDisplayName) auth.updateDisplayName(newName);
        else net.send({ type: 'set_profile', payload: { name: newName } });
      }
    });
  }

  const brightnessSliders = document.querySelectorAll('.brightness-input');
  brightnessSliders.forEach((slider) => {
    slider.value = String(getDiceBrightness());
    slider.addEventListener('input', (e) => {
      const v = Number(e.target.value);
      localStorage.setItem('kcd2_dice_brightness', String(v));
      brightnessSliders.forEach((other) => { if (other !== slider) other.value = e.target.value; });
      store._notify();
    });
  });

  const pickerModal = document.getElementById('dice-picker-modal');
  if (pickerModal) {
    pickerModal.addEventListener('click', (e) => {
      if (e.target === pickerModal) pickerModal.hidden = true;
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (e.code === 'Space') {
      e.preventDefault();
      if (store.state && store.state.turn && store.state.turn.awaitingFirstRoll && store.isMyTurn() && !store.rolling) {
        net.send({ type: 'roll' });
      }
    } else if (e.code === 'KeyF') {
      const sel = store.getSelectionArray();
      if (sel.length && store.isMyTurn() && !store.state.turn.awaitingFirstRoll) {
        net.send({ type: 'score_and_roll', payload: { selection: sel } });
      }
    } else if (e.code === 'KeyQ') {
      const sel = store.getSelectionArray();
      if (sel.length && store.isMyTurn() && !store.state.turn.awaitingFirstRoll) {
        net.send({ type: 'score_and_bank', payload: { selection: sel } });
      }
    } else if (e.code === 'KeyB') {
      useBadge();
    } else if (e.code === 'KeyT') {
      toggleHelp();
    } else if (e.code === 'Escape') {
      toggleHelp(false);
      document.getElementById('phone-menu').hidden = true;
      const pm = document.getElementById('dice-picker-modal');
      if (pm) pm.hidden = true;
      document.getElementById('badge-picker-modal').hidden = true;
      if (store.badgeTargeting) store.setBadgeTargeting(false);
    }
  });
}

function showHelpTab(name) {
  document.querySelectorAll('[data-help-tab]').forEach((t) => t.classList.toggle('active', t.dataset.helpTab === name));
  document.querySelectorAll('[data-help-pane]').forEach((p) => { p.hidden = p.dataset.helpPane !== name; });
}

function toggleHelp(force) {
  const modal = document.getElementById('help-modal');
  if (typeof force === 'boolean') modal.hidden = !force;
  else modal.hidden = !modal.hidden;
}

// --- Init ---
bindUI();
applyI18n();

const urlParams = new URLSearchParams(location.search);
const urlLobby = (urlParams.get('lobby') || '').trim().toUpperCase();
if (urlLobby) {
  lobbyCode = urlLobby;
  lobbyJoined = false;
  showLobbyWaiting(urlLobby);
} else {
  showLobbySelect();
}

net.connect();
render(store, lobbyCode);
window.__kcdBooted = true;
// On a slow connection the boot check may fire before the modules arrive; take its box down.
const bootError = document.getElementById('boot-error');
if (bootError) bootError.remove();
