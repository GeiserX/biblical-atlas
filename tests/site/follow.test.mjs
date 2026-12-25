// The bar of whatever you follow (site/js/follow.js, #follow), in a real headless browser: a journey, a chapter and a
// guided story have the same bar in the same place, with previous, the name and the position, next and play. The rest of
// the interface has no second set of them. Its list goes to any step, Escape closes only the list, a place of what you
// follow keeps the bar as the way back, and playing adds nothing to the history of the browser.
//
// Run from the root of the repository, one browser at a time:
//   node --import ./tests/site/content-types.mjs --test --test-concurrency=1 tests/site/follow.test.mjs
// Same needs as lectura-foco.test.mjs: a Chromium, and site/data.json, BE_DATA_FILE or python3.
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
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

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
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'be-follow-'));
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
async function openPage({ map = true, ...screen }, hash) {
  const context = await browser.newContext({ deviceScaleFactor: 1, locale: 'es-ES', timezoneId: 'Europe/Madrid', serviceWorkers: 'block', ...screen });
  await context.route((url) => url.hostname !== '127.0.0.1', (route) => route.abort());
  if (!map) await context.route('**/vendor/maplibre-gl/**', (route) => route.abort());
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  await page.goto(`${base}index.html#${hash}`);
  await page.waitForFunction(() => window.__be?.BE.chunks.loaded.length && !document.querySelector('#follow').hidden);
  await frames(page);
  return page;
}
const KINDS = { journey: 'sel=viaje:viaje-a-roma', reading: 'leer=hch-16', tour: 'sel=recorrido:pedro&paso=1' };
const part = (page, name) => page.locator(`#follow [data-follow="${name}"]`);
const bar = (page) => page.evaluate(() => ({ text: document.querySelector('.follow__name').innerText.trim().split(/\s*\n\s*/), sel: BE.E.sel && BE.selTexto(BE.E.sel), playing: BE.follow.playing }));

for (const [name, screen] of [['1440', { viewport: { width: 1440, height: 900 } }], ['1024', { viewport: { width: 1024, height: 768 } }], ['820', { viewport: { width: 820, height: 1180 }, hasTouch: true }], ['390', PHONE], ['320', { ...PHONE, viewport: { width: 320, height: 640 } }]]) {
  test(`${name}: a journey, a chapter and a story have the same bar in the same place, and it is the only one`, async () => {
    const places = [];
    for (const [kind, hash] of Object.entries(KINDS)) {
      const page = await openPage(screen, hash);
      const boxes = () => page.evaluate(() => [...document.querySelectorAll('#follow [data-follow]')].map((b) => {
        const r = b.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return [b.dataset.follow, r.x, r.y, r.width, r.height, b === hit || b.contains(hit)].map((v) => (typeof v === 'number' ? Math.round(v) : v));
      }));
      const before = await boxes();
      await part(page, 1).click();
      await frames(page);
      assert.deepEqual(await boxes(), before, `${kind}: a button moved with the step`);
      assert.ok(before.every((b) => b[5]), `${kind}: ${JSON.stringify(before)}`);
      if (screen.hasTouch) assert.ok(before.every(([, , , w, h]) => w >= 43 && h >= 43), `${kind}: ${JSON.stringify(before)}`);
      assert.equal(await page.locator('#reproducir').isVisible(), false, `${kind}: the time line has a play button too`);
      const rest = await page.evaluate(() => ({ wide: document.documentElement.scrollWidth - innerWidth, bar: document.querySelector('.linea-barra').scrollWidth - document.querySelector('.linea-barra').clientWidth }));
      assert.ok(rest.wide <= 0 && rest.bar <= 1, `${kind}: ${JSON.stringify(rest)}`);
      assert.deepEqual(page.errors, []);
      places.push(before);
      await page.context().close();
    }
    assert.deepEqual(places[1], places[0]);
    assert.deepEqual(places[2], places[0]);
  });
}

test('the list goes to any step, with the keyboard too, and Escape closes the list alone', async () => {
  for (const [kind, hash] of Object.entries(KINDS)) {
    const page = await openPage({ viewport: { width: 1440, height: 900 } }, hash);
    const list = page.locator('#follow-list'), name = part(page, 'list'), before = (await bar(page)).sel;
    await name.press('Enter');
    assert.equal(await name.getAttribute('aria-expanded'), 'true');
    assert.ok(await page.evaluate(() => document.activeElement.matches('[data-follow-go]')), `${kind}: the list has no focus`);
    await page.keyboard.press('Escape');
    assert.deepEqual([await list.isVisible(), (await bar(page)).sel, await page.evaluate(() => document.activeElement.dataset.follow)], [false, before, 'list'], kind);
    await name.press('Enter');
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await frames(page);
    const n = { journey: 14, reading: 18, tour: 16 }[kind];
    assert.equal((await bar(page)).text.at(-1), `${n - 1} de ${n}`, kind);
    assert.equal(await list.isVisible(), false);
    await part(page, 1).press('Enter');
    await frames(page);
    // On the last step «next» is off, and the keyboard stays in the bar.
    assert.deepEqual([(await bar(page)).text.at(-1), await part(page, 1).isDisabled(), await page.evaluate(() => document.activeElement.dataset.follow)], [`${n} de ${n}`, true, 'list'], kind);
    // Outside the list, a press closes it.
    await name.click();
    await page.locator('.linea-barra').click({ position: { x: 700, y: 3 } });
    assert.equal(await list.isVisible(), false);
    assert.deepEqual(page.errors, []);
    await page.context().close();
  }
});

test('a place of a journey keeps the bar as the way back, and a place outside it does not', async () => {
  const page = await openPage(PHONE, 'sel=parada:viaje-a-roma/8');
  assert.deepEqual((await bar(page)).text, ['Viaje a Roma', '8 de 14']);
  await page.evaluate(() => { document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); BE.seleccionar({ tipo: 'lugar', id: 'malta' }); });
  await frames(page);
  assert.deepEqual((await bar(page)).text, ['Volver al viaje', '8 de 14']);
  await part(page, 'list').tap();
  await page.waitForFunction(() => BE.selTexto(BE.E.sel) === 'parada:viaje-a-roma/8');
  await frames(page);
  assert.deepEqual((await bar(page)).text, ['Viaje a Roma', '8 de 14']);
  await page.evaluate(() => BE.seleccionar({ tipo: 'lugar', id: 'babilonia' }));
  await frames(page);
  assert.equal(await page.locator('#follow').isVisible(), false);
  assert.equal(await page.locator('#reproducir').isVisible(), true, 'the time line has its buttons back');
  assert.deepEqual(page.errors, []);
});

test('each step by hand of a journey is one step back; playing adds none, and a step by hand stops it', async () => {
  const page = await openPage({ viewport: { width: 1440, height: 900 } }, KINDS.journey);
  await page.clock.install();
  const length = () => page.evaluate(() => history.length), start = await length();
  await part(page, 'play').click();
  // The clock of the page goes on by itself too: on a loaded machine a step may come sooner, never a second in the history.
  const at = async () => Number(/(\d+) de 14$/.exec((await bar(page)).text.at(-1))[1]);   // «De paso · 5 de 14» where the ship only goes by
  await frames(page);
  for (let i = 0, before = 0; i < 3; i++) {
    const now = await at();
    assert.ok(now > before && (await bar(page)).playing, `stop ${now} after ${before}`);
    before = now;
    await page.clock.fastForward(4600);
    await frames(page);
  }
  const played = await length();
  assert.ok(played <= start + 1, 'the playback filled the history');
  await part(page, 1).click();
  await frames(page);
  const next = await at();
  assert.deepEqual([(await bar(page)).playing, await length()], [false, played + 1]);
  await page.goBack();
  await page.waitForFunction((n) => new RegExp(`(^| )${n} de 14$`).test(document.querySelector('.follow__at').textContent), next - 1);
  assert.deepEqual(page.errors, []);
});

// A map that is there moves when a view opens, and asks for a frame. While it loads, or in a browser without it, only the view does.
for (const [name, screen, folded] of [['1440x900', DESKTOP], ['1280x700, no map', { viewport: { width: 1280, height: 700 }, map: false }], ['390, the sheet folded', PHONE, true], ['390, the sheet folded, no map', { ...PHONE, map: false }, true]]) {
  test(`${name}: the graph and «¿Cómo se relacionan dos?» stop the playback and take the bar away; closing them brings it back, stopped`, async () => {
    const page = await openPage(screen, KINDS.journey);
    const state = () => page.evaluate(() => ({ playing: BE.follow.playing, bar: !document.querySelector('#follow').hidden }));
    // No frame painted for half a second: from here on, only what the view itself asks for is painted.
    await page.evaluate(() => { BE.pintores.push(() => { window.paintedAt = performance.now(); }); });
    const rest = () => page.waitForFunction(() => performance.now() - (window.paintedAt || 0) > 500, null, { polling: 50 });
    for (const view of ['conexion', 'grafo']) {
      await part(page, 'play').click();
      await frames(page);
      if (folded) await page.evaluate(() => BE.plegarFicha(true));   // the first stop opens the sheet
      await rest();
      assert.deepEqual(await state(), { playing: true, bar: true }, view);
      // As «Estudio» opens them: the question with no names; the graph with the card that is open.
      await page.evaluate((v) => (v === 'grafo' ? BE.grafo.abrir(BE.selTexto(BE.E.sel)) : BE.conexion.abrir(null, null)), view);
      await frames(page);
      assert.deepEqual(await state(), { playing: false, bar: false }, `${view}: it still plays behind`);
      await rest();
      await page.evaluate((v) => BE[v].cerrar(), view);
      await frames(page);
      assert.deepEqual(await state(), { playing: false, bar: true }, `${view}: closed`);
    }
    assert.deepEqual(page.errors, []);
  });
}

test('a chapter with one passage says «1 pasaje», in English too', async () => {
  const page = await openPage(DESKTOP, KINDS.reading);
  const id = await page.evaluate(() => {
    for (const b of BE.D.libros) for (let c = 1; c <= b.capitulos; c++) if (BE.lectura.pasajes(b, c).length === 1) return BE.idPasaje(b, c);
    return null;
  });
  assert.ok(id, 'no chapter has one passage now, so this is no test');
  for (const [query, text] of [['', '1 pasaje'], ['?lang=en', '1 passage']]) {
    await page.goto(`${base}index.html${query}#leer=${id}`);
    await page.waitForFunction(() => window.__be?.BE.chunks.loaded.length && !document.querySelector('#follow').hidden);
    await frames(page);
    assert.equal(await page.locator('.follow__at').textContent(), text);
  }
});

test('a stop pressed in the card or on the map right after a step of the playback leaves that step for Back', async () => {
  const page = await openPage(DESKTOP, 'sel=recorrido:pedro&paso=15');
  // The card lists the stops only on the last one.
  for (const target of ['[data-recorrido-ir]', '.marca-num']) {
    await page.locator('body').press('Shift');
    if (target === '.marca-num') await page.waitForFunction(() => BE.mapa.gl, null, { timeout: 5000 });   // go() draws the markers only on a map
    const played = await page.evaluate((css) => {
      BE.follow.go(css === '.marca-num' ? 14 : 15, true);
      const at = BE.follow.now.at;
      if (css === '.marca-num') [...document.querySelectorAll(css)].find((b) => !b.classList.contains('marca-num--activa')).click();
      else document.querySelector(css).click();
      return BE.follow.now.at === at ? null : at + 1;
    }, target);
    assert.ok(played, `${target}: the press went nowhere`);
    await frames(page);
    await page.goBack();
    await page.waitForFunction((n) => document.querySelector('.follow__at').textContent.startsWith(`${n} de `), played, { timeout: 5000 });
  }
  assert.deepEqual(page.errors, []);
});

test('a stop chosen by hand just before the playback moves on, with no frame between the two, stops it and is not skipped', async () => {
  const page = await openPage(DESKTOP, 'sel=recorrido:pedro&paso=3');
  const [before, after, playing] = await page.evaluate(() => {
    // The next step of the playback is held, to run it right after the press and before anything is painted.
    const real = window.setTimeout;
    let next = null;
    window.setTimeout = (fn, ms, ...rest) => { if (ms === 9000) next = fn; return real(fn, ms, ...rest); };
    BE.follow.toggle();
    window.setTimeout = real;
    const at = BE.follow.now.at;
    document.querySelector('#panel-cuerpo .recorrido').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    next();
    return [at, BE.follow.now.at, BE.follow.playing];
  });
  assert.deepEqual([after, playing], [before + 1, false]);
  assert.deepEqual(page.errors, []);
});

test('a date the reader goes to with the search or with Back stops the playback and stays', async () => {
  const page = await openPage(DESKTOP, 'sel=parada:viaje-a-roma/8');
  // The next step of the playback is held, and comes only when the test asks for it, unless the page has cancelled it.
  await page.evaluate(() => {
    const { setTimeout: set, clearTimeout: clear } = window;
    let held = null;
    window.setTimeout = (fn, ms, ...rest) => { if (ms !== 4500) return set(fn, ms, ...rest); held = { fn, id: set(() => {}, 0) }; return held.id; };
    window.clearTimeout = (id) => { if (held?.id === id) held = null; clear(id); };
    window.nextStep = () => held?.fn();
  });
  const state = () => page.evaluate(() => [BE.selTexto(BE.E.sel), Math.floor(BE.E.t), BE.follow.playing]);
  const stop = 'parada:viaje-a-roma/8', [, year] = await state();
  assert.equal(year, 59);   // the stop began in 58: a year outside its dates closes its card
  for (const [name, move, date] of [['the search', async () => { await page.locator('#q').fill('58 e.c.'); await page.locator('#q').press('Enter'); }, 58], ['Back', () => page.goBack(), year]]) {
    await part(page, 'play').click();
    await frames(page);
    assert.equal((await state())[2], true, `${name}: nothing plays, so this is no test`);
    await move();
    await page.waitForFunction((y) => Math.floor(BE.E.t) === y, date);
    await page.evaluate(() => window.nextStep());
    await frames(page);
    assert.deepEqual(await state(), [stop, date, false], name);
  }
  assert.deepEqual(page.errors, []);
});

test('← and → change the step with the focus on a row of the open list too, and the date does not move by hand', async () => {
  const page = await openPage(DESKTOP, KINDS.reading);
  await part(page, 1).click();
  await frames(page);
  const here = () => page.evaluate(() => [BE.follow.now.at, BE.E.t, document.activeElement.dataset.followGo, !document.querySelector('#follow-list').hidden]);
  const [first, t] = await here();
  await part(page, 'list').click();
  await page.locator(`[data-follow-go="${first}"]`).press('ArrowRight');
  await frames(page);
  assert.deepEqual((await here()).filter((x, i) => i !== 1), [first + 1, String(first), true]);
  await page.keyboard.press('ArrowLeft');
  await frames(page);
  assert.deepEqual(await here(), [first, t, String(first), true]);
  assert.deepEqual(page.errors, []);
});

test('the keyboard stays on its row of the open list while the playback goes on', async () => {
  const page = await openPage(DESKTOP, KINDS.tour);
  await part(page, 'list').click();
  await page.locator('[data-follow-go="4"]').focus();
  for (const step of [1, 2]) {
    await page.evaluate((k) => BE.follow.go(k, true), step);
    await frames(page);
    assert.deepEqual(await page.evaluate(() => [document.querySelector('#follow-list [aria-current]').dataset.followGo, document.activeElement.dataset.followGo]), [String(step), '4']);
  }
  assert.deepEqual(page.errors, []);
});

test('«Volver al viaje» goes back to the journey also after another step of the history on the same card', async () => {
  const page = await openPage(DESKTOP, 'sel=parada:viaje-a-roma/8');
  await page.locator('body').press('Shift');
  await page.evaluate(() => BE.seleccionar({ tipo: 'lugar', id: 'malta' }));
  await frames(page);
  await page.locator('body').press('Shift');
  await page.evaluate(() => { BE.historia.marcar(); BE.setT(40); });   // a year searched with the card open
  await frames(page);
  await part(page, 'list').click();
  await page.waitForFunction(() => BE.selTexto(BE.E.sel) === 'parada:viaje-a-roma/8', null, { timeout: 5000 });
  assert.deepEqual(page.errors, []);
});

test('where the data say that the ship only goes by, the card, the bar and what is read aloud say «De paso», not «Parada» (F-149)', async () => {
  const page = await openPage({ ...DESKTOP, map: false }, 'sel=parada:viaje-a-roma/4');
  const look = () => page.evaluate(() => ({ card: document.querySelector('#panel .be-card__eyebrow').textContent.trim(), bar: document.querySelector('.follow__at').textContent, said: document.querySelector('#follow-said').textContent,
    name: document.querySelector('[data-follow="list"]').getAttribute('aria-label'), before: document.querySelector('[data-follow="-1"]').getAttribute('aria-label'), after: document.querySelector('[data-follow="1"]').getAttribute('aria-label') }));
  const next = async () => { await part(page, 1).click(); await frames(page); return look(); };
  assert.equal((await look()).after, 'Siguiente, de paso, 5: Salmone');
  let s = await next();
  assert.match(s.card, /^De paso · 5 de 14/);
  assert.equal(s.bar, 'De paso · 5 de 14');
  assert.equal(s.said, 'De paso · 5 de 14. Salmone');
  assert.equal(s.name, 'Viaje a Roma, De paso · 5 de 14. Ver la lista de paradas');
  assert.equal(s.after, 'Parada siguiente, 6: Bellos Puertos');
  s = await next();
  assert.match(s.card, /^Parada 6 de 14/);
  assert.equal(s.bar, '6 de 14');
  assert.equal(s.before, 'Anterior, de paso, 5: Salmone');
  assert.match((await next()).card, /^De paso · 7 de 14/);
  assert.deepEqual(page.errors, []);
});

test('the card of the journey says «De paso» in the rows of the two places it only passes', async () => {
  const page = await openPage({ ...DESKTOP, map: false }, 'sel=viaje:viaje-a-roma');
  const rows = await page.evaluate(() => {
    const box = document.createElement('div');
    box.innerHTML = window.BE.tipo('viaje').ficha('viaje-a-roma');
    return [...box.querySelectorAll('.paradas > li')].map((li) => li.textContent.replace(/\s+/g, ' ').trim());
  });
  assert.equal(rows.length, 14);
  assert.deepEqual(rows.filter((r) => r.includes('De paso · ')).map((r) => /\d+\. (Salmone|Cauda)/.exec(r)?.[0]), ['5. Salmone', '7. Cauda'], rows.join('\n'));
});
test('what is read aloud of the journey names Pablo as his card does', async () => {
  const page = await openPage({ ...DESKTOP, map: false }, 'sel=viaje:viaje-a-roma');
  await page.evaluate(() => { const BE = window.BE, s = BE.P.find((x) => x.key === 'viaje-a-roma/5'); BE.PERS.pablo.nombre = 'Paulo'; BE.seleccionar(null); BE.setT((s.a + s.b) / 2); });
  await page.waitForFunction(() => /junto a Salmone/.test(document.querySelector('#anuncio-estudio')?.textContent));
  assert.match(await page.locator('#anuncio-estudio').textContent(), /Paulo pasa junto a Salmone\./);
});
test('what somebody does at another place of an event is not said of the place that the ship only passes', async () => {
  const page = await openPage({ ...DESKTOP, map: false }, 'sel=viaje:viaje-a-roma');
  const words = await page.evaluate(() => {
    const BE = window.BE, e = BE.D.eventos.find((x) => x.id === 'tormenta-y-naufragio'), t = BE.momentoEvento(e);
    const said = (from, to) => [...new Set(BE.grafo.nodos(from, t).filter((x) => x.sel === to).flatMap((x) => x.aristas.map((a) => a.word || a.verbo)))];
    const both = () => [said('persona:pablo', 'lugar:cauda'), said('lugar:cauda', 'persona:pablo')];
    e.roles = { pablo: { role: 'spoke', verb: 'habla a la tripulación', place: 'creta' } };
    return both();
  });
  for (const list of words) { assert.ok(list.length); assert.deepEqual(list.filter((w) => !/^pasa (ahora, )?sin detenerse$/.test(w)), []); }
});
for (const [place, n, passage] of [['Salmone', 5, 'Hch27:7'], ['Cauda', 7, 'Hch27:16']]) {
  test(`nothing says that somebody was in ${place}, which the ship only passes`, async () => {
    const id = place.toLowerCase(), page = await openPage({ ...DESKTOP, map: false }, `sel=parada:viaje-a-roma/${n}`);
    const card = await page.evaluate(async (k) => { window.BE.seleccionar({ tipo: 'lugar', id: k }); await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); return document.querySelector('#panel').innerText; }, id);
    assert.match(card, /Pablo pasó junto a este lugar\s+1/i);
    assert.doesNotMatch(card, /Pablo estuvo aquí/i);
    const said = await page.evaluate(({ id, n }) => {
      const BE = window.BE, s = BE.P.find((x) => x.key === `viaje-a-roma/${n}`), t = (s.a + s.b) / 2, out = {};
      const plain = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), people = ['pablo', 'lucas', 'aristarco', 'julio'];
      BE.seleccionar(null); BE.setT(t);
      out.stop = plain(BE.fichaAhora());
      out.rows = BE.filasAhora(BE.resumenAhora(t), { max: 99 }).map((r) => plain(`${r[0]}: ${r[1]}`));
      out.words = [...new Set(people.flatMap((p) => BE.grafo.nodos(`persona:${p}`, t).filter((x) => x.sel === `lugar:${id}`).flatMap((x) => x.aristas.map((a) => a.word || a.verbo))))];
      out.back = [...new Set(BE.grafo.nodos(`lugar:${id}`, t).filter((x) => /^(persona|parada):/.test(x.sel)).flatMap((x) => x.aristas.map((a) => a.word || a.verbo)))];
      out.journey = BE.grafo.nodos('viaje:viaje-a-roma', t).find((x) => x.sel === `lugar:${id}`).aristas.map((a) => a.verbo);
      out.chapter = BE.lectura.pasajes(BE.libro('Hechos'), 27).find((x) => x.sel === `parada:viaje-a-roma/${n}`).titulo;
      return out;
    }, { id, n });
    assert.match(said.stop, new RegExp(`De paso · ${n} de 14 · Por dónde pasa Pablo`));
    assert.deepEqual(said.rows.filter((r) => r.includes(place) && /^De camino/.test(r)).map((r) => r.includes(`Pablo pasa junto a ${place}`)), [true]);
    assert.deepEqual(said.rows.filter((r) => r.startsWith(`${place}:`)), [], 'nobody is listed at the place');
    assert.deepEqual(said.words.sort(), ['pasa ahora, sin detenerse', 'pasa sin detenerse']);
    assert.deepEqual(said.back, ['pasa sin detenerse']);
    assert.deepEqual(said.journey, ['pasa sin detenerse']);
    assert.equal(said.chapter, `Pablo pasa junto a ${place}`);
    await frames(page);
    assert.match(await page.locator('#pista').getAttribute('aria-valuetext'), new RegExp(` · Pablo pasa junto a ${place}$`));
    await page.waitForFunction((text) => document.querySelector('#anuncio-estudio')?.textContent.includes(text), `Pablo pasa junto a ${place}.`);

    // The table over the map, the graph with Pablo in the centre, the relation of the two and who was in a place.
    await page.evaluate(() => { window.BE.seleccionar({ tipo: 'persona', id: 'pablo' }, { mover: false }); document.querySelector('#ahora-boton').click(); });
    await page.locator('#vista-ahora').getByText(`pasa junto a ${place}`).first().waitFor();
    await page.evaluate(() => window.BE.grafo.abrir('pablo'));
    await page.locator('#vista-grafo .gnodo-centro').waitFor();
    assert.match(await page.locator('#vista-grafo .gnodo-centro').innerText(), new RegExp(`junto a ${place}`));
    await page.evaluate((sel) => window.BE.conexion.abrir('persona:pablo', sel), `lugar:${id}`);
    await page.locator('#vista-conexion').getByText('pasa sin detenerse').first().waitFor();
    await page.evaluate(() => window.BE.sincronia.alternar(true, { periodo: 'potencia-romana' }));
    const places = await page.locator('#vista-sincronia [data-sinc="lugar"] option').allTextContents();
    assert.ok(places.includes('Roma') && !places.includes(place), `«¿Quién había en ${place}?» is not a question`);
  });
  test(`the correction, the list of a passage and a note call ${place} «De paso», not «parada»`, async () => {
    const page = await openPage({ ...DESKTOP, map: false }, `sel=parada:viaje-a-roma/${n}`);
    const link = decodeURIComponent(await page.locator('#panel a.proponer').getAttribute('href'));
    assert.match(link, new RegExp(`Corrección: ${place}, de paso, ${n} de «Viaje a Roma»`));
    assert.doesNotMatch(link, /, parada \d/);
    assert.equal(await page.evaluate((key) => window.BE.notes.target(key).kind, `parada:viaje-a-roma/${n}`), 'De paso');
    assert.equal(await page.evaluate(() => window.BE.notes.target('parada:viaje-a-roma/4').kind), 'Parada');
    await page.evaluate((p) => { location.hash = `p=${p}`; }, passage);
    const row = page.locator('.pasaje-enlace .be-row', { hasText: `${place} (Hch` });
    await row.first().waitFor({ state: 'attached' });
    assert.match(await row.first().textContent(), /De paso · /);
    assert.deepEqual(page.errors, []);
  });
}

test('the card of the journey of Jonah says that its line only joins two places (F-086)', async () => {
  const page = await openPage({ ...DESKTOP, map: false }, 'sel=viaje:viaje-de-jonas');
  assert.match(await page.locator('#panel').innerText(), /huye en barco desde Jope[\s\S]*La línea solo une los dos lugares: el relato no dice dónde tocó tierra\./);
});
