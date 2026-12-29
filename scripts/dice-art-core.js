// Turns docs/DICE_ART_MANIFEST.json into public/js/dice-art.js: checks every entry and its sprites,
// then emits CSS variables that the shared .has-art rules in dice.css read.
// Manifest format: docs/DICE_ART.md.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { DICE_TYPES_MAP } from '../server/engine/dice-types.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const MANIFEST_PATH = join(ROOT, 'docs', 'DICE_ART_MANIFEST.json');
export const SPRITE_DIR = join(ROOT, 'public', 'img', 'dice');
export const OUTPUT_PATH = join(ROOT, 'public', 'js', 'dice-art.js');

export const SPRITE_SIZE = 160;
// Some Russian networks stall a connection after ~16 KB (see gzip-static.js); leave room for headers.
export const MAX_SPRITE_BYTES = 14 * 1024;

const FILE_RE = /^[a-z0-9][a-z0-9_-]*\.(webp|png)$/;
const COLOR_RE = /^(#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})|rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*(,\s*[\d.]+\s*)?\))$/i;
// Only gradients Chrome 74 understands; no url() so that every image goes through the sprite checks.
const GRADIENT_RE = /^(linear|radial|conic)-gradient\([^;{}]*\)$/;
const MODERN_CSS_RE = /url\(|color-mix|oklch|oklab|lab\(|lch\(|hwb\(|color\(/i;

const PIP_STYLES = ['flat', 'carved', 'inlay', 'ringed'];
const KEYS = {
  die: ['status', 'background', 'frame', 'pips', 'watermark', 'faces', 'icon', 'notes'],
  background: ['texture', 'css'],
  frame: ['color', 'glow', 'outerGlow', 'radius'],
  pips: ['style', 'fill', 'ring', 'ringWidth', 'size'],
  watermark: ['image', 'size', 'opacity'],
  face: ['image', 'size', 'halo'],
};

/** Width, height and alpha from a PNG or WebP header; null when it is neither. */
export function imageInfo(buf) {
  if (buf.length > 33 && buf.readUInt32BE(0) === 0x89504e47) {
    const colorType = buf[25];
    const alpha = colorType === 4 || colorType === 6 || buf.includes('tRNS');
    return { type: 'png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), alpha };
  }
  if (buf.length > 30 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
    const chunk = buf.toString('latin1', 12, 16);
    if (chunk === 'VP8X') {
      return { type: 'webp', width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1, alpha: (buf[20] & 0x10) !== 0 };
    }
    if (chunk === 'VP8L') {
      const bits = buf.readUInt32LE(21);
      return { type: 'webp', width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, alpha: ((bits >>> 28) & 1) === 1 };
    }
    if (chunk === 'VP8 ') {
      return { type: 'webp', width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff, alpha: false };
    }
  }
  return null;
}

function isObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function compileDie(id, die, spriteDir) {
  const errors = [];
  const fail = (msg) => { errors.push(`${id}: ${msg}`); };

  function section(value, name, keys) {
    if (value === undefined) return {};
    if (!isObject(value)) { fail(`${name} must be an object`); return {}; }
    for (const k of Object.keys(value)) if (!keys.includes(k)) fail(`unknown field ${name}.${k}`);
    return value;
  }

  function color(value, name) {
    if (typeof value === 'string' && COLOR_RE.test(value)) return value;
    fail(`${name} must be #hex or rgba(r,g,b,a), got ${JSON.stringify(value)}`);
    return 'transparent';
  }

  function number(value, name, min, max, fallback) {
    if (value === undefined) return fallback;
    if (typeof value === 'number' && value >= min && value <= max) return value;
    fail(`${name} must be a number from ${min} to ${max}, got ${JSON.stringify(value)}`);
    return fallback;
  }

  // Sprite URLs carry a hash of the file, so they can be cached forever and a new drawing shows at once.
  function sprite(name, field, needsAlpha) {
    if (typeof name !== 'string' || !FILE_RE.test(name)) {
      fail(`${field} must be a file name like ${id}-f1.webp, got ${JSON.stringify(name)}`);
      return '';
    }
    const file = join(spriteDir, name);
    if (!existsSync(file)) { fail(`${field}: public/img/dice/${name} does not exist`); return ''; }
    const buf = readFileSync(file);
    const info = imageInfo(buf);
    if (!info || !name.endsWith(`.${info.type}`)) { fail(`${field}: ${name} is not a valid file of its type`); return ''; }
    if (info.width !== SPRITE_SIZE || info.height !== SPRITE_SIZE) {
      fail(`${field}: ${name} is ${info.width}x${info.height}, need ${SPRITE_SIZE}x${SPRITE_SIZE}`);
    }
    if (buf.length > MAX_SPRITE_BYTES) {
      fail(`${field}: ${name} is ${(buf.length / 1024).toFixed(1)} KB, the limit is ${MAX_SPRITE_BYTES / 1024} KB`);
    }
    if (needsAlpha && !info.alpha) fail(`${field}: ${name} has no transparency`);
    return `/img/dice/${name}?v=${createHash('sha1').update(buf).digest('hex').slice(0, 8)}`;
  }

  if (!isObject(die)) return { errors: [`${id}: entry must be an object`], art: null };
  if (!DICE_TYPES_MAP[id]) fail('no such die in dice-types.js');
  section(die, 'die', KEYS.die);

  const vars = {};
  const images = [];
  const useImage = (url) => { if (url && !images.includes(url)) images.push(url); return url; };

  const bg = section(die.background, 'background', KEYS.background);
  const layers = [];
  if (bg.texture !== undefined) layers.push(`url("${useImage(sprite(bg.texture, 'background.texture', false))}")`);
  if (bg.css !== undefined) {
    if (typeof bg.css !== 'string' || !GRADIENT_RE.test(bg.css) || MODERN_CSS_RE.test(bg.css)) {
      fail('background.css must be a CSS gradient that Chrome 74 supports, without url()');
    } else layers.push(bg.css);
  }
  if (layers.length) vars['--art-bg'] = layers.join(', ');

  const frame = section(die.frame, 'frame', KEYS.frame);
  if (frame.color !== undefined) vars['--art-edge'] = color(frame.color, 'frame.color');
  if (frame.glow !== undefined) vars['--art-glow'] = color(frame.glow, 'frame.glow');
  if (frame.outerGlow !== undefined) vars['--art-glow-outer'] = color(frame.outerGlow, 'frame.outerGlow');

  // Corners of a worn, rounded die; without it every die has the same 12px corners of dice.css.
  if (frame.radius !== undefined) vars['border-radius'] = `${number(frame.radius, 'frame.radius', 5, 45, 17)}%`;

  const pips = section(die.pips, 'pips', KEYS.pips);
  const pipStyle = pips.style === undefined ? 'flat' : pips.style;
  if (!PIP_STYLES.includes(pipStyle)) fail(`pips.style must be one of ${PIP_STYLES.join(', ')}`);
  if (pips.fill !== undefined) {
    const fill = Array.isArray(pips.fill) ? pips.fill : [pips.fill, pips.fill];
    if (fill.length !== 2) fail('pips.fill must be a color or [light, dark]');
    vars['--art-pip-hi'] = color(fill[0], 'pips.fill');
    vars['--art-pip-lo'] = color(fill[1], 'pips.fill');
  }
  if (pips.ring !== undefined) {
    vars['--art-pip-ring'] = color(pips.ring, 'pips.ring');
    vars['--art-pip-ring-w'] = `${number(pips.ringWidth, 'pips.ringWidth', 0.5, 3, 1.5)}px`;
  } else if (pips.ringWidth !== undefined) fail('pips.ringWidth needs pips.ring');

  if (pips.size !== undefined) vars['--art-pip-scale'] = String(number(pips.size, 'pips.size', 50, 150, 100) / 100);

  if (die.watermark !== undefined) {
    const mark = section(die.watermark, 'watermark', KEYS.watermark);
    vars['--art-mark'] = `url("${useImage(sprite(mark.image, 'watermark.image', true))}")`;
    vars['--art-mark-size'] = `${number(mark.size, 'watermark.size', 10, 100, 78)}%`;
    vars['--art-mark-opacity'] = String(number(mark.opacity, 'watermark.opacity', 0.02, 1, 0.22));
  }

  const faces = {};
  for (const [n, raw] of Object.entries(section(die.faces, 'faces', ['1', '2', '3', '4', '5', '6']))) {
    const face = section(raw, `faces.${n}`, KEYS.face);
    const out = { src: useImage(sprite(face.image, `faces.${n}.image`, true)), size: number(face.size, `faces.${n}.size`, 20, 140, 84) };
    if (face.halo !== undefined) out.halo = color(face.halo, `faces.${n}.halo`);
    faces[n] = out;
  }

  const art = { pips: pipStyle, vars, faces, images };
  if (vars['--art-mark']) art.mark = true;
  return { errors, art };
}

/**
 * Compile the manifest. Entries with status "ready" go to players; "draft" ones only show in the gallery
 * (includeDrafts), where a broken entry is reported and skipped.
 */
export function compileDiceArt(manifest, { spriteDir = SPRITE_DIR, includeDrafts = false } = {}) {
  const art = {};
  const errors = [];
  const drafts = [];
  if (!isObject(manifest) || manifest.version !== 1 || !isObject(manifest.dice)) {
    return { art, errors: ['manifest must be { "version": 1, "dice": { … } }'], drafts };
  }
  for (const [id, die] of Object.entries(manifest.dice)) {
    const status = die && die.status;
    if (status !== 'ready' && status !== 'draft') {
      errors.push(`${id}: status must be "ready" or "draft"`);
      continue;
    }
    if (status === 'draft') {
      drafts.push(id);
      if (!includeDrafts) continue;
    }
    const res = compileDie(id, die, spriteDir);
    errors.push(...res.errors);
    if (!res.errors.length) art[id] = res.art;
  }
  return { art, errors, drafts };
}

export function readManifest(path = MANIFEST_PATH) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function renderModule(art) {
  const lines = Object.entries(art).map(([id, a]) => `  ${JSON.stringify(id)}: ${JSON.stringify(a)},\n`);
  return '// Generated from docs/DICE_ART_MANIFEST.json by `npm run dice-art`. Do not edit by hand.\n' +
    `export const DICE_ART = {\n${lines.join('')}};\n`;
}
