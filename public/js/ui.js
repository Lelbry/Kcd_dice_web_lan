import { scoreSelection } from './engine/scoring.js';
import { TRIPLE_BASE, multiplierForCount, GAME_MODES, DEFAULT_GAME_MODE } from './engine/rules.js';
import { computeDieGradient, adjustLightness, hexToHsl } from './color.js';
import { DICE_TYPES, DICE_TYPES_MAP, MAX_SPECIAL_DICE, MAX_SAME_SPECIAL, modeAllowsSpecialDice } from './engine/dice-types.js';
import { PIP_GLYPHS, FACE_GLYPHS } from './glyphs.js';
import { DICE_ART } from './dice-art.js';
import { scoreWithBadge, badgeStats, BADGES_MAP } from './engine/badges.js';
import { renderBadgeLobby, renderBadgeBar, renderBadgeAction, renderBadgesReveal, badgeHistoryText, scoreBadge } from './badges.js';
import { toggleInfoCard } from './infocard.js';
import { scatterPositions, scatterFits, tableDiceSize, MARKER_H } from './scatter.js';
import { t } from './i18n.js';
import { localizedDieName, localizedDieDesc, localizedDieShortName, localizedBadgeName, localizedBotName } from './i18n-catalog.js';

const DEFAULT_DICE_COLOR = '#f4e8c1';

function populateTargets(mode, target) {
  const targetSelect = document.getElementById('target-select');
  const modeCfg = GAME_MODES[mode] || GAME_MODES.classic;
  const key = modeCfg.targets.join(',');
  if (targetSelect.dataset.options !== key) {
    targetSelect.dataset.options = key;
    targetSelect.innerHTML = '';
    for (const t of modeCfg.targets) {
      const opt = document.createElement('option');
      opt.value = String(t);
      opt.textContent = String(t);
      targetSelect.appendChild(opt);
    }
  }
  const value = modeCfg.targets.indexOf(target) !== -1 ? target : modeCfg.defaultTarget;
  if (targetSelect.value !== String(value)) targetSelect.value = String(value);
}

// Countdown before a game between two ready humans; the server sends how much is left.
let _countdownEnd = 0;
let _countdownTimer = null;

function lobbyStatusText(state, store) {
  const me = state.players.find((p) => p.id === store.myPlayerId);
  if (_countdownEnd) {
    const left = Math.max(1, Math.ceil((_countdownEnd - Date.now()) / 1000));
    return t('lobby.status.countdown', { left: left });
  }
  if (state.players.length < 2) return t('lobby.status.invite');
  if (!state.players.every((p) => p.connected)) return t('lobby.status.waiting_opp');
  if (me && !me.ready) return t('lobby.status.choose');
  return t('lobby.status.ready');
}

let _lobbyView = null;

function renderLobbyStatus(state, store) {
  const status = document.getElementById('lobby-status');
  _lobbyView = { state, store };
  if (state.countdownMs === null || state.countdownMs === undefined) {
    _countdownEnd = 0;
    if (_countdownTimer) { clearInterval(_countdownTimer); _countdownTimer = null; }
  } else {
    _countdownEnd = Date.now() + state.countdownMs;
    if (!_countdownTimer) {
      _countdownTimer = setInterval(() => {
        if (!_countdownEnd || !_lobbyView) return;
        status.textContent = lobbyStatusText(_lobbyView.state, _lobbyView.store);
      }, 200);
    }
  }
  status.textContent = lobbyStatusText(state, store);
  status.classList.toggle('counting', !!_countdownEnd);
}

function getBrightness() {
  const v = parseFloat(localStorage.getItem('kcd2_dice_brightness'));
  return Number.isFinite(v) ? v : 50;
}

export function applyDieColor(el, baseHex, isSpecial = false) {
  const color = baseHex || DEFAULT_DICE_COLOR;
  const brightness = getBrightness();
  const { top, bot } = computeDieGradient(color, brightness);
  // Drawn dice have no gradient to recolor, so the slider lays a white or black veil over the art.
  const veil = Math.min(1, Math.abs(brightness - 50) / 50) * 0.35;
  const tone = brightness < 50 ? 0 : 255;
  el.style.setProperty('--die-tint', `rgba(${tone},${tone},${tone},${veil.toFixed(3)})`);
  const edge = adjustLightness(color, -28);
  el.style.setProperty('--die-bg-top', top);
  el.style.setProperty('--die-bg-bot', bot);
  el.style.setProperty('--die-edge', edge);
  const [, , l] = hexToHsl(color);
  if (l < 60) el.classList.add('light-pips');
  if (isSpecial) {
    el.classList.add('special-die');
    el.style.setProperty('--die-glow', color);
  }
}

const PIP_POSITIONS = {
  1: ['center'],
  2: ['top-left', 'bottom-right'],
  3: ['top-left', 'center', 'bottom-right'],
  4: ['top-left', 'top-right', 'bottom-left', 'bottom-right'],
  5: ['top-left', 'top-right', 'center', 'bottom-left', 'bottom-right'],
  6: ['top-left', 'top-right', 'middle-left', 'middle-right', 'bottom-left', 'bottom-right'],
};

function previewFace(dt) {
  const art = DICE_ART[dt.id];
  const faces = Object.keys((art ? art.faces : dt.faceGlyphs) || {}).map(Number);
  return faces.length ? Math.min(...faces) : 3;
}

const _preloadedArt = new Set();

// A rolling die flips through its faces every few frames; fetch its sprites before they are needed.
function preloadDiceArt(typeIds) {
  for (const id of typeIds) {
    if (!DICE_ART[id] || _preloadedArt.has(id)) continue;
    _preloadedArt.add(id);
    for (const src of DICE_ART[id].images) new Image().src = src;
  }
}

function appendPips(el, value) {
  for (const pos of PIP_POSITIONS[value] || []) {
    const pip = document.createElement('span');
    pip.className = `pip pip-${pos}`;
    el.appendChild(pip);
  }
}

// Dice from docs/DICE_ART_MANIFEST.json: the look is all CSS variables, a face is a sprite or pips.
function drawArt(el, value, art) {
  el.classList.add('has-art', `art-pips-${art.pips}`);
  if (art.mark) el.classList.add('has-mark');
  for (const name of Object.keys(art.vars)) el.style.setProperty(name, art.vars[name]);
  const face = art.faces[value];
  if (!face) {
    appendPips(el, value);
    return;
  }
  el.classList.add('has-glyph');
  const g = document.createElement('span');
  g.className = 'die-glyph';
  if (face.halo) g.style.filter = `drop-shadow(0 0 2px ${face.halo})`;
  const img = document.createElement('img');
  img.className = 'glyph-img';
  img.alt = '';
  img.style.width = img.style.height = `${face.size}%`;
  // Without its picture the face would be blank and the player could not read the roll.
  img.onerror = () => {
    el.classList.remove('has-glyph');
    el.removeChild(g);
    appendPips(el, value);
  };
  img.src = face.src;
  g.appendChild(img);
  el.appendChild(g);
}

export function dieElement(value, classes = [], typeId = null) {
  const el = document.createElement('div');
  el.className = ['die', ...classes].join(' ');
  el.dataset.value = String(value);
  if (typeId) el.dataset.type = typeId;
  if (DICE_ART[typeId]) {
    drawArt(el, value, DICE_ART[typeId]);
    return el;
  }
  const dt = DICE_TYPES_MAP[typeId];
  const glyph = dt && dt.faceGlyphs && dt.faceGlyphs[value];
  if (glyph && FACE_GLYPHS[glyph]) {
    el.classList.add('has-glyph');
    const g = document.createElement('span');
    g.className = `die-glyph glyph-${glyph}`;
    g.innerHTML = FACE_GLYPHS[glyph];
    el.appendChild(g);
    return el;
  }
  const pipGlyph = glyph && PIP_GLYPHS[glyph];
  if (!pipGlyph) {
    appendPips(el, value);
    return el;
  }
  for (const pos of PIP_POSITIONS[value] || []) {
    const pip = document.createElement('span');
    pip.className = `pip-glyph glyph-${glyph} pip-${pos}`;
    pip.innerHTML = pipGlyph;
    el.appendChild(pip);
  }
  return el;
}

let _phoneView = null;

// Three dice under the title on the first screen of a phone
function renderStartDice() {
  const box = document.getElementById('start-dice');
  if (box.firstChild) return;
  [['normal', 5], ['royal', 1], ['lucky', 6]].forEach(([typeId, value]) => {
    const el = dieElement(value, [], typeId);
    const dt = DICE_TYPES_MAP[typeId];
    applyDieColor(el, (dt && dt.color) || DEFAULT_DICE_COLOR, !!(dt && dt.special));
    box.appendChild(el);
  });
}

export function render(store, lobbyCode) {
  const state = store.state;

  const reconnectBanner = document.getElementById('reconnect-banner');
  reconnectBanner.hidden = store.connected;

  const lobbySelect = document.getElementById('lobby-select');
  const lobbyWaiting = document.getElementById('lobby-waiting');
  const game = document.getElementById('game');
  const finishedModal = document.getElementById('finished-modal');
  const inGame = !!state && state.phase !== 'lobby';
  document.getElementById('app').classList.toggle('in-game', inGame); // phone.css hides the top bar
  const inRoom = !inGame && !!(state || lobbyCode);
  document.getElementById('app').classList.toggle('in-room', inRoom); // phone-lobby.css: first screen or lobby
  const view = inGame ? state.phase : inRoom ? 'room' : 'start';
  if (view !== _phoneView) {
    _phoneView = view;
    for (const id of ['phone-menu', 'sound-panel']) document.getElementById(id).hidden = true;
    document.getElementById('lobby-settings').classList.remove('open');
    document.getElementById('name-row').classList.remove('open');
  }
  if (view === 'start') renderStartDice();

  if (!state) {
    if (!lobbyCode) lobbySelect.hidden = false;
    game.hidden = true;
    finishedModal.hidden = true;
    return;
  }

  if (state.phase === 'lobby') {
    lobbySelect.hidden = true;
    lobbyWaiting.hidden = false;
    game.hidden = true;
    finishedModal.hidden = true;
    renderLobby(state, store);
    return;
  }

  if (state.phase === 'playing' || state.phase === 'finished') {
    lobbySelect.hidden = true;
    lobbyWaiting.hidden = true;
    game.hidden = false;
    renderGame(state, store);
    finishedModal.hidden = state.phase !== 'finished';
    if (state.phase === 'finished') renderFinished(state, store);
  }
}

const PEN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l1-4L16 5l3 3L8 19z"/></svg>';

const SHARE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="6" cy="12" r="2.6"/><circle cx="17.5" cy="5.5" r="2.6"/><circle cx="17.5" cy="18.5" r="2.6"/><path d="M8.3 10.7l7-4M8.3 13.3l7 4"/></svg>';

// Phones: a line under the name says who this is or whether they are ready; my name opens for editing.
function addPlaqueParts(row, p, mine) {
  const note = document.createElement('div');
  const ready = p.isBot || p.ready;
  note.className = 'plaque-note phone-only' + (ready && p.connected ? ' ready' : '');
  if (!p.connected) note.textContent = t('lobby.offline');
  else if (p.isBot) note.textContent = t('lobby.note.bot');
  else if (p.ready) note.textContent = t('lobby.ready_mark.ready');
  else note.textContent = mine ? t('lobby.note.me') : t('lobby.ready_mark.choosing');
  row.appendChild(note);
  if (!mine) return;
  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'plaque-btn phone-only';
  edit.dataset.action = 'edit-name';
  edit.setAttribute('aria-label', t('lobby.edit_name'));
  edit.innerHTML = PEN_ICON;
  row.appendChild(edit);
}

// Phones: the goal as «− 9000 +», and the terms of the game in one plaque when the phone is sideways.
function renderPhoneTerms(settings, mode) {
  const select = document.getElementById('target-select');
  document.getElementById('goal-step-value').textContent = select.value;
  document.querySelectorAll('#goal-step [data-goal]').forEach((btn) => {
    btn.disabled = !select.options[select.selectedIndex + Number(btn.dataset.goal)];
  });
  const tiers = GAME_MODES[mode] && GAME_MODES[mode].badges;
  const terms = tiers
    ? t('lobby.cond.goal_tier', { goal: select.value, tier: t(`tier.${settings.tier}`).toLowerCase() })
    : t('lobby.cond.goal', { goal: select.value });
  document.getElementById('lobby-cond').innerHTML = `<b>${escapeHtml(t(`mode.${mode}`))}</b><span>${escapeHtml(terms)}</span>`
    + `<i>${escapeHtml(t('lobby.cond.change'))}</i>`;
}

function renderLobby(state, store) {
  const playersEl = document.getElementById('lobby-players');
  playersEl.innerHTML = '';
  for (const p of state.players) {
    const row = document.createElement('div');
    const mine = p.id === store.myPlayerId;
    row.className = 'lobby-player' + (p.connected ? ' online' : ' offline') + (p.isBot ? ' is-bot' : '') + (mine ? ' me' : '');
    const youBadge = p.id === store.myPlayerId ? ` <span class="you">${escapeHtml(t('lobby.you'))}</span>` : '';
    const botBadge = p.isBot ? ` <span class="bot-badge" title="${escapeHtml(t('lobby.bot'))}">🤖</span>` : '';
    row.innerHTML = `<span class="dot"></span><span class="name">${escapeHtml(localizedBotName(p.name))}</span>${botBadge}${youBadge}`;
    if (!p.isBot && state.players.length > 1) {
      const mark = document.createElement('span');
      mark.className = 'ready-mark' + (p.ready ? ' ready' : '');
      mark.textContent = p.ready ? t('lobby.ready_mark.ready') : t('lobby.ready_mark.choosing');
      row.appendChild(mark);
    }
    if (p.isBot) {
      const removeBtn = document.createElement('button');
      removeBtn.className = 'ghost small plaque-btn';
      removeBtn.textContent = t('lobby.remove_bot');
      removeBtn.dataset.action = 'remove-bot';
      row.appendChild(removeBtn);
    }
    addPlaqueParts(row, p, mine);
    playersEl.appendChild(row);
  }
  const empty = Math.max(0, 2 - state.players.length);
  for (let i = 0; i < empty; i++) {
    const row = document.createElement('div');
    row.className = 'lobby-player waiting';
    row.innerHTML = `<span class="dot"></span><span class="name">${escapeHtml(t('lobby.waiting.player'))}</span>`;
    // Кнопка «Добавить бота» — только в свободный слот, и только если есть хоть один человек
    const hasHuman = state.players.some((p) => !p.isBot);
    if (hasHuman) {
      const inviteBtn = document.createElement('button');
      inviteBtn.type = 'button';
      inviteBtn.className = 'phone-only';
      inviteBtn.innerHTML = SHARE_ICON + escapeHtml(t('lobby.invite'));
      inviteBtn.dataset.action = 'invite';
      row.appendChild(inviteBtn);
      const addBtn = document.createElement('button');
      addBtn.className = 'ghost small';
      addBtn.textContent = t('lobby.add_bot');
      addBtn.dataset.action = 'add-bot';
      row.appendChild(addBtn);
    }
    playersEl.appendChild(row);
  }

  // Mode, target and badge tier are shared lobby settings: show the server's values.
  const settings = state.settings || { mode: store._selectedMode || DEFAULT_GAME_MODE, targetScore: 0, tier: 'tin' };
  const currentMode = settings.mode;
  const modeSelector = document.getElementById('mode-selector');
  if (modeSelector) {
    const pick = (name, value) => {
      const radio = modeSelector.querySelector(`input[name="${name}"][value="${value}"]`);
      if (radio && !radio.checked) radio.checked = true;
    };
    pick('game-mode', currentMode);
    pick('badge-tier', settings.tier);
    modeSelector.querySelectorAll('.mode-option').forEach((opt) => {
      const input = opt.querySelector('input');
      opt.classList.toggle('checked', !!input && input.checked);
    });
  }
  const tierSelector = document.getElementById('tier-selector');
  if (tierSelector) tierSelector.hidden = !(GAME_MODES[currentMode] && GAME_MODES[currentMode].badges);

  const loadoutEl = document.getElementById('dice-loadout');
  if (loadoutEl) loadoutEl.hidden = false;
  renderLoadoutTexts(currentMode);

  populateTargets(currentMode, settings.targetScore);
  renderPhoneTerms(settings, currentMode);
  document.getElementById('lobby-waiting').classList.toggle('badge-mode', currentMode === 'badge');

  const me = state.players.find((p) => p.id === store.myPlayerId);
  const readyBtn = document.getElementById('ready-btn');
  readyBtn.disabled = state.players.length < 2 || !state.players.every((p) => p.connected);
  readyBtn.textContent = me && me.ready ? t('lobby.not_ready') : t('lobby.ready');
  readyBtn.classList.toggle('is-ready', !!(me && me.ready));
  renderLobbyStatus(state, store);

  renderLoadout(store);
  renderBadgeLobby(store, currentMode, settings.tier);
}

function loadoutTexts(mode) {
  if (modeAllowsSpecialDice(mode)) {
    return {
      label: t('loadout.cheating.label'),
      hint: t('loadout.cheating.hint', { max: MAX_SPECIAL_DICE }),
      picker: t('loadout.cheating.picker'),
    };
  }
  return {
    label: t('loadout.cosmetic.label'),
    hint: t('loadout.cosmetic.hint'),
    picker: t('loadout.cosmetic.picker'),
  };
}

function renderLoadoutTexts(mode) {
  const t = loadoutTexts(mode);
  const label = document.getElementById('loadout-label');
  const hint = document.getElementById('loadout-hint');
  if (label) label.textContent = t.label;
  if (hint) hint.textContent = t.hint;
}

let _pickerSlotIdx = 0;

function renderLoadout(store) {
  const slotsEl = document.getElementById('loadout-slots');
  if (!slotsEl) return;
  slotsEl.innerHTML = '';
  const loadout = store.getLoadout();
  for (let i = 0; i < 6; i++) {
    const typeId = loadout[i] || 'normal';
    const dt = DICE_TYPES_MAP[typeId];
    const slot = document.createElement('div');
    slot.className = 'loadout-slot' + (dt && dt.special ? ' special' : '');
    const preview = dieElement(i + 1, ['locked'], typeId);
    applyDieColor(preview, (dt && dt.color) || DEFAULT_DICE_COLOR, !!(dt && dt.special));
    slot.appendChild(preview);
    const nameTag = document.createElement('span');
    nameTag.className = 'slot-name';
    nameTag.textContent = typeId !== 'normal' && dt ? localizedDieShortName(dt) : '';
    slot.title = dt ? localizedDieName(dt) : '';
    slot.appendChild(nameTag);
    slot.addEventListener('click', () => openDicePicker(store, i));
    slotsEl.appendChild(slot);
  }
}

function openDicePicker(store, slotIdx) {
  _pickerSlotIdx = slotIdx;
  const mode = store._selectedMode || DEFAULT_GAME_MODE;
  const allowSpecial = modeAllowsSpecialDice(mode);
  const modal = document.getElementById('dice-picker-modal');
  const catalog = document.getElementById('dice-catalog');
  const title = document.getElementById('dice-picker-title');
  if (title) title.textContent = loadoutTexts(mode).picker;
  const tabs = document.getElementById('dice-picker-tabs');
  modal.hidden = false;

  const loadout = store.getLoadout(mode);
  const currentSpecials = loadout.filter((id) => DICE_TYPES_MAP[id] && DICE_TYPES_MAP[id].special).length;
  const slotType = DICE_TYPES_MAP[loadout[slotIdx]];
  const currentSlotIsSpecial = slotType && slotType.special;

  const unlocked = (d) => !d.unlockable || (store.unlocks && store.unlocks.has(d.id));
  const unlockableFirst = (list) => list.filter((d) => d.unlockable).concat(list.filter((d) => !d.unlockable));
  const cheating = unlockableFirst(DICE_TYPES.filter((d) => d.special && unlocked(d)));
  const cosmetic = unlockableFirst(DICE_TYPES.filter((d) => !d.special && unlocked(d)));

  function show(dice) {
    catalog.innerHTML = '';
    catalog.scrollTop = 0;
    for (const dt of dice) catalog.appendChild(diceCard(store, dt, loadout, slotIdx, currentSpecials, currentSlotIsSpecial, modal));
  }

  // Cheating and cosmetic dice live on separate tabs so either kind is one tap away.
  tabs.hidden = !allowSpecial;
  tabs.innerHTML = '';
  if (!allowSpecial) {
    show(cosmetic);
    return;
  }
  const groups = [
    { id: 'cheating', label: t('picker.tab.cheating', { n: cheating.length }), dice: cheating },
    { id: 'cosmetic', label: t('picker.tab.cosmetic', { n: cosmetic.length }), dice: cosmetic },
  ];
  const startCosmetic = !!slotType && !slotType.special && slotType.id !== 'normal';
  function select(group) {
    tabs.querySelectorAll('.help-tab').forEach((b) => b.classList.toggle('active', b.dataset.group === group.id));
    show(group.dice);
  }
  for (const group of groups) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'help-tab';
    btn.setAttribute('role', 'tab');
    btn.dataset.group = group.id;
    btn.textContent = group.label;
    btn.addEventListener('click', () => select(group));
    tabs.appendChild(btn);
  }
  select(startCosmetic ? groups[1] : groups[0]);
}

function diceCard(store, dt, loadout, slotIdx, currentSpecials, currentSlotIsSpecial, modal) {
  const card = document.createElement('div');
  const isActive = loadout[slotIdx] === dt.id;
  const atSpecialLimit = dt.special && !currentSlotIsSpecial && currentSpecials >= MAX_SPECIAL_DICE;
  const sameCount = loadout.filter((id) => id === dt.id).length;
  const atDupeLimit = dt.special && !isActive && sameCount >= MAX_SAME_SPECIAL;
  const atLimit = atSpecialLimit || atDupeLimit;
  card.className = 'dice-type-card' + (isActive ? ' active' : '') + (atLimit ? ' disabled' : '');
  card.dataset.type = dt.id;

  const preview = dieElement(previewFace(dt), ['locked'], dt.id);
  applyDieColor(preview, dt.color, dt.special);
  card.appendChild(preview);

  const info = document.createElement('div');
  info.className = 'card-info';
  const left = MAX_SAME_SPECIAL - sameCount + (isActive ? 1 : 0);
  const stockLabel = dt.special ? ` <span class="card-stock">${escapeHtml(t('die.stock', { left: left }))}</span>` : '';
  info.innerHTML = `<div class="card-name">${escapeHtml(localizedDieName(dt))}${stockLabel}</div><div class="card-desc">${escapeHtml(localizedDieDesc(dt))}</div>`;
  if (dt.unlockable && store.unlocks && store.unlocks.has(dt.id)) {
    const giftTag = document.createElement('span');
    giftTag.className = 'card-gift-badge';
    giftTag.textContent = t('picker.gift');
    info.querySelector('.card-name').appendChild(giftTag);
  }
  card.appendChild(info);

  card.appendChild(probBars(dt));

  if (!atLimit) {
    card.addEventListener('click', () => {
      if (store.setLoadoutSlot(_pickerSlotIdx, dt.id)) modal.hidden = true;
    });
  }
  return card;
}

function probBars(dt) {
  const bars = document.createElement('div');
  bars.className = 'prob-bars';
  const total = dt.weights.reduce((s, w) => s + w, 0);
  for (let f = 0; f < 6; f++) {
    const pct = total > 0 ? Math.round((dt.weights[f] / total) * 100) : 0;
    const bar = document.createElement('div');
    bar.className = 'prob-bar';
    bar.innerHTML = `<span class="bar-face">${f + 1}</span><div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div><span class="bar-pct">${pct}%</span>`;
    bars.appendChild(bar);
  }
  return bars;
}

function dieKindLabel(dt) {
  if (dt.special) return t('die.kind.cheat');
  return dt.id === 'normal' ? t('die.kind.normal') : t('die.kind.cosmetic');
}

function dieInfo(dt, face, ownerLabel) {
  const box = document.createElement('div');
  box.className = 'info-die';
  const head = document.createElement('div');
  head.className = 'info-head';
  const preview = dieElement(face, ['locked'], dt.id);
  applyDieColor(preview, dt.color, dt.special);
  head.appendChild(preview);
  const titles = document.createElement('div');
  titles.innerHTML = '<div class="info-owner"></div><div class="info-name"></div><div class="info-kind"></div>';
  titles.querySelector('.info-owner').textContent = ownerLabel;
  titles.querySelector('.info-name').textContent = localizedDieName(dt);
  const kind = titles.querySelector('.info-kind');
  kind.textContent = dieKindLabel(dt);
  if (dt.special) kind.classList.add('cheat');
  head.appendChild(titles);
  box.appendChild(head);
  const desc = document.createElement('p');
  desc.className = 'info-desc';
  desc.textContent = localizedDieDesc(dt);
  box.appendChild(desc);
  box.appendChild(probBars(dt));
  return box;
}

function showInfoCard(anchor, state, store, typeId, ownerId, key, faceValue) {
  const dt = DICE_TYPES_MAP[typeId] || DICE_TYPES_MAP.normal;
  const owner = ownerId === store.myPlayerId ? t('die.owner.you') : t('die.owner.other', { name: nameOf(state, ownerId) });
  let face = faceValue;
  if (face === undefined && anchor && anchor.dataset) face = Number(anchor.dataset.value);
  toggleInfoCard(anchor, dieInfo(dt, face, owner), key);
}

// Clicking a die you cannot select shows what it is — this is how players read each other's dice.
function makeInspectable(el, state, store, typeId, ownerId, key) {
  el.classList.add('inspectable');
  el.dataset.inspect = 'die';
  el.addEventListener('click', () => {
    showInfoCard(el, state, store, typeId, ownerId, key);
  });
}

function renderGame(state, store) {
  renderTurnIndicator(state, store);
  renderBadgeBar(state, store);
  renderBadgeAction(state, store);
  renderScorePanel(state, store);
  renderDice(state, store);
  renderLockedTray(state, store);
  renderActions(state, store);
  renderLog(state);
}

// The same phones as in phone.css: no keyboard there, so no hints about keys.
const phoneScreen = window.matchMedia('(max-width: 600px), (max-height: 500px) and (orientation: landscape)');

function renderTurnIndicator(state, store) {
  const el = document.getElementById('turn-indicator');
  if (!el) return;
  const textEl = document.getElementById('turn-indicator-text');
  if (state.phase !== 'playing') {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  const isMine = store.isMyTurn();
  el.classList.toggle('mine', isMine);
  el.classList.toggle('theirs', !isMine);
  const modeCfg = GAME_MODES[state.gameMode] || GAME_MODES[DEFAULT_GAME_MODE];
  const modeKey = 'mode.' + state.gameMode;
  const modeName = t(modeKey);
  const modeTag = ` · ${modeName === modeKey ? modeCfg.name : modeName}`;
  // While a badge waits for dice, the banner says what to tap: it never covers the table.
  const targetHint = badgeTargetHint(state, store);
  el.classList.toggle('targeting', !!targetHint);
  if (targetHint) {
    textEl.innerHTML = '';
    const span = document.createElement('span');
    span.className = 'badge-target-hint';
    span.textContent = targetHint;
    textEl.appendChild(span);
    return;
  }
  if (isMine) {
    const hint = state.turn && state.turn.awaitingFirstRoll && !phoneScreen.matches ? t('turn.hint.space') : '';
    setTurnText(textEl, t('turn.your_move'), modeTag + hint);
  } else {
    const oppName = nameOf(state, state.currentPlayerId);
    const hint = state.turn && state.turn.diceOnTable && state.turn.diceOnTable.length && !phoneScreen.matches ? t('turn.hint.inspect') : '';
    setTurnText(textEl, t('turn.opponent_move', { name: oppName }), modeTag + hint);
  }
}

// The game mode and the hints are a separate span: phones have no room for them.
function setTurnText(el, text, extra) {
  const line = document.createElement('span');
  line.textContent = text;
  const span = document.createElement('span');
  span.className = 'mode-tag';
  span.textContent = extra;
  line.appendChild(span);
  el.innerHTML = '';
  el.appendChild(line);
}

function badgeTargetHint(state, store) {
  const turn = state.turn || {};
  if (!store.isMyTurn() || !store.badgeTargeting || store.rolling || turn.isFarkle || turn.awaitingFirstRoll) return null;
  const me = state.players.find((p) => p.id === store.myPlayerId);
  const badge = BADGES_MAP[me && me.badge];
  if (!badge) return null;
  if (badge.target === 'dice') {
    const max = badgeStats(badge.id, me.badgeTier).rerollMax;
    if (phoneScreen.matches) return max === 1 ? t('action.badge.phone_one') : t('action.badge.phone_many', { max: max });
    return max === 1 ? t('action.badge.choose_one_die') : t('action.badge.choose_many_dice', { max: max });
  }
  if (phoneScreen.matches) return t('action.badge.phone_one');
  return t('action.badge.choose_die', { name: localizedBadgeName(badge) });
}

function renderScorePanel(state, store) {
  const panel = document.getElementById('score-panel');
  panel.innerHTML = '';

  const [p1, p2] = state.players;
  if (!p1 || !p2) return;

  const turn = state.turn || {};
  const selectionScore = computeSelectionScore(state, store);
  const oppSelScore = computeOpponentSelectionScore(state, store);

  const isP1Turn = state.currentPlayerId === p1.id;
  const isP2Turn = state.currentPlayerId === p2.id;

  const p1IsMe = p1.id === store.myPlayerId;
  const p1SelScore = p1IsMe ? selectionScore : oppSelScore;
  const p2SelScore = p1IsMe ? oppSelScore : selectionScore;

  const offlineMark = (p) => p.connected ? '' : ` <span class="offline-dot" title="${escapeHtml(t('score.offline'))}">●</span>`;
  const youMark = (p) => p.id === store.myPlayerId ? escapeHtml(t('score.you')) : '';

  const table = document.createElement('table');
  table.className = 'score-table';
  table.innerHTML = `
    <thead>
      <tr>
        <th class="p1 ${isP1Turn ? 'current' : ''}">${escapeHtml(localizedBotName(p1.name))}${youMark(p1)}${offlineMark(p1)}</th>
        <th class="mid">${escapeHtml(t('score.goal'))}</th>
        <th class="p2 ${isP2Turn ? 'current' : ''}">${escapeHtml(localizedBotName(p2.name))}${youMark(p2)}${offlineMark(p2)}</th>
      </tr>
    </thead>
    <tbody>
      <tr class="total-row">
        <td class="p1">${p1.totalScore}</td>
        <td class="mid">${state.targetScore}</td>
        <td class="p2">${p2.totalScore}</td>
      </tr>
      <tr class="round-row">
        <td class="p1">${isP1Turn ? turn.roundScore || 0 : 0}</td>
        <td class="mid label">${escapeHtml(t('score.round'))}</td>
        <td class="p2">${isP2Turn ? turn.roundScore || 0 : 0}</td>
      </tr>
      <tr class="picked-row">
        <td class="p1">${isP1Turn ? p1SelScore : 0}</td>
        <td class="mid label">${escapeHtml(t('score.selected'))}</td>
        <td class="p2">${isP2Turn ? p2SelScore : 0}</td>
      </tr>
    </tbody>
  `;
  panel.appendChild(table);
  renderPhoneScore(panel, state, store, { me: selectionScore, opp: oppSelScore }, offlineMark);
}

// Phones: my plaque and the other player's with the goal between them, then the points of this turn.
function renderPhoneScore(panel, state, store, picked, offlineMark) {
  const me = state.players.find((p) => p.id === store.myPlayerId) || state.players[0];
  const opp = state.players.find((p) => p !== me);
  const isMine = state.currentPlayerId === me.id;

  const plaque = (p, mine) => {
    const el = document.createElement('div');
    el.className = `plaque ${mine ? 'mine' : 'theirs'}${state.currentPlayerId === p.id ? ' current' : ''}`;
    const name = mine ? t('score.me') : localizedBotName(p.name);
    el.innerHTML = `<span class="plaque-text"><span class="plaque-name">${escapeHtml(name)}${offlineMark(p)}</span>`
      + `<b class="plaque-total">${p.totalScore}</b></span>`;
    const badge = scoreBadge(state, store, p);
    if (badge) el.appendChild(badge);
    return el;
  };
  const row = document.createElement('div');
  row.className = 'plaques phone-only';
  const goal = document.createElement('div');
  goal.className = 'plaques-goal';
  goal.innerHTML = `<span>${escapeHtml(t('score.goal'))}</span><b>${state.targetScore}</b>`;
  row.append(plaque(me, true), goal, plaque(opp, false));

  const sums = document.createElement('div');
  sums.className = `turn-sums phone-only${isMine ? '' : ' theirs'}`;
  const round = (state.turn && state.turn.roundScore) || 0;
  sums.innerHTML = `<span><i>${escapeHtml(t('score.round'))}</i><b>${round}</b></span>`
    + `<span><i>${escapeHtml(t('score.selected'))}</i><b>${isMine ? picked.me : picked.opp}</b></span>`;
  panel.append(row, sums);
}

// Short name for the tag under a selected die: "Игральная кость Лю" -> "Лю".
export function shortDieName(dt) {
  return localizedDieShortName(dt);
}

function tableSizeKey(rect) {
  return `${Math.round(rect.width)}x${Math.round(rect.height)}`;
}

// After a window resize: put the dice back on the table without a new roll. Selection and tags come
// from the store. A roll in progress is left alone: its last render measures the table itself.
export function relayoutDice(store) {
  const area = document.getElementById('dice-area');
  if (!store.state || store.rolling || !area._scatter) return;
  const rect = area.getBoundingClientRect();
  if (!rect.width || area._scatterArea === tableSizeKey(rect)) return;
  renderDice(store.state, store);
}

// Phones: the table grows when the browser's bar hides. The dice are laid out for the height with the bar,
// so they neither grow nor jump when it goes away. A much taller table (split screen closed) starts afresh.
const BROWSER_BAR_MAX = 120;
let steady = null;
function steadyHeight(rect) {
  if (!phoneScreen.matches || !rect.height) return rect.height;
  if (!steady || steady.w !== rect.width || rect.height < steady.h || rect.height - steady.h > BROWSER_BAR_MAX) {
    steady = { w: rect.width, h: rect.height };
  }
  return steady.h;
}

function renderDice(state, store) {
  const area = document.getElementById('dice-area');
  area.innerHTML = '';
  const turn = state.turn || {};
  const dice = turn.diceOnTable || [];
  const isMine = store.isMyTurn();
  const blocked = turn.isFarkle || turn.awaitingFirstRoll;
  area.parentElement.classList.toggle('farkle', !!turn.isFarkle && !store.rolling);

  if (turn.awaitingFirstRoll) {
    const hint = document.createElement('div');
    hint.className = 'turn-hint';
    if (isMine) hint.textContent = t('turn.first.mine');
    else hint.textContent = t('turn.first.opp', { name: nameOf(state, state.currentPlayerId) });
    area.appendChild(hint);
    return;
  }

  const diceTypeIds = turn.diceTypeIds || [];
  const targeting = isMine && store.badgeTargeting && !blocked && !store.rolling;
  const fx = store.badgeFx && store.badgeFx.until > Date.now() ? store.badgeFx : null;

  const areaRect = area.getBoundingClientRect();
  const areaW = areaRect.width || 300;
  const areaH = steadyHeight(areaRect) || 200;
  const size = tableDiceSize(areaW, areaH, dice.length);
  const dieSize = size.die;
  area.style.setProperty('--die-size', `${dieSize}px`); // dice.css scales the pips and the padding with it

  // Re-scatter on a new roll, or when the table changes size and the dice no longer fit it.
  const diceKey = dice.join(',');
  const areaKey = tableSizeKey(areaRect);
  const sameDice = area._scatter && area._scatterKey === diceKey;
  if (!sameDice || (area._scatterArea !== areaKey && !scatterFits(area._scatter, areaW, areaH, size))) {
    area._scatter = scatterPositions(dice.length, areaW, areaH, size);
  }
  area._scatterKey = diceKey;
  area._scatterArea = areaKey;
  const scatter = area._scatter;
  const showLabels = isMine && !store.rolling && !blocked && scatter.labelH > 0;
  preloadDiceArt(diceTypeIds);

  for (let i = 0; i < dice.length; i++) {
    const realV = dice[i];
    const displayV = store.rolling ? (1 + Math.floor(Math.random() * 6)) : realV;
    const selected = store.selection.has(i);
    const opponentSelected = !isMine && store.opponentSelection.has(i);
    const classes = [];
    if (selected) classes.push('selected');
    if (opponentSelected) classes.push('opponent-selected');
    if (!isMine || blocked || store.rolling) classes.push('disabled');
    if (store.rolling) classes.push('rolling');
    if (targeting) classes.push('badge-target');
    if (targeting && store.badgePicks.has(i)) classes.push('badge-picked');
    if (fx && fx.diceIndex === i) classes.push('badge-triggered');
    const typeId = diceTypeIds[i] || 'normal';
    const el = dieElement(displayV, classes, typeId);
    const diceType = DICE_TYPES_MAP[typeId];
    applyDieColor(el, (diceType && diceType.color) || DEFAULT_DICE_COLOR, !!(diceType && diceType.special));
    if (diceType) el.title = localizedDieName(diceType);
    el.dataset.idx = String(i);

    const s = scatter.positions[i];
    if (store.rolling) {
      el.style.left = `${areaW / 2 - dieSize / 2}px`;
      el.style.top = `${areaH / 2 - dieSize / 2}px`;
      el.style.animationDelay = `${i * 35}ms`;
    } else {
      el.style.left = `${s.x}px`;
      el.style.top = `${s.y}px`;
      el.style.transform = `rotate(${s.rot}deg)`;
    }

    if (targeting) {
      el.addEventListener('click', () => store.onBadgeTarget && store.onBadgeTarget(i));
    } else if (isMine && !blocked && !store.rolling) {
      const key = `table:${i}:${typeId}:${realV}`;
      let pressTimer = null;
      let suppressClick = false;
      let startX = 0;
      let startY = 0;
      const clearPress = () => {
        if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
      };
      el.addEventListener('click', (e) => {
        if (suppressClick) {
          suppressClick = false;
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        store.toggleSelection(i);
      });
      el.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (suppressClick) return;
        showInfoCard(el, state, store, typeId, state.currentPlayerId, key, realV);
      });
      el.addEventListener('touchstart', (e) => {
        suppressClick = false;
        const t = e.touches && e.touches[0];
        startX = t ? t.clientX : 0;
        startY = t ? t.clientY : 0;
        clearPress();
        pressTimer = setTimeout(() => {
          pressTimer = null;
          suppressClick = true;
          showInfoCard(el, state, store, typeId, state.currentPlayerId, key, realV);
        }, 450);
      }, { passive: true });
      el.addEventListener('touchmove', (e) => {
        if (!pressTimer) return;
        const t = e.touches && e.touches[0];
        if (t && (Math.abs(t.clientX - startX) > 10 || Math.abs(t.clientY - startY) > 10)) clearPress();
      }, { passive: true });
      el.addEventListener('touchend', clearPress, { passive: true });
      el.addEventListener('touchcancel', clearPress, { passive: true });
    } else if (!isMine && !store.rolling) {
      makeInspectable(el, state, store, typeId, state.currentPlayerId, `table:${i}:${typeId}:${realV}`);
    }
    area.appendChild(el);
    if (selected && showLabels) {
      area.appendChild(dieLabel(diceType || DICE_TYPES_MAP.normal, s, dieSize, scatter, areaW, {
        state,
        store,
        typeId,
        ownerId: state.currentPlayerId,
        key: `label:${i}:${typeId}:${realV}`,
        value: realV,
      }));
    }
  }
}

// Name tag under a die the player has selected, in the room the scatter reserved below it.
function dieLabel(dt, pos, dieSize, scatter, areaW, inspect) {
  const tag = document.createElement('div');
  tag.className = 'die-label' + (dt.special ? ' special' : '');
  tag.textContent = localizedDieShortName(dt);
  tag.title = t('die.inspect_title');
  tag.style.cursor = 'help';
  if (inspect) {
    tag.addEventListener('click', (e) => {
      e.stopPropagation();
      showInfoCard(tag, inspect.state, inspect.store, inspect.typeId, inspect.ownerId, inspect.key, inspect.value);
    });
  }
  const centre = pos.x + dieSize / 2;
  const half = scatter.labelW / 2;
  tag.style.maxWidth = `${scatter.labelW}px`;
  tag.style.left = `${Math.min(Math.max(centre, half), areaW - half)}px`;
  tag.style.top = `${pos.y + dieSize + MARKER_H}px`;
  tag.style.height = `${scatter.labelH}px`;
  // The tag is border-box with a 1px border: the text line is 2px shorter than the tag, or it sits low.
  tag.style.lineHeight = `${scatter.labelH - 2}px`;
  return tag;
}

function renderLockedTray(state, store) {
  const tray = document.getElementById('locked-tray');
  tray.innerHTML = '';
  const locked = (state.turn && state.turn.lockedDice) || [];
  const dice = (state.turn && state.turn.diceOnTable) || [];
  const isMine = store.isMyTurn();
  const oppIndices = !isMine ? [...store.opponentSelection] : [];
  const oppValues = oppIndices
    .map((i) => dice[i])
    .filter((v) => v !== undefined);

  if (locked.length === 0 && oppValues.length === 0) {
    tray.classList.add('empty');
    return;
  }
  tray.classList.remove('empty');
  const lockedTypeIds = (state.turn && state.turn.lockedDiceTypeIds) || [];
  const diceTypeIds = (state.turn && state.turn.diceTypeIds) || [];

  if (locked.length > 0) {
    const label = document.createElement('span');
    label.className = 'tray-label';
    label.textContent = t('locked.label');
    tray.appendChild(label);
    for (let i = 0; i < locked.length; i++) {
      const typeId = lockedTypeIds[i] || 'normal';
      const el = dieElement(locked[i], ['locked'], typeId);
      const dt = DICE_TYPES_MAP[typeId];
      applyDieColor(el, (dt && dt.color) || DEFAULT_DICE_COLOR, !!(dt && dt.special));
      makeInspectable(el, state, store, typeId, state.currentPlayerId, `locked:${i}:${typeId}`);
      tray.appendChild(el);
    }
  }

  if (oppValues.length > 0) {
    const sep = document.createElement('span');
    sep.className = 'tray-label tentative-label';
    sep.textContent = t('locked.tentative');
    tray.appendChild(sep);
    for (let j = 0; j < oppIndices.length; j++) {
      const v = dice[oppIndices[j]];
      if (v === undefined) continue;
      const typeId = diceTypeIds[oppIndices[j]] || 'normal';
      const el = dieElement(v, ['locked', 'tentative'], typeId);
      const dt2 = DICE_TYPES_MAP[typeId];
      applyDieColor(el, (dt2 && dt2.color) || DEFAULT_DICE_COLOR, !!(dt2 && dt2.special));
      makeInspectable(el, state, store, typeId, state.currentPlayerId, `tentative:${j}:${typeId}`);
      tray.appendChild(el);
    }
  }
}

function renderActions(state, store) {
  const panel = document.getElementById('actions-panel');
  const turn = state.turn || {};
  const isMine = store.isMyTurn();
  const selection = store.getSelectionArray();
  const selScore = computeSelectionScore(state, store);
  const hasValidSelection = selScore > 0;

  const rollBtn = panel.querySelector('[data-action="roll"]');
  const sndRoll = panel.querySelector('[data-action="score-and-roll"]');
  const sndBank = panel.querySelector('[data-action="score-and-bank"]');

  // Во время тряски (2с) и farkle-показа кнопки нельзя жать
  const blocked = turn.isFarkle || store.rolling;

  panel.classList.toggle('theirs', !isMine);
  rollBtn.disabled = !(isMine && turn.awaitingFirstRoll && !blocked);
  sndRoll.disabled = !(isMine && !turn.awaitingFirstRoll && hasValidSelection && !blocked);
  sndBank.disabled = !(isMine && !turn.awaitingFirstRoll && hasValidSelection && !blocked && (turn.roundScore + selScore) > 0);

  rollBtn.hidden = !turn.awaitingFirstRoll;
  sndRoll.hidden = turn.awaitingFirstRoll;
  sndBank.hidden = turn.awaitingFirstRoll;

  const surrenderBtn = panel.querySelector('[data-action="surrender"]');
  if (surrenderBtn) surrenderBtn.hidden = false;
}

function renderLog(state) {
  const log = document.getElementById('log-panel');
  if (log.classList.contains('collapsed')) return;
  const list = log.querySelector('.log-list') || (() => {
    const el = document.createElement('div');
    el.className = 'log-list';
    log.appendChild(el);
    return el;
  })();
  list.innerHTML = '';
  const history = (state.history || []).slice(-20).reverse();
  for (const h of history) {
    const row = document.createElement('div');
    row.className = 'log-row';
    row.textContent = formatHistory(h, state);
    list.appendChild(row);
  }
}

function renderFinished(state, store) {
  const text = document.getElementById('winner-text');
  const winner = state.players.find((p) => p.id === state.winnerId);
  if (winner) {
    const display = localizeBotFullName(winner);
    text.textContent = winner.id === store.myPlayerId
      ? t('finished.winner.you', { name: display })
      : t('finished.winner', { name: display });
  } else {
    text.textContent = t('finished.game_over');
  }

  const reveal = document.getElementById('bot-reveal');
  const bot = state.players.find((p) => p.isBot);
  if (reveal) {
    if (bot && bot.fullName) {
      reveal.hidden = false;
      document.getElementById('bot-reveal-name').textContent = localizeBotFullName(bot);
      document.getElementById('bot-reveal-desc').textContent = describeMood(bot.mood);
    } else {
      reveal.hidden = true;
    }
  }
  renderBadgesReveal(state);
}

function describeMood(mood) {
  if (!mood) return '';
  const key = 'mood.' + mood;
  const text = t(key);
  return text === key ? '' : text;
}

// Score a held set as the server will: badge combos for the current player, ×2 if doubling is armed.
function scoreForCurrent(state, values) {
  const player = state.players.find((p) => p.id === state.currentPlayerId);
  const r = player && player.badge ? scoreWithBadge(values, player.badge) : scoreSelection(values);
  if (!r.valid) return 0;
  return state.turn && state.turn.doubleArmed ? r.score * 2 : r.score;
}

function computeSelectionScore(state, store) {
  if (!store.isMyTurn()) return 0;
  const dice = (state.turn && state.turn.diceOnTable) || [];
  const sel = store.getSelectionArray();
  if (sel.length === 0) return 0;
  const values = sel.map((i) => dice[i]).filter((v) => v !== undefined);
  if (values.length !== sel.length) return 0;
  return scoreForCurrent(state, values);
}

function computeOpponentSelectionScore(state, store) {
  if (store.isMyTurn()) return 0;
  const dice = (state.turn && state.turn.diceOnTable) || [];
  const indices = [...store.opponentSelection];
  if (indices.length === 0) return 0;
  const values = indices.map((i) => dice[i]).filter((v) => v !== undefined);
  if (values.length !== indices.length) return 0;
  return scoreForCurrent(state, values);
}

export function showOverlay(text, kind = 'info', durationMs = 1800) {
  const overlay = document.getElementById('overlay');
  overlay.hidden = false;
  overlay.className = `overlay overlay-${kind}`;
  overlay.textContent = text;
  clearTimeout(showOverlay._t);
  showOverlay._t = setTimeout(() => {
    overlay.hidden = true;
  }, durationMs);
}

function localizeBotFullName(p) {
  if (!p) return '';
  if (!p.fullName) return localizedBotName(p.name || '');
  const first = p.name || '';
  const translated = localizedBotName(first);
  if (first && translated !== first && p.fullName.indexOf(first + ' ') === 0) {
    return translated + p.fullName.slice(first.length);
  }
  return p.fullName;
}

function nameOf(state, playerId) {
  const p = state.players.find((pl) => pl.id === playerId);
  return (p && localizedBotName(p.name)) || '?';
}

function formatHistory(h, state) {
  const ts = new Date(h.ts).toLocaleTimeString();
  const who = h.playerId ? nameOf(state, h.playerId) : '';
  switch (h.type) {
    case 'game_started': {
      const firstName = h.firstPlayerId ? nameOf(state, h.firstPlayerId) : null;
      return firstName
        ? t('history.game_started', { ts: ts, target: h.targetScore, first: firstName })
        : t('history.game_started_no_first', { ts: ts, target: h.targetScore });
    }
    case 'rolled': return t('history.rolled', { ts: ts, who: who, dice: h.dice.join(', ') });
    case 'held': return t('history.held', {
      ts: ts,
      who: who,
      dice: h.dice.join(', '),
      score: h.score,
      doubled: h.doubled ? ' (×2)' : '',
      round: h.roundScore,
    });
    case 'farkle': return h.rescued
      ? t('history.farkle_rescued', { ts: ts, who: who })
      : t('history.farkle', { ts: ts, who: who, lost: h.lostScore });
    case 'badge_chosen':
    case 'badge_activated':
    case 'badge_blocked': {
      const text = badgeHistoryText(h, (id) => nameOf(state, id));
      return text ? `[${ts}] ${text}` : `[${ts}] ${h.type}`;
    }
    case 'hot_dice': return t('history.hot_dice', { ts: ts, who: who });
    case 'banked': return t('history.banked', { ts: ts, who: who, score: h.score, total: h.total });
    case 'surrendered': return t('history.surrendered', { ts: ts, who: who });
    case 'won': return t('history.won', { ts: ts, who: who });
    case 'turn_passed': return t('history.turn_passed', { ts: ts, name: nameOf(state, h.toPlayerId) });
    case 'aborted': return t('history.aborted', { ts: ts, reason: h.reason });
    default: return `[${ts}] ${h.type}`;
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function showOnly(id) {
  // placeholder for early-load state
}
