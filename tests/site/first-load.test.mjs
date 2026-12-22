// What the first visit downloads, counted and not timed, on what gets published (scripts/publish.py): the landing works
// before the map library, the reliefs and the video lists, a link to a card brings that card before the whole detail, and
// the card painted from its own small file is the one the whole detail paints.
//
// Run from the root of the repository, one browser at a time:
//   python3 scripts/build.py && python3 scripts/publish.py --esbuild <esbuild> --out <dir>
//   BE_SITE_DIR=<dir> node --test --import ./tests/site/content-types.mjs tests/site/first-load.test.mjs
// Needs playwright-core with a Chromium (importable, or PLAYWRIGHT_MODULE_DIR / PLAYWRIGHT_CORE). In sitio.yml site/ is
// already the published one.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SITE_DIR = path.resolve(process.env.BE_SITE_DIR || path.join(ROOT, 'site'));
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
// Caps with some room over what was measured when they were set (KB compressed). Going over one is a decision to take on
// purpose, in the same change that raises it.
const LANDING = { requests: 12, kb: 1000 };     // measured: 10 requests, 944 KB
const CARD_LINK = { requests: 20, kb: 1500 };   // measured: 17 requests, 1430 KB, until the card and the places are there, without the reliefs

function loadChromium() {
  const req = createRequire(import.meta.url);
  const tries = [process.env.PLAYWRIGHT_MODULE_DIR && path.join(process.env.PLAYWRIGHT_MODULE_DIR, 'playwright-core'),
    process.env.PLAYWRIGHT_CORE, 'playwright-core', 'playwright'].filter(Boolean);
  for (const t of tries) { try { const m = req(t); if (m.chromium) return m.chromium; } catch { /* next */ } }
  throw new Error('playwright-core not found: set PLAYWRIGHT_MODULE_DIR or PLAYWRIGHT_CORE.');
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const TEXT = /\.(html|js|mjs|css|json|svg|webmanifest)$/;

/** What the server sent, in order: { rel, kb }, with the texts compressed as GitHub Pages sends them. */
let sent = [];
const hold = new Map();   // rel → a promise the answer waits for
const swap = new Map();   // rel → another body
const packed = new Map();
function body(rel) {
  if (swap.has(rel)) return Buffer.from(swap.get(rel));
  const file = path.join(SITE_DIR, rel);
  return file.startsWith(SITE_DIR) && fs.existsSync(file) && fs.statSync(file).isFile() ? fs.readFileSync(file) : null;
}
async function answer(req, res) {
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).slice(1);
  if (rel === '' || rel.endsWith('/')) rel += 'index.html';
  const entry = { rel, kb: 0 };
  sent.push(entry);
  await hold.get(rel);
  let b = body(rel);
  if (!b) { res.writeHead(404).end(); return; }
  // As GitHub Pages: the worker of the map takes from the cache a module the page already has.
  const headers = { 'content-type': TYPES[path.extname(rel)] || 'application/octet-stream', 'cache-control': 'max-age=600' };
  if (TEXT.test(rel)) {
    headers['content-encoding'] = 'gzip';
    if (!packed.has(rel) || swap.has(rel)) packed.set(rel, zlib.gzipSync(b));
    b = packed.get(rel);
    if (swap.has(rel)) packed.delete(rel);
  }
  entry.kb = b.length / 1000;
  res.writeHead(200, headers).end(b);
}

let browser, server, base;
before(async () => {
  assert.ok(fs.existsSync(path.join(SITE_DIR, 'js/app.js')) && fs.existsSync(path.join(SITE_DIR, 'cards')),
    `${SITE_DIR} is not a published copy: run scripts/build.py and scripts/publish.py, and set BE_SITE_DIR to its folder.`);
  server = http.createServer((q, r) => { answer(q, r).catch(() => r.destroy()); });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}/`;
  browser = await loadChromium().launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
    // Nothing leaves this machine. Not with context.route: it switches the HTTP cache off, and a file would come twice.
    '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'] });
});
afterEach(async () => {
  for (const c of browser?.contexts() || []) await c.close().catch(() => {});
  hold.clear(); swap.clear(); sent = [];
});
after(async () => { await browser?.close(); server?.close(); });

async function open(hash = '') {
  const context = await browser.newContext(PHONE);
  context.setDefaultTimeout(20000);
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && (m.location().url || '').startsWith(base)) page.errors.push(`${m.text()} ${m.location().url}`); });
  await page.goto(`${base}${hash ? `#${hash}` : ''}`);
  return page;
}
const started = (page) => page.waitForFunction(() => window.BE?.D && window.__be, null, { timeout: 30000 });
const list = (xs) => xs.map((x) => `${x.rel} ${x.kb.toFixed(0)} KB`).join('\n');
const total = (xs) => xs.reduce((n, x) => n + x.kb, 0);
const index = (rel) => sent.findIndex((x) => x.rel === rel);
const twice = (xs) => xs.map((x) => x.rel).filter((r) => r !== 'favicon.svg').filter((r, i, all) => all.indexOf(r) !== i);
const NOT_FOR_THE_LANDING = /maplibre|^maps\/(?!portada-)|^videos|^cards\//;

test('the landing answers with a handful of files, and never asks for the map, its images or the videos', async (t) => {
  const page = await open();
  await started(page);
  await page.waitForTimeout(500);
  const first = sent.filter((x) => x.rel !== 'data.detail.json');
  t.diagnostic(`${first.length} requests, ${total(first).toFixed(0)} KB`);
  assert.ok(first.length <= LANDING.requests, `${first.length} requests, the cap is ${LANDING.requests}:\n${list(first)}`);
  assert.ok(total(first) <= LANDING.kb, `${total(first).toFixed(0)} KB, the cap is ${LANDING.kb}:\n${list(first)}`);
  assert.deepEqual(twice(sent), [], 'the same file was asked for twice');
  // Left alone, it only brings the detail, for whatever is tapped next.
  await page.waitForTimeout(4500);
  assert.ok(index('data.detail.json') > 0, 'the detail never came');
  assert.deepEqual(sent.filter((x) => NOT_FOR_THE_LANDING.test(x.rel)).map((x) => x.rel), []);
  assert.equal(await page.evaluate(() => !!window.BE.mapa.gl), false);
  assert.deepEqual(page.errors, []);
});

test('the landing shows before the data, and what is typed or tapped meanwhile is answered when they arrive', async () => {
  let release;
  hold.set('data.core.json', new Promise((ok) => { release = ok; }));
  const page = await open();
  await page.locator('#portada-q').waitFor();
  assert.equal(await page.evaluate(() => !!window.BE?.D), false, 'the data came: this test proves nothing');
  await page.locator('#portada-q').fill('Timoteo');
  release();
  await page.locator('#portada-lista [role="option"]', { hasText: 'Timoteo' }).first().waitFor();
  assert.deepEqual(page.errors, []);
});

test('leaving the landing brings the map, with its places; Back returns to the landing', async () => {
  const page = await open();
  await started(page);
  await page.evaluate(() => { window.location.hash = 't=50.3000'; });
  await page.waitForFunction(() => document.querySelectorAll('#mapa-gl .maplibregl-marker').length > 0);
  assert.ok(index('vendor/maplibre-gl/maplibre-gl.mjs') > index('data.core.json'));
  assert.equal(await page.evaluate(() => window.BE.portada.abierta), false);
  await page.goBack();
  await page.waitForFunction(() => window.BE.portada.abierta);
  assert.deepEqual(page.errors, []);
});

test('a link to a card brings its own file with the core, and the whole detail only after the map', async (t) => {
  const page = await open('sel=persona:pablo&t=50.3000');
  await page.locator('#panel-cuerpo .razon').first().waitFor({ state: 'attached' });
  await page.waitForFunction(() => document.querySelectorAll('#mapa-gl .maplibregl-marker').length > 0);
  const until = sent.filter((x) => !/^maps\//.test(x.rel) && x.rel !== 'data.detail.json');
  t.diagnostic(`${until.length} requests, ${total(until).toFixed(0)} KB`);
  assert.ok(until.length <= CARD_LINK.requests, `${until.length} requests, the cap is ${CARD_LINK.requests}:\n${list(until)}`);
  assert.ok(total(until) <= CARD_LINK.kb, `${total(until).toFixed(0)} KB, the cap is ${CARD_LINK.kb}:\n${list(until)}`);
  await page.waitForFunction(() => window.BE.chunks.loaded.length);
  assert.ok(index('cards/persona-pablo.json') > 0, list(sent));
  assert.ok(index('data.detail.json') > index('vendor/maplibre-gl/maplibre-gl.mjs'), `the detail went before the map:\n${list(sent)}`);
  assert.deepEqual(twice(sent), [], 'the same file was asked for twice');
  assert.deepEqual(page.errors, []);
});

test('a link to a guided tour shows its numbered stops and frames them all, though the map comes later', async () => {
  const D = JSON.parse(fs.readFileSync(path.join(SITE_DIR, 'data.json'), 'utf8'));
  const page = await open(`sel=recorrido:${Object.values(D.recorridos)[0].id}`);
  await page.locator('#mapa-gl .marca-num').first().waitFor({ state: 'attached' });
  // The stops themselves, not only their marks: nothing framed leaves the map on the whole region.
  await page.waitForFunction(() => {
    const map = window.BE.mapa.gl, seen = map.getBounds();
    const marks = [...document.querySelectorAll('#mapa-gl .marca-num')].map((el) => window.BE.L[el.dataset.lugar]);
    return !map.isMoving() && marks.length > 1 && marks.every((l) => seen.contains([l.lon, l.lat]));
  });
  assert.deepEqual(page.errors, []);
});

/** The card as it is painted, without what the map or the time alone decide. */
const card = async (page) => {
  await page.waitForFunction(() => window.__be && document.querySelector('#panel-cuerpo').children.length && !document.querySelector('#panel-cuerpo [aria-busy="true"]'));
  await page.waitForLoadState('networkidle').catch(() => {});
  return page.locator('#panel-cuerpo').innerHTML();
};
/** One page per way of loading, reused for all the cards: `sel` in the address and a reload. */
async function paint(page, sel) {
  await page.goto('about:blank');
  await page.goto(`${base}#sel=${sel}`);
  return card(page);
}
test('a card painted from its own file is the one the whole detail paints', { timeout: 240000 }, async () => {
  const D = JSON.parse(fs.readFileSync(path.join(SITE_DIR, 'data.json'), 'utf8'));
  // The ones that name the most and are named the most, and a few spread over each collection.
  const spread = (ids, n) => ids.filter((_, i) => i % Math.ceil(ids.length / n) === 0);
  const sels = ['persona:pablo', 'persona:david', 'persona:jesus', 'persona:ezequiel', 'lugar:jerusalen', 'lugar:corinto', 'lugar:sodoma',
    ...spread(Object.keys(D.personas), 5).map((x) => `persona:${x}`), ...spread(Object.keys(D.lugares), 4).map((x) => `lugar:${x}`),
    ...spread(D.eventos.map((e) => e.id), 6).map((x) => `evento:${x}`)];
  const [alone, whole] = [await open(), await open()];
  // alone: the detail never comes. whole: no small files, as before them.
  await alone.route('**/data.detail.json', (r) => r.abort());
  await whole.route('**/cards/**', (r) => r.abort());
  for (const sel of sels) {
    const [a, b] = await Promise.all([paint(alone, sel), paint(whole, sel)]);
    assert.ok(a.length > 300, `${sel}: the card is empty`);
    assert.equal(await alone.evaluate(() => window.BE.chunks.loaded.length), 0, `${sel}: the detail came: this test proves nothing`);
    // The first difference with a little around it: a whole card in the log hides it.
    const at = [...a].findIndex((ch, i) => ch !== b[i]);
    assert.ok(a === b, `${sel}: its own file paints another card:\n${a.slice(Math.max(0, at - 80), at + 120)}\n--- the whole detail:\n${b.slice(Math.max(0, at - 80), at + 120)}`);
  }
});

test('a card file of another version is refused, and the card waits for the whole detail', async () => {
  const other = JSON.parse(fs.readFileSync(path.join(SITE_DIR, 'cards/persona-pablo.json'), 'utf8'));
  other.version = 'otra';
  other.personas.pablo.razon = 'Un texto de otra versión.';
  swap.set('cards/persona-pablo.json', JSON.stringify(other));
  const page = await open('sel=persona:pablo&t=50.3000');
  const text = await card(page);
  assert.ok(!text.includes('otra versión'), 'the text of another version was painted');
  const D = JSON.parse(fs.readFileSync(path.join(SITE_DIR, 'data.json'), 'utf8'));
  await page.locator('#panel-cuerpo .razon', { hasText: D.personas.pablo.razon.slice(0, 40) }).first().waitFor({ state: 'attached' });
  assert.deepEqual(await page.evaluate(() => window.BE.chunks.loaded), ['detail']);
});
