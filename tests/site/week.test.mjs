// «La lectura de la semana» (site/js/week.js), in a real headless browser with a fixed clock: the home page and the
// Estudio menu name this week's chapters and open them as one reading, a week without a reading or outside the table
// says so and links to jw.org, the reading steps from week to week, «En esos mismos años» shows only sure dates, and
// «Compartir o imprimir» makes one or two A4 pages. The rules alone are in week-rules.test.mjs.
//
// Run from the root of the repository, one browser at a time:
//   node --test --test-concurrency=1 tests/site/week.test.mjs
// Needs playwright-core with a Chromium (importable, or PLAYWRIGHT_CORE=<path to playwright-core>) and BE_DATA_FILE or
// python3 with requirements.txt. Hosts other than the local server are blocked.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { fixtureData } from './fixture-data.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SITE = path.resolve(process.env.BE_SITE_DIR || path.join(ROOT, 'site'));
const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };

let browser, server, base, tmp;
before(async () => {
  tmp = fixtureData(ROOT);
  server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = /^\/data\.[\w.]+$/.test(rel) ? path.join(tmp, rel) : path.join(SITE, rel);
    fs.readFile(file, (err, body) => (err ? res.writeHead(404).end() : res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(body)));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}/`;
  const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
  browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
});
afterEach(async () => { for (const c of browser?.contexts() || []) await c.close().catch(() => {}); });
after(async () => { await browser?.close(); server?.close(); if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); });

/** The site at `hash`, for a reader in Madrid at `now` (local time, with its offset). */
async function openPage(hash = '', { now = '2026-12-22T10:00:00+01:00', screen = DESKTOP, core = null, ticking = false, query = '' } = {}) {
  const context = await browser.newContext({ deviceScaleFactor: 1, timezoneId: 'Europe/Madrid', locale: 'es-ES', ...screen });
  context.setDefaultTimeout(20000);   // a busy machine takes more than 8 s to load the page
  context.setDefaultNavigationTimeout(40000);
  const page = await context.newPage();
  page.pageErrors = [];
  page.on('pageerror', (e) => page.pageErrors.push(e.message));
  await page.addInitScript(() => { window.printed = 0; window.print = () => { window.printed++; }; });
  await page.route((url) => !url.href.startsWith(base), (r) => r.abort());
  if (core) await page.route('**/data.core.json', async (r) => { const d = JSON.parse(fs.readFileSync(path.join(tmp, 'data.core.json'), 'utf8')); core(d); await r.fulfill({ json: d }); });
  if (ticking) await page.clock.install({ time: new Date(now) }); else await page.clock.setFixedTime(new Date(now));
  await page.goto(`${base}index.html${query}${hash ? `#${hash}` : ''}`);
  await page.waitForFunction(() => window.BE?.D && window.__be, null, { timeout: 30000 });
  return page;
}
const home = (page) => page.locator('#portada-semana-texto');
const text = async (locator) => (await locator.textContent()).replace(/\s+/g, ' ').trim();
const title = (page) => page.locator('#vista-lectura .lectura-titulo');

test('the home page names this week’s chapters and one press opens them as one reading; Back returns home', { timeout: 120000 }, async () => {
  const page = await openPage();
  assert.equal(await text(home(page)), 'Lectura de esta semana: Ezequiel 7, 8');
  // Someone who looks at the page for a while: the texts are here, so nothing paints the reading again after the map comes.
  await page.waitForFunction(() => window.BE.chunks.loaded.length);
  assert.equal(await page.evaluate(() => !!window.BE.mapa.gl), false, 'the map was here before: this test proves nothing');
  await home(page).locator('a').click();
  await title(page).waitFor();
  assert.equal(await text(title(page)), 'Ezequiel 7-8');
  assert.equal(await page.evaluate(() => new URLSearchParams(location.hash.slice(1)).get('leer')), 'eze-7-8');
  await page.locator('#mapa-gl .marca-num').first().waitFor({ state: 'attached' });   // the map numbers the places of the reading
  await page.waitForFunction(() => { const m = window.__be.map; return m.loaded() && !m.isMoving(); });
  const [panel, mark] = await page.evaluate(() => [document.querySelector('#vista-lectura').getBoundingClientRect().right, document.querySelector('#mapa-gl .marca-num').getBoundingClientRect().left]);
  assert.ok(mark > panel, `the place is at ${mark} px, under the reading, which ends at ${panel}`);
  assert.equal(await page.evaluate(() => window.__be.map.getPadding().left), Math.round(panel), 'the map does not leave the reading its room');
  await page.goBack();
  await page.waitForFunction(() => window.BE.portada.abierta);
  assert.deepEqual(page.pageErrors, []);
});

test('the home page steps to the weeks before and after; before the table it links to that week on jw.org', { timeout: 120000 }, async () => {
  const page = await openPage();
  const step = (d) => page.locator(`#portada-semana [data-week-step="${d}"]`).click();
  await step(1);
  assert.equal(await text(home(page)), 'Semana del 28 de diciembre: Ezequiel 9, 10');
  await step(1);
  assert.equal(await text(home(page)), 'Semana del 4 de enero: Ezequiel 11, 12');
  for (const d of [-1, -1, -1]) await step(d);
  assert.match(await text(home(page)), /^No tenemos apuntada la lectura de la semana del 14 de diciembre\./);
  assert.equal(await home(page).locator('a').getAttribute('href'), 'https://wol.jw.org/es/wol/meetings/r4/lp-s/2026/51');
});

test('a page left open from Sunday to Monday changes week at midnight', { timeout: 120000 }, async () => {
  const page = await openPage('', { now: '2026-12-27T23:58:00+01:00', ticking: true });
  assert.equal(await text(home(page)), 'Lectura de esta semana: Ezequiel 7, 8');
  await page.clock.runFor(3 * 60 * 1000);
  assert.equal(await text(home(page)), 'Lectura de esta semana: Ezequiel 9, 10');
});

test('the week of the Memorial says that it has no reading; past the table, and with data older than it, nothing is guessed', { timeout: 150000 }, async () => {
  const memorial = await openPage('', { now: '2027-03-24T10:00:00+01:00' });
  assert.match(await text(home(memorial)), /^Esta semana no toca lectura: es la semana de la Conmemoración/);
  assert.equal(await home(memorial).locator('a[href^="#"]').count(), 0);
  for (const [now, core] of [['2028-01-03T00:00:00+01:00', null], ['2026-12-22T10:00:00+01:00', (d) => { delete d.weekly_reading; }]]) {
    const page = await openPage('', { now, core });
    assert.match(await text(home(page)), /^No tenemos apuntada la lectura de esta semana\./, now);
    assert.equal(await home(page).locator('a[href^="#"]').count(), 0);
    assert.match(await home(page).locator('a').getAttribute('href'), /^https:\/\/wol\.jw\.org\/es\/wol\/meetings\/r4\/lp-s\/(2028\/1|2026\/52)$/);
    assert.deepEqual(page.pageErrors, []);
  }
});

/** The rows of the Estudio menu that can be seen. */
const menuRows = (page) => page.locator('#estudio-menu [role^="menuitem"]').evaluateAll((bs) => bs.filter((b) => b.checkVisibility()).map((b) => b.textContent.replace(/\s+/g, ' ').trim()));
test('the Estudio menu is short: this week alone, the tools in one order, and no past week or list of stories', { timeout: 120000 }, async () => {
  const page = await openPage('t=50.3000', { now: '2027-01-06T10:00:00+01:00' });
  await page.locator('#estudio-boton').click();
  const RIGHT = ['Lectura de esta semana: Ezequiel 11, 12', 'Recorridos guiados', 'El capítulo en el mapa', 'Grafo de personas', '¿Cómo se relacionan dos?', 'Mis notas', 'Letra grande', 'Presentar', 'Compartir', 'Ayuda: signos, fechas y teclas'];
  assert.deepEqual((await menuRows(page)).slice(0, RIGHT.length), RIGHT);
  await page.keyboard.press('Enter');   // the first row has the focus
  await title(page).waitFor();
  assert.equal(await text(title(page)), 'Ezequiel 11-12');
  assert.equal(await page.locator('#estudio-menu').isVisible(), false);
  // «Recorridos guiados» lists every story in the search box.
  await page.locator('#estudio-boton').click();
  await page.locator('[data-menu="recorridos"]').click();
  await page.locator('#resultados [data-i]').first().waitFor();
  const shown = await page.locator('#resultados').innerText(), stories = await page.evaluate(() => BE.D.recorridos.map((r) => r.titulo));
  for (const s of stories) assert.ok(shown.includes(s), s);
  // A week the table does not know: one row that goes to jw.org, never «No tenemos apuntada…».
  const later = await openPage('t=50.3000', { now: '2028-01-03T10:00:00+01:00' });
  await later.locator('#estudio-boton').click();
  assert.equal((await menuRows(later))[0], 'La lectura de esta semana, en jw.org');
  assert.match(await later.locator('#estudio-menu a').first().getAttribute('href'), /^https:\/\/wol\.jw\.org\//);
});

test('the help opened from the menu has the name of its row, and its signs, dates and keys', { timeout: 120000 }, async () => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const page = await openPage('t=50.3000', { screen: { viewport } });
    await page.locator('#estudio-boton').click();
    const row = page.locator('[data-menu="ayuda"]'), name = await text(row);
    await row.click();
    const card = page.locator('#fechas-ayuda'), head = card.locator('h2');
    await card.waitFor();
    assert.equal(await text(head), name);
    const said = await text(card);
    for (const part of ['«Leyenda»', 'fecha aproximada', 'Teclas', 'Buscar.', 'Mover la fecha', 'Esc']) assert.ok(said.includes(part), `${viewport.width}: ${part}`);
    const [box, top] = [await card.boundingBox(), await head.boundingBox()];
    assert.ok(box.y >= 0 && top.y >= box.y && top.y + top.height <= box.y + box.height, `${viewport.width}: the title is out of view`);
    await page.keyboard.press('Escape');
    await card.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => document.activeElement.id), 'estudio-boton');
    // From the panel of the date it is the same card, under the name it has there.
    await page.evaluate(() => window.BE.sobreLasFechas());
    assert.equal(await text(head), 'Sobre las fechas');
    assert.ok(!(await text(card)).includes('«Leyenda»'), 'the signs of the map belong to the row of the menu');
  }
});

test('the reading says its week and steps to the next one, over the week of the Memorial, without losing the keyboard', { timeout: 120000 }, async () => {
  const page = await openPage('leer=eze-29-30', { now: '2027-03-10T10:00:00+01:00' });
  const bar = page.locator('.lectura-cab'), next = page.locator('[data-week-open][data-dir="1"]');
  assert.equal(await text(bar.locator('.week-label')), 'Lectura de esta semana');
  await next.focus();
  await page.keyboard.press('Enter');
  assert.equal(await text(title(page)), 'Ezequiel 31-32');
  assert.equal(await text(bar.locator('.week-label')), 'Semana del 15 de marzo');
  assert.match(await text(page.locator('.week-skipped')), /^La semana del 22 de marzo no toca lectura/);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.dir), '1', 'the keyboard lost its arrow');
  await page.keyboard.press('Enter');
  assert.equal(await text(title(page)), 'Ezequiel 33');
  const last = await openPage('leer=mal-1-4');
  assert.equal(await last.locator('[data-week-open][data-dir="1"]').isDisabled(), true, 'the table ends here');
  const other = await openPage('leer=hch-16');
  assert.equal(await other.locator('.week-label').count(), 0, 'Hechos 16 is not in the table');
});

test('«Compartir o imprimir» stands in the same place in a chapter, a week and a story, and one press more gives the sheet', { timeout: 120000 }, async () => {
  for (const screen of [DESKTOP, PHONE]) {
    const seen = [];
    for (const [hash, rows] of [['leer=hch-16', 3], ['leer=semana', 3], ['sel=recorrido:pedro&paso=2', 4]]) {
      const page = await openPage(hash, { screen });
      const button = page.locator('[data-share-view]:visible');
      assert.equal(await button.count(), 1, hash);
      assert.equal(await text(button), 'Compartir o imprimir');
      const at = await button.boundingBox();
      seen.push(at.x + at.width);
      await button.click();
      const names = await page.locator('#be-share-menu [role="menuitem"]').allTextContents();
      assert.deepEqual(names.map((s) => s.trim()), ['Copiar enlace', 'Copiar cita', 'Imprimir una hoja', 'Presentar'].slice(0, rows), hash);
      await page.locator('#be-share-menu [role="menuitem"]', { hasText: 'Imprimir una hoja' }).click();
      await page.waitForFunction(() => window.printed === 1);
      assert.deepEqual(page.pageErrors, [], hash);
      await page.context().close();
    }
    assert.ok(Math.abs(seen[0] - seen[1]) <= 1, `chapter and week end at ${seen}`);
  }
});

test('«En esos mismos años» shows people and events of other books, and nothing when the reading has no sure date', { timeout: 120000 }, async () => {
  const page = await openPage('leer=eze-7-8');
  const rows = page.locator('#vista-lectura section', { hasText: 'En esos mismos años' }).locator('[data-sel]');
  const sels = await rows.evaluateAll((bs) => bs.map((b) => b.dataset.sel));
  assert.ok(sels.length >= 1 && sels.length <= 5, String(sels));
  assert.ok(sels.includes('persona:sedequias'), String(sels));
  await rows.first().click();
  assert.equal(await page.evaluate(() => window.BE.selTexto(window.BE.E.sel)), sels[0]);
  const onlyOrder = await openPage('leer=eze-7');   // Ezequiel 7 has its order, not a date
  assert.equal(await onlyOrder.getByText('En esos mismos años').count(), 0);
});

test('the mark of a passage stands at its first place, the one of the card, also when that place is a region (F-102)', { timeout: 120000 }, async () => {
  const page = await openPage('leer=eze-7');
  await page.waitForFunction(() => document.querySelector('.marca-num'));
  const marks = await page.evaluate(() => [...document.querySelectorAll('.marca-num')].map((b) => b.getAttribute('aria-label')));
  assert.equal(marks[0], 'Pasaje 1: Israel. sitio aproximado', marks.join(' | '));
  assert.deepEqual(page.pageErrors, []);
});

/** Inspect the prepared sheet while the print dialog is open. */
async function prepareSheet(page) {
  await page.evaluate(() => BE.week.print());
  await page.waitForFunction(() => window.printed === 1);
  return page.locator('#hoja-recorrido');
}
async function printPdf(page) {
  const pdf = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString('latin1');
  return { pages: pdf.match(/\/Type\s*\/Page\b/g).length, a4: /\/MediaBox\s*\[0 0 59[45](\.\d+)? 84[12](\.\d+)?\]/.test(pdf) };
}
test('«Imprimir una hoja» makes the page for the family: places on a map, people, dates, questions, room to write and jw.org', { timeout: 150000 }, async () => {
  const page = await openPage('leer=eze-7-8');
  await page.waitForFunction(() => window.BE.distinguishingLine({ tipo: 'persona', id: 'jaazanias-hijo-de-azur' }));   // the detail has arrived
  const sheet = await prepareSheet(page);
  assert.equal(await text(sheet.locator('h1')), 'Ezequiel 7, 8');
  const all = await text(sheet);
  for (const s of ['Lectura de la semana del 21 de diciembre de 2026', 'Jerusalén', 'Ezequiel', '5 de elul de 612 a.e.c. (agosto o septiembre)', 'orden cierto', 'Jaazanías', 'Lo que hemos aprendido']) assert.ok(all.includes(s), `«${s}» is not on the sheet`);
  assert.equal(await sheet.locator('a[href*="jw.org"]').count(), 2, 'one link for each chapter');
  assert.ok(await sheet.locator('.week-map img').evaluate((i) => i.naturalWidth > 0), 'the map has no relief');
  // Jaazanías hijo de Azur is of chapter 11: he is not on the sheet of 7 and 8.
  assert.ok(!all.includes('Azur'), 'a person of another week');
  const check = async (s) => {   // each number of the list is on the map, or the list says that it is not
    const [marks, list, names] = await s.evaluate((e) => [[...e.querySelectorAll('.week-map > span')].flatMap((m) => m.firstChild.data.split('·')), [...e.querySelectorAll('.week-places li')].map((l) => l.textContent), e.querySelectorAll('.week-map__name').length]);
    list.forEach((name, i) => assert.notEqual(marks.includes(String(i + 1)), name.includes('no está en el mapa'), `${i + 1}. ${name}`));
    assert.ok(names >= 1, 'no place has its name on the map');
  };
  await check(sheet);
  await page.emulateMedia({ media: 'print' });
  const [map, whole] = await sheet.evaluate((s) => ['.week-map', '.week-sheet'].map((q) => s.querySelector(q).getBoundingClientRect().width));
  assert.ok(Math.abs(map - whole) < 1, `the map is ${map} px wide and the text ${whole}`);
  const { pages, a4 } = await printPdf(page);
  assert.ok(pages <= 2, `${pages} pages`);
  assert.ok(a4, 'not A4');
  // The week after: the event that began in chapter 8 says so and tells its text.
  const next = await openPage('leer=eze-9-11');
  const after = await prepareSheet(next);
  assert.match(await text(after), /Empezó en Ezequiel 8, antes de esta lectura\. \S+/);
  await check(after);
  assert.deepEqual([...page.pageErrors, ...next.pageErrors], []);
});

test('a sheet asked for in the dark theme is white to its edges: the page takes the light scheme', { timeout: 120000 }, async () => {
  const page = await openPage('leer=eze-7-8');
  await page.evaluate(() => document.documentElement.classList.add('be-reunion'));
  await prepareSheet(page);
  await page.emulateMedia({ media: 'print' });
  // The browser paints the margins of the paper in the colour of the scheme of the root.
  assert.deepEqual(await page.evaluate(() => { const c = getComputedStyle(document.documentElement); return [c.colorScheme, c.backgroundColor]; }), ['light', 'rgb(255, 255, 255)']);
});

test('a sheet asked for before the detail waits for it and, if it never comes, names nobody it cannot check', { timeout: 120000 }, async () => {
  for (const arrives of [true, false]) {
    const page = await openPage('t=50.3000', { screen: { ...DESKTOP, serviceWorkers: 'block' } });
    const held = [];
    // The 4 s are for a reader; a busy machine can take longer to read the detail, and here only the waiting is tried.
    if (arrives) await page.addInitScript(() => { const later = window.setTimeout; window.setTimeout = (f, ms, ...a) => later(f, ms === 4000 ? 60000 : ms, ...a); });
    await page.route(/data\.detail\.json/, (r) => { held.push(r); });
    await page.goto('about:blank');
    await page.goto(`${base}index.html#leer=eze-7-8`);
    await page.locator('#vista-lectura .lectura-titulo').waitFor();
    assert.deepEqual(await page.evaluate(() => window.BE.chunks.loaded.filter((n) => n === 'whole' || n === 'detail')), [], 'the detail was not held');
    await page.evaluate(() => { BE.week.print(); });
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => window.printed), 0, 'printed without waiting');
    for (const r of held.splice(0)) await (arrives ? r.continue() : r.abort());
    await page.waitForFunction(() => window.printed === 1, null, { timeout: 45000 });
    const all = await text(page.locator('#hoja-recorrido'));
    assert.ok(all.includes('Jerusalén') && all.includes('Ezequiel'), all.slice(0, 200));
    assert.ok(!all.includes('Azur'), `a person of another week, ${arrives ? 'with' : 'without'} the detail`);
    if (arrives) assert.ok(all.includes('Jaazanías'));
    assert.deepEqual(page.pageErrors, []);
    await page.context().close();
  }
});

test('a sheet whose map never comes does not touch the next one, nor print it again', { timeout: 120000 }, async () => {
  const page = await openPage('leer=eze-7-8');
  await page.evaluate(() => window.BE.chunks.load('detail'));
  const r = await page.evaluate(async () => {
    window.print = () => { window.printed = (window.printed || 0) + 1; };
    const fails = [], press = () => { BE.week.print(); };
    HTMLImageElement.prototype.decode = () => new Promise((ok, no) => { fails.push(no); });
    press(); press();
    const sheet = document.querySelector('#hoja-recorrido');
    fails[0](new Error('no relief'));
    await new Promise((ok) => setTimeout(ok, 50));
    const old = [window.printed || 0, sheet.querySelectorAll('.week-map').length];
    fails[1](new Error('no relief'));
    await new Promise((ok) => setTimeout(ok, 50));
    return { old, last: [window.printed, sheet.querySelectorAll('.week-map').length] };
  });
  assert.deepEqual(r, { old: [0, 1], last: [1, 0] });
});

test('a repaint in the background leaves the keyboard on the same control of the reading, and outside it alone', { timeout: 120000 }, async () => {
  const page = await openPage('leer=eze-7-8');
  await page.locator('[data-lectura-elegir]').click();
  const kept = (selector) => page.evaluate((q) => {
    const el = document.querySelector(q);
    el.focus();
    BE.lectura.repintar();
    return document.activeElement === document.querySelector(q) && el !== document.querySelector(q) || (document.activeElement === el && !el.closest('#vista-lectura'));
  }, selector);
  for (const q of ['[data-week-open][data-dir="1"]', '[data-share-view]', '[data-lectura-elegir]', '[data-lectura-cap="9"]:not([data-lectura-terminar])', '[data-lectura-leido]', '[data-lectura-libro]', '#q']) assert.equal(await kept(q), true, q);
});

test('the sheet has the questions of the tours for those chapters; without the relief it keeps the list of places', { timeout: 150000 }, async () => {
  const page = await openPage('leer=ag-1-2');
  await page.route('**/maps/*.webp', (r) => r.abort());
  await page.evaluate(() => {   // a question of our own, so the test does not follow the text of a tour
    window.BE.D.recorridos.push({ id: 'x', titulo: 'x', paradas: [{ sel: 'libro:ageo', t: -518, pasajes: ['Ag 1:1'], pregunta: { texto: '¿Qué pregunta la prueba?', opciones: ['Una', 'Dos'], respuesta: 'Dos' } }, { sel: 'libro:ageo', t: -518, pasajes: ['Zac 1:1'], pregunta: { texto: '¿De otro libro?', opciones: ['Una'], respuesta: 'Una' } }] });
  });
  // The relief may be in the memory of the page already: a name that was never loaded fails for sure.
  await page.evaluate(() => { const p = HTMLImageElement.prototype.decode; HTMLImageElement.prototype.decode = function () { return this.closest('.week-map') ? Promise.reject(new Error('no relief')) : p.call(this); }; });
  const sheet = await prepareSheet(page);
  const all = await text(sheet);
  assert.ok(all.includes('¿Qué pregunta la prueba? (Una · Dos)') && all.includes('Respuestas:'), all);
  assert.ok(!all.includes('¿De otro libro?'));
  assert.equal(await sheet.locator('.week-map').count(), 0);
  assert.ok(!all.includes('Mapa:'), 'the credit of a map that is not there');
  assert.ok(await sheet.locator('.week-places li').count() > 0);
});

test('every week of the table opens as a reading, with its name, and prints on one or two pages', { timeout: 240000 }, async () => {
  const page = await openPage('leer=eze-7-8');
  const weeks = await page.evaluate(() => window.BE.week.rules.weeksOf(window.BE.D).filter((w) => w.book).map((w) => w.monday));
  assert.ok(weeks.length >= 53);
  let worst = { events: -1 };
  for (const monday of weeks) {
    const r = await page.evaluate(async (m) => {
      const { BE } = window, w = BE.week.rules.weekAt(BE.week.rules.weeksOf(BE.D), m);
      const ok = BE.week.open(m), n = window.printed;
      BE.week.print();
      for (let i = 0; i < 200 && window.printed === n; i++) await new Promise((go) => setTimeout(go, 25));
      const sheet = document.querySelector('#hoja-recorrido');
      return { ok, book: BE.libroPorSlug(w.book).nombre, single: BE.libroPorSlug(w.book).capitulos === 1, chapters: [...new Set([w.first, w.last])],
        title: sheet.querySelector('h1').textContent, reading: document.querySelector('#vista-lectura .lectura-titulo').textContent, events: sheet.querySelectorAll('.week-events li').length };
    }, monday);
    assert.ok(r.ok && r.title.startsWith(r.book), `${monday}: ${JSON.stringify(r)}`);
    // The page to print names a book of one chapter alone («Abdías»); the reading always says the chapter («Abdías 1»).
    for (const [name, chapters] of [[r.title, r.single ? [] : r.chapters], [r.reading, r.chapters]]) {
      assert.deepEqual((name.slice(r.book.length).match(/\d+/g) || []).map(Number), chapters, `${monday}: «${name}»`);
    }
    if (r.events > worst.events) worst = { ...r, monday };
  }
  // The fullest one is the one that could run on to a third page.
  await page.evaluate((m) => { window.BE.week.open(m); window.printed = 0; }, worst.monday);
  await prepareSheet(page);
  const { pages } = await printPdf(page);
  assert.ok(pages <= 2, `${worst.title} (${worst.events} events) takes ${pages} pages`);
});

test('the pencils of a reading of two chapters show which chapter each is for, also after a note is saved', { timeout: 120000 }, async () => {
  const page = await openPage('leer=eze-7-8');
  const pencils = page.locator('#vista-lectura .lectura-controles .note-pencil');
  const read = () => pencils.evaluateAll((bs) => bs.map((b) => [b.querySelector('.note-pencil__mark')?.textContent, b.getAttribute('aria-label')]));
  assert.deepEqual(await read(), [['7', 'Escribir una nota sobre Ezequiel 7'], ['8', 'Escribir una nota sobre Ezequiel 8']]);
  const tops = await pencils.evaluateAll((bs) => bs.map((b) => b.getBoundingClientRect().top));
  assert.equal(tops[0], tops[1], 'the two pencils are on different lines');
  await pencils.nth(1).click();
  await page.locator('#note-text').fill('Una nota');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelectorAll('.lectura-controles .note-pencil--has').length === 1);
  assert.deepEqual(await read(), [['7', 'Escribir una nota sobre Ezequiel 7'], ['8', 'Ver o cambiar tu nota sobre Ezequiel 8']]);
  const one = await openPage('leer=hch-16');
  assert.equal(await one.locator('.note-pencil__mark').count(), 0, 'one chapter alone needs no number');
});

test('on the phone the credits of the relief leave a gap above the first line of the home page', { timeout: 120000 }, async () => {
  const page = await openPage('', { screen: PHONE });
  for (const width of [430, 390, 360, 320]) for (const large of [false, true]) {
    await page.setViewportSize({ width, height: 844 });
    const gap = await page.evaluate((on) => {
      document.documentElement.classList.toggle('be-letra-grande', on);
      return document.querySelector('.portada-lema').getBoundingClientRect().top - document.querySelector('.portada-credito').getBoundingClientRect().bottom;
    }, large);
    assert.ok(gap >= 7, `${width} px, ${large ? 'large' : 'normal'} text: ${gap} px between them`);
  }
});

test('the address of the weekly line opens this week’s chapters when it is loaded, loaded again or typed over an open atlas', { timeout: 120000 }, async () => {
  const chapters = (page) => page.evaluate(() => new URLSearchParams(location.hash.slice(1)).get('leer'));
  const page = await openPage('leer=semana');
  await title(page).waitFor();
  assert.equal(await text(title(page)), 'Ezequiel 7-8');
  await page.reload();
  await title(page).waitFor();
  assert.equal(await text(title(page)), 'Ezequiel 7-8');
  const atlas = await openPage('t=50.3000');
  await atlas.evaluate(() => { location.hash = 'leer=semana'; });
  await title(atlas).waitFor();
  assert.equal(await text(title(atlas)), 'Ezequiel 7-8');
  await atlas.waitForFunction(() => new URLSearchParams(location.hash.slice(1)).get('leer') === 'eze-7-8');
  assert.equal(await chapters(page), 'eze-7-8');
  await atlas.goBack();
  await atlas.waitForFunction(() => !document.querySelector('#vista-lectura .lectura-titulo')?.checkVisibility());
  // A week without chapters: the home page, which says why.
  const memorial = await openPage('t=50.3000', { now: '2027-03-24T10:00:00+01:00' });
  await memorial.evaluate(() => { location.hash = 'leer=semana'; });
  await memorial.waitForFunction(() => window.BE.portada.abierta);
  assert.deepEqual([...page.pageErrors, ...atlas.pageErrors, ...memorial.pageErrors], []);
});

test('on a phone the row of the week keeps its height when the data arrive, whatever the week', { timeout: 120000 }, async () => {
  const page = await openPage('', { screen: PHONE });
  await page.evaluate(() => window.atlasFonts.ready);
  for (const [width, large] of [[430, false], [390, false], [375, false], [360, false], [320, false], [430, true], [390, true], [360, true]]) {
    await page.setViewportSize({ width, height: 844 });
    const [empty, weeks, moved] = await page.evaluate(async (on) => {
      document.documentElement.classList.toggle('be-letra-grande', on);
      const { BE } = window, row = document.querySelector('#portada-semana'), box = row.querySelector('#portada-semana-texto'), html = box.innerHTML;
      const height = () => row.getBoundingClientRect().height;
      // As index.html brings it, before the data.
      box.innerHTML = new DOMParser().parseFromString(await (await fetch('index.html')).text(), 'text/html').querySelector('#portada-semana-texto').innerHTML;
      const before = height();
      box.innerHTML = html;
      const link = box.querySelector('a'), of = link.textContent.replace(/[^:]*$/, ' ');
      const names = new Set(BE.week.rules.weeksOf(BE.D).filter((w) => w.book).map((w) => `${BE.libroPorSlug(w.book).nombre} ${w.first}${w.last > w.first ? `-${w.last}` : ''}`));
      return [before, names.size, [...names].filter((n) => { link.textContent = of + n; return height() !== before; }).concat((box.innerHTML = html, height() === before) ? [] : 'this week')];
    }, large);
    assert.ok(weeks > 40, `${weeks} weeks`);
    assert.deepEqual(moved, [], `${width} px, ${large ? 'large' : 'normal'} text: the row is ${empty} px high before the data`);
  }
});

test('in English the row of the week has its name in English', { timeout: 120000 }, async () => {
  const page = await openPage('', { query: '?lang=en' });
  assert.equal(await page.locator('#portada-semana').getAttribute('aria-label'), 'The reading of the week');
});

test('on a phone every target is 44 px and nothing scrolls sideways', { timeout: 120000 }, async () => {
  const page = await openPage('', { screen: PHONE });
  const small = (sel) => page.locator(sel).evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).filter((r) => r.width < 44 || r.height < 44).length);
  assert.equal(await small('#portada-semana button, #portada-semana a'), 0);
  assert.equal(await page.evaluate(() => document.querySelector('#vista-portada').scrollWidth > innerWidth), false);
  await home(page).locator('a').click();
  await title(page).waitFor();
  // In the reading the drawing can be smaller: its touch area (css/tactil.css, a layer over it) is what counts.
  const areas = await page.locator('.lectura-cab :is(button, a):visible').evaluateAll((els) => els.map((e) => {
    const r = e.getBoundingClientRect(), layer = ['::before', '::after'].map((p) => getComputedStyle(e, p)).filter((s) => s.position === 'absolute');
    return [e.textContent.trim() || e.ariaLabel, Math.max(r.width, ...layer.map((s) => parseFloat(s.width) || 0)), Math.max(r.height, ...layer.map((s) => parseFloat(s.height) || 0))];
  }));
  assert.ok(areas.length >= 6, String(areas));
  assert.deepEqual(areas.filter(([, w, h]) => w < 43.5 || h < 43.5), []);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth || document.querySelector('.lectura-cuerpo').scrollWidth > document.querySelector('.lectura-cuerpo').clientWidth), false);
  for (const now of ['2027-03-24T10:00:00+01:00', '2028-01-03T10:00:00+01:00']) {   // without reading, and past the table
    const other = await openPage('', { screen: PHONE, now });
    const tiny = (sel) => other.locator(sel).evaluateAll((els) => [els.length, els.map((e) => e.getBoundingClientRect()).filter((r) => r.width < 44 || r.height < 44).length]);
    assert.deepEqual(await tiny('#portada-semana button, #portada-semana a'), [3, 0], now);
    await other.evaluate(() => { location.hash = 't=50.3000'; });
    await other.locator('#estudio-boton').click();
    const [rows, bad] = await tiny('#estudio-menu [role="menuitem"]');
    assert.ok(rows > 3 && !bad, `${now}: ${bad} of the ${rows} rows of the menu`);
  }
});

test('browser print keeps the current home, map, card or reading visible', async () => {
  for (const [hash, selector] of [['', '#portada-titulo'], ['t=50.3', '#fecha-valor'], ['sel=persona:pablo', '#panel-cuerpo .be-card__title'], ['leer=hch-16', '.lectura-titulo']]) {
    const page = await openPage(hash);
    const content = page.locator(selector).first();
    await content.waitFor();
    await page.emulateMedia({ media: 'print' });
    assert.ok(await content.isVisible() && (await content.innerText()).trim(), selector);
    await page.context().close();
  }
});

test('afterprint discards only the prepared reading or tour and a second press prints again', async () => {
  for (const [hash, selector] of [['leer=hch-16', '#vista-lectura [data-share-view]'], ['sel=recorrido:pedro&paso=1', '#panel-cuerpo [data-share-view]']]) {
    const page = await openPage(hash);
    for (const n of [1, 2]) {
      await page.locator(selector).click();
      await page.locator('#be-share-menu [role="menuitem"]', { hasText: 'Imprimir una hoja' }).click();
      await page.waitForFunction((count) => window.printed === count, n);
      await page.emulateMedia({ media: 'print' });
      assert.ok(await page.locator('#hoja-recorrido').isVisible());
      assert.ok(await page.locator('#app').isHidden());
      await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
      await page.emulateMedia({ media: 'screen' });
      assert.equal(await page.locator('#hoja-recorrido').count(), 0);
    }
    await page.evaluate(() => { location.hash = 'leer=rut-1'; });
    await page.waitForFunction(() => document.querySelector('.lectura-titulo')?.textContent === 'Rut 1');
    await page.emulateMedia({ media: 'print' });
    assert.equal(await title(page).innerText(), 'Rut 1');
    await page.context().close();
  }
});

test('a sheet asked for again while the detail is on its way comes out once', { timeout: 120000 }, async () => {
  const page = await openPage('leer=eze-7-8');
  await page.evaluate(() => window.BE.chunks.load('detail'));
  const printed = await page.evaluate(async () => {
    window.printed = 0;
    window.print = () => { window.printed++; };
    const relief = [], wait = () => new Promise((ok) => setTimeout(ok, 50));
    let here = ['whole'], arrive;
    HTMLImageElement.prototype.decode = () => new Promise((ok) => { relief.push(ok); });
    Object.defineProperty(BE.chunks, 'loaded', { configurable: true, get: () => here });
    BE.chunks.load = () => new Promise((ok) => { arrive = ok; });
    BE.week.print();
    here = [];
    BE.week.print();
    relief[0]();
    await wait();
    const first = window.printed;
    arrive();
    await wait();
    relief[1]();
    await wait();
    return [first, window.printed];
  });
  assert.deepEqual(printed, [0, 1]);
});
