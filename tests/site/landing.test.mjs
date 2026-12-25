// The landing («Entra por una pregunta», site/js/portada.js), tested in a real headless browser: it paints first, its
// box answers with the site's own search, every control lands where it says with one history entry and one Back
// returns to it, «Seguir donde lo dejaste», «Mis notas» and «Olvidar esta vista», the reading settings, and what it does before the data and
// when the data fails.
//
// Run from the root of the repository, one browser at a time:
//   node --test --test-concurrency=1 tests/site/landing.test.mjs
// Needs playwright-core with a Chromium (importable, or PLAYWRIGHT_CORE=<path to playwright-core>). It uses
// site/data.json when it exists, BE_DATA_FILE=<data.json> when given, or builds the data into a temporary directory
// with python3 scripts/build.py. BE_SITE_DIR=<dir> tests another copy of the site (a checkout of main is the control).
// Hosts other than the local server are blocked, so the map itself does not load: the map's framing is checked by
// hand (site/README.md, «Portada»).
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
const PHONE = { viewport: { width: 430, height: 900 }, isMobile: true, hasTouch: true };

function loadChromium() {
  const req = createRequire(import.meta.url);
  const tries = [process.env.PLAYWRIGHT_CORE, 'playwright-core', 'playwright'].filter(Boolean);
  for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
    if (dir.endsWith(path.join('node_modules', '.bin'))) tries.push(path.join(dir, '..', 'playwright-core'), path.join(dir, '..', 'playwright'));
  }
  for (const t of tries) { try { const m = req(t); if (m.chromium) return m.chromium; } catch { /* next */ } }
  throw new Error('playwright-core not found: run with `npx -y -p playwright-core@1 node --test tests/site/landing.test.mjs`.');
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

let browser, server, base, tmp, statsFile;
before(async () => {
  let data = process.env.BE_DATA_FILE ? path.resolve(process.env.BE_DATA_FILE) : path.join(SITE_DIR, 'data.json');
  if (!fs.existsSync(data)) {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'be-landing-'));
    execFileSync('python3', [path.join(ROOT, 'scripts/build.py'), '--salida', tmp], { cwd: ROOT, stdio: 'pipe' });
    data = path.join(tmp, 'data.json');
  }
  statsFile = path.join(path.dirname(data), 'stats.json');   // build.py writes it beside data.json
  server = await serve(SITE_DIR, data);
  base = `http://127.0.0.1:${server.address().port}/`;
  const chromium = loadChromium();
  const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  try { browser = await chromium.launch({ headless: true, args }); }
  catch { browser = await chromium.launch({ headless: true, args, channel: 'chrome' }); }
});
afterEach(async () => { for (const c of browser?.contexts() || []) await c.close().catch(() => {}); });
after(async () => { await browser?.close(); server?.close(); if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); });

async function openPage(screen = DESKTOP, { hash = '', storage = null, route = null, wait = true } = {}) {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...screen });
  context.setDefaultTimeout(8000);
  // A slow device on demand: with window.__lento = ms, every frame is painted that much later (the map loading, a
  // mid-range phone).
  await context.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => raf(() => { if (window.__lento) setTimeout(() => cb(performance.now()), window.__lento); else cb(performance.now()); });
  });
  if (storage) await context.addInitScript((s) => { if (!sessionStorage.getItem('be-init')) { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); sessionStorage.setItem('be-init', '1'); } }, storage);
  const page = await context.newPage();
  page.pageErrors = [];
  page.on('pageerror', (e) => page.pageErrors.push(e.message));
  await page.route((url) => !url.href.startsWith(base), (r) => r.abort());
  if (route) await page.route(/\/data(\.core)?\.json/, route);   // the core, or data.json when there is no core
  await page.goto(`${base}index.html${hash ? `#${hash}` : ''}`);
  if (wait) { await page.waitForFunction(() => window.BE?.D && window.__be, null, { timeout: 30000 }); await page.waitForTimeout(400); }
  return page;
}
const state = (page) => page.evaluate(() => ({
  up: document.documentElement.classList.contains('be-con-portada'), hash: decodeURIComponent(location.hash), hist: history.length,
  sel: window.BE.E?.sel ? `${window.BE.E.sel.tipo}:${window.BE.E.sel.id}` : null, t: window.BE.E?.t,
  focus: document.activeElement?.dataset?.p || document.activeElement?.id || '', q: document.querySelector('#portada-q').value,
  inert: document.querySelectorAll('#app > [inert]').length,
}));
const rows = (page) => page.$$eval('#portada-lista [role="option"]', (ls) => ls.map((l) => ({ forma: l.querySelector('use')?.getAttribute('href'), tit: l.querySelector('.portada-op__tit').textContent, meta: l.querySelector('.portada-op__meta')?.textContent || '', fecha: l.querySelector('.portada-fecha')?.textContent || '' })));
async function type(page, text) {
  const q = page.locator('#portada-q');
  await q.fill('');
  await q.pressSequentially(text, { delay: 5 });
  await page.waitForTimeout(100);
}
/** Waits for the page to settle after a press or a Back: two painted frames (every painter, the history's too, has seen
    the change) and base.js's address written. It waits on those, never on a fixed time; the assertions come after. */
async function settle(page) {
  // Two frames asked for now run after the frames the press already asked for, slow or not.
  await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
  await page.waitForFunction(() => window.BE?.D && location.hash === `#${window.BE.textoHash()}`, null, { timeout: 3000 }).catch(() => {});
}

test('a cold open shows the landing over an inert site; an address opens its view and no landing', async () => {
  const page = await openPage();
  const s = await state(page);
  assert.equal(s.up, true);
  assert.match(s.hash, /portada=1/);
  assert.ok(s.inert >= 5, `only ${s.inert} parts of the site are inert`);
  assert.equal(await page.locator('#vista-portada h1').count(), 1);
  assert.equal((await page.locator('#vista-portada h1').textContent()).trim(), '¿Dónde y cuándo pasó lo que estás leyendo?');
  assert.ok(await page.locator('#vista-portada').isVisible());
  const shared = await openPage(DESKTOP, { hash: 'sel=persona:pedro&t=30.5000' });
  const t = await state(shared);
  assert.equal(t.up, false);
  assert.equal(t.sel, 'persona:pedro');
  assert.equal(t.inert, 0);
  assert.equal(await shared.locator('#vista-portada').isVisible(), false);
  assert.deepEqual([...page.pageErrors, ...shared.pageErrors], []);
});

test('the landing paints the figures build.py counts for the README badges', async (t) => {
  // stats.json comes from scripts/build.py, not from portada.js: if the landing counted every source again (3321
  // instead of the cited ones), or a figure went missing, the painted sentence would differ.
  if (!fs.existsSync(statsFile)) { t.skip(`${statsFile} is missing: build the data with python3 scripts/build.py`); return; }
  const st = JSON.parse(fs.readFileSync(statsFile, 'utf8'));
  const n = (k) => st[k].toLocaleString('es');
  const page = await openPage();
  assert.equal((await page.locator('#portada-cifras').textContent()).trim(),
    `${n('eventos')} sucesos, ${n('lugares')} lugares y ${n('personas')} personas, enlazados a ${n('fuentes')} fuentes y a ${n('capitulos')} capítulos de la Biblia.`);
  assert.deepEqual(page.pageErrors, []);
});

test('on a cold open the keys scroll the landing and never drive the site behind it', async () => {
  const page = await openPage();
  const t0 = (await state(page)).t;
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'vista-portada');
  await page.keyboard.press('PageDown');
  await page.waitForFunction(() => document.querySelector('#vista-portada').scrollTop > 0);
  for (const k of ['Space', 'ArrowRight', 't', 'Escape']) await page.keyboard.press(k);
  await page.waitForTimeout(300);
  const s = await page.evaluate(() => ({ play: window.BE.E.play, t: window.BE.E.t, grande: /linea=grande/.test(location.hash), up: document.documentElement.classList.contains('be-con-portada') }));
  assert.deepEqual(s, { play: false, t: t0, grande: false, up: true });
});

test('the box answers with the shape, the type word and the date of each result', async () => {
  const page = await openPage();
  await type(page, 'Corin');
  const rs = await rows(page);
  assert.ok(rs.length >= 3 && rs.length <= 7, `${rs.length} rows`);
  assert.deepEqual([rs[0].tit, rs[0].forma], ['Corinto', '#f-lugar']);
  assert.match(rs[0].meta, /^lugar/);
  for (const r of rs.filter((x) => !/^Ver los/.test(x.tit))) { assert.ok(r.forma, `${r.tit} has no shape`); assert.match(r.meta, /^(persona|lugar|suceso|periodo|capítulo|libro|carta|viaje|hallazgo|recorrido|parada|fecha|pregunta|mes hebreo)\b/, r.tit); }
  assert.ok(rs.some((r) => r.fecha), 'no row has a date');
  assert.match(await page.locator('#portada-estado').textContent(), /^\d+ sugerencias?$/);
  assert.equal(await page.locator('#portada-q').getAttribute('aria-expanded'), 'true');
  // The date goes once, in its pill: an event's line does not repeat it in other words («36 e.c.» and «c. 36 e.c.»).
  for (const q of ['Pedro', 'última plaga']) {
    await type(page, q);
    const sucesos = (await rows(page)).filter((r) => /^suceso/.test(r.meta));
    assert.ok(sucesos.length, `${q}: no event rows`);
    for (const r of sucesos) { assert.ok(r.fecha, `${r.tit} has no pill`); assert.doesNotMatch(r.meta, /\d/, `${r.tit}: «${r.meta}» and «${r.fecha}»`); }
  }
  await type(page, 'Jerusalén 33');
  assert.equal((await rows(page))[0].tit, 'Jerusalén en 33 e.c.');
  await type(page, 'Juan 3');
  assert.deepEqual([(await rows(page))[0].tit, (await rows(page))[0].forma], ['Juan 3', '#f-texto']);
  await type(page, '607');
  assert.equal((await rows(page))[0].tit, 'Ir a 607 a.e.c.');
  // A place with a year and no era: the year is before Christ when it only fits there, as the bare year.
  for (const q of ['Jerusalén en 607', 'Jerusalén 607']) {
    await type(page, q);
    assert.equal((await rows(page))[0].tit, 'Jerusalén en 607 a.e.c.', q);
  }
  await type(page, 'Jerusalén en 33');
  assert.equal((await rows(page))[0].tit, 'Jerusalén en 33 e.c.');
});

test('a book row shows one date, and choosing it lands on that date', async () => {
  for (const [q, fecha, anio] of [['Romanos', 'c. 56 e.c.', 56], ['éxodo', '1657 a.e.c. - 1512 a.e.c.', -1656], ['Hechos', 'c. 33-61 e.c.', 33]]) {
    const page = await openPage();
    await type(page, q);
    const r = (await rows(page))[0];
    assert.equal(r.forma, '#f-texto', q);
    assert.equal(r.fecha, fecha, `${q}: pill ${r.fecha}`);
    assert.doesNotMatch(r.meta, /e\.c\./, `${q}: the line repeats a date: ${r.meta}`);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.BE.E.sel?.tipo === 'libro');
    assert.equal(Math.floor((await state(page)).t), anio, q);
  }
});

test('the keyboard: arrows move, Escape closes the list and then clears the box, and neither enters the map', async () => {
  const page = await openPage();
  await type(page, 'Pablo');
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowUp');
  assert.equal(await page.locator('#portada-lista .portada-op--activa').getAttribute('data-i'), '1');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#portada-lista').isVisible(), false);
  assert.equal(await page.locator('#portada-q').inputValue(), 'Pablo');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#portada-q').inputValue(), '');
  assert.equal((await state(page)).up, true);
  const before = await state(page);
  await type(page, 'zzzz');
  await page.keyboard.press('Enter');
  await settle(page);
  const s = await state(page);
  assert.equal(s.up, true);
  assert.equal(s.hist, before.hist);
  assert.match(await page.locator('#portada-lista').textContent(), /No encontramos «zzzz»/);
});

test('the list is a real listbox: the active option exists, no options is no listbox, and the phone counts what it shows', async () => {
  const page = await openPage();
  await type(page, 'Pablo');
  await page.keyboard.press('ArrowDown');
  const id = await page.locator('#portada-q').getAttribute('aria-activedescendant');
  assert.equal(await page.locator(`#${id}[role="option"][aria-selected="true"]`).count(), 1, id);
  await type(page, 'zzzz');
  assert.equal(await page.locator('#portada-q').getAttribute('aria-activedescendant'), null);
  assert.equal(await page.locator('#portada-q').getAttribute('aria-expanded'), 'false');
  assert.equal(await page.locator('#portada-lista').getAttribute('role'), 'none');
  // Leaving the box and coming back before the blur timer ends keeps the list open.
  await type(page, 'Corin');
  await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab'); await page.keyboard.type('t');
  await page.waitForTimeout(300);
  assert.ok(await page.locator('#portada-lista').isVisible());
  assert.equal(await page.locator('#portada-q').getAttribute('aria-expanded'), 'true');
  const phone = await openPage(PHONE);
  await type(phone, 'Corin');
  const n = await phone.locator('#portada-lista [role="option"]').count();
  assert.match(await phone.locator('#portada-estado').textContent(), new RegExp(`^${n} de \\d+ sugerencias$`));
});

test('each example chip gives what typing it and pressing Enter gives', async () => {
  for (const [p, text] of [['ej-pedro', 'Pedro'], ['ej-hechos-16', 'Hechos 16'], ['ej-607', '607 a.e.c.']]) {
    const a = await openPage();
    await a.locator(`[data-p="${p}"]`).click();
    await settle(a);
    const b = await openPage();
    await type(b, text);
    await b.keyboard.press('Enter');
    await settle(b);
    const [sa, sb] = [await state(a), await state(b)];
    assert.equal(sa.up, false, p);
    assert.equal(sa.sel, sb.sel, `${p}: ${sa.sel} vs ${sb.sel}`);
    assert.equal(Math.floor(sa.t), Math.floor(sb.t), p);
  }
});

test('every kind of control lands where it says, adds one entry, and one Back returns with the focus on it', async () => {
  const cases = [
    ['ir', (s) => s.sel === null && Math.floor(s.t) === 50],
    ['ej-pedro', (s) => s.sel === 'persona:pedro'],
    ['tarjeta-1', (s) => s.sel === null && Math.floor(s.t) === -519],
    ['tarjeta-2', (s) => /conexion=persona:loida~persona:pablo/.test(s.hash)],
    ['tarjeta-3', (s) => /leer=hch-16/.test(s.hash)],
    ['mas-2', (s) => s.sel === 'carta:1-tesalonicenses' && /cartas=todas/.test(s.hash)],
    ['era-destierro-y-regreso', (s) => s.sel === 'periodo:destierro-y-regreso' && Math.floor(s.t) === -606],
    ['linea-completa', (s) => /v=4125/.test(s.hash)],
    ['rec-pedro', (s) => s.sel === 'recorrido:pedro' && /paso=1/.test(s.hash)],
  ];
  for (const [p, ok] of cases) {
    const page = await openPage();
    if (p.startsWith('mas-')) await page.locator('.portada-mas summary').click();
    const typed = p === 'ir' ? '' : 'texto';   // «Ver en el mapa» with the box empty is the plain way in
    await page.evaluate((s) => { document.querySelector('#portada-q').value = s; }, typed);   // typed earlier, list closed
    const before = await state(page);
    await page.locator(`[data-p="${p}"]`).click();
    await settle(page);
    const s = await state(page);
    assert.equal(s.up, false, p);
    assert.ok(ok(s), `${p} landed on ${JSON.stringify(s)}`);
    assert.equal(s.hist, before.hist + 1, `${p} added ${s.hist - before.hist} entries`);
    await page.goBack();
    await settle(page);
    const b = await state(page);
    assert.equal(b.up, true, `${p}: one Back did not return to the landing`);
    assert.equal(b.focus, p, `${p}: focus on ${b.focus}`);
    assert.equal(b.q, typed, p);
    assert.equal(b.inert, before.inert, p);
    if (p === 'rec-pedro') await (await openPage(DESKTOP, { hash: 'sel=recorrido:pedro&paso=1' })).locator('.follow__at', { hasText: /^1 de \d+$/ }).waitFor();
    assert.deepEqual(page.pageErrors, [], p);
  }
});

test('a search row enters with one entry; Back gives the box back with its text, and the phone gives its button', async () => {
  for (const screen of [DESKTOP, PHONE]) {
    const page = await openPage(screen);
    await type(page, 'Corin');
    const before = await state(page);
    await page.keyboard.press('Enter');
    await settle(page);
    const s = await state(page);
    assert.equal(s.sel, 'lugar:corinto');
    assert.equal(s.hist, before.hist + 1);
    await page.goBack();
    await settle(page);
    const b = await state(page);
    assert.equal(b.up, true);
    assert.equal(b.q, 'Corin');
    assert.equal(b.focus, screen === PHONE ? 'ir' : 'portada-q');
  }
});

test('clicking or tapping any row enters that row, not the first', async () => {
  for (const screen of [DESKTOP, PHONE]) {
    const page = await openPage(screen);
    await type(page, 'Corin');
    const r = (await rows(page))[1];
    const row = page.locator('#portada-lista [data-i="1"]');
    if (screen === PHONE) await row.tap(); else await row.click();
    await settle(page);
    const s = await state(page);
    assert.equal(s.up, false);
    assert.equal(await page.evaluate(() => window.BE.nombreSel(window.BE.E.sel)), r.tit, `${screen === PHONE ? 'tap' : 'click'} on row 2`);
  }
});

test('on a slow device one press still adds one entry, and one Back returns', async () => {
  // Every frame 1 s late: the first frame of the destination comes long after the press, as with the map loading.
  const cases = [
    ['ej-pedro', (s) => s.sel === 'persona:pedro'],
    ['tarjeta-1', (s) => s.sel === null && Math.floor(s.t) === -519],
    ['tarjeta-2', (s) => /conexion=persona:loida~persona:pablo/.test(s.hash)],
    ['era-destierro-y-regreso', (s) => s.sel === 'periodo:destierro-y-regreso'],
    ['rec-pedro', (s) => s.sel === 'recorrido:pedro' && /paso=1/.test(s.hash)],
    ['q:Pedro', (s) => s.sel === 'persona:pedro'],
  ];
  for (const [p, ok] of cases) {
    const page = await openPage(PHONE);
    const before = await state(page);
    await page.evaluate(() => { window.__lento = 1000; });
    if (p.startsWith('q:')) { await type(page, p.slice(2)); await page.keyboard.press('Enter'); }
    else await page.locator(`[data-p="${p}"]`).tap();
    await settle(page);
    const s = await state(page);
    assert.ok(ok(s), `${p} landed on ${JSON.stringify(s)}`);
    assert.equal(s.hist, before.hist + 1, `${p} added ${s.hist - before.hist} entries`);
    await page.goBack();
    await settle(page);
    assert.equal((await state(page)).up, true, `${p}: one Back did not return to the landing`);
    assert.deepEqual(page.pageErrors, [], p);
  }
  // The logo from a view with a selection: one entry, and one Back gives the selection again.
  const page = await openPage(DESKTOP, { hash: 'sel=persona:pablo&t=34.5000' });
  const before = await state(page);
  await page.evaluate(() => { window.__lento = 1000; });
  await page.locator('#inicio').click();
  await settle(page);
  assert.equal((await state(page)).up, true);
  assert.equal((await state(page)).hist, before.hist + 1, 'the logo added more than one entry');
  await page.goBack();
  await settle(page);
  const b = await state(page);
  assert.deepEqual([b.up, b.sel], [false, 'persona:pablo']);
});

test('Back before the data: the landing comes back without «Abriendo el mapa…», and nothing throws', async () => {
  let release;
  const gate = new Promise((ok) => { release = ok; });
  const page = await openPage(DESKTOP, { wait: false, route: async (r) => { await gate; await r.continue(); } });
  await page.locator('[data-p="ej-pedro"]').click();
  assert.match(await page.locator('#portada-aviso').textContent(), /Abriendo el mapa/);
  await page.goBack();
  await page.waitForFunction(() => /portada=1/.test(location.hash));
  await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
  assert.deepEqual(page.pageErrors, [], 'Back before the data applied an address with no data');
  assert.equal(await page.locator('#portada-aviso').textContent(), '');
  assert.equal(await page.locator('#vista-portada [aria-busy="true"]').count(), 0);
  release();
  await page.waitForFunction(() => window.BE?.D && window.__be, null, { timeout: 30000 });
  await settle(page);
  const s = await state(page);
  assert.deepEqual([s.up, s.sel], [true, null]);
  assert.equal(await page.locator('#portada-aviso').textContent(), '');
  assert.deepEqual(page.pageErrors, []);
});

test('«Seguir donde lo dejaste» holds the last view, applies it exactly, and «Olvidar esta vista» forgets it, with a way back', async () => {
  const page = await openPage(DESKTOP, { hash: 'sel=lugar:corinto&t=50.5000' });
  await page.evaluate(() => { window.BE.seleccionar({ tipo: 'persona', id: 'pablo' }, { mover: false, encuadrar: false }); });
  await page.waitForFunction(() => /sel=persona:pablo/.test(localStorage.getItem('biblical-atlas:ultima') || ''));
  const guardado = JSON.parse(await page.evaluate(() => localStorage.getItem('biblical-atlas:ultima')));
  assert.match(guardado.hash, /sel=persona:pablo/);
  assert.match(guardado.texto, /Pablo/);
  const back = await page.context().newPage();
  await back.route((url) => !url.href.startsWith(base), (r) => r.abort());
  await back.goto(`${base}index.html`);
  await back.waitForFunction(() => window.BE?.D && window.__be, null, { timeout: 30000 });
  const seguir = back.locator('[data-p="seguir"]');
  assert.ok(await seguir.isVisible());
  assert.match(await seguir.textContent(), /Seguir donde lo dejaste/);
  await seguir.click();
  await settle(back);
  assert.equal(`#${decodeURIComponent(await back.evaluate(() => window.BE.textoHash()))}`.includes('sel=persona:pablo'), true);
  assert.equal((await state(back)).sel, 'persona:pablo');
  await back.goBack();
  await settle(back);
  const kept = () => back.evaluate(() => localStorage.getItem('biblical-atlas:ultima'));
  const view = await kept();
  assert.equal(await back.locator('[data-p="notas"]').count(), 0, 'no notes, no button');
  await back.locator('[data-p="olvidar"]').click();
  assert.equal(await kept(), null);
  assert.equal(await seguir.count(), 0);
  await back.keyboard.press('Enter');   // the keyboard is on «Deshacer»
  assert.equal(await kept(), view);
  assert.ok(await seguir.isVisible());
  // «Deshacer» lasts until the page is left.
  await back.locator('[data-p="olvidar"]').click();
  await back.locator('[data-p="tarjeta-2"]').click();
  await settle(back);
  await back.evaluate(() => localStorage.removeItem('biblical-atlas:ultima'));
  await back.goBack();
  await settle(back);
  assert.equal(await back.locator('[data-p="deshacer"]').count(), 0);
});

test('the question on Judá opens the map close to Jerusalén, whose name can be read, and the address keeps it', async () => {
  for (const viewport of [DESKTOP.viewport, { width: 390, height: 844 }]) {
    const page = await openPage({ viewport, isMobile: viewport.width < 760, hasTouch: viewport.width < 760 });
    await page.locator('[data-p="tarjeta-1"]').click();
    await page.waitForFunction(() => window.__be.map?.getZoom() > 7.2 && !window.__be.map.isMoving(), null, { timeout: 30000 });
    await page.waitForTimeout(1200);   // a jump in time frames the period 300 ms later: it must not
    const seen = () => page.evaluate(() => {
      const { map } = window.__be, { x, y } = map.project([BE.L.jerusalen.lon, BE.L.jerusalen.lat]), box = map.getContainer().getBoundingClientRect();
      const sheet = innerWidth < 760 ? document.querySelector('#panel').getBoundingClientRect().top : box.bottom;
      const shown = (q, word) => [...document.querySelectorAll(q)].some((e) => word.test(e.textContent) && e.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
      // The place and, where the map has room beside its buttons, who governs there; on a phone he is in the card below.
      const name = shown('#mapa .etiqueta', /Jerusalén/) && (innerWidth < 760 || shown('#mapa .viajero-rotulo', /Zorobabel/i));
      return { zoom: map.getZoom(), free: x > box.left && x < box.right && box.top + y > box.top && box.top + y < sheet, name, hash: location.hash };
    });
    const s = await seen();
    assert.ok(s.zoom > 7.2 && s.zoom < 8.5 && s.free && s.name, `${viewport.width}: ${JSON.stringify(s)}`);
    assert.match(s.hash, /cerca=jerusalen/);
    // The legend has rows, or it is not there: so close, it had only its title and two arrows.
    // On a phone its button opens it: with nothing to explain it is off.
    const legend = await page.evaluate(() => {
      const box = document.querySelector('#leyenda'), button = document.querySelector('#leyenda-boton');
      const rows = box.querySelectorAll('.leyenda-cuerpo > *').length, tabs = !!box.querySelector('[role="tablist"]');
      const off = button.disabled;
      button.click();
      const open = box.checkVisibility({ visibilityProperty: true });
      if (box.classList.contains('abierta')) button.click();
      return { something: !!rows || tabs, off, open };
    });
    assert.deepEqual(legend, { something: legend.something, off: !legend.something, open: legend.something }, `${viewport.width}: the legend`);
    await page.evaluate(() => window.__be.seleccionar(BE.parseSel('persona:pablo')));
    await page.waitForFunction(() => !location.hash.includes('cerca='));
    await page.context().close();
  }
});

test('the questions on Judá and Babilonia open on their answer, in view without scrolling', async () => {
  for (const viewport of [DESKTOP.viewport, { width: 390, height: 844 }]) {
    for (const [p, words] of [['tarjeta-1', ['Josué', 'Ageo', 'Zacarías']], ['mas-1', ['colonia']]]) {
      const page = await openPage({ viewport, isMobile: viewport.width < 760, hasTouch: viewport.width < 760 });
      if (p.startsWith('mas-')) await page.locator('.portada-mas summary').click();
      await page.locator(`[data-p="${p}"]`).click();
      await settle(page);
      await page.waitForFunction((w) => document.querySelector('#panel-cuerpo').textContent.includes(w), words[0]);
      const hidden = await page.evaluate((ws) => {
        const walk = document.createTreeWalker(document.querySelector('#panel-cuerpo'), NodeFilter.SHOW_TEXT), nodes = [];
        while (walk.nextNode()) nodes.push(walk.currentNode);
        return ws.filter((w) => !nodes.some((n) => {
          const i = n.data.indexOf(w), range = document.createRange();
          if (i < 0) return false;
          range.setStart(n, i); range.setEnd(n, i + w.length);
          // The middle, not the foot: there the touch zone of the name below begins.
          const r = range.getBoundingClientRect(), top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return r.bottom <= document.querySelector('#panel-cuerpo').getBoundingClientRect().bottom && !!top && (top === n.parentElement || top.contains(n));
        }));
      }, words);
      assert.deepEqual(hidden, [], `${p} at ${viewport.width}`);
      await page.context().close();
    }
  }
});

test('someone with notes finds them on the landing: the number, never the text', async () => {
  const page = await openPage(DESKTOP, { hash: 'sel=persona:pedro' });
  await page.evaluate(() => {
    const note = (text) => ({ text, label: 'Una ficha', created: '2026-12-01T10:00:00.000Z', updated: '2026-12-01T10:00:00.000Z' });
    localStorage.setItem('biblical-atlas:notes', JSON.stringify({ format: 'biblical-atlas-notes', version: 1, notes: { 'persona:pedro': note('secreto uno'), 'persona:pablo': note('secreto dos') } }));
  });
  await page.goto(`${base}index.html`);
  await page.waitForFunction(() => window.BE?.D && window.__be);
  const notes = page.locator('[data-p="notas"]');
  assert.equal(await notes.innerText(), 'Mis notas (2)');
  assert.doesNotMatch(await page.locator('#vista-portada').innerText(), /secreto/);
  await notes.click();
  assert.match(await page.locator('dialog[open]').innerText(), /secreto uno/);
  assert.deepEqual(page.pageErrors, []);
});

test('«¿Querías decir…?» opens the only one with that name, and shows the rows when there are several', async () => {
  for (const screen of [DESKTOP, PHONE]) {
    const page = await openPage(screen);
    const before = await state(page);
    await type(page, 'nabucodonsor');
    const s = page.locator('#portada-lista [data-sugerencia]').first();
    if (screen === PHONE) await s.tap(); else await s.click();
    await settle(page);
    const a = await state(page);
    assert.deepEqual([a.up, a.sel, a.hist], [false, 'persona:nabucodonosor-ii', before.hist + 1]);
  }
  const page = await openPage();
  await type(page, 'jeremais');
  await page.locator('#portada-lista [data-sugerencia]').first().click();
  assert.equal((await state(page)).up, true);
  assert.ok((await rows(page)).filter((r) => /^Jeremías/.test(r.tit)).length >= 2, JSON.stringify(await rows(page)));
});

test('a choice of the landing opens at its own time and says where it comes from only while it is made', async () => {
  const page = await openPage();
  await page.evaluate(() => { const f = BE.elegirResultado; BE.elegirResultado = (r) => { window.__from = BE.E.fromStart; return f(r); }; });
  await type(page, 'Pedro');
  await page.keyboard.press('Enter');
  await settle(page);
  assert.deepEqual(await page.evaluate(() => [window.__from, !!BE.E.fromStart]), [true, false]);
  const own = await openPage(DESKTOP, { hash: 'sel=persona:pedro' });
  assert.equal(Math.floor((await state(page)).t), Math.floor((await state(own)).t));
});

test('a person chosen on the landing opens at their own time, not at the date of the map behind it; the search of the map keeps its date', async () => {
  const page = await openPage(DESKTOP, { hash: 'portada=1&t=-605.5000' });
  await type(page, 'Ezequiel');
  await page.locator('#portada-lista [role="option"]:has(use[href="#f-persona"])', { hasText: 'Ezequiel' }).first().click();
  await settle(page);
  const chosen = await state(page), own = await state(await openPage(DESKTOP, { hash: 'sel=persona:ezequiel' }));
  assert.deepEqual([chosen.up, chosen.sel, own.sel], [false, 'persona:ezequiel', 'persona:ezequiel']);
  assert.ok(Math.abs(chosen.t - own.t) < 0.01, `${chosen.t}, and with their own link ${own.t}`);
  // His card: born about 643 a.e.c., taken to Babilonia in 617, a prophet until about 591. The range of the data starts with his prophesying.
  const end = await page.evaluate(() => BE.tramo(BE.PERS.ezequiel.fecha)[1]);
  assert.ok(chosen.t >= -642 && chosen.t < end, `${chosen.t} is not in his life, until ${end}`);
  // On the map the date is the reader's: at a date of Ezequiel's life his card opens there.
  const map = await openPage(DESKTOP, { hash: 't=-605.5000' });
  await map.locator('#q').fill('Ezequiel');
  await map.locator('#resultados .be-result:has(.be-node--persona)', { hasText: 'Ezequiel' }).first().click();
  await settle(map);
  const kept = await state(map);
  assert.deepEqual([kept.sel, kept.t], ['persona:ezequiel', -605.5]);
  assert.deepEqual([...page.pageErrors, ...map.pageErrors], []);
});

test('after another search in the map the box of the landing is empty; «Febe» and Enter open the person', async () => {
  const page = await openPage();
  await type(page, 'Febe');
  await page.keyboard.press('Enter');
  await settle(page);
  assert.equal((await state(page)).sel, 'persona:febe');
  await page.locator('#q').fill('Jonás');
  await page.locator('#resultados [data-i]').first().click();
  await settle(page);
  await page.locator('#inicio').click();
  await settle(page);
  const s = await state(page);
  assert.deepEqual([s.up, s.q], [true, '']);
});

test('the names fail after the page is up: one message with its button, and no «Cargando» beside it', async () => {
  let fail;
  const gate = new Promise((ok) => { fail = ok; });
  const page = await openPage(DESKTOP, { wait: false, route: async (r) => { await gate; await r.abort(); } });
  await type(page, 'Loida');
  assert.match(await page.locator('#portada-lista').textContent(), /Cargando los nombres/);
  fail();
  await page.locator('#portada-aviso [data-atlas-reload]').waitFor({ timeout: 15000 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  assert.doesNotMatch(await page.locator('#vista-portada').innerText(), /Cargando/);
  assert.equal(await page.locator('[data-atlas-reload]:visible').count(), 1);
});

test('the empty box opens the map at c. 50 e.c. also before the data', async () => {
  let release;
  const gate = new Promise((ok) => { release = ok; });
  const page = await openPage(DESKTOP, { wait: false, route: async (r) => { await gate; await r.continue(); } });
  await page.locator('[data-p="ir"]').click();
  release();
  await page.waitForFunction(() => window.BE?.D && !document.documentElement.classList.contains('be-con-portada'), null, { timeout: 30000 });
  assert.equal(Math.floor((await state(page)).t), 50);
  assert.deepEqual(page.pageErrors, []);
});

test('the page itself: free and without an account above the fold, one main area, one hint in both boxes', async () => {
  const hints = new Set();
  for (const width of [390, 820, 1440]) {
    const page = await openPage({ viewport: { width, height: width === 820 ? 1180 : width === 390 ? 844 : 900 } });
    const line = page.locator('.portada-gratis');
    assert.match(await line.innerText(), /Gratis y sin cuenta/);
    assert.equal(await line.locator('a').getAttribute('href'), 'acerca.html');
    const box = await line.boundingBox();
    assert.ok(box.y + box.height <= page.viewportSize().height, `${width}: the line ends at ${box.y + box.height}`);
    assert.equal(await page.getByRole('main').count(), 1, `${width}: main areas`);
    const hint = await page.locator('#portada-q').getAttribute('placeholder');   // closed, that box has no width and no hint
    hints.add(hint);
    await page.evaluate(() => { location.hash = 't=50.3'; });
    await page.waitForFunction(() => !BE.portada.abierta);
    await page.locator('#q').click();   // on a phone the box of the map grows when it is used
    await page.waitForFunction((h) => document.querySelector('#q').placeholder === h, hint);
    hints.add(await page.locator('#q').getAttribute('placeholder'));
    assert.equal(await page.getByRole('main').count(), 1, `${width}: main areas in the map`);
    await page.context().close();
  }
  assert.deepEqual([...hints], ['Nombre, lugar, suceso o año']);
});

test('a reader with no Spanish in the browser gets one line in English, decided before the first paint; nobody else does', async () => {
  for (const [languages, drawn] of [[['en-GB', 'en'], true], [['fr-FR', 'est'], true], [['es-ES', 'es'], false], [['en-US', 'es-MX'], false], [['ca-ES', 'ES'], false], [[], false]]) {
    for (const screen of [DESKTOP, ...[360, 390].map((width) => ({ ...PHONE, viewport: { width, height: 844 } }))]) {
      const context = await browser.newContext({ deviceScaleFactor: 1, ...screen });
      await context.addInitScript((l) => {
        Object.defineProperty(navigator, 'languages', { get: () => l });
        // The class is there before the page has a body, so nothing moves after it is painted.
        new MutationObserver((_, o) => { if (document.body) { window.__early = document.documentElement.classList.contains('be-no-spanish'); o.disconnect(); } }).observe(document, { childList: true, subtree: true });
      }, languages);
      const page = await context.newPage();
      await page.route((url) => !url.href.startsWith(base), (r) => r.abort());
      await page.goto(`${base}index.html`);
      await page.waitForFunction(() => window.BE?.D, null, { timeout: 30000 });
      const line = page.locator('.portada-english'), who = `${languages.join()} ${screen.viewport.width}`;
      assert.equal(await line.isVisible(), drawn, who);
      assert.equal(await page.evaluate(() => window.__early), drawn, `${who}: decided late`);
      if (drawn) {
        assert.equal(await line.getAttribute('lang'), 'en');
        assert.equal(await line.locator('a, button').count(), 0, 'the English version is not launched: no way into it');
        const box = await line.evaluate((e) => ({ h: e.offsetHeight, line: parseFloat(getComputedStyle(e).lineHeight), bottom: e.getBoundingClientRect().bottom }));
        assert.ok(box.h < box.line * 1.5, `${who}: more than one line`);
        assert.ok(box.bottom <= screen.viewport.height, `${who}: below the fold`);
        const link = await page.locator('.portada-gratis a').evaluate((a) => {
          const r = a.getBoundingClientRect(), ys = [];
          for (let y = Math.ceil(r.top); y < r.bottom; y++) if (document.elementFromPoint(r.left + r.width / 2, y) !== a) ys.push(y - r.top);
          return ys;
        });
        assert.deepEqual(link, [], `${who}: the line covers the link`);
      }
      await context.close();
    }
  }
});

test('without JavaScript the notice is at the top of the window', async () => {
  for (const viewport of [DESKTOP.viewport, PHONE.viewport]) {
    const context = await browser.newContext({ viewport, javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(`${base}index.html`);
    const notice = page.getByText(/JavaScript/).first();
    const box = await notice.boundingBox();
    assert.ok(box && box.y >= 0 && box.y + box.height < 200, JSON.stringify(box));
  }
});

test('«Aa» and the moon share their keys with the site, both ways', async () => {
  const page = await openPage();
  await page.locator('#portada-letra').click();
  await page.locator('#portada-reunion').click();
  const k = await page.evaluate(() => [localStorage.getItem('biblical-atlas:pref:letra-grande'), localStorage.getItem('biblical-atlas:pref:reunion'), document.documentElement.className]);
  assert.deepEqual(k.slice(0, 2), ['1', '1']);
  assert.match(k[2], /be-letra-grande/); assert.match(k[2], /be-reunion/);
  assert.equal(await page.locator('#portada-letra').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#reunion-boton').getAttribute('aria-pressed'), 'true');
  await page.locator('[data-p="ir"]').click();
  await settle(page);
  await page.locator('#reunion-boton').click();
  await page.goBack();
  await settle(page);
  assert.equal(await page.locator('#portada-reunion').getAttribute('aria-pressed'), 'false');
  // The first frame of the next visit already has them.
  const next = await openPage(DESKTOP, { storage: { 'biblical-atlas:pref:letra-grande': '1' }, wait: false });
  assert.match(await next.evaluate(() => document.documentElement.className), /be-letra-grande/);
});

test('before the data: a year answers, a name waits and fills, and an early press waits on the landing', async () => {
  let release;
  const gate = new Promise((ok) => { release = ok; });
  const page = await openPage(PHONE, { wait: false, route: async (r) => { await gate; await r.continue(); } });
  await page.locator('#portada-q').waitFor();
  assert.equal((await state(page)).up, true);
  await type(page, '607');
  assert.equal((await rows(page))[0]?.tit, 'Ir a 607 a.e.c.');
  await type(page, 'Pedr');
  assert.match(await page.locator('#portada-lista').textContent(), /Cargando los nombres/);
  await page.locator('#portada-q').fill('');
  await page.locator('[data-p="ej-pedro"]').tap();
  assert.match(await page.locator('#portada-aviso').textContent(), /Abriendo el mapa/);
  assert.equal((await state(page)).up, true);
  release();
  await page.waitForFunction(() => window.BE?.D && !document.documentElement.classList.contains('be-con-portada'), null, { timeout: 30000 });
  const s = await state(page);
  assert.equal(s.sel, 'persona:pedro');
  await page.goBack();
  await settle(page);
  assert.equal((await state(page)).up, true);
  assert.deepEqual(page.pageErrors, []);
});

test('a name typed before the data fills in when the data arrives, without typing again', async () => {
  let release;
  const gate = new Promise((ok) => { release = ok; });
  const page = await openPage(DESKTOP, { wait: false, route: async (r) => { await gate; await r.continue(); } });
  await page.locator('#portada-q').waitFor();
  await type(page, 'Pedr');
  assert.match(await page.locator('#portada-lista').textContent(), /Cargando los nombres/);
  release();
  await page.waitForFunction(() => window.BE?.D, null, { timeout: 30000 });
  await page.waitForTimeout(300);
  assert.ok((await rows(page)).some((r) => r.tit === 'Pedro'), JSON.stringify(await rows(page)));
});

test('without the data the landing stays, says so and offers to try again', async () => {
  const page = await openPage(DESKTOP, { wait: false, route: (r) => r.abort() });
  const retry = page.locator('#portada-aviso [data-atlas-reload]');
  await retry.waitFor({ timeout: 15000 });
  assert.match(await page.locator('#portada-aviso').textContent(), /No se ha podido abrir el mapa\./);
  assert.ok((await retry.boundingBox()).height >= 44);
  assert.equal(await page.locator('#portada-recorridos-tit').isVisible(), false, 'an empty list of stories has its heading and its room');
  assert.equal((await state(page)).up, true);
  await page.locator('[data-p="ej-pedro"]').click();
  assert.equal((await state(page)).up, true);
});

test('the stories stand above the three questions, and the questions do not jump when the stories arrive', async () => {
  const jumps = [];
  for (const screen of [DESKTOP, { ...DESKTOP, viewport: { width: 1024, height: 768 } }, { ...PHONE, viewport: { width: 768, height: 1024 } }, PHONE]) {
    for (const large of ['0', '1']) {
      let release;
      const gate = new Promise((ok) => { release = ok; });
      const page = await openPage(screen, { wait: false, storage: { 'biblical-atlas:pref:letra-grande': large }, route: async (r) => { await gate; await r.continue(); } });
      await page.locator('#portada-preguntas-tit').waitFor();
      await page.evaluate(() => document.fonts.ready);
      const y = () => page.evaluate(() => { const top = (q) => document.querySelector(q).getBoundingClientRect().top; return { stories: top('#portada-recorridos-tit'), list: top('#portada-recorridos'), questions: top('#portada-preguntas-tit') }; });
      const before = await y();
      release();
      await page.locator('.portada-recorrido').first().waitFor({ state: 'attached', timeout: 30000 });
      const after = await y();
      assert.ok(after.stories < after.questions);
      const moved = (after.questions - after.list) - (before.questions - before.list);
      if (Math.abs(moved) > 24) jumps.push(`${screen.viewport.width}, large ${large}: ${moved} px`);
      await page.context().close();
    }
  }
  assert.deepEqual(jumps, []);
});

test('review questions are counted on each tour and announced at the first stop', async () => {
  const page = await openPage();
  const tours = await page.evaluate(() => BE.D.recorridos.map((r) => [r.id, r.paradas.filter((p) => p.pregunta).length]));
  assert.equal(await page.evaluate(() => BE.recorridos.reviewNote({ paradas: [{}] })), '');
  for (const [id, count] of tours) {
    const label = await page.locator(`[data-p="rec-${id}"]`).innerText();
    if (count) assert.match(label.toLowerCase(), new RegExp(`${count} preguntas? de repaso`));
    else assert.doesNotMatch(label, /repaso/i);
  }
  await page.locator('[data-p="rec-la-ultima-semana"]').click();
  assert.match(await page.locator('.recorrido .be-card__eyebrow').innerText(), /4 preguntas de repaso/i);
  assert.match(await page.locator('.follow__at').innerText(), /^1 de \d+$/);   // the bar says the stop (I-02)
  await page.locator('#estudio-boton').click();
  assert.doesNotMatch(await page.locator('#estudio-menu').innerText(), /preguntas? de repaso/i);
});

test('a saved chapter survives a fresh start with or without a selected card', async () => {
  for (const extra of ['', '&sel=persona:naaman-el-sirio']) {
    const page = await openPage(DESKTOP, { hash: 'leer=2re-5' + extra });
    await page.waitForFunction(() => localStorage.getItem('biblical-atlas:ultima')?.includes('leer=2re-5'));
    await page.goto(base + 'index.html');
    await page.waitForFunction(() => window.__be);
    const link = page.locator('[data-p="seguir"]');
    assert.ok(await link.isVisible(), extra);
    assert.match(await link.innerText(), /2 Reyes 5/);
    await link.click();
    assert.equal(await page.locator('.lectura-titulo').textContent(), '2 Reyes 5');
    if (extra) assert.equal((await state(page)).sel, 'persona:naaman-el-sirio');
    await page.context().close();
  }
  const bad = await openPage(DESKTOP, { storage: { 'biblical-atlas:ultima': JSON.stringify({ hash: '#leer=2re-99' }) } });
  assert.equal(await bad.locator('[data-p="seguir"]').count(), 0);
});

test('keyboard entry from the home page or Estudio puts focus in the reading or tour', async () => {
  const page = await openPage();
  await page.clock.setFixedTime(new Date('2026-12-22T10:00:00Z'));
  await page.reload();
  await page.waitForFunction(() => window.__be);
  await page.locator('#portada-semana-texto a').press('Enter');
  await settle(page);
  const focused = (q) => page.evaluate((s) => document.activeElement.matches(s), q);
  assert.ok(await focused('.lectura-titulo'), 'week');
  await page.goBack();
  await page.locator('[data-p="rec-de-babilonia-a-jerusalen"]').press('Enter');
  await settle(page);
  assert.ok(await focused('#follow [data-follow="1"]'), 'tour');
  await page.goto(base + 'index.html#t=50.3');
  await page.locator('#estudio-boton').press('Enter');
  await page.locator('[data-menu="lectura"]').press('Enter');
  await page.waitForFunction(() => !document.querySelector('#vista-lectura').hidden);
  assert.ok(await focused('.lectura-titulo'), 'menu');
});
