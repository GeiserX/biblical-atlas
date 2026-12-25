// The map's legend folds. With a journey and its letters it ran to fifteen rows and covered half the map, so it opens
// folded to one row, its title and an arrow, unless it is short (three rows or fewer). The title is a button
// (aria-expanded) that unfolds it; an arrow at the bottom folds it again and gives the focus back to the title. The
// choice lasts for the tab (sessionStorage). On the phone the «Leyenda» button of the sheet opens it, unfolded, and both
// arrows close it. Every row stays in the page while folded: whoever reads the legend's text reads all of it. On a touch
// screen the title and the arrow are 44 px tall.
//
// Run from the repository root, one browser at a time:
//   node --test --test-concurrency=1 tests/site/map-legend.test.mjs
// Needs network access for MapLibre (unpkg.com) and playwright-core with a Chromium: either importable, or
// PLAYWRIGHT_MODULE_DIR=<a node_modules directory that holds it>. CHROME_PATH picks another Chromium binary. It uses
// site/data.json when it exists, BE_DATA_FILE=<data.json> when given, or builds the data into a temporary directory.
// BE_ROOT=<a checkout> tests that checkout's site (the control: before the legend folded, every test fails).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = process.env.BE_ROOT ? path.resolve(process.env.BE_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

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
  const site = path.join(ROOT, 'site');
  let data = process.env.BE_DATA_FILE ? path.resolve(process.env.BE_DATA_FILE) : path.join(site, 'data.json');
  if (!fs.existsSync(data)) {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'be-map-legend-'));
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

async function open(context, hash) {
  const page = await context.newPage();
  page.pageErrors = [];
  page.on('pageerror', (e) => page.pageErrors.push(e.message));
  await page.route((u) => !u.href.startsWith(base) && !u.hostname.endsWith('unpkg.com'), (r) => r.abort());
  await page.goto(`${base}index.html#${hash}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__be?.map?.loaded?.() && document.querySelector('#leyenda .leyenda-cabecera'), null, { timeout: 60000 });
  await page.waitForTimeout(300);
  return page;
}
const state = (page) => page.evaluate(() => {
  const ley = document.querySelector('#leyenda'), cab = ley.querySelector('.leyenda-cabecera'), filas = ley.querySelector('.leyenda-filas');
  const r = ley.getBoundingClientRect(), c = cab.getBoundingClientRect(), p = ley.querySelector('.leyenda-plegar').getBoundingClientRect();
  return { expanded: cab.getAttribute('aria-expanded'), controls: cab.getAttribute('aria-controls') === filas.id, rows: ley.querySelectorAll('.be-legend__row').length,
    shown: filas.checkVisibility(), height: Math.round(r.height), visible: ley.checkVisibility(), title: c.height, arrow: [p.width, p.height],
    text: ley.textContent.replace(/\s+/g, ' ').trim(), focus: document.activeElement === cab };
});

test('1440: a long legend opens folded; the title unfolds it, the arrow folds it, and the tab remembers', async () => {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...DESKTOP });
  // The second journey at c. 50, with its letters and the other journeys of the time: many rows.
  const page = await open(context, 't=50.3000');
  const a = await state(page);
  console.log(`folded: ${a.rows} rows, ${a.height} px tall, «${a.text.slice(0, 60)}…»`);
  assert.ok(a.rows > 3, `only ${a.rows} rows`);
  assert.deepEqual([a.expanded, a.shown, a.controls], ['false', false, true]);
  assert.ok(a.height <= 48, `folded, the legend is ${a.height} px tall`);
  assert.match(a.text, /Recorrido hasta esta fecha/, 'the rows stay in the page');
  // With the keyboard: the title is a button.
  await page.focus('#leyenda .leyenda-cabecera');
  await page.keyboard.press('Enter');
  const b = await state(page);
  assert.deepEqual([b.expanded, b.shown], ['true', true]);
  assert.ok(b.height > a.height + 100, `unfolded, ${b.height} px`);
  await page.click('#leyenda .leyenda-plegar');
  const c = await state(page);
  assert.deepEqual([c.expanded, c.shown, c.focus], ['false', false, true]);
  // Unfolded once more, a reload in the same tab opens it unfolded.
  await page.click('#leyenda .leyenda-cabecera');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__be?.map?.loaded?.() && document.querySelector('#leyenda .leyenda-cabecera'), null, { timeout: 60000 });
  await page.waitForTimeout(300);
  const d = await state(page);
  assert.deepEqual([d.expanded, d.shown], ['true', true]);
  assert.deepEqual(page.pageErrors, []);
  await context.close();
});

test('1440: an empty or one-row legend stays closed (I-13b)', async () => {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...DESKTOP });
  // 3000 a.e.c., before the Flood: no journey near, one row at most.
  const page = await open(context, 't=-3000.0000');
  const a = await state(page);
  console.log(`short: ${a.rows} rows, «${a.text}»`);
  assert.ok(a.rows <= 1, `${a.rows} rows`);
  assert.deepEqual([a.expanded, a.shown], ['false', false]);
  assert.deepEqual(page.pageErrors, []);
  await context.close();
});

test('phone: «Leyenda» opens it unfolded, both arrows close it, each 44 px tall', async () => {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...PHONE });
  const page = await open(context, 't=50.3000');
  assert.equal((await state(page)).visible, false, 'closed until «Leyenda» is pressed');
  for (const arrow of ['.leyenda-plegar', '.leyenda-cabecera']) {
    await page.tap('#leyenda-boton');
    const a = await state(page);
    assert.deepEqual([a.visible, a.expanded, a.shown], [true, 'true', true]);
    assert.ok(a.title >= 44 && a.arrow[0] >= 44 && a.arrow[1] >= 44, `targets: title ${a.title} px, arrow ${a.arrow.join(' × ')} px`);
    await page.tap(`#leyenda ${arrow}`);
    const b = await state(page);
    assert.equal(b.visible, false, `${arrow} closes it`);
    assert.equal(await page.getAttribute('#leyenda-boton', 'aria-expanded'), 'false');
  }
  assert.deepEqual(page.pageErrors, []);
  await context.close();
});

/** The «Mientras tanto» card: shown, folded, its button and the text it shows. */
const card = (page) => page.evaluate(() => {
  const el = document.querySelector('#mientras'), b = el.querySelector('.mientras-plegar');
  return { shown: el.checkVisibility(), expanded: b?.getAttribute('aria-expanded') ?? null, height: Math.round(el.getBoundingClientRect().height),
    title: el.querySelector('.mientras-titulo')?.checkVisibility() ?? false, summary: !!el.querySelector('p')?.checkVisibility(), focus: document.activeElement === b };
});

/** Moves the cursor to the first date from `desde` on with a card, and gives it back. */
const cardDate = (page, desde) => page.evaluate(async (desde) => {
  for (let t = desde; t < 70; t += 0.25) {
    window.__be.setT(t);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    if (!document.querySelector('#mientras').hidden) return t;
  }
  return null;
}, desde);

test('1440: «Mientras tanto» folds to its title and the tab remembers; with a tour open it starts folded', async () => {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...DESKTOP });
  const page = await open(context, 't=50.3000');
  const t = await cardDate(page, 29.1);
  assert.ok(t, 'a date with a card');
  const a = await card(page);
  assert.deepEqual([a.shown, a.expanded, a.summary], [true, 'true', true]);
  // A tour opens: nobody has chosen yet, so the card folds by itself, and unfolds when the tour closes.
  await page.evaluate((h) => { location.hash = h; }, `t=${t}&sel=recorrido:cartas-y-ciudades`);
  await page.waitForFunction(() => !document.querySelector('#follow').hidden);
  await page.waitForTimeout(500);
  const tour = await card(page);
  if (tour.shown) assert.deepEqual([tour.expanded, tour.summary, tour.title], ['false', false, true]);
  await page.evaluate((h) => { location.hash = h; }, `t=${t}`);
  await page.waitForFunction(() => document.querySelector('#follow').hidden && document.querySelector('#mientras .mientras-plegar')?.getAttribute('aria-expanded') === 'true');
  // Folded by hand, with the keyboard.
  await page.focus('#mientras .mientras-plegar');
  await page.keyboard.press('Enter');
  const b = await card(page);
  assert.deepEqual([b.shown, b.expanded, b.summary, b.title, b.focus], [true, 'false', false, true, true]);
  assert.ok(b.height <= 64 && b.height < a.height / 2, `folded, ${b.height} px of ${a.height}`);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__be?.map?.loaded?.() && document.querySelector('#mientras .mientras-plegar'), null, { timeout: 60000 });
  assert.equal((await card(page)).expanded, 'false', 'remembered after a reload');
  assert.deepEqual(page.pageErrors, []);
  await context.close();
});

test('«Mientras tanto» offers no event of over five years, and goes when the selection has no date', async () => {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...DESKTOP });
  const page = await open(context, 't=50.3000&v=400');
  // Every 25 years from Abraham to John, with four centuries in view: the span no longer lets a long event in.
  const long = await page.evaluate(async () => {
    const { BE, setT } = window.__be, out = [];
    let seen = 0;
    for (let t = -2000.5; t < 100; t += 25) {
      setT(t);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const el = document.querySelector('#mientras');
      if (el.hidden) continue;
      seen++;
      const id = el.querySelector('.mientras-titulo').dataset.sel.slice('evento:'.length), e = BE.D.eventos.find((x) => x.id === id);
      for (const v of [BE.ventanaEvento(e), BE.tramo(e.fecha)]) if (v && v[1] - v[0] > 5.001) out.push(`${id}: ${v[1] - v[0]} years at ${t}`);
    }
    return { out, seen };
  });
  assert.deepEqual(long.out, []);
  assert.ok(long.seen > 3, `only ${long.seen} dates had a card`);
  const undated = await page.evaluate(async (t) => {
    const { BE, setT } = window.__be, paint = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    setT(t); await paint();
    const before = document.querySelector('#mientras').hidden;
    setT(t + 0.001); BE.E.sinFecha = true; await paint();   // moving the date gives the selection a date again
    const after = [document.querySelector('#mientras').hidden, document.querySelector('#tira-suceso').hidden];
    BE.E.sinFecha = false;
    return { before, after };
  }, await cardDate(page, 29.1));
  assert.deepEqual(undated, { before: false, after: [true, true] });
  assert.deepEqual(page.pageErrors, []);
  await context.close();
});

test('F-047: legend explains active journey signs (ring, visited dot, cluster disc, arrow, person dot), omits absent ones, and has no duplicate samples', async () => {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...DESKTOP });
  const page = await open(context, 'sel=viaje:primer-viaje&ocultas=cartas,hallazgos,pendientes');
  await page.locator('.maplibregl-ctrl-zoom-out').click();
  await page.waitForTimeout(700);
  await page.waitForFunction(() => !window.__be.map.isMoving(), null, { timeout: 30000 });
  const exp = await page.getAttribute('#leyenda .leyenda-cabecera', 'aria-expanded');
  if (exp !== 'true') await page.click('#leyenda .leyenda-cabecera');
  const active = await page.evaluate(() => {
    const ley = document.querySelector('#leyenda');
    const samples = [...ley.querySelectorAll('.be-legend__row > :first-child')].map((el) => `${el.tagName}:${el.className}:${el.getAttribute('style') || ''}`);
    return {
      hasArrow: !!ley.querySelector('.leyenda-flecha'),
      hasRing: !!ley.querySelector('.leyenda-parada'),
      hasVisited: !!ley.querySelector('.leyenda-visitado'),
      hasPlace: !!ley.querySelector('.leyenda-lugar'),
      hasPerson: !!ley.querySelector('.leyenda-persona'),
      hasCluster: !!ley.querySelector('.leyenda-grupo'),
      samples,
    };
  });
  assert.equal(active.hasArrow, true, 'legend explains route arrow');
  assert.equal(active.hasRing, true, 'legend explains upcoming stop ring');
  assert.equal(active.hasVisited, true, 'legend explains visited stop dot');
  assert.equal(active.hasPlace, true, 'legend explains plain white place dot');
  assert.equal(active.hasPerson, true, 'legend explains large person dot');
  assert.equal(active.hasCluster, true, 'legend explains numbered cluster disc');
  assert.equal(new Set(active.samples).size, active.samples.length, `duplicate samples in legend: ${active.samples.join(' | ')}`);
  // Panning away to empty ocean removes route arrows and estimated position from the legend.
  await page.evaluate(() => window.__be.map.jumpTo({ center: [-10, -25], zoom: 5 }));
  await page.waitForTimeout(400);
  const away = await page.evaluate(() => {
    const ley = document.querySelector('#leyenda');
    return ['.leyenda-flecha', '.leyenda-estimada', '.leyenda-persona', '.leyenda-parada', '.leyenda-visitado', '.leyenda-lugar', '.leyenda-grupo'].filter((s) => ley.querySelector(s));
  });
  assert.deepEqual(away, [], `signs stayed in legend over empty sea: ${away.join(', ')}`);
  // Without a journey (3000 a.e.c.), none of these journey/cluster/person rows appear.
  const quiet = await open(context, 't=-3000.0000');
  const absent = await quiet.evaluate(() => {
    const ley = document.querySelector('#leyenda');
    return ['.leyenda-flecha', '.leyenda-parada', '.leyenda-visitado', '.leyenda-persona', '.leyenda-grupo'].filter((s) => ley.querySelector(s));
  });
  assert.deepEqual(absent, [], `unexpected legend rows without a journey: ${absent.join(', ')}`);
  assert.deepEqual(page.pageErrors, []);
  await context.close();
});

test('I-01c/F-083b/F-088a: no event box for the same open event, folded for another card, phone strip shows title without prefix', async () => {
  const ctx = await browser.newContext({ deviceScaleFactor: 1, ...DESKTOP });
  const same = await open(ctx, 'sel=evento:destruccion-de-jerusalen-607');
  assert.equal(await same.evaluate(() => document.querySelector('#mientras').hidden), true, 'same event hides #mientras');
  const other = await open(ctx, 'sel=lugar:babilonia&t=-606.5');
  const otherState = await card(other);
  assert.equal(otherState.shown, true, '#mientras must be shown for babilonia at -606.5');
  assert.equal(otherState.expanded, 'false', 'another card keeps #mientras folded');
  await ctx.close();
  const pCtx = await browser.newContext({ deviceScaleFactor: 1, ...PHONE });
  const phone = await open(pCtx, 'sel=lugar:babilonia&t=-606.5');
  const strip = await phone.evaluate(() => {
    const el = document.querySelector('#tira-suceso');
    return { hidden: el.hidden, text: el.textContent.trim() };
  });
  assert.equal(strip.hidden, false, 'phone event strip must be visible for babilonia at -606.5');
  assert.doesNotMatch(strip.text, /^Suceso ·|^Mientras tanto ·/i, `strip has prefix: ${strip.text}`);
  await pCtx.close();
});

test('I-08b/F-169b: ticking a layer keeps focus, and Escape closes the legend and returns focus to its button without closing the card', async () => {
  const ctx = await browser.newContext({ deviceScaleFactor: 1, ...DESKTOP });
  const page = await open(ctx, 'sel=lugar:corinto&t=50.3000');
  if (await page.getAttribute('#leyenda .leyenda-cabecera', 'aria-expanded') !== 'true') await page.click('#leyenda .leyenda-cabecera');
  await page.click('#leyenda [data-leyenda-tab="capas"]');
  await page.waitForSelector('#capas-menu:not([hidden])');
  const cb = page.locator('#capas-menu input[name="capa"][value="viajes"]');
  await cb.focus();
  await page.keyboard.press('Space');
  const afterTick = await page.evaluate(() => ({
    focused: document.activeElement?.name === 'capa' && document.activeElement?.value === 'viajes',
    checked: document.activeElement?.checked,
    dotCab: getComputedStyle(document.querySelector('#leyenda .leyenda-cabecera .be-card__eyebrow'), '::after').content !== 'none',
    dotBtn: document.querySelector('#leyenda-boton')?.classList.contains('con-filtros'),
  }));
  assert.deepEqual(afterTick, { focused: true, checked: false, dotCab: true, dotBtn: true }, 'ticking a layer keeps keyboard focus and shows active-filter dot on legend button');
  await page.keyboard.press('Escape');
  const afterEsc = await page.evaluate(() => ({
    legendExpanded: document.querySelector('#leyenda .leyenda-cabecera')?.getAttribute('aria-expanded'),
    focusOnBtn: document.activeElement === document.querySelector('#leyenda .leyenda-cabecera'),
    cardStillOpen: window.BE.selTexto(window.BE.E.sel) === 'lugar:corinto',
  }));
  assert.deepEqual(afterEsc, { legendExpanded: 'false', focusOnBtn: true, cardStillOpen: true });
  // Escape with focus in #q (outside legend) must NOT close the legend.
  await page.click('#leyenda .leyenda-cabecera');
  await page.click('#leyenda [data-leyenda-tab="capas"]');
  await page.locator('#q').focus();
  await page.locator('#q').fill('Pab');
  await page.keyboard.press('Escape');
  assert.equal(await page.getAttribute('#leyenda .leyenda-cabecera', 'aria-expanded'), 'true', 'Escape in #q leaves legend open');
  // Arrow keys inside .leyenda-tabs switch tabs without moving the date.
  const t0 = await page.evaluate(() => window.BE.E.t);
  await page.locator('#leyenda [data-leyenda-tab="signos"]').click();
  await page.locator('#leyenda [data-leyenda-tab="signos"]').focus();
  await page.keyboard.press('ArrowRight');
  const afterArrow = await page.evaluate(() => ({
    tab: document.querySelector('#leyenda [data-leyenda-tab][aria-selected="true"]')?.dataset.leyendaTab,
    t: window.BE.E.t,
  }));
  assert.deepEqual(afterArrow, { tab: 'capas', t: t0 }, 'ArrowRight in legend tablist switches tab without moving date');
  await page.keyboard.press('Alt+ArrowLeft');
  assert.equal(await page.evaluate(() => document.querySelector('#leyenda [data-leyenda-tab][aria-selected="true"]')?.dataset.leyendaTab), 'capas', 'Alt+ArrowLeft must not switch legend tab');
  await ctx.close();
});

test('I-13b/I-19c/F-086: legend owns Signos/Capas/Nombres tabs with stable title, no floating capas/nombres buttons, and straight-line note on journeys', async () => {
  const ctx = await browser.newContext({ deviceScaleFactor: 1, ...DESKTOP });
  const page = await open(ctx, 'sel=viaje:viaje-de-jonas');
  if (await page.getAttribute('#leyenda .leyenda-cabecera', 'aria-expanded') !== 'true') await page.click('#leyenda .leyenda-cabecera');
  const info = await page.evaluate(() => ({
    title: document.querySelector('#leyenda .leyenda-cabecera .be-card__eyebrow')?.textContent?.trim(),
    tabs: [...document.querySelectorAll('#leyenda [data-leyenda-tab]')].map((b) => b.dataset.leyendaTab),
    oldButtons: document.querySelectorAll('#capas-boton, #nombres-boton').length,
    straightLine: document.querySelector('#leyenda')?.textContent?.includes('Línea recta: une dos paradas, no es el camino'),
  }));
  assert.equal(info.title, 'Leyenda');
  assert.deepEqual(info.tabs, ['signos', 'capas', 'nombres']);
  assert.equal(info.oldButtons, 0);
  assert.equal(info.straightLine, true, 'journey legend explains straight line');
  await ctx.close();
});

test('F-171a/F-172a/F-173c: arrows switch map mode without moving date, #app has no aria-checked, and zoom announces scale', async () => {
  const ctx = await browser.newContext({ deviceScaleFactor: 1, ...DESKTOP });
  const page = await open(ctx, 't=50.3000');
  await page.click('.maplibregl-ctrl-zoom-in');
  await page.waitForTimeout(500);
  await page.waitForFunction(() => !window.__be.map.isMoving(), null, { timeout: 10000 });
  const status = await page.evaluate(() => document.querySelector('#aviso')?.textContent?.trim() || '');
  assert.match(status, /\d+\s*(?:k?m)/i, `zoom announced scale in #aviso: "${status}"`);
  const tBefore = await page.evaluate(() => window.BE.E.t);
  await page.focus('.modos [data-mapa="antiguo"]');
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(200);
  const afterArrow = await page.evaluate(() => ({
    mapa: window.BE.E.mapa,
    t: window.BE.E.t,
    appChecked: document.querySelector('#app').hasAttribute('aria-checked'),
  }));
  assert.deepEqual(afterArrow, { mapa: 'actual', t: tBefore, appChecked: false });
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => document.querySelector('#app').hasAttribute('aria-checked')), false, '#app has no aria-checked in cortina');
  await ctx.close();
});

test('the scale after a zoom stands in the bottom corner of the map, clear of what lies on it, and the next notice is in its own place', async () => {
  for (const [width, height] of [[390, 844], [768, 1024], [1440, 900], [1920, 1080]]) {
    const ctx = await browser.newContext({ deviceScaleFactor: 1, viewport: { width, height }, ...(width === 390 ? { isMobile: true, hasTouch: true } : {}) });
    const page = await open(ctx, 't=30.3000&sel=lugar:nazaret');
    const place = () => page.evaluate(() => {
      const a = document.querySelector('#aviso').getBoundingClientRect(), map = document.querySelector('#mapa').getBoundingClientRect(), sheet = document.querySelector('#panel').getBoundingClientRect();
      const under = ['.maplibregl-ctrl-scale', '.maplibregl-ctrl-attrib', '.maplibregl-ctrl-top-right > *', '#leyenda', '.modos', '#panel', '#linea'].filter((q) => [...document.querySelectorAll(q)].some((e) => {
        const r = e.getBoundingClientRect();
        return e.checkVisibility() && r.width && r.left < a.right && r.right > a.left && r.top < a.bottom && r.bottom > a.top;
      }));
      return { middle: a.left + a.width / 2, top: a.top, right: map.right - a.right, foot: (innerWidth <= 760 ? sheet.top : map.bottom) - a.bottom, under };
    });
    const say = () => page.evaluate(() => BE.avisar('Marcador guardado'));
    await say();
    const before = await place();
    await page.click('.maplibregl-ctrl-zoom-in');
    await page.waitForFunction(() => /^\d+\s*k?m$/.test(document.querySelector('#aviso').textContent) && !document.querySelector('#aviso').hidden, null, { timeout: 10000 });
    const scale = await place();
    assert.deepEqual(scale.under, [], `${width}: the scale covers`);
    assert.ok(scale.right >= 0 && scale.right <= 16 && scale.foot > 0 && scale.foot <= 90, `${width}: not in the corner: ${JSON.stringify(scale)}`);
    await say();
    assert.deepEqual(await place(), before, `${width}: the next notice`);
    await ctx.close();
  }
});

test('phone: «Créditos» button matches dark map buttons (44 px, centered, not inverted)', async () => {
  const pCtx = await browser.newContext({ deviceScaleFactor: 1, ...PHONE });
  const p = await pCtx.newPage();
  await p.addInitScript(() => localStorage.setItem('biblical-atlas:pref:reunion', '1'));
  await p.route((u) => !u.href.startsWith(base) && !u.hostname.endsWith('unpkg.com'), (r) => r.abort());
  await p.goto(`${base}index.html#t=50.3000`, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => window.__be?.map?.loaded?.(), null, { timeout: 60000 });
  await p.waitForTimeout(400);
  const btn = await p.evaluate(() => {
    const el = document.querySelector('.maplibregl-ctrl-attrib-button');
    const cs = el && getComputedStyle(el);
    return { height: Math.round(el?.getBoundingClientRect().height || 0), filter: cs?.filter, bg: cs?.backgroundColor, display: cs?.display, label: el?.dataset.creditos || '' };
  });
  assert.ok(btn.height >= 44, `Créditos height ${btn.height} < 44`);
  assert.equal(btn.filter, 'none', 'Créditos is not inverted in dark mode');
  assert.notEqual(btn.bg, 'rgb(255, 255, 255)', `Créditos background is white in dark mode: ${btn.bg}`);
  assert.equal(btn.display, 'inline-flex', 'Créditos text is vertically centered');
  assert.equal(btn.label, 'Créditos', 'Créditos button text comes from BE.t via data-creditos');
  await pCtx.close();
});

test('phone: initial load on #t=50.3&v=40 shows no scale notice without a user zoom', async () => {
  const pCtx = await browser.newContext({ deviceScaleFactor: 1, ...PHONE });
  const p = await pCtx.newPage();
  await p.route((u) => !u.href.startsWith(base) && !u.hostname.endsWith('unpkg.com'), (r) => r.abort());
  await p.goto(`${base}index.html#t=50.3&v=40`, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => window.__be?.map?.loaded?.(), null, { timeout: 60000 });
  await p.waitForTimeout(600);
  const spurious = await p.evaluate(() => {
    const a = document.querySelector('#aviso');
    return !!a && !a.hidden && /\d+\s*k?m/i.test(a.textContent || '');
  });
  assert.equal(spurious, false, 'no scale notice shown on load without user zoom');
  await pCtx.close();
});

test('phone: long event strip clips cleanly at two lines inside .tira-suceso__txt', async () => {
  const pCtx = await browser.newContext({ deviceScaleFactor: 1, ...PHONE });
  const p = await open(pCtx, 'sel=lugar:babilonia&t=-606.5');
  const strip = await p.evaluate(() => {
    const el = document.querySelector('#tira-suceso'), txt = el?.querySelector('.tira-suceso__txt');
    if (!el || el.hidden || !txt) return { hidden: true };
    const lh = parseFloat(getComputedStyle(txt).lineHeight);
    return { hidden: false, h: txt.getBoundingClientRect().height, max2: lh * 2 + 2 };
  });
  assert.equal(strip.hidden, false, 'phone event strip must be visible for babilonia at t=-606.5');
  assert.ok(strip.h <= strip.max2, `strip text height ${strip.h} > 2 lines (${strip.max2})`);
  await pCtx.close();
});

test('desktop: open legend at year 50 stays narrow (<= 270 px), wraps long rows, and scrolls', async () => {
  const dCtx = await browser.newContext({ deviceScaleFactor: 1, ...DESKTOP });
  const d = await open(dCtx, 't=50.3000');
  if (await d.getAttribute('#leyenda .leyenda-cabecera', 'aria-expanded') !== 'true') await d.click('#leyenda .leyenda-cabecera');
  const ley = await d.evaluate(() => {
    const el = document.querySelector('#leyenda'), filas = el.querySelector('.leyenda-filas');
    const row = el.querySelector('.be-legend__row');
    return { width: Math.round(el.getBoundingClientRect().width), overflowY: getComputedStyle(filas).overflowY, wrap: getComputedStyle(row).whiteSpace };
  });
  assert.ok(ley.width <= 270, `legend width ${ley.width} > 270`);
  assert.equal(ley.overflowY, 'auto', 'legend rows scroll cleanly when tall');
  assert.equal(ley.wrap, 'normal', 'long legend rows wrap instead of clipping');
  await dCtx.close();
});

test('legend hides letters, regions, yearly repeat, and companion route when panned to empty sea, and keeps empty-date note date-based', async () => {
  const ctx = await browser.newContext({ deviceScaleFactor: 1, ...DESKTOP });
  // Letters & Timoteo route at year 50.8
  const p = await open(ctx, 'sel=persona:timoteo&t=50.8000');
  await p.evaluate(() => window.__be.map.jumpTo({ center: [-14, -30], zoom: 6 }));
  await p.waitForTimeout(400);
  const sea1 = await p.evaluate(() => {
    const ley = document.querySelector('#leyenda');
    return {
      letter: !!ley.querySelector('.be-legend__line--letter, .be-legend__line--pendiente'),
      timoteo: /Recorrido de Timoteo/i.test(ley.textContent || ''),
    };
  });
  assert.deepEqual(sea1, { letter: false, timoteo: false }, 'letters and Timoteo route disappear over empty sea');
  // Region shape (Galilea) disappears over empty sea
  const pReg = await open(ctx, 'sel=lugar:galilea');
  await pReg.evaluate(() => window.__be.map.jumpTo({ center: [-14, -30], zoom: 6 }));
  await pReg.waitForTimeout(400);
  assert.equal(await pReg.evaluate(() => !!document.querySelector('#leyenda .leyenda-forma')), false, 'region shape row disappears over empty sea');
  // Daniel at -560: panning to empty sea must NOT introduce «Ningún viaje cerca de esta fecha»
  const pDan = await open(ctx, 't=-560');
  await pDan.evaluate(() => window.__be.map.jumpTo({ center: [-14, -30], zoom: 6 }));
  await pDan.waitForTimeout(400);
  assert.equal(await pDan.evaluate(() => /Ningún viaje cerca de esta fecha/i.test(document.querySelector('#leyenda')?.textContent || '')), false, 'panning to sea does not add Ningún viaje cerca de esta fecha when a traveller is on that date');
  await ctx.close();
});

test('toggling Cartas off then on at t=50.8 does not show false «No hay ninguna a la vista»', async () => {
  const ctx = await browser.newContext({ deviceScaleFactor: 1, ...DESKTOP });
  const p = await open(ctx, 't=50.8000');
  if (await p.getAttribute('#leyenda .leyenda-cabecera', 'aria-expanded') !== 'true') await p.click('#leyenda .leyenda-cabecera');
  await p.click('#leyenda [data-leyenda-tab="capas"]');
  await p.waitForSelector('#capas-menu:not([hidden])');
  const cb = p.locator('#capas-menu input[name="capa"][value="cartas"]');
  await cb.click(); // off
  await p.waitForTimeout(250);
  await cb.click(); // on again
  await p.waitForTimeout(300);
  const res = await p.evaluate(() => ({
    marks: document.querySelectorAll('.pildora-carta').length,
    msg: document.querySelector('#aviso')?.textContent?.trim() || '',
  }));
  assert.ok(res.marks > 0, `expected letters on map at t=50.8, got ${res.marks}`);
  assert.doesNotMatch(res.msg, /No hay ninguna a la vista/i, `false empty-layer notice: "${res.msg}"`);
  await ctx.close();
});

test('phone: the legend counts again when the text of the card makes the sheet taller or shorter', async () => {
  // The sheet covers part of the map, and it is as tall as its card: a card whose texts come late, or fail, changes it.
  const context = await browser.newContext({ deviceScaleFactor: 1, ...PHONE });
  const page = await open(context, 'sel=persona:pablo');
  const words = () => page.evaluate(() => document.querySelector('#leyenda .leyenda-cuerpo').textContent);
  const card = (short) => page.evaluate((s) => { for (const x of document.querySelector('#panel-cuerpo').children) x.style.display = s ? 'none' : ''; return document.querySelector('#panel').offsetHeight; }, short);
  /** The legend painted now, with the sheet as it is: the map asks for it when it stops. */
  const painted = async () => {
    await page.evaluate(() => new Promise((ok) => {
      window.__be.map.fire('moveend');
      const rest = () => (window.BE.sucio.etiquetas ? requestAnimationFrame(rest) : ok());
      requestAnimationFrame(rest);
    }));
    return words();
  };
  const low = await card(true), high = await card(false);
  // Pablo in the strip that only the taller sheet covers.
  await page.evaluate((cover) => {
    const map = window.__be.map, at = map.project(window.BE.dondeEsta(window.BE.E.t).pos);
    map.panBy([0, at.y - (map.getContainer().clientHeight - cover)], { duration: 0 });
  }, (low + high) / 2 + 12);
  await card(true);
  const short = await painted();
  await card(false);
  const tall = await painted();
  assert.ok(high > low + 100, `the sheet went from ${low} to ${high} px: this test proves nothing`);
  assert.notEqual(short, tall, 'both sheets leave the same signs in sight: this test proves nothing');
  await card(true);
  await page.waitForFunction((t) => document.querySelector('#leyenda .leyenda-cuerpo').textContent === t, short)
    .catch(async () => assert.equal(await words(), short, 'the legend still counts with the sheet of before'));
  assert.deepEqual(page.pageErrors, []);
  await context.close();
});

test('legend and «Ahora mismo» close each other in both orders', async () => {
  const ctx = await browser.newContext({ deviceScaleFactor: 1, ...DESKTOP });
  const p = await open(ctx, 't=50.3000');
  // 1. Open legend, then open «Ahora mismo» -> legend folds.
  if (await p.getAttribute('#leyenda .leyenda-cabecera', 'aria-expanded') !== 'true') await p.click('#leyenda .leyenda-cabecera');
  await p.click('#ahora-boton');
  await p.waitForTimeout(200);
  const s1 = await p.evaluate(() => ({ ley: document.querySelector('#leyenda .leyenda-cabecera')?.getAttribute('aria-expanded'), ahoraOpen: !document.querySelector('#vista-ahora')?.hidden }));
  assert.deepEqual(s1, { ley: 'false', ahoraOpen: true }, 'opening Ahora mismo closes legend');
  // Moving the date while «Ahora mismo» is open (without saved legend preference) must not auto-unfold the legend.
  await p.evaluate(() => { sessionStorage.removeItem('biblical-atlas:leyenda'); window.__be.setT(31.5); });
  await p.waitForTimeout(300);
  assert.equal(await p.getAttribute('#leyenda .leyenda-cabecera', 'aria-expanded'), 'false', 'legend stays folded beside Ahora mismo on date change');
  // 2. Now open legend while «Ahora mismo» is open -> «Ahora mismo» closes.
  await p.click('#leyenda .leyenda-cabecera');
  await p.waitForTimeout(200);
  const s2 = await p.evaluate(() => ({ ley: document.querySelector('#leyenda .leyenda-cabecera')?.getAttribute('aria-expanded'), ahoraOpen: !document.querySelector('#vista-ahora')?.hidden }));
  assert.deepEqual(s2, { ley: 'true', ahoraOpen: false }, 'opening legend closes Ahora mismo');
  await ctx.close();
});

test('another tab of the legend asks for the names of the map again, because it covers another part of it', async () => {
  const ctx = await browser.newContext({ deviceScaleFactor: 1, ...DESKTOP });
  const page = await open(ctx, 't=50.3&v=40');
  assert.deepEqual(await page.evaluate(() => ['capas', 'nombres', 'signos'].map((tab) => {
    window.BE.sucio.etiquetas = false;
    document.querySelector(`#leyenda [data-leyenda-tab="${tab}"]`).click();
    return window.BE.sucio.etiquetas;
  })), [true, true, true]);
  await ctx.close();
});

// On a phone the sheet of the chapter covers the edge of the legend that moves: the wide page is the one that flickered.
test('1440: the legend and the numbered disc that only its last row covers do not take turns when the map is still', async () => {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...DESKTOP });
  const page = await context.newPage();
  await page.route((u) => !u.href.startsWith(base), (r) => r.abort());
  await page.goto(`${base}index.html#leer=hch-16`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__be?.map && document.querySelector('.marca-num') && document.querySelector('#leyenda .leyenda-cabecera'), null, { timeout: 60000 });
  const seen = await page.evaluate(async () => {
    const frames = async (n) => { while (n--) await new Promise((ok) => requestAnimationFrame(ok)); };
    const map = window.BE.mapa.gl, legend = document.querySelector('#leyenda');
    const disc = () => [...document.querySelectorAll('.marca-num')].find((x) => x.title.includes('Samotracia'));   // the chapter may draw its discs again
    if (legend.querySelector('.leyenda-cabecera').getAttribute('aria-expanded') !== 'true') legend.querySelector('.leyenda-cabecera').click();
    /** Until the map stands still, with the names and the legend of the place where it stopped. */
    const still = async () => { for (let quiet = 0, n = 0; quiet < 12 && n < 400; n++) { await frames(1); quiet = map.isMoving() ? 0 : quiet + 1; } };
    await still();   // the chapter frames its places when it opens
    map.jumpTo({ zoom: 11 });
    await still();
    /** The disc with its lower edge at `y`, over the right half of the legend, whose upper edge moves with the rows. */
    const put = async (y) => {
      const d = disc().getBoundingClientRect(), l = legend.getBoundingClientRect();
      map.panBy([d.left + d.width / 2 - l.left - l.width * 0.6, d.bottom - y], { duration: 0 });
      await still();
    };
    for (let i = 0; i < 3; i++) await put(legend.getBoundingClientRect().top - 12);
    const start = legend.getBoundingClientRect().top, look = () => `${disc().classList.contains('sin-etiqueta') ? 'hidden' : 'drawn'}, ${legend.querySelector('.leyenda-pasaje') ? 'row' : 'no row'}`;
    const at = () => [disc(), legend].map((x) => { const r = x.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round).join(); }).join(' | ');
    const out = [['beside', look()]], where = [at()];
    for (const inside of [6, 14, 22]) {
      await put(start + inside);
      const views = [];
      for (let i = 0; i < 8; i++) { await frames(1); views.push(look()); }
      out.push([inside, [...new Set(views)].join(' / ')]);
      where.push(at());
    }
    return { out, where };
  });
  assert.deepEqual(seen.out, [['beside', 'drawn, row'], [6, 'hidden, row'], [14, 'hidden, row'], [22, 'hidden, row']], `disc | legend: ${seen.where.join(' ; ')}`);
  await context.close();
});

test('a chapter explains its numbered discs in the legend while they are on the map, and nothing else does', async () => {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...DESKTOP });
  const page = await open(context, 'leer=eze-7-8');
  const row = () => page.evaluate(() => { const r = document.querySelector('#leyenda .leyenda-pasaje')?.closest('.be-legend__row'); return r ? r.textContent.trim() : null; });
  const discs = () => page.evaluate(() => document.querySelectorAll('.marca-num').length);
  await page.waitForFunction(() => document.querySelector('#leyenda .leyenda-pasaje'));
  assert.ok(await discs() > 0);
  assert.match(await row(), /^1\s*Pasaje, con su número en la lista$/);
  await page.evaluate(() => window.BE.mapa.gl.jumpTo({ center: [-60, 10], zoom: 6 }));
  await page.waitForFunction(() => !document.querySelector('#leyenda .leyenda-pasaje'));
  await page.evaluate(() => { location.hash = 'sel=recorrido:pedro&paso=2'; });
  await page.waitForFunction(() => !document.querySelector('#follow').hidden && document.querySelector('.marca-num'));
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  assert.equal(await row(), null, 'the numbers of a guided story are not passages');
  assert.deepEqual(page.pageErrors, []);
  await context.close();
});

test('the small line over the event says with an ellipsis that it is cut', async () => {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...DESKTOP });
  const page = await open(context, 'sel=lugar:ofir&t=-1036.5');
  await page.waitForFunction(() => document.querySelector('#mientras')?.checkVisibility());
  const cut = await page.evaluate(() => {
    const el = document.querySelector('#mientras .be-card__eyebrow'), s = getComputedStyle(el);
    el.textContent = 'Mientras tanto · Antioquía de Siria y sus alrededores del norte';
    return { cut: el.scrollWidth > el.clientWidth, display: s.display, ellipsis: s.textOverflow, wrap: s.whiteSpace };
  });
  // «text-overflow» does nothing in a flex box: the text of one was cut in mid-word.
  assert.deepEqual(cut, { cut: true, display: 'block', ellipsis: 'ellipsis', wrap: 'nowrap' });
  await context.close();
});

/** The pictures of a PDF as wide as the canvas of the map: how many different bytes each has. An empty one has one or two. */
function printed(pdf, { width, height }) {
  const out = [], s = pdf.toString('latin1');
  for (const m of s.matchAll(/<<((?:(?!>>\s*stream)[\s\S])*?)>>\s*stream\r?\n/g)) {
    if (!m[1].includes(`/Width ${width}`) || !m[1].includes(`/Height ${height}`) || !m[1].includes('ICCBased') && !m[1].includes('DeviceRGB') && !/ColorSpace \d+ 0 R/.test(m[1])) continue;
    const from = m.index + m[0].length;
    out.push(new Set(zlib.inflateSync(pdf.subarray(from, from + +/\/Length (\d+)/.exec(m[1])[1]))).size);
  }
  return out;
}
test('the print of the browser has the relief of the map, also a second time in another view, and leaves nothing behind (NEW-08)', async () => {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...DESKTOP });
  const page = await open(context, 'sel=persona:nehemias&mapa=antiguo');
  await page.waitForFunction(() => window.BE.mapa.gl?.loaded());
  await page.evaluate(() => {
    window.copies = [];
    addEventListener('beforeprint', () => {
      const c = document.querySelector('.maplibregl-canvas + canvas'), px = c && c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let sum = 0; const colours = new Set();
      for (let i = 0; px && i < px.length; i += 4) { sum = (sum * 31 + px[i]) % 1000003; colours.add(px[i] << 16 | px[i + 1] << 8 | px[i + 2]); }
      window.copies.push({ colours: colours.size, sum });
    });
  });
  const print = async () => {
    const size = await page.evaluate(() => { const c = window.BE.mapa.gl.getCanvas(); return { width: c.width, height: c.height }; });
    const pictures = printed(await page.pdf({ format: 'A4', printBackground: true }), size);
    assert.ok(Math.max(0, ...pictures) > 50, `the map on the paper: ${pictures}`);
    assert.equal(await page.evaluate(() => document.querySelectorAll('.maplibregl-canvas').length), 1, 'the copy stays on the screen');
  };
  await print();
  await page.evaluate(() => window.BE.mapa.gl.jumpTo({ center: [12.5, 41.9], zoom: 6 }));
  await page.waitForFunction(() => window.BE.mapa.gl.loaded());
  await print();
  const [a, b] = await page.evaluate(() => window.copies);
  assert.ok(a.colours > 500 && b.colours > 500, JSON.stringify([a, b]));   // with a graphics card the canvas itself prints empty, so the copy has to hold it
  assert.notEqual(a.sum, b.sum, 'the second print has the first view');
  assert.deepEqual(page.pageErrors, []);
  await context.close();
});
