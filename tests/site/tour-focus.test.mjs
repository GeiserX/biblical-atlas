// What the map names and frames while following a route (docs/ideas/rotulos-movil.md), in a real headless browser with
// MapLibre loaded:
//
// - On every stop of every guided tour, and on every stop of Pablo's four journeys, the stop and the stops before and
//   after it go before every other label: at low zoom on the phone the names of a whole route collide, and those three
//   win over the rest, the other stops' numbers and the travellers' names included. A name of the route that is still
//   hidden touches only labels of the route (another of the three names, their numbers, Pablo's label) and does not
//   fit at the left of its point either; there, a name outside the route gives way to it.
// - Leaving the tour gives the names back: the map names what it named before the tour, at the same date and frame.
// - The first framing of a tour leaves out a place whose location is unknown (its candidates) unless it belongs to the
//   first stop: «La última semana» opens on Jerusalén, without the three candidates of Emaús to the west, and frames
//   them when it reaches their stop. Every other stop of every tour stays in view on opening.
//
// Run from the repository root, one browser at a time:
//   node --test --test-concurrency=1 tests/site/tour-focus.test.mjs
// Needs network access for MapLibre (unpkg.com) and playwright-core with a Chromium: either importable, or
// PLAYWRIGHT_MODULE_DIR=<a node_modules directory that holds it>. CHROME_PATH picks another Chromium binary. It uses
// site/data.json when it exists, BE_DATA_FILE=<data.json> when given, or builds the data into a temporary directory.
// BE_ROOT=<a checkout> tests that checkout's site (the control: on main before this change the tours, the journeys and
// «La última semana» fail). It prints how many stops in focus are named.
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
const JOURNEYS = ['primer-viaje', 'segundo-viaje', 'tercer-viaje', 'viaje-a-roma'];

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
  const site = path.resolve(process.env.BE_SITE_DIR || path.join(ROOT, 'site'));   // another copy of the site is the control
  let data = process.env.BE_DATA_FILE ? path.resolve(process.env.BE_DATA_FILE) : path.join(site, 'data.json');
  if (!fs.existsSync(data)) {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'be-tour-focus-'));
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

async function open(screen, hash = 't=50.3000') {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...screen });
  context.setDefaultTimeout(30000);
  const page = await context.newPage();
  page.pageErrors = [];
  page.on('pageerror', (e) => page.pageErrors.push(e.message));
  await page.route((u) => !u.href.startsWith(base) && !u.hostname.endsWith('unpkg.com'), (r) => r.abort());
  // With an address the landing does not open (portada.js): the map is in view, as after a search.
  await page.goto(`${base}index.html#${hash}`, { waitUntil: 'domcontentloaded' });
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

/** The stops in focus now (on a tour, the stop and the ones before and after it; on a journey of Pablo, the stop where
    he is and the nearest ones before and after it in another place) whose point is in view and free of every card,
    control and sheet; those of them named; and those whose name is hidden although one of its sides is free of all
    that does not give way to a stop in focus (free). What gives way is every label that is not of the route: the name
    of another place, the number of another stop, a traveller's name (Pablo's too), a region, a letter. What does not:
    the edge of the map, the cards and controls, the names of the stops in focus and their numbers (without their lower
    4 px, as in the map), the points of the candidates of these places, and, at the left, the points of every place,
    candidate and finding and the bubbles. Regions count only
    when nothing else is left. */
const focus = (page) => page.evaluate(() => {
  const { BE } = window.__be, E = BE.E, m = window.__be.map, sel = E.sel, mc = m.getContainer(), c = mc.getBoundingClientRect();
  const vivo = (el) => el && !el.hidden && el.offsetParent;
  const cards = ['#leyenda', '#mientras', '#vista-recorrido > *', '#vista-ahora', '#situacion', '#mapa .maplibregl-ctrl-top-right', '.modos', '#tira-suceso', '#leyenda-boton', ...(innerWidth <= 760 ? ['#panel', '#vista-lectura'] : [])]
    .flatMap((q) => [...document.querySelectorAll(q)]).filter(vivo).map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0);
  const places = (p) => { const s = BE.parseSel(p?.sel); return !s ? [] : s.tipo === 'lugar' ? [s.id] : [...BE.implicados(s).lugares]; };
  let ids = [];
  if (sel?.tipo === 'recorrido') {
    const rc = BE.D.recorridos.find((r) => r.id === sel.id), i = BE.recorridos.pasoDe(sel.id);
    ids = [rc.paradas[i - 1], rc.paradas[i], rc.paradas[i + 1]].flatMap(places);
  } else if (sel?.tipo === 'viaje') {
    const w = BE.dondeEsta(E.t);
    if (w?.parada && w.en.viaje?.id === sel.id) {
      const ps = BE.P.filter((x) => x.viaje === w.en.viaje), k = ps.indexOf(w.en), aqui = w.en.lugar.id;
      ids = [aqui];
      for (const d of [-1, 1]) for (let j = k + d; j >= 0 && j < ps.length; j += d) if (ps[j].lugar.id !== aqui) { ids.push(ps[j].lugar.id); break; }
    }
  }
  ids = [...new Set(ids)].filter((id) => BE.L[id]?.lat != null);
  const route = new Set(ids);
  const REGION = ['region', 'provincia', 'pais', 'reino', 'desierto', 'llanura', 'valle'];
  const towns = ids.filter((id) => !REGION.includes(BE.L[id].tipo) && BE.L[id].precision !== 'zona');
  if (towns.length) ids = towns;
  const shown = (e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !e.closest('.sin-etiqueta');
  const box = (r) => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
  // The labels of the route that are drawn: the names of these places and the numbers of their stops.
  const ofRoute = [...mc.querySelectorAll('.marca-lugar .etiqueta, .marca-lugar .region-texto, .marca-num')].filter(shown).map((e) => {
    const num = e.classList.contains('marca-num'), lugar = num ? e.dataset.lugar : e.closest('[data-sel^="lugar:"]')?.dataset.sel.slice(6);
    const r = box(e.getBoundingClientRect());
    return { ...r, bottom: r.bottom - (num ? 4 : 0), what: num ? `num:${lugar}` : `lugar:${lugar}`, lugar };
  }).filter((o) => route.has(o.lugar));
  const points = [...mc.querySelectorAll('.marca-lugar')].filter((e) => e.checkVisibility() && !e.classList.contains('agrupado')
    && !e.classList.contains('region') && !e.classList.contains('agua')).map((e) => {
    const l = BE.L[e.dataset.sel.slice(6)], p = m.project([l.lon, l.lat]), r = e.classList.contains('es-actual') ? 7 : 5;
    return { left: c.left + p.x - r, right: c.left + p.x + r, top: c.top + p.y - r, bottom: c.top + p.y + r, what: `punto:${l.id}`, lugar: l.id };
  }).concat([...mc.querySelectorAll('.cand-punto, .grupo-lugares, .marca-hallazgo')].filter((e) => e.checkVisibility()).map((e) => ({ ...box(e.getBoundingClientRect()), what: e.className.split(' ')[0], focus: e.classList.contains('cand-punto') })));
  const touch = (r, o) => !(r.right + 3 <= o.left || r.left - 3 >= o.right || r.bottom + 1 <= o.top || r.top - 1 >= o.bottom);
  const inMap = (r) => r.left >= c.left && r.right <= c.right && r.top >= c.top && r.bottom <= c.bottom && !cards.some((o) => touch(r, o));
  // A «?» always belongs to what is open, here the stop: it goes before the names, as in the map, and counts at the right too.
  const ofRouteCands = points.filter((o) => o.focus);
  const inView = [], named = [], free = [];
  for (const id of ids) {
    const p = m.project([BE.L[id].lon, BE.L[id].lat]), x = c.left + p.x, y = c.top + p.y;
    if (x < c.left || x > c.right || y < c.top || y > c.bottom || cards.some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)) continue;
    inView.push(id);
    const mk = mc.querySelector(`.marca-lugar[data-sel="lugar:${CSS.escape(id)}"]`);
    if (mk && mk.checkVisibility() && !mk.classList.contains('sin-etiqueta')) { named.push(id); continue; }
    if (!mk || mk.classList.contains('agrupado')) continue;
    // Not named: the name on its own side (the right) and mirrored to the left of its point.
    const et = box(mk.querySelector('.etiqueta, .region-texto').getBoundingClientRect());
    const right = mk.classList.contains('rotulo-izq') ? { ...et, left: 2 * x - et.right, right: 2 * x - et.left } : et;
    const left = { ...right, left: 2 * x - right.right, right: 2 * x - right.left };
    const blocked = (r, more) => !inMap(r) || [...ofRoute, ...more].some((o) => o.what !== `lugar:${id}` && o.what !== `punto:${id}` && touch(r, o));
    if (!blocked(right, ofRouteCands)) free.push(`${id} fits at the right`);
    else if (!blocked(left, points)) free.push(`${id} fits at the left`);
  }
  // What is drawn now and can take a place from a label: every label, number, bubble, candidate point and finding.
  const drawn = [...mc.querySelectorAll('.etiqueta, .region-texto, .marca-num, .pablo-rotulo, .viajero-rotulo, .cand-rotulo, .pildora-carta, .grupo-lugares, .cand-punto, .marca-hallazgo')]
    .filter((e) => shown(e)).map((e) => {
      const r = box(e.getBoundingClientRect()), num = e.classList.contains('marca-num');
      return { ...r, bottom: r.bottom - (num ? 4 : 0), el: e, viajero: e.classList.contains('viajero-rotulo') };
    });
  const hiddenBox = (e) => { const r = e.getBoundingClientRect(); return r.width ? box(r) : null; };
  // A label hidden only because it would leave the map or fall under a card keeps its place in the reparto, as outside
  // a route (Epafras's name off the map keeps Samos without a name at the 15th stop of the third journey).
  const culled = [...mc.querySelectorAll('.etiqueta, .marca-num, .pablo-rotulo, .viajero-rotulo, .cand-rotulo, .pildora-carta')]
    .filter((e) => e.closest('.sin-etiqueta')).map(hiddenBox).filter((r) => r && !inMap(r));
  // The names outside the route hidden in the map although they touch nothing drawn: the caller asks whether the map
  // names them without the rule of the stops in focus (lostForNothing). A stop in focus takes a place only when its
  // name is drawn there (Listra and Derbe hid for Iconio, not drawn either, at the 6th stop of the first journey).
  const lost = [], waiting = [];
  for (const mk of mc.querySelectorAll('.marca-lugar.sin-etiqueta')) {
    const id = mk.dataset.sel.slice(6), k = mk.classList;
    if (route.has(id) || !mk.checkVisibility() || k.contains('agrupado') || k.contains('oculto') || k.contains('otra-epoca') || k.contains('region') || k.contains('agua')) continue;
    // Only the names that wait for nothing at this zoom: a minor one from 6.3, a major one from 4.3.
    const tramo = k.contains('menor') ? 6.3 : ['visitado', 'futuro', 'de-carta', 'resaltado'].some((x) => k.contains(x)) ? -Infinity : 4.3;
    if (m.getZoom() < tramo) continue;
    const r = hiddenBox(mk.querySelector('.etiqueta'));
    // The reparto measures each box once and rounds both outwards: up to 2 px more here (Cos under Samos, 2 px apart).
    if (!r || !inMap(r) || [...drawn, ...culled].some((o) => touch({ left: r.left - 2, right: r.right + 2, top: r.top - 2, bottom: r.bottom + 2 }, o))) continue;
    waiting.push(id);
  }
  // A number of another stop goes before a traveller's name, as outside a route: hidden, it touches more than travellers.
  for (const e of mc.querySelectorAll('.marca-num.sin-etiqueta')) {
    const r = hiddenBox(e);
    if (!r || !inMap(r)) continue;
    const t = drawn.filter((o) => touch({ ...r, bottom: r.bottom - 4 }, o));
    if (t.length && t.every((o) => o.viajero)) lost.push(`num:${e.dataset.lugar} hidden for ${t.map((o) => o.el.textContent).join(', ')}`);
  }
  return { inView, named, free, lost, waiting, zoom: +m.getZoom().toFixed(2) };
});
/** Of the names focus() found waiting, those the map names at the same date and frame without the rule of the stops in
    focus (BE.mapa.conFoco off, the reparto of outside a route): lost to the rule for nothing. A name hidden both ways
    waits for a label that appears closer, as outside a route (Éfeso for Epafras at the 11th stop of the third journey). */
async function lostForNothing(page, ids) {
  if (!ids.length) return [];
  await page.evaluate(() => { window.BE.mapa.conFoco = false; });
  await still(page);
  const named = await page.evaluate((ids) => ids.filter((id) => {
    const mk = window.__be.map.getContainer().querySelector(`.marca-lugar[data-sel="lugar:${CSS.escape(id)}"]`);
    return mk && !mk.classList.contains('sin-etiqueta');
  }), ids);
  await page.evaluate(() => { window.BE.mapa.conFoco = true; });
  await still(page);
  return named.map((id) => `${id} hidden for nothing: named without the rule`);
}

/** Every stop of every guided tour on this screen: the stops in focus seen and named, those without a name although only
    labels outside the route are in the way (bad), and the labels outside the route lost for nothing (lost). */
async function everyTourStop(screen) {
  const page = await open(screen);
  const tours = await page.evaluate(() => window.BE.D.recorridos.map((r) => [r.id, r.paradas.length]));
  assert.ok(tours.length >= 4, 'the tours are there');
  const bad = [], lost = [];
  let seen = 0, nNamed = 0;
  for (const [id, n] of tours) {
    await choose(page, `recorrido:${id}`);
    await still(page);
    for (let i = 0; i < n; i++) {
      if (i) { await page.evaluate((k) => window.BE.recorridos.irA(k), i); await still(page); }
      const f = await focus(page);
      seen += f.inView.length; nNamed += f.named.length;
      if (f.free.length) bad.push(`${id} ${i + 1} (zoom ${f.zoom}): ${f.free.join(', ')}`);
      f.lost.push(...await lostForNothing(page, f.waiting));
      if (f.lost.length) lost.push(`${id} ${i + 1} (zoom ${f.zoom}): ${f.lost.join(', ')}`);
      const malConPablo = await page.evaluate(() => [...document.querySelectorAll('.viajero .viajero-rotulo')].filter((el) => /con Pablo/i.test(el.textContent || '')).map((el) => `${el.closest('.viajero')?.dataset.sel}:${el.textContent.trim()}`));
      if (malConPablo.length) bad.push(`${id} ${i + 1} conPablo: ${malConPablo.join(', ')}`);
    }
    await choose(page, null);
  }
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
  return { bad, lost, seen, nNamed };
}

test('430: on every stop of every guided tour, the stop and the ones before and after it are named unless only the route is in the way', async () => {
  const { bad, lost, seen, nNamed } = await everyTourStop(PHONE);
  assert.ok(seen > 100, `stops in focus checked: ${seen}`);
  console.log(`named stops in focus: ${nNamed}/${seen}`);
  assert.deepEqual(bad, [], 'stops in focus without a name although only labels outside the route are in the way');
  assert.deepEqual(lost, [], 'labels outside the route hidden for nothing, or numbers hidden for a traveller');
});

// At 1440 the map is closer and the names of a tour rarely collide: what is checked is that the rule takes nothing
// from the rest for nothing (Betania's number 1·2 under Jesús's name at the 10th stop of «La última semana»).
test('1440: on every stop of every guided tour, nothing outside the route is hidden for nothing, nor a number for a traveller', async () => {
  const { lost, seen } = await everyTourStop(DESKTOP);
  assert.ok(seen > 100, `stops in focus checked: ${seen}`);
  assert.deepEqual(lost, [], 'labels outside the route hidden for nothing, or numbers hidden for a traveller');
});

test('430: on every stop of Pablo\'s four journeys, the stop where he is and the ones before and after it are named unless only the route is in the way', async () => {
  const page = await open(PHONE);
  const bad = [], lost = [];
  let seen = 0, nNamed = 0;
  for (const id of JOURNEYS) {
    await choose(page, `viaje:${id}`);
    await still(page);
    const ts = await page.evaluate((x) => window.BE.P.filter((s) => s.viaje?.id === x).map((s) => (s.a + s.b) / 2), id);
    for (const [k, t] of ts.entries()) {
      await page.evaluate((x) => window.BE.setT(x), t);
      await still(page);
      const f = await focus(page);
      seen += f.inView.length; nNamed += f.named.length;
      if (f.free.length) bad.push(`${id} ${k + 1} (zoom ${f.zoom}): ${f.free.join(', ')}`);
      f.lost.push(...await lostForNothing(page, f.waiting));
      if (f.lost.length) lost.push(`${id} ${k + 1} (zoom ${f.zoom}): ${f.lost.join(', ')}`);
    }
  }
  assert.ok(seen > 100, `stops in focus checked: ${seen}`);
  console.log(`named stops in focus: ${nNamed}/${seen}`);
  assert.deepEqual(bad, [], 'stops in focus without a name although only labels outside the route are in the way');
  assert.deepEqual(lost, [], 'labels outside the route hidden for nothing, or numbers hidden for a traveller');
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

/** The place names drawn now. */
const named = (page) => page.evaluate(() => [...window.__be.map.getContainer().querySelectorAll('.marca-lugar, .marca-num')]
  .filter((el) => el.checkVisibility() && !el.classList.contains('sin-etiqueta')).map((el) => el.dataset.sel || `num:${el.dataset.lugar}`).sort());

test('430: leaving a tour gives the names back, as they are without it at the same date and frame', async () => {
  const page = await open(PHONE);
  await choose(page, 'recorrido:pedro');
  await still(page);
  await page.evaluate(() => window.BE.recorridos.irA(8));
  await still(page);
  await page.evaluate(() => window.BE.recorridos.salir());
  await still(page);
  const after = await named(page);
  const scene = await page.evaluate(() => { const m = window.__be.map; return { hash: location.hash.slice(1), center: m.getCenter().toArray(), zoom: m.getZoom(), folded: window.BE.fichaPlegada() }; });
  assert.doesNotMatch(scene.hash, /recorrido/, 'the tour is left');
  assert.equal(scene.folded, true, 'the closed card leaves its room to the map');
  await page.context().close();
  const fresh = await open(PHONE, scene.hash);
  // The same screen: with the card folded the map is taller, and more towns fit in it.
  await fresh.evaluate(() => window.BE.plegarFicha(true));
  await still(fresh);
  await fresh.evaluate(({ center, zoom }) => window.__be.map.jumpTo({ center, zoom }), scene);
  await still(fresh);
  const without = await named(fresh);
  assert.deepEqual(after, without, 'the names after leaving the tour and without it');
  assert.ok(without.length > 3, `enough names to compare: ${without.join(', ')}`);
  assert.deepEqual(fresh.pageErrors, []);
  await fresh.context().close();
});

/** What the map shows now of a tour's places: the known ones off the map, and the candidates of a place in view. */
const framing = (page, tour) => page.evaluate((id) => {
  const { BE } = window.__be, m = window.__be.map, b = m.getBounds();
  const rc = BE.D.recorridos.find((r) => r.id === id);
  const places = (p) => { const s = BE.parseSel(p?.sel); return !s ? [] : s.tipo === 'lugar' ? [s.id] : [...BE.implicados(s).lugares]; };
  const all = [...new Set(rc.paradas.flatMap(places))].filter((x) => BE.L[x]);
  const known = all.filter((x) => BE.L[x].lat != null && !BE.candidatosDe(BE.L[x]));
  const REGION = ['region', 'provincia', 'pais', 'reino', 'desierto', 'llanura', 'valle'];
  const towns = known.filter((x) => !REGION.includes(BE.L[x].tipo) && BE.L[x].precision !== 'zona');
  // On a tour an unknown place shows one «?», at the candidate its source prefers.
  const cands = (x) => BE.candidatosVisibles(BE.L[x]).map(({ c }) => c).filter((c) => c === BE.puntoLugar(BE.L[x])?.candidato).map((c) => c.geometria);
  const inside = (g) => b.contains([g.lon, g.lat]);
  return { off: (towns.length ? towns : known).filter((x) => !inside(BE.L[x])),
    cands: Object.fromEntries(all.filter((x) => BE.candidatosDe(BE.L[x])).map((x) => [x, `${cands(x).filter(inside).length}/${cands(x).length}`])),
    zoom: +m.getZoom().toFixed(2) };
}, tour);

for (const screen of [PHONE, DESKTOP]) {
  test(`${screen.name}: «La última semana» opens on Jerusalén without the «?» of Emaús, and frames it at its stop`, async () => {
    const page = await open(screen);
    await choose(page, 'recorrido:la-ultima-semana');
    await still(page);
    let f = await framing(page, 'la-ultima-semana');
    assert.deepEqual(f.off, [], `places of the tour off the map on opening, zoom ${f.zoom}`);
    assert.match(f.cands.emaus ?? '', /^0\/[1-9]/, `the candidates of Emaús in view on opening, zoom ${f.zoom}`);
    const k = await page.evaluate(() => window.BE.D.recorridos.find((r) => r.id === 'la-ultima-semana').paradas.findIndex((p) => p.sel.endsWith('camino-de-emaus')));
    assert.ok(k > 0, 'the stop of Emaús');
    await page.evaluate((i) => window.BE.recorridos.irA(i), k);
    await still(page);
    f = await framing(page, 'la-ultima-semana');
    const [inView, all] = f.cands.emaus.split('/').map(Number);
    assert.equal(inView, all, `the candidates of Emaús in view at their stop: ${f.cands.emaus}, zoom ${f.zoom}`);
    assert.deepEqual(page.pageErrors, []);
    await page.context().close();
  });
}

test('430 and 1440: every tour opens with all its known places in view', async () => {
  for (const screen of [PHONE, DESKTOP]) {
    const page = await open(screen);
    const tours = await page.evaluate(() => window.BE.D.recorridos.map((r) => r.id));
    for (const id of tours) {
      await page.evaluate((x) => { localStorage.removeItem(`biblical-atlas:recorrido:${x}`); }, id);
      await choose(page, `recorrido:${id}`);
      await still(page);
      const f = await framing(page, id);
      assert.deepEqual(f.off, [], `${screen.name}, ${id}: places off the map on opening, zoom ${f.zoom}`);
      await choose(page, null);
    }
    assert.deepEqual(page.pageErrors, []);
    await page.context().close();
  }
});

test('1440: a region next on the route (Cilicia after Antioquía de Siria) does not push Pablo\'s name aside', async () => {
  const page = await open(DESKTOP);
  await choose(page, 'viaje:segundo-viaje');
  await still(page);
  const next = await page.evaluate(() => {
    const ps = window.BE.P.filter((s) => s.viaje?.id === 'segundo-viaje'), aqui = ps[0].lugar.id;
    const sig = ps.find((s) => s.lugar.id !== aqui).lugar;
    window.BE.setT((ps[0].a + ps[0].b) / 2);
    return { aqui, sig: sig.id, tipo: sig.tipo };
  });
  assert.deepEqual(next, { aqui: 'antioquia-de-siria', sig: 'cilicia', tipo: 'region' }, 'the stop after Antioquía de Siria is the region Cilicia');
  await still(page);
  const pablo = await page.evaluate(() => {
    const el = document.querySelector('.pablo');
    return { puesto: !!el?.checkVisibility(), nombre: !!el && !el.classList.contains('sin-etiqueta') && el.querySelector('.pablo-rotulo').checkVisibility({ visibilityProperty: true }) };
  });
  assert.deepEqual(pablo, { puesto: true, nombre: true }, 'Pablo and his name on the map');
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

for (const [width, height] of [[390, 844], [820, 1180]]) {
  test(`automatic tour keeps pause in view while scrolling and stops for twenty seconds at ${width}px`, async () => {
    const page = await open({ viewport: { width, height }, isMobile: true, hasTouch: true }, 'sel=recorrido:pedro&paso=1');
    try {
      await page.clock.install();
      const play = page.locator('[data-recorrido-play]');
      const exposed = () => play.evaluate((b) => {
        const r = b.getBoundingClientRect(), panel = b.closest('#panel-cuerpo').getBoundingClientRect();
        return r.top >= panel.top && r.bottom <= panel.bottom &&
          b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      });
      assert.ok(await exposed(), 'start is visible before tapping');
      await play.tap();
      for (let i = 0; i < 4; i++) {
        if (i) await page.clock.fastForward(9100);
        assert.equal(await page.locator('.progreso-tramo--actual').getAttribute('data-recorrido-ir'), String(i));
        assert.equal(await play.innerText(), 'Pausar');
        assert.ok(await exposed(), `pause at stop ${i + 1}`);
        if (i === 1) {
          const distance = await page.locator('#panel-cuerpo').evaluate((c) => { c.scrollTop = 300; return c.scrollTop; });
          assert.ok(distance > 0, 'the card scrolled');
          assert.ok(await exposed(), 'pause after scrolling');
        }
      }
      assert.ok(await page.evaluate(() => BE.recorridos.playing));
      await play.tap();
      await page.clock.fastForward(20000);
      assert.equal(await page.locator('.progreso-tramo--actual').getAttribute('data-recorrido-ir'), '3');
      await play.tap();
      await page.evaluate(() => BE.recorridos.stop());
      assert.equal(await page.evaluate(() => BE.recorridos.playing), false);
      assert.match(await play.innerText(), /Avance automático/);
      assert.ok(await play.evaluate((b) => {
        const exit = b.closest('#panel-cuerpo').querySelector('[data-recorrido-salir]').getBoundingClientRect();
        const r = b.getBoundingClientRect();
        return r.top < exit.bottom && r.bottom > exit.top && r.right <= exit.left;
      }), 'play shares the row with exit');
    } finally { await page.context().close(); }
  });
}

test('1440: the story is told once, in the card; on the phone the bar with the arrows is over the map', async () => {
  const page = await open(DESKTOP, 'sel=recorrido:de-babilonia-a-jerusalen&paso=3');
  for (const i of [2, 3, 7]) {
    await page.evaluate((k) => window.BE.recorridos.irA(k), i);
    assert.equal(await page.locator('#vista-recorrido :visible').count(), 0, `a box of the story is on the map at stop ${i + 1}`);
    const twice = await page.evaluate((k) => {
      const p = window.BE.D.recorridos.find((r) => r.id === 'de-babilonia-a-jerusalen').paradas[k], all = document.body.innerText;
      return [p.texto, p.no_sabemos].filter(Boolean).map((s) => all.split(s).length - 1);
    }, i);
    assert.ok(twice.length && twice.every((n) => n === 1), `stop ${i + 1}: ${twice}`);
  }
  // Each stop names its own book, and the first one says how many questions there are.
  const eyebrow = () => page.locator('.recorrido .be-card__eyebrow').innerText();
  await choose(page, 'recorrido:pedro');
  await still(page);   // the story opens in the next frame
  await page.evaluate(() => window.BE.recorridos.irA(0));
  assert.match(await eyebrow(), /parada 1 de 16 .*preguntas? de repaso/i);
  await page.evaluate(() => window.BE.recorridos.irA(5));
  assert.match(await eyebrow(), /parada 6 de 16 · Hechos$/i);
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
  const phone = await open(PHONE, 'sel=recorrido:pedro&paso=3');
  assert.equal(await phone.locator('#vista-recorrido .recorrido-flecha:visible').count(), 2);
  await phone.context().close();
});

for (const [width, height] of [[390, 844], [820, 1180]]) {
  test(`${width}: every bar of the two long stories opens its own stop by touch`, async () => {
    const page = await open({ viewport: { width, height }, isMobile: true, hasTouch: true }, 'sel=recorrido:pedro&paso=1');
    for (const id of ['pedro', 'la-ultima-semana']) {
      await choose(page, `recorrido:${id}`);
      await still(page);
      const n = await page.locator('.progreso-tramo').count(), opened = [];
      assert.ok(n >= 16, `${id}: ${n} bars`);
      for (let k = 0; k < n; k++) {
        const r = await page.locator('.progreso-barra').nth(k).evaluate((b) => { b.scrollIntoView({ block: 'center' }); const x = b.closest('button').getBoundingClientRect(), y = b.getBoundingClientRect(); return [x.x + x.width / 2, y.y + y.height / 2]; });
        await page.touchscreen.tap(...r);
        opened.push(await page.evaluate((x) => window.BE.recorridos.pasoDe(x), id));
      }
      assert.deepEqual(opened, [...Array(n).keys()], id);
    }
    await page.context().close();
  });
}

test('the name of the story is on the screen once: in the head of the card or, on a phone, in the bar over the map', async () => {
  for (const screen of [DESKTOP, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]) {
    const page = await open(screen, 'sel=recorrido:de-babilonia-a-jerusalen&paso=3');
    const seen = await page.evaluate(() => {
      const name = BE.D.recorridos.find((r) => r.id === 'de-babilonia-a-jerusalen').titulo;
      return [...document.querySelectorAll('.recorrido-nombre, .recorrido-resumen b')].filter((e) => e.checkVisibility() && e.textContent === name)
        .map((e) => { const r = e.getBoundingClientRect(); return { lines: Math.round(r.height / parseFloat(getComputedStyle(e).lineHeight)), inside: r.top >= 0 && r.bottom <= innerHeight && r.width > 60 }; });
    });
    assert.deepEqual(seen, [{ lines: 1, inside: true }], String(screen.viewport.width));
    await page.context().close();
  }
});

test('a story has one button to share or print, at the foot of the stop', async () => {
  for (const screen of [DESKTOP, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]) {
    const page = await open(screen, 'sel=recorrido:pedro&paso=5');
    await page.locator('#panel-cuerpo .acciones-estudio').waitFor();
    const found = await page.evaluate(() => [...document.querySelectorAll('#panel-cuerpo button')].filter((b) => b.checkVisibility() && /Compartir|Citar|Imprimir/i.test(b.textContent)).map((b) => [b.textContent.trim(), !!b.closest('.acciones-estudio')]));
    assert.deepEqual(found, [['Compartir o imprimir', true]]);
    await page.context().close();
  }
});

test('the two buttons of a story have the same width, also beside a long name', async () => {
  const page = await open(DESKTOP, 'sel=recorrido:pedro&paso=5');
  const measure = () => page.evaluate(() => ['.recorrido-ant', '.recorrido-sig'].map((q) => Math.round([...document.querySelectorAll(q)].find((e) => e.checkVisibility()).getBoundingClientRect().width)));
  const read = await measure();
  assert.ok(Math.abs(read[0] - read[1]) <= 1, `the card: ${read}`);
  await page.evaluate(() => { document.documentElement.requestFullscreen = async () => {}; });
  await page.locator('#panel-cuerpo [data-share-view]').click();
  await page.locator('[data-share-action="present"]').click();
  await still(page);
  const shown = await measure();
  assert.ok(Math.abs(shown[0] - shown[1]) <= 1, `the presentation: ${shown}`);
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

// The dot is drawn over the name of a person or of an unknown place («?»), and took a letter.
test('390: at the first stop of Pedro no dot of a place lies on the name of a person or of an unknown place', async () => {
  const page = await open({ ...PHONE, name: '390', viewport: { width: 390, height: 844 } }, 'sel=recorrido:pedro&paso=1');
  const r = await page.evaluate(() => {
    const box = (e) => e.getBoundingClientRect(), seen = (e) => e.checkVisibility({ visibilityProperty: true });
    const names = [...document.querySelectorAll('.cand:not(.sin-etiqueta) .cand-rotulo, .viajero:not(.sin-etiqueta) .viajero-rotulo')].filter(seen);
    const dots = [...document.querySelectorAll('.punto')].filter((e) => seen(e) && box(e).width);
    return { names: names.length, dots: dots.length, over: names.filter((n) => dots.some((d) => { const a = box(n), b = box(d); return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top; })).map((n) => n.textContent.trim()) };
  });
  assert.ok(r.names && r.dots, `nothing to compare: ${JSON.stringify(r)}`);
  assert.deepEqual(r.over, []);
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

test('a presentation starts at the top of the card, with the stop in the map and the letter large', async () => {
  for (const screen of [DESKTOP, { viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true }]) {
    const page = await open(screen, 'sel=recorrido:pedro&paso=6');
    const width = () => page.evaluate(() => document.querySelector('#mapa').getBoundingClientRect().width);
    const before = await width();
    await page.locator('#panel-cuerpo').evaluate((c) => { c.scrollTop = 400; });
    await page.evaluate(() => { document.documentElement.requestFullscreen = async () => {}; });
    await page.locator('#panel-cuerpo [data-share-view]').click();
    await page.locator('[data-share-action="present"]').click();
    await still(page);
    assert.equal(await page.locator('#panel-cuerpo').evaluate((c) => c.scrollTop), 0);
    for (const q of ['.parada-num', '.parada-cab .be-chrono', '.parada-cab .be-card__title']) assert.ok(await page.locator(q).evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), q);
    const [text, date, title] = await page.evaluate(() => ['.recorrido-texto', '.parada-cab .be-chrono', '.parada-cab .be-card__title'].map((q) => parseFloat(getComputedStyle(document.querySelector(q)).fontSize)));
    assert.ok(text >= 21 && date >= 18 && title > text, `text ${text}, date ${date}, title ${title}`);
    assert.ok(await width() >= before - (screen === DESKTOP ? 101 : 1), `the map went from ${before} to ${await width()} px`);
    const inside = await page.evaluate(() => { const { BE } = window, s = BE.parseSel(BE.D.recorridos.find((r) => r.id === 'pedro').paradas[5].sel), b = window.__be.map.getBounds(); return [...BE.implicados(s).lugares].filter((id) => BE.L[id]?.lat != null).some((id) => b.contains([BE.L[id].lon, BE.L[id].lat])); });
    assert.ok(inside, 'the stop is not on the map');
    await page.locator('.presentar-salir').click();
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('be-presentando')), false);
    assert.deepEqual(page.pageErrors, []);
    await page.context().close();
  }
});

test('in a presentation the arrows and Escape are for the menu or the help that is open, and only the next Escape ends it', async () => {
  const page = await open(DESKTOP, 'sel=recorrido:pedro&paso=5');
  await page.evaluate(() => { document.documentElement.requestFullscreen = async () => {}; BE.recorridos.presentar(true); });
  await still(page);
  const state = () => page.evaluate(() => ({ stop: BE.recorridos.pasoDe('pedro') + 1, showing: document.documentElement.classList.contains('be-presentando') }));
  const same = { stop: 5, showing: true };
  const cases = [
    ['Estudio', '#estudio-menu', () => page.locator('#estudio-boton').click()],
    ['Compartir o imprimir', '#be-share-menu', () => page.locator('#panel-cuerpo [data-share-view]').click()],
    ['Ayuda', '#fechas-ayuda', () => page.evaluate(() => BE.openHelp())],
    ['the options of the timeline', '#linea-menu', () => page.locator('#linea-menu-boton').click()],
  ];
  for (const [name, box, show] of cases) {
    await show();
    await page.locator(box).waitFor();
    await page.locator(box).locator('button').first().focus();
    const focus = () => page.evaluate(() => document.activeElement.textContent.trim());
    const first = await focus();
    await page.keyboard.press('ArrowDown');
    if (box.endsWith('-menu') && box !== '#linea-menu') assert.notEqual(await focus(), first, `${name}: the arrow goes to the next row`);
    assert.deepEqual(await state(), same, `${name}: the arrow moves the story`);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator(box).isVisible(), false, `${name}: Escape leaves it open`);
    assert.deepEqual(await state(), same, `${name}: Escape ends the presentation too`);
  }
  // With the whole screen, the browser keeps Escape and only says that the page is small again.
  await page.locator('#estudio-boton').click();
  await page.waitForTimeout(600);
  await page.evaluate(() => document.dispatchEvent(new Event('fullscreenchange')));
  assert.equal(await page.locator('#estudio-menu').isVisible(), false);
  assert.deepEqual(await state(), same);
  // A dialog does not hear a key that a script sends: it is asked to close, as Escape asks it.
  await page.evaluate(() => {
    localStorage.setItem('biblical-atlas:notes', JSON.stringify({ format: 'biblical-atlas-notes', version: 1, notes: { 'persona:pablo': { text: 'Pablo' } } }));
    document.querySelector('[data-menu="notas"]').click();
  });
  assert.equal(await page.locator('#notes-list').isVisible(), true);
  // With the editor of a note over the list, the editor goes first and the list stays.
  await page.evaluate(() => { document.querySelector('#notes-list [data-notes-edit]').click(); });
  assert.equal(await page.locator('#note-editor').isVisible(), true);
  await page.waitForTimeout(600);
  await page.evaluate(() => document.dispatchEvent(new Event('fullscreenchange')));
  assert.deepEqual([await page.locator('#note-editor').isVisible(), await page.locator('#notes-list').isVisible()], [false, true]);
  await page.evaluate(() => document.dispatchEvent(new Event('fullscreenchange')));
  assert.equal(await page.locator('#notes-list').isVisible(), false);
  assert.deepEqual(await state(), same);
  await page.keyboard.press('ArrowRight');
  assert.equal((await state()).stop, 6);
  await page.keyboard.press('Escape');
  assert.deepEqual(await state(), { stop: 6, showing: false });
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

test('with the dark background the map of a story goes to its stop at once, and every script asks the same BE.reducido()', async () => {
  const site = path.resolve(process.env.BE_SITE_DIR || path.join(ROOT, 'site')), read = (f) => fs.readFileSync(path.join(site, f), 'utf8');
  const js = fs.readdirSync(path.join(site, 'js'), { recursive: true }).map(String)
    .filter((f) => f.endsWith('.js') && !/^app\.[0-9a-f]{12}\.js$/.test(f)).map((f) => path.join('js', f));
  assert.deepEqual(js.filter((f) => read(f).includes('prefers-reduced-motion')), ['js/base.js']);
  // Controls that left the page: no script or style looks for them.
  const all = [...js, ...fs.readdirSync(path.join(site, 'css')).filter((f) => f.endsWith('.css')).map((f) => path.join('css', f))];
  assert.deepEqual(all.filter((f) => /#filtro\b|\.filtro\b|#compartir\b/.test(read(f))), []);
  const page = await open(DESKTOP, 'sel=recorrido:pedro&paso=1');
  const go = (dark, stop) => page.evaluate(([d, i]) => {
    document.documentElement.classList.toggle('be-reunion', d);
    const { map } = window.__be, from = map.getCenter().toArray().join();
    BE.recorridos.irA(i);
    return { moving: map.isMoving(), moved: map.getCenter().toArray().join() !== from };
  }, [dark, stop]);
  assert.equal((await go(false, 5)).moving, true, 'without it the map flies');
  await still(page);
  assert.deepEqual(await go(true, 0), { moving: false, moved: true });
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

test('with the keyboard, the end of a presentation goes to «Estudio» and the end of a story to the card', async () => {
  for (const screen of [DESKTOP, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]) {
    const page = await open(screen, 'sel=recorrido:pedro&paso=5');
    const focus = () => page.evaluate(() => document.activeElement.id || document.activeElement.tagName);
    await page.evaluate(() => { document.documentElement.requestFullscreen = async () => {}; BE.recorridos.presentar(true); });
    await still(page);
    await page.locator('.presentar-salir').focus();
    await page.keyboard.press('Enter');
    assert.equal(await focus(), 'estudio-boton', `${screen.viewport.width}: «Salir»`);
    await still(page);
    await page.locator('[data-recorrido-salir]:visible').first().focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !BE.E.sel && !document.querySelector('#panel-cuerpo .recorrido'));
    await still(page);
    // On a phone a closed card gives its room to the map: what is left of it is its handle.
    assert.equal(await focus(), screen.isMobile ? 'hoja-asa' : 'panel-cuerpo', `${screen.viewport.width}: «Salir y explorar»`);
    assert.deepEqual(page.pageErrors, []);
    await page.context().close();
  }
});

test('a presentation shows every stop of every story whole at 1440 × 900', { timeout: 240000 }, async () => {
  const page = await open(DESKTOP, 'sel=recorrido:pedro&paso=1');
  await page.evaluate(() => { document.documentElement.requestFullscreen = async () => {}; BE.recorridos.presentar(true); });
  await still(page);
  const { stops, out } = await page.evaluate(async () => {
    const body = document.querySelector('#panel-cuerpo'), out = [], frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    let stops = 0;
    for (const story of BE.D.recorridos) {
      window.__be.seleccionar(BE.parseSel(`recorrido:${story.id}`)); await frame();
      for (let i = 0; i < story.paradas.length; i++, stops++) {
        BE.recorridos.irA(i); await frame();
        body.scrollTop = 0;
        const over = body.querySelector('.be-card.recorrido').getBoundingClientRect().bottom - body.getBoundingClientRect().bottom;
        if (over > 0) out.push(`${story.id} ${i + 1}: ${Math.round(over)} px`);
      }
    }
    return { stops, out };
  });
  assert.ok(stops > 40, String(stops));
  assert.deepEqual(out, []);
  await page.context().close();
});

test('the sheet of a story: dates that do not overlap, the address of its start, and the answers on their own page', async () => {
  const page = await open(DESKTOP, 'sel=recorrido:de-babilonia-a-jerusalen&paso=4');
  await page.evaluate(() => { window.print = () => {}; });
  await page.locator('#panel-cuerpo [data-share-view]').click();
  await page.locator('[data-share-action="print"]').click();
  await page.emulateMedia({ media: 'print' });
  const s = await page.evaluate(() => {
    const sheet = document.querySelector('#hoja-recorrido'), years = [...sheet.querySelectorAll('.hoja-anio')].map((x) => x.getBoundingClientRect());
    const hits = years.flatMap((a, i) => years.slice(i + 1).filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)).length;
    const answers = sheet.querySelector('.hoja-respuestas');
    return { n: years.length, hits, text: sheet.textContent, breaks: getComputedStyle(answers).breakBefore, questions: sheet.querySelector('.hoja-preguntas').textContent };
  });
  assert.deepEqual([s.n, s.hits], [8, 0]);
  assert.match(s.text, /#sel=recorrido:de-babilonia-a-jerusalen&paso=1/);
  assert.match(s.questions, /^Parada 4\. ¿/);
  assert.equal(s.breaks, 'page');
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});
