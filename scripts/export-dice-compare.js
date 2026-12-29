#!/usr/bin/env node
// npm run dice-compare — save the /compare page to materials/ as .png and .html, three times:
// dice-compare has the old look too, dice-stages the look before the textures, dice-game-vs-ours is a clean
// gallery of the game and ours.
// The HTML has its styles and pictures inside, so it opens anywhere, offline too.
import { spawn, execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(ROOT, 'materials');
const PORT = 8097;
const PAGES = [
  { name: 'dice-compare', path: '/compare', width: 1240 },
  { name: 'dice-stages', path: '/compare?view=stages', width: 1240 },
  { name: 'dice-game-vs-ours', path: '/compare?view=now', width: 1400 },
];

const browser = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => p && existsSync(p));
if (!browser) throw new Error('Не найден Chrome или Edge, укажите путь в CHROME_PATH');

async function dataUri(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const type = (res.headers.get('content-type') || '').split(';')[0];
  if (!type.startsWith('image/')) throw new Error(`${url}: ${type}`);
  return `data:${type};base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`;
}

const profile = mkdtempSync(join(tmpdir(), 'dice-compare-'));
// Pages are saved at the same time, and one browser profile cannot serve two processes.
const headless = (name, ...args) => run(browser, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars', `--user-data-dir=${join(profile, name)}`, ...args,
], { maxBuffer: 64 * 1024 * 1024, timeout: 60_000 });

const server = spawn(process.execPath, [join(ROOT, 'scripts', 'dice-gallery.js')], { env: { ...process.env, PORT: String(PORT) } });
try {
  await new Promise((ok, fail) => {
    server.stdout.once('data', ok);
    server.once('exit', () => fail(new Error(`Галерея не запустилась на порту ${PORT}`)));
  });
  const origin = `http://localhost:${PORT}`;
  mkdirSync(OUT, { recursive: true });
  await Promise.all(PAGES.map((page) => save(page, origin)));
} finally {
  server.kill();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

async function save({ name, path, width }, origin) {
  const { stdout } = await headless(name, `--window-size=${width},900`, '--virtual-time-budget=15000', '--dump-dom', origin + path);
  const height = Number((stdout.match(/data-height="(\d+)"/) || [])[1]);
  if (!height) throw new Error('Страница сравнения не дорисовалась');

  const css = ['main', 'dice'].map((n) => readFileSync(join(ROOT, 'public', 'styles', `${n}.css`), 'utf8')).join('\n');
  let html = stdout.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<link rel="stylesheet"[^>]*>/g, '')
    .replace('<style>', () => `<style>${css}</style>\n<style>`);
  const urls = new Set(html.match(/https:\/\/static\.wikia\.nocookie\.net\/[^"')\s&]+|\/img\/dice\/[^"')\s&]+/g) || []);
  for (const url of urls) html = html.split(url).join(await dataUri(url.startsWith('/') ? origin + url : url));

  const htmlPath = join(OUT, `${name}.html`);
  const pngPath = join(OUT, `${name}.png`);
  writeFileSync(htmlPath, html);
  await headless(name, `--window-size=${width},${height}`, '--force-device-scale-factor=2', `--screenshot=${pngPath}`, pathToFileURL(htmlPath).href);
  console.log(`Готово: ${htmlPath}\n        ${pngPath}`);
}
