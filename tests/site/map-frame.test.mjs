// How the map frames what is opened, in a real headless browser with MapLibre loaded. Opening a tour, a journey, a
// person or a place puts all its stops in the part of the map that nothing covers: not under the legend (lower left),
// «Mientras tanto» (upper right), the tour's card (upper left), the map's controls (the buttons at the top right, the
// map modes, the event row and «Leyenda» on the phone) or, on the phone, the sheet. A tour's first stop shows
// the whole tour; a later stop keeps the one before and the one after in view. Each way in is checked: a card of the
// landing, the search box and, for the tour, the size the owner reported (1730 by 1170) and the step after it.
//
// At 1440 by 900 the timeline opens at its normal height; raised (linea=grande) it leaves the map 282 px, the hardest
// case. At 430 the sheet covers the lower half. Those are the sizes where the cards covered the stops.
//
// Run from the repository root, one browser at a time:
//   node --test --test-concurrency=1 tests/site/map-frame.test.mjs
// Needs network access for MapLibre (unpkg.com) and playwright-core with a Chromium: either importable, or
// PLAYWRIGHT_MODULE_DIR=<a node_modules directory that holds it>. CHROME_PATH picks another Chromium binary. It uses
// site/data.json when it exists, BE_DATA_FILE=<data.json> when given, or builds the data into a temporary directory.
// BE_ROOT=<a checkout> tests that checkout's site (the control: on main before this change, the tour, the place and the
// journey fail at 1440 and the tour fails at 430 and at 1730).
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
const WIDE = { name: '1730', viewport: { width: 1730, height: 1170 } };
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
    // The chunks of the data (data.core.json, data.detail.json) live beside data.json.
    const chunk = /^data\.[a-z]+\.json$/.test(rel) ? path.join(path.dirname(dataFile), rel) : null;
    const file = rel === 'data.json' ? dataFile : chunk || path.join(siteDir, rel);
    if (file !== dataFile && file !== chunk && !file.startsWith(siteDir)) { res.writeHead(403).end(); return; }
    fs.readFile(file, (err, body) => {
      if (err) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(body);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

let browser, server, base, tmp;
before(async () => {
  const site = path.resolve(process.env.BE_SITE_DIR || path.join(ROOT, 'site'));
  let data = process.env.BE_DATA_FILE ? path.resolve(process.env.BE_DATA_FILE) : path.join(site, 'data.json');
  if (!fs.existsSync(data)) {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'be-map-frame-'));
    execFileSync('python3', [path.join(ROOT, 'scripts/build.py'), '--salida', tmp], { cwd: ROOT, stdio: 'pipe' });
    data = path.join(tmp, 'data.json');
  }
  server = await serve(site, data);
  base = `http://127.0.0.1:${server.address().port}/`;
  const chromium = await loadChromium();
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
});
after(async () => {
  await browser?.close();
  server?.close();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

async function open(screen, hash = '', { webgl = true } = {}) {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...screen });
  // What a browser with WebGL turned off, or with no GPU for it, answers: null.
  if (!webgl) await context.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return /webgl/.test(type) ? null : real.call(this, type, ...rest); };
  });
  context.setDefaultTimeout(30000);
  const page = await context.newPage();
  page.pageErrors = [];
  page.on('pageerror', (e) => page.pageErrors.push(e.message));
  await page.route((u) => !u.href.startsWith(base) && !u.hostname.endsWith('unpkg.com'), (r) => r.abort());
  await page.goto(`${base}index.html${hash ? `#${hash}` : ''}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.BE?.D && window.__be, null, { timeout: 60000 });
  return page;
}
/** The map has loaded and stopped: a frame asked for at load (encuadrarAlCargar) has ended too. */
async function still(page) {
  await page.waitForFunction(() => { const m = window.__be?.map; return !!m && m.loaded() && !m.isMoving(); }, null, { timeout: 60000 });
  await page.waitForTimeout(1000);
  await page.waitForFunction(() => !window.__be.map.isMoving(), null, { timeout: 60000 });
}
/** Clicks a link of the landing, as a person does, with the map in whatever state it is. */
async function fromLanding(screen, href) {
  const page = await open(screen);
  // «Ver en el mapa» with the empty box is a button of the form; the rest are links.
  await page.evaluate((h) => (document.querySelector(`#vista-portada a[href="${h}"]`) || document.querySelector(`#portada-busca[action="${h}"] button[type="submit"]`)).click(), href);
  await still(page);
  return page;
}
async function fromSearch(screen, text) {
  const page = await open(screen, 't=50.3000');
  await still(page);
  await page.locator('#q').fill(text);
  await page.waitForFunction((t) => { const r = document.querySelector('#resultados'); return !r.hidden && r.innerText.includes(t); }, text);
  await page.keyboard.press('Enter');
  await still(page);
  return page;
}

/** The stops that the selection must show, and the ones that are off the map or under a card. A tour's are the places
    of all its stops on the first one, and of the stop and its neighbours on the others; a place's, itself; a person's,
    where the data put them up to ten years around the cursor; anything else's, the places it involves. Regions and
    zones count only when nothing else is left, as on the map. */
const hidden = (page) => page.evaluate(() => {
  const { BE } = window.__be, E = BE.E, m = window.__be.map, sel = E.sel;
  const c = m.getContainer().getBoundingClientRect();
  const cards = ['#leyenda', '#mientras', '#vista-ahora', '#situacion', '#mapa .maplibregl-ctrl-top-right', '.modos', '#tira-suceso', '#leyenda-boton', ...(innerWidth <= 760 ? ['#panel', '#vista-lectura'] : [])]
    .flatMap((q) => [...document.querySelectorAll(q)]).filter((el) => !el.hidden && el.offsetParent)
    .map((el) => ({ el, r: el.getBoundingClientRect() }));
  const places = (p) => { const s = BE.parseSel(p?.sel); return !s ? [] : s.tipo === 'lugar' ? [s.id] : [...BE.implicados(s).lugares]; };
  let ids;
  if (sel.tipo === 'recorrido') {
    const rc = BE.D.recorridos.find((r) => r.id === sel.id), i = BE.recorridos.pasoDe(sel.id);
    ids = (i === 0 ? rc.paradas : [rc.paradas[i - 1], rc.paradas[i], rc.paradas[i + 1]]).flatMap(places);
  } else if (sel.tipo === 'lugar') ids = [sel.id];
  else if (sel.tipo === 'persona') {
    const t = E.t, a = Math.min(t, Math.max(E.vista[0], t - 10)), b = Math.max(t, Math.min(E.vista[1], t + 10));
    ids = BE.estancias(sel.id).filter((e) => e.lugar?.id && e.b >= a && e.a <= b).map((e) => e.lugar.id);
  } else ids = [...E.resaltado.lugares];
  ids = [...new Set(ids)].filter((id) => BE.L[id]?.lat != null);
  const REGION = ['region', 'provincia', 'pais', 'reino', 'desierto', 'llanura', 'valle'];
  const towns = ids.filter((id) => !REGION.includes(BE.L[id].tipo) && BE.L[id].precision !== 'zona');
  if (towns.length && sel.tipo !== 'persona') ids = towns;
  const out = [];
  for (const id of ids) {
    const p = m.project([BE.L[id].lon, BE.L[id].lat]), x = c.left + p.x, y = c.top + p.y;
    if (x < c.left || x > c.right || y < c.top || y > c.bottom) { out.push(`${id} off the map`); continue; }
    const under = cards.find(({ r }) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom);
    if (under) out.push(`${id} under ${under.el.id || [...under.el.classList].find((k) => k !== 'be-float') || under.el.tagName}`);
  }
  return { sel: BE.selTexto(sel), n: ids.length, out, zoom: +m.getZoom().toFixed(2), map: `${Math.round(c.width)}x${Math.round(c.height)}` };
});
async function assertFramed(page, what) {
  const r = await hidden(page);
  console.log(`${what}: ${r.sel}, ${r.n} stops, zoom ${r.zoom}, map ${r.map}${r.out.length ? `, hidden: ${r.out.join(', ')}` : ''}`);
  assert.ok(r.n > 0, `${what}: nothing to check`);
  assert.deepEqual(r.out, [], `${what}: stops off the map or under a card at zoom ${r.zoom}, map ${r.map}`);
  assert.deepEqual(page.pageErrors, []);
  return r;
}

const TOUR = 'sel=recorrido:de-babilonia-a-jerusalen&paso=1';
const LANDING = [
  ['the tour «De Babilonia a Jerusalén»', `#${TOUR}`],
  // The question on Judá opens a date with nothing chosen: landing.test.mjs checks that Jerusalén is in view.
  ['the question about Babilonia in 30 e.c.', '#sel=evento:colonia-judia-en-babilonia&t=30.5000'],
  ['the example Pedro, a person', '#sel=persona:pedro'],
  ['the question about the letters', '#sel=carta:1-tesalonicenses&cartas=todas'],
];

test('each card of the landing opens with every stop clear of the cards, at 1440 by 900 and at 430', async () => {
  for (const screen of [DESKTOP, PHONE]) {
    for (const [what, href] of LANDING) {
      const page = await fromLanding(screen, href);
      await assertFramed(page, `${screen.name}, landing, ${what}`);
      await page.context().close();
    }
  }
});

test('390 by 844: a stop of a story and the ones beside it are clear of the bar, the buttons and the sheet', async () => {
  const small = { ...PHONE, name: '390', viewport: { width: 390, height: 844 } };
  for (const [story, stop] of [['cartas-y-ciudades', 5], ['cartas-y-ciudades', 9], ['pedro', 11], ['de-babilonia-a-jerusalen', 4]]) {
    const page = await open(small, `sel=recorrido:${story}&paso=${stop}`);
    await still(page);
    await assertFramed(page, `390, ${story}, stop ${stop}`);
    await page.context().close();
  }
  // The card behind a reading is not taller than the reading: it would stick out, and take the room of the map.
  const page = await open(small, 'leer=hch-27');
  await still(page);
  const [card, reading, malta] = await page.evaluate(() => ['#panel', '#vista-lectura', '#mapa [data-sel="lugar:malta"] .punto'].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return { x: r.x, y: r.y }; }));
  assert.ok(card.y >= reading.y, `the card starts at ${card.y} and the reading at ${reading.y}`);
  assert.ok(malta.x > 0 && malta.x < 390 && malta.y > 56 && malta.y < reading.y, `Malta is at ${JSON.stringify(malta)}`);
  // Nor when the card is one that asks for half of the screen on its own (a person, an event, a find). The sheet gives 24 px
  // to the bar of what you follow (linea.css, --hoja-cede).
  const tallest = await page.evaluate(() => {
    document.head.insertAdjacentHTML('beforeend', '<style>.be-app { --hoja-parte: 36vh; } .be-app[data-card="persona"] { --hoja-parte: 48vh; }</style>');
    document.querySelector('.be-app').dataset.card = 'persona';
    return parseFloat(getComputedStyle(document.querySelector('#panel')).maxHeight);
  });
  assert.ok(Math.abs(tallest - (844 * 0.36 - 24)) < 1, `the card behind the reading can be ${tallest} px tall`);
  await page.context().close();
});

test('the tour the owner opened, at 1730 by 1170, shows Babilonia and Jerusalén clear of the cards', async () => {
  const page = await fromLanding(WIDE, `#${TOUR}`);
  const r = await assertFramed(page, '1730, landing, the tour');
  // The same tour from a shared link frames the same way: a link without a frame of its own is a fresh open.
  const shared = await open(WIDE, `t=-605.4422&v=40&${TOUR}&mapa=antiguo`);
  await still(shared);
  const s = await assertFramed(shared, '1730, shared link to the tour');
  assert.ok(Math.abs(s.zoom - r.zoom) < 0.3, `the shared link opens at zoom ${s.zoom}, the landing at ${r.zoom}`);
  await page.context().close();
  await shared.context().close();
});

test('a tour and a journey from the search box frame all their stops; the next stop keeps its neighbours in view', async () => {
  for (const screen of [DESKTOP, PHONE]) {
    const page = await fromSearch(screen, 'De Babilonia a Jerusalén');
    await assertFramed(page, `${screen.name}, search, the tour`);
    // Stop 2, the fall of Babilonia, is Babilonia alone: Jerusalén, where stop 1 was, stays in view.
    await page.evaluate(() => window.BE.recorridos.avanzar(1));
    await still(page);
    assert.equal(await page.evaluate(() => window.BE.recorridos.pasoDe('de-babilonia-a-jerusalen')), 1);
    await assertFramed(page, `${screen.name}, the tour's stop 2`);
    await page.context().close();
    const place = await fromSearch(screen, 'Éfeso');
    assert.equal((await assertFramed(place, `${screen.name}, search, a place`)).sel, 'lugar:efeso');
    await place.context().close();
    const journey = await fromSearch(screen, 'Primer viaje');
    await assertFramed(journey, `${screen.name}, search, a journey`);
    await journey.context().close();
  }
});

test('the tour with the strip raised at 1440, and an event chosen on the timeline on the phone, keep every stop clear', async () => {
  // Raised by hand (T or linea=grande) the map is 282 px tall: the stops go above the legend or between the cards.
  const tall = await open(DESKTOP, `t=-605.4422&v=40&${TOUR}&linea=grande`);
  await still(tall);
  await assertFramed(tall, '1440, strip raised, the tour');
  await tall.context().close();
  // On the phone, «Babilonia destruye Jerusalén» pressed on the timeline put Babilonia under the map's buttons.
  const page = await open(PHONE, 't=-605.4422&v=40');
  await still(page);
  const id = await page.evaluate(() => { const m = window.BE.lineaMarcas().find((q) => q.name === 'Babilonia destruye Jerusalén'); document.querySelector('#linea-cuerpo').scrollTop = Math.max(0, m.top - 60); return m.id; });
  // The lanes draw only the marks near what is in view: wait for this one after scrolling to it.
  await page.waitForFunction((i) => document.querySelector(`#linea-filas .m[data-id="${CSS.escape(i)}"]`), id);
  const [x, y] = await page.evaluate((i) => { const r = document.querySelector(`#linea-filas .m[data-id="${CSS.escape(i)}"] .m-nombre .t`).getBoundingClientRect(); return [r.left + Math.min(r.width / 2, 20), r.top + r.height / 2]; }, id);
  await page.touchscreen.tap(x, y);
  await still(page);
  assert.equal(await page.evaluate(() => window.BE.selTexto(window.BE.E.sel)), 'evento:destruccion-de-jerusalen-607');
  await assertFramed(page, '430, an event pressed on the timeline');
  await page.context().close();
});

test('430: in reading mode the passage chosen is framed above the reading sheet, not under it', async () => {
  // The reading sheet takes 46 % of the screen, more than the 60 % of the map the margin was capped at: the lower part
  // of the sheet covered what was framed.
  const page = await open(PHONE, 'leer=hch-16');
  await still(page);
  await page.waitForFunction(() => !document.querySelector('#vista-lectura')?.hidden && document.querySelector('[data-lectura-pasaje]'));
  for (const i of [0, 3]) {
    await page.evaluate((k) => document.querySelector(`[data-lectura-pasaje="${k}"]`).click(), i);
    await still(page);
    await assertFramed(page, `430, reading Hechos 16, passage ${i + 1}`);
  }
  await page.context().close();
});

/** Which of these places are inside the map and above the phone's sheet (not necessarily clear of the cards). */
const inView = (page, ids) => page.evaluate((list) => {
  const { BE } = window.__be, m = window.__be.map, c = m.getContainer().getBoundingClientRect();
  const sheet = innerWidth <= 760 ? document.querySelector('#panel').getBoundingClientRect().top : c.bottom;
  return Object.fromEntries(list.map((id) => {
    const p = m.project([BE.L[id].lon, BE.L[id].lat]), x = c.left + p.x, y = c.top + p.y;
    return [id, x >= c.left && x <= c.right && y >= c.top && y <= Math.min(c.bottom, sheet)];
  }));
}, ids);

// Sergio found the map too close when it opens: «Abrir el mapa» showed the Aegean and little else, and a person filled
// the map edge to edge. Opening now shows the region from Greece to Judea; a person comes with the land around them.
test('1440: a link to the graph, to a connection or to a reading frames beside it, though the map comes after it', async () => {
  for (const [hash, view, places] of [['grafo=lugar:jerusalen', '#vista-grafo', ['jerusalen']], ['leer=hch-16', '#vista-lectura', ['filipos']],
    ['conexion=persona:pablo~persona:timoteo', '#vista-conexion', []]]) {
    const page = await open(DESKTOP, hash);
    await still(page);
    const r = await page.evaluate(([view, places]) => {
      const { BE, map } = window.__be, box = map.getContainer().getBoundingClientRect(), edge = document.querySelector(view).getBoundingClientRect().right;
      return { covered: Math.round(edge - box.left), padding: map.getPadding().left, wide: box.width,
        hidden: places.filter((id) => { const x = map.project([BE.L[id].lon, BE.L[id].lat]).x; return x <= edge - box.left || x >= box.width; }) };
    }, [view, places]);
    console.log(`1440, ${hash}: ${JSON.stringify(r)}`);
    assert.ok(r.covered > 100 && r.covered < r.wide - 240, `${hash}: the view covers ${r.covered} px, this proves nothing`);
    assert.equal(r.padding, r.covered, hash);
    assert.deepEqual(r.hidden, [], `${hash}: places under the view`);
    assert.deepEqual(page.pageErrors, []);
    await page.context().close();
  }
});

test('the map opens wide enough to see the region: «Abrir el mapa», and a person with the land around them', async () => {
  for (const [screen, places, zmax] of [[DESKTOP, ['atenas', 'efeso', 'antioquia-de-siria', 'jerusalen'], 4.7], [PHONE, ['atenas', 'efeso', 'troas'], 4.4]]) {
    const page = await fromLanding(screen, '#t=50.3000');
    const zoom = await page.evaluate(() => window.__be.map.getZoom());
    const v = await inView(page, places);
    console.log(`${screen.name}, «Abrir el mapa»: zoom ${zoom.toFixed(2)}, ${JSON.stringify(v)}`);
    assert.ok(zoom <= zmax, `${screen.name}: opens at zoom ${zoom.toFixed(2)}`);
    assert.deepEqual(Object.keys(v).filter((k) => !v[k]), [], `${screen.name}: places out of view on opening`);
    assert.deepEqual(page.pageErrors, []);
    await page.context().close();
  }
  // Pedro in 30: his places in Galilea and Judea, and around them Damasco and Gaza.
  const page = await open(DESKTOP, 't=30.5000&sel=persona:pedro');
  await still(page);
  await assertFramed(page, '1440, Pedro in 30');
  const v = await inView(page, ['damasco', 'gaza']);
  console.log(`1440, Pedro in 30: ${JSON.stringify(v)}`);
  assert.deepEqual(v, { damasco: true, gaza: true });
  await page.context().close();
});

// The tall card lifts its row over the middle of the map. That row counted as cards at the top, and Samaria, a zone among
// the places of Pedro, brought the map as close as for a zone alone: «Jerusalén» was cut in half by the card.
test('390: the card of Pedro leaves all his places on the map, with Jerusalén above the card', async () => {
  const page = await open({ ...PHONE, name: '390', viewport: { width: 390, height: 844 } }, 'sel=persona:pedro');
  await still(page);
  const r = await page.evaluate(() => { const m = window.__be.map, c = m.getContainer().getBoundingClientRect(), l = window.BE.L.jerusalen, p = m.project([l.lon, l.lat]); return { y: Math.round(c.top + p.y), left: Math.round(p.x), width: Math.round(c.width), card: Math.round(document.getElementById('panel').getBoundingClientRect().top), zoom: m.getZoom() }; });
  assert.ok(r.y > 60 && r.y < r.card - 14 && r.left > 0 && r.left < r.width, JSON.stringify(r));
  assert.ok(r.zoom > 4.8, `the places are in one knot: zoom ${r.zoom}`);
  await page.context().close();
});

// MapLibre throws while it is created when the browser has no WebGL. That error stopped the start of the whole page: the
// timeline was drawn, but the landing, the studio's views and the history never started, over an empty map with no word.
test('without WebGL the page says that the map could not be loaded, and the timeline, the search and the cards work', async () => {
  for (const screen of [DESKTOP, PHONE]) {
    const page = await open(screen, 't=50.3000', { webgl: false });
    const at = (what) => `${screen.name}: ${what}`;
    const E = () => page.evaluate(() => ({ sel: window.BE.E.sel ? window.BE.selTexto(window.BE.E.sel) : null, t: window.BE.E.t }));
    assert.equal(await page.evaluate(() => window.__be.map), null, at('MapLibre found WebGL: this test proves nothing'));

    const note = page.locator('#mapa .sin-mapa:not(#estado-mapa)');
    await note.first().waitFor();   // wait for the final error notice, not the transient #estado-mapa loading line
    assert.equal(await note.count(), 1, at('one message'));
    assert.match(await note.textContent(), /^No se pudo cargar .*La línea de tiempo y las fichas funcionan/);
    assert.ok(await note.evaluate((el) => {
      const b = el.getBoundingClientRect();
      return [[b.left + 3, b.top + 3], [b.right - 3, b.top + 3], [b.left + 3, b.bottom - 3], [b.right - 3, b.bottom - 3]].every(([x, y]) => document.elementFromPoint(x, y) === el);
    }), at('something covers the message'));

    // «Leyenda» has nothing to open, the box of the legend is not drawn empty, and no #situacion panels are inserted.
    const legend = await page.evaluate(() => {
      const b = document.querySelector('#leyenda-boton'), box = document.querySelector('#leyenda');
      b.click();
      return { off: b.disabled, expanded: b.getAttribute('aria-expanded'), drawn: box.checkVisibility({ opacityProperty: true }), situacion: document.querySelectorAll('#situacion').length };
    });
    assert.deepEqual(legend, { off: true, expanded: 'false', drawn: false, situacion: 0 }, at('the legend without a map'));

    await page.locator('#q').fill('Corinto');
    await page.waitForFunction(() => { const r = document.querySelector('#resultados'); return !r.hidden && r.innerText.includes('Corinto'); });
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => /Corinto/.test(document.querySelector('#panel-cuerpo h2')?.textContent || ''));
    const found = await E();
    assert.equal(found.sel, 'lugar:corinto', at('the search opens the card'));

    // A link of the card opens another card, and Back returns.
    await page.locator('#panel-cuerpo [data-sel]:not([data-sel^="lugar:corinto"]):visible').first().click();
    await page.waitForFunction(() => window.BE.E.sel && window.BE.selTexto(window.BE.E.sel) !== 'lugar:corinto');
    await page.locator('[data-historia="atras"]:visible').first().click();   // waits until the button is on, as a person does
    await page.waitForFunction(() => window.BE.E.sel && window.BE.selTexto(window.BE.E.sel) === 'lugar:corinto');

    // The timeline plays, and stops.
    const before = (await E()).t;
    await page.locator('#reproducir').click();
    await page.waitForFunction((t) => window.BE.E.t > t, before);
    await page.evaluate(() => { if (window.BE.E.play) document.querySelector('#reproducir').click(); });

    // The map's modes and the views that would draw on the map do nothing wrong.
    for (const mode of ['cortina', 'actual', 'antiguo']) {
      await page.evaluate((m) => document.querySelector(`[data-mapa="${m}"]:not(#app)`).click(), mode);
      assert.equal(await page.locator('#cortina').isVisible(), false, at(`${mode}: a curtain over no map`));
    }
    for (const hash of ['sel=recorrido:de-babilonia-a-jerusalen&paso=1', 'sel=viaje:segundo-viaje', 'sel=persona:pedro']) {
      await page.evaluate((h) => { location.hash = h; }, hash);
      await page.waitForFunction((k) => window.BE.E.sel && window.BE.selTexto(window.BE.E.sel).startsWith(k), hash.match(/sel=(\w+)/)[1]);
    }
    await page.evaluate(() => { document.querySelector('#estudio-boton').click(); document.querySelector('[data-menu="conexion"]').click(); });
    await page.locator('[data-conexion-grafo]').click();
    await page.locator('#vista-grafo').waitFor({ state: 'visible' });
    await page.waitForTimeout(500);
    assert.deepEqual(page.pageErrors, [], at('errors on the page'));
    await page.context().close();
  }
});

test('F-050: at zoom 14 the curtain hides coarse grounds covered by a finer one', async () => {
  const page = await open(DESKTOP, 't=33.6&v=40&sel=lugar:jerusalen&mapa=cortina');
  await still(page);
  await page.waitForFunction(() => window.__be?.map?.getLayer?.('be-cortina-jerusalen'), null, { timeout: 30000 });
  await page.evaluate(() => window.__be.map.jumpTo({ center: [35.235, 31.778], zoom: 14 }));
  await page.waitForTimeout(400);
  const vis = await page.evaluate(() => {
    const m = window.__be.map;
    return Object.fromEntries(['mundo', 'mediterraneo', 'israel', 'jerusalen'].map((id) => [id, m.getLayoutProperty(`be-cortina-${id}`, 'visibility')]));
  });
  assert.deepEqual(vis, { mundo: 'none', mediterraneo: 'none', israel: 'none', jerusalen: 'visible' });
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

test('F-052: an online event after a failed present-day style asks for the style once and shows a notice while offline', async () => {
  const page = await open(DESKTOP, 'sel=lugar:mileto&mapa=antiguo');
  await still(page);
  let styleRequests = 0;
  let allowStyle = false;
  await page.unrouteAll();
  await page.route((u) => {
    if (u.href.startsWith(base)) return false;
    if (u.href.includes('tiles.openfreemap.org/styles/positron')) {
      styleRequests++;
      return true;
    }
    return true;
  }, (r) => {
    if (allowStyle && r.request().url().includes('tiles.openfreemap.org/styles/positron')) {
      r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ version: 8, sources: {}, layers: [{ id: 'bg-ok', type: 'background', paint: { 'background-color': '#eeeeee' } }] }) });
    } else {
      r.abort('internetdisconnected');
    }
  });
  await page.locator('.modos [data-mapa="actual"]').click();
  // Wait for the two initial attempts to fail and fall back.
  await page.waitForSelector('#aviso-actual:not([hidden])', { timeout: 10000 });
  const beforeOnline = styleRequests;
  assert.ok(beforeOnline >= 1, `expected style request(s) before online, got ${beforeOnline}`);
  const onlineFailMsg = await page.locator('#aviso-actual').textContent();
  assert.match(onlineFailMsg, /No se pudo cargar el mapa actual\..*Volver a intentarlo/);
  assert.doesNotMatch(onlineFailMsg, /Sin conexión/i, 'navigator.onLine true must never show Sin conexión');
  // Now connection returns: online event asks for the style once and hides the notice.
  allowStyle = true;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForFunction(() => window.__be?.map?.getLayer?.('bg-ok'), null, { timeout: 10000 });
  assert.equal(styleRequests, beforeOnline + 1, 'online event asks for the style once');
  assert.equal(await page.locator('#aviso-actual').isVisible(), false, 'notice hides once style loads');
  // A 503 tile while online shows «No se pudo cargar el mapa actual.» with retry (not «Sin conexión»),
  // stays visible even if one later tile loads (holes may remain), and clears on retry / online.
  await page.evaluate(() => window.__be.map.fire('error', { error: { status: 503, url: 'https://tiles.openfreemap.org/planet/tile.pbf', message: 'Service Unavailable' } }));
  await page.waitForTimeout(100);
  const msg503 = await page.locator('#aviso-actual').textContent();
  assert.equal(await page.locator('#aviso-actual').isVisible(), true, 'a 503 tile shows the retry notice');
  assert.match(msg503, /No se pudo cargar el mapa actual\..*Volver a intentarlo/);
  assert.doesNotMatch(msg503, /Sin conexión/i);
  await page.evaluate(() => window.__be.map.fire('sourcedata', { sourceId: 'openmaptiles', isSourceLoaded: true, tile: { state: 'loaded' } }));
  await page.waitForTimeout(100);
  assert.equal(await page.locator('#aviso-actual').isVisible(), true, 'a single loaded tile must not hide the notice while holes may stay');
  // Keyboard Enter on «Volver a intentarlo» clears the notice and must not drop focus to document.body.
  await page.locator('#aviso-actual [data-reintentar-actual]').focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  assert.equal(await page.locator('#aviso-actual').isVisible(), false, 'retry clears the notice');
  const focTag = await page.evaluate(() => document.activeElement?.tagName || '');
  assert.notEqual(focTag, 'BODY', 'retry via keyboard must not drop focus to BODY');
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

test('F-052: offline notice leaves zoom-out, credits and curtain handle clear on phone, and quick reconnect cancels old retry timer', async () => {
  const page = await open(PHONE, 'sel=lugar:mileto&mapa=antiguo');
  await still(page);
  let styleRequests = 0;
  let allowStyle = false;
  await page.unrouteAll();
  await page.route((u) => {
    if (u.href.startsWith(base)) return false;
    if (u.href.includes('tiles.openfreemap.org/styles/positron')) styleRequests++;
    return true;
  }, (r) => {
    if (allowStyle && r.request().url().includes('tiles.openfreemap.org/styles/positron')) {
      // Delay the style response past the 1 s retry timer so an uncancelled timer fires mid-flight and fails the test.
      setTimeout(() => {
        r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ version: 8, sources: {}, layers: [{ id: 'bg-ok', type: 'background', paint: { 'background-color': '#eeeeee' } }] }) }).catch(() => {});
      }, 1100);
    } else r.abort('internetdisconnected');
  });
  await page.locator('.modos [data-mapa="actual"]').click();
  // Reconnect 200 ms after first failure: old 1 s timer must be cancelled so style is not requested again.
  await page.waitForTimeout(200);
  const beforeQuick = styleRequests;
  allowStyle = true;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForTimeout(1500);
  assert.equal(styleRequests, beforeQuick + 1, 'quick reconnect cancelled the 1 s retry timer');
  // Check notice placement on phone does not overlap zoom-out or credits.
  allowStyle = false;
  await page.evaluate(() => window.__be.map.fire('error', { error: { url: 'https://tiles.openfreemap.org/planet/tile.pbf', message: 'Failed to fetch' } }));
  await page.waitForSelector('#aviso-actual:not([hidden])', { timeout: 5000 });
  const overlap = await page.evaluate(() => {
    const a = document.querySelector('#aviso-actual').getBoundingClientRect();
    const hits = (q) => {
      const el = document.querySelector(q);
      if (!el || !el.offsetParent) return false;
      const b = el.getBoundingClientRect();
      return !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
    };
    return { zoomOut: hits('.maplibregl-ctrl-zoom-out'), attrib: hits('.maplibregl-ctrl-attrib-button') };
  });
  assert.deepEqual(overlap, { zoomOut: false, attrib: false }, `offline notice overlapped controls: ${JSON.stringify(overlap)}`);
  // In curtain mode on phone, «Mapa antiguo» (.cortina-tag--izq) must remain clickable (not covered by #aviso-actual).
  await page.locator('.modos [data-mapa="cortina"]').click();
  await page.waitForTimeout(300);
  const curtainHit = await page.evaluate(() => {
    const tag = document.querySelector('.cortina-tag--izq');
    const r = tag?.getBoundingClientRect();
    if (!r || !r.width) return null;
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { ok: top === tag || tag.contains(top), topId: top?.id || top?.className || '' };
  });
  assert.equal(curtainHit?.ok, true, `phone curtain «Mapa antiguo» covered: ${JSON.stringify(curtainHit)}`);
  // Once the notice clears, the phone curtain returns up from where the notice pushed it down.
  await page.evaluate(() => { window.BE.E.cortinaX = 0.2; window.__be.map.fire('move'); });
  await page.waitForTimeout(150);
  const yWithNotice = await page.evaluate(() => parseFloat(document.querySelector('#cortina').style.getPropertyValue('--y')));
  allowStyle = true;
  await page.locator('#aviso-actual [data-reintentar-actual]').click();
  await page.waitForSelector('#aviso-actual', { state: 'hidden', timeout: 5000 });
  const yAfter = await page.evaluate(() => parseFloat(document.querySelector('#cortina').style.getPropertyValue('--y')));
  assert.ok(yAfter < yWithNotice - 10, `phone curtain stayed pushed down after notice hid (${yWithNotice} -> ${yAfter})`);
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
  // On desktop, closed legend heading must remain clickable when #aviso-actual is visible.
  const desk = await open(DESKTOP, 't=50.3000&mapa=actual');
  await still(desk);
  await desk.evaluate(() => window.__be.map.fire('error', { error: { status: 503, url: 'https://tiles.openfreemap.org/planet/tile.pbf', message: '503' } }));
  await desk.waitForSelector('#aviso-actual:not([hidden])', { timeout: 5000 });
  if (await desk.getAttribute('#leyenda .leyenda-cabecera', 'aria-expanded') === 'true') await desk.click('#leyenda .leyenda-cabecera');
  const legHit = await desk.evaluate(() => {
    const cab = document.querySelector('#leyenda .leyenda-cabecera');
    const r = cab?.getBoundingClientRect();
    const top = r && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { ok: !!top && (top === cab || cab.contains(top)), topId: top?.id || top?.className || '' };
  });
  assert.equal(legHit.ok, true, `desktop closed legend heading covered: ${JSON.stringify(legHit)}`);
  // In Cortina at 1440 px with the reading panel open, #aviso-actual centres in the free area clear of #vista-lectura.
  await desk.locator('.modos [data-mapa="cortina"]').click();
  await desk.evaluate(() => { window.BE.lectura.abrir('mateo-4'); });
  await desk.waitForSelector('#vista-lectura:not([hidden])', { timeout: 5000 });
  await desk.waitForTimeout(200);
  const clearLectura = await desk.evaluate(() => {
    const a = document.querySelector('#aviso-actual').getBoundingClientRect();
    const l = document.querySelector('#vista-lectura').getBoundingClientRect();
    return { left: Math.round(a.left), lecturaRight: Math.round(l.right), ok: a.left >= l.right - 1 };
  });
  assert.equal(clearLectura.ok, true, `#aviso-actual cut by reading panel in Cortina: ${JSON.stringify(clearLectura)}`);
  await desk.context().close();
});

test('F-057: keyboard Enter (detail === 0) on the overview map does not jump to a corner, while pointer click still moves', async () => {
  const page = await open(DESKTOP, 'sel=lugar:corinto');
  await still(page);
  await page.waitForSelector('#situacion:not([hidden])', { timeout: 10000 });
  const before = await page.evaluate(() => window.__be.map.getCenter().toArray());
  await page.locator('#situacion').focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(900);
  const afterKey = await page.evaluate(() => window.__be.map.getCenter().toArray());
  assert.ok(Math.hypot(afterKey[0] - before[0], afterKey[1] - before[1]) < 0.05, `Enter moved map from ${before} to ${afterKey}`);
  // A mouse click on the right side of the overview map still moves the map east.
  const box = await page.locator('#situacion').boundingBox();
  await page.mouse.click(box.x + box.width * 0.75, box.y + box.height * 0.5);
  await page.waitForTimeout(900);
  const afterClick = await page.evaluate(() => window.__be.map.getCenter().toArray());
  assert.ok(afterClick[0] > before[0] + 10, `pointer click did not move map east: ${before} -> ${afterClick}`);
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

test('F-019: on phone, zoom buttons centre on the free map so the selected place stays visible and named at zoom 14', async () => {
  const page = await open(PHONE, 't=50.3000&v=40&sel=lugar:filipos&mapa=antiguo');
  await still(page);
  // Zoom in to max zoom via the real + button: Filipos stays inside the free area above the sheet, with its label visible.
  for (let i = 0; i < 7; i++) {
    await page.locator('.maplibregl-ctrl-zoom-in').click();
    await page.waitForTimeout(350);
  }
  await still(page);
  const zoomed = await page.evaluate(() => {
    const m = window.__be.map, sheet = document.querySelector('#panel').getBoundingClientRect().top;
    const mark = document.querySelector('.marca-lugar[data-sel="lugar:filipos"]');
    const lbl = mark?.querySelector('.etiqueta');
    const r = lbl?.getBoundingClientRect();
    return {
      zoom: +m.getZoom().toFixed(2),
      visible: !!lbl && getComputedStyle(lbl).visibility === 'visible',
      aboveSheet: !!r && r.top >= 0 && r.bottom <= sheet,
    };
  });
  assert.ok(zoomed.zoom >= 13.5, `expected close zoom, got ${zoomed.zoom}`);
  assert.equal(zoomed.visible, true, 'selected place label stays visible at zoom 14');
  assert.equal(zoomed.aboveSheet, true, 'selected place stays above the phone sheet at zoom 14');
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
  // Phone + then − with no place selected must return to the same centre (no south drift).
  const driftPage = await open(PHONE, 't=50.3000&mapa=antiguo');
  await still(driftPage);
  const c0 = await driftPage.evaluate(() => window.__be.map.getCenter().toArray());
  await driftPage.locator('.maplibregl-ctrl-zoom-in').click();
  await still(driftPage);
  await driftPage.locator('.maplibregl-ctrl-zoom-out').click();
  await still(driftPage);
  const c1 = await driftPage.evaluate(() => window.__be.map.getCenter().toArray());
  assert.ok(Math.abs(c1[0] - c0[0]) < 0.05 && Math.abs(c1[1] - c0[1]) < 0.05, `phone + then − drifted from ${c0} to ${c1}`);
  await driftPage.context().close();
});

test('I-09: a journey stop frames its neighbours, and a wider view that holds a journey stays put', async () => {
  const page = await open(DESKTOP, 'sel=parada:viaje-a-roma/6');
  await still(page);
  const stops = await inView(page, ['salmone', 'bellos-puertos', 'cauda']);
  assert.deepEqual(stops, { salmone: true, 'bellos-puertos': true, cauda: true }, 'stop 6 frames Salmone and Cauda too');
  // Zoom out wide so Roma and Antioquía both fit, then open primer-viaje: the wider frame is kept.
  await page.evaluate(() => window.__be.map.jumpTo({ center: [28, 38], zoom: 3.6 }));
  await page.waitForTimeout(300);
  const zBefore = await page.evaluate(() => window.__be.map.getZoom());
  await page.evaluate(() => window.__be.seleccionar({ tipo: 'viaje', id: 'primer-viaje' }));
  await still(page);
  const zAfter = await page.evaluate(() => window.__be.map.getZoom());
  assert.ok(Math.abs(zAfter - zBefore) < 0.2, `wider zoom ${zBefore.toFixed(2)} was not kept (became ${zAfter.toFixed(2)})`);
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

test('F-069/F-078/F-170b: Nazaret stays in free area on phone after + x3, curtain tags stay uncovered at 820x1180, and Tab stops on map are in view', async () => {
  // F-069: on phone, Nazaret + 3 times stays above the sheet in the free area (fails on old site where + zooms to canvas centre).
  const p1 = await open(PHONE, 'sel=lugar:nazaret');
  await still(p1);
  for (let i = 0; i < 3; i++) {
    await p1.locator('.maplibregl-ctrl-zoom-in').click();
    await still(p1);
  }
  const naz = await p1.evaluate(() => {
    const sheet = document.querySelector('#panel').getBoundingClientRect().top;
    const pt = document.querySelector('.marca-lugar[data-sel="lugar:nazaret"] .punto')?.getBoundingClientRect();
    return { exists: !!pt, aboveSheet: !!pt && pt.top >= 0 && pt.bottom <= sheet };
  });
  assert.deepEqual(naz, { exists: true, aboveSheet: true }, 'Nazaret stays in free area above phone sheet after + x3');
  await p1.context().close();
  // F-170b: Pentecostés 33 — every map mark with tabIndex === 0 is inside the viewport.
  const p2 = await open(DESKTOP, 'sel=evento:pentecostes-33');
  await still(p2);
  const offscreen = await p2.evaluate(() => {
    const c = document.querySelector('#mapa').getBoundingClientRect();
    return [...document.querySelectorAll('#mapa .maplibregl-marker[tabindex="0"]')].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.right < c.left || r.left > c.right || r.bottom < c.top || r.top > c.bottom;
    }).length;
  });
  assert.equal(offscreen, 0, 'no offscreen map mark has tabIndex 0');
  await p2.context().close();
  // F-078: 820x1180 curtain with card open — tags and handle sit inside the map frame and are not covered.
  const p3 = await open({ name: '820', viewport: { width: 820, height: 1180 } }, 'sel=evento:dioses-en-listra&mapa=cortina');
  await still(p3);
  const cortina = await p3.evaluate(() => {
    const c = document.querySelector('#mapa').getBoundingClientRect();
    return ['.cortina-tag--izq', '.cortina-tag--der', '#cortina-asa'].every((s) => {
      const el = document.querySelector(s), r = el?.getBoundingClientRect();
      if (!r || !r.width || r.top < c.top || r.bottom > c.bottom) return false;
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!top && (top === el || el.contains(top));
    });
  });
  assert.equal(cortina, true, 'curtain tags and handle stay inside the map frame and uncovered at 820x1180');
  await p3.context().close();
});
