// The site offline (site/sw.js, site/js/offline.js, docs/development.md «Sin conexión»), tested in a real headless
// browser. After one online visit the site opens with no network: the map, the timeline and a card, with no console
// error; the calendar too, with its sources once the detail came. The detail works offline once it was fetched online,
// and a detail from another version is refused, not merged. A new deploy shows the notice and waits for the click.
// file:// opens as before, with no worker. Every file the three pages ask for when they open is in one of the two lists
// of the worker: SHELL comes with the install, REST is filled in afterwards, and a visit cut short goes on in the next.
//
// "No network" is three things at once, so that no path can reach the server by mistake: the context is offline, the
// local server cuts every connection, and every other host is aborted (also for the worker's own requests).
//
// Run from the root of the repository, one browser at a time:
//   node --test --test-concurrency=1 tests/site/offline.test.mjs
// Needs playwright-core with a Chromium (importable, or PLAYWRIGHT_MODULE_DIR / PLAYWRIGHT_CORE) and the data built
// into site/ with python3 scripts/build.py (it also writes site/sw-manifest.js). BE_SITE_DIR=<dir> tests another copy.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SITE_DIR = path.resolve(process.env.BE_SITE_DIR || path.join(ROOT, 'site'));
const DESKTOP = { viewport: { width: 1440, height: 900 } };
const CARD = 'sel=persona:pablo&t=50.3000';
// The style of the map of today: a tiny stand-in, so that the worker's tile cache can be seen at work without the network.
const STYLE = 'https://tiles.openfreemap.org/styles/positron';
const FAKE_STYLE = { version: 8, sources: {}, layers: [{ id: 'fondo', type: 'background', paint: { 'background-color': '#dfe8ec' } }] };

function loadChromium() {
  const req = createRequire(import.meta.url);
  const tries = [process.env.PLAYWRIGHT_MODULE_DIR && path.join(process.env.PLAYWRIGHT_MODULE_DIR, 'playwright-core'),
    process.env.PLAYWRIGHT_CORE, 'playwright-core', 'playwright'].filter(Boolean);
  for (const t of tries) { try { const m = req(t); if (m.chromium) return m.chromium; } catch { /* next */ } }
  throw new Error('playwright-core not found: set PLAYWRIGHT_MODULE_DIR or PLAYWRIGHT_CORE.');
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };

// What the server answers differently: `down` cuts every connection, `overrides` replaces a file («/sw-manifest.js»
// for a new deploy, «/data.detail.json» for a detail from another version), `refused` answers 500.
const server = { down: false, overrides: new Map(), refused: new Set(), asked: [] };
function serve(dir) {
  const s = http.createServer((req, res) => {
    if (server.down) { req.socket.destroy(); return; }
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    server.asked.push(rel);
    if (server.refused.has(rel)) { res.writeHead(500); res.end(); return; }
    if (server.overrides.has(rel)) {
      res.writeHead(200, { 'content-type': TYPES[path.extname(rel)] || 'application/octet-stream' });
      res.end(server.overrides.get(rel));
      return;
    }
    const file = path.join(dir, rel.endsWith('/') ? `${rel}index.html` : rel);
    if (!file.startsWith(dir) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
  return new Promise((ok) => s.listen(0, '127.0.0.1', () => ok(s)));
}

/** SHELL and REST of site/sw.js, read by running its top in a sandbox with the manifest of the site. */
function workerLists() {
  const src = fs.readFileSync(path.join(SITE_DIR, 'sw.js'), 'utf8');
  const self = { location: 'http://x/sw.js', addEventListener() {} };
  const box = { self, URL, Response, console, importScripts() { vm.runInContext(fs.readFileSync(path.join(SITE_DIR, 'sw-manifest.js'), 'utf8'), box); } };
  vm.createContext(box);
  vm.runInContext(`${src}\n;globalThis.__lists = { SHELL: [...SHELL], REST: [...REST] };`, box);
  return box.__lists;
}

let browser, http_, base, D;
before(async () => {
  for (const f of ['data.json', 'data.js', 'data.core.json', 'data.detail.json', 'sw-manifest.js']) {
    assert.ok(fs.existsSync(path.join(SITE_DIR, f)), `${SITE_DIR}/${f} is missing: run python3 scripts/build.py first.`);
  }
  D = JSON.parse(fs.readFileSync(path.join(SITE_DIR, 'data.json'), 'utf8'));
  http_ = await serve(SITE_DIR);
  base = `http://127.0.0.1:${http_.address().port}/`;
  const chromium = loadChromium();
  const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  try { browser = await chromium.launch({ headless: true, args }); }
  catch { browser = await chromium.launch({ headless: true, args, channel: 'chrome' }); }
});
afterEach(async () => {
  server.down = false;
  server.overrides.clear(); server.refused.clear(); server.asked = [];
  for (const c of browser?.contexts() || []) await c.close().catch(() => {});
});
after(async () => { await browser?.close(); http_?.close(); });

/** A context with the worker switched on (it only registers by itself over https). */
async function newContext({ worker = true } = {}) {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...DESKTOP });
  context.setDefaultTimeout(15000);
  context.offline = false;
  context.requests = [];
  context.on('request', (r) => context.requests.push(r.url()));
  if (worker) await context.addInitScript(() => { try { localStorage.setItem('biblical-atlas:sin-conexion', '1'); } catch { /* none */ } });
  await context.route((u) => !u.href.startsWith(base), (r) => {
    const url = r.request().url();
    if (context.offline) return r.abort('internetdisconnected');
    if (url === STYLE) return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(FAKE_STYLE) });
    return r.abort();
  });
  return context;
}
async function offline(context, on = true) {
  context.offline = on;
  server.down = on;
  await context.setOffline(on);
}
/** A page with its page errors, its console errors and its console warnings. */
async function newPage(context) {
  const page = await context.newPage();
  page.errors = [];
  page.warnings = [];
  page.on('pageerror', (e) => page.errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') page.errors.push(`${m.text()} (${m.location().url})`);
    if (m.type() === 'warning') page.warnings.push(m.text());
  });
  return page;
}
const started = (page) => page.waitForFunction(() => window.BE?.D && window.__be, null, { timeout: 30000 });
const controlled = (page) => page.waitForFunction(() => navigator.serviceWorker?.controller?.state === 'activated', null, { timeout: 60000 });
/** Is `rel` in the cache of the version? */
const cached = (page, rel) => page.evaluate(async (r) => {
  for (const k of await caches.keys()) {
    if (k.startsWith('biblical-atlas-v-') && await (await caches.open(k)).match(new URL(r, location.href).href)) return true;
  }
  return false;
}, rel);
/** Every file of the two lists that is not in the cache yet. */
const notKept = (page) => page.evaluate(async (list) => {
  const name = (await caches.keys()).find((k) => k.startsWith('biblical-atlas-v-'));
  const have = new Set((await (await caches.open(name)).keys()).map((r) => r.url));
  return list.filter((rel) => !have.has(new URL(rel, location.href).href));
}, [...workerLists().SHELL, ...workerLists().REST]);
/** The whole site is kept: the install and the fill that follows it. */
const waitFilled = async (page) => {
  let left = [];
  for (let i = 0; i < 200 && (left = await notKept(page)).length; i++) await page.waitForTimeout(200);
  assert.deepEqual(left, [], 'the background fill never ended');
};
const waitCached = async (page, rel) => {
  for (let i = 0; i < 100 && !(await cached(page, rel)); i++) await page.waitForTimeout(200);
  assert.ok(await cached(page, rel), `${rel} never reached the cache`);
};
/** The notice `id` at the bottom covers no control, at any width: only the rows of the timeline, which scroll. On a phone that
    counts the controls of the card, but not those of the map behind the card. The arrow for more lanes sits at the bottom of the
    column of names; at 430 the notice covered it. */
async function coversNoControl(page, id) {
  // On a phone, with the line folded and with the whole of it open.
  for (const [width, open] of [[360, false], [360, true], [430, false], [430, true], [768], [1024], [1440]]) {
    await page.setViewportSize({ width, height: 900 });
    if (open != null) await page.evaluate((o) => { if ((window.BE.lineaAbierta?.() ?? o) !== o) document.querySelector(o ? '#linea-fecha' : '#linea-alto').click(); }, open);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const r = await page.evaluate((id) => {
      const box = document.getElementById(id), r = box.getBoundingClientRect(), hit = new Set();
      for (let x = r.left + 2; x < r.right; x += 6) {
        for (let y = r.top + 2; y < r.bottom; y += 6) {
          for (const el of document.elementsFromPoint(x, y)) {
            const c = el.closest('button:not(#linea-filas *), a, input, select, h1');
            if (c && !box.contains(c)) hit.add(c.id || c.className || c.textContent.trim().slice(0, 30));
            // On a phone the card hides the map: what lies under it was covered already.
            if (el.closest('#panel-cuerpo') && innerWidth <= 760) break;
          }
        }
      }
      return { covered: [...hit], inside: r.left >= 0 && r.right <= innerWidth, arrow: !document.getElementById('linea-mas-abajo').hidden };
    }, id);
    assert.deepEqual(r.covered, [], `at ${width} px${open ? ', line open,' : ''} the notice covers: ${r.covered.join(', ')}`);
    assert.ok(r.inside, `at ${width} px the notice leaves the screen`);
    if (width === 430 && open) assert.ok(r.arrow, 'the arrow for more lanes is on screen');
  }
}
/** The map, the timeline and a person's card with its texts from the detail. */
async function seesTheSite(page, who = 'pablo') {
  await started(page);
  await page.waitForFunction(() => { const m = window.__be.map; return m && m.loaded() && !m.isMoving(); }, null, { timeout: 30000 });
  assert.ok(await page.locator('#mapa-gl canvas').count() > 0, 'no map canvas');
  assert.ok(await page.locator('#mapa-gl .maplibregl-marker').count() > 0, 'no places on the map');
  assert.ok(await page.locator('#linea-filas .m').count() > 0, 'no timeline marks');
  await page.locator('#panel-cuerpo .razon', { hasText: D.personas[who].razon.slice(0, 40) }).first().waitFor();
}

test('after one online visit the site opens offline: map, timeline and a card, with no console error', async (t) => {
  const context = await newContext();
  const page = await newPage(context);
  // A reader opens Pablo's card. The detail, the map backgrounds, the style of the map of today and the list of videos
  // of people were asked for before the worker took the page: they reach the cache through the «seen» message.
  await page.goto(`${base}index.html#${CARD}&mapa=actual`);
  await started(page);
  await controlled(page);
  await page.waitForFunction(() => window.__be.map?.isStyleLoaded());   // the map of today is there: its style was asked for
  await page.evaluate(() => window.BE.ponerMapa('antiguo'));
  await waitCached(page, 'data.detail.json');
  await waitCached(page, 'maps/mundo-antiguo.webp');
  await waitCached(page, 'videos-personas.json');
  // Pablo's life opens below zoom 4.3, where only the world relief is drawn. Bernabé's card, offline below, frames closer
  // and draws the Mediterranean one: the reader looks closer once, so it is asked for and kept.
  await page.evaluate(() => window.__be.map.jumpTo({ center: [30, 36], zoom: 5 }));
  await waitCached(page, 'maps/mediterraneo-antiguo.webp');
  const tiles = async () => page.evaluate(async () => (await (await caches.open('biblical-atlas-teselas')).keys()).map((r) => r.url));
  for (let i = 0; i < 100 && !(await tiles()).includes(STYLE); i++) await page.waitForTimeout(200);
  assert.ok((await tiles()).includes(STYLE), `the map style is not in the tile cache: ${(await tiles()).join(', ')}`);
  await waitFilled(page);
  const size = (list) => list.reduce((n, rel) => n + fs.statSync(path.join(SITE_DIR, rel)).size, 0) / 1e6;
  t.diagnostic(`install: ${size(workerLists().SHELL).toFixed(2)} MB, fill: ${size(workerLists().REST).toFixed(2)} MB`);

  // Offline, another card: Bernabé's, whose texts come from the same detail.
  await offline(context);
  const back = await newPage(context);
  await back.goto(`${base}index.html#sel=persona:bernabe&t=47&mapa=actual`);
  await seesTheSite(back, 'bernabe');
  // The map of today came from the tile cache: no fallback to our own relief.
  assert.ok(!back.warnings.some((w) => w.includes('El estilo de OpenFreeMap no respondió')), back.warnings.join('\n'));
  // The two other pages too.
  await back.goto(`${base}acerca.html`);
  await back.locator('h1').first().waitFor();
  assert.deepEqual([...page.errors, ...back.errors], []);
});

test('one visit is enough for the calendar to open offline; its sources come with the detail', async () => {
  // A new browser opens the map once, with nothing chosen, and never the calendar: its page and its script come with the
  // fill. Forget the detail, as if the visit had ended first: offline, the calendar paints its texts and its table from
  // the core and says its sources could not load.
  const context = await newContext();
  const page = await newPage(context);
  await page.goto(`${base}index.html`);
  await started(page);
  await controlled(page);
  await waitFilled(page);
  await page.evaluate(async () => {
    for (const k of await caches.keys()) if (k.startsWith('biblical-atlas-v-')) await (await caches.open(k)).delete(new URL('data.detail.json', location.href).href);
  });
  await offline(context);
  const cut = await newPage(context);
  await cut.goto(`${base}calendario.html`);
  await cut.locator('#fuentes [role="status"]', { hasText: 'No se pudieron cargar los enlaces a las fuentes' }).waitFor();
  assert.equal(await cut.locator('.cal-tabla tbody tr').count(), D.calendario.meses.length);
  assert.equal(await cut.locator('.cal-hecho').count(), D.calendario.explicacion.length);
  assert.equal(await cut.locator('#contenido a').count(), 0, 'a source linked with no detail');
  // The one error is the detail that could not be fetched.
  const detailFailed = (e) => /^Failed to load resource: .*\/data\.detail\.json\)$/.test(e);
  assert.ok(cut.errors.some(detailFailed), cut.errors.join('\n'));
  // Online it comes once and is kept; offline again, the calendar opens with every source linked.
  await offline(context, false);
  const online = await newPage(context);
  await online.goto(`${base}calendario.html`);
  await online.locator('.cal-lista-fuentes a').first().waitFor();
  assert.ok(await cached(online, 'data.detail.json'));
  await offline(context);
  const again = await newPage(context);
  await again.goto(`${base}calendario.html`);
  await again.locator('.cal-lista-fuentes a').first().waitFor();
  assert.equal(await again.locator('.cal-tabla tbody tr').count(), D.calendario.meses.length);
  assert.ok(await again.locator('.cal-tabla .cal-fuentes a[href^="https://"]').count() > 0, 'the table links no source');
  assert.equal(await again.locator('#fuentes [role="status"]').count(), 0);
  assert.deepEqual([...page.errors, ...cut.errors.filter((e) => !detailFailed(e)), ...online.errors, ...again.errors], []);
});

test('the video lists come with one visit: a card opened offline has its videos', async () => {
  // The landing opens no card, so the page itself never asks for the videos of people or of passages.
  const context = await newContext();
  const page = await newPage(context);
  const asked = [];
  page.on('request', (r) => asked.push(new URL(r.url()).pathname));
  await page.goto(`${base}index.html`);
  await started(page);
  await controlled(page);
  await waitFilled(page);
  assert.ok(!asked.includes('/videos-personas.json'), 'the page asked for the videos of people: the test proves nothing');
  await waitCached(page, 'data.detail.json');
  await offline(context);
  const back = await newPage(context);
  await back.goto(`${base}index.html#${CARD}`);
  await seesTheSite(back);
  await back.locator('#panel-cuerpo ul.videos li a[href^="https://"]').first().waitFor();
  assert.deepEqual([...page.errors, ...back.errors], []);
});

test('one visit to the home page is enough to open the reading of the week offline, with its places, and print it', async () => {
  const context = await newContext();
  const page = await newPage(context);
  await page.goto(`${base}index.html`);
  await started(page);
  await controlled(page);
  await waitFilled(page);
  await offline(context);
  const back = await newPage(context);
  await back.addInitScript(() => { window.print = () => { window.printed = true; }; });
  await back.clock.setFixedTime(new Date('2026-12-22T10:00:00Z'));
  await back.goto(`${base}index.html`);
  await back.locator('#portada-semana-texto a.week-go').click();
  await back.locator('#mapa-gl .marca-num').first().waitFor({ state: 'attached' });
  await back.locator('#vista-lectura [data-share-view]').click();
  await back.locator('[data-share-action="print"]').click();
  await back.waitForFunction(() => window.printed);
  assert.ok(await back.locator('.week-map img').evaluate((i) => i.naturalWidth > 0), 'the printed map has no relief');
  assert.deepEqual([...page.errors, ...back.errors], []);
});

test('the detail works offline once it was fetched online, and not before', async () => {
  const context = await newContext();
  const page = await newPage(context);
  await page.goto(`${base}index.html`);
  await started(page);
  await controlled(page);
  await waitCached(page, 'data.detail.json');
  // Forget it, as if the first visit had never asked for it: offline, the card says it could not load it.
  await page.evaluate(async () => {
    for (const k of await caches.keys()) if (k.startsWith('biblical-atlas-v-')) await (await caches.open(k)).delete(new URL('data.detail.json', location.href).href);
  });
  await offline(context);
  const cut = await newPage(context);
  await cut.goto(`${base}index.html#${CARD}`);
  await started(cut);
  await cut.locator('#panel-cuerpo [role="status"]', { hasText: 'No se pudieron cargar los textos de esta ficha' }).waitFor();
  // Online it is fetched once, through the worker, and kept; offline again, the card opens.
  await offline(context, false);
  const online = await newPage(context);
  await online.goto(`${base}index.html#${CARD}`);
  await seesTheSite(online);
  await waitCached(online, 'data.detail.json');
  await offline(context);
  const again = await newPage(context);
  await again.goto(`${base}index.html#${CARD}`);
  await seesTheSite(again);
  assert.deepEqual([...page.errors, ...online.errors, ...again.errors], []);
});

test('a link to the map whose data fail says it in plain words, and its button opens the map at the same address', async () => {
  const core = fs.readFileSync(path.join(SITE_DIR, 'data.core.json'), 'utf8');
  const failures = { 'an error of the server': { status: 500, body: 'Internal Server Error' }, 'a page in place of the data': { contentType: 'text/html', body: '<!doctype html><title>x</title>' },
    'data cut short': { contentType: 'application/json', body: core.slice(0, core.length >> 1) } };
  for (const [name, answer] of Object.entries(failures)) {
    const context = await newContext({ worker: false }), page = await newPage(context);
    let broken = true;
    await context.route('**/data.core.json*', (r) => (broken ? r.fulfill(answer) : r.continue()));
    await page.goto(`${base}index.html#t=50.3`);
    const card = page.locator('#panel-cuerpo');
    await card.locator('[data-atlas-reload]').waitFor();
    assert.equal((await card.innerText()).replace(/\s+/g, ' ').trim(), 'No se ha podido abrir el mapa. Volver a intentarlo', name);
    broken = false;
    await card.locator('[data-atlas-reload]').click();
    await started(page);
    assert.ok(Math.abs(await page.evaluate(() => window.__be.E.t) - 50.3) < 1e-6, `${name}: the same address`);
    await context.close();
  }
});

test('a detail from another version is refused, not merged with the core of this one', async () => {
  const context = await newContext();
  const page = await newPage(context);
  await page.goto(`${base}index.html`);
  await started(page);
  await controlled(page);
  await waitCached(page, 'data.detail.json');
  await page.evaluate(async () => {
    for (const k of await caches.keys()) if (k.startsWith('biblical-atlas-v-')) await (await caches.open(k)).delete(new URL('data.detail.json', location.href).href);
  });
  // The server already has another deploy: its detail is valid JSON, with Pablo's reason changed.
  const other = JSON.parse(fs.readFileSync(path.join(SITE_DIR, 'data.detail.json'), 'utf8'));
  other.personas.pablo.razon = 'Un texto de otra versión.';
  server.overrides.set('/data.detail.json', JSON.stringify(other));
  const next = await newPage(context);
  await context.route('**/cards/**', (r) => r.abort());   // the published site would paint the card from its own file
  await next.goto(`${base}index.html#${CARD}`);
  await started(next);
  await next.locator('#panel-cuerpo [role="status"]', { hasText: 'No se pudieron cargar los textos de esta ficha' }).waitFor();
  assert.ok(!(await next.locator('#panel-cuerpo').textContent()).includes('otra versión'), 'the detail of another version was merged');
  assert.equal(await cached(next, 'data.detail.json'), false);
});

test('a new deploy shows the notice and waits for the click to reload', async () => {
  const context = await newContext();
  const page = await newPage(context);
  await page.goto(`${base}index.html#${CARD}`);
  await started(page);
  await controlled(page);
  const second = await newPage(context);
  await second.goto(`${base}acerca.html`);
  await controlled(second);
  // What the visit fetched after the install: the new version has to take it from this cache, not from the network.
  for (const rel of ['data.detail.json', 'maps/mundo-antiguo.webp', 'videos-personas.json']) await waitCached(page, rel);
  const before = await page.evaluate(() => caches.keys());
  // A new deploy while the reader is offline: the same files under another version. When the network comes back the
  // page looks for it by itself, with no update() from the test.
  for (const p of [page, second]) await p.evaluate(() => { window.__same = true; });
  await offline(context);
  await page.locator('#estado-sin-conexion').waitFor();
  await coversNoControl(page, 'estado-sin-conexion');
  const manifest = fs.readFileSync(path.join(SITE_DIR, 'sw-manifest.js'), 'utf8');
  server.overrides.set('/sw-manifest.js', manifest.replace(/"version": "([0-9a-f]+)"/, '"version": "$1-2"'));
  await offline(context, false);
  const notice = page.locator('#nueva-version[role="status"]');
  await notice.waitFor();
  assert.match(await notice.textContent(), /Hay una versión nueva/);
  // It covers no control of the map or the timeline, on a phone or on a desktop: only what scrolls (the rows of the timeline).
  await coversNoControl(page, 'nueva-version');
  await page.setViewportSize(DESKTOP.viewport);
  // Nothing reloads by itself: five seconds later, both pages are still the same documents, under the old worker.
  await page.waitForTimeout(5000);
  assert.equal(await page.evaluate(() => window.__same), true, 'the page reloaded by itself');
  assert.equal(await second.evaluate(() => window.__same), true, 'the other page reloaded by itself');
  assert.equal((await page.evaluate(() => caches.keys())).filter((k) => k.startsWith('biblical-atlas-v-')).length, 2);
  // A page opened while the new version waits shows the notice too, and «Más tarde» closes it without reloading.
  const third = await newPage(context);
  await third.goto(`${base}acerca.html`);
  const later = third.locator('#nueva-version');
  await later.waitFor();
  await third.evaluate(() => { window.__same = true; });
  await later.getByRole('button', { name: 'Más tarde' }).click();
  assert.equal(await later.count(), 0, '«Más tarde» left the notice open');
  await third.waitForTimeout(1000);
  assert.equal(await third.evaluate(() => window.__same), true, '«Más tarde» reloaded the page');
  assert.equal(await page.evaluate(() => window.__same), true, '«Más tarde» reloaded another page');
  // While it waits, the old version keeps what is asked for the first time: the new one has to take that too.
  assert.equal(await cached(page, 'i18n/en.js'), false, 'it was there before: this proves nothing');
  await page.evaluate(() => fetch('i18n/en.js').then((r) => r.text()));
  await waitCached(page, 'i18n/en.js');
  // The click takes it: this page and the other one reload, and only the new version's cache is left. Offline, so
  // that the card can only open if the install copied the detail, the maps and the videos from the old version.
  await offline(context);
  await Promise.all([page.waitForEvent('load'), second.waitForEvent('load'), notice.getByRole('button', { name: 'Recargar' }).click()]);
  await seesTheSite(page);
  for (const rel of ['data.detail.json', 'maps/mundo-antiguo.webp', 'i18n/en.js']) assert.ok(await cached(page, rel), `${rel} was not copied to the new version`);
  assert.equal(await page.evaluate(() => window.__same), undefined);
  assert.equal(await second.evaluate(() => window.__same), undefined);
  const after = (await page.evaluate(() => caches.keys())).filter((k) => k.startsWith('biblical-atlas-v-'));
  assert.equal(after.length, 1);
  assert.ok(after[0].endsWith('-2') && !before.includes(after[0]), after.join());
  assert.equal(await page.locator('#nueva-version').count(), 0);
  assert.deepEqual(page.errors, []);
});

test('a file kept while the new version waited, and changed, is still fetched after a visit cut short', async () => {
  const context = await newContext();
  const page = await newPage(context);
  await page.goto(`${base}index.html#${CARD}`);
  await started(page);
  await controlled(page);
  await waitFilled(page);
  deploy('i18n/en.js', fs.readFileSync(path.join(SITE_DIR, 'i18n/en.js'), 'utf8') + '\n// new\n');
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
  const notice = page.locator('#nueva-version');
  await notice.waitFor();
  // The old version keeps the English of before while the new one waits, and the server stops giving the new one.
  server.overrides.delete('/i18n/en.js');
  await page.evaluate(() => fetch('i18n/en.js').then((r) => r.text()));
  await waitCached(page, 'i18n/en.js');
  const body = fs.readFileSync(path.join(SITE_DIR, 'i18n/en.js'), 'utf8') + '\n// new\n';
  server.refused.add('/i18n/en.js');
  await Promise.all([page.waitForEvent('load'), notice.getByRole('button', { name: 'Recargar' }).click()]);
  await controlled(page);
  for (let i = 0; i < 100 && server.asked.filter((x) => x === '/i18n/en.js').length < 2; i++) await page.waitForTimeout(100);
  await page.waitForTimeout(500);
  assert.equal(await cached(page, 'i18n/en.js'), false, 'it came after all: this proves nothing');
  // The browser stops the worker between two visits: what it had in memory is gone.
  const cdp = await browser.newBrowserCDPSession();
  for (const x of (await cdp.send('Target.getTargets')).targetInfos) if (x.type === 'service_worker') await cdp.send('Target.closeTarget', { targetId: x.targetId });
  server.refused.clear();
  server.overrides.set('/i18n/en.js', body);
  await page.goto('about:blank');
  await page.goto(`${base}index.html#${CARD}`);
  await started(page);
  await waitCached(page, 'i18n/en.js');
  // The worker looks at the rest of its files before it deletes the list, so the list goes a little after the file comes.
  const listed = () => page.evaluate(async () => { for (const k of await caches.keys()) if ((await (await caches.open(k)).keys()).some((r) => r.url.endsWith('/.late'))) return true; return false; });
  for (let i = 0; i < 100 && await listed(); i++) await page.waitForTimeout(100);
  assert.equal(await listed(), false, 'the list is still there');
});

/** A deploy that changes `rel`: the new file, and a manifest with its fingerprint and another version. */
function deploy(rel, body) {
  const box = { self: {} };
  vm.runInNewContext(fs.readFileSync(path.join(SITE_DIR, 'sw-manifest.js'), 'utf8'), box);
  const m = box.self.SW_MANIFEST;
  m.files[rel] = createHash('sha256').update(body).digest('hex');
  m.version += '-3';
  server.overrides.set(`/${rel}`, body);
  server.overrides.set('/sw-manifest.js', `self.SW_MANIFEST = ${JSON.stringify(m)};`);
}
test('an update with a file that does not come keeps the old version whole, and is offered only when it is whole too', async () => {
  const context = await newContext();
  const page = await newPage(context);
  await page.goto(`${base}index.html#${CARD}`);
  await seesTheSite(page);
  await controlled(page);
  await waitFilled(page);
  const versions = () => page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith('biblical-atlas-v-')));
  const old = await versions();
  const detail = JSON.parse(fs.readFileSync(path.join(SITE_DIR, 'data.detail.json'), 'utf8'));
  detail.personas.pablo.razon = 'La razón de la versión nueva.';
  deploy('data.detail.json', JSON.stringify(detail));
  server.refused.add('/data.detail.json');
  server.asked = [];
  // The page of the version before may ask for nothing: the worker alone decides (the live site never sent «fill»).
  const outcome = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    await reg.update().catch(() => {});
    const w = reg.installing || reg.waiting;
    if (w) await new Promise((ok) => { if (['redundant', 'installed'].includes(w.state)) ok(); w.addEventListener('statechange', ok); });
    return w?.state;
  });
  assert.ok(server.asked.includes('/data.detail.json'), 'the update never asked for it: this test proves nothing');
  assert.equal(outcome, 'redundant');
  assert.equal(await page.locator('#nueva-version').count(), 0, 'an update that is not whole was offered');
  assert.deepEqual(await versions(), old, 'the failed install left its cache, or took the old one');
  await offline(context);
  await page.reload();
  await seesTheSite(page);
  // The file comes: the update is offered, and it opens offline with its texts.
  server.refused.clear();
  await offline(context, false);
  const notice = page.locator('#nueva-version');
  await notice.waitFor();
  await offline(context);
  await Promise.all([page.waitForEvent('load'), notice.getByRole('button', { name: 'Recargar' }).click()]);
  await page.locator('#panel-cuerpo .razon', { hasText: 'La razón de la versión nueva.' }).first().waitFor();
  assert.equal((await versions()).length, 1);
});

test('from file:// the site opens as before, with no worker', async () => {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...DESKTOP });
  await context.addInitScript(() => { try { localStorage.setItem('biblical-atlas:sin-conexion', '1'); } catch { /* none */ } });
  await context.route(/^https?:/, (r) => r.abort());
  const page = await newPage(context);
  await page.goto(`${pathToFileURL(path.join(SITE_DIR, 'index.html')).href}#${CARD}`);
  await started(page);
  assert.deepEqual(await page.evaluate(() => window.BE.chunks.loaded), ['whole']);
  await page.locator('#panel-cuerpo .razon', { hasText: D.personas.pablo.razon.slice(0, 40) }).first().waitFor();
  assert.ok(await page.locator('#linea-filas .m').count() > 0);
  await page.waitForTimeout(1000);
  assert.equal(await page.evaluate(() => !!navigator.serviceWorker?.controller), false);
  assert.ok(!page.warnings.some((w) => w.includes('Sin conexión')), page.warnings.join('\n'));
  assert.deepEqual(page.errors.filter((e) => !/tiles\.openfreemap|ERR_FAILED/.test(e)), []);
});

test('every file the three pages ask for when they open is in the lists of the worker', async () => {
  const { SHELL, REST } = workerLists();
  const lists = [...SHELL, ...REST];
  for (const rel of lists) assert.ok(fs.existsSync(path.join(SITE_DIR, rel)), `sw.js names ${rel}, which does not exist`);
  // Kept when first asked for: the English and the other maps. Not data.json: no page reads it (the calendar loads the
  // chunks too), so a page asking for it would download 9 MB the site does not need.
  const RUNTIME = /^(data\.[a-z]{2}\.json|maps\/.+|i18n\/.+|sw\.js|sw-manifest\.js)$/;
  const context = await newContext({ worker: false });
  const page = await newPage(context);
  for (const url of ['index.html', `index.html#${CARD}`, 'acerca.html', 'calendario.html']) {
    await page.goto(base + url);
    if (url.startsWith('index')) {
      await started(page);
      // The map comes after the page: a slow machine can be idle before it is asked for, and leaving would cancel it.
      for (let i = 0; i < 100 && !context.requests.some((u) => u.includes('/maplibre-gl.mjs')); i++) await page.waitForTimeout(100);
    }
    await page.waitForLoadState('networkidle');
  }
  const asked = new Set(context.requests.map((u) => (u.startsWith(base) ? decodeURIComponent(new URL(u).pathname.slice(1)) || 'index.html' : u.split('?')[0])));
  // The small file of a card is never kept: its texts are in data.detail.json, which is in the lists.
  assert.ok(lists.includes('data.detail.json'));
  const missing = [...asked].filter((u) => !u.startsWith('http') && !u.startsWith('cards/') && !RUNTIME.test(u) && !lists.includes(u));
  assert.deepEqual(missing, [], `asked for when a page opens, but in no list of sw.js: ${missing.join(', ')}`);
  assert.ok(asked.has('data.core.json') && asked.has('vendor/maplibre-gl/maplibre-gl.mjs'), [...asked].join('\n'));
  // What index.html names in its head comes with the install, or a new version could open without its code.
  const head = fs.readFileSync(path.join(SITE_DIR, 'index.html'), 'utf8').split('</head>')[0];
  const named = [...head.matchAll(/<link rel="stylesheet" href="([^"]+)"|<script[^>]* src="([^"]+)"/g)].map((m) => (m[1] || m[2]).split('?')[0]);
  assert.ok(named.length >= 2);
  assert.deepEqual(named.filter((rel) => !SHELL.includes(rel)), [], 'index.html loads it, but the install does not bring it');
});

test('a first visit cut short is completed by the next one', async () => {
  // The big files are refused, as when the reader leaves before they come: the worker is there, the site is not whole.
  const context = await newContext();
  const cut = /\/(data\.detail\.json|videos.*\.json|maps\/.*)$/;
  const page = await newPage(context);
  await context.route(cut, (r) => r.abort());
  await page.goto(`${base}index.html`);
  await started(page);
  await controlled(page);
  await waitCached(page, 'acerca.html');
  assert.ok((await notKept(page)).includes('videos.json'), 'the first visit kept everything: this test proves nothing');
  await page.close();
  await context.unroute(cut);
  const next = await newPage(context);
  await next.goto(`${base}acerca.html`);
  await waitFilled(next);
});

test('a visit that asks for the rest while the one before is still bringing it gets what that one could not', async () => {
  // Reload after a cut: the fill of the first visit goes on in the worker, and it already left behind what was refused.
  const context = await newContext();
  const cut = /\/(data\.detail\.json|maps\/.*)$/;
  let release;
  const held = new Promise((ok) => { release = ok; });
  await context.route(cut, (r) => r.abort());
  await context.route(/\/icon-512\.png$/, async (r) => { await held; await r.continue().catch(() => {}); });   // one file that takes long keeps it going
  const page = await newPage(context);
  await page.goto(`${base}index.html`);
  await started(page);
  await waitCached(page, 'videos-pasajes.json');   // the last of the list: all but the held file has been tried
  const left = await notKept(page);
  assert.ok(left.includes('data.detail.json') && left.includes('icon-512.png'), `this test proves nothing: ${left}`);
  // Counted in the worker, after its own listener: a page that has sent the message does not say that it has arrived.
  const worker = context.serviceWorkers().find((w) => w.url().endsWith('/sw.js'));
  await worker.evaluate(() => { self.fillsAsked = 0; self.addEventListener('message', (e) => { if (e.data?.type === 'fill') self.fillsAsked++; }); });
  await page.close();
  await context.unroute(cut);
  const next = await newPage(context);
  await next.goto(`${base}acerca.html`);
  for (let i = 0; i < 300 && !(await worker.evaluate(() => self.fillsAsked)); i++) await next.waitForTimeout(200);
  assert.equal(await worker.evaluate(() => self.fillsAsked), 1, 'the second visit never asked the worker');
  assert.ok((await notKept(next)).includes('icon-512.png'), 'the first fill ended before the second visit asked');
  release();
  await waitFilled(next);
});

test('a fill that fails while another visit has asked still gives that visit its own round', async () => {
  // sw.js alone, in node:vm: the cache cannot be opened the first time (no room, a closed profile), and then it can.
  const listeners = {}, opened = [];
  const self = { location: 'http://x/sw.js', addEventListener: (type, f) => { listeners[type] = f; } };
  const box = { self, URL, Response, console, importScripts() { vm.runInContext(fs.readFileSync(path.join(SITE_DIR, 'sw-manifest.js'), 'utf8'), box); },
    caches: { open: () => new Promise((ok, fail) => { opened.push({ ok, fail }); }) } };
  vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(SITE_DIR, 'sw.js'), 'utf8'), box);
  const ask = () => { let done; listeners.message({ data: { type: 'fill' }, waitUntil: (p) => { done = p; } }); return done.then(() => 'done', (err) => err.message); };
  const turn = () => new Promise((ok) => { setTimeout(ok); });
  const whole = { match: async (url) => (String(url).endsWith('.late') ? undefined : new Response('')) };
  const first = ask(), second = ask();
  opened[0].fail(new Error('no room'));
  await turn();
  assert.equal(opened.length, 2, 'the round of the second visit never began');
  opened[1].ok(whole);
  assert.deepEqual([await first, await second], ['done', 'done']);
  // With nobody else asking, the failure is said, and the next visit begins again.
  const third = ask();
  opened[2].fail(new Error('no room'));
  assert.equal(await third, 'no room');
  const fourth = ask();
  opened[3].ok(whole);
  assert.equal(await fourth, 'done');
});
