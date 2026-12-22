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
/** The bundle, whose name carries its fingerprint. */
const APP = fs.existsSync(path.join(SITE_DIR, 'js')) ? `js/${fs.readdirSync(path.join(SITE_DIR, 'js')).find((f) => /^app\.([0-9a-f]+\.)?js$/.test(f))}` : '';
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
  const entry = { rel, kb: 0, at: performance.now(), end: Infinity };
  sent.push(entry);
  await hold.get(rel);
  let b = body(rel);
  if (!b) { res.writeHead(404).end(); return; }
  // As GitHub Pages: the worker of the map takes from the cache a module the page already has.
  const headers = { 'content-type': TYPES[path.extname(rel)] || 'application/octet-stream', 'cache-control': swap.has(rel) ? 'no-store' : 'max-age=600' };
  if (TEXT.test(rel)) {
    headers['content-encoding'] = 'gzip';
    if (!packed.has(rel) || swap.has(rel)) packed.set(rel, zlib.gzipSync(b));
    b = packed.get(rel);
    if (swap.has(rel)) packed.delete(rel);
  }
  entry.kb = b.length / 1000;
  res.writeHead(200, headers).end(b);
  entry.end = performance.now();
}

let browser, server, base;
before(async () => {
  assert.ok(fs.existsSync(path.join(SITE_DIR, APP || 'none')) && fs.existsSync(path.join(SITE_DIR, 'cards')),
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

async function open(hash = '', { worker = false, query = '', now = null } = {}) {
  const context = await browser.newContext(PHONE);
  context.setDefaultTimeout(20000);
  if (worker) await context.addInitScript(() => { try { localStorage.setItem('biblical-atlas:sin-conexion', '1'); } catch { /* none */ } });
  const page = await context.newPage();
  if (now) await page.clock.setFixedTime(new Date(now));
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && (m.location().url || '').startsWith(base)) page.errors.push(`${m.text()} ${m.location().url}`); });
  await page.goto(`${base}${query}${hash ? `#${hash}` : ''}`, { waitUntil: hold.size ? 'commit' : 'load' });
  return page;
}
const started = (page) => page.waitForFunction(() => window.BE?.D && window.__be, null, { timeout: 30000 });
const list = (xs) => xs.map((x) => `${x.rel} ${x.kb.toFixed(0)} KB`).join('\n');
/** Waits until the server is asked for a file: on a busy machine, seconds later than on a quiet one. */
async function arrives(rel, ms = 15000) {
  for (const until = performance.now() + ms; index(rel) < 0 && performance.now() < until;) await new Promise((ok) => { setTimeout(ok, 50); });
  assert.ok(index(rel) >= 0, `${rel} was never asked for:\n${list(sent)}`);
}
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
  // The letters and the detail wait for the data: before them they only make the first answer later.
  for (const late of [/\.woff2$/, /^data\.detail/]) {
    const at = sent.findIndex((x) => late.test(x.rel));
    assert.ok(at < 0 || sent[at].at > sent[index('data.core.json')].end, `${late} went before the data came:\n${list(sent)}`);
  }
  // Left alone, it only brings the detail, for whatever is tapped next.
  await arrives('data.detail.json');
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
  assert.ok(sent[index('data.detail.json')].at > sent[index('vendor/maplibre-gl/maplibre-gl.mjs')].end, `the detail went before the map:\n${list(sent)}`);
  assert.deepEqual(twice(sent), [], 'the same file was asked for twice');
  assert.deepEqual(page.errors, []);
});

test('a link to a guided tour shows its numbered stops and frames them all, though the map comes later', async () => {
  const D = JSON.parse(fs.readFileSync(path.join(SITE_DIR, 'data.json'), 'utf8'));
  const page = await open(`sel=recorrido:${Object.values(D.recorridos)[0].id}`);
  await page.locator('#mapa-gl .marca-num').first().waitFor({ state: 'attached' });
  // Every place of every stop, as encuadreParada (js/recorridos.js), is on the map and above the sheet of the card.
  await page.waitForFunction(() => window.BE.mapa.gl.loaded() && !window.BE.mapa.gl.isMoving() && !document.querySelector('#panel-cuerpo [aria-busy="true"]'));
  const hidden = await page.evaluate(() => {
    const BE = window.BE, map = BE.mapa.gl, box = map.getContainer().getBoundingClientRect();
    const bottom = document.querySelector('#panel').getBoundingClientRect().top - box.top;
    const tour = Object.values(BE.D.recorridos).find((r) => r.id === BE.E.sel.id);
    const ids = [...new Set(tour.paradas.flatMap((p) => [...BE.implicados(BE.parseSel(p.sel)).lugares]))]
      .filter((id) => BE.L[id] && !BE.candidatosDe(BE.L[id]) && BE.L[id].lat != null);
    const out = ids.filter((id) => { const q = map.project([BE.L[id].lon, BE.L[id].lat]); return q.x < 0 || q.x > box.width || q.y < 0 || q.y > bottom; });
    return { count: ids.length, out, zoom: map.getZoom() };
  });
  assert.ok(hidden.count > 5, 'the tour has too few places: this test proves nothing');
  assert.deepEqual(hidden.out, []);
  assert.ok(hidden.zoom > 2.3, `the whole world instead of the tour: zoom ${hidden.zoom}`);
  const places = new Set(Object.values(D.recorridos)[0].paradas.map((p) => p.lugar || p.lugares?.[0]).filter((x) => D.lugares[x]?.lat != null));
  assert.ok(await page.locator('#mapa-gl .marca-num').count() >= places.size, 'a stop has no number on the map');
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

// ---- Before the application: site/js/early.js ----
/** Holds a file until the function it returns is called. */
function keep(rel) {
  let release;
  hold.set(rel, new Promise((ok) => { release = ok; }));
  return () => { hold.delete(rel); release(); };
}
const PEDRO = '[data-p="ej-pedro"]', HECHOS = '[data-p="ej-hechos-16"]';
const selected = (page, sel) => page.waitForFunction((s) => window.__be && window.BE.selTexto(window.BE.E.sel) === s && !window.BE.portada.abierta, sel);

test('a tap before the application is heard at once, only the last one counts, and Back returns to the landing', async () => {
  const release = keep(APP);
  const page = await open();
  const before = await page.evaluate(() => history.length);
  await page.locator(HECHOS).tap();
  await page.locator('#portada-aviso', { hasText: 'Abriendo el mapa' }).waitFor({ timeout: 2000 });
  await page.locator(PEDRO).tap();
  assert.equal(await page.locator('#vista-portada [aria-busy="true"]').getAttribute('data-p'), 'ej-pedro');
  assert.equal(await page.evaluate(() => !!window.BE), false, 'the application came: this test proves nothing');
  release();
  await selected(page, 'persona:pedro');
  assert.equal(await page.evaluate(() => history.length), before + 1, 'two taps, one entry');
  await page.goBack();
  await page.waitForFunction(() => window.BE.portada.abierta);
  await page.goForward();
  await selected(page, 'persona:pedro');
  assert.deepEqual(page.errors, []);
});

test('what is typed before the application keeps its focus and gets its suggestions', async () => {
  const release = keep(APP);
  const page = await open();
  await page.locator(HECHOS).tap();
  await page.locator('#portada-q').fill('Timoteo');   // typing drops the tap before it
  release();
  await page.locator('#portada-lista [role="option"]', { hasText: 'Timoteo' }).first().waitFor();
  assert.deepEqual(await page.evaluate(() => [document.activeElement.id, window.BE.portada.abierta]), ['portada-q', true]);
  assert.deepEqual(page.errors, []);
});

for (const [when, rel] of [['the application', () => APP], ['the data', () => 'data.core.json']]) {
  test(`a search sent before ${when} opens its first answer, once`, async () => {
    const release = keep(rel());
    const page = await open();
    if (when === 'the data') await page.waitForFunction(() => window.BE?.portada);
    const before = await page.evaluate(() => history.length);
    await page.locator('#portada-q').fill('Timoteo');
    await page.locator('#portada-q').press('Enter');
    await page.locator('#portada-aviso', { hasText: 'Abriendo el mapa' }).waitFor({ timeout: 2000 });
    assert.equal(new URL(page.url()).search, '', 'the browser sent the form by itself');
    release();
    await selected(page, 'persona:timoteo');
    assert.equal(await page.evaluate(() => history.length), before + 1);
    await page.goBack();
    await page.waitForFunction(() => window.BE.portada.abierta);
    assert.deepEqual(page.errors, []);
  });
}

for (const [when, rel] of [['the application', () => APP], ['the data', () => 'data.core.json']]) {
  test(`the reading of the week tapped before ${when} opens this week’s chapters, and Back returns to the landing`, async () => {
    const release = keep(rel());
    const page = await open('', { now: '2026-12-22T10:00:00Z' });
    if (when === 'the data') await page.waitForFunction(() => window.BE?.portada);
    const before = await page.evaluate(() => history.length);
    await page.locator('[data-p="semana"]').tap();
    await page.locator('#portada-aviso', { hasText: 'Abriendo el mapa' }).waitFor({ timeout: 2000 });
    release();
    await page.waitForFunction(() => document.querySelector('#vista-lectura .lectura-titulo')?.textContent === 'Ezequiel 7-8' && !window.BE.portada.abierta);
    assert.equal(await page.evaluate(() => history.length), before + 1);
    await page.waitForFunction(() => new URLSearchParams(location.hash.slice(1)).get('leer') === 'eze-7-8');
    await page.goBack();
    await page.waitForFunction(() => window.BE.portada.abierta);
    assert.deepEqual(page.errors, []);
  });
}

test('the link to the reading of the week, in a week without one, opens the landing, which says why', async () => {
  const page = await open('leer=semana', { now: '2027-03-24T10:00:00Z' });
  await page.locator('#portada-semana-texto', { hasText: 'Esta semana no toca lectura' }).waitFor();
  assert.equal(await page.evaluate(() => window.BE.portada.abierta), true);
  assert.deepEqual(page.errors, []);
});

test('in English, a tap while its texts are on their way waits for them', async () => {
  const release = keep('data.en.json');
  const page = await open('', { query: '?lang=en' });
  await page.waitForFunction(() => window.BE?.portada && performance.getEntriesByName(new URL('data.core.json', location.href).href).some((e) => e.responseEnd));
  await page.waitForTimeout(300);
  await page.locator(PEDRO).tap();
  release();
  await selected(page, 'persona:pedro');
  assert.deepEqual(page.errors, []);
});

// ---- What the core alone must answer, and what the detail must complete ----
test('with the core alone a person goes to the date the whole data gives; a date in the address wins', async () => {
  const release = keep('data.detail.json');
  const page = await open();
  await started(page);
  const moments = () => page.evaluate(() => {
    const { BE } = window, D = BE.D;
    BE.D = { ...D }; BE.E.t = 50.3;   // another object: nothing kept from before answers for it
    try {
      return Object.keys(BE.PERS).map((id) => `${id} ${BE.tipo('persona').momento(id)?.toFixed(3)} ${BE.estancias(id).map((s) => `${s.lugar?.id}:${s.a.toFixed(3)}`)}`);
    } finally { BE.D = D; }
  });
  const alone = await moments();
  await page.locator('#portada-q').fill('Abdeel');
  await page.locator('#portada-q').press('Enter');
  await page.waitForFunction(() => window.BE.E.sel?.id === 'abdeel');
  assert.equal(await page.evaluate(() => window.BE.E.t.toFixed(2)), '-645.99');
  release();
  await page.waitForFunction(() => window.BE.chunks.loaded.length);
  const whole = await moments();
  assert.deepEqual(alone.filter((x, i) => x !== whole[i]).slice(0, 5), []);
  const dated = await open('sel=persona:abdeel&t=30.5000');
  await started(dated);
  assert.equal(await dated.evaluate(() => window.BE.E.t), 30.5);
});

test('a place looked up before the detail shows the sources of its people once it comes', async () => {
  const release = keep('data.detail.json');
  const page = await open('t=50.3000');
  await started(page);
  const card = () => page.evaluate(() => window.BE.tipo('lugar').ficha('monte-hor'));
  await page.evaluate(() => { window.BE.E.t = -1472.5; });
  await card();   // as the map does: the places are indexed with the core
  release();
  await page.waitForFunction(() => window.BE.chunks.loaded.length);
  const late = await card();
  const fresh = await page.evaluate(() => { const D = window.BE.D; window.BE.D = { ...D }; const html = window.BE.tipo('lugar').ficha('monte-hor'); window.BE.D = D; return html; });
  assert.ok(late.includes('murió aquí'));
  assert.equal(late, fresh);
});

test('a link to a stop of another traveller shows the videos of its place, and a failed list is asked for again', async () => {
  const page = await open('sel=parada:abrahan-de-ur-a-haran/1');
  await started(page);
  await page.locator('#panel-cuerpo a[href*="jw.org"][href*="video"], #panel-cuerpo .videos a').first().waitFor({ state: 'attached' });
  // The first download fails; the card opened some seconds later asks again.
  const again = await open('t=50.3000');
  await again.route('**/videos.json', (r) => r.abort());
  await started(again);
  await again.evaluate(() => { window.location.hash = 'sel=parada:abrahan-de-ur-a-haran/1'; });
  await again.waitForTimeout(6500);
  await again.unroute('**/videos.json');
  await again.evaluate(() => { window.location.hash = 'sel=lugar:ur'; });
  await again.waitForFunction(() => Object.keys(window.BE.VIDEOS || {}).length > 0);
});

// ---- Slow or missing files ----
test('a card file that does not come leaves the map, a notice and then the whole detail', async () => {
  hold.set('cards/persona-pedro.json', new Promise(() => {}));
  const release = keep('data.detail.json');
  const page = await open('sel=persona:pedro&t=33.3000');
  await page.locator('#panel-cuerpo [aria-busy="true"]').waitFor({ state: 'attached' });
  await page.waitForFunction(() => document.querySelectorAll('#mapa-gl .maplibregl-marker').length > 0);
  assert.ok(await page.locator('#panel-cuerpo', { hasText: 'Cargando' }).count(), 'an empty card');
  release();
  await page.locator('#panel-cuerpo .razon').first().waitFor({ state: 'attached' });
});

test('a card opened from the landing, and the next one from it, do not wait for the texts of all of them', async () => {
  const release = keep('data.detail.json');
  const page = await open();
  await started(page);
  // The sheet of the card has its height from the start: it does not jump when the texts come.
  const come = keep('cards/persona-pedro.json');
  await page.locator('[data-p="ej-pedro"]').click();
  await page.locator('#panel-cuerpo [aria-busy="true"]').waitFor();
  const loading = await page.locator('#panel').boundingBox();
  come();
  await page.locator('#panel-cuerpo .razon').first().waitFor({ state: 'attached' });
  assert.equal((await page.locator('#panel').boundingBox()).height, loading.height, 'the sheet jumped');
  await page.evaluate(() => window.BE.seleccionar({ tipo: 'lugar', id: 'corinto' }));
  await page.locator('#panel-cuerpo', { hasText: 'Corinto' }).locator('.razon').first().waitFor({ state: 'attached' });
  assert.deepEqual(await page.evaluate(() => window.BE.chunks.loaded), []);
  release();
  await page.waitForFunction(() => window.BE.chunks.loaded.length);
  assert.deepEqual(page.errors, []);
});

test('without its library the map says so, the detail comes anyway, and the button brings the map', async () => {
  swap.set('vendor/maplibre-gl/maplibre-gl.mjs', 'throw new Error("cut")');
  const page = await open('t=50.3000');
  const button = page.locator('.sin-mapa [data-atlas-reload]');
  await button.waitFor();
  await page.waitForFunction(() => window.BE.chunks.loaded.length);
  swap.clear();
  await page.evaluate(() => caches.keys());
  await Promise.all([page.waitForEvent('load'), button.click()]);
  await page.waitForFunction(() => document.querySelectorAll('#mapa-gl .maplibregl-marker').length > 0);
});

// ---- Two versions in one visit: site/js/fresh.js ----
test('a detail of another version is never merged: the page loads again once, and then says it', async () => {
  const other = JSON.parse(fs.readFileSync(path.join(SITE_DIR, 'data.detail.json'), 'utf8'));
  other.version = 'otra';
  other.personas.pablo.razon = 'Un texto de otra versión.';
  swap.set('data.detail.json', JSON.stringify(other));
  hold.set('cards/persona-pablo.json', Promise.resolve());
  swap.set('cards/persona-pablo.json', '{}');
  const page = await open('sel=persona:pablo&t=50.3000');
  await page.locator('#panel-cuerpo [role="status"]', { hasText: 'No se pudo cargar la ficha' }).waitFor();
  await page.waitForTimeout(6000);
  assert.equal(sent.filter((x) => x.rel === 'index.html').length, 2, 'one reload, never a loop');
  assert.ok(!(await page.locator('#panel-cuerpo').textContent()).includes('otra versión.'), 'two versions were merged');
  // The next version is there: opening the site again is enough.
  swap.clear();
  await page.reload();
  await page.locator('#panel-cuerpo .razon').first().waitFor({ state: 'attached' });
});

test('a page kept from before a deploy, whose files are gone, loads again once and then offers to retry', async () => {
  const page0 = fs.readFileSync(path.join(SITE_DIR, 'index.html'), 'utf8');
  swap.set('index.html', page0.replace(APP, 'js/app.000000000000.js'));
  const page = await open();
  await page.locator('#portada-aviso [data-atlas-reload]').waitFor();
  assert.equal(sent.filter((x) => x.rel === 'index.html').length, 2, 'one reload, never a loop');
  swap.clear();
  await page.locator('#portada-aviso [data-atlas-reload]').click();
  await started(page);
});

test('a first visit with the worker brings each file from the network once', async () => {
  const page = await open('sel=persona:pablo&t=50.3000', { worker: true });
  await started(page);
  const rest = ['data.detail.json', 'videos-pasajes.json', 'maps/jerusalen-antiguo.webp'];
  await page.waitForFunction(async (names) => {
    for (const n of names) if (!(await caches.match(new URL(n, location.href).href))) return false;
    return true;
  }, rest, { timeout: 45000, polling: 500 });
  assert.deepEqual(twice(sent), []);
});
