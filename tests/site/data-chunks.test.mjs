// The data in two chunks (site/js/data-chunks.js, docs/development.md «Los trozos de los datos»), tested in a real
// headless browser: the site opens with data.core.json and asks for data.detail.json once, whoever needs it first; a
// card waits for the detail and says so, while the map, the timeline and the search do not; a failed detail is said in
// the card, not thrown; in English the detail gets its English too; file:// and a folder with no core still load the
// whole data.json; and the map, the timeline,
// «Mientras tanto», «Ahora» and the landing painted from the core alone are the same as painted from the whole
// data.json. The last test opens every view with the chunks and counts the console errors.
// MapLibre comes from unpkg.com, so the map tests need the network for it; every other host is blocked.
//
// Run from the root of the repository, one browser at a time:
//   node --test --test-concurrency=1 tests/site/data-chunks.test.mjs
// Needs playwright-core with a Chromium (importable, or PLAYWRIGHT_CORE=<path to playwright-core>) and the data built
// into site/ with python3 scripts/build.py (data.json, data.js, data.core.json, data.detail.json, stats.json).
// BE_SITE_DIR=<dir> tests another copy of the site. Hosts other than the local server and unpkg.com are blocked.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { sourceIndex } from './source-index.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SITE_DIR = path.resolve(process.env.BE_SITE_DIR || path.join(ROOT, 'site'));
const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 430, height: 900 }, isMobile: true, hasTouch: true };
// A folder with only data.json, as one compiled before the chunks: served at _local/entero/.
const WHOLE = '_local/entero/data.json';

function loadChromium() {
  const req = createRequire(import.meta.url);
  const tries = [process.env.PLAYWRIGHT_CORE, process.env.PLAYWRIGHT_MODULE_DIR, 'playwright-core', 'playwright'].filter(Boolean);
  for (const t of tries) { try { const m = req(t); if (m.chromium) return m.chromium; } catch { /* next */ } }
  throw new Error('playwright-core not found: run with `npx -y -p playwright-core@1 node --test tests/site/data-chunks.test.mjs`.');
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
function serve(dir) {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = rel === `/${WHOLE}` ? path.join(dir, 'data.json') : path.join(dir, rel.endsWith('/') ? `${rel}index.html` : rel);
    if (!file.startsWith(dir) || rel.startsWith('/_local/') && rel !== `/${WHOLE}`) { res.writeHead(404); res.end(); return; }
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

let browser, server, base, D;
before(async () => {
  for (const f of ['data.json', 'data.js', 'data.core.json', 'data.detail.json']) {
    assert.ok(fs.existsSync(path.join(SITE_DIR, f)), `${SITE_DIR}/${f} is missing: run python3 scripts/build.py first.`);
  }
  D = JSON.parse(fs.readFileSync(path.join(SITE_DIR, 'data.json'), 'utf8'));
  server = await serve(SITE_DIR);
  base = `http://127.0.0.1:${server.address().port}/`;
  const chromium = loadChromium();
  const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--allow-file-access-from-files'];
  try { browser = await chromium.launch({ headless: true, args }); }
  catch { browser = await chromium.launch({ headless: true, args, channel: 'chrome' }); }
});
afterEach(async () => { for (const c of browser?.contexts() || []) await c.close().catch(() => {}); });
after(async () => { await browser?.close(); server?.close(); });

/** Opens the site with a request log, page errors and console errors from our own files. `detail` decides what the
    detail request gets: 'pass', 'abort' or a promise that releases it. The small file of one card (cards/, only on the
    published site) never comes: these tests are about the detail, and first-load.test.mjs has the cards. */
async function openPage({ screen = DESKTOP, url = 'index.html', hash = '', detail = 'pass', wait = true, routes = null } = {}) {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...screen });
  context.setDefaultTimeout(10000);
  const page = await context.newPage();
  page.requests = [];
  page.pageErrors = [];
  page.consoleErrors = [];
  page.events = [];   // «ask /data.core.json», «got /data.core.json», in the order they happen
  page.on('request', (r) => { page.requests.push(new URL(r.url()).pathname); page.events.push(`ask ${new URL(r.url()).pathname}`); });
  page.on('requestfinished', (r) => page.events.push(`got ${new URL(r.url()).pathname}`));
  page.on('pageerror', (e) => page.pageErrors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && (m.location().url || '').startsWith(base)) page.consoleErrors.push(m.text()); });
  await page.route((u) => !u.href.startsWith(base) && !u.hostname.endsWith('unpkg.com'), (r) => r.abort());   // MapLibre comes from unpkg
  await page.route('**/cards/*.json', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  if (detail !== 'pass') {
    await page.route('**/data.detail.json', async (r) => {
      if (detail === 'abort') return r.abort();
      await detail;
      return r.continue();
    });
  }
  if (routes) await routes(page);
  await page.goto(`${base}${url}${hash ? `#${hash}` : ''}`);
  if (wait) await page.waitForFunction(() => window.BE?.D && window.__be, null, { timeout: 30000 });
  return page;
}
const frames = (page, n = 3) => page.evaluate((k) => new Promise((ok) => { const f = () => (k-- ? requestAnimationFrame(f) : ok()); f(); }), n);
/** Waits until the map stands still: a jump in time reframes it 300 ms later, and the labels and groups are laid out
    when it stops. */
const settle = async (page) => {
  await page.waitForTimeout(400);
  await page.waitForFunction(() => { const m = window.__be.map; return !m || (!m.isMoving() && m.loaded()); }, null, { timeout: 30000 });
  await frames(page, 6);
};
const count = (page, file) => page.requests.filter((p) => p.endsWith(`/${file}`)).length;
const panelText = (page) => page.locator('#panel-cuerpo').textContent();

test('the site opens with the core and asks for the detail once, whoever needs it first', async () => {
  // The detail is held back, so every requester asks while it is still on its way: the map, the card, the graph,
  // two direct calls and the search on top. (An address with a card waits for the detail to start: see below.)
  let release;
  const held = new Promise((ok) => { release = ok; });
  const page = await openPage({ hash: 't=50.3000', detail: held });
  await page.evaluate(() => { window.location.hash = 'sel=persona:pablo&t=50.3000'; });
  await page.evaluate(() => { window.BE.grafo.abrir('pablo'); window.BE.chunks.load(); window.BE.chunks.load(); });
  await page.locator('#vista-grafo [role="status"]', { hasText: 'Cargando el grafo' }).waitFor();
  await page.locator('#q').fill('Bernabé');
  await page.locator('#resultados [data-i]').first().waitFor();
  await frames(page);
  assert.deepEqual(await page.evaluate(() => window.BE.chunks.loaded), [], 'the detail arrived before it was released');
  release();
  await page.locator('#panel-cuerpo .razon', { hasText: D.personas.pablo.razon.slice(0, 40) }).first().waitFor();
  await page.locator('#vista-grafo [data-gnodo-sel], #vista-grafo [data-grafo-centro]').first().waitFor();
  await page.evaluate(() => window.BE.conexion.abrir('persona:pablo', 'persona:bernabe'));
  await frames(page);
  assert.equal(count(page, 'data.core.json'), 1);
  assert.equal(count(page, 'data.detail.json'), 1, page.requests.filter((p) => p.includes('data')).join(', '));
  assert.equal(count(page, 'data.json'), 0);
  assert.deepEqual(await page.evaluate(() => window.BE.chunks.loaded), ['detail']);
  assert.deepEqual([...page.pageErrors, ...page.consoleErrors], []);
});

test('an address that opens a card asks for the detail at the same time as the core, and starts with both', async () => {
  // The site starts when both have arrived, as it did with data.json: if the map started with the core alone, its
  // downloads would share the line with the detail and the card would come later. So the card never says «Cargando»,
  // even with the detail 1.5 s behind the core.
  // The core is slow too: the page asks for it from its head (js/data-preload.js), and on this server it could be there
  // before the application runs.
  const slowCore = (p) => p.route('**/data.core.json', async (r) => { await new Promise((ok) => setTimeout(ok, 1000)); return r.continue(); });
  const page = await openPage({ hash: 'sel=persona:pablo&t=50.3000', routes: async (p) => {
    await slowCore(p);
    await p.route('**/data.detail.json', async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); return r.continue(); });
    await p.addInitScript(() => {
      window.__busy = 0;
      new MutationObserver(() => { if (window.BE?.D && document.querySelector('#panel-cuerpo [aria-busy="true"]')) window.__busy++; })   // before the data the page itself says «Cargando…»
        .observe(document, { childList: true, subtree: true });
    });
  } });
  await page.locator('#panel-cuerpo .razon', { hasText: D.personas.pablo.razon.slice(0, 40) }).first().waitFor();
  assert.equal(await page.evaluate(() => window.__busy), 0, 'the card said «Cargando la ficha…» first');
  const at = (p, e) => p.events.indexOf(e);
  assert.ok(at(page, 'ask /data.detail.json') >= 0 && at(page, 'ask /data.detail.json') < at(page, 'got /data.core.json'), page.events.join(', '));
  // Without a card in the address, the detail waits for the map (or for whoever needs it first): never before the core.
  const map = await openPage({ hash: 't=50.3000' });
  await map.waitForFunction(() => window.BE.chunks.loaded.length, null, { timeout: 30000 });
  assert.ok(at(map, 'ask /data.detail.json') > at(map, 'got /data.core.json'), map.events.join(', '));
  // A passage link (#p=, passage-link.js) opens the first card that cites it: the same rule.
  const passage = await openPage({ hash: 'p=Hch16:1', routes: slowCore });
  await passage.waitForFunction(() => window.BE.chunks.loaded.length, null, { timeout: 30000 });
  assert.ok(at(passage, 'ask /data.detail.json') >= 0 && at(passage, 'ask /data.detail.json') < at(passage, 'got /data.core.json'), passage.events.join(', '));
  assert.deepEqual([...page.pageErrors, ...page.consoleErrors, ...map.pageErrors, ...passage.pageErrors, ...passage.consoleErrors], []);
});

test('a map that never stops moving still gets the detail when it loads, once', async () => {
  // From the moment the map exists it never stands still: a slow zoom, started again in a microtask whenever the site
  // stops it, so no frame is drawn with the map at rest. «idle» never fires, and the cap of data-chunks.js is dropped
  // here (the next test has it): the detail has to come with «load».
  const page = await openPage({ hash: 't=50.3000', routes: (p) => p.addInitScript(() => {
    const later = window.setTimeout;
    window.__cap = 0;
    window.setTimeout = function (f, ms, ...rest) {
      if (ms === 3000 && /data-chunks\.js|js\/app\.[\w.]*js/.test(new Error().stack)) { window.__cap++; return later(() => {}, 0); }
      return later.call(this, f, ms, ...rest);
    };
    window.__idle = 0;
    window.__still = 0;   // times the endless move found the map at rest
    const keep = (m) => {
      if (m.isMoving()) return;
      window.__still++;
      m.easeTo({ zoom: m.getZoom() + (window.__still % 2 ? 0.4 : -0.4), duration: 60000, easing: (x) => x });
    };
    const wait = () => {
      const m = window.BE?.mapa?.gl;
      if (!m) { requestAnimationFrame(wait); return; }
      m.on('idle', () => { window.__idle++; });
      m.on('moveend', () => queueMicrotask(() => keep(m)));
      keep(m);
    };
    wait();
  }) });
  await page.waitForFunction(() => window.BE.chunks.loaded.length, null, { timeout: 15000 });
  assert.deepEqual(await page.evaluate(() => window.BE.chunks.loaded), ['detail']);
  assert.equal(await page.evaluate(() => window.__idle), 0, 'the map stood still: this test proves nothing');
  assert.equal(await page.evaluate(() => window.__cap), 1, 'the cap was not dropped: this test proves nothing');
  assert.equal(await page.evaluate(() => window.BE.mapa.gl.isMoving()), true);
  // A while later, nobody asked again.
  await page.waitForTimeout(3500);
  assert.equal(count(page, 'data.detail.json'), 1, page.requests.filter((r) => r.includes('data')).join(', '));
  assert.deepEqual([...page.pageErrors, ...page.consoleErrors], []);
});

test('a map whose style never arrives gets the detail after the cap of about 3 s, once', async () => {
  // The style of the map of today is held, in an address that opens it: the map never loads, so neither «load» nor
  // «idle» fires.
  let release;
  const held = new Promise((ok) => { release = ok; });
  const page = await openPage({ hash: 't=50.3000&mapa=actual', routes: (p) =>
    p.route('https://tiles.openfreemap.org/**', async (r) => { await held; return r.abort(); }) });
  const t0 = await page.evaluate(() => performance.now());
  await page.waitForFunction(() => window.BE.chunks.loaded.length, null, { timeout: 15000 });
  const waited = (await page.evaluate(() => performance.now())) - t0;
  assert.deepEqual(await page.evaluate(() => window.BE.chunks.loaded), ['detail']);
  assert.equal(await page.evaluate(() => window.BE.mapa.gl.loaded()), false, 'the map loaded: this test proves nothing');
  assert.ok(waited > 2000 && waited < 6000, `the detail came ${Math.round(waited)} ms after the start`);
  await page.waitForTimeout(1000);
  assert.equal(count(page, 'data.detail.json'), 1);
  release();
  assert.deepEqual([...page.pageErrors, ...page.consoleErrors], []);
});

test('a card waits for the detail, says so, and paints when it arrives; the search does not wait', async () => {
  let release;
  const held = new Promise((ok) => { release = ok; });
  const page = await openPage({ hash: 't=50.3000', detail: held });
  await page.evaluate(() => { window.location.hash = 'sel=persona:pablo&t=50.3000'; });
  await frames(page);
  const busy = page.locator('#panel-cuerpo [role="status"][aria-busy="true"]');
  assert.equal((await busy.textContent()).trim(), 'Cargando la ficha…');
  assert.ok(!(await panelText(page)).includes(D.personas.pablo.razon), 'the reason showed before the detail arrived');
  // The map and the timeline did not wait: Pablo is already highlighted.
  assert.equal(await page.evaluate(() => window.BE.E.sel?.id), 'pablo');
  assert.ok(await page.locator('#linea-filas .m').count() > 0);
  // Nor does the search: it answers with the core, and the line that tells two namesakes apart comes with the detail.
  await page.locator('#q').fill('Zacarías');
  await page.locator('#resultados [data-i]').first().waitFor();
  assert.equal(count(page, 'data.detail.json'), 1);
  release();
  await page.locator('#panel-cuerpo .razon', { hasText: D.personas.pablo.razon.slice(0, 40) }).first().waitFor();
  assert.equal(await busy.count(), 0);
  assert.ok((await panelText(page)).includes(D.personas.pablo.resumen), 'the summary of the card is missing');
  assert.equal(count(page, 'data.detail.json'), 1);
  assert.deepEqual([...page.pageErrors, ...page.consoleErrors], []);
});

test('the card of an event says what the text does not say, which comes with the detail', async () => {
  const said = D.eventos.filter((e) => e.no_afirmamos?.length);
  assert.ok(said.length > 0, 'no event says what the text does not: this test proves nothing');
  const core = JSON.parse(fs.readFileSync(path.join(SITE_DIR, 'data.core.json'), 'utf8'));
  assert.deepEqual(core.eventos.filter((e) => e.no_afirmamos).map((e) => e.id), [], 'a text that only the card reads makes the core heavier');
  const page = await openPage({ hash: `sel=evento:${said[0].id}` });
  for (const e of said) {
    await page.evaluate((id) => BE.seleccionar({ tipo: 'evento', id }), e.id);
    await page.locator('#panel-cuerpo .be-card__title', { hasText: e.titulo }).waitFor();
    const block = page.locator('#panel-cuerpo .ficha-sec', { has: page.getByRole('heading', { name: 'Lo que el texto no dice' }) });
    assert.deepEqual(await block.locator('li').allTextContents(), e.no_afirmamos, `${e.id}: the card hides what we do not know`);
  }
  // An event with nothing to say there has no empty block.
  const plain = D.eventos.find((e) => !e.no_afirmamos?.length);
  await page.evaluate((id) => BE.seleccionar({ tipo: 'evento', id }), plain.id);
  await page.locator('#panel-cuerpo .be-card__title', { hasText: plain.titulo }).waitFor();
  assert.equal(await page.locator('#panel-cuerpo .no-sabemos').count(), 0);
  assert.deepEqual([...page.pageErrors, ...page.consoleErrors], []);
});

test('a person chosen before the detail arrives gets the places that only the detail ties to them', async () => {
  let release;
  const held = new Promise((ok) => { release = ok; });
  const page = await openPage({ hash: 't=-900', detail: held });
  await settle(page);
  // Ethbaal: that he was king of Sidon (offices) is in the detail.
  await page.evaluate(() => { window.location.hash = 'sel=persona:etbaal&t=-900'; });
  await page.waitForFunction(() => window.BE.E.sel?.id === 'etbaal');
  await page.evaluate(() => window.__be.map.jumpTo({ center: [35.4, 33.5], zoom: 8 }));
  await frames(page, 6);
  const lit = () => page.evaluate(() => ({ places: [...window.BE.E.resaltado.lugares], drawn: !!document.querySelector('.marca-lugar.resaltado[data-sel="lugar:sidon"]')?.checkVisibility() }));
  assert.deepEqual(await lit(), { places: [], drawn: false }, 'the core already ties him to Sidon: this test proves nothing');
  release();
  await page.waitForFunction(() => window.BE.chunks.loaded.length);
  await page.waitForFunction(() => document.querySelector('.marca-lugar.resaltado[data-sel="lugar:sidon"]'), null, { timeout: 5000 }).catch(() => {});
  assert.deepEqual(await lit(), { places: ['sidon'], drawn: true });
  assert.deepEqual([...page.pageErrors, ...page.consoleErrors], []);
});

test('with nothing chosen, «Ahora mismo» paints with the core and again when the detail arrives', async () => {
  // #t=50.3000 is where «Explorar» on the landing leads: the stop at Samotracia, whose card reads the summary of the
  // place, of each companion and the reason of the stop, all in the detail. Painted with the core alone, it has to be
  // painted again when the detail arrives, with no other change to its key.
  let release;
  const held = new Promise((ok) => { release = ok; });
  const page = await openPage({ hash: 't=50.3000', detail: held });
  const whole = await openPage({ url: `index.html?datos=${WHOLE}`, hash: 't=50.3000' });
  await frames(page); await frames(whole);
  const before = await panelText(page), full = await panelText(whole);
  assert.ok(full.includes(D.lugares.samotracia.resumen.slice(0, 40)), 'the whole data does not show the stop at Samotracia');
  assert.ok(!before.includes(D.lugares.samotracia.resumen.slice(0, 40)), 'the summary showed before the detail arrived');
  release();
  await page.waitForFunction(() => window.BE.chunks.loaded.length);
  await frames(page);
  assert.equal((await panelText(page)).replace(/\s+/g, ' '), full.replace(/\s+/g, ' '));
  assert.deepEqual([...page.pageErrors, ...page.consoleErrors], []);
});

test('a detail that fails is said in the card, with no page error, and the map keeps working', async () => {
  const page = await openPage({ hash: 'sel=lugar:corinto&t=50.3000', detail: 'abort' });
  await page.locator('#panel-cuerpo [role="status"]', { hasText: 'No se pudieron cargar los textos de esta ficha' }).waitFor();
  await page.evaluate(() => window.BE.setT(60));
  await frames(page);
  assert.ok(await page.locator('#linea-filas .m').count() > 0);
  assert.deepEqual(page.pageErrors, []);
});

test('a detail that fails is said without file names, in the card and in the graph, and the button brings it', async () => {
  let broken = true;
  const page = await openPage({ hash: 'sel=persona:pablo&t=50.3000', routes: (p) =>
    p.route('**/data.detail.json', (r) => (broken ? r.fulfill({ status: 500, body: '' }) : r.continue())) });
  const card = page.locator('#panel-cuerpo'), graph = page.locator('#vista-grafo');
  await card.locator('[data-detail-retry]').waitFor();
  assert.equal((await card.locator('[role="status"]').textContent()).trim(), 'No se pudieron cargar los textos de esta ficha.');
  await page.evaluate(() => window.BE.grafo.abrir('pablo'));
  await graph.locator('[data-detail-retry]').waitFor();
  assert.equal((await graph.locator('[role="status"]').textContent()).trim(), 'No se pudo cargar el grafo.');
  // Pressed while it still fails, the words and the button come back; then it brings the graph and the card.
  await graph.locator('[data-detail-retry]').click();
  await page.waitForFunction(() => window.BE.chunks.failed);
  await graph.locator('[data-detail-retry]').waitFor();
  broken = false;
  await graph.locator('[data-detail-retry]').click();
  await graph.locator('[data-gnodo-sel], [data-grafo-centro]').first().waitFor();
  await card.locator('.razon', { hasText: D.personas.pablo.razon.slice(0, 40) }).first().waitFor({ state: 'attached' });
  assert.deepEqual(page.pageErrors, []);
});

test('no date says «tiempo narrativo», before and after the detail, and the rest of its bracket stays', async () => {
  let release;
  const held = new Promise((ok) => { release = ok; });
  const page = await openPage({ hash: 't=-606.5', detail: held });
  const dates = () => page.evaluate(() => {
    const found = [];
    const look = (x) => { for (const [k, v] of Object.entries(x || {})) { if (k === 'texto' && typeof v === 'string') found.push(v); else if (v && typeof v === 'object') look(v); } };
    look(window.BE.D);
    return { bad: found.filter((x) => /tiempo narrativo|\(\s*\)|\s$/i.test(x)), goliath: window.BE.D.eventos.find((e) => e.id === 'david-mata-a-goliat').fecha.texto };
  });
  const raw = D.eventos.find((e) => e.id === 'david-mata-a-goliat').fecha.texto;
  assert.match(raw, /\(tiempo narrativo: /, 'the event no longer proves anything');
  const early = await dates();
  assert.deepEqual(early, { bad: [], goliath: raw.replace('tiempo narrativo: ', '') });
  release();
  await page.waitForFunction(() => window.BE.chunks.loaded.length);
  assert.deepEqual(await dates(), early);
});

test('after a failed detail, nobody asks again for RETRY_MS (5 s); the next card after that does, and paints', async () => {
  let asked = 0;
  const page = await openPage({ hash: 't=50.3000', routes: (p) =>
    p.route('**/data.detail.json', (r) => (++asked === 1 ? r.abort() : r.continue())) });
  await page.waitForFunction(() => window.BE.chunks.failed, null, { timeout: 30000 });
  await page.evaluate(() => window.BE.seleccionar(window.BE.parseSel('lugar:filipos')));
  await page.locator('#panel-cuerpo [role="status"]', { hasText: 'No se pudieron cargar los textos de esta ficha' }).waitFor();
  assert.equal(count(page, 'data.detail.json'), 1, 'a card asked again before RETRY_MS');
  await page.waitForTimeout(5500);
  await page.evaluate(() => window.BE.seleccionar(window.BE.parseSel('lugar:corinto')));
  await page.locator('#panel-cuerpo .razon', { hasText: D.lugares.corinto.razon.slice(0, 40) }).first().waitFor();
  assert.equal(count(page, 'data.detail.json'), 2);
  assert.deepEqual(page.pageErrors, []);
});

test('the search, on top and on the landing, is redone with the line that tells namesakes apart when the detail arrives', async () => {
  // «Hijo de Jeroboán II» opens the `resumen` of one Zacarías, in the detail, and the kinship is the line that tells him
  // from his namesakes (BE.distinguishingLine): the lists answer without it, then with it.
  const line = D.personas['zacarias-de-israel'].resumen.split(' y ')[0];
  for (const [hash, box, list] of [['t=50.3000', '#q', '#resultados'], ['', '#portada-q', '#portada-lista']]) {
    let release;
    const held = new Promise((ok) => { release = ok; });
    const page = await openPage({ hash, detail: held });
    await page.locator(box).fill('Zacarías');
    await page.locator(`${list} [data-i], ${list} [role="option"]`).first().waitFor();
    await frames(page);
    assert.ok(!(await page.locator(list).textContent()).includes(line), `${box}: the line showed before the detail arrived`);
    release();
    await page.locator(list, { hasText: line }).waitFor();
    assert.deepEqual([...page.pageErrors, ...page.consoleErrors], []);
  }
});

test('in English, the detail that arrives after the core gets its English too', async () => {
  // language.js puts data.en.json over the core; the summary and the reason of Filipos come later, in Spanish, with
  // the detail, and the loader has to apply the layer again after merging it. The detail is held until the layer is
  // on the core, or it could be merged first and the test would pass without the second apply.
  const EN = JSON.parse(fs.readFileSync(path.join(SITE_DIR, 'data.en.json'), 'utf8')).lugares.filipos;
  let release;
  const held = new Promise((ok) => { release = ok; });
  const page = await openPage({ url: 'index.html?lang=en', hash: 't=50.3000', detail: held });
  await page.waitForFunction((name) => window.BE.D.lugares.filipos.nombre === name, EN.nombre);
  await page.evaluate(() => { window.location.hash = 'sel=lugar:filipos&t=50.3000'; });
  assert.deepEqual(await page.evaluate(() => window.BE.chunks.loaded), []);
  release();
  await page.locator('#panel-cuerpo .be-card__body', { hasText: EN.resumen.slice(0, 40) }).first().waitFor();
  const f = await page.evaluate(() => { const l = window.BE.D.lugares.filipos; return { resumen: l.resumen, razon: l.razon }; });
  assert.deepEqual(f, { resumen: EN.resumen, razon: EN.razon });
  assert.equal(count(page, 'data.detail.json'), 1);
  assert.deepEqual([...page.pageErrors, ...page.consoleErrors], []);
});

test('in English, a detail merged before the later scripts run leaves the English display to the start', async () => {
  // ficha.js arrives 2.5 s late, so the core and the detail are both merged before the scripts after it run. If the
  // loader applied the layer then, language.js would wrap the citations before ficha.js replaces them, for good.
  const page = await openPage({ url: 'index.html?lang=en', hash: 'sel=persona:pablo&t=50.3000', routes: async (p) => {
    await p.route('**/index.html?*', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: sourceIndex(SITE_DIR) }));
    await p.route('**/js/ficha.js', async (r) => { await new Promise((ok) => setTimeout(ok, 2500)); return r.continue(); });
  } });
  assert.equal(count(page, 'ficha.js'), 1, 'ficha.js was not delayed: this test proves nothing');
  await page.locator('#panel-cuerpo .razon').first().waitFor();
  // Acts is one of the books the English layer translates (data.en.json, libros): «Hch 21:39» reads «Ac 21:39».
  const refs = await page.locator('#panel-cuerpo a.be-ref').evaluateAll((as) => as.map((a) => `${a.textContent} ${a.href}`));
  assert.ok(refs.some((r) => r.startsWith('Ac ') && r.includes('jw.org/en/')), 'no citation of Acts in English');
  assert.deepEqual(refs.filter((r) => r.startsWith('Hch ') || r.includes('/libros/hechos/')), [], 'a citation of Acts stayed in Spanish');
  assert.deepEqual([...page.pageErrors, ...page.consoleErrors], []);
});

test('from file:// the site loads data.js whole and a card opens with its texts', async () => {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...DESKTOP });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https?:/, (r) => r.abort());
  await page.goto(`${pathToFileURL(path.join(SITE_DIR, 'index.html')).href}#sel=persona:pablo&t=50.3000`);
  await page.waitForFunction(() => window.BE?.D && window.__be, null, { timeout: 30000 });
  assert.deepEqual(await page.evaluate(() => window.BE.chunks.loaded), ['whole']);
  await page.locator('#panel-cuerpo .razon', { hasText: D.personas.pablo.razon.slice(0, 40) }).first().waitFor();
  for (const id of ['antioquia-de-siria', 'corinto']) {   // the second one too: the first card asks for the list
    await page.evaluate((x) => BE.seleccionar({ tipo: 'lugar', id: x }), id);
    await page.locator('#panel-cuerpo h2', { hasText: D.lugares[id].nombre }).first().waitFor();
    await page.locator('#panel-cuerpo', { hasText: 'La lista de vídeos se ve al abrir el sitio con un servidor local' }).waitFor({ timeout: 5000 });
  }
  assert.deepEqual(errors, []);
});

test('a ?datos= folder with no core loads its data.json whole', async () => {
  const page = await openPage({ url: `index.html?datos=${WHOLE}`, hash: 't=50.3000' });
  assert.deepEqual(await page.evaluate(() => window.BE.chunks.loaded), ['whole']);
  await page.evaluate(() => window.BE.seleccionar(window.BE.parseSel('persona:pablo')));
  await page.locator('#panel-cuerpo .razon', { hasText: D.personas.pablo.razon.slice(0, 40) }).first().waitFor();
  assert.equal(count(page, 'data.core.json'), 1);   // asked, 404
  assert.equal(count(page, 'data.json'), 1);
  assert.equal(count(page, 'data.detail.json'), 0);
  assert.deepEqual(page.pageErrors, []);
});

/** What the views that open first paint: the timeline marks, the map's GeoJSON sources, markers and legend,
    «Mientras tanto», the «Ahora» panel when nothing is chosen, and the landing. */
const snapshot = (page) => page.evaluate(() => {
  const map = window.__be.map;
  const sources = {};
  for (const [id, s] of Object.entries(map?.getStyle?.()?.sources || {})) {
    if (s.type === 'geojson') sources[id] = JSON.stringify(map.getSource(id).serialize().data);
  }
  const text = (q) => document.querySelector(q)?.textContent.replace(/\s+/g, ' ').trim() || '';
  return {
    timeline: document.querySelector('#linea-filas')?.innerHTML || '',
    sources,
    markers: [...document.querySelectorAll('.maplibregl-marker')].map((m) => `${m.textContent.trim()}|${m.getAttribute('aria-label') || m.querySelector('[aria-label]')?.getAttribute('aria-label') || ''}`).sort(),
    leyenda: text('#leyenda'),
    // Without the summary, which comes with the detail (the next test has it).
    mientras: [...document.querySelectorAll('#mientras > :not(p)')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()).join('|'),
    panel: window.BE.E.sel ? '' : text('#panel-cuerpo'),
    landing: `${text('#portada-cifras')}|${text('#portada-epocas')}|${text('#portada-recorridos')}`,
  };
});

for (const [name, screen] of [['desktop', DESKTOP], ['phone', PHONE]]) {
  test(`${name}: the map, the timeline and the landing painted from the core are the ones painted from the whole data`, async () => {
    // core: the detail never arrives. whole: data.json from the start, as before the chunks.
    const core = await openPage({ screen, detail: 'abort' });
    const whole = await openPage({ screen, url: `index.html?datos=${WHOLE}` });
    // On the phone the sheet is as tall as its card, and it covers the map. Without the texts it is shorter, so more signs are
    // in sight and the legend rightly names more (Felipe beside Pablo). The same height for both compares only the data.
    for (const p of [core, whole]) await p.addStyleTag({ content: '@media (max-width: 760px) { .be-app > .be-panel { min-height: var(--hoja-max) !important; } }' });
    await frames(core); await frames(whole);
    assert.equal((await snapshot(core)).landing, (await snapshot(whole)).landing);
    assert.match((await snapshot(core)).landing, /enlazados a [\d.]+ fuentes/);
    for (const p of [core, whole]) {
      await p.evaluate(() => { window.location.hash = 't=50.3000'; });
      await p.waitForFunction(() => !window.BE.portada?.abierta);
      if (screen === PHONE) await p.evaluate(() => document.querySelector('#linea-fecha').click());   // folded, it draws no lanes to compare
      await p.waitForFunction(() => window.__be.map?.loaded?.() && window.__be.map.getSource('be-rastro'), null, { timeout: 60000 });
    }
    const [t0, t1] = await core.evaluate(() => [window.BE.T_MIN, window.BE.T_MAX]);
    const views = [
      [null, 0.08], [null, 0.35], [null, 0.5031], [null, 0.97],
      ['persona:pablo', null], ['lugar:jerusalen', null], ['persona:abrahan', null], ['viaje:primer-viaje', null],
      // A journey from an area nobody places, which fades out, and an unknown place with its «?» and its legend rows.
      ['viaje:los-astrologos-de-oriente', null], ['lugar:sodoma', null],
    ];
    const seen = { sources: 0, mientras: 0, unknown: 0 };   // a comparison of two empty maps would prove nothing
    for (const [sel, f] of views) {
      for (const p of [core, whole]) {
        await p.evaluate(([s, t]) => {
          window.BE.seleccionar(s ? window.BE.parseSel(s) : null, { mover: true, encuadrar: false });
          if (t != null) window.BE.setT(t);
        }, [sel, f == null ? null : t0 + f * (t1 - t0)]);
      }
      await settle(core); await settle(whole);
      const sheet = (p) => p.evaluate(() => document.querySelector('#panel').offsetHeight);
      if (name === 'phone') assert.equal(await sheet(core), await sheet(whole), `${sel || f}: the sheets are not equal, so the legends cannot be compared`);
      const a = await snapshot(core), b = await snapshot(whole);
      for (const k of ['timeline', 'leyenda', 'mientras', 'panel']) assert.equal(a[k], b[k], `${sel || f}: ${k} differs`);
      assert.deepEqual(a.markers, b.markers, `${sel || f}: map markers differ`);
      assert.deepEqual(Object.keys(a.sources).sort(), Object.keys(b.sources).sort());
      for (const id of Object.keys(a.sources)) assert.equal(a.sources[id], b.sources[id], `${sel || f}: map source ${id} differs`);
      seen.sources += Object.keys(a.sources).length;
      if (a.mientras) seen.mientras++;
      if (a.markers.some((m) => m.includes('no se sabe con seguridad dónde estaba'))) seen.unknown++;
    }
    assert.ok(seen.sources > 0, 'the map painted no source: MapLibre did not load');
    assert.ok(seen.mientras > 0, '«Mientras tanto» never showed: the comparison did not cover it');
    assert.ok(seen.unknown > 0, 'no «?» showed: the comparison did not cover the unknown places');
    assert.deepEqual([...core.pageErrors, ...whole.pageErrors], []);
  });
}

test('«Mientras tanto» shows without its summary, and gets it when the detail arrives', async () => {
  let release;
  const held = new Promise((ok) => { release = ok; });
  const page = await openPage({ hash: 't=50.3000', detail: held });
  await page.waitForFunction(() => document.querySelectorAll('.maplibregl-marker').length > 0);
  // The first date of an event, going back from Paul's, at which the card shows.
  const shown = await page.evaluate(async () => {
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    for (const e of window.BE.D.eventos.toReversed()) {
      const v = window.BE.ventanaEvento(e);
      if (!v || v[1] - v[0] > 0.1) continue;
      window.BE.setT((v[0] + v[1]) / 2);
      await frame();
      if (document.querySelector('#mientras .mientras-titulo')) return true;
    }
    return false;
  });
  assert.ok(shown, '«Mientras tanto» never showed: this test proves nothing');
  assert.equal(await page.locator('#mientras p').count(), 0);
  const id = (await page.locator('#mientras .mientras-titulo').getAttribute('data-sel')).slice('evento:'.length);
  release();
  await page.locator('#mientras p').waitFor();
  assert.equal(await page.locator('#mientras p').textContent(), D.eventos.find((e) => e.id === id).resumen);
  assert.deepEqual([...page.pageErrors, ...page.consoleErrors], []);
});

test('every view opens with the chunks, with no console error', async () => {
  const st = JSON.parse(fs.readFileSync(path.join(SITE_DIR, 'stats.json'), 'utf8'));
  const page = await openPage();
  // The landing figures: the ones build.py writes for the README badges.
  const n = (k) => st[k].toLocaleString('es');
  assert.equal((await page.locator('#portada-cifras').textContent()).trim(),
    `${n('eventos')} sucesos, ${n('lugares')} lugares y ${n('personas')} personas, enlazados a ${n('fuentes')} fuentes y a ${n('capitulos')} capítulos de la Biblia.`);
  // The landing box answers once the detail is there.
  await page.locator('#portada-q').fill('Timoteo');
  await page.locator('#portada-lista [role="option"]').first().waitFor();
  // The map at several dates.
  await page.evaluate(() => { window.location.hash = 't=50.3000'; });
  for (const t of [10, 30, 50.3, 70, 95]) { await page.evaluate((x) => window.BE.setT(x), t); await frames(page); }
  // A person card with its graph.
  await page.evaluate(() => { window.location.hash = 'sel=persona:pedro&grafo=pedro'; });
  await page.locator('#panel-cuerpo .razon', { hasText: D.personas.pedro.razon.slice(0, 40) }).first().waitFor();
  await page.locator('#vista-grafo:not([hidden])').waitFor();
  assert.ok(await page.locator('#vista-grafo [data-gnodo-sel], #vista-grafo [data-grafo-centro]').count() > 0, 'the graph has no nodes');
  // The search on top.
  await page.evaluate(() => { window.location.hash = 't=50.3000'; });
  await page.locator('#q').fill('Filipos');
  await page.locator('#resultados [data-i]').first().waitFor();
  // A journey in reading mode.
  await page.evaluate(() => { window.location.hash = 'sel=viaje:primer-viaje&leer=hch-13'; });
  await page.locator('#vista-lectura:not([hidden])').waitFor();
  await page.locator('#panel-cuerpo .razon', { hasText: D.viajes.find((v) => v.id === 'primer-viaje').razon.slice(0, 30) }).first().waitFor();
  // A guided tour.
  await page.evaluate(() => { window.location.hash = 'sel=recorrido:cartas-y-ciudades&paso=1'; });
  await page.locator('.follow__at', { hasText: /^1 de / }).waitFor();
  await page.locator('#panel-cuerpo .por-que').waitFor();
  assert.equal(count(page, 'data.detail.json'), 1);
  assert.deepEqual([...page.pageErrors, ...page.consoleErrors], []);
  // The calendar page.
  const cal = await openPage({ url: 'calendario.html', wait: false });
  await cal.locator('.cal-fuentes a').first().waitFor();
  assert.deepEqual([...cal.pageErrors, ...cal.consoleErrors], []);
});

test('the calendar loads the two chunks, not data.json, and paints what data.json paints', async (t) => {
  // The same page painted three ways: from the chunks, from a folder with data.json only, and from file:// (data.js).
  // The bytes of data each one downloads go to the log.
  const bytes = (p) => { p.bodies = []; p.on('response', (r) => { if (/\/data[^/]*\.json$/.test(r.url())) p.bodies.push(r.body().then((b) => b.length, () => 0)); }); };
  const mb = async (p) => `${((await Promise.all(p.bodies)).reduce((a, n) => a + n, 0) / 1e6).toFixed(2)} MB`;
  const chunks = await openPage({ url: 'calendario.html', wait: false, routes: bytes });
  // The folder with data.json only answers 404 to both chunks, as it should: its console errors keep their URL, so
  // that those two, and only those two, can be told apart from a real error.
  const located = (p) => { bytes(p); p.located = []; p.on('console', (m) => { if (m.type() === 'error') p.located.push(`${m.text()} ${m.location().url}`); }); };
  const whole = await openPage({ url: `calendario.html?datos=${WHOLE}`, wait: false, routes: located });
  const context = await browser.newContext({ deviceScaleFactor: 1, ...DESKTOP });
  const file = await context.newPage();
  await file.route(/^https?:/, (r) => r.abort());
  await file.goto(pathToFileURL(path.join(SITE_DIR, 'calendario.html')).href);
  const painted = async (p) => {
    await p.locator('.cal-lista-fuentes a').first().waitFor({ timeout: 30000 });
    return p.evaluate(() => `${document.getElementById('indice').innerHTML}\n${document.getElementById('contenido').innerHTML}`);
  };
  const a = await painted(chunks);
  assert.equal(a, await painted(whole), 'the chunks paint another calendar than data.json');
  assert.equal(a, await painted(file), 'the chunks paint another calendar than data.js');
  // Every month is in the table, and every source the page cites is listed with the title, work and URL of data.json.
  const cal = D.calendario;
  assert.equal(await chunks.locator('.cal-tabla tbody tr').count(), cal.meses.length);
  const ids = new Set([...cal.meses.flatMap((m) => [...(m.fuentes || []), ...(m.nombres || []).flatMap((n) => n.fuentes || []),
    ...(m.fiestas || []).flatMap((f) => f.fuentes || [])]), ...(cal.explicacion || []).flatMap((h) => h.fuentes || [])]);
  const want = [...ids].filter((id) => D.fuentes[id]).map((id) => [D.fuentes[id].url, D.fuentes[id].titulo, D.fuentes[id].obra].join(' | ')).sort();
  const got = (await chunks.locator('.cal-lista-fuentes li').evaluateAll((lis) =>
    lis.map((li) => [li.querySelector('a').getAttribute('href'), li.querySelector('a').textContent, li.querySelector('span').textContent].join(' | ')))).sort();
  assert.ok(want.length > 10, `only ${want.length} sources: the comparison would prove little`);
  assert.deepEqual(got, want);
  assert.equal(count(chunks, 'data.core.json'), 1);
  assert.equal(count(chunks, 'data.detail.json'), 1);
  assert.equal(count(chunks, 'data.json'), 0);
  t.diagnostic(`calendar data: ${await mb(chunks)} with the chunks, ${await mb(whole)} with data.json`);
  // Both chunks are asked for at once, not one after the other.
  const at = (e) => chunks.events.indexOf(e);
  assert.ok(at('ask /data.detail.json') >= 0 && at('ask /data.detail.json') < at('got /data.core.json'), chunks.events.join(', '));
  const chunk404 = (e) => /^Failed to load resource: .*\b404\b.* \S+\/data\.(core|detail)\.json$/.test(e);
  assert.equal(whole.located.filter(chunk404).length, 2, whole.located.join('\n'));
  assert.deepEqual([...chunks.pageErrors, ...chunks.consoleErrors, ...whole.pageErrors, ...whole.located.filter((e) => !chunk404(e))], []);
});
