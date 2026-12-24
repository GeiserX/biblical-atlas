// «Solo lectura y mapa» in reading mode (site/js/lectura.js, the .be-lectura-foco rules in site/css/estudio.css), in a
// real headless browser. The switch hides the timeline (but not the bar with the steps of the chapter, follow.js), the
// card, «Mientras tanto» and the map legend, and gives their room to the map; it never moves the cursor or the selection. The link keeps it as foco=1 while the reading is open,
// a reload keeps it, and closing the reading brings the panels back and drops it from the link. On a phone the switch
// can be reached and pressed at 390 and at 320 wide, and the page never scrolls sideways.
//
// Run from the root of the repository, one browser at a time:
//   node --import ./tests/site/content-types.mjs --test --test-concurrency=1 tests/site/lectura-foco.test.mjs
// Needs playwright-core with a Chromium (importable, or PLAYWRIGHT_CORE=<path to playwright-core>). It uses
// site/data.json when it exists, BE_DATA_FILE=<data.json> when given, or builds the data into a temporary directory
// with python3 scripts/build.py. BE_SITE_DIR=<dir> tests another copy of the site. Hosts other than the local server
// are blocked. The place and passage tests use the markers drawn by the local copy of MapLibre.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SITE_DIR = path.resolve(process.env.BE_SITE_DIR || path.join(ROOT, 'site'));
const DESKTOP = { viewport: { width: 1440, height: 900 } };
const phone = (width) => ({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true });
// Of the time line only the drawing goes: the bar of what you follow (follow.js) stays.
const PANELS = ['#linea-cuerpo', '#panel', '#mientras', '#leyenda'];

function loadChromium() {
  const req = createRequire(import.meta.url);
  const tries = [process.env.PLAYWRIGHT_CORE, 'playwright-core', 'playwright'].filter(Boolean);
  for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
    if (dir.endsWith(path.join('node_modules', '.bin'))) tries.push(path.join(dir, '..', 'playwright-core'), path.join(dir, '..', 'playwright'));
  }
  for (const t of tries) { try { const m = req(t); if (m.chromium) return m.chromium; } catch { /* next */ } }
  throw new Error('playwright-core not found: set PLAYWRIGHT_CORE=<path to playwright-core>.');
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
function serve(dir, dataFile) {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    // The chunks of the data (data.core.json, data.detail.json) live beside data.json.
    const chunk = /^\/data\.[a-z]+\.json$/.test(rel) ? path.join(path.dirname(dataFile), rel) : null;
    const file = rel === '/data.json' ? dataFile : chunk || path.join(dir, rel.endsWith('/') ? `${rel}index.html` : rel);
    if (!file.startsWith(dir) && file !== dataFile && file !== chunk) { res.writeHead(404); res.end(); return; }
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

let browser, server, base, tmp;
before(async () => {
  let data = process.env.BE_DATA_FILE ? path.resolve(process.env.BE_DATA_FILE) : path.join(SITE_DIR, 'data.json');
  if (!fs.existsSync(data)) {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'be-lectura-foco-'));
    execFileSync('python3', [path.join(ROOT, 'scripts/build.py'), '--out', tmp], { cwd: ROOT, stdio: 'pipe' });
    data = path.join(tmp, 'data.json');
  }
  server = await serve(SITE_DIR, data);
  base = `http://127.0.0.1:${server.address().port}/`;
  const chromium = loadChromium();
  const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  try { browser = await chromium.launch({ headless: true, args }); }
  catch { browser = await chromium.launch({ headless: true, args, channel: 'chrome' }); }
});
afterEach(async () => { for (const c of browser?.contexts() || []) await c.close().catch(() => {}); });
after(async () => { await browser?.close(); server?.close(); if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); });

/** Two painted frames: every painter has seen the last change. */
const frames = (page) => page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
/** The map page with its data and the reading drawn. */
async function ready(page) {
  await page.waitForFunction(() => window.BE?.D && window.__be && (!/leer=/.test(location.hash) || !document.getElementById('vista-lectura').hidden), null, { timeout: 30000 });
  await frames(page);
}
async function openPage(screen, hash) {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...screen });
  context.setDefaultTimeout(8000);
  const page = await context.newPage();
  page.pageErrors = [];
  page.on('pageerror', (e) => page.pageErrors.push(e.message));
  await page.route((url) => !url.href.startsWith(base), (r) => r.abort());
  await page.goto(`${base}index.html#${hash}`, { waitUntil: 'domcontentloaded' });
  await ready(page);
  return page;
}
/** foco in the address as the site wrote it: '1' or null. */
const focoInLink = (page) => page.evaluate(() => new URLSearchParams(location.hash.slice(1)).get('foco'));
const waitFocoInLink = (page, v) => page.waitForFunction((v) => new URLSearchParams(location.hash.slice(1)).get('foco') === v, v);
/** What the switch must change, and what it must leave alone. */
const view = (page) => page.evaluate((panels) => {
  const { BE } = window, box = document.getElementById('mapa').getBoundingClientRect();
  const shown = (s) => { const e = document.querySelector(s); return !!e && !e.hidden && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  return {
    foco: document.documentElement.classList.contains('be-lectura-foco'),
    checked: !!document.querySelector('[data-lectura-foco]')?.checked,
    panels: Object.fromEntries(panels.map((s) => [s, shown(s)])),
    reading: shown('#vista-lectura'), map: shown('#mapa'),
    mapW: Math.round(box.width), mapH: Math.round(box.height),
    t: BE.E.t, sel: BE.E.sel ? BE.selTexto(BE.E.sel) : null,
    sideways: document.documentElement.scrollWidth > innerWidth,
  };
}, PANELS);
const noPanels = () => Object.fromEntries(PANELS.map((s) => [s, false]));

test('a link with foco=1 opens the reading with only the reading and the map', { timeout: 120000 }, async () => {
  const page = await openPage(DESKTOP, 'leer=hch-16&foco=1');
  const v = await view(page);
  assert.equal(v.checked, true, 'the switch is not on');
  assert.equal(v.foco, true);
  assert.deepEqual(v.panels, noPanels(), 'a context panel is still shown');
  assert.equal(v.reading, true, 'the reading is hidden');
  assert.equal(v.map, true, 'the map is hidden');
  assert.equal(await focoInLink(page), '1');
  assert.deepEqual(page.pageErrors, []);
});

test('the switch hides and brings back the panels, gives their room to the map, and moves neither the cursor nor the selection', { timeout: 120000 }, async () => {
  const page = await openPage(DESKTOP, 'leer=hch-16&pas=1');
  const before = await view(page);
  assert.equal(before.checked, false);
  assert.equal(before.panels['#linea-cuerpo'], true, 'without the switch the timeline is shown');
  assert.equal(before.panels['#panel'], true, 'without the switch the card is shown');
  assert.equal(before.panels['#leyenda'], true, 'without the switch the legend is shown');
  assert.equal(await focoInLink(page), null);

  await page.locator('[data-lectura-foco]').check();
  await waitFocoInLink(page, '1');
  await frames(page);
  const on = await view(page);
  assert.deepEqual(on.panels, noPanels(), 'a context panel is still shown');
  assert.ok(on.mapW > before.mapW, `the map did not widen: ${before.mapW} -> ${on.mapW} px`);
  assert.ok(on.mapH > before.mapH, `the map did not grow taller: ${before.mapH} -> ${on.mapH} px`);
  assert.equal(on.t, before.t, 'the switch moved the cursor');
  assert.equal(on.sel, before.sel, 'the switch changed the selection');
  assert.equal(await page.locator('#vista-lectura .lectura-controles [data-lectura-foco]').count(), 0, 'the switch went back into the row of «Leído» and the pencil');

  await page.locator('[data-lectura-foco]').uncheck();
  await waitFocoInLink(page, null);
  await frames(page);
  const off = await view(page);
  assert.deepEqual(off.panels, before.panels, 'unchecking did not bring the panels back');
  assert.equal(off.mapW, before.mapW);
  assert.equal(off.mapH, before.mapH);
  assert.equal(off.t, before.t);
  assert.equal(off.sel, before.sel);
  assert.deepEqual(page.pageErrors, []);
});

test('a reload keeps the choice; closing the reading brings the panels back and drops foco from the link', { timeout: 120000 }, async () => {
  const page = await openPage(DESKTOP, 'leer=hch-16');
  await page.locator('[data-lectura-foco]').check();
  await waitFocoInLink(page, '1');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await ready(page);
  const v = await view(page);
  assert.equal(v.checked, true, 'the reload lost the switch');
  assert.equal(v.panels['#linea-cuerpo'], false, 'the reload brought the timeline back');

  await page.locator('[data-lectura-cerrar]').click();
  await waitFocoInLink(page, null);
  await frames(page);
  const closed = await view(page);
  assert.equal(closed.foco, false, 'the page is still in focus mode');
  assert.equal(closed.reading, false);
  assert.equal(closed.panels['#linea-cuerpo'], true, 'closing the reading did not bring the timeline back');
  assert.equal(closed.panels['#leyenda'], true, 'closing the reading did not bring the legend back');
  assert.deepEqual(page.pageErrors, []);
});

for (const width of [390, 320]) {
  test(`on a phone ${width} wide the switch can be reached and pressed, and nothing scrolls sideways`, { timeout: 120000 }, async () => {
    const page = await openPage(phone(width), 'leer=hch-16');
    assert.equal((await view(page)).sideways, false, 'the reading scrolls sideways');
    const sw = page.locator('[data-lectura-foco]');
    await sw.scrollIntoViewIfNeeded();
    const box = await sw.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= 844, `the switch is off the screen: ${JSON.stringify(box)}`);
    await sw.check();
    await waitFocoInLink(page, '1');
    await frames(page);
    const v = await view(page);
    assert.equal(v.panels['#linea-cuerpo'], false, 'the timeline is still shown');
    assert.equal(v.reading, true);
    assert.equal(v.map, true);
    assert.equal(v.sideways, false, 'focus mode scrolls sideways');
    assert.deepEqual(page.pageErrors, []);
  });
}

test('following Hechos 27 keeps the current passage and pause together through four steps and a repaint', async () => {
  const page = await openPage(phone(390), 'leer=hch-27');
  await page.waitForFunction(() => BE.chunks.loaded.length);
  await page.clock.install();
  const play = page.locator('#follow [data-follow="play"]');
  await play.tap();
  const current = page.locator('.pasaje-item--abierto .pasaje-boton');
  for (let i = 0; i < 4; i++) {
    await page.clock.fastForward(i ? 6100 : 100);
    assert.equal(await current.getAttribute('data-lectura-pasaje'), String(i));
    assert.equal(await play.getAttribute('aria-label'), 'Pausar');
    const bounds = await page.evaluate(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect();
      const panel = box('.lectura-cuerpo'), play = box('#follow [data-follow="play"]'), passage = box('.pasaje-item--abierto .pasaje-boton');
      return [panel.top, passage.top, passage.bottom, panel.bottom, play.top, play.bottom, innerHeight];
    });
    assert.deepEqual(bounds, [...bounds].sort((a, b) => a - b), `heading and pause at passage ${i + 1}`);
    if (i === 1) {
      // In one call: between two, a slow machine lets the playback reach the next passage, which scrolls.
      const [before, after] = await page.evaluate(() => { const top = () => document.querySelector('.lectura-cuerpo').scrollTop; document.querySelector('.lectura-cuerpo').scrollTop += 15; const was = top(); BE.lectura.repintar(); return [was, top()]; });
      assert.equal(after, before);
    }
  }
  await play.tap();
  await page.clock.fastForward(20000);
  assert.equal(await current.getAttribute('data-lectura-pasaje'), '3');
  await page.locator('[data-lectura-pasaje]').nth(-2).tap();
  await page.clock.fastForward(100);
  await play.tap();
  for (let i = 0; i < 2; i++) await page.clock.fastForward(6100);
  assert.match(await page.locator('#aviso').textContent(), /Has llegado al final/);
});

async function checkPhoneCardAndBack(page, name) {
  await frames(page);
  const title = await page.locator('#panel-cuerpo .be-card__title').first().textContent();
  assert.ok(title.includes(name), title);
  assert.ok(await page.locator('#vista-lectura').isHidden(), name);
  // Every marker opens its card at the title, a “?” too (F-145b): the row of its proposed site is marked further down.
  await page.waitForFunction(() => {
    const card = document.querySelector('#panel-cuerpo');
    const target = card.querySelector('.be-card__title');
    const r = target.getBoundingClientRect();
    return target.contains(document.elementFromPoint(r.x + r.width / 2, r.top + 12));
  });
  await page.goBack();
  await frames(page);
  assert.ok(await page.locator('#vista-lectura').isVisible());
}

test('a place or person opens above the phone reading and Back restores the passage', async () => {
  const page = await openPage(phone(390), 'leer=hch-27');
  await page.waitForFunction(() => window.__be.map?.loaded() && !window.__be.map.isMoving());
  await page.locator('#mapa [data-sel="lugar:malta"] .punto').first().tap();
  for (const name of ['Malta', 'Julio']) {
    if (name === 'Julio') {
      await page.locator('[data-lectura-pasaje="1"]').tap();
      await frames(page);
      await page.locator('.pasaje-detalle [data-sel^="persona:julio"]').tap();
    }
    await checkPhoneCardAndBack(page, name);
  }
  assert.equal(await page.locator('.pasaje-item--abierto .pasaje-num').textContent(), '2');
});

for (const [chapter, marker, name] of [
  ['hch-18', '.marca-hallazgo[data-sel="hallazgo:pavimento-de-erasto"]', 'Pavimento de Erasto'],
  ['hch-18', '.pildora-carta[data-sel="carta:1-tesalonicenses"]', 'Tesalonicenses'],
  ['eze-7-8&pas=2', '.cand[aria-label^="Tel-Abib"]', 'Tel-Abib'],
]) {
  test(`opening the ${name} marker reveals its card above the phone reading`, async () => {
    const page = await openPage(phone(390), 'leer=' + chapter);
    await page.waitForFunction(() => window.__be.map?.loaded() && !window.__be.map.isMoving());
    const button = page.locator('#mapa ' + marker).first();
    // The letter label can be hidden by a nearby place at the chapter's initial zoom.
    if (marker.startsWith('.pildora-carta')) {
      await page.keyboard.press('Tab');
      await button.evaluate((b) => b.click());
    } else await button.press('Enter');
    await checkPhoneCardAndBack(page, name);
  });
}

test('Tel-Abib is not numbered at the next place, Caldea', async () => {
  const page = await openPage(DESKTOP, 'leer=eze-7-8');
  await page.waitForFunction(() => window.__be.map?.loaded());
  await page.locator('[data-lectura-pasaje="1"]').click();
  const labels = await page.locator('#mapa .marca-num').evaluateAll((els) => els.map((e) => e.ariaLabel));
  assert.ok(!labels.some((s) => /\b2\b.*Caldea/.test(s)), labels.join(', '));
  assert.ok(labels.includes('Pasaje 1: Israel. sitio aproximado'), 'the known region still has its number');
  assert.match(await page.locator('.pasaje-detalle').textContent(), /Lugar sin localizar con certeza: Tel-Abib\./);
});

test('one Back leaves a reading that moved by itself, and a passage pressed by hand is a step', async () => {
  const page = await openPage(DESKTOP, 'sel=lugar:bellos-puertos');
  const at = () => page.evaluate(() => [BE.E.sel && BE.selTexto(BE.E.sel), BE.lectura.abierta]);
  await page.locator('#estudio-boton').click();   // a real press: before one, a change of view is part of the page that opened
  await page.locator('[data-menu="lectura"]').click();
  await frames(page);
  assert.equal(await page.locator('.lectura-titulo').textContent(), 'Hechos 27');
  await page.clock.install();
  await page.locator('#follow [data-follow="play"]').click();
  for (let i = 0; i < 4; i++) await page.clock.fastForward(i ? 6100 : 100);
  await page.locator('#follow [data-follow="play"]').click();
  await page.locator('#follow [data-follow="1"]').click();
  await page.clock.runFor(500);
  assert.equal(await page.locator('.pasaje-item--abierto .pasaje-num').textContent(), '5');
  await page.goBack();
  await page.clock.runFor(500);
  assert.deepEqual(await at(), ['lugar:bellos-puertos', false]);
  assert.deepEqual(page.pageErrors, []);
});

test('the reading row of the menu opens the chapter in view, and «Cerrar» returns to the card with its date', async () => {
  const page = await openPage(DESKTOP, 'sel=lugar:bellos-puertos');
  const row = async () => { await page.locator('#estudio-boton').click(); await page.locator('[data-menu="lectura"]').click(); await frames(page); };
  const t = await page.evaluate(() => BE.E.t);
  await row();
  assert.equal(await page.locator('.lectura-titulo').textContent(), 'Hechos 27');
  assert.equal(await page.evaluate(() => Math.floor(BE.E.t)), 58);
  await page.locator('[data-lectura-cerrar]').click();
  await frames(page);
  assert.deepEqual(await page.evaluate(() => [BE.selTexto(BE.E.sel), BE.E.t]), ['lugar:bellos-puertos', t]);
  // With nothing open it asks for the chapter, and neither the date nor the address moves.
  const empty = await openPage(DESKTOP, 't=33.2000');
  await empty.locator('#estudio-boton').click();
  await empty.locator('[data-menu="lectura"]').click();
  assert.match(await empty.locator('.lectura-titulo').textContent(), /¿Qué capítulo/);
  assert.equal(await empty.evaluate(() => BE.E.t.toFixed(2)), '33.20');
  await empty.locator('[data-lectura-libro]').selectOption('rut');
  await empty.locator('[data-lectura-cap="1"]').click();
  assert.equal(await empty.locator('.lectura-titulo').textContent(), 'Rut 1');
  assert.deepEqual([...page.pageErrors, ...empty.pageErrors], []);
});

test('a chapter read again when a relation closes, or chosen over the graph: «Cerrar» closes it for good', async () => {
  const pair = await openPage(DESKTOP, 'sel=pasaje:hch-16&conexion=persona:loida~persona:pablo');
  // Until the detail of the data is there, the relation is a line that says so, without its button.
  await pair.waitForFunction(() => BE.chunks.loaded.length, null, { timeout: 30000 });
  await pair.locator('[data-conexion-cerrar]').click();
  const graph = await openPage(DESKTOP, 'grafo=pablo');
  await graph.evaluate(() => BE.seleccionar({ tipo: 'pasaje', id: 'hch-16' }));   // as the search does
  for (const [over, page] of Object.entries({ pair, graph })) {
    await page.waitForFunction(() => BE.lectura.abierta);
    await frames(page);
    assert.equal(await page.locator('.lectura-titulo').textContent(), 'Hechos 16', over);
    await page.locator('[data-lectura-cerrar]').click();
    await frames(page);
    assert.deepEqual(await page.evaluate(() => [BE.lectura.abierta, BE.E.sel]), [false, null], over);
    assert.deepEqual(page.pageErrors, []);
  }
});

test('a bookmark of a chapter opened over the graph keeps its own date', async () => {
  const page = await openPage(DESKTOP, 'grafo=pablo');
  await page.waitForFunction(() => BE.chunks.loaded.length, null, { timeout: 30000 });
  await page.evaluate(() => localStorage.setItem('biblical-atlas:marcadores', JSON.stringify([{ t: 33.3, sel: 'pasaje:hch-16', nombre: 'Mi marcador' }])));
  await page.locator('#linea-menu-boton').click();
  await page.locator('[data-ir-marcador="0"]').click();
  await page.waitForFunction(() => BE.lectura.abierta);
  await frames(page);
  assert.deepEqual(await page.evaluate(() => [BE.selTexto(BE.E.sel), BE.E.t]), ['pasaje:hch-16', 33.3]);
  assert.deepEqual(page.pageErrors, []);
});

test('the date moved over a relation stays when it closes and the chapter comes back', async () => {
  const page = await openPage(DESKTOP, 'leer=hch-16');
  await page.evaluate(() => BE.conexion.abrir('persona:loida', 'persona:pablo'));
  await frames(page);
  await page.evaluate(() => BE.setT(33.3));
  await frames(page);
  await page.locator('[data-conexion-cerrar]').click();
  await frames(page);
  assert.deepEqual(await page.evaluate(() => [BE.lectura.abierta, BE.selTexto(BE.E.sel), BE.E.t]), [true, 'pasaje:hch-16', 33.3]);
  assert.deepEqual(page.pageErrors, []);
});

test('a chapter has one screen: an old link to its card, a link in a card and a passage nothing cites open the reading (I-10)', async () => {
  const at = (page) => page.evaluate(() => ({ title: document.querySelector('.lectura-titulo')?.textContent ?? null, sel: BE.E.sel && BE.selTexto(BE.E.sel), leer: new URLSearchParams(location.hash.slice(1)).get('leer'),
    cards: [...document.querySelectorAll('#panel-cuerpo .be-card')].filter((c) => c.checkVisibility()).length, inert: document.querySelector('#panel').inert }));
  const page = await openPage(DESKTOP, 'sel=pasaje:hch-16');
  await page.waitForFunction(() => document.querySelector('.lectura-resto .ficha-sec'));
  assert.deepEqual(await at(page), { title: 'Hechos 16', sel: 'pasaje:hch-16', leer: 'hch-16', cards: 0, inert: true });
  // The map takes the room of the card until something of the chapter is chosen.
  const width = () => page.evaluate(() => document.querySelector('#mapa').clientWidth);
  assert.equal(await width(), 1440);
  assert.equal(await page.locator('.separador--panel').isVisible(), false);
  // «Aparece en» is at its end, without what its passages already tell.
  const end = await page.evaluate(() => {
    const told = new Set(BE.lectura.pasajes(BE.libro('Hechos'), 16).map((p) => p.sel));
    const rows = [...document.querySelectorAll('.lectura-resto .be-list [data-sel]')].map((b) => b.dataset.sel);
    return { last: document.querySelector('.lectura-cuerpo').lastElementChild.className, n: rows.length, twice: rows.filter((s) => told.has(s)) };
  });
  assert.equal(end.last, 'lectura-resto');
  assert.ok(end.n > 5, `${end.n} rows`);
  assert.deepEqual(end.twice, []);
  // «Ir a la ficha» goes to what is read, never to a card that is not there.
  await page.locator('.salto[data-salto="#panel-cuerpo"]').press('Enter');
  assert.ok(await page.evaluate(() => document.activeElement.matches('.lectura-titulo')));
  await page.locator('[data-lectura-pasaje="0"]').click();
  await frames(page);
  const open = await at(page);
  assert.deepEqual([open.title, open.inert, open.cards > 0, await width() < 1440], ['Hechos 16', false, true, true]);
  // Closing it leaves no chapter chosen with nothing to show for it.
  await page.evaluate(() => { BE.limpiarSeleccion(); BE.lectura.cerrar(); location.hash = 'sel=pasaje:gal-2'; });
  await page.waitForFunction(() => document.querySelector('.lectura-titulo')?.textContent === 'Gálatas 2');
  await page.locator('[data-lectura-cerrar]').click();
  await frames(page);
  const closed = await at(page);
  assert.deepEqual([closed.title, closed.sel, closed.inert], [null, null, false]);
  // From a card, the reading opens over it, and closing it or Back gives the card back.
  await page.evaluate(() => BE.seleccionar({ tipo: 'persona', id: 'lidia' }));
  await frames(page);
  for (const back of ['close', 'browser']) {
    await page.locator('body').press('Shift');   // a key of the reader: what comes after is a view of its own
    await page.evaluate(() => BE.seleccionar({ tipo: 'pasaje', id: 'hch-16' }));
    await frames(page);
    assert.deepEqual([(await at(page)).title, (await at(page)).sel], ['Hechos 16', 'pasaje:hch-16'], back);
    if (back === 'close') await page.locator('[data-lectura-cerrar]').click(); else await page.goBack();
    await page.waitForFunction(() => BE.selTexto(BE.E.sel) === 'persona:lidia' && !BE.lectura.abierta);
  }
  assert.deepEqual(page.pageErrors, []);
});

test('the reading has one name, «El capítulo en el mapa»: in the menu, in the view and in «Acerca de»', async () => {
  const NAME = 'El capítulo en el mapa', OLD = /modo (de )?lectura/i;
  const said = () => page.evaluate(() => [document.body.innerText, ...[...document.querySelectorAll('[aria-label], [title]')].flatMap((e) => [e.getAttribute('aria-label'), e.title])].join('\n'));
  const page = await openPage(DESKTOP, 'sel=evento:lidia-se-bautiza');
  await page.locator('#estudio-boton').click();
  assert.equal((await page.locator('[data-menu="lectura"]').textContent()).trim(), NAME);
  assert.doesNotMatch(await said(), OLD);
  await page.locator('[data-menu="lectura"]').click();
  await frames(page);
  assert.equal(await page.locator('#vista-lectura').getAttribute('aria-label'), NAME);
  assert.doesNotMatch(await said(), OLD);
  const about = fs.readFileSync(path.join(SITE_DIR, 'acerca.html'), 'utf8');
  assert.ok(about.includes(`«${NAME}»`) && !OLD.test(about));
  // The dark background: a button beside «Estudio» on a wide screen, a row inside it on a phone.
  assert.match(about, /ancha es el botón de la luna, junto a «Estudio», y en el teléfono, «Fondo oscuro», dentro de «Estudio»/);
  assert.deepEqual(page.pageErrors, []);
});

test('390: the question on which chapter to read stands clear of the top edge of its sheet', async () => {
  const page = await openPage(phone(390), 't=33.2000');
  await page.locator('#estudio-boton').click();
  await page.locator('[data-menu="lectura"]').click();
  await frames(page);
  const gap = await page.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('.lectura-titulo')); return r.getBoundingClientRect().top - document.querySelector('#vista-lectura').getBoundingClientRect().top; });
  assert.ok(gap >= 14, `the question is ${gap} px below the edge`);
  await page.context().close();
});

test('390: the arrow of «Leer Hechos 16 en jw.org» goes to the next line with the last word, never alone', async () => {
  const page = await openPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, 'leer=hch-16');
  const link = await page.locator('#vista-lectura [data-lectura-wol]').first().evaluate((a) => {
    const after = getComputedStyle(a, '::after');
    // A run of text, not a row of boxes: with a hard space before it, the browser cannot part the arrow from the word.
    return { display: getComputedStyle(a).display, arrow: after.content, box: after.display, height: a.getBoundingClientRect().height };
  });
  assert.doesNotMatch(link.display, /flex|grid/);
  assert.deepEqual([link.arrow, link.box], ['"\u00a0↗"', 'inline']);
  assert.ok(link.height >= 44, `the link is ${link.height} px tall`);
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

test('the first line stays while the reading scrolls, and its box changes the chapter and the book', async () => {
  const page = await openPage(DESKTOP, 'leer=eze-7-8');
  await page.locator('.lectura-cuerpo').evaluate((e) => { e.scrollTop = e.scrollHeight; });
  for (const q of ['.lectura-titulo', '[data-week-open][data-dir="1"]', '[data-share-view]', '[data-lectura-cerrar]', '[data-lectura-wol="7"]', '[data-lectura-wol="8"]']) {
    assert.ok(await page.locator('#vista-lectura ' + q).evaluate((e) => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }), q);
  }
  await page.locator('[data-lectura-elegir]').click();
  assert.deepEqual(await page.locator('.cap[aria-current="page"]').allTextContents(), ['7', '8']);
  await page.locator('.cap[data-lectura-cap="48"]').click();
  assert.equal(await page.locator('.lectura-titulo').textContent(), 'Ezequiel 48');
  await page.locator('[data-lectura-elegir]').click();
  await page.locator('[data-lectura-libro]').selectOption('jonas');
  assert.equal(await page.locator('.lectura-titulo').textContent(), 'Jonás 1');
  assert.equal(await page.locator('.lectura-elegir').isVisible(), true, 'after another book the chapters are not offered');
  await page.locator('#mapa-gl').click({ position: { x: 700, y: 300 } });
  assert.equal(await page.locator('.lectura-elegir').isVisible(), false, 'a press outside does not close the box');
  assert.deepEqual(page.pageErrors, []);
});

test('a chapter without events says that the map is not its own; jw.org does not tick «Leído»; a tick that cannot be kept says so', async () => {
  const page = await openPage(DESKTOP, 'leer=sl-117');
  assert.match(await page.locator('.lectura-cuerpo').textContent(), /Este mapa y esta fecha no son del capítulo/);
  await page.evaluate(() => BE.lectura.abrir('hch-16'));
  const read = page.locator('[data-lectura-leido]');
  await page.locator('[data-lectura-wol]').evaluate((a) => { a.addEventListener('click', (e) => e.preventDefault()); a.click(); });
  await frames(page);
  assert.equal(await read.isChecked(), false);
  await read.click();
  assert.equal(await read.isChecked(), true);
  await read.click();
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('full'); }; });
  await read.click();
  assert.equal(await read.isChecked(), false);
  assert.match(await page.locator('.lectura-controles [role="alert"]').textContent(), /no deja guardar/);
  assert.deepEqual(page.pageErrors, []);
});

test('the head says how many videos there are and goes to them, and says nothing when there are none', async () => {
  const page = await openPage(phone(390), 'leer=eze-7-8');
  const link = page.locator('[data-lectura-videos]');
  await link.waitFor();
  const n = +(await link.textContent()).match(/\d+/)[0], box = await link.boundingBox();
  assert.ok(n >= 1 && box.y + box.height < 844);
  await link.tap();
  await frames(page);
  const [top, start, end] = await page.evaluate(() => ['.lectura-extra', '.lectura-cuerpo'].flatMap((q) => { const r = document.querySelector(q).getBoundingClientRect(); return q === '.lectura-extra' ? [r.top] : [r.top, r.bottom]; }));
  assert.ok(top >= start - 1 && top < end, `the videos are at ${top}, outside ${start}-${end}`);
  const none = await page.evaluate(() => { for (const l of BE.LIBROS) for (let c = 1; c <= (l.capitulos || 0); c++) if (l.slug && !BE.videosDe(l, c).length) return BE.idPasaje(l, c); });
  await page.evaluate((id) => BE.lectura.abrir(id), none);
  assert.equal(await link.count(), 0, none);
});

test('two people of one name can be told apart, and an order without a date never says «tiempo narrativo»', async () => {
  const page = await openPage(DESKTOP, 'leer=eze-8&pas=1');
  await page.waitForFunction(() => /Jaazanías \(hijo de Safán\)/.test(document.querySelector('.pasaje-detalle')?.textContent));
  for (const id of ['eze-7', 'eze-8', 'hch-27', 'gn-22']) {
    await page.evaluate((x) => BE.lectura.abrir(x), id);
    assert.doesNotMatch(await page.locator('#vista-lectura').innerText(), /tiempo narrativo/i, id);
  }
  // Ezequiel 7: the list and the card of its passage give one date.
  await page.evaluate(() => { BE.lectura.abrir('eze-7'); BE.follow.go(0); });
  await frames(page);
  const date = (await page.locator('.pasaje-item .be-chrono').first().textContent()).trim();
  assert.match(date, /^c\. .*a\.e\.c\.$/);
  assert.ok((await page.locator('#panel-cuerpo').innerText()).includes(date.replace(/^c\. /, '')), date);
});

test('«Solo lectura y mapa» stays on for the next chapter, with one way out in view', async () => {
  for (const screen of [DESKTOP, phone(390)]) {
    const page = await openPage(screen, 'leer=hch-16');
    await page.locator('[data-lectura-foco]').check();
    await frames(page);
    assert.equal(await page.locator('.be-topbar').isVisible(), false, 'the top bar');
    assert.equal(await page.locator('#mapa .maplibregl-ctrl-top-right').isVisible(), false, 'zoom and layers');
    assert.equal(await page.locator('[data-lectura-cerrar]:visible').count(), 1);
    await page.locator('[data-lectura-cerrar]').click();
    await frames(page);
    assert.ok(await page.locator('.be-topbar').isVisible());
    await page.evaluate(() => BE.lectura.abrir('rut-1'));
    await frames(page);
    const v = await view(page);
    assert.deepEqual([v.checked, v.foco], [true, true]);
    assert.deepEqual(v.panels, noPanels());
    await page.context().close();
  }
});

test('«Solo lectura y mapa»: the way back is in the head of the reading, in view with the passages scrolled to the end', async () => {
  for (const screen of [DESKTOP, phone(390)]) {
    const page = await openPage(screen, 'leer=hch-27&foco=1');
    const back = page.locator('.lectura-cab [data-lectura-volver]');
    await page.locator('.lectura-cuerpo').evaluate((b) => { b.scrollTop = b.scrollHeight; });
    await frames(page);
    assert.ok(await back.evaluate((b) => { const r = b.getBoundingClientRect(), top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return r.height >= 44 && r.top >= 0 && r.bottom <= innerHeight && b.contains(top); }));
    await back.press('Enter');
    await frames(page);
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('be-lectura-foco')), false);
    assert.ok(await page.locator('.be-topbar').isVisible());
    assert.equal(await back.count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement.className), 'lectura-titulo');
    assert.doesNotMatch(page.url(), /foco=/);
    await page.evaluate(() => BE.lectura.abrir('rut-1'));   // the next reading opens with everything in view
    await frames(page);
    assert.equal((await view(page)).foco, false);
    await page.context().close();
  }
});

test('a passage keeps the date its source gives, with its season, and an order alone says it is certain', async () => {
  const page = await openPage(DESKTOP, 'leer=hch-21');
  const item = page.locator('.pasaje-item', { hasText: 'Siete días con los discípulos de Tiro' });
  assert.equal((await item.locator('.be-chrono').textContent()).trim(), 'primavera de 56');
  await page.evaluate(() => BE.lectura.abrir('eze-7'));
  await frames(page);
  assert.match(await page.locator('.lectura-nota').first().textContent(), /^El orden es cierto; las fechas son aproximadas\.$/);
  await page.context().close();
});

test('closing a reading with Enter or Escape returns the keyboard to the card or Estudio', async () => {
  for (const key of ['Enter', 'Escape']) {
    const page = await openPage(DESKTOP, 'leer=hch-16');
    await page.locator('[data-lectura-cerrar]').press(key);
    await frames(page);
    assert.ok(await page.evaluate(() => document.activeElement.matches('#panel-cuerpo, #estudio-boton')), key);
  }
});

test('the keyboard stays on reading controls through changes and when the last passage disables Next', async () => {
  const page = await openPage(DESKTOP, 'leer=hch-16');
  const press = async (selector, key) => {
    await page.locator(selector).press(key);
    await frames(page);
    assert.ok(await page.evaluate((s) => document.activeElement.matches(s), selector), selector);
  };
  await press('[data-lectura-leido]', 'Space');
  await press('#follow [data-follow="1"]', 'Enter');
  await press('[data-lectura-pasaje="1"]', 'Enter');
  // The chapters open behind the title, with the open one marked; another chapter closes them, and the title has the keyboard.
  await press('[data-lectura-elegir]', 'Enter');
  assert.equal(await page.locator('.cap[aria-current="page"]').textContent(), '16');
  await page.locator('.cap[data-lectura-cap="17"]').press('Enter');
  await frames(page);
  assert.equal(await page.locator('.lectura-titulo').textContent(), 'Hechos 17');
  assert.equal(await page.locator('.lectura-elegir').isVisible(), false);
  assert.ok(await page.evaluate(() => document.activeElement.matches('.lectura-titulo, [data-lectura-elegir]')), 'chapter 17');
  await press('[data-lectura-elegir]', 'Enter');
  await press('[data-lectura-libro]', 'r');
  await press('[data-lectura-foco]', 'Space');
  await page.evaluate(() => BE.lectura.abrir('hch-27'));
  await page.locator('#follow').waitFor();   // the book before has no passages, so its bar was not there
  await press('#follow [data-follow="play"]', 'Enter');
  await press('#follow [data-follow="play"]', 'Enter');
  await page.locator('[data-lectura-pasaje]').nth(-2).press('Enter');
  await page.locator('#follow [data-follow="1"]').press('Enter');
  await frames(page);
  assert.ok(await page.evaluate(() => document.activeElement.matches('#follow [data-follow="list"]')));
  assert.deepEqual(page.pageErrors, []);
});

test('the legend stands at the side of the reading, whole and never behind it; where it does not fit it is not there', async () => {
  for (const width of [1440, 1180, 1024]) {
    const page = await openPage({ viewport: { width, height: 900 } }, 'leer=hch-16');
    await page.waitForFunction(() => document.querySelector('#leyenda .leyenda-cabecera'));
    const boxes = () => page.evaluate(() => ['#leyenda', '#vista-lectura', '#mapa'].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width }; }));
    if (width < 1160) { assert.equal((await boxes())[0].width, 0, `${width}`); continue; }
    const head = page.locator('#leyenda .leyenda-cabecera');
    if (await head.getAttribute('aria-expanded') === 'false') await head.click();
    const [legend, reading, map] = await boxes();
    assert.ok(legend.width > 100 && legend.left >= reading.right && legend.right <= map.right, `${width}: ${JSON.stringify({ legend, reading, map })}`);
    await page.locator('[data-lectura-cerrar]').click();
    assert.ok((await boxes())[0].left < 60, 'back at the edge of the map when the reading closes');
    assert.deepEqual(page.pageErrors, []);
  }
});

test('«¿Qué capítulo?» asked with a reading open closes that reading, also in the address', async () => {
  const page = await openPage(DESKTOP, 'leer=hch-27');
  await page.evaluate(() => BE.lectura.ask());
  assert.match(await page.locator('.lectura-titulo').textContent(), /¿Qué capítulo/);
  await page.waitForFunction(() => !new URLSearchParams(location.hash.slice(1)).has('leer'));   // the address is written a moment later
  // A chosen chapter is a chapter being read: left in the address, a reload would open it again. The bar goes and the card is back.
  assert.deepEqual(await page.evaluate(() => [new URLSearchParams(location.hash.slice(1)).get('sel'), BE.E.sel, document.getElementById('follow').hidden, document.getElementById('panel').inert]), [null, null, true, false]);
  assert.deepEqual(page.pageErrors, []);
});
