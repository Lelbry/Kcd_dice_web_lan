#!/usr/bin/env node
// npm run dice-gallery — every die on every face at game sizes, drafts included. Local only: the page
// lives here and not in public/, so it never reaches the site. Reload the page after changing the manifest.
import { existsSync } from 'node:fs';
import express from 'express';
import { fileURLToPath } from 'node:url';
import { compileDiceArt, readManifest, renderModule } from './dice-art-core.js';
import { COMPARE_PAGE } from './dice-compare-page.js';

const PORT = Number(process.env.PORT) || 8092;
const publicDir = fileURLToPath(new URL('../public', import.meta.url));

function compile() {
  try {
    return compileDiceArt(readManifest(), { includeDrafts: true });
  } catch (err) {
    return { art: {}, errors: [String(err.message)], drafts: [] };
  }
}

const PAGE = `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Галерея костей</title>
<link rel="stylesheet" href="/styles/main.css"><link rel="stylesheet" href="/styles/dice.css">
<style>
  body { padding: 16px; overflow: auto; height: auto; }
  #bar { margin-bottom: 16px; }
  #bar label { margin-right: 20px; }
  #errors { color: #ff9c8a; white-space: pre-wrap; }
  .row { display: grid; grid-template-columns: 190px repeat(6, 84px) 200px; align-items: center; padding: 8px 0; border-top: 1px solid rgba(255,255,255,0.12); }
  .row small { display: block; opacity: 0.65; }
  .small { display: flex; flex-wrap: wrap; }
  .small .die { margin: 0 6px 6px 0; opacity: 1; filter: none; }
</style></head><body>
<div id="bar">
  <label><a href="/compare" style="color:#e6c477">Сравнение с игрой</a></label>
  <label><input type="checkbox" id="only"> только с артом</label>
  <label>яркость <input type="range" id="bright" min="0" max="100"></label>
</div>
<pre id="errors"></pre><div id="list"></div>
<script type="module">
import { DICE_TYPES } from '/js/engine/dice-types.js';
import { DICE_ART } from '/js/dice-art.js';
import { dieElement, applyDieColor } from '/js/ui.js';
const info = await (await fetch('/gallery.json')).json();
document.getElementById('errors').textContent = info.errors.join('\\n');
const only = document.getElementById('only');
const bright = document.getElementById('bright');
bright.value = localStorage.getItem('kcd2_dice_brightness') || 50;
function die(dt, v, classes) {
  const el = dieElement(v, classes, dt.id);
  applyDieColor(el, dt.color, dt.special);
  return el;
}
function draw() {
  const list = document.getElementById('list');
  list.innerHTML = '';
  for (const dt of DICE_TYPES) {
    if (only.checked && !DICE_ART[dt.id]) continue;
    const row = document.createElement('div');
    row.className = 'row';
    row.dataset.id = dt.id;
    const name = document.createElement('div');
    name.textContent = dt.name;
    const sub = document.createElement('small');
    const state = !DICE_ART[dt.id] ? 'старый вид' : info.drafts.indexOf(dt.id) !== -1 ? 'черновик' : 'готово';
    sub.textContent = dt.id + ' · ' + state;
    name.appendChild(sub);
    row.appendChild(name);
    const small = document.createElement('div');
    small.className = 'small';
    for (let v = 1; v <= 6; v++) {
      row.appendChild(die(dt, v, []));
      small.appendChild(die(dt, v, ['locked']));
    }
    row.appendChild(small);
    list.appendChild(row);
  }
}
only.onchange = draw;
bright.oninput = () => { localStorage.setItem('kcd2_dice_brightness', bright.value); draw(); };
draw();
</script></body></html>`;

const app = express();
app.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
app.get('/', (_req, res) => res.type('html').send(PAGE));
app.get('/compare', (_req, res) => res.type('html').send(COMPARE_PAGE));
// Our look before the textures, kept only on the author's disk.
const BEFORE = fileURLToPath(new URL('../materials/2026-12-29-before-textures/DICE_ART_MANIFEST.json', import.meta.url));
app.get('/before.json', (_req, res) => res.json(existsSync(BEFORE) ? compileDiceArt(readManifest(BEFORE), { includeDrafts: true }).art : {}));
app.get('/js/dice-art.js', (_req, res) => res.type('text/javascript').send(renderModule(compile().art)));
app.get('/gallery.json', (_req, res) => {
  const { errors, drafts } = compile();
  const icons = {};
  try {
    for (const [id, die] of Object.entries(readManifest().dice)) icons[id] = die.icon;
  } catch { /* compile() has already reported the broken manifest */ }
  res.json({ errors, drafts, icons });
});
app.use(express.static(publicDir, { cacheControl: false }));
app.listen(PORT, '127.0.0.1', () => console.log(`Галерея костей: http://localhost:${PORT}`));
