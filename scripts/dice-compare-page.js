// Page /compare of the local gallery: the game's icon, the look before the redesign and ours side by side.
// /compare?view=stages puts our look before the textures in place of the old one (from materials/, if it is there),
// /compare?view=now is a gallery of cards: the game and ours only.
// Icons load from the wiki and are not stored here: the repository is public and the art is not ours.
const WIKI = 'https://static.wikia.nocookie.net/kingdom-come-deliverance/images/';
const ICONS = {
  Die_a: '2/2b', Die_b: '1/1a', Die_c: '1/1a', Die_d: '0/0f', Die_e: 'c/cf', Die_f: '8/85', Die_g: '4/42', Die_h: 'a/aa',
  Die_i: '1/13', Die_j: '8/8b', Die_k: '4/4a', Die_l: '9/9b', Die_m: 'e/ec', Die_o: 'f/f0', Die_p: '9/99', Die_q: '9/95',
  Die_r: '9/9d', Die_q_devil: 'b/b1', Die_kcd: '1/15', DieSkull: 'c/ca', DieTeeth_a: 'c/cf', DieTeeth_b: 'a/aa',
  DieTeeth_c: '7/75', ProblemovejParchant_pearlDice: '5/5d',
};
const iconUrls = Object.fromEntries(Object.entries(ICONS).map(([k, dir]) => [k, `${WIKI}${dir}/${k}_icon.png`]));

export const COMPARE_PAGE = `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Сравнение костей с игрой</title>
<link rel="stylesheet" href="/styles/main.css"><link rel="stylesheet" href="/styles/dice.css">
<style>
  html, body { height: auto; overflow: auto; }
  body { padding: 28px; max-width: 1240px; margin: 0 auto; background: #20150b; }
  h1 { font-size: 26px; margin: 0 0 18px; text-align: center; }
  #list { display: grid; grid-template-columns: 1fr 1fr; column-gap: 48px; }
  .r { display: grid; grid-template-columns: 1fr 84px 140px 140px; column-gap: 14px; align-items: center; padding: 9px 0; border-top: 1px solid rgba(255,255,255,0.14); }
  .head { font-weight: 700; font-size: 14px; border-top: 0; color: #e6c477; }
  .icon { display: block; width: 76px; height: 76px; object-fit: contain; }
  .pair { display: flex; }
  .pair .die { margin-right: 10px; cursor: default; width: 60px; height: 60px; padding: 8px; flex: none; }
  /* The old look of dice the game no longer draws this way */
  .old[data-type="pie"] { color: #f2c27a; }
  .old[data-type="pearl"] {
    background:
      radial-gradient(circle at 30% 25%, rgba(255,255,255,0.85), transparent 45%),
      conic-gradient(from 200deg, #f6e7ff, #dff6ff, #fff2dc, #f0dcff, #f6e7ff);
  }
  .old[data-type="pearl"] .pip { background: radial-gradient(circle at 30% 30%, #8a7aa0, #3e3350); }
  .old[data-type="pearl"] .glyph-pearl { color: #b8a8d8; }
  .old[data-type="st_stefan"] .glyph-cross-halo, .old[data-type="holy_trinity"] .glyph-trinity { color: #8a6a10; }
  .old[data-type="antioch"] .glyph-cross { color: #7a2a00; }
  .old[data-type="devil_head"] { box-shadow: inset 0 -3px 0 rgba(0,0,0,0.3), 0 4px 6px rgba(0,0,0,0.45), 0 0 10px 2px #d01818; border-color: #8a1010; }
  .old[data-type="devil_head"] .glyph-devil { color: #c81e1e; --glyph-cut: #ffcc33; }
  .old[data-type="kingdom_heaven"] { box-shadow: inset 0 2px 0 rgba(255,255,255,0.5), 0 4px 6px rgba(0,0,0,0.35), 0 0 10px 2px #8fc2ff; }
  .old[data-type="kingdom_heaven"] .glyph-sun { color: #8a6a10; }
  /* The gallery of cards */
  body.now { max-width: none; padding: 44px 40px 36px; background: radial-gradient(ellipse at 50% 0, #4a321d, #24170c 55%, #150d06); }
  .now h1 { font: 700 40px/1.2 Georgia, 'Times New Roman', serif; color: #f1dca0; margin-bottom: 6px; }
  .sub { text-align: center; color: #cdb58a; font-size: 16px; margin-bottom: 30px; }
  .foot { text-align: center; color: #93805f; font-size: 12px; margin-top: 26px; }
  .now #list { grid-template-columns: repeat(auto-fill, minmax(244px, 1fr)); gap: 16px; }
  .card { background: linear-gradient(180deg, rgba(255,226,170,0.09), rgba(255,226,170,0.03)); border: 1px solid rgba(217,179,90,0.28); border-radius: 12px; padding: 18px 12px 14px; text-align: center; }
  .faces { display: flex; justify-content: center; align-items: center; height: 100px; }
  .faces > div { width: 50%; display: flex; justify-content: center; }
  .card .icon { width: 98px; height: 98px; }
  .card .die { zoom: 1.2; cursor: default; }
  .cap { display: flex; font-size: 12px; color: #a8936c; margin: 8px 0 10px; }
  .cap span { width: 50%; }
  .card .name { font: 700 16px/1.25 Georgia, 'Times New Roman', serif; color: #f3e6c8; min-height: 40px; display: flex; align-items: center; justify-content: center; }
  @media (max-width: 1100px) {
    body:not(.now) #list { grid-template-columns: 1fr; }
    .head + .head { display: none; }
  }
  @media (max-width: 560px) {
    body { padding: 12px; }
    .r { grid-template-columns: 1fr 58px 98px 98px; column-gap: 6px; font-size: 12px; }
    body.now { padding: 24px 12px; }
    .now h1 { font-size: 28px; }
    .head { font-size: 11px; }
    .icon { width: 54px; height: 54px; }
    .pair .die { width: 44px; height: 44px; padding: 5px; margin-right: 5px; border-radius: 7px; }
    .pair .pip { width: 8px; height: 8px; }
  }
</style></head><body>
<h1>Кости: в игре, до и после</h1>
<div id="list"></div>
<script type="module">
import { DICE_TYPES } from '/js/engine/dice-types.js';
import { DICE_ART } from '/js/dice-art.js';
import { dieElement, applyDieColor } from '/js/ui.js';
const ICONS = ${JSON.stringify(iconUrls)};
const { icons } = await (await fetch('/gallery.json')).json();
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
function pair(dt, face) {
  const dice = el('div', 'pair');
  for (const v of [face, 5]) {
    const die = dieElement(v, DICE_ART[dt.id] ? [] : ['old'], dt.id);
    applyDieColor(die, dt.color, dt.special);
    dice.appendChild(die);
  }
  return dice;
}
const VIEW = new URLSearchParams(location.search).get('view');
const before = VIEW === 'stages' ? await (await fetch('/before.json')).json() : null;
const list = document.getElementById('list');
function icon(dt) {
  const img = el('img', 'icon');
  img.referrerPolicy = 'no-referrer';
  img.alt = 'Иконка из игры';
  img.src = ICONS[icons[dt.id]];
  return img;
}
// A symbol face when the die has one: Hugo's skull is on the two.
function symbolFace(dt) {
  const faces = Object.keys((DICE_ART[dt.id] || { faces: {} }).faces).map(Number);
  return faces.length ? Math.min(...faces) : 0;
}
// Draw with another art entry; without one a die is drawn the old way.
function withArt(id, other, draw) {
  const art = DICE_ART[id];
  if (other) DICE_ART[id] = other; else delete DICE_ART[id];
  const res = draw();
  if (art) DICE_ART[id] = art; else delete DICE_ART[id];
  return res;
}
function card(dt) {
  const box = el('div', 'card');
  const faces = el('div', 'faces');
  const game = el('div'), ours = el('div'), cap = el('div', 'cap');
  game.appendChild(icon(dt));
  const die = dieElement(symbolFace(dt) || 5, [], dt.id);
  applyDieColor(die, dt.color, dt.special);
  ours.appendChild(die);
  faces.appendChild(game); faces.appendChild(ours);
  cap.appendChild(el('span', '', 'в игре')); cap.appendChild(el('span', '', 'у нас'));
  box.appendChild(faces); box.appendChild(cap); box.appendChild(el('div', 'name', dt.name));
  return box;
}
function row(dt) {
  const r = el('div', 'r');
  r.dataset.id = dt.id;
  r.appendChild(el('div', 'name', dt.name));
  r.appendChild(icon(dt));
  const face = symbolFace(dt) || (before ? 1 : Math.min(...Object.keys(dt.faceGlyphs || { 1: 1 }).map(Number)));
  r.appendChild(withArt(dt.id, before && before[dt.id], () => pair(dt, face)));
  r.appendChild(pair(dt, face));
  return r;
}
const dice = DICE_TYPES.filter((dt) => ICONS[icons[dt.id]]);
if (VIEW === 'now') {
  document.body.classList.add('now');
  document.querySelector('h1').textContent = 'Кости Kingdom Come: Deliverance II';
  document.body.insertBefore(el('div', 'sub', 'Как они выглядят в игре и как у нас'), list);
  document.body.appendChild(el('div', 'foot', 'Иконки «в игре»: Kingdom Come: Deliverance II, Warhorse Studios'));
  for (const dt of dice) list.appendChild(card(dt));
} else {
  // One heading per column of the table; a narrow screen has one column and hides the second.
  for (let i = 0; i < 2; i++) {
    const head = el('div', 'r head');
    for (const text of ['Кость', 'В игре'].concat(before ? ['До Antigravity', 'Сейчас'] : ['Было', 'Стало'])) head.appendChild(el('div', '', text));
    list.appendChild(head);
  }
  for (const dt of dice) list.appendChild(row(dt));
}
// The exporter needs to know when everything is drawn and how tall the page is.
await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
document.documentElement.dataset.height = document.documentElement.scrollHeight;
</script></body></html>`;
