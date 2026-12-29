// Page /compare of the local gallery: the game's icon, our look and the old one side by side.
// /compare?view=now leaves the old look out.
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
  .now { max-width: 1000px; }
  .now .r { grid-template-columns: 1fr 84px 140px; }
  @media (max-width: 1100px) {
    body:not(.now) #list { grid-template-columns: 1fr; }
    body:not(.now) .head + .head { display: none; }
  }
  @media (max-width: 820px) {
    #list { grid-template-columns: 1fr; }
    .head + .head { display: none; }
  }
  @media (max-width: 560px) {
    body { padding: 12px; }
    .r { grid-template-columns: 1fr 58px 98px 98px; column-gap: 6px; font-size: 12px; }
    .now .r { grid-template-columns: 1fr 58px 98px; }
    .head { font-size: 11px; }
    .icon { width: 54px; height: 54px; }
    .pair .die { width: 44px; height: 44px; padding: 5px; margin-right: 5px; border-radius: 7px; }
    .pair .pip { width: 8px; height: 8px; }
  }
</style></head><body>
<h1>Кости: как в игре и как у нас</h1>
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
const showOld = new URLSearchParams(location.search).get('view') !== 'now';
if (!showOld) document.body.classList.add('now');
const list = document.getElementById('list');
// One heading per column of the table; a narrow screen has one column and hides the second.
for (let i = 0; i < 2; i++) {
  const head = el('div', 'r head');
  for (const text of ['Кость', 'В игре', 'У нас'].concat(showOld ? ['Было раньше'] : [])) head.appendChild(el('div', '', text));
  list.appendChild(head);
}
for (const dt of DICE_TYPES) {
  if (!ICONS[icons[dt.id]]) continue;
  const row = el('div', 'r');
  row.dataset.id = dt.id;
  row.appendChild(el('div', 'name', dt.name));
  const img = el('img', 'icon');
  img.referrerPolicy = 'no-referrer';
  img.alt = 'Иконка из игры';
  img.src = ICONS[icons[dt.id]];
  row.appendChild(img);
  const face = Math.min(...Object.keys(dt.faceGlyphs || { 1: 1 }).map(Number));
  row.appendChild(pair(dt, face));
  if (showOld) {
    // Without its art entry a die is drawn the old way.
    const art = DICE_ART[dt.id];
    delete DICE_ART[dt.id];
    row.appendChild(pair(dt, face));
    if (art) DICE_ART[dt.id] = art;
  }
  list.appendChild(row);
}
// The exporter needs to know when everything is drawn and how tall the page is.
await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
document.documentElement.dataset.height = document.documentElement.scrollHeight;
</script></body></html>`;
