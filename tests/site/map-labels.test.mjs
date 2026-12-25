// The map's place names on the phone (docs/ideas/rotulos-movil.md), in a real headless browser with MapLibre loaded:
//
// - A name that would leave the map on the right, or fall under a card or a control, goes on the inner side of its
//   point when it fits there. The rules that already held still hold: no two names drawn touch, a name never covers
//   the point of another place, nothing drawn leaves the map or sits under a card, the selected place keeps its name,
//   in the light theme and in meeting mode.
// - A name on the inner side never covers the point of a candidate or a find, even one half under a card: those points
//   are drawn always.
// - On the phone the tour's card is one line (title, «n de m» and two arrows) that opens on a tap and closes with Escape;
//   the arrows move between stops. At 1440 the card is the one it was.
// - The phone frames the tour «Las cartas de Pablo y las ciudades» with its eleven stops clear of the card, the map's
//   controls and the sheet.
//
// Run from the repository root, one browser at a time:
//   node --test --test-concurrency=1 tests/site/map-labels.test.mjs
// Needs network access for MapLibre (unpkg.com) and playwright-core with a Chromium: either importable, or
// PLAYWRIGHT_MODULE_DIR=<a node_modules directory that holds it>. CHROME_PATH picks another Chromium binary. It uses
// site/data.json when it exists, BE_DATA_FILE=<data.json> when given, or builds the data into a temporary directory.
// BE_ROOT=<a checkout> tests that checkout's site (the control: on main the three tests fail).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.env.BE_ROOT ? path.resolve(process.env.BE_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DESKTOP = { name: '1440', viewport: { width: 1440, height: 900 } };
const PHONE = { name: '430', viewport: { width: 430, height: 932 }, isMobile: true, hasTouch: true };

async function loadChromium() {
  for (const name of ['playwright-core', 'playwright']) {
    try { return (await import(name)).chromium; } catch { /* next */ }
    if (process.env.PLAYWRIGHT_MODULE_DIR) {
      try { return createRequire(path.join(path.resolve(process.env.PLAYWRIGHT_MODULE_DIR), 'index.js'))(name).chromium; } catch { /* next */ }
    }
  }
  throw new Error('playwright-core not found: install it or set PLAYWRIGHT_MODULE_DIR to a node_modules directory that holds it');
}
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webp': 'image/webp' };
function serve(siteDir, dataFile) {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).slice(1) || 'index.html';
    const file = rel === 'data.json' ? dataFile : path.join(siteDir, rel);
    if (file !== dataFile && !file.startsWith(siteDir)) { res.writeHead(403).end(); return; }
    fs.readFile(file, (err, body) => {
      if (err) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(body);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

let browser, server, base, tmp;
before(async () => {
  const site = path.join(ROOT, 'site');
  let data = process.env.BE_DATA_FILE ? path.resolve(process.env.BE_DATA_FILE) : path.join(site, 'data.json');
  if (!fs.existsSync(data)) {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'be-map-labels-'));
    execFileSync('python3', [path.join(ROOT, 'scripts/build.py'), '--out', tmp], { cwd: ROOT, stdio: 'pipe' });
    data = path.join(tmp, 'data.json');
  }
  server = await serve(site, data);
  base = `http://127.0.0.1:${server.address().port}/`;
  browser = await (await loadChromium()).launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
});
after(async () => {
  await browser?.close();
  server?.close();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

async function open(screen, { reunion = false, data = null } = {}) {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...screen });
  context.setDefaultTimeout(30000);
  if (reunion) await context.addInitScript(() => { try { localStorage.setItem('biblical-atlas:pref:reunion', '1'); } catch { /* none */ } });
  const page = await context.newPage();
  page.pageErrors = [];
  page.on('pageerror', (e) => page.pageErrors.push(e.message));
  await page.route((u) => !u.href.startsWith(base) && !u.hostname.endsWith('unpkg.com'), (r) => r.abort());
  // The same data with a change of the test's own.
  if (data) await page.route('**/data*.json', async (r) => { const res = await r.fetch(); if (!res.ok()) return r.fulfill({ response: res }); const D = await res.json(); data(D); await r.fulfill({ response: res, json: D }); });
  // With an address the landing does not open (portada.js): the map is in view, as after a search.
  await page.goto(`${base}index.html#t=50.3000`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.BE?.D && window.__be, null, { timeout: 60000 });
  await still(page);
  return page;
}
async function still(page) {
  await page.waitForFunction(() => { const m = window.__be?.map; return !!m && m.loaded() && !m.isMoving(); }, null, { timeout: 60000 });
  await page.waitForTimeout(900);
  await page.waitForFunction(() => !window.__be.map.isMoving(), null, { timeout: 60000 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}
const choose = (page, sel) => page.evaluate((s) => window.__be.seleccionar(window.BE.parseSel(s)), sel);

/** Every place name drawn now, and what breaks the rules: two names that touch, a name over the point of another place,
    a name off the map or under a card or a control. */
const audit = (page) => page.evaluate(() => {
  const m = window.__be.map, mc = m.getContainer(), c = mc.getBoundingClientRect();
  const vivo = (el) => el && !el.hidden && el.offsetParent;
  const cards = ['#leyenda', '#mientras', '#vista-ahora', '#mapa .maplibregl-ctrl-top-right', '.modos', '#tira-suceso', '#leyenda-boton']
    .flatMap((q) => [...document.querySelectorAll(q)]).filter(vivo).map((el) => ({ name: el.id || el.className.split(' ')[0], r: el.getBoundingClientRect() })).filter(({ r }) => r.width > 0);
  const touch = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
  const markers = [...mc.querySelectorAll('.marca-lugar')].filter((el) => el.checkVisibility());
  const names = markers.filter((el) => !el.classList.contains('sin-etiqueta')).map((el) => ({ el, id: el.dataset.sel.slice(6), r: el.querySelector('.etiqueta').getBoundingClientRect() }));
  const dots = markers.map((el) => ({ el, id: el.dataset.sel.slice(6), r: el.querySelector('.punto').getBoundingClientRect() }));
  // The points of candidates and finds are drawn always, even half under a card: a name on the inner side keeps off them.
  for (const el of mc.querySelectorAll('.cand, .marca-hallazgo')) {
    const d = el.querySelector(el.classList.contains('cand') ? '.cand-punto' : '.hallazgo-dibujo');
    if (d && el.checkVisibility({ visibilityProperty: true })) dots.push({ el, id: el.getAttribute('aria-label'), r: d.getBoundingClientRect() });
  }
  const sel = window.BE.E.sel?.tipo === 'lugar' ? window.BE.E.sel.id : null;
  const out = [];
  for (const [i, a] of names.entries()) {
    // The selected place keeps its name wherever it is; the rules are for the rest.
    if (a.id !== sel) {
      if (a.r.left < c.left || a.r.right > c.right || a.r.top < c.top || a.r.bottom > c.bottom) out.push(`${a.id} leaves the map`);
      const k = cards.find((x) => touch(a.r, x.r));
      if (k) out.push(`${a.id} under ${k.name}`);
    }
    for (const b of names.slice(i + 1)) if (touch(a.r, b.r)) out.push(`${a.id} touches ${b.id}`);
    // A name moves to the inner side only when the right side does not fit, and there it never covers a point; on the
    // right side the reparto rules stay as they were.
    if (a.el.classList.contains('rotulo-izq')) {
      for (const d of dots) if (d.el !== a.el && touch(a.r, d.r)) out.push(`${a.id} covers the point of ${d.id}`);
      const p = a.el.querySelector('.punto').getBoundingClientRect(), cx = (p.left + p.right) / 2;
      const right = { left: 2 * cx - a.r.right, right: 2 * cx - a.r.left, top: a.r.top, bottom: a.r.bottom };
      if (right.right <= c.right && !cards.some((x) => touch(right, x.r))) out.push(`${a.id} moved to the inner side with room on the right`);
    }
  }
  return { out, names: names.length, inner: names.filter((x) => x.el.classList.contains('rotulo-izq')).map((x) => x.id) };
});
/** Puts a place at x px from the left of the map, keeping the zoom. */
const placeAt = (page, id, x, y = null) => page.evaluate(([i, px, py]) => {
  const m = window.__be.map, l = window.BE.L[i], p = m.project([l.lon, l.lat]), c = m.getContainer();
  const target = [px, py ?? p.y];
  m.jumpTo({ center: m.unproject([c.clientWidth / 2 + p.x - target[0], c.clientHeight / 2 + p.y - target[1]]) });
}, [id, x, y]);
/** The name of a place: drawn or not, on which side of its point, and its box against the map. */
const nameOf = (page, id) => page.evaluate((i) => {
  const el = window.__be.map.getContainer().querySelector(`.marca-lugar[data-sel="lugar:${CSS.escape(i)}"]`);
  const c = window.__be.map.getContainer().getBoundingClientRect();
  const r = el.querySelector('.etiqueta').getBoundingClientRect(), d = el.querySelector('.punto').getBoundingClientRect();
  return { drawn: !el.classList.contains('sin-etiqueta') && el.checkVisibility(), inner: r.right <= d.left, inside: r.left >= c.left && r.right <= c.right };
}, id);

test('a stop next to the right edge keeps its name on the inner side, and the old rules still hold, in both themes', async () => {
  for (const reunion of [false, true]) {
    const theme = reunion ? 'meeting mode' : 'light';
    const page = await open(PHONE, { reunion });
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('be-reunion')), reunion);
    // The tour of the return from Babilonia, stop 1: Babilonia and Jerusalén are its stops.
    await choose(page, 'recorrido:de-babilonia-a-jerusalen');
    await still(page);
    const W = await page.evaluate(() => window.__be.map.getContainer().clientWidth);
    // Babilonia 30 px from the right edge, at the height it has: its name does not fit on the right.
    await placeAt(page, 'babilonia', W - 30);
    await still(page);
    const b = await nameOf(page, 'babilonia');
    assert.deepEqual(b, { drawn: true, inner: true, inside: true }, `${theme}: Babilonia at the right edge`);
    let a = await audit(page);
    assert.deepEqual(a.out, [], `${theme}: the rules, with Babilonia at the right edge`);
    // Away from the edge it goes back to the right of its point.
    await placeAt(page, 'babilonia', W / 2);
    await still(page);
    assert.deepEqual(await nameOf(page, 'babilonia'), { drawn: true, inner: false, inside: true }, `${theme}: Babilonia in the middle`);
    // The selected place keeps its name at the edge too, on the inner side.
    await choose(page, 'lugar:jerusalen');
    await still(page);
    // Halfway between the buttons of the map and the sheet: beside the buttons the inner side is under them.
    const y = await page.evaluate(() => {
      const mc = window.__be.map.getContainer(), top = mc.getBoundingClientRect().top;
      return (mc.querySelector('.maplibregl-ctrl-top-right').getBoundingClientRect().bottom + document.querySelector('#panel').getBoundingClientRect().top) / 2 - top;
    });
    await placeAt(page, 'jerusalen', W - 20, y);
    await still(page);
    assert.deepEqual(await nameOf(page, 'jerusalen'), { drawn: true, inner: true, inside: true }, `${theme}: Jerusalén selected at the right edge`);
    // A crowded corner: Pablo's second journey with Filipos at the edge; nothing drawn touches, nothing covers a point.
    await choose(page, 'viaje:segundo-viaje');
    await still(page);
    for (const id of ['filipos', 'tesalonica', 'corinto', 'efeso']) {
      await placeAt(page, id, W - 25);
      await still(page);
      a = await audit(page);
      assert.deepEqual(a.out, [], `${theme}: the rules, with ${id} at the right edge (inner: ${a.inner.join(', ')})`);
    }
    assert.deepEqual(page.pageErrors, []);
    await page.context().close();
  }
});

test('430: a name moved to the inner side keeps off a candidate point half under the map controls', async () => {
  // Zaír a little to the west, so that its short name reaches the candidate.
  const page = await open(PHONE, { data: (D) => { const l = Array.isArray(D.lugares) ? D.lugares.find((x) => x.id === 'zair') : D.lugares?.zair; if (l) Object.assign(l, { lon: 35.43 }); } });
  // The Valley of Salt chosen, so its candidates are drawn, and the line of time over 500 years, so Zaír is on the map with
  // its name: «Llanura al sur del mar Salado» lies up and to the left of Zaír, with
  // nothing else around. A candidate point is drawn always, also when it is half under a card and so not free of it: it
  // still counts as taken, and the name of Zaír does not go over it.
  await page.evaluate(() => { location.hash = 't=-904&v=500&sel=lugar:valle-de-la-sal'; });
  await page.waitForFunction(() => window.BE.E.sel?.tipo === 'lugar');
  await still(page);
  // Around Zaír: a mark far from what is in view is not in the page.
  await page.evaluate(() => window.__be.map.jumpTo({ zoom: 8, center: [window.BE.L.zair.lon, window.BE.L.zair.lat] }));
  await still(page);
  const CAND = 'Llanura al sur del mar Salado';
  // Zaír 20 px from the right edge, its name just below the controls; the zoom puts the candidate on their edge.
  await page.evaluate((name) => {
    const m = window.__be.map, mc = m.getContainer(), c = mc.getBoundingClientRect();
    const cb = mc.querySelector('.maplibregl-ctrl-top-right').getBoundingClientRect().bottom - c.top;
    const el = mc.querySelector('.marca-lugar[data-sel="lugar:zair"]');
    const pr = el.querySelector('.punto').getBoundingClientRect(), et = el.querySelector('.etiqueta').getBoundingClientRect();
    const up = (pr.top + pr.bottom) / 2 - et.top;   // from the point up to the top of its name
    const Z = window.BE.L.zair, G = window.BE.L['valle-de-la-sal'].candidatos.find((x) => x.nombre.startsWith(name)).geometria;
    const dy = m.project([G.lon, G.lat]).y - m.project([Z.lon, Z.lat]).y;
    m.jumpTo({ zoom: m.getZoom() + Math.log2(-(up + 2) / dy) });
    const p = m.project([Z.lon, Z.lat]), x = c.width - 20, y = cb + 2 + up;
    m.jumpTo({ center: m.unproject([c.width / 2 + p.x - x, c.height / 2 + p.y - y]) });
  }, CAND);
  await still(page);
  const s = await page.evaluate((name) => {
    const mc = window.__be.map.getContainer(), c = mc.getBoundingClientRect(), k = mc.querySelector('.maplibregl-ctrl-top-right').getBoundingClientRect();
    const el = mc.querySelector('.marca-lugar[data-sel="lugar:zair"]');
    const pr = el.querySelector('.punto').getBoundingClientRect(), et = el.querySelector('.etiqueta').getBoundingClientRect(), cx = (pr.left + pr.right) / 2;
    const inner = el.classList.contains('rotulo-izq') ? et : { left: 2 * cx - et.right, right: 2 * cx - et.left, top: et.top, bottom: et.bottom };
    const cand = [...mc.querySelectorAll('.cand')].find((x) => x.getAttribute('aria-label').includes(name));
    const d = cand?.querySelector('.cand-punto').getBoundingClientRect();
    const touch = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
    return { zair: el.checkVisibility() && !el.classList.contains('otra-epoca'), candDrawn: !!cand?.checkVisibility({ visibilityProperty: true }),
      halfUnder: !!d && touch(d, k) && d.bottom > k.bottom, rightOff: (el.classList.contains('rotulo-izq') ? 2 * cx - et.left : et.right) > c.right,
      innerClear: inner.top > k.bottom, onTheWay: !!d && touch(inner, d) };
  }, CAND);
  assert.deepEqual(s, { zair: true, candDrawn: true, halfUnder: true, rightOff: true, innerClear: true, onTheWay: true }, 'the scene: the candidate half under the controls, on the inner side of Zaír');
  const a = await audit(page);
  assert.deepEqual(a.out, [], 'the rules, with the candidate half under the controls');
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

test('at 1440 the names follow the same rules, and one moves only where the right side does not fit', async () => {
  const page = await open(DESKTOP);
  for (const sel of ['recorrido:cartas-y-ciudades', 'recorrido:de-babilonia-a-jerusalen', 'viaje:segundo-viaje']) {
    await choose(page, sel);
    await still(page);
    const a = await audit(page);
    assert.deepEqual(a.out, [], `the rules at 1440, ${sel} (inner: ${a.inner.join(', ')})`);
  }
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

test('430: «Las cartas de Pablo» opens with its eleven stops clear of the card, the controls and the sheet', async () => {
  const page = await open(PHONE);
  await choose(page, 'recorrido:cartas-y-ciudades');
  await still(page);
  const r = await page.evaluate(() => {
    const { BE } = window.__be, m = window.__be.map, c = m.getContainer().getBoundingClientRect();
    const vivo = (el) => el && !el.hidden && el.offsetParent;
    const cards = ['#vista-ahora', '#mapa .maplibregl-ctrl-top-right', '.modos', '#tira-suceso', '#leyenda-boton', '#panel']
      .flatMap((q) => [...document.querySelectorAll(q)]).filter(vivo).map((el) => ({ name: el.id || el.className.split(' ')[0], r: el.getBoundingClientRect() }));
    const rc = BE.D.recorridos.find((x) => x.id === 'cartas-y-ciudades');
    const ids = [...new Set(rc.paradas.flatMap((p) => { const s = BE.parseSel(p.sel); return !s ? [] : s.tipo === 'lugar' ? [s.id] : [...BE.implicados(s).lugares]; }))]
      .filter((id) => BE.L[id]?.lat != null && !['region', 'provincia', 'pais', 'reino'].includes(BE.L[id].tipo));
    const out = [];
    for (const id of ids) {
      const p = m.project([BE.L[id].lon, BE.L[id].lat]), x = c.left + p.x, y = c.top + p.y;
      if (x < c.left || x > c.right || y < c.top || y > c.bottom) { out.push(`${id} off the map`); continue; }
      const k = cards.find(({ r }) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom);
      if (k) out.push(`${id} under ${k.name}`);
    }
    return { n: ids.length, out, zoom: +m.getZoom().toFixed(2) };
  });
  assert.equal(r.n, 11, 'the tour has eleven places');
  assert.deepEqual(r.out, [], `stops off the map or under a card at zoom ${r.zoom}`);
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

test('only the places in view plus a margin are in the page, and moving the map brings the rest', async () => {
  const page = await open(DESKTOP);
  const count = () => page.evaluate(() => {
    const m = window.__be.map, b = m.getBounds(), els = [...document.querySelectorAll('.marca-lugar, .marca-region, .marca-agua')];
    const dentro = Object.values(window.BE.L).filter((l) => l.lat != null && b.contains([l.lon, l.lat])).map((l) => `lugar:${l.id}`);
    return { n: els.length, ids: els.map((e) => e.dataset.sel), dentro };
  });
  await page.evaluate(() => window.__be.map.jumpTo({ center: [35.2, 31.8], zoom: 9 }));
  await still(page);
  const judea = await count();
  assert.ok(judea.n > 5 && judea.n < 350, `${judea.n} markers in the page near Jerusalén`);
  assert.ok(judea.ids.includes('lugar:jerusalen') && !judea.ids.includes('lugar:roma'));
  // The selected place stays, wherever the map goes.
  await page.evaluate(() => window.__be.seleccionar({ tipo: 'lugar', id: 'jerusalen' }, { mover: false, encuadrar: false }));
  await page.evaluate(() => window.__be.map.jumpTo({ center: [12.5, 41.9], zoom: 8 }));
  await still(page);
  const roma = await count();
  assert.ok(roma.ids.includes('lugar:roma') && roma.ids.includes('lugar:jerusalen') && !roma.ids.includes('lugar:jope'), JSON.stringify(roma.ids));
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

test('the routes are not written again while nothing in them changes', async () => {
  const page = await open(DESKTOP);
  const n = await page.evaluate(async () => {
    const { map, setT } = window.__be, frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    let n = 0;
    for (const id of ['be-hecho', 'be-falta', 'be-rastro']) { const s = map.getSource(id), f = s.setData.bind(s); s.setData = (d) => { n++; return f(d); }; }
    // Pablo's longest stay: the cursor moves 20 steps, three weeks in all, in the middle of it.
    const w = [...window.BE.P].sort((a, b) => (b.b - b.a) - (a.b - a.a))[0], m = (w.a + w.b) / 2;
    setT(m); await frame(); await frame();
    n = 0;
    for (let k = 1; k <= 20; k++) { setT(m + 0.06 * k / 20); await frame(); }
    return n;
  });
  assert.equal(n, 0, 'writes in 20 steps inside one stay');
  // At a stop (with a journey card open, not «Ahora mismo»), pintarMapa does not call BE.resumenAhora.
  const resumenCalls = await page.evaluate(async () => {
    const { setT, seleccionar } = window.__be, frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    seleccionar({ tipo: 'viaje', id: 'segundo-viaje' }, { mover: false, encuadrar: false });
    await frame(); await frame();
    let calls = 0;
    const orig = window.BE.resumenAhora;
    if (orig) window.BE.resumenAhora = (...a) => { calls++; return orig(...a); };
    const w = window.BE.P.find((s) => s.lugar.id === 'filipos');
    setT((w.a + w.b) / 2); await frame(); await frame();
    if (orig) window.BE.resumenAhora = orig;
    return calls;
  });
  assert.equal(resumenCalls, 0, 'pintarMapa must not call BE.resumenAhora at a stop');
  await page.context().close();
});

test('390: a tap over three pins or more zooms in on them and selects nothing', async () => {
  const page = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  // A pile of pins: three or more whose 44 px touch areas share a point that is no name. In Macedonia or around Jerusalén.
  const monton = await page.evaluate(async () => {
    const m = window.__be.map, espera = () => new Promise((r) => setTimeout(r, 500));
    for (const [x0, y0, zoom] of [[23.5, 39.5], [35.23, 31.2], [28, 37]].flatMap(([a, b]) => [5.5, 6.5, 7.5, 4.8].map((z) => [a, b, z]))) {
      m.jumpTo({ center: [x0, y0], zoom }); await espera();
      const c = m.getContainer().getBoundingClientRect(), pts = [];
      for (let y = c.top + 90; y < c.top + 270; y += 6) for (let x = c.left + 20; x < c.right - 70; x += 6) pts.push([x, y]);
      for (const [x, y] of pts) {
        const pila = document.elementsFromPoint(x, y), marcas = new Set(pila.map((n) => n.closest('.marca-lugar')).filter(Boolean));
        if (marcas.size >= 3 && pila[0]?.closest('.marca-lugar') && !pila.some((n) => n.closest('.etiqueta')) && !pila.some((n) => n.closest('.maplibregl-marker') && !n.closest('.marca-lugar'))) return { x, y, zoom, n: marcas.size, sel: window.BE.E.sel };
      }
    }
    return null;
  });
  assert.ok(monton, 'the scene has a pile of three pins');
  await page.touchscreen.tap(monton.x, monton.y);
  await still(page);
  const r = await page.evaluate(() => ({ sel: window.BE.E.sel, zoom: window.__be.map.getZoom() }));
  assert.deepEqual(r.sel, monton.sel, `nothing is guessed: ${JSON.stringify(r)}`);
  assert.ok(r.zoom >= monton.zoom + 0.5, `zoomed in from ${monton.zoom} to ${r.zoom}`);
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

test('390: the list of names is whole, inside the map, and lives in the legend tabs', async () => {
  const page = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.tap('#leyenda-boton');
  await page.tap('#leyenda [data-leyenda-tab="nombres"]');
  await still(page);
  const r = await page.evaluate(() => {
    const el = document.querySelector('#nombres-encuadre'), filasBox = document.querySelector('#leyenda .leyenda-filas'), c = el.getBoundingClientRect(), m = document.querySelector('#mapa').getBoundingClientRect();
    const fuera = [...el.querySelectorAll('.nombres-cab *, th, .fila-nombre, .fila-nombre span, .nota-nombres')].filter((n) => n.checkVisibility() && !n.closest('.sr-only')).filter((n) => { const r = n.getBoundingClientRect(); return r.width && (r.left < c.left - 1 || r.right > c.right + 1); }).map((n) => n.className || n.tagName);
    return { fuera, ancho: Math.max(el.scrollWidth - el.clientWidth, filasBox.scrollWidth - filasBox.clientWidth), dentro: c.left >= m.left && c.right <= m.right, filas: el.querySelectorAll('.fila-nombre').length };
  });
  assert.ok(r.filas > 3, JSON.stringify(r));
  assert.deepEqual([r.fuera, r.ancho, r.dentro], [[], 0, true]);
  await page.context().close();
});

// The boxes of the names are measured once and kept: a new letter size has to measure them again.
test('1440: with --map-label-scale the names of places, regions and waters grow, and none touches another', async () => {
  const page = await open({ viewport: { width: 1440, height: 900 } });
  // The size estudio.css gives «Letra grande», said here so that the test depends only on the variable.
  await page.addStyleTag({ content: ':root { --map-label-scale: 1 !important; } :root.be-letra-grande { --map-label-scale: 1.35 !important; }' });
  await page.evaluate(() => window.__be.map.jumpTo({ center: [35.2, 31.9], zoom: 7.4 }));
  await page.evaluate(() => window.BE.ponerPreferencia('letra-grande', false));
  await still(page);
  const sizes = () => page.evaluate(() => Object.fromEntries(['.marca-lugar.menor .etiqueta', '.marca-lugar .nombre-b', '.region-texto', '.marca-agua .etiqueta', '.marca-agua .nombre-b']
    .map((q) => [q, parseFloat(getComputedStyle(document.querySelector(q)).fontSize)])));
  const before = await sizes();
  assert.deepEqual((await audit(page)).out, []);
  await page.evaluate(() => window.BE.ponerPreferencia('letra-grande', true));
  await still(page);
  const large = await sizes();
  for (const q of Object.keys(before)) assert.ok(Math.abs(large[q] / before[q] - 1.35) < 0.01, `${q}: ${before[q]} px, then ${large[q]} px`);
  const r = await audit(page);
  assert.ok(r.names > 3, `only ${r.names} names are drawn`);
  assert.deepEqual(r.out, []);
  // Every kept box is the size of the name it stands for.
  const old = await page.evaluate(() => [...document.querySelectorAll('.marca-lugar, .marca-agua')].map((el) => {
    const e = el.querySelector('.etiqueta'), c = el._caja_etiqueta?.c;
    return c && e.checkVisibility() && Math.abs(c.x1 - c.x0 - e.getBoundingClientRect().width) > 3 ? `${el.dataset.sel}: ${c.x1 - c.x0} px kept, ${Math.round(e.getBoundingClientRect().width)} drawn` : null;
  }).filter(Boolean));
  assert.deepEqual(old, []);
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

test('1440: where two names of the same weight touch, the place whose site is sure keeps its name', async () => {
  // A sure and an uncertain town side by side; the uncertain one has more facts, which alone would give it the name.
  const page = await open({ viewport: { width: 1440, height: 900 } }, { data: (D) => { const L = D.lugares, a = L.penuel || L.find((x) => x.id === 'penuel'), b = L.ziclag || L.find((x) => x.id === 'ziclag'); if (a?.lat != null && a.lon != null && b) Object.assign(b, { lat: a.lat + 0.004, lon: a.lon + 0.01 }); } });
  await page.evaluate(() => { location.hash = 't=-1000&v=500'; });
  await page.waitForFunction(() => Math.abs(window.BE.E.t + 1000) < 1);
  await still(page);
  const l = await page.evaluate(() => { const { penuel: a, ziclag: b } = window.BE.L; window.__be.map.jumpTo({ center: [a.lon, a.lat], zoom: 9.5 }); return [a.precision, b.precision]; });
  assert.deepEqual(l, ['punto', 'incierto']);
  await still(page);
  const named = await page.evaluate(() => ['penuel', 'ziclag'].map((id) => { const el = document.querySelector(`.marca-lugar[data-sel="lugar:${id}"]`); return [id, !!el?.checkVisibility(), !!el && !el.classList.contains('sin-etiqueta')]; }));
  assert.deepEqual(named, [['penuel', true, true], ['ziclag', true, false]]);
  await page.context().close();
});

test('I-09: selected event place wins over traveller label, and unrelated travellers turn pale and nameless during a journey', async () => {
  const page = await open(DESKTOP);
  await choose(page, 'evento:david-mata-a-goliat');
  await still(page);
  const ela = await page.evaluate(() => {
    const el = document.querySelector('.marca-lugar[data-sel="lugar:valle-de-ela"], .marca-region[data-sel="lugar:valle-de-ela"]');
    return { exists: !!el, visible: !!el && !el.classList.contains('sin-etiqueta') };
  });
  assert.deepEqual(ela, { exists: true, visible: true }, 'Valle de Elá is named on david-mata-a-goliat');
  await choose(page, 'viaje:primer-viaje');
  await still(page);
  const epafras = await page.evaluate(() => {
    const el = document.querySelector('.viajero[data-sel="persona:epafras"]');
    return el ? { op: parseFloat(getComputedStyle(el).opacity), nameless: el.classList.contains('sin-etiqueta') } : null;
  });
  assert.ok(epafras, 'Epafras marker must exist during primer-viaje');
  assert.ok(epafras.op < 0.5, `unrelated traveller opacity ${epafras.op} must be pale (< 0.5)`);
  assert.equal(epafras.nameless, true, 'unrelated traveller loses its name during primer-viaje');
  // In Pedro's guided story, Pedro stays full opacity (1) and keeps his visible name box clear of numbers.
  await choose(page, 'recorrido:pedro');
  await still(page);
  const pedro = await page.evaluate(() => {
    const el = document.querySelector('.viajero[data-sel="persona:pedro"]'), rot = el?.querySelector('.viajero-rotulo');
    const r = rot?.getBoundingClientRect();
    return el ? { op: parseFloat(getComputedStyle(el).opacity), pale: el.classList.contains('atenuado'), named: !el.classList.contains('sin-etiqueta') && getComputedStyle(rot).visibility === 'visible', w: Math.round(r?.width || 0) } : null;
  });
  assert.ok(pedro, 'Pedro marker must exist in recorrido:pedro');
  assert.equal(pedro.op, 1, 'Pedro stays full opacity in his own story');
  assert.equal(pedro.pale, false, 'Pedro is not atenuado in his own story');
  assert.equal(pedro.named, true, 'Pedro keeps his visible name in his own story');
  assert.ok(pedro.w > 20, `Pedro name box too small: ${pedro.w}`);
  // In Mateo 4 reading mode (opened without t), Jesús stays full opacity (1) with visible name box clear of credits.
  // From nothing chosen: closing a reading goes back to what was open before it, and Pedro's story dims the finds of others.
  await page.evaluate(() => { window.BE.seleccionar(null); window.BE.lectura.abrir('mateo-4'); });
  await still(page);
  const jesus = await page.evaluate(() => {
    const el = document.querySelector('.viajero[data-sel="persona:jesus"]'), rot = el?.querySelector('.viajero-rotulo');
    const r = rot?.getBoundingClientRect(), cred = document.querySelector('.maplibregl-ctrl-attrib')?.getBoundingClientRect();
    const clearCred = !cred || !r || r.bottom <= cred.top || r.right <= cred.left || r.left >= cred.right;
    return el ? { op: parseFloat(getComputedStyle(el).opacity), pale: el.classList.contains('atenuado'), named: !el.classList.contains('sin-etiqueta') && getComputedStyle(rot).visibility === 'visible', w: Math.round(r?.width || 0), clearCred } : null;
  });
  assert.ok(jesus, 'Jesús marker must exist in Mateo 4');
  assert.equal(jesus.op, 1, 'Jesús stays full opacity in Mateo 4');
  assert.equal(jesus.pale, false, 'Jesús is not atenuado in Mateo 4');
  assert.equal(jesus.named, true, 'Jesús keeps his visible name in Mateo 4');
  assert.ok(jesus.w > 20, `Jesús name box too small: ${jesus.w}`);
  assert.equal(jesus.clearCred, true, 'Jesús name box clears map credits at first opening of Mateo 4');
  // Closing Mateo 4 clears dimming on all travellers and finds.
  await page.locator('#vista-lectura .vista-cerrar').click();
  await still(page);
  const stillDim = await page.evaluate(() => document.querySelectorAll('.viajero.atenuado, .marca-hallazgo.atenuado').length);
  assert.equal(stillDim, 0, 'closing reading mode clears dimming on map marks');
  // In a letter (1 Pedro 4), its writer (Pedro) stays full opacity; in a chapter without passages, nobody dims.
  await page.evaluate(() => { window.BE.lectura.abrir('1-pedro-4'); });
  await still(page);
  const pedroCarta = await page.evaluate(() => {
    const el = document.querySelector('.viajero[data-sel="persona:pedro"]');
    return el ? { op: parseFloat(getComputedStyle(el).opacity), pale: el.classList.contains('atenuado') } : null;
  });
  assert.ok(pedroCarta, 'Pedro marker exists in 1 Pedro 4');
  assert.deepEqual(pedroCarta, { op: 1, pale: false }, 'letter writer stays full opacity in 1 Pedro 4');
  await page.evaluate(() => { window.__be.setT(31.5); window.BE.lectura.abrir('proverbios-1'); });
  await still(page);
  assert.equal(await page.evaluate(() => document.querySelectorAll('.viajero.atenuado').length), 0, 'empty-passage chapter dims no travellers');
  await page.locator('#vista-lectura .vista-cerrar').click();
  await still(page);
  // Opening Jonás's journey keeps Jonás named along the journey window.
  await choose(page, 'viaje:viaje-de-jonas');
  await still(page);
  for (const t of [-842.9, -842.5, -842.2]) {
    await page.evaluate((x) => window.__be.setT(x), t);
    await still(page);
    const jonas = await page.evaluate(() => {
      const el = document.querySelector('.viajero[data-sel="persona:jonas-profeta"]');
      return el ? !el.classList.contains('sin-etiqueta') : null;
    });
    assert.equal(jonas, true, `Jonás missing or nameless at t=${t} (got ${jonas})`);
  }
  await page.context().close();
});

test('F-068/F-073/F-079/F-145b: Eden shows 3 candidates and zones, names list opens card, missing modern names show italics and reset on antiguo, ? Eden keeps scroll at top', async () => {
  const page = await open(DESKTOP);
  // F-145b: ? Edén opens card at top without scrolling down to candidate row.
  await choose(page, 'evento:expulsion-del-eden');
  await still(page);
  const cand = page.locator('.cand').first();
  assert.ok(await cand.count() > 0, '? Edén candidate mark must exist on expulsion-del-eden');
  await cand.click();
  await still(page);
  const scrollTop = await page.evaluate(() => document.querySelector('#panel')?.scrollTop ?? 0);
  assert.equal(scrollTop, 0, 'card stays scrolled at top after clicking ? Edén');
  // F-068: #sel=lugar:eden has 3 distinct «?» marks, no circles/zones in be-formas, and offset mark carries tooltip.
  await choose(page, 'lugar:eden');
  await still(page);
  const eden = await page.evaluate(() => {
    const els = [...document.querySelectorAll('.cand')];
    const cands = els.map((el) => {
      const r = el.getBoundingClientRect();
      return `${Math.round(r.left / 5)},${Math.round(r.top / 5)}`;
    });
    const formas = window.__be.map.getSource('be-formas')?.serialize?.()?.data?.features?.length || 0;
    const offsetNote = els.some((el) => /desplazada/i.test(el.title || ''));
    return { count: cands.length, distinct: new Set(cands).size, formas, offsetNote };
  });
  assert.equal(eden.count, 3, 'Edén shows all 3 candidates');
  assert.equal(eden.distinct, 3, 'Edén candidates sit at 3 distinct positions');
  assert.equal(eden.formas, 0, 'Edén draws no circles or zones (only ? marks)');
  assert.equal(eden.offsetNote, true, 'offset ? mark explains in tooltip that it is not at the exact point');
  // F-079: Solo actuales marks missing modern name in italics and lists it; switching back to antiguo resets F.nombres.
  await page.evaluate(() => { location.hash = 'sel=lugar:filipos&mapa=actual&nombres=actuales'; });
  await still(page);
  if (await page.getAttribute('#leyenda .leyenda-cabecera', 'aria-expanded') !== 'true') await page.click('#leyenda .leyenda-cabecera');
  await page.click('#leyenda [data-leyenda-tab="nombres"]');
  await still(page);
  const f079 = await page.evaluate(() => ({
    italic: !!document.querySelector('.marca-lugar[data-sel="lugar:filipos"] .nombre-a--sin-actual'),
    listed: document.querySelector('#nombres-encuadre')?.textContent?.includes('sin nombre actual'),
    headingTag: document.querySelector('#nombres-encuadre .nombres-cab h4')?.tagName || null,
  }));
  assert.equal(f079.italic, true, 'Filipos without modern name is marked italic under Solo actuales');
  assert.equal(f079.listed, true, 'names list shows sin nombre actual');
  assert.equal(f079.headingTag, 'H4', 'F-173c: names list heading starts at h4');
  // F-073: clicking a row in the names list opens its card.
  const row = page.locator('#nombres-encuadre .fila-nombre').first();
  const targetId = await row.getAttribute('data-lugar');
  await row.click();
  await still(page);
  assert.equal(await page.evaluate(() => window.BE.selTexto(window.BE.E.sel)), `lugar:${targetId}`, 'clicking a names-list row opens its card');
  // Back to antiguo resets F.nombres to ambos and drops nombres= from hash.
  await page.click('.modos [data-mapa="antiguo"]');
  await still(page);
  const back = await page.evaluate(() => ({ nombres: window.BE.E.mapa, hash: location.hash }));
  assert.equal(back.nombres, 'antiguo');
  assert.doesNotMatch(back.hash, /nombres=actuales/, 'hash drops nombres=actuales when returning to antiguo');
  await page.context().close();
});

test('phone: year 50 keeps Pablo on one line, Troas, and the 1Te·2Te letter pill visible', async () => {
  const phone = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await phone.evaluate(() => { window.__be.setT(50.3); });
  await still(phone);
  const y50 = await phone.evaluate(() => {
    const pablo = document.querySelector('.pablo');
    const rot = pablo?.querySelector('.pablo-rotulo');
    const troas = document.querySelector('.marca-lugar[data-sel="lugar:troas"]');
    const carta = [...document.querySelectorAll('.pildora-carta')].find((el) => /1Te|2Te/.test(el.textContent || ''));
    return {
      pabloVisible: !!pablo && !pablo.classList.contains('sin-etiqueta'),
      pabloOneLine: !!rot && getComputedStyle(rot).whiteSpace === 'nowrap' && rot.textContent.trim().startsWith('Pablo') && !rot.textContent.includes(','),
      troasVisible: !!troas && !troas.classList.contains('sin-etiqueta'),
      cartaVisible: !!carta && !carta.classList.contains('sin-etiqueta'),
    };
  });
  assert.equal(y50.pabloVisible, true, 'Pablo label stays visible on phone in year 50');
  assert.equal(y50.pabloOneLine, true, 'Pablo label is one line («Pablo») on phone');
  assert.equal(y50.troasVisible, true, 'Troas label stays visible on phone in year 50');
  assert.equal(y50.cartaVisible, true, '1Te·2Te letter pill stays visible on phone in year 50');
  await phone.context().close();
});

test('the marker of Pablo is named only «Pablo», also where others travel with him, on a phone and on a computer', async () => {
  const wrong = [];
  for (const [name, screen] of [['phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }], ['desktop', DESKTOP]]) {
    const page = await open(screen);
    // Filipos, in 50: Silas, Timoteo and Lucas are with him. His name gives way to a stop beside him; on the computer, in 50.3, it has room and shows.
    for (const [t, center, sel, zoom = 6] of [[50.0, [24.3, 41], null], [50.0, [24.3, 41], { tipo: 'evento', id: 'lidia-se-bautiza' }], [50.3, [24.5, 40.5], null], [50.3, [24.5, 40.5], null, 8]]) {
      await page.evaluate(([t, center, sel, zoom]) => { window.__be.seleccionar(sel); window.__be.setT(t); window.__be.map.jumpTo({ center, zoom }); }, [t, center, sel, zoom]);
      await still(page);
      const label = await page.evaluate(() => {
        const el = document.querySelector('.pablo'), rot = el?.querySelector('.pablo-rotulo');
        const stop = window.BE.dondeEsta(window.BE.E.t).en;
        return { together: window.BE.acompanantes(stop.viaje, stop.p.orden).length > 1, shown: !el.classList.contains('sin-etiqueta') || window.BE.E.t < 50.2 || innerWidth < 500, name: rot?.firstChild.textContent, all: `${el?.title}|${el?.getAttribute('aria-label') || ''}` };
      });
      if (!label.together || !label.shown || label.name !== 'Pablo' || label.all !== '|') wrong.push([name, t, sel?.id, label]);
    }
    await page.context().close();
  }
  assert.deepEqual(wrong, []);
});

test('1513 a.e.c.: Moisés keeps his label at the exodus', async () => {
  const desk = await open(DESKTOP);
  await desk.evaluate(() => { window.__be.setT(-1512.5); window.__be.map.jumpTo({ center: [33.5, 29.8], zoom: 6 }); });
  await still(desk);
  const moises = await desk.evaluate(() => {
    const el = document.querySelector('.viajero[data-sel="persona:moises"]');
    return { exists: !!el, visible: !!el && !el.classList.contains('sin-etiqueta') };
  });
  if (moises.exists) assert.equal(moises.visible, true, 'Moisés label stays visible at the exodus (1513 a.e.c.)');
  await desk.context().close();
});

test('actual map: dragging the date and the map calls neither setFilter nor setLayoutProperty', async () => {
  const page = await open(DESKTOP);
  await page.click('.modos [data-mapa="actual"]');
  await still(page);
  const calls = await page.evaluate(async () => {
    const m = window.__be.map;
    const log = [];
    const origFilter = m.setFilter.bind(m), origLayout = m.setLayoutProperty.bind(m);
    m.setFilter = (...a) => { log.push(`setFilter:${a[0]}`); return origFilter(...a); };
    m.setLayoutProperty = (...a) => { log.push(`setLayoutProperty:${a[0]}:${a[1]}`); return origLayout(...a); };
    for (const [lon, lat, t] of [[28, 38, 50.5], [32, 34, 51.0], [35, 31, -1512.5]]) {
      window.__be.setT(t);
      m.jumpTo({ center: [lon, lat], zoom: 5.5 });
      await new Promise((r) => setTimeout(r, 250));
    }
    return log;
  });
  assert.deepEqual(calls, [], `unexpected style mutations while moving map/date in Actual: ${calls.join(', ')}`);
  await page.context().close();
});

/** The labels of the letters drawn on their arcs: what covers each one, and where it is against its own arc. */
const letterLabels = (page) => page.evaluate(() => {
  const m = window.__be.map, mc = m.getContainer(), c = mc.getBoundingClientRect(), corinto = m.project([window.BE.L.corinto.lon, window.BE.L.corinto.lat]);
  const touch = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
  const seen = (q) => [...mc.querySelectorAll(q)].filter((e) => e.checkVisibility({ visibilityProperty: true })).map((e) => [e.closest('.maplibregl-marker')?.getAttribute('aria-label') || e.textContent, e.getBoundingClientRect()]).filter(([, r]) => r.width);
  const over = [...seen('.hallazgo-dibujo'), ...seen('.marca-lugar:not(.agrupado) > .punto'), ...seen('.marca-lugar:not(.sin-etiqueta) > .etiqueta'), ...seen('.viajero-punto'), ...seen('.pablo-punto')];
  return [...mc.querySelectorAll('.pildora-carta:not(.sin-etiqueta)')].filter((e) => !/destino no indicado/.test(e.textContent)).map((e) => {
    const r = e.getBoundingClientRect();
    return { text: e.textContent, over: over.filter(([, o]) => touch(r, o)).map(([n]) => n), at: [Math.round((r.left + r.right) / 2 - c.left - corinto.x), Math.round((r.top + r.bottom) / 2 - c.top - corinto.y)] };
  });
});

test('the label of a letter stands clear of the finds, the dots and the names on its arc', async () => {
  for (const screen of [DESKTOP, { ...PHONE, viewport: { width: 390, height: 844 } }]) {
    const page = await open(screen);
    const labels = await letterLabels(page);
    assert.ok(labels.length, `${screen.name}: no letter drawn in 50 e.c.`);
    assert.deepEqual(labels.filter((l) => l.over.length), [], screen.name);
    assert.deepEqual(page.pageErrors, []);
    await page.context().close();
  }
});

test('the label of a letter keeps its place while the map moves and while the date plays, and changes it once, when they stop', async () => {
  const page = await open(DESKTOP);
  // A find of the test's own, over the label, as a traveller that walks under it.
  const cover = () => page.evaluate(() => {
    const m = window.__be.map.getContainer(), c = m.getBoundingClientRect(), r = m.querySelector('.pildora-carta:not(.sin-etiqueta)').getBoundingClientRect();
    m.querySelector('#test-find')?.remove();
    m.insertAdjacentHTML('beforeend', `<span id="test-find" class="hallazgo-dibujo" style="position:absolute;width:12px;height:12px;left:${(r.left + r.right) / 2 - c.left - 6}px;top:${(r.top + r.bottom) / 2 - c.top - 6}px"></span>`);
  });
  const uncover = () => page.evaluate(() => document.querySelector('#test-find').remove());
  const paint = () => page.evaluate(() => window.BE.pintarEtiquetas());
  const at = async () => (await letterLabels(page))[0].at;
  const near = (a, b, why) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) <= 2, `${why}: ${a} and ${b}`);
  const far = (a, b, why) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > 6, `${why}: ${a} and ${b}`);

  await page.evaluate(() => window.__be.map.jumpTo({ zoom: window.__be.map.getZoom() + 1.2 }));   // a longer arc: there is room to move
  await still(page);
  const first = await at();
  await paint();
  assert.deepEqual(await at(), first, 'painted again with nothing changed');

  await page.evaluate(() => { window.BE.E.play = true; });
  await cover(); await paint();
  near(await at(), first, 'while the date plays');
  await page.evaluate(() => { window.BE.reproducir(false); });
  await page.waitForFunction(() => !window.BE.sucio.etiquetas);
  const second = await at();
  far(second, first, 'at the pause it leaves the find');
  await uncover(); await paint();
  assert.deepEqual(await at(), second, 'its place is still free: it stays, also when the first one is free again');

  await page.evaluate(() => window.__be.map.panBy([120, 0], { duration: 4000 }));
  await page.waitForFunction(() => window.__be.map.isMoving());
  await cover(); await paint();
  assert.equal(await page.evaluate(() => window.__be.map.isMoving()), true, 'the map is still moving');
  near(await at(), second, 'while the map moves');
  await uncover();
  await still(page);
  near(await at(), second, 'the map stopped and the place is free');
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

/** The label of the letters to Tesalónica against its own arc (arcoPts of mapa.js): the point of the arc it stands on, how
    far it is from it, and the middle of the arc on the screen. */
const onArc = (page) => page.evaluate(() => {
  const { L } = window.BE, rad = Math.PI / 180, y = (d) => Math.log(Math.tan(Math.PI / 4 + d * rad / 2)) / rad, lat = (v) => (Math.atan(Math.exp(v * rad)) * 2) / rad - 90;
  const a = [L.corinto.lon, y(L.corinto.lat)], b = [L.tesalonica.lon, y(L.tesalonica.lat)], dx = b[0] - a[0], dy = b[1] - a[1], c = [(a[0] + b[0]) / 2 - dy * 0.18, (a[1] + b[1]) / 2 + dx * 0.18];
  window.__arc = Array.from({ length: 33 }, (_, i) => { const t = i / 32, u = 1 - t; return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], lat(u * u * a[1] + 2 * u * t * c[1] + t * t * b[1])]; });
  window.__label = () => [...document.querySelectorAll('.pildora-carta')].find((e) => /^1Te/.test(e.textContent));
  window.__off = (i) => { const m = window.__be.map, box = m.getContainer().getBoundingClientRect(), r = window.__label().getBoundingClientRect(), p = m.project(window.__arc[i]); return Math.hypot((r.left + r.right) / 2 - box.left - p.x, (r.top + r.bottom) / 2 - box.top - p.y); };
  const all = window.__arc.map((_, i) => window.__off(i)), point = all.indexOf(Math.min(...all)), m = window.__be.map, box = m.getContainer().getBoundingClientRect(), mid = m.project(window.__arc[16]), r = window.__label().getBoundingClientRect();
  const card = document.querySelector('#leyenda').getBoundingClientRect(), under = !(r.right < card.left || r.left > card.right || r.bottom < card.top || r.top > card.bottom);
  return { point, off: all[point], shown: !window.__label().classList.contains('sin-etiqueta'), under, middle: [box.left + mid.x, box.top + mid.y], card: [card.left, card.top, card.right, card.bottom], height: r.height };
});
/** Closer, where the label has left the middle of its arc for a free point of it. */
async function movedLabel() {
  const page = await open(DESKTOP);
  await page.evaluate(() => window.__be.map.jumpTo({ zoom: window.__be.map.getZoom() + 1.2 }));
  await still(page);
  const s = await onArc(page);
  assert.ok(s.shown && s.off < 1.5 && s.point !== 16, `the label stands on another point of its arc: ${JSON.stringify(s)}`);
  return { page, s };
}

test('a letter keeps its label when a card covers the middle of its arc or the place it had, while the arc has a free point', async () => {
  const { page, s } = await movedLabel();
  // The middle of the arc goes 3 px into the legend, by its top edge; the label, further up the arc, is clear of it.
  const pan = (dx, dy) => page.evaluate(([x, y]) => window.__be.map.panBy([x, y], { duration: 0 }), [dx, dy]);
  await pan(s.middle[0] - (s.card[0] + s.card[2]) / 2, s.middle[1] - (s.card[1] + 3));
  await still(page);
  const middle = await onArc(page);
  assert.ok(middle.middle[1] > middle.card[1] && middle.middle[0] > middle.card[0] && middle.middle[0] < middle.card[2], 'the legend covers the middle of the arc');
  assert.deepEqual([middle.shown, middle.under, middle.point], [true, false, s.point], 'the place it had is free: the label stays there');
  // 40 px more: now the legend covers the place too.
  await pan(0, -40);
  await still(page);
  const place = await onArc(page);
  assert.deepEqual([place.shown, place.under], [true, false], 'the label goes to another point of the arc');
  assert.notEqual(place.point, s.point);
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

test('the label of a letter stays on its point of the arc in every frame of a zoom', async () => {
  const { page, s } = await movedLabel();
  for (const by of [1.3, -1.3]) {
    const frames = await page.evaluate(([i, d]) => new Promise((ok) => {
      const m = window.__be.map, out = [], see = () => out.push({ zoom: m.getZoom(), off: window.__off(i), shown: !window.__label().classList.contains('sin-etiqueta') });
      m.on('move', see);
      m.once('moveend', () => { m.off('move', see); ok(out); });
      m.easeTo({ zoom: m.getZoom() + d, around: window.__arc[i], duration: 1500 });
    }), [s.point, by]);
    const between = frames.filter((f) => Math.abs(f.zoom - frames[0].zoom) > 0.2 && Math.abs(f.zoom - frames.at(-1).zoom) > 0.2);
    assert.ok(between.length >= 3, `${by}: only ${between.length} frames in the middle of the zoom`);
    assert.ok(frames.every((f) => f.shown), `${by}: the label went out during the zoom`);
    const far = Math.max(...frames.map((f) => f.off));
    assert.ok(far <= 1.5, `${by}: ${far.toFixed(1)} px from its point of the arc, in ${frames.length} frames`);
    await still(page);
  }
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});
