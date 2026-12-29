// docs/DICE_ART_MANIFEST.json -> public/js/dice-art.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  compileDiceArt, imageInfo, readManifest, renderModule, MAX_SPRITE_BYTES, OUTPUT_PATH,
} from '../scripts/dice-art-core.js';
import { DICE_TYPES } from '../server/engine/dice-types.js';

function webp(width, height, { alpha = true, bytes = 64 } = {}) {
  const buf = Buffer.alloc(bytes);
  buf.write('RIFF', 0, 'latin1');
  buf.write('WEBPVP8X', 8, 'latin1');
  buf[20] = alpha ? 0x10 : 0;
  buf.writeUIntLE(width - 1, 24, 3);
  buf.writeUIntLE(height - 1, 27, 3);
  return buf;
}

function withSprites(files, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'dice-art-'));
  try {
    for (const [name, buf] of Object.entries(files)) writeFileSync(join(dir, name), buf);
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true });
  }
}

const one = (die) => ({ version: 1, dice: { pie: { status: 'ready', ...die } } });

test('the committed manifest is valid and public/js/dice-art.js is up to date with it', () => {
  const { art, errors } = compileDiceArt(readManifest());
  assert.deepEqual(errors, []);
  const actual = readFileSync(OUTPUT_PATH, 'utf8').replace(/\r\n/g, '\n');
  assert.equal(actual, renderModule(art), 'run `npm run dice-art`');
});

test('the two Italian gift dice keep their look', () => {
  const { art } = compileDiceArt(readManifest());
  const hash = (id) => createHash('sha1').update(JSON.stringify(art[id])).digest('hex').slice(0, 12);
  assert.equal(hash('italia_sunny_edition'), 'd8a6a83354a1');
  assert.equal(hash('italia_tricolore'), '4b660cbb4025');
});

test('every die has a manifest entry', () => {
  const manifest = readManifest();
  assert.deepEqual(Object.keys(manifest.dice).sort(), DICE_TYPES.map((d) => d.id).sort());
});

test('a full entry becomes CSS variables, faces and a preload list', () => {
  withSprites({ 't.webp': webp(160, 160, { alpha: false }), 'm.webp': webp(160, 160), 'f.webp': webp(160, 160) }, (spriteDir) => {
    const { art, errors } = compileDiceArt(one({
      background: { texture: 't.webp', css: 'linear-gradient(#fff, #000)' },
      frame: { color: '#123456', glow: 'rgba(1,2,3,0.5)', radius: 30 },
      pips: { style: 'carved', fill: '#222222', ring: '#ffffff', ringWidth: 2 },
      watermark: { image: 'm.webp', opacity: 0.3 },
      faces: { 1: { image: 'f.webp', size: 92 }, 6: { image: 'f.webp' } },
    }), { spriteDir });
    assert.deepEqual(errors, []);
    assert.match(art.pie.vars['--art-bg'], /^url\("\/img\/dice\/t\.webp\?v=[0-9a-f]{8}"\), linear-gradient\(#fff, #000\)$/);
    assert.equal(art.pie.vars['--art-edge'], '#123456');
    assert.equal(art.pie.vars['border-radius'], '30%');
    assert.equal(art.pie.vars['--art-pip-ring-w'], '2px');
    assert.equal(art.pie.mark, true);
    assert.equal(art.pie.faces[1].size, 92);
    assert.equal(art.pie.images.length, 3, 'the sprite shared by two faces loads once');
  });
});

test('drafts stay out of the game but show in the gallery', () => {
  const manifest = { version: 1, dice: { pie: { status: 'draft', frame: { color: '#123456' } } } };
  assert.deepEqual(compileDiceArt(manifest).art, {});
  assert.ok(compileDiceArt(manifest, { includeDrafts: true }).art.pie);
});

test('bad sprites and fields are rejected with a reason', () => {
  const files = {
    'big.webp': webp(160, 160, { bytes: MAX_SPRITE_BYTES + 1 }),
    'wide.webp': webp(320, 160),
    'opaque.webp': webp(160, 160, { alpha: false }),
    'fake.webp': Buffer.from('<html>not an image, just a saved error page</html>'),
  };
  withSprites(files, (spriteDir) => {
    const cases = [
      [{ faces: { 1: { image: 'none.webp' } } }, /does not exist/],
      [{ faces: { 1: { image: 'big.webp' } } }, /limit is/],
      [{ faces: { 1: { image: 'wide.webp' } } }, /320x160/],
      [{ faces: { 1: { image: 'opaque.webp' } } }, /no transparency/],
      [{ faces: { 1: { image: 'fake.webp' } } }, /not a valid file/],
      [{ faces: { 1: { image: '../x.webp' } } }, /file name/],
      [{ faces: { 7: { image: 'big.webp' } } }, /unknown field faces\.7/],
      [{ background: { css: 'url(http://x)' } }, /gradient/],
      [{ background: { css: 'linear-gradient(oklch(0.5 0.1 20), #000)' } }, /gradient/],
      [{ frame: { color: 'red' } }, /frame\.color/],
      [{ pips: { style: 'emoji' } }, /pips\.style/],
      [{ watermark: { image: 'wide.webp', opacity: 5 } }, /opacity/],
      [{ glyph: 'pie' }, /unknown field die\.glyph/],
    ];
    for (const [die, re] of cases) {
      const { art, errors } = compileDiceArt(one(die), { spriteDir });
      assert.match(errors.join('\n'), re);
      assert.equal(art.pie, undefined);
    }
  });
  assert.match(compileDiceArt({ version: 1, dice: { nope: { status: 'ready' } } }).errors[0], /no such die/);
});

test('image headers: PNG and all three WebP kinds', () => {
  assert.deepEqual(imageInfo(readFileSync('public/img/dice/prancing-horse.png')), { type: 'png', width: 160, height: 160, alpha: true });
  assert.deepEqual(imageInfo(webp(160, 120)), { type: 'webp', width: 160, height: 120, alpha: true });
  const lossless = Buffer.alloc(40);
  lossless.write('RIFF', 0, 'latin1');
  lossless.write('WEBPVP8L', 8, 'latin1');
  lossless.writeUInt32LE(((1 << 28) | (159 << 14) | 159) >>> 0, 21);
  assert.deepEqual(imageInfo(lossless), { type: 'webp', width: 160, height: 160, alpha: true });
  const lossy = Buffer.alloc(40);
  lossy.write('RIFF', 0, 'latin1');
  lossy.write('WEBPVP8 ', 8, 'latin1');
  lossy.writeUInt16LE(160, 26);
  lossy.writeUInt16LE(160, 28);
  assert.deepEqual(imageInfo(lossy), { type: 'webp', width: 160, height: 160, alpha: false });
});

test('dice-art.js stays under 16 KB gzipped with every die fully drawn', () => {
  const art = {};
  DICE_TYPES.forEach((dt, i) => {
    const h = (n) => ((i + 1) * 2654435761 * n % 4294967296).toString(16).padStart(8, '0');
    const src = (part, n) => `/img/dice/${dt.id}-${part}.webp?v=${h(n)}`;
    const c = (n) => `#${h(n).slice(0, 6)}`;
    art[dt.id] = {
      pips: 'carved', mark: true,
      vars: {
        '--art-bg': `url("${src('texture', 1)}"), linear-gradient(45deg, ${c(2)}, ${c(3)})`,
        '--art-edge': c(4), '--art-glow': c(5), '--art-glow-outer': c(6), '--art-pip-hi': c(7), '--art-pip-lo': c(8),
        '--art-pip-ring': c(9), '--art-pip-ring-w': '1.5px',
        '--art-mark': `url("${src('mark', 10)}")`, '--art-mark-size': '78%', '--art-mark-opacity': '0.22',
      },
      faces: { 1: { src: src('f1', 11), size: 84, halo: c(12) }, 6: { src: src('f6', 13), size: 84 } },
      images: [src('texture', 1), src('mark', 10), src('f1', 11), src('f6', 13)],
    };
  });
  const size = gzipSync(renderModule(art), { level: 9 }).length;
  assert.ok(size < 16 * 1024, `${size} bytes`);
});
