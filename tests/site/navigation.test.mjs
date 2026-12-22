// Finding your way: what the search box, the reading mode, the tours, the connection boxes, the landing page and the
// address do with what a reader types, taps or shares. In a real headless browser, one page per case, several at once.
//
// Run from the root of the repository, one browser at a time:
//   node --test --test-concurrency=1 tests/site/navigation.test.mjs
// Needs playwright-core with a Chromium (importable, or PLAYWRIGHT_CORE=<path to playwright-core>). It uses
// site/data.json when it exists, BE_DATA_FILE=<data.json> when given, or builds the data into a temporary directory
// with python3 scripts/build.py. BE_SITE_DIR=<dir> tests another copy of the site. Hosts other than the local server
// are blocked, so MapLibre does not load: nothing here measures the drawing of the map.
import { test, describe, before, after } from 'node:test';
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
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const START = 't=30.0000';   // a view with a date and nothing chosen: the map, without the landing page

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
// slow.detail: how long data.detail.json waits, for the case where the details arrive while someone is choosing.
const slow = { detail: 0 };
function serve(dir, dataFile) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x'), rel = decodeURIComponent(url.pathname);
    const chunk = /^\/data\.[a-z]+\.json$/.test(rel) ? path.join(path.dirname(dataFile), rel) : null;
    const file = rel === '/data.json' ? dataFile : chunk || path.join(dir, rel.endsWith('/') ? `${rel}index.html` : rel);
    if (!file.startsWith(dir) && file !== dataFile && file !== chunk) { res.writeHead(404); res.end(); return; }
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
    const send = () => { res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }); res.end(fs.readFileSync(file)); };
    if (rel === '/data.detail.json' && slow.detail) setTimeout(send, slow.detail); else send();
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

let browser, server, base, tmp;
before(async () => {
  let data = process.env.BE_DATA_FILE ? path.resolve(process.env.BE_DATA_FILE) : path.join(SITE_DIR, 'data.json');
  if (!fs.existsSync(data)) {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'be-navigation-'));
    execFileSync('python3', [path.join(ROOT, 'scripts/build.py'), '--out', tmp], { cwd: ROOT, stdio: 'pipe' });
    data = path.join(tmp, 'data.json');
  }
  server = await serve(SITE_DIR, data);
  base = `http://127.0.0.1:${server.address().port}/`;
  const chromium = loadChromium();
  try { browser = await chromium.launch({ headless: true }); }
  catch { browser = await chromium.launch({ headless: true, channel: 'chrome' }); }
});
after(async () => { await browser?.close(); server?.close(); if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); });

const frames = (page) => page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
/** Runs `body` with a page of its own and checks that no script failed in it. */
async function on(screen, hash, body, { detail = true } = {}) {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...screen });
  context.setDefaultTimeout(8000);
  await context.addInitScript(() => {
    window.__copied = [];
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s) => { window.__copied.push(s); } } });
  });
  try {
    const page = await context.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route((url) => !url.href.startsWith(base), (r) => r.abort());
    await page.goto(`${base}index.html#${hash}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction((d) => window.BE?.D && window.__be && window.BE.LIBROS?.some((l) => l.slug === 'marcos') && (!d || window.BE.chunks.ready()), detail, { timeout: 30000 });
    await frames(page);
    await body(page);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
}
const view = (page) => page.evaluate(() => {
  const { BE } = window, r = document.getElementById('vista-lectura'), p = new URLSearchParams(BE.textoHash());
  return { sel: BE.E.sel ? BE.selTexto(BE.E.sel) : null, t: BE.E.t, reading: r.hidden ? null : r.querySelector('.lectura-titulo')?.textContent, leer: p.get('leer'),
    v: BE.E.vista[1] - BE.E.vista[0], noDate: BE.E.sinFecha, day: (() => { const h = BE.diaHebreo(BE.E.t); return `${h.dia} ${h.mes.id} ${BE.fmtAnio(Math.floor(BE.E.t))}`; })() };
});
const type = async (page, text) => { await page.locator('#q').fill(text); await page.locator('#resultados').waitFor(); };
const titles = (page) => page.evaluate(() => [...document.querySelectorAll('#resultados .be-result')].map((r) => r.querySelector('.be-result__title').textContent.trim()));
/** Types and presses Enter: what the first result does. */
const go = async (page, text) => { await type(page, text); await page.keyboard.press('Enter'); await frames(page); return view(page); };

describe('navigation', { concurrency: 4 }, () => {
  test('on touch, a tap on a result chooses it and nothing under the list gets the click', () => on(PHONE, START, async (page) => {
    await page.evaluate(() => { window.__clicks = []; document.addEventListener('click', (e) => window.__clicks.push(!!e.target.closest?.('#resultados')), true); });
    await type(page, 'Babilonia');
    const row = page.locator('#resultados [data-i]').nth(2), box = await row.boundingBox();
    const wanted = await row.locator('.be-result__title').textContent();
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForFunction(() => window.__clicks.length);
    await frames(page);
    assert.deepEqual(await page.evaluate(() => window.__clicks), [true], 'the click of the tap fell on what the list covered');
    assert.equal(await page.evaluate(() => document.getElementById('q').value), wanted.trim());
    assert.equal(await page.locator('#resultados').isHidden(), true, 'the list stayed open');
  }));

  test('a tour told day by day opens at day scale, and each stop shows the day of its event', () => on(DESKTOP, 'sel=recorrido:la-ultima-semana&paso=1', async (page) => {
    let v = await view(page);
    assert.match(v.day, /^8 nisan 33/);
    assert.ok(v.v < 0.35, `the line spans ${v.v} years: the bar cannot say the day`);
    await page.evaluate(() => window.BE.recorridos.irA(11));
    await frames(page);
    v = await view(page);
    assert.match(v.day, /^14 nisan 33/, 'the death of Jesus is not on 14 Nisan');
    // Another tour, which is not told by days, gets the scale back.
    const wide = await page.evaluate(() => { window.BE.seleccionar({ tipo: 'recorrido', id: 'pedro' }); return new Promise((ok) => setTimeout(() => ok(window.BE.E.vista[1] - window.BE.E.vista[0]), 200)); });
    assert.ok(wide > 1, `the next tour kept the day scale (${wide})`);
  }));
  test('a shared link of a tour keeps the scale it was shared with', () => on(DESKTOP, 't=33.2322&v=10&sel=recorrido:la-ultima-semana&paso=1', async (page) => {
    assert.ok(Math.abs((await view(page)).v - 10) < 0.01);
  }));

  test('the connection boxes take a name as the search ranks it', () => on(DESKTOP, `${START}&conexion=~`, async (page) => {
    for (const [name, sel] of [['Jesús', 'persona:jesus'], ['Pedro', 'persona:pedro'], ['Pablo', 'persona:pablo'], ['Corin', 'lugar:corinto']]) {
      await page.evaluate(() => window.BE.conexion.abrir(null, null));
      await page.locator('#conexion-a').fill(name);
      await page.keyboard.press('Enter');
      await frames(page);
      assert.equal(await page.evaluate(() => window.BE.textoHash().match(/conexion=([^&]*)/)[1]), `${sel}~`, `«${name}» was refused or read as another`);
    }
  }));
  test('the whole chain between two people is in sight at 1440 px', () => on(DESKTOP, `${START}&conexion=persona:rut~persona:jesus`, async (page) => {
    await page.locator('.cadena-nodo').first().waitFor();
    const r = await page.evaluate(() => { const c = document.querySelector('.cadena').getBoundingClientRect(); return [...document.querySelectorAll('.cadena-nodo')].map((n) => { const b = n.getBoundingClientRect(); return b.left >= c.left - 1 && b.right <= c.right + 1; }); });
    assert.ok(r.length >= 3 && r.every(Boolean), `a name is cut off: ${r}`);
  }));

  test('the Estudio menu lists the tours, and it fits a small phone', () => on({ ...PHONE, viewport: { width: 360, height: 640 } }, START, async (page) => {
    await page.locator('#estudio-boton').click();
    const items = page.locator('#estudio-menu [data-menu^="recorrido:"]');
    assert.equal(await items.count(), await page.evaluate(() => window.BE.D.recorridos.length));
    const box = await page.locator('#estudio-menu').boundingBox();
    assert.ok(box.y >= 0 && box.y + box.height <= 640, `the menu leaves the screen: ${JSON.stringify(box)}`);
    await page.locator('#estudio-menu [data-menu="recorrido:pedro"]').click();
    await frames(page);
    assert.equal((await view(page)).sel, 'recorrido:pedro');
  }));
  test('on touch, the presentation has a button to leave it and no hint about keys', () => on(PHONE, START, async (page) => {
    const exit = page.locator('.presentar-salir');
    assert.equal(await exit.isVisible(), false);
    await page.locator('#estudio-boton').click();
    await page.locator('#estudio-menu [data-menu="presentar"]').click();
    await exit.waitFor();
    assert.doesNotMatch(await page.locator('#aviso').textContent(), /Esc/);
    assert.equal(await exit.textContent(), 'Salir');
    await exit.click();
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('be-presentando')), false);
    assert.equal(await exit.isVisible(), false);
  }));
  test('searching «recorridos» finds every tour', () => on(DESKTOP, START, async (page) => {
    const all = await page.evaluate(() => window.BE.D.recorridos.map((r) => r.titulo));
    for (const q of ['recorridos', 'Recorridos guiados']) { await type(page, q); assert.deepEqual((await titles(page)).slice(0, all.length).sort(), [...all].sort(), q); }
  }));

  test('the reading closes when the chosen result is not a book or a chapter', () => on(PHONE, `${START}&leer=hch-1`, async (page) => {
    let v = await go(page, 'Pedro');
    assert.equal(v.sel, 'persona:pedro');
    assert.deepEqual([v.reading, v.leer], [null, null]);
    await page.evaluate(() => window.BE.lectura.abrir('hch-1'));
    v = await go(page, '607 a.e.c.');
    assert.equal(Math.floor(v.t), -606);
    assert.deepEqual([v.reading, v.leer], [null, null], 'a year left the reading open');
  }));
  test('with a chapter open in the reading, its card is not repeated beside it, and comes back on closing', () => on(DESKTOP, 'leer=hch-16', async (page) => {
    const card = () => page.evaluate(() => { const p = document.getElementById('panel-cuerpo'); return { title: [...p.querySelectorAll('.be-card__title')].some((x) => x.textContent === 'Hechos 16'), cite: !!p.querySelector('[data-citar]') }; });
    assert.deepEqual(await card(), { title: false, cite: true });
    await page.locator('[data-lectura-cerrar]').click();
    await frames(page);
    assert.deepEqual(await card(), { title: true, cite: true });
  }));

  test('a chapter that tells no event says so, and E.sinFecha says its date is not its own', () => on(DESKTOP, 'sel=pasaje:pr-5', async (page) => {
    const text = () => page.evaluate(() => document.getElementById('panel-cuerpo').innerText);
    assert.match(await text(), /Este capítulo no cuenta ningún suceso con lugar o fecha\./);
    assert.doesNotMatch(await text(), /Todavía no hay datos|queda resaltado/);
    assert.equal((await view(page)).noDate, true);
    await page.evaluate(() => window.BE.setT(-900));
    assert.equal((await view(page)).noDate, false, 'a date chosen by the reader is theirs');
    await page.evaluate(() => window.BE.seleccionar({ tipo: 'pasaje', id: 'sl-23' }));
    assert.equal((await view(page)).noDate, true);
    await page.evaluate(() => window.BE.seleccionar({ tipo: 'pasaje', id: 'hch-16' }));
    assert.equal((await view(page)).noDate, false);
    await page.evaluate(() => window.BE.lectura.abrir('pr-5'));
    assert.match(await page.locator('#vista-lectura').innerText(), /Este capítulo no cuenta ningún suceso con lugar o fecha\./);
    await page.evaluate(() => window.BE.limpiarSeleccion());
    assert.equal((await view(page)).noDate, false);
  }));

  test('Hebrew dates and years land where they say, and what does not exist is not offered', () => on(DESKTOP, START, async (page) => {
    await type(page, '30 iyar 33');
    const first = (await titles(page))[0];
    assert.match(first, /^Ir a iyar de 33 e\.c\.$/i, `a 30th of a month of 29 days is offered: ${first}`);
    assert.match((await go(page, '30 iyar 33')).day, / iyar 33 e\.c\.$/);
    assert.equal((await go(page, '29 iyar 33')).day, '29 iyar 33 e.c.');
    assert.equal((await go(page, '25 tebet 1 a.e.c.')).day, '25 tebet 1 a.e.c.');
    assert.equal((await go(page, '14 nisan 33')).day, '14 nisan 33 e.c.');
    for (const q of ['4027', '4027 a.e.c.', 'Babilonia en 4027']) {
      await type(page, q);
      assert.deepEqual((await titles(page)).filter((x) => /4027|4028/.test(x)), [], q);
    }
    assert.match(await page.locator('#resultados').innerText(), /La línea de tiempo va de 4026 a\.e\.c\. a 100 e\.c\./);
    assert.equal(Math.floor((await go(page, '4026')).t), -4025);
  }));

  test('without a colon, numbers are chapters; several in a row are one reading', () => on(DESKTOP, START, async (page) => {
    for (const [q, title, leer] of [['Eze 7, 8', 'Ezequiel 7-8', 'eze-7-8'], ['Eze 7-8', 'Ezequiel 7-8', 'eze-7-8'], ['Eze 7 y 8', 'Ezequiel 7-8', 'eze-7-8'], ['Mat 26-28', 'Mateo 26-28', 'mt-26-28'], ['Hch 16', 'Hechos 16', 'hch-16']]) {
      const v = await go(page, q);
      assert.deepEqual([v.reading, v.leer], [title, leer], q);
    }
    await type(page, 'Eze 7, 9');
    assert.deepEqual((await titles(page)).slice(0, 2), ['Ezequiel 7', 'Ezequiel 9']);
    await type(page, 'Hch 16:12');
    assert.equal((await titles(page))[0], 'Hechos 16:12');
    await type(page, 'Eze 47-49');
    assert.deepEqual(await titles(page), [], 'Ezequiel has 48 chapters');
  }));
  test('a Bible link of jw.org or wol.jw.org opens its passage', () => on(DESKTOP, START, async (page) => {
    for (const [link, title, leer] of [
      ['https://wol.jw.org/es/wol/b/r4/lp-s/nwtsty/26/8', 'Ezequiel 8', 'eze-8'],
      ['https://wol.jw.org/es/wol/b/r4/lp-s/nwtsty/26/8#study=discover&v=26:8:3', 'Ezequiel 8:3', 'eze-8'],
      ['https://www.jw.org/finder?wtlocale=S&pub=nwtsty&bible=26008001&srcid=share', 'Ezequiel 8:1', 'eze-8'],
      ['https://www.jw.org/es/biblioteca/biblia/biblia-estudio/libros/ezequiel/8/#v26008001', 'Ezequiel 8:1', 'eze-8'],
      ['https://www.jw.org/es/biblioteca/biblia/biblia-estudio/libros/ezequiel/8/#v26008001-v26008004', 'Ezequiel 8:1-4', 'eze-8'],
      ['https://www.jw.org/es/biblioteca/biblia/biblia-estudio/libros/G%C3%A9nesis/12/', 'Génesis 12', 'ge-12'],
    ]) {
      await type(page, link);
      assert.equal((await titles(page))[0], title, link);
      await page.keyboard.press('Enter');
      await frames(page);
      assert.equal((await view(page)).leer, leer, link);
    }
    for (const no of ['https://example.org/finder?bible=26008001', 'https://www.jw.org/finder?bible=99008001']) { await type(page, no); assert.deepEqual(await titles(page), [], no); }
  }));
  test('BE.lectura.abrirTramo opens a range that the address keeps', () => on(DESKTOP, 'leer=eze-7-8', async (page) => {
    assert.equal((await view(page)).reading, 'Ezequiel 7-8', 'the address does not open the range');
    const r = await page.evaluate(() => {
      const { lectura } = window.BE, v = document.getElementById('vista-lectura');
      const ok = lectura.abrirTramo('Hechos', 27, 28), links = [...v.querySelectorAll('[data-lectura-wol]')].map((a) => a.dataset.lecturaWol);
      const rows = [...v.querySelectorAll('.pasaje-tit')].map((x) => x.textContent), sels = lectura.pasajes(window.BE.libro('Hechos'), 27).length;
      v.querySelector('[data-lectura-leido]').click();
      return { ok, links, more: rows.length > sels, last: !v.querySelector('[data-lectura-terminar]'), read: ['44-27', '44-28'].map((k) => window.BE.leidos().has(k)), no: lectura.abrirTramo('Hechos', 27, 29), title: v.querySelector('.lectura-titulo').textContent };
    });
    assert.deepEqual(r, { ok: true, links: ['27', '28'], more: true, last: true, read: [true, true], no: false, title: 'Hechos 27-28' });
  }));

  test('a shared date away from the chosen event is kept; an old link without v goes to the event', async () => {
    const at = 'sel=evento:muerte-de-jesus&t=50.3000';
    await on(DESKTOP, `${at}&v=12`, async (page) => assert.equal((await view(page)).t, 50.3));
    await on(DESKTOP, at, async (page) => assert.match((await view(page)).day, /^14 nisan 33/));
  });
  test('the two switches of the connection are in the address, both ways', () => on(DESKTOP, `${START}&conexion=persona:loida~persona:pablo&deducciones=0&compartidos=1`, async (page) => {
    const state = () => page.evaluate(() => [...document.querySelectorAll('[data-conexion-opcion]')].map((x) => x.checked));
    assert.deepEqual(await state(), [false, true]);
    await page.locator('[data-conexion-opcion="deducciones"]').click();
    await page.locator('[data-conexion-opcion="lugares"]').click();
    assert.doesNotMatch(await page.evaluate(() => window.BE.textoHash()), /deducciones|compartidos/, 'the usual state is not written');
    await page.locator('[data-conexion-opcion="lugares"]').click();
    assert.match(await page.evaluate(() => window.BE.textoHash()), /compartidos=1/);
  }));
  test('a copied link is the view of this very moment', () => on(DESKTOP, START, async (page) => {
    const url = await page.evaluate(async () => { window.BE.setT(-606.5); document.getElementById('compartir').click(); await null; return window.__copied[0] || ''; });
    assert.match(url, /t=-606\.5000/);
  }));

  test('Enter on a search of the landing page puts the focus on the answer', async () => {
    for (const [q, focus] of [['Pedro', 'panel-cuerpo'], ['607 a.e.c.', 'panel-cuerpo'], ['Hechos 16', 'lectura-titulo']]) {
      await on(DESKTOP, 'portada=1', async (page) => {
        await page.locator('#portada-q').fill(q);
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => !window.BE.portada.abierta);
        await frames(page);
        assert.equal(await page.evaluate(() => document.activeElement.id || document.activeElement.className), focus, q);
      });
    }
  });
  test('the active result stays when the search is repeated with the details', async () => {
    slow.detail = 1500;
    try {
      await on(DESKTOP, START, async (page) => {
        await type(page, 'Juan');
        for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
        const active = () => page.evaluate(() => document.querySelector('#resultados [aria-selected="true"] .be-result__title').textContent.trim());
        const before = await active();
        assert.equal(await page.evaluate(() => window.BE.chunks.loaded.length), 0, 'the details were already here, so this is no test');
        await page.waitForFunction(() => window.BE.chunks.loaded.length, null, { timeout: 8000 });
        await frames(page);
        assert.equal(await active(), before);
        assert.equal(await page.evaluate(() => document.querySelector('#resultados [aria-selected="true"]').dataset.i), '3');
      }, { detail: false });
    } finally { slow.detail = 0; }
  });
  test('a filter changed in the address repaints the card', () => on(DESKTOP, `${START}&sel=persona:pablo`, async (page) => {
    const r = await page.evaluate(async () => {
      const { BE } = window, level = () => BE.parametros.find((x) => x.nombre === 'nivel').escribir();
      const mark = document.createElement('i'); mark.id = 'old-card'; document.getElementById('panel-cuerpo').append(mark);
      const was = level();
      location.hash = `#${BE.textoHash()}&nivel=1`;
      await new Promise((ok) => setTimeout(ok, 300));
      return { changed: level() !== was, old: !!document.getElementById('old-card') };
    });
    assert.deepEqual(r, { changed: true, old: false });
  }));
  test('a click on the date of an event moves the date once', () => on(DESKTOP, `${START}&v=40&sel=evento:muerte-de-jesus`, async (page) => {
    const n = await page.evaluate(() => { let k = 0; const f = window.BE.setT; window.BE.setT = (t) => { k++; f(t); }; document.querySelector('.fecha-tnm[data-ir-t]').click(); return k; });
    assert.equal(n, 1);
  }));
});
