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
/** With the Estudio menu open: «Recorridos guiados» lists the tours in the search box, and one press opens this one. */
async function chooseTour(page, title) {
  await page.locator('#estudio-menu [data-menu="recorridos"]').click();
  await page.locator('#resultados [data-i]', { hasText: title }).first().click();
}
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
// slow.detail: a promise data.detail.json waits for, for the case where the details arrive while someone is choosing.
const slow = { detail: null };
function serve(dir, dataFile) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x'), rel = decodeURIComponent(url.pathname);
    const chunk = /^\/data\.[a-z]+\.json$/.test(rel) ? path.join(path.dirname(dataFile), rel) : null;
    const file = rel === '/data.json' ? dataFile : chunk || path.join(dir, rel.endsWith('/') ? `${rel}index.html` : rel);
    if (!file.startsWith(dir) && file !== dataFile && file !== chunk) { res.writeHead(404); res.end(); return; }
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
    const send = () => { res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }); res.end(fs.readFileSync(file)); };
    if (rel === '/data.detail.json' && slow.detail) slow.detail.then(send); else send();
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
async function on(screen, hash, body, { detail = true, map = true } = {}) {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...screen });
  context.setDefaultTimeout(8000);
  await context.addInitScript(() => {
    window.__copied = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (s) => { window.__copied.push(s); } } });
  });
  try {
    const page = await context.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route((url) => !url.href.startsWith(base) || (!map && url.pathname.startsWith('/vendor/maplibre-gl/')), (r) => r.abort());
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

/** Opens a tab of the legend on a desktop: «Capas» or «Nombres». */
async function openLegendTab(page, tab) {
  if (await page.getAttribute('#leyenda .leyenda-cabecera', 'aria-expanded') !== 'true') await page.locator('#leyenda .leyenda-cabecera').click();
  await page.locator(`#leyenda [data-leyenda-tab="${tab}"]`).click();
}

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
  test('leaving a tour told day by day gives back the scale the reader had, unless they widened it', () => on(DESKTOP, 't=50.3000&v=40', async (page) => {
    for (const [widened, want] of [[null, 40], [8, 8]]) {
      await page.evaluate(() => window.BE.seleccionar({ tipo: 'recorrido', id: 'la-ultima-semana' }));
      await page.waitForFunction(() => window.BE.span() < 0.35);
      if (widened) await page.locator(`[data-zoom="${widened}"]`).first().evaluate((b) => b.click());
      await page.evaluate(() => window.BE.recorridos.salir());
      await page.waitForFunction(() => window.BE.E.sel?.tipo !== 'recorrido');
      await frames(page);
      const v = await page.evaluate(() => ({ span: window.BE.span(), inView: window.BE.E.t >= window.BE.E.vista[0] && window.BE.E.t <= window.BE.E.vista[1] }));
      assert.ok(Math.abs(v.span - want) < 0.01, `the line spans ${v.span} years, not ${want}`);
      assert.ok(v.inView, 'the date left the view');
    }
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
    // Who is already in the first box keeps the focus: it moved to the second one 30 ms after opening.
    await page.evaluate(() => { window.BE.conexion.abrir(null, null); document.getElementById('conexion-a').focus(); });
    await page.waitForTimeout(120);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'conexion-a', 'the focus left the box in use');
  }));
  test('the whole chain between two people is in sight at 1440 px', () => on(DESKTOP, `${START}&conexion=persona:rut~persona:jesus`, async (page) => {
    await page.locator('.cadena-nodo').first().waitFor();
    const r = await page.evaluate(() => { const c = document.querySelector('.cadena').getBoundingClientRect(); return [...document.querySelectorAll('.cadena-nodo')].map((n) => { const b = n.getBoundingClientRect(); return b.left >= c.left - 1 && b.right <= c.right + 1; }); });
    assert.ok(r.length >= 3 && r.every(Boolean), `a name is cut off: ${r}`);
  }));

  test('«Recorridos guiados» lists the tours in the search, and the menu fits a small phone', () => on({ ...PHONE, viewport: { width: 360, height: 640 } }, START, async (page) => {
    await page.locator('#estudio-boton').click();
    const box = await page.locator('#estudio-menu').boundingBox();
    assert.ok(box.y >= 0 && box.y + box.height <= 640, `the menu leaves the screen: ${JSON.stringify(box)}`);
    await chooseTour(page, 'Pedro');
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
  test('a journey and its stops say «ubicación incierta» of an unsure point and «sitio desconocido» only without one', () => on(DESKTOP, START, async (page) => {
    const r = await page.evaluate(() => {
      const { BE } = window, box = document.createElement('div'), seen = { unsure: 0, unknown: 0, sure: 0, region: 0 }, wrong = [];
      const words = (text) => [/ubicación incierta/.test(text) && 'unsure', /sitio desconocido/.test(text) && 'unknown'].filter(Boolean).join('+') || 'sure';
      for (const v of BE.D.viajes) {
        box.innerHTML = BE.tipos.get('viaje').ficha(v.id);
        const rows = [...box.querySelectorAll('.paradas > li')], stops = [...(v.paradas || [])].sort((a, b) => a.orden - b.orden);
        stops.forEach((p, i) => {
          const l = BE.L[p.lugar];
          if (!l) return;
          const region = l.lat == null && l.precision === 'zona';
          const want = l.lat != null ? (l.precision === 'incierto' ? 'unsure' : 'sure') : region ? null : 'unknown';
          const row = rows[i], got = words(row.textContent);
          seen[want || 'region']++;
          if (want && got !== want) wrong.push(`${v.id} row ${p.orden} ${l.id}: ${got}, not ${want}`);
          const sel = row.querySelector('[data-sel]').dataset.sel;
          if (!sel.startsWith('parada:')) return;
          const card = document.createElement('div');
          card.innerHTML = BE.tipos.get('parada').ficha(sel.slice(7));
          if (words(card.querySelector('.be-card__eyebrow').textContent) !== got) wrong.push(`${sel}: the card and the row differ`);
        });
      }
      return { seen, wrong, region: BE.dudaSitio?.(BE.L.juda) };
    });
    assert.deepEqual(r.wrong, []);
    assert.ok(r.seen.unsure && r.seen.unknown && r.seen.sure && r.seen.region, JSON.stringify(r.seen));
    assert.equal(r.region, '', 'Judá is a known region, not an unknown place');
  }));
  test('the card of a stop the source does not place says what its line does on the map', () => on(DESKTOP, START, async (page) => {
    const cards = await page.evaluate(() => window.BE.D.viajes.flatMap((v) => window.BE.paradasDe(v)).filter((s) => s.lugar.area).map((s) => {
      const box = document.createElement('div'); box.innerHTML = window.BE.tipos.get('parada').ficha(s.key);
      return { key: s.key, side: !!s.lugar.area.rumbo, zone: !!s.lugar.area.zonas?.length, origin: s.i < s.vecina.i, text: box.textContent };
    }));
    assert.ok(cards.length >= 4, `${cards.length} cards`);
    for (const c of cards) {
      const want = c.side ? 'se desvanece hacia ese lado' : c.zone ? 'se desvanece hacia la zona de abajo' : c.origin ? 'empieza en la primera parada conocida' : 'termina en la última parada conocida';
      assert.ok(c.text.includes(want), `${c.key}: «${want}» is missing`);
      assert.doesNotMatch(c.text, /área sin lugar|nunca como un punto/, c.key);
    }
  }));
  test('a mark that gathers more than three stops or passages counts them', () => on(DESKTOP, START, async (page) => {
    const marks = await page.evaluate(async () => {
      const { BE } = window, made = [];
      // MapLibre is blocked here (map: false): the least that a mark needs of it. With the real map ready, painting it
      // called what this stand-in has not got (fromLngLat), and no mark was drawn.
      window.maplibregl = { Marker: class { constructor({ element }) { this.el = element; } setLngLat() { return this; } addTo() { made.push(this.el); return this; } remove() {} getElement() { return this.el; } } };
      Object.defineProperty(BE.mapa, 'gl', { value: { resize() {} }, configurable: true });
      const frame = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
      const take = async (f) => { made.length = 0; f(); await frame(); return made.filter((e) => e.classList.contains('marca-num')).map((e) => ({ text: e.textContent, n: e.getAttribute('aria-label').split(':')[0].match(/\d+/g).length })); };
      return { tour: await take(() => { BE.seleccionar({ tipo: 'recorrido', id: 'la-ultima-semana' }); }), reading: await take(() => BE.lectura.abrir('hch-16')) };
    });
    for (const [kind, word] of [['tour', 'paradas'], ['reading', 'pasajes']]) {
      assert.ok(marks[kind].some((m) => m.n > 3), `no mark of ${kind} gathers more than three`);
      for (const m of marks[kind]) assert.match(m.text, m.n > 3 ? new RegExp(`^${m.n} ${word}$`) : /^\d+(·\d+)*$/);
    }
  }, { map: false }));
  test('a tour opened from «Recorridos guiados» has the focus, and the arrows go from stop to stop', async () => {
    for (const screen of [DESKTOP, PHONE]) {
      await on(screen, START, async (page) => {
        await page.locator('#estudio-boton').click();
        await chooseTour(page, 'Pedro');
        await page.waitForFunction(() => document.activeElement?.matches('#follow button'), null, { timeout: 3000 });
        assert.equal(await page.evaluate(() => document.activeElement.checkVisibility()), true);
        const stop = () => page.evaluate(() => { const { BE } = window; return [BE.recorridos.pasoDe('pedro') + 1, BE.E.t === BE.D.recorridos.find((r) => r.id === 'pedro').paradas[BE.recorridos.pasoDe('pedro')].t]; });
        assert.deepEqual(await stop(), [1, true]);
        await page.keyboard.press('ArrowRight'); await frames(page);
        assert.deepEqual(await stop(), [2, true], 'the arrow did not go to the next stop');
        await page.keyboard.press('ArrowRight'); await frames(page);
        assert.deepEqual(await stop(), [3, true]);
        // On the last stop there is no next one: the name in the bar has the focus.
        const last = await page.evaluate(() => { const { BE } = window, n = BE.D.recorridos.find((r) => r.id === 'pedro').paradas.length; BE.seleccionar(null, { mover: false }); localStorage.setItem('biblical-atlas:recorrido:pedro', String(n - 1)); return n; });
        await frames(page);
        await page.locator('#estudio-boton').click();
        await chooseTour(page, 'Pedro');
        await page.waitForFunction(() => document.activeElement?.matches('#follow button'), null, { timeout: 3000 });
        await page.keyboard.press('ArrowLeft'); await frames(page);
        assert.deepEqual(await stop(), [last - 1, true]);
        await page.keyboard.press('ArrowLeft'); await frames(page);
        assert.deepEqual(await stop(), [last - 2, true], 'the title lost the focus');
      });
    }
  });
  test('Back and Forward between two tours keep the stop each one was left at', () => on(DESKTOP, 'sel=recorrido:pedro&paso=3', async (page) => {
    const saved = () => page.evaluate(() => ['pedro', 'la-ultima-semana'].map((id) => +localStorage.getItem(`biblical-atlas:recorrido:${id}`) + 1));
    const open = () => page.evaluate(() => [window.BE.selTexto(window.BE.E.sel), new URLSearchParams(window.BE.textoHash()).get('paso')]);
    await page.locator('body').press('Shift');
    await go(page, 'La última semana de Jesús');
    await page.evaluate(() => window.BE.recorridos.irA(6)); await frames(page);
    assert.deepEqual(await saved(), [3, 7]);
    const back = async (dir) => { await page.evaluate(() => window.BE.escribirHash()); await page[dir](); await frames(page); await frames(page); };
    await back('goBack');   // the first stop of the last week
    assert.deepEqual(await open(), ['recorrido:la-ultima-semana', '1']);
    await back('goBack');
    assert.deepEqual(await open(), ['recorrido:pedro', '3']);
    assert.deepEqual(await saved(), [3, 1], 'leaving a tour with Back changed the stop it keeps');
    await back('goForward'); await back('goForward');
    assert.deepEqual(await open(), ['recorrido:la-ultima-semana', '7']);
    assert.deepEqual(await saved(), [3, 7], 'leaving a tour with Forward changed the stop it keeps');
  }));
  test('a date searched with a tour open survives a reload, and a link of a tour without a date goes to its stop', () => on(DESKTOP, 'sel=recorrido:la-ultima-semana&paso=12', async (page) => {
    const at = () => page.evaluate(() => [Math.floor(window.BE.E.t), new URLSearchParams(window.BE.textoHash()).get('paso'), window.BE.selTexto(window.BE.E.sel)]);
    assert.deepEqual(await at(), [33, '12', 'recorrido:la-ultima-semana']);
    await go(page, '607 a.e.c.');
    assert.deepEqual(await at(), [-606, '12', 'recorrido:la-ultima-semana']);
    await page.evaluate(() => window.BE.escribirHash());
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.BE?.D && window.__be && window.BE.chunks.ready());
    await frames(page); await frames(page);
    assert.deepEqual(await at(), [-606, '12', 'recorrido:la-ultima-semana'], 'the reload put back the date of the stop');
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

  test('a chapter that tells no event says so, and E.sinFecha says its date is not its own', () => on(DESKTOP, 'sel=pasaje:pr-5', async (page) => {
    const text = () => page.evaluate(() => document.getElementById('vista-lectura').innerText);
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

  test('the videos that cite a chapter are in its reading, from the file the repository ships', () => on(DESKTOP, 'sel=pasaje:ec-1', async (page) => {
    // The repository's own file, read here by its real shape: if the shape changes, this fails before the reader misses them.
    const books = JSON.parse(fs.readFileSync(path.join(ROOT, 'site/videos-pasajes.json'), 'utf8'));
    const want = Object.entries(books).flatMap(([slug, b]) => Object.entries(b.capitulos).map(([c, vs]) => [`${slug} ${c}`, vs.length]));
    assert.ok(want.length > 500, `only ${want.length} chapters with videos`);
    const section = (root) => page.evaluate((root) => {
      const s = [...document.querySelectorAll(`${root} section`)].find((x) => x.querySelector('.videos')), more = s?.querySelector('details');
      return s && { count: s.querySelector('.cuenta').textContent, seen: [...s.querySelectorAll('.videos a')].filter((x) => x.checkVisibility()).map((x) => x.href), more: more?.querySelector('summary').textContent ?? null };
    }, root);
    await page.locator('#vista-lectura .videos').first().waitFor();
    const got = await page.evaluate(() => window.BE.LIBROS.flatMap((l) => Array.from({ length: l.capitulos }, (_, i) => [`${l.slug} ${i + 1}`, window.BE.videosDe(l, i + 1).length])).filter((x) => x[1]));
    assert.deepEqual(got.sort(), want.filter((x) => x[1]).sort());
    const vs = books.eclesiastes.capitulos[1];
    assert.ok(vs.length > 6, 'Ecclesiastes 1 no longer has a long list: choose another chapter');
    const card = await section('#vista-lectura');
    assert.deepEqual(card, { count: String(vs.length), seen: vs.slice(0, 6).map((v) => v.url), more: `Ver ${vs.length - 6} más` });
    await page.locator('#vista-lectura .videos-mas summary').click();
    assert.deepEqual((await section('#vista-lectura')).seen, vs.map((v) => v.url));
  }));
  test('what has dates keeps them when the cursor is already inside them: only what has none is E.sinFecha', () => on(DESKTOP, START, async (page) => {
    for (const hash of ['t=33.3897&v=40&sel=lugar:jerusalen', 't=-1075.9900&v=40&sel=periodo:david', 't=51.5000&v=40&sel=lugar:corinto']) {
      await page.evaluate((h) => { location.hash = h; }, hash);
      await page.waitForFunction((h) => window.BE.selTexto(window.BE.E.sel) === new URLSearchParams(h).get('sel'), hash);
      await frames(page);
      assert.equal((await view(page)).noDate, false, hash);
    }
    // Every period with a beginning, chosen from inside it, and one place in ten: only a place without one dated fact has none.
    const r = await page.evaluate(() => {
      const { BE } = window, out = { inside: 0, wrong: [], none: 0 };
      const pick = (tipo, id, t) => { BE.setT(t); BE.seleccionar({ tipo, id }, { mover: false, encuadrar: false }); return BE.E.sinFecha; };
      for (const p of BE.D.periodos) { const a = BE.inicioPeriodo(p); if (a != null) { out.inside++; if (pick('periodo', p.id, a + 0.02)) out.wrong.push(p.id); } }
      for (const e of BE.D.eventos.filter((_, i) => i % 10 === 0)) { const w = BE.ventanaEvento(e), l = (e.lugares || []).find((x) => BE.L[x]); if (w && l && pick('lugar', l, BE.momentoEvento(e))) out.wrong.push(`${l} at ${e.id}`); }
      Object.keys(BE.L).filter((_, i) => i % 10 === 0).forEach((id) => { if (pick('lugar', id, 30)) out.none++; });
      return out;
    });
    assert.ok(r.inside > 50, `${r.inside} periods`);
    assert.deepEqual(r.wrong, []);
    assert.ok(r.none > 30, `${r.none} places without a date: a place without one must still say so`);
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
    assert.deepEqual(await titles(page), ['Ezequiel'], 'Ezequiel has 48 chapters: the book, as for one chapter too many');
  }));
  test('a Bible link of jw.org or wol.jw.org opens its passage', () => on(DESKTOP, START, async (page) => {
    for (const [link, title, leer] of [
      ['https://wol.jw.org/es/wol/b/r4/lp-s/nwtsty/26/8', 'Ezequiel 8', 'eze-8'],
      ['https://wol.jw.org/es/wol/b/r4/lp-s/nwtsty/26/8#study=discover&v=26:8:3', 'Ezequiel 8:3', 'eze-8'],
      ['https://www.jw.org/finder?wtlocale=S&pub=nwtsty&bible=26008001&srcid=share', 'Ezequiel 8:1', 'eze-8'],
      ['https://www.jw.org/es/biblioteca/biblia/biblia-estudio/libros/ezequiel/8/#v26008001', 'Ezequiel 8:1', 'eze-8'],
      ['https://www.jw.org/es/biblioteca/biblia/biblia-estudio/libros/ezequiel/8/#v26008001-v26008004', 'Ezequiel 8:1-4', 'eze-8'],
      ['https://www.jw.org/es/biblioteca/biblia/biblia-estudio/libros/G%C3%A9nesis/12/', 'Génesis 12', 'ge-12'],
      ['https://www.jw.org/en/library/bible/study-bible/books/acts/16/#v44016012', 'Hechos 16:12', 'hch-16'],
      ['https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/44/16', 'Hechos 16', 'hch-16'],
    ]) {
      await type(page, link);
      assert.equal((await titles(page))[0], title, link);
      await page.keyboard.press('Enter');
      await frames(page);
      assert.equal((await view(page)).leer, leer, link);
    }
    for (const no of ['https://example.org/finder?bible=26008001', 'https://www.jw.org/finder?bible=99008001',
      'https://wol.jw.org/es/wol/b/r4/lp-s/nwtsty/57/2', 'https://www.jw.org/finder?bible=57002001', 'https://wol.jw.org/es/wol/b/r4/lp-s/nwtsty/26/49',
      'https://wol.jw.org/es/wol/b/r4/lp-s/nwtsty/57/0', 'https://www.jw.org/finder?bible=57000001', 'https://www.jw.org/finder?bible=26000001']) { await type(page, no); assert.deepEqual(await titles(page), [], no); }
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
  test('without access to the clipboard, copying a connection says what to do and nothing breaks', () => on(DESKTOP, `${START}&conexion=persona:rut~persona:jesus`, async (page) => {
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }));
    await page.locator('[data-conexion-copiar]').click();
    await page.waitForFunction(() => { const a = document.getElementById('aviso'); return !a.hidden && /Copia la dirección de la barra/.test(a.textContent); }, null, { timeout: 3000 });
  }));
  test('a copied link is the view of this very moment', () => on(DESKTOP, START, async (page) => {
    const url = await page.evaluate(async () => { window.BE.setT(-606.5); document.querySelector('#estudio-boton').click(); document.querySelector('#estudio-menu [data-menu="compartir"]').click(); document.querySelector('#be-share-menu [data-share-action="link"]').click(); await null; return window.__copied[0] || ''; });
    assert.match(url, /t=-606\.5000/);
  }));
  test('base.js starts without the share sign of the bar', async () => {
    const source = fs.readFileSync(path.join(SITE_DIR, 'js/base.js'), 'utf8');
    assert.ok(!/\$\('#compartir'\)\./.test(source), 'it would stop at the missing sign');
  });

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
    let release;
    slow.detail = new Promise((ok) => { release = ok; });
    try {
      await on(DESKTOP, START, async (page) => {
        await type(page, 'Juan');
        for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
        const active = () => page.evaluate(() => document.querySelector('#resultados [aria-selected="true"] .be-result__title').textContent.trim());
        const before = await active();
        assert.equal(await page.evaluate(() => window.BE.chunks.loaded.length), 0, 'the details were already here, so this is no test');
        release();
        await page.waitForFunction(() => window.BE.chunks.loaded.length, null, { timeout: 8000 });
        await frames(page);
        assert.equal(await active(), before);
        assert.equal(await page.evaluate(() => document.querySelector('#resultados [aria-selected="true"]').dataset.i), '3');
      }, { detail: false });
    } finally { release(); slow.detail = null; }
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
  test('with a card open the bar has no pill, on any screen, and the map types keep their words', async () => {
    for (const screen of [DESKTOP, PHONE]) {
      await on(screen, 'sel=viaje:primer-viaje', async (page) => {
        assert.equal(await page.evaluate(() => document.getElementById('filtro')?.checkVisibility() ?? false), false);
        if (screen === DESKTOP) assert.match(await page.locator('button[data-mapa="antiguo"]').innerText(), /Mapa antiguo/);
      }, { map: false });
    }
  });
  test('on a phone the box of «Ahora mismo» folds the card and gives it back, and choosing something closes the box', () => on({ ...PHONE, viewport: { width: 390, height: 844 } }, 'sel=evento:destruccion-de-jerusalen-607', async (page) => {
    const state = () => page.evaluate(() => { const v = document.getElementById('vista-ahora'); return { open: v.checkVisibility(), folded: !!window.BE.E.hojaPlegada, rows: [...v.querySelectorAll('.ahora-kv > *')].filter((x) => { const r = x.getBoundingClientRect(), b = v.getBoundingClientRect(); return r.height && r.top >= b.top && r.bottom <= Math.min(b.bottom, document.getElementById('panel').getBoundingClientRect().top); }).length, sel: window.BE.selTexto(window.BE.E.sel) }; });
    await page.locator('#linea-fecha').click();
    const card = await state();
    assert.deepEqual([card.open, card.folded], [false, false]);
    await page.locator('#ahora-boton').click();
    await page.waitForTimeout(500);
    const box = await state();
    assert.deepEqual([box.open, box.folded, box.sel], [true, true, card.sel]);
    assert.ok(box.rows >= 4, `${box.rows} cells of the table in view`);
    // The whole time line folded too, to make room, and comes back with the card.
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    assert.deepEqual(await state(), card);
    assert.equal(await page.evaluate(() => window.BE.lineaAbierta()), true);
    await page.locator('#ahora-boton').click();
    await frames(page);
    await page.evaluate(() => window.BE.seleccionar({ tipo: 'persona', id: 'ezequiel' }));
    await page.waitForTimeout(500);
    const next = await state();
    assert.deepEqual([next.open, next.folded, next.sel], [false, false, 'persona:ezequiel']);
  }, { map: false }));
  test('the clock marks the table that the card already shows, and without movement for who asks for less', async () => {
    for (const reducedMotion of ['no-preference', 'reduce']) {
      await on({ ...DESKTOP, reducedMotion }, 't=-605.5', async (page) => {
        const noted = () => page.evaluate(() => { const t = [...document.querySelectorAll('.now-noted')]; return t.map((x) => { const s = getComputedStyle(x), r = x.getBoundingClientRect(); return { card: !!x.closest('.be-card').querySelector('.ahora-kv'), shown: s.boxShadow !== 'none', moves: s.animationName !== 'none', inView: r.top >= 0 && r.bottom <= innerHeight }; }); });
        await page.locator('#ahora-boton').click();
        assert.deepEqual(await noted(), [{ card: true, shown: true, moves: reducedMotion !== 'reduce', inView: true }]);
        await page.waitForFunction(() => !document.querySelector('.now-noted'), null, { timeout: 4000 });
      }, { map: false });
    }
  });
  test('on a tablet the box of «Ahora mismo» lies clear of the map types and of the legend', async () => {
    for (const viewport of [{ width: 820, height: 1180 }, { width: 1024, height: 768 }]) {
      await on({ viewport, isMobile: true, hasTouch: true }, 'sel=evento:destruccion-de-jerusalen-607', async (page) => {
        await page.waitForFunction(() => window.BE.mapa?.gl?.loaded(), null, { timeout: 30000 });
        await page.locator('#ahora-boton').click();
        await frames(page);
        const over = await page.evaluate(() => { const box = document.getElementById('vista-ahora').getBoundingClientRect(); return ['.modos', '#leyenda', '#leyenda-boton'].filter((q) => [...document.querySelectorAll(q)].some((e) => { const r = e.getBoundingClientRect(); return e.checkVisibility() && r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top; })); });
        assert.deepEqual(over, [], `${viewport.width}: over the box`);
      });
    }
  });
  test('the clock shows one table: beside a card on the map, and not again when the card already has it', () => on(DESKTOP, 't=-605.5', async (page) => {
    const tables = () => page.evaluate(() => [...document.querySelectorAll('.ahora-kv')].filter((x) => x.checkVisibility()).map((x) => x.closest('#panel, #vista-ahora').id));
    await page.locator('#ahora-boton').click();
    await frames(page);
    assert.deepEqual(await tables(), ['panel']);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'panel-cuerpo', 'the clock did not lead to the table');
    await page.evaluate(() => window.BE.seleccionar({ tipo: 'persona', id: 'ezequiel' }, { mover: false }));
    await page.locator('#ahora-boton').click();
    await frames(page);
    assert.deepEqual(await tables(), ['vista-ahora']);
    // The card closes under the open box: the table goes to the column, and the box does not repeat it.
    await page.locator('#panel [data-accion="cerrar"]').first().click();
    await frames(page);
    assert.deepEqual(await tables(), ['panel']);
  }, { map: false }));
  test('Escape closes only the thing on top, one at a time, and the card at the end', () => on(DESKTOP, 'sel=lugar:ofir', async (page) => {
    const sel = () => page.evaluate(() => window.BE.selTexto(window.BE.E.sel));
    const things = [['.carriles-boton', '#linea-menu'], ['#linea-menu-boton', '#linea-menu'], ['#estudio-boton', '#estudio-menu'], ['#fecha', '#date-picker']];
    for (const [tab, thing] of [['capas', '#capas-menu'], ['nombres', '#nombres-encuadre']]) for (const focus of ['inside', 'nowhere']) {
      await openLegendTab(page, tab);
      await page.locator(thing).waitFor();
      if (focus === 'nowhere') await page.evaluate(() => document.activeElement.blur());
      await page.keyboard.press('Escape');
      assert.equal(await page.locator(thing).isVisible(), false, `${tab}, focus ${focus}: still open`);
      assert.equal(await sel(), 'lugar:ofir', `${tab}, focus ${focus}: the card closed too`);
    }
    for (const [button, thing] of things) for (const focus of ['inside', 'nowhere']) {
      if (thing === '#date-picker' && focus === 'nowhere') continue;   // a modal dialog keeps the focus
      await page.locator(button).first().click();
      await page.locator(thing).waitFor();
      if (focus === 'nowhere') await page.evaluate(() => document.activeElement.blur());
      await page.keyboard.press('Escape');
      assert.equal(await page.locator(thing).isVisible(), false, `${button}, focus ${focus}: still open`);
      assert.equal(await sel(), 'lugar:ofir', `${button}, focus ${focus}: the card closed too`);
    }
    await type(page, 'Pablo');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#resultados').isVisible(), false);
    assert.equal(await sel(), 'lugar:ofir', 'the list took the card with it');
    await page.evaluate(() => { document.activeElement.blur(); window.BE.grafo.abrir('pablo'); });
    await page.locator('#vista-grafo').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#vista-grafo').isVisible(), false);
    assert.equal(await sel(), 'persona:pablo', 'the graph took the card with it');
    await page.keyboard.press('Escape');
    assert.equal(await sel(), '');
  }));
  // base.js keeps one list of what can be open over the card (OPEN). Each row: how it opens, the button that closes it (none:
  // the one that opened it), and where the focus goes. `first` and `under`: the view it opens over, which stays. `stays: false`: it closes by itself when the focus leaves. `back`: the browser's Back closes it too, because the address has no word of it.
  const press = (selector) => async (page) => { await page.locator(selector).first().focus(); await page.keyboard.press('Enter'); };
  const call = (fn) => (page) => page.evaluate(fn);
  const WALK = [
    { q: '#be-share-menu', open: press('#panel [data-compartir-ficha]'), focus: '#panel [data-compartir-ficha]', back: true },
    { q: '#estudio-menu', open: press('#estudio-boton'), focus: '#estudio-boton', back: true },
    { q: '#fechas-ayuda', open: call(() => window.BE.openHelp()), button: '[data-fa="cerrar"]', focus: '#estudio-boton', back: true },
    { q: '#linea-menu', open: press('#linea-menu-boton'), focus: '#linea-menu-boton', back: true },
    { q: '#resultados', open: (page) => type(page, 'Pablo'), button: null, focus: '#q', back: true },
    { q: '#grafo-tarjeta', first: () => window.BE.grafo.abrir('pablo'), under: '#vista-grafo', open: press('#vista-grafo .gnodo:not(.gnodo-centro)[data-gnodo]'), button: null, focus: '#vista-grafo .gnodo', stays: false, back: true },
    { q: '#lectura-elegir', first: () => window.BE.lectura.abrir('hch-16'), under: '#vista-lectura', open: press('[data-lectura-elegir]'), focus: '[data-lectura-elegir]', back: true },
    { q: '#vista-ahora', open: press('#ahora-boton'), button: '#vista-ahora [data-ahora="cerrar"]', focus: '#ahora-boton' },
    { q: '#vista-lectura', open: call(() => window.BE.lectura.abrir('hch-16')), button: '[data-lectura-cerrar]' },
    { q: '#vista-conexion', open: call(() => window.BE.conexion.abrir('persona:pablo', 'persona:timoteo')), button: '[data-conexion-cerrar]' },
    { q: '#vista-grafo', open: call(() => window.BE.grafo.abrir('pablo')), button: '[data-grafo-cerrar]' },
    { q: '#vista-sincronia', open: call(() => window.BE.sincronia.alternar(true)), button: '#vista-sincronia [data-sinc="cerrar"]' },
    { q: '#leyenda.abierta', phone: true, open: press('#leyenda-boton'), focus: '#leyenda-boton', back: true },
  ];
  for (const x of WALK) test(`${x.q} closes with its button, with Escape and${x.back ? ' with Back' : ' not the card'}, and gives the focus back`, () => on(x.phone ? PHONE : DESKTOP, 'sel=lugar:listra&t=48.5', async (page) => {
    const thing = page.locator(x.q), shown = () => thing.isVisible(), sel = () => page.evaluate(() => window.BE.E.sel && window.BE.selTexto(window.BE.E.sel));
    const focusIn = (selector) => page.evaluate((s) => { const a = document.activeElement; return s ? a.matches(s) : a !== document.body; }, selector);
    await page.locator('body').press('Shift');   // the history of a visit starts with something the reader did
    await page.evaluate(() => { window.addEventListener('popstate', () => { window.__went = true; }); window.BE.seleccionar({ tipo: 'lugar', id: 'ofir' }); });
    await page.waitForFunction(() => /ofir/.test(location.hash));   // a step of the history of its own
    const ways = [...(x.button === null ? [] : ['button']), 'Escape', ...(x.stays === false ? [] : ['Escape from elsewhere']), ...(x.back ? ['Back'] : [])];
    for (const way of ways) {
      if (x.first) { await page.evaluate(x.first); await page.locator(x.under).waitFor(); }
      const card = await sel();
      await x.open(page);
      await thing.waitFor();
      const chosen = x.q.startsWith('#vista-') ? await sel() : card;
      if (way === 'button') await page.locator(x.button || x.focus).first().click();
      else if (way === 'Back') { await page.evaluate(() => window.BE.escribirHash()); await page.goBack(); await page.waitForFunction(() => window.__went); }
      else { if (way !== 'Escape') await page.evaluate(() => document.activeElement.blur()); await page.keyboard.press('Escape'); }
      await frames(page); await frames(page);
      assert.equal(await shown(), false, `${way}: still open`);
      if (way === 'Back') { assert.equal(await focusIn(), true, 'Back: the focus fell to the page'); continue; }
      if (x.q !== '#vista-lectura') assert.equal(await sel(), chosen, `${way}: the card closed too`);
      if (x.first) assert.equal(await page.locator(x.under).isVisible(), true, `${way}: ${x.under} closed too`);
      if (way !== 'Escape from elsewhere') assert.equal(await focusIn(x.focus), true, `${way}: the focus is lost`);
    }
  }));
  test('Escape takes «Compartir» first and leaves the view behind it, and + and − do not reach the map', () => on(DESKTOP, 'sel=lugar:listra&t=48.5', async (page) => {
    await page.waitForFunction(() => window.BE.mapa.gl?.loaded(), null, { timeout: 30000 });
    await page.evaluate(() => { window.__zooms = 0; for (const k of ['zoomIn', 'zoomOut']) window.BE.mapa.gl[k] = () => { window.__zooms += 1; }; });
    const seen = (...qs) => Promise.all(qs.map((q) => page.locator(q).isVisible()));
    await press('#ahora-boton')(page);
    await press('#panel [data-compartir-ficha]')(page);
    assert.deepEqual(await seen('#be-share-menu', '#vista-ahora'), [true, true]);
    await page.keyboard.press('+'); await page.keyboard.press('-');
    assert.equal(await page.evaluate(() => window.__zooms), 0, 'the map moved behind «Compartir»');
    await page.keyboard.press('Escape');
    assert.deepEqual(await seen('#be-share-menu', '#vista-ahora'), [false, true]);
  }));
  test('Escape with «Capas» or «Nombres» open closes the legend, and the view behind it with the next one', () => on(DESKTOP, 'sel=lugar:listra&t=48.5', async (page) => {
    const seen = (...qs) => Promise.all(qs.map((q) => page.locator(q).isVisible()));
    for (const [name, open] of [['lectura', () => window.BE.lectura.abrir('hch-16')], ['sincronia', () => window.BE.sincronia.alternar(true)]]) {
      for (const [tab, thing] of [['capas', '#capas-menu'], ['nombres', '#nombres-encuadre']]) {
        await page.evaluate(open);
        await page.locator(`#vista-${name}`).waitFor();
        await page.evaluate(() => { const b = document.querySelector('#leyenda .leyenda-cabecera'); if (b.getAttribute('aria-expanded') !== 'true') b.click(); });
        if (!await page.locator('#leyenda').isVisible()) break;   // this view covers the legend
        await page.evaluate((t) => { const b = document.querySelector(`#leyenda [data-leyenda-tab="${t}"]`); b.focus(); b.click(); }, tab);
        await page.keyboard.press('Escape');
        assert.deepEqual(await seen(thing, `#vista-${name}`), [false, true], `«${tab}» over ${name}`);
      }
      await page.evaluate(() => document.activeElement.blur());
      await page.keyboard.press('Escape');
      assert.deepEqual(await seen(`#vista-${name}`), [false], `${name}: a second Escape`);
    }
  }));
  test('on a phone, Escape closes the list of stops before it leaves the tour, wherever the focus is', () => on(PHONE, 'sel=recorrido:pedro&paso=3', async (page) => {
    const open = page.locator('#follow [data-follow="list"]'), state = () => page.evaluate(() => [document.querySelector('#follow [data-follow="list"]').getAttribute('aria-expanded'), window.BE.E.sel && window.BE.selTexto(window.BE.E.sel)]);
    for (const focus of ['inside', 'elsewhere']) {
      await open.focus(); await page.keyboard.press('Enter');
      assert.deepEqual(await state(), ['true', 'recorrido:pedro']);
      if (focus === 'elsewhere') await page.evaluate(() => document.activeElement.blur());
      await page.keyboard.press('Escape');
      assert.deepEqual(await state(), ['false', 'recorrido:pedro'], `focus ${focus}`);
      if (focus === 'inside') assert.equal(await page.evaluate(() => document.activeElement.matches('#follow [data-follow="list"]')), true);
    }
    await page.keyboard.press('Escape');
    assert.equal((await state())[1], null);
  }));
  test('Escape in a field of «Conexión», or with the card of a node open and the focus elsewhere, leaves the card alone', () => on(DESKTOP, 'sel=lugar:ofir', async (page) => {
    const sel = () => page.evaluate(() => window.BE.selTexto(window.BE.E.sel));
    await page.evaluate(() => window.BE.conexion.abrir('persona:pablo', null));
    await page.locator('#conexion-b').focus();
    await page.keyboard.press('Escape');
    assert.deepEqual([await page.locator('#vista-conexion').isVisible(), await sel()], [false, 'lugar:ofir']);
    await page.evaluate(() => window.BE.grafo.abrir('pablo'));
    const chosen = await sel(), card = page.locator('#grafo-tarjeta');
    const node = page.locator('#vista-grafo .gnodo:not(.gnodo-centro)[data-gnodo]').first();
    const escaped = async (where) => {
      await card.waitFor();
      await page.keyboard.press('Escape');
      assert.deepEqual([await card.isVisible(), await page.locator('#vista-grafo').isVisible(), await sel()], [false, true, chosen], where);
    };
    for (const focus of ['#panel-cuerpo', '#fecha']) {   // the mouse opens the card and leaves the focus where it was
      await page.locator(focus).focus();
      await node.hover();
      await escaped(`focus on ${focus}`);
      await page.mouse.move(2, 2);
    }
    await node.focus();
    await page.keyboard.press('Enter');
    await card.locator('button').first().focus();
    await escaped('focus in the card');
    assert.equal(await page.evaluate(() => document.getElementById('vista-grafo').contains(document.activeElement)), true, 'the focus did not go back to the node');
  }, { map: false }));
  test('a card painted again by a setting keeps its place; another card starts at the top', () => on(DESKTOP, 'sel=viaje:primer-viaje', async (page) => {
    const top = () => page.evaluate(() => document.getElementById('panel-cuerpo').scrollTop);
    await page.evaluate(() => { document.getElementById('panel-cuerpo').scrollTop = 600; });
    const was = await top();
    assert.ok(was > 300, 'the card does not scroll: this proves nothing');
    await openLegendTab(page, 'capas');
    await page.locator('#capas-menu input[type="checkbox"]').first().click();
    await frames(page);
    assert.equal(await top(), was);
    await page.evaluate(() => window.BE.seleccionar({ tipo: 'viaje', id: 'segundo-viaje' }));
    assert.equal(await top(), 0);
  }));
  test('on the phone and the tablet a closed card leaves its room to the map, and the next one takes it back', async () => {
    const size = (page) => page.evaluate(() => { const m = document.getElementById('mapa').getBoundingClientRect(), c = document.getElementById('panel').getBoundingClientRect(); return { free: Math.round(Math.min(m.right, c.left)), card: Math.round(c.height) }; });
    const TABLET = { viewport: { width: 820, height: 1180 }, hasTouch: true };
    for (const screen of [PHONE, TABLET, DESKTOP]) {
      await on(screen, 'sel=lugar:ofir', async (page) => {
        const before = await size(page);
        await page.locator('#panel [data-accion="cerrar"]').first().click();
        await frames(page);
        const after = await size(page);
        if (screen === PHONE) assert.ok(after.card < 110 && before.card > 150, JSON.stringify({ before, after }));
        else if (screen === TABLET) assert.ok(after.free >= 818 && before.free < 600, JSON.stringify({ before, after }));
        else assert.deepEqual(after.free, before.free, 'on a desktop the column stays');
        await page.evaluate(() => window.BE.seleccionar({ tipo: 'lugar', id: 'corinto' }));
        await frames(page);
        const again = await size(page);
        assert.ok(screen === PHONE ? again.card > 150 : again.free === before.free, JSON.stringify({ before, again }));
      }, { map: false });
    }
  });
  test('the handle of the card: a tap for half and high, a drag from every height, and a new choice unfolds it', () => on(PHONE, 'sel=lugar:bellos-puertos', async (page) => {
    const height = () => page.evaluate(() => document.getElementById('panel').offsetHeight);
    const name = () => page.locator('#hoja-asa').getAttribute('aria-label');
    const tap = async () => { await page.locator('#hoja-asa').click(); await frames(page); return height(); };
    const drag = async (dy) => {
      const b = await page.locator('#hoja-asa').boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
      await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + dy, { steps: 10 }); await page.mouse.up(); await frames(page);
      return height();
    };
    const half = await height();
    assert.equal(await name(), 'Subir la ficha');
    const high = await tap();
    assert.ok(high > half + 60, `${half} → ${high}`);
    assert.equal(await tap(), half);
    const folded = await drag(half);
    assert.ok(folded < 110, `pulled down it still takes ${folded}px`);
    assert.equal(await page.locator('#hoja-asa').getAttribute('aria-expanded'), 'false');
    const pulled = await drag(-150);
    assert.ok(Math.abs(pulled - (folded + 150)) < 12, `from folded the finger moved 150px and the card went ${folded} → ${pulled}`);
    await page.evaluate(() => { window.BE.plegarFicha(true); window.BE.seleccionar({ tipo: 'lugar', id: 'cauda' }); });
    await frames(page);
    assert.ok(await page.locator('#panel-cuerpo .be-card__title').first().isVisible(), 'the name of what was chosen is not in sight');
  }, { map: false }));
  test('«Antes» brings back the date that a choice moved, and keeps the card', () => on(DESKTOP, 't=-518.5', async (page) => {
    const before = page.locator('#fecha-antes');
    await go(page, 'Jeremías');
    const { sel, t } = await view(page);
    assert.ok(Math.abs(t + 518.5) > 1, 'the date did not move: this proves nothing');
    assert.match(await before.textContent(), /^Antes: (c\. )?520 a\.e\.c\.$/);
    await before.click();
    assert.deepEqual([(await view(page)).sel, (await view(page)).t], [sel, -518.5]);
    assert.equal(await before.count(), 0);
    await page.evaluate(() => { window.BE.setT(-518.5); window.BE.E.fromStart = true; window.BE.seleccionar({ tipo: 'persona', id: 'pablo' }); });
    assert.equal(await before.count(), 0, 'shown for the first choice of the start page');
    await page.evaluate(() => { window.BE.E.fromStart = false; window.BE.seleccionar({ tipo: 'persona', id: 'jeremias-profeta' }); });
    assert.equal(await before.count(), 1);
    await page.evaluate(() => window.BE.setT(30));
    assert.equal(await before.count(), 0, 'it stays after an own change of date');
  }, { map: false }));
  test('«Antes» measures the page when something moves it, and not on every frame', () => on(DESKTOP, 't=-518.5', async (page) => {
    await page.evaluate(() => {
      const date = document.getElementById('fecha'), left = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetLeft').get;
      window.__reads = 0;
      Object.defineProperty(date, 'offsetLeft', { configurable: true, get() { window.__reads += 1; return left.call(this); } });
      window.BE.seleccionar({ tipo: 'evento', id: 'muerte-de-jesus' });
    });
    await page.locator('#fecha-antes').waitFor();
    const reads = (n) => page.evaluate(async (frames) => {
      window.__reads = 0;
      for (let i = 0; i < frames; i++) { window.BE.sucio.linea = true; window.BE.programar(); await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); }
      return window.__reads;
    }, n);
    // The card, the letters and the buttons of the map arrive when they can, and each may move it once: then it must rest.
    let last = 1;
    for (let i = 0; last && i < 15; i++) last = await reads(12);
    assert.equal(last, 0, 'it measures with nothing moved');
    await page.setViewportSize({ width: 1100, height: 800 });
    await page.waitForFunction(() => window.__reads > 0);   // a new width puts it in its place again
    const box = await page.evaluate(() => { const r = (q) => document.querySelector(q).getBoundingClientRect(); return [r('#fecha-antes').top >= r('#fecha').bottom, r('#fecha-antes').right <= innerWidth]; });
    assert.deepEqual(box, [true, true]);
  }, { map: false }));
  test('«Antes» stays when a story opens, until its next stop, and goes with an address that has no date', () => on(DESKTOP, 't=-518.5', async (page) => {
    const before = page.locator('#fecha-antes');
    const open = async () => { await page.evaluate(() => window.BE.seleccionar({ tipo: 'recorrido', id: 'pedro' })); await frames(page); await frames(page); };
    await open();
    assert.match(await before.textContent({ timeout: 2000 }), /520 a\.e\.c\.$/);
    await before.click();
    await frames(page);
    assert.deepEqual([(await view(page)).sel, (await view(page)).t, await before.count()], ['recorrido:pedro', -518.5, 0]);
    await page.evaluate(() => window.BE.seleccionar(null, { mover: false }));
    await frames(page);
    await open();
    await page.evaluate(() => window.BE.recorridos.irA(1));
    assert.equal(await before.count(), 0, 'it stays at the next stop');
    await page.evaluate(() => { window.BE.setT(-518.5); window.BE.seleccionar({ tipo: 'persona', id: 'pablo' }); });
    assert.equal(await before.count(), 1);
    await page.evaluate(() => { location.hash = '#sel=lugar:ofir'; });
    await page.waitForFunction(() => window.BE.E.sel?.id === 'ofir');
    assert.equal(await before.count(), 0, 'it stays at another address');
  }, { map: false }));
  test('on a tablet and on a desktop, «Antes» lies on nothing of the map', async () => {
    const screens = [[768, 1024, true], [834, 1112, false], [1000, 800, false], [1440, 900, false]];
    for (const [width, height, hasTouch] of screens) for (const map of ['antiguo', 'cortina']) await on({ viewport: { width, height }, hasTouch }, `t=-518.5&mapa=${map}`, async (page) => {
      await page.waitForFunction(() => window.BE.mapa.gl?.loaded(), null, { timeout: 30000 });
      for (const [tipo, id] of [['persona', 'pablo'], ['lugar', 'listra']]) {
        await page.evaluate((sel) => { window.BE.setT(-518.5); window.BE.seleccionar(sel); }, { tipo, id });
        await page.locator('#fecha-antes').waitFor();
        await frames(page);
        await frames(page);
        const over = await page.evaluate(() => {
          const r = document.getElementById('fecha-antes').getBoundingClientRect();
          return [...document.querySelectorAll('.cortina-tag, .mientras, .modos, #reunion-boton, .maplibregl-ctrl')].filter((x) => { const q = x.getBoundingClientRect(); return q.width && x.checkVisibility() && q.left < r.right && r.left < q.right && q.top < r.bottom && r.top < q.bottom; }).map((x) => x.id || x.className);
        });
        assert.deepEqual(over, [], `${width} px, ${map}, ${id}`);
      }
    });
  });
  test('on a phone «Antes» is clear of the buttons on the map, and gives way to «Ahora mismo»', () => on(PHONE, 't=-518.5', async (page) => {
    await page.evaluate(() => window.BE.seleccionar({ tipo: 'persona', id: 'pablo' }));
    const button = page.locator('#fecha-antes');
    await button.waitFor();
    await frames(page);
    const covered = await button.evaluate((b) => {
      const r = b.getBoundingClientRect(), hit = (x, y) => b.contains(document.elementFromPoint(x, y));
      return [[r.left + 4, r.top + 4], [r.right - 4, r.top + 4], [r.left + 4, r.bottom - 4], [r.right - 4, r.bottom - 4]].filter(([x, y]) => !hit(x, y)).length;
    });
    assert.equal(covered, 0, 'something covers a corner of it');
    const over = await button.evaluate((b) => { const r = b.getBoundingClientRect(); return [...document.querySelectorAll('.modos, #reunion-boton, .maplibregl-ctrl')].filter((x) => { const q = x.getBoundingClientRect(); return q.width && q.left < r.right && r.left < q.right && q.top < r.bottom && r.top < q.bottom; }).map((x) => x.className || x.id); });
    assert.deepEqual(over, []);
    await page.locator('#linea-fecha').click();
    await page.locator('#ahora-boton').click();
    await frames(page);
    assert.equal(await button.isVisible(), false, 'it lies on the table of «Ahora mismo»');
  }));
  test('+ and − do not reach the map from a menu, a dialog or a view that is open, and do beside a reading', () => on(DESKTOP, 'sel=lugar:listra', async (page) => {
    await page.waitForFunction(() => window.BE.mapa.gl?.loaded(), null, { timeout: 30000 });
    await page.evaluate(() => { window.__zooms = 0; for (const k of ['zoomIn', 'zoomOut']) window.BE.mapa.gl[k] = () => { window.__zooms += 1; }; });
    const zooms = async () => { await page.keyboard.press('+'); await page.keyboard.press('-'); return page.evaluate(() => { const n = window.__zooms; window.__zooms = 0; return n; }); };
    const blur = () => page.evaluate(() => document.activeElement.blur());
    for (const [button, thing] of [['#linea-menu-boton', '#linea-menu'], ['#estudio-boton', '#estudio-menu'], ['#fecha', '#date-picker']]) {
      await page.locator(button).click();
      await page.locator(thing).waitFor();
      assert.equal(await zooms(), 0, `${thing} is open`);
      await page.keyboard.press('Escape');
    }
    for (const [name, open] of Object.entries({ grafo: () => window.BE.grafo.abrir('pablo'), conexion: () => window.BE.conexion.abrir('persona:pablo', 'persona:timoteo'), sincronia: () => window.BE.sincronia.alternar(true) })) {
      await page.evaluate(open);
      await page.locator(`#vista-${name}`).waitFor();
      await blur();
      assert.equal(await zooms(), 0, `#vista-${name} is open`);
      await page.keyboard.press('Escape');
    }
    await page.evaluate(() => window.BE.lectura.abrir('eze-7-8'));
    await page.locator('#vista-lectura button:visible').first().focus();
    assert.equal(await zooms(), 0, 'the focus is in the reading');
    await blur();
    assert.equal(await zooms(), 2, 'the map is in sight beside the reading');
  }));
  test('from the card, Space scrolls it and + and − change the map; time starts from the time line', () => on(DESKTOP, 'sel=lugar:listra', async (page) => {
    await page.waitForFunction(() => window.BE.mapa.gl?.loaded(), null, { timeout: 30000 });
    const now = () => page.evaluate(() => ({ top: document.getElementById('panel-cuerpo').scrollTop, zoom: window.BE.mapa.gl.getZoom(), play: window.BE.E.play }));
    await page.locator('#panel-cuerpo').focus();
    const before = await now();
    await page.keyboard.press('Space');
    await page.waitForFunction(() => document.getElementById('panel-cuerpo').scrollTop > 50);
    assert.equal((await now()).play, false, 'Space on the card started time');
    await page.keyboard.press('+');
    await page.waitForFunction((z) => window.BE.mapa.gl.getZoom() > z + 0.5, before.zoom);
    await page.waitForFunction(() => !window.BE.mapa.gl.isMoving());
    const near = (await now()).zoom;
    await page.keyboard.press('-');
    await page.waitForFunction((z) => window.BE.mapa.gl.getZoom() < z - 0.5, near);
    await page.locator('#pista').focus();
    await page.keyboard.press('Space');
    assert.equal((await now()).play, true, 'Space on the time line does not start time');
  }));
  test('«Ahora mismo» and «¿Quién había en un lugar?» take the focus, close with Escape and give it back', () => on(DESKTOP, 't=50.3', async (page) => {
    const focus = () => page.evaluate(() => { const a = document.activeElement; return a.id || a.closest('.vista')?.id; });
    await page.locator('#ahora-boton').focus();
    await page.keyboard.press('Enter');
    assert.equal(await focus(), 'vista-ahora');
    await page.evaluate(() => window.BE.setT(60.5));
    await frames(page);
    assert.equal(await focus(), 'vista-ahora', 'a new date took the focus away');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#vista-ahora').isVisible(), false);
    assert.equal(await focus(), 'ahora-boton');
    await page.evaluate(() => { document.getElementById('panel-cuerpo').insertAdjacentHTML('afterbegin', '<button id="opens" data-sinc-abrir="potencia-romana" data-sinc-lugar="jerusalen">x</button>'); document.getElementById('opens').focus(); });
    await page.keyboard.press('Enter');
    assert.equal(await focus(), 'vista-sincronia');
    assert.equal(await page.evaluate(() => document.getElementById('linea-cuerpo').inert), true, 'Tab goes under the view');
    // The name of a bar says whose it is.
    const bars = await page.evaluate(() => [...document.querySelectorAll('#vista-sincronia .sinc-estancia')].map((b) => [b.closest('.sinc-fila').querySelector('.sinc-nombre button').dataset.sel, b.getAttribute('aria-label')]));
    assert.ok(new Set(bars.map(([who]) => who)).size > 5);
    const owner = new Map();
    for (const [who, name] of bars) { assert.ok(!owner.has(name) || owner.get(name) === who, `«${name}» names two people`); owner.set(name, who); }
    assert.ok(bars.some(([who, name]) => who === 'persona:pedro' && /^Pedro en Jerusalén, /.test(name)), JSON.stringify(bars.slice(0, 5)));
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#vista-sincronia').isVisible(), false);
    assert.equal(await focus(), 'opens');
    assert.equal(await page.evaluate(() => document.getElementById('linea-cuerpo').inert), false);
  }, { map: false }));
  test('the heading of «Ahora mismo» has the day that the data give, at any scale', () => on(DESKTOP, 't=-605.4107&v=40', async (page) => {
    assert.match(await page.locator('#panel .be-card__title').first().textContent(), /^10 de ab \(julio-agosto\) de 607 a\.e\.c\. ·/);
  }, { map: false }));
  test('from «Acerca de», «Volver al mapa» brings back the frame of the map and the place of the card; a link of the start page leads to the map', () => on(DESKTOP, 'sel=viaje:primer-viaje', async (page) => {
    await page.waitForFunction(() => window.BE.mapa.gl?.loaded() && !window.BE.mapa.gl.isMoving(), null, { timeout: 30000 });
    const frame = () => page.evaluate(() => { const m = window.BE.mapa.gl, c = m.getCenter(); return [c.lng, c.lat, m.getZoom()].map((x) => +x.toFixed(2)); });
    await page.evaluate(() => window.BE.mapa.gl.jumpTo({ center: [33, 29], zoom: 5.5 }));
    await page.evaluate(() => { document.getElementById('panel-cuerpo').scrollTop = 500; });
    const was = await frame();
    await page.waitForTimeout(400);
    await Promise.all([page.waitForURL(/acerca/), page.locator('#acerca').click()]);
    await Promise.all([page.waitForURL(/index\.html/), page.locator('a.be-btn[data-volver]').click()]);
    await page.waitForFunction(() => window.BE?.mapa?.gl?.loaded() && document.getElementById('panel-cuerpo').scrollTop > 0, null, { timeout: 30000 });
    assert.deepEqual(await frame(), was);
    assert.equal(await page.evaluate(() => document.getElementById('panel-cuerpo').scrollTop), 500);
    await page.goto(`${base}calendario.html#desde=${encodeURIComponent('t=50.3000&sel=lugar:corinto&portada=1')}`);
    await Promise.all([page.waitForURL(/index\.html/), page.locator('a.be-btn[data-volver]').click()]);
    await page.waitForFunction(() => window.BE?.E.sel);
    assert.equal(await page.evaluate(() => window.BE.portada.abierta), false, 'the way back to the map led to the start page');
  }));
  /** `cases`: [address, year asked for in the search, does the card stay?]. A closed card comes back with Back. */
  const askYears = async (cases) => {
    for (const [hash, asked, stays] of cases) await on(DESKTOP, hash, async (page) => {
      const before = await view(page);
      assert.ok(before.sel, `${hash}: nothing is open, this proves nothing`);
      const after = await go(page, asked);
      assert.equal(Math.floor(after.t), (/a\.e\.c/.test(asked) ? 1 - parseInt(asked, 10) : parseInt(asked, 10)), hash);
      assert.equal(after.sel, stays ? before.sel : null, `${hash} -> ${asked}`);
      if (stays) return;
      await page.waitForFunction(() => !location.hash.includes('sel='));
      await page.goBack();
      await page.waitForFunction((s) => window.BE.E.sel && window.BE.selTexto(window.BE.E.sel) === s, before.sel);
    });
  };
  test('a bare year from the search closes a card of another time, and keeps the ones of that year and the ones without dates', () => askYears([
      ['sel=parada:primeros-anos-de-pablo/3&t=35.5', '607 a.e.c.', false], ['sel=persona:pablo&t=50.3', '607 a.e.c.', false], ['sel=recorrido:pedro&paso=2', '607 a.e.c.', true],
      ['sel=persona:pablo&t=40.3', '50 e.c.', true], ['sel=periodo:potencia-asiria&t=-700', '900 a.e.c.', true], ['sel=lugar:corinto&t=50.3', '607 a.e.c.', true],
  ]));
  test('a bare year closes a stop of another time on any journey, not only on those of Pablo', () => askYears([
    ['sel=parada:viaje-de-jonas/1&t=-843.5', '50 e.c.', false], ['sel=parada:viaje-de-jonas/1&t=-843.5', '844 a.e.c.', true],
  ]));
  test('a card with an approximate date stays with a year up to ten away, and closes with a far one', () => askYears([
    ['sel=evento:jonas-predica-en-ninive&t=-843.5', '843 a.e.c.', true], ['sel=evento:jonas-predica-en-ninive&t=-843.5', '854 a.e.c.', true], ['sel=evento:jonas-predica-en-ninive&t=-843.5', '855 a.e.c.', false],
    ['sel=parada:viaje-a-roma/4&t=58.7', '59 e.c.', true], ['sel=parada:viaje-a-roma/4&t=58.7', '80 e.c.', false],
  ]));
  test('«Ayuda» links «Pendiente de verificar» to the same page as «Acerca de»', () => on(DESKTOP, START, async (page) => {
    const about = /href="([^"]+)"[^>]*>Pendiente de verificar</.exec(fs.readFileSync(path.join(SITE_DIR, 'acerca.html'), 'utf8'))[1];
    await page.evaluate(() => window.BE.openHelp());
    const link = page.locator('#fechas-ayuda a', { hasText: 'Pendiente de verificar' });
    await link.waitFor();
    assert.equal(await link.getAttribute('href'), about);
    assert.equal(await link.getAttribute('rel'), 'noopener');
  }));
  test('«?» opens «Ayuda» and is in its list of keys; in a box it is a letter, and Escape gives the focus back', () => on(DESKTOP, 'sel=lugar:listra&t=48.5', async (page) => {
    const help = page.locator('#fechas-ayuda');
    await page.locator('#q').focus();
    await page.keyboard.press('?');
    assert.equal(await page.locator('#q').inputValue(), '?');
    assert.equal(await help.isVisible(), false, 'it opened from the search box');
    await page.keyboard.press('Escape');
    await page.locator('#panel [data-compartir-ficha]').focus();
    await page.keyboard.press('?');
    await help.waitFor();
    assert.ok((await help.locator('dt').allTextContents()).includes('?'), 'the key is not in the list');
    await page.keyboard.press('Escape');
    assert.equal(await help.isVisible(), false);
    assert.equal(await page.evaluate(() => document.activeElement.matches('#panel [data-compartir-ficha]')), true, 'the focus is lost');
    await page.keyboard.press('Enter');
    await page.locator('#be-share-menu').waitFor();
    await page.keyboard.press('?');
    assert.equal(await help.isVisible(), false, 'it opened behind an open menu');
  }));
});
