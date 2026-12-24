// The small things nobody used are gone (I-18), what they did by default stays, and the links from before still open.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixtureData } from './fixture-data.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DESKTOP = { viewport: { width: 1440, height: 900 } }, PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp' };
let browser, server, base, tmp;
before(async () => {
  tmp = fixtureData(ROOT);
  server = http.createServer((req, res) => {
    const rel = new URL(req.url, 'http://x').pathname.slice(1) || 'index.html';
    fs.readFile(path.join(/^data(\.[a-z]+)?\.json$|^data\.js$/.test(rel) ? tmp : path.join(ROOT, 'site'), rel), (err, body) => {
      if (err) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'content-type': TYPES[path.extname(rel)] || 'application/octet-stream' }).end(body);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}/`;
  const load = process.env.PLAYWRIGHT_MODULE_DIR ? createRequire(path.join(path.resolve(process.env.PLAYWRIGHT_MODULE_DIR), 'index.js')) : createRequire(import.meta.url);
  browser = await load('playwright-core').chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined });
});
after(async () => { await browser?.close(); server?.close(); if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); });

async function open(screen, hash) {
  const page = await (await browser.newContext(screen)).newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.route((u) => !u.href.startsWith(base), (r) => r.abort());
  await page.goto(`${base}#${hash}`);
  await page.waitForFunction(() => window.BE?.D && window.__be?.map?.isStyleLoaded() && window.BE.chunks.loaded.length, null, { timeout: 30000 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return page;
}
const close = async (page) => { assert.deepEqual(page.errors, []); await page.context().close(); };
/** Letters drawn on the map now, by the same rule as the map. */
const letters = (page) => page.evaluate(() => window.BE.D.cartas.filter((c) => window.BE.cartaEnMapa(c, window.BE.E.t)).length);

test('the line, the map, the layers and the reading keep only what was used, on a phone and on a desktop', async () => {
  for (const screen of [DESKTOP, PHONE]) {
    const page = await open(screen, 't=33.2&v=8&sel=lugar:jerusalen');
    assert.equal(await page.locator('#situacion, #minimapa, #linea-estado, .densidad').count(), 0);
    if (screen === PHONE) await page.locator('#linea-fecha').tap();   // folded, the line shows only play, its dots and the date
    // The scale bar and the clock with «Ahora mismo» stay.
    assert.equal(await page.locator('.maplibregl-ctrl-scale').count(), 1);
    assert.equal(await page.locator('#ahora-boton').isVisible(), true);
    // Every control of the bar lies inside it.
    const out = await page.evaluate(() => { const b = document.querySelector('.linea-barra').getBoundingClientRect(); return [...document.querySelectorAll('.linea-barra button, .linea-barra select')].filter((x) => x.checkVisibility()).filter((x) => { const r = x.getBoundingClientRect(); return r.left < b.left - 1 || r.right > b.right + 1; }).length; });
    assert.equal(out, 0);
    await page.evaluate(() => document.querySelector('#linea-menu-boton').click());
    assert.equal(await page.locator('#linea-menu input').count(), 0);
    assert.match(await page.locator('#linea-menu').innerText(), /Repetir en bucle/);
    const layers = await page.evaluate(() => [...document.querySelectorAll('#capas-menu input')].map((x) => `${x.name}:${x.value}`));
    assert.deepEqual(layers.filter((x) => x.startsWith('capa:')), ['capa:viajes', 'capa:cartas', 'capa:hallazgos', 'capa:pendientes']);
    assert.ok(!layers.some((x) => x.startsWith('cartas:')), layers.join(' '));
    await page.evaluate(() => { location.hash = 'leer=hch-16'; });
    await page.locator('#vista-lectura [data-lectura-pasaje]').first().waitFor();
    assert.equal(await page.locator('[data-lectura-sigue]').count(), 0);
    assert.equal(await page.locator('[data-lectura-foco]').count(), 1);
    // The map follows the passage that is pressed.
    const at = () => page.evaluate(() => window.BE.selTexto(window.BE.E.sel)), before = await at();
    await page.locator('#vista-lectura [data-lectura-pasaje]').nth(3).evaluate((b) => b.click());
    await page.waitForFunction((x) => window.BE.selTexto(window.BE.E.sel) !== x, before);
    await close(page);
  }
});

test('«Cartas» is on or off; a link with all the letters shows them all, and the box takes it back to those near the date', async () => {
  const near = await open(DESKTOP, 't=50.3&v=40'), few = await letters(near), total = await near.evaluate(() => window.BE.D.cartas.length);
  assert.ok(few < total);
  await close(near);
  for (const old of ['todas', 'hasta', 'personas']) {
    const page = await open(DESKTOP, `t=50.3&v=40&cartas=${old}`);
    assert.equal(await letters(page), total, old);
    assert.match(await page.evaluate(() => window.BE.textoHash()), /cartas=todas/);
    const box = () => page.locator('#capas-menu input[value="cartas"]').evaluate((b) => b.click());
    await box(); assert.equal(await letters(page), 0);
    await box(); assert.equal(await letters(page), few);
    assert.doesNotMatch(await page.evaluate(() => window.BE.textoHash()), /cartas=/);
    await close(page);
  }
});

test('the speed follows the scale: faster stays faster on every scale, the other sign undoes it, and a link keeps its speed', async () => {
  const page = await open(DESKTOP, 't=50.3&v=40');
  const speed = () => page.evaluate(() => window.BE.textoVelocidad()), hash = () => page.evaluate(() => window.BE.textoHash());
  const scale = async (n) => { await page.locator(`.linea-barra [data-zoom="${n}"]`).click(); await page.waitForTimeout(100); };
  const press = async (d) => { await page.locator('#linea-menu-boton').click(); await page.locator(`#linea-menu [data-vel="${d}"]`).click(); await page.keyboard.press('Escape'); };
  const normal = {};
  for (const n of [0.12, 8, 40]) { await scale(n); normal[n] = await speed(); }
  await press(1);
  const fast = await speed();
  assert.notEqual(fast, normal[40]);
  assert.match(await hash(), /vel=/);
  await scale(0.12);
  assert.ok(await page.evaluate(() => window.BE.velocidad() < 1 / 100), `at days the line runs at ${await speed()}`);
  assert.notEqual(await speed(), normal[0.12]);
  await press(-1);
  assert.equal(await speed(), normal[0.12]);
  assert.doesNotMatch(await hash(), /vel=/);
  await close(page);
  const link = await open(DESKTOP, 't=29.8&v=8&vel=6-meses');
  assert.equal(await link.evaluate(() => window.BE.textoVelocidad()), '6 meses por segundo');
  assert.match(await link.evaluate(() => window.BE.textoHash()), /vel=6-meses/);
  await close(link);
});
