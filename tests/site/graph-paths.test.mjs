// The connection between two (ideas doc, proposal 12): the count never shows the search limit as if it were the real
// number («301 caminos»); past 300 it says «más de 300». The paths shown are the most solid of all the paths, not of the
// first 301 found: on a small network where the answer is known, with the tie rule (fewer steps first) deciding one
// place and the weight of a shared place another, and each option («Incluir deducciones», «Incluir lugares
// compartidos») changing the answer even when the same pair is asked again at once. The network is built once per load
// and kept between openings of different pairs, and the list of names for the two boxes is built once, not on every
// paint.
//
// Run from the repository root:
//   node --test --test-concurrency=1 tests/site/graph-*.test.mjs
// Needs BE_DATA_FILE or python3 with requirements.txt and playwright-core with a
// Chromium: either importable, or PLAYWRIGHT_MODULE_DIR=<a node_modules directory that holds it>. CHROME_PATH picks
// another Chromium binary. BE_ROOT=<a checkout> tests that checkout's site instead of this one (the control).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import { fixtureData } from './fixture-data.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.env.BE_ROOT ? path.resolve(process.env.BE_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PHONE = { width: 430, height: 932, touch: true };
const DESKTOP = { width: 1440, height: 900, touch: false };

async function loadChromium() {
  for (const name of ['playwright-core', 'playwright']) {
    try { return (await import(name)).chromium; } catch { /* next */ }
    if (process.env.PLAYWRIGHT_MODULE_DIR) {
      try { return createRequire(path.join(path.resolve(process.env.PLAYWRIGHT_MODULE_DIR), 'index.js'))(name).chromium; } catch { /* next */ }
    }
  }
  throw new Error('playwright-core not found: install it or set PLAYWRIGHT_MODULE_DIR to a node_modules directory that holds it');
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.pbf': 'application/x-protobuf', '.webp': 'image/webp', '.jpg': 'image/jpeg' };
function serve(siteDir, dataDir) {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const rel = url === '/' ? 'index.html' : url.slice(1);
    const file = /^data(\.[a-z]+)?\.json$|^data\.js$/.test(rel) ? path.join(dataDir, rel) : path.join(siteDir, rel);
    if (!file.startsWith(siteDir) && !file.startsWith(dataDir)) { res.writeHead(403).end(); return; }
    fs.readFile(file, (err, body) => {
      if (err) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(body);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

let browser, server, base, tmp;
before(async () => {
  tmp = fixtureData(ROOT);
  server = await serve(path.join(ROOT, 'site'), tmp);
  base = `http://127.0.0.1:${server.address().port}/index.html`;
  const chromium = await loadChromium();
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined });
});
after(async () => {
  await browser?.close();
  server?.close();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

/** A fresh page with the data loaded and nothing open yet: the connection has not built its network. */
async function openSite(screen = DESKTOP, hash = '') {
  const context = await browser.newContext({ viewport: { width: screen.width, height: screen.height }, deviceScaleFactor: 1, isMobile: screen.touch, hasTouch: screen.touch });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.pageErrors = [];
  page.on('pageerror', (e) => page.pageErrors.push(e.message));
  // Only the local site: map tiles and fonts from other hosts are not needed.
  await page.route((url) => !url.href.startsWith(base.slice(0, base.lastIndexOf('/'))), (route) => route.abort());
  await page.goto(base + hash);
  await page.waitForFunction(() => window.BE?.D && window.BE?.conexion && (!window.BE.chunks || window.BE.chunks.loaded.length), null, { timeout: 30000 });
  return page;
}

/** Opens the connection between two selections, with or without shared places, and reads what the view says. */
function connect(page, a, b, places = false) {
  return page.evaluate(({ a, b, places }) => {
    BE.conexion.abrir(a, b);
    const box = document.querySelector('#vista-conexion [data-conexion-opcion="lugares"]');
    if (box.checked !== places) { box.checked = places; box.dispatchEvent(new Event('change', { bubbles: true })); }
    return {
      count: document.querySelector('#vista-conexion .grafo-filtros .be-muted')?.textContent.trim() ?? '',
      tabs: [...document.querySelectorAll('#vista-conexion [data-conexion-camino]')].map((t) => t.textContent.trim()),
    };
  }, { a, b, places });
}

test('Abrahán and Pablo never say «301 caminos»; a search that is cut says «más de 300»', async () => {
  for (const screen of [DESKTOP, PHONE]) {
    const page = await openSite(screen);
    const seen = [];
    for (const [a, b] of [['abrahan', 'pablo'], ['moises', 'pedro'], ['david', 'pablo'], ['abrahan', 'pedro'], ['loida', 'pablo']]) {
      for (const places of [false, true]) {
        const { count, tabs } = await connect(page, `persona:${a}`, `persona:${b}`, places);
        seen.push(`${a}~${b}${places ? ' (lugares)' : ''}: ${count}`);
        assert.ok(tabs.length > 0, `${a} and ${b} have paths: ${count}`);
        const n = /^(\d+) caminos?/.exec(count);
        assert.ok(n || /^más de 300 caminos, los 3 más sólidos a la vista$/i.test(count), `${a}~${b}: «${count}»`);
        assert.ok(!n || +n[1] <= 300, `${a}~${b}${places ? ' with shared places' : ''} shows the search limit as a count: «${count}»`);
      }
    }
    // The check must be able to bite: at least one of these searches is cut today.
    assert.ok(seen.some((s) => /más de 300/i.test(s)), `no search was cut, so nothing here tests the cut:\n${seen.join('\n')}`);
    assert.deepEqual(page.pageErrors, []);
    await page.context().close();
  }
});

/** A small network where the answer is known. From a to b there are 400 weak paths a-m-n-b (three steps, each a
    coincidence in a suceso: 3 x 1.6 = 4.8), listed first so a depth-first search meets them first, and three solid
    ones listed last: a-s1-b (two written relations: 2.0), a-s4-b (a deduced one plus a written one: 3.0 in two steps)
    and a-s2-s3-b (three written relations: 3.0 in three steps). a-s2-s3-b is listed before a-s4-b, so only the tie
    rule (fewer steps first) puts a-s4-b ahead of it. One more path goes through a shared place, a-lugar-b (two written
    relations plus the weight of a shared place: 4.5): with shared places on it is a path, and its weight keeps it out
    of the three shown. With the weights of the site the three most solid are exactly those, in that order, and there
    are 403 paths (404 with shared places). */
function smallNetwork(page, weak) {
  return page.evaluate((weak) => {
    const id = (x) => `zz-test-${x}`;
    const edges = {};
    const edge = (x, y, props) => {
      for (const [p, q] of [[x, y], [y, x]]) (edges[id(p)] ||= []).push({ sel: `persona:${id(q)}`, grupo: 'Personas', verbo: 'prueba', tr: null, ref: 'Gén 1:1', fuentes: [], razon: '', deducido: false, estado: 'verificado', ...props });
    };
    const names = ['a', 'b', 's1', 's2', 's3', 's4'];
    for (let i = 0; i < weak; i++) names.push(`m${i}`, `n${i}`);
    for (const x of names) BE.PERS[id(x)] = { id: id(x), nombre: `Prueba ${x}`, relaciones: [] };
    BE.L[id('lugar')] = { id: id('lugar'), nombre: 'Lugar de prueba', relaciones: [] };
    for (let i = 0; i < weak; i++) edge('a', `m${i}`, { origen: 'evento' });
    for (let i = 0; i < weak; i++) for (let j = 0; j < weak; j++) edge(`m${i}`, `n${j}`, { origen: 'evento' });
    for (let j = 0; j < weak; j++) edge(`n${j}`, 'b', { origen: 'evento' });
    edge('a', 's2', { origen: 'relacion', tipoRel: 'acompana' });
    edge('s2', 's3', { origen: 'relacion', tipoRel: 'acompana' });
    edge('s3', 'b', { origen: 'relacion', tipoRel: 'acompana' });
    edge('a', 's4', { origen: 'relacion', tipoRel: 'acompana', deducido: true });
    edge('s4', 'b', { origen: 'relacion', tipoRel: 'acompana' });
    edge('a', 's1', { origen: 'relacion', tipoRel: 'acompana' });
    edge('s1', 'b', { origen: 'relacion', tipoRel: 'acompana' });
    // A person-to-place edge lives only in the person's list: the place's side comes from the network itself.
    for (const x of ['a', 'b']) edges[id(x)].push({ sel: `lugar:${id('lugar')}`, grupo: 'Lugares', verbo: 'vivió en', tr: null, ref: 'Gén 1:1', fuentes: [], razon: '', deducido: false, estado: 'verificado', origen: 'relacion', tipoRel: 'vivio_en' });
    // Only this network: every real person has no connection.
    BE.aristas = (x) => edges[x] || [];
    return BE.conexion.caminos(`persona:${id('a')}`, `persona:${id('b')}`).slice(0, 3).map((c) => c.nodos.map((x) => x.replace(/^(persona|lugar):zz-test-/, '')).join('-'));
  }, weak);
}

test('the paths shown are the most solid of all, on a small network where the answer is known', async () => {
  const expected = ['a-s1-b', 'a-s4-b', 'a-s2-s3-b'];
  // 400 weak paths: the search is cut, and the solid paths come after the first 301 found.
  const page = await openSite();
  assert.deepEqual(await smallNetwork(page, 20), expected, 'the three most solid paths, in order');
  const cut = await connect(page, 'persona:zz-test-a', 'persona:zz-test-b');
  assert.equal(cut.count, 'Más de 300 caminos, los 3 más sólidos a la vista');
  assert.deepEqual(cut.tabs, ['El más corto · 2 pasos', 'El más corto · 2 pasos · 1 deducido', 'Camino 3 · 3 pasos']);
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();

  // 100 weak paths: nothing is cut, and the count is exact.
  const page2 = await openSite();
  assert.deepEqual(await smallNetwork(page2, 10), expected);
  assert.equal((await connect(page2, 'persona:zz-test-a', 'persona:zz-test-b')).count, '103 caminos, los 3 más sólidos a la vista');
  // Each option changes the answer, also when the same pair is asked again at once (the last search is kept, so its
  // key must hold both options): shared places add the path through the place, and without deductions a-s4-b goes.
  const counts = [];
  for (const places of [true, false, true]) counts.push((await connect(page2, 'persona:zz-test-a', 'persona:zz-test-b', places)).count);
  assert.deepEqual(counts, ['104 caminos, los 3 más sólidos a la vista', '103 caminos, los 3 más sólidos a la vista', '104 caminos, los 3 más sólidos a la vista']);
  const noDeductions = await page2.evaluate(() => {
    const box = document.querySelector('#vista-conexion [data-conexion-opcion="deducciones"]');
    box.checked = false; box.dispatchEvent(new Event('change', { bubbles: true }));
    return document.querySelector('#vista-conexion .grafo-filtros .be-muted')?.textContent.trim();
  });
  assert.equal(noDeductions, '103 caminos, los 3 más sólidos a la vista', 'without deductions a-s4-b is not a path, the place path still is');
  // With shared places on, the place path is counted but is not among the three most solid: its place weighs.
  const withPlaces = await page2.evaluate(() => {
    const box = document.querySelector('#vista-conexion [data-conexion-opcion="deducciones"]');
    box.checked = true; box.dispatchEvent(new Event('change', { bubbles: true }));
    return BE.conexion.caminos('persona:zz-test-a', 'persona:zz-test-b').map((c) => c.nodos.map((x) => x.replace(/^(persona|lugar):zz-test-/, '')).join('-'));
  });
  assert.deepEqual(withPlaces, expected, 'a shared place weighs more than a written relation');
  assert.deepEqual(page2.pageErrors, []);
  await page2.context().close();
});

test('the network is kept between openings and the list of names is built once', async () => {
  const page = await openSite();
  const r = await page.evaluate(async () => {
    const real = BE.aristas;
    let calls = 0;
    BE.aristas = (x) => { calls++; return real(x); };
    BE.conexion.abrir('persona:abrahan', 'persona:pablo');
    const first = calls;
    const list = document.getElementById('conexion-opciones');
    document.querySelector('#vista-conexion [data-conexion-camino="1"]').click();
    const sameList = document.getElementById('conexion-opciones') === list;
    BE.conexion.cerrar();
    await new Promise((r) => setTimeout(r, 50));
    calls = 0;
    // Another pair: the last search is kept, so the same pair again would not need the network at all.
    BE.conexion.abrir('persona:moises', 'persona:pedro');
    return { first, second: calls, sameList, options: list?.options.length ?? 0, stillThere: document.getElementById('conexion-opciones') === list };
  });
  assert.ok(r.first > 0, 'the first opening builds the network');
  assert.equal(r.second, 0, 'the second opening rebuilds the network');
  assert.ok(r.options > 500, `the list offers the names: ${r.options}`);
  assert.ok(r.sameList, 'a repaint (another tab) rebuilds the list of names');
  assert.ok(r.stillThere, 'reopening rebuilds the list of names');
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

test('from the keyboard: the paths are said aloud and the focus stays where it was (F-056)', async () => {
  const page = await openSite(DESKTOP, '#t=50.5');   // with an address there is no landing over the site, which would hold the focus
  const now = () => page.evaluate(() => {
    const el = document.activeElement;
    return { id: el.id, data: [...el.attributes].filter((x) => x.name.startsWith('data-conexion-')).map((x) => `${x.name}=${x.value}`).join(' '), body: el === document.body,
      shown: document.querySelector('#vista-conexion .grafo-filtros .be-muted')?.textContent.trim() ?? '', live: document.querySelector('#conexion-estado')?.textContent ?? null };
  });
  await page.evaluate(() => BE.conexion.abrir(null, null));
  await page.locator('#conexion-a').focus();
  await page.keyboard.type('Loida');
  await page.keyboard.press('Enter');
  // No click in between: the second box is where the hand already is.
  await page.waitForFunction(() => document.activeElement.id === 'conexion-b', null, { timeout: 4000 });
  await page.keyboard.type('Pablo');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#vista-conexion [data-conexion-camino]'));
  let s = await now();
  const answer = () => page.evaluate(() => { const n = document.querySelectorAll('#vista-conexion .paso-tarjeta').length; return `en ${n} ${n === 1 ? 'paso' : 'pasos'}.`; });
  assert.match(s.shown, /^\d+ caminos/);
  assert.equal(s.live, `Loida se relaciona con Pablo ${await answer()}`);
  assert.ok(!s.body && s.id === 'conexion-b', `after choosing the second name the focus is on ${JSON.stringify(s)}`);
  const steps = [['[data-conexion-cambiar]', 'Enter', /data-conexion-cambiar/], ['[data-conexion-opcion="lugares"]', 'Space', /data-conexion-opcion=lugares/], ['[data-conexion-camino="1"]', 'Enter', /data-conexion-camino=1/]];
  for (const [control, key, expected] of steps) {
    await page.locator(`#vista-conexion ${control}`).focus();
    await page.keyboard.press(key);
    s = await now();
    assert.match(s.data, expected, `after ${control} the focus is on ${JSON.stringify(s)}`);
    assert.equal(s.live, `Pablo se relaciona con Loida ${await answer()}`, control);
  }
  await page.locator('#vista-conexion [data-conexion-cerrar]').focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#vista-conexion').hidden);
  await page.waitForFunction(() => document.activeElement !== document.body, null, { timeout: 4000 });
  s = await page.evaluate(() => { const el = document.activeElement; return { where: el.closest('#panel') ? 'card' : el.textContent.trim(), tag: el.outerHTML.slice(0, 160) }; });
  assert.ok(s.where === 'card' || /Estudio/.test(s.where), `after closing the focus is on ${s.tag}`);
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

test('two doors to the relations, and «Ver el grafo» one press behind them, from what is chosen or along the path (I-15)', async () => {
  const page = await openSite(DESKTOP, '#t=50.5&sel=evento:concilio-de-jerusalen-49'), route = () => page.evaluate(() => BE.grafo.ruta);
  await page.locator('#panel-cuerpo .acciones-estudio').waitFor();
  assert.equal(await page.locator('[data-grafo]').count(), 0, 'a card has a door of its own to the graph');
  await page.locator('#estudio-boton').click();
  assert.doesNotMatch(await page.locator('#estudio-menu').innerText(), /grafo/i);
  await page.locator('#estudio-menu [data-menu="conexion"]').click();
  await page.locator('[data-conexion-grafo]').click();
  assert.deepEqual(await route(), ['evento:concilio-de-jerusalen-49']);
  await page.evaluate(() => { BE.grafo.cerrar(); BE.limpiarSeleccion(); BE.conexion.abrir('persona:loida', null); });
  await page.locator('[data-conexion-grafo]').click();
  assert.deepEqual(await route(), ['persona:loida']);
  await page.evaluate(() => { BE.grafo.cerrar(); BE.conexion.abrir('persona:loida', 'persona:pablo'); });
  const path = await page.evaluate(() => BE.conexion.caminos('persona:loida', 'persona:pablo')[0].nodos);
  assert.equal(await page.locator('#vista-conexion button', { hasText: /grafo/i }).count(), 1);
  await page.locator('[data-conexion-grafo]').focus();
  await page.keyboard.press('Enter');
  assert.deepEqual(await route(), path);
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

test('«Ver el grafo» has a line of its own under the options, on a phone and on a desktop (I-15)', async () => {
  for (const screen of [PHONE, DESKTOP]) {
    const page = await openSite(screen, '#t=50.3&v=40');
    await page.evaluate(() => BE.conexion.abrir(null, null));
    const at = await page.evaluate(() => { const r = (el) => el.getBoundingClientRect(), b = r(document.querySelector('[data-conexion-grafo]')), t = [...document.querySelectorAll('#vista-conexion .grafo-filtros input')].map(r); return { gap: b.top - Math.max(...t.map((x) => x.bottom)), side: b.left - Math.min(...t.map((x) => x.left)), h: b.height }; });
    assert.ok(at.gap >= 6, `the button is not under the options: ${JSON.stringify(at)}`);
    assert.ok(Math.abs(at.side) <= 4, `the button does not start where the options do: ${JSON.stringify(at)}`);
    assert.deepEqual(page.pageErrors, []);
    await page.context().close();
  }
});

test('the answer to a relation: no sentence with arrows, the passage in view, the first empty box, two different names (F-139)', async () => {
  const page = await openSite(DESKTOP, '#t=50.5&conexion=persona:timoteo~persona:lidia');
  await page.waitForFunction(() => document.querySelector('#vista-conexion .paso-tarjeta'));
  assert.doesNotMatch(await page.locator('#vista-conexion').innerText(), /en una frase\./i);
  const inView = await page.evaluate(() => {
    const box = document.querySelector('#vista-conexion').getBoundingClientRect(), line = document.querySelector('.tiempo, #linea')?.getBoundingClientRect();
    const chip = [...document.querySelectorAll('#paso-0 .be-ref')].find((a) => /16:13/.test(a.textContent))?.getBoundingClientRect();
    return chip ? chip.top >= box.top && chip.bottom <= Math.min(box.bottom, line?.top ?? innerHeight, innerHeight) : 'no chip';
  });
  assert.equal(inView, true, 'Hch 16:13-15 is on the first screen');
  // «Copiar en una frase» still gives the sentence.
  await page.evaluate(() => { window.copied = ''; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (x) => { window.copied = x; } } }); });
  await page.locator('[data-conexion-copiar-texto]').click();
  await page.waitForFunction(() => window.copied);
  assert.match(await page.evaluate(() => window.copied), /Timoteo.*Lidia[\s\S]*\nhttps?:/);
  // Nobody chosen: the cursor waits in the first box. One chosen: in the second.
  for (const [a, box] of [[null, 'conexion-a'], ['persona:pablo', 'conexion-b']]) {
    await page.evaluate((x) => { document.activeElement?.blur(); BE.conexion.abrir(x, null); }, a);
    await page.waitForFunction((id) => document.activeElement.id === id, box, { timeout: 15000 });
  }
  await page.evaluate(() => BE.conexion.abrir('persona:pablo', 'persona:pablo'));
  const same = await page.locator('#vista-conexion').innerText();
  assert.match(same, /Elige dos nombres distintos/);
  assert.doesNotMatch(same, /No encontramos relación|Ningún camino/);
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

test('the answer of a relation stays in front, with the map and the date of its first step (F-138)', async () => {
  const phone = await openSite({ width: 390, height: 844, touch: true }, '');
  const ask = async (page, text) => {
    const box = page.locator('#portada-q:visible, #q:visible').first();
    await box.fill(text);
    await page.locator('#portada-op-0, #res-0').first().click();
    await page.waitForFunction(() => document.querySelector('#vista-conexion .cadena-nodo'));
    await page.waitForTimeout(1200);   // the card must not come back later either
  };
  await ask(phone, 'timoteo y lidia');
  const first = await phone.evaluate(() => {
    const r = document.querySelector('#vista-conexion .paso-titulo').getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { folded: BE.E.hojaPlegada, onTop: !!hit?.closest('.paso-titulo'), inside: r.top >= 0 && r.bottom <= innerHeight };
  });
  assert.deepEqual(first, { folded: true, onTop: true, inside: true });
  await phone.context().close();

  const page = await openSite(DESKTOP, '#t=-606.5');
  await ask(page, 'timoteo y lidia');
  const step = () => page.evaluate(() => { const c = BE.conexion.caminos(...BE.conexion.extremos)[0]; return { t: BE.E.t, tr: c.pasos[0].e.tr }; });
  const { t, tr } = await step();
  assert.ok(t >= tr[0] && t < tr[1], `the date is ${t}, the first step ${tr}`);
  // A person goes into its box, as before; a journey has no box: the relation closes and the journey is in view.
  await page.evaluate(() => { BE.conexion.abrir('persona:timoteo', null); BE.elegirResultado({ sel: BE.parseSel('persona:loida') }); });
  assert.deepEqual(await page.evaluate(() => BE.conexion.extremos), ['persona:timoteo', 'persona:loida']);
  await page.evaluate(() => BE.elegirResultado(BE.buscar('Viaje de Jonás').find((r) => r.sel?.tipo === 'viaje')));
  assert.equal(await page.evaluate(() => document.querySelector('#vista-conexion').hidden), true, 'the relation still covers the journey');
  assert.equal(await page.evaluate(() => BE.E.sel.tipo), 'viaje');
  // An address with its own date keeps it.
  await page.evaluate(() => { location.hash = '#t=-606.5&conexion=persona:timoteo~persona:lidia'; });
  await page.waitForFunction(() => !document.querySelector('#vista-conexion').hidden);
  await page.waitForTimeout(300);
  assert.equal(Math.floor(await page.evaluate(() => BE.E.t)), -607);
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

test('«lo dice el texto» stands only at what the passage says, not at an event the two share (F-140)', async () => {
  const page = await openSite(DESKTOP, '#t=50.5');
  const label = (a, b) => page.evaluate(([x, y]) => { BE.conexion.abrir(x, y); return document.querySelector('#paso-0 .be-card__eyebrow')?.textContent ?? ''; }, [a, b]);
  const event = await label('persona:timoteo', 'persona:lidia');
  assert.match(event, /los dos están en este suceso/i);
  assert.doesNotMatch(event, /lo dice el texto/i);
  assert.match(await label('persona:loida', 'persona:timoteo'), /lo dice el texto/i);
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

test('the boxes of a relation tell a person from a place of the same name, and the plain name still finds them (F-137)', async () => {
  const page = await openSite(DESKTOP, '#conexion=persona:timoteo~persona:adan');
  await page.waitForFunction(() => document.querySelector('#conexion-b')?.value);
  assert.match(await page.locator('#conexion-b').inputValue(), /^Adán \(.+\)$/);
  assert.equal(await page.locator('#conexion-a').inputValue(), 'Timoteo', 'a name that stands alone gets nothing beside it');
  await page.locator('#conexion-b').fill('Adán');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  assert.deepEqual(await page.evaluate(() => BE.conexion.extremos), ['persona:timoteo', 'persona:adan']);
  const levels = await page.evaluate(() => [...document.querySelectorAll('#vista-conexion :is(h1, h2, h3, h4)')].map((h) => h.localName));
  assert.ok(levels.length && levels.every((h) => h === 'h2'), `headings after the h1: ${levels}`);
  await page.context().close();
});

test('on a phone the sheet a relation or the graph folded opens again with what comes next (F-138)', async () => {
  const page = await openSite({ width: 390, height: 844, touch: true }, '');
  await page.locator('#portada-q').fill('timoteo y lidia');
  await page.locator('#portada-op-0').click();
  await page.waitForFunction(() => document.querySelector('#vista-conexion .paso-tarjeta'));
  await page.locator('#q').fill('Viaje de Jonás');
  await page.locator('#resultados [data-i="0"]').click();
  await page.waitForFunction(() => window.BE.E.sel?.tipo === 'viaje');
  const sheet = () => page.evaluate(() => ({ folded: BE.E.hojaPlegada, card: document.querySelector('#panel-cuerpo .be-card__title')?.checkVisibility() ?? false, says: document.querySelector('#hoja-asa').getAttribute('aria-expanded') }));
  assert.deepEqual(await sheet(), { folded: false, card: true, says: 'true' }, 'the journey is hidden under a folded sheet');
  await page.goBack();
  await page.waitForFunction(() => !document.querySelector('#vista-conexion').hidden);
  assert.equal((await sheet()).folded, true);
  await page.goForward();
  await page.waitForFunction(() => window.BE.E.sel?.tipo === 'viaje' && document.querySelector('#vista-conexion').hidden);
  assert.equal((await sheet()).card, true, 'Forward leaves the journey hidden');
  // The graph does the same; a sheet the reader folded stays folded.
  await page.evaluate(() => { BE.grafo.abrir('pablo'); BE.grafo.cerrar(); });
  assert.equal((await sheet()).folded, false);
  await page.evaluate(() => BE.plegarFicha(true));   // a tap on the handle goes from half to high; folding is a drag down
  await page.evaluate(() => { BE.grafo.abrir('pablo'); BE.grafo.cerrar(); });
  assert.equal((await sheet()).folded, true, 'the reader folded it');
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

test('a relation entered by hand moves the map and the date like one asked in the search, and its light goes with it (F-138)', async () => {
  const page = await openSite(DESKTOP, '#t=-606.5');
  await page.evaluate(() => { const real = BE.mapa.resaltar; window.lit = null; BE.mapa.resaltar = (ids, ...rest) => { window.lit = ids; return real(ids, ...rest); }; });
  await page.locator('#estudio-boton').click();
  await page.getByRole('menuitem', { name: /Cómo se relacionan/ }).or(page.locator('#menu-estudio button', { hasText: 'Cómo se relacionan' })).first().click();
  await page.locator('#conexion-a').fill('Timoteo');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.id === 'conexion-b');
  await page.keyboard.type('Lidia');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#vista-conexion .paso-tarjeta'));
  const now = () => page.evaluate(() => ({ t: BE.E.t, lit: window.lit }));
  assert.deepEqual(await now(), { t: 50.5, lit: ['filipos'] });
  // Another path of the same question goes to its own first step.
  await page.evaluate(() => BE.setT(-606.5));
  // The first of the others on screen whose first step has a date.
  const { k, tr } = await page.evaluate(() => {
    const drawn = [...document.querySelectorAll('[data-conexion-camino]')].map((b) => +b.dataset.conexionCamino);
    const all = BE.conexion.caminos(...BE.conexion.extremos), k = drawn.find((i) => i > 0 && Number.isFinite(all[i]?.pasos[0].e.tr?.[0]));
    return { k, tr: all[k]?.pasos[0].e.tr };
  });
  assert.ok(k > 0, 'no other path starts with a date: this test proves nothing');
  await page.locator(`[data-conexion-camino="${k}"]`).click();
  const { t } = await now();
  assert.ok(t >= tr[0] && t < Math.max(tr[1], tr[0] + 1), `${t} is not in ${tr}`);
  // Lidia changed by hand for somebody with no path from Timoteo: no place of the old question stays lit. The data say who,
  // so a new relation of one person does not break this; those with the fewest relations are asked first.
  assert.ok((await now()).lit?.length, 'nothing is lit: what follows proves nothing');
  const alone = await page.evaluate(() => {
    const from = BE.conexion.extremos[0], people = Object.values(BE.PERS), names = {};
    for (const x of [...people, ...Object.values(BE.L)]) names[BE.norm(x.nombre)] = (names[BE.norm(x.nombre)] || 0) + 1;
    const ties = new Map(people.map((p) => [p.id, BE.aristas(p.id).length]));
    const p = people.filter((x) => names[BE.norm(x.nombre)] === 1 && `persona:${x.id}` !== from).sort((x, y) => ties.get(x.id) - ties.get(y.id))
      .find((x) => !BE.conexion.caminos(from, `persona:${x.id}`).length);
    return p && { id: p.id, name: p.nombre };
  });
  assert.ok(alone, 'everybody has a path from Timoteo: this test proves nothing');
  await page.locator('#conexion-b').fill(alone.name);
  await page.keyboard.press('Enter');
  await page.waitForFunction((id) => BE.conexion.extremos[1] === `persona:${id}`, alone.id);
  assert.equal(await page.locator('#vista-conexion .paso-tarjeta').count(), 0, `${alone.name} has a path on screen`);
  assert.equal((await now()).lit, null, 'the place of the old question stays lit');
  // And closing puts out the places of a step.
  await page.locator('#conexion-b').fill('Lidia');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.lit?.length);
  await page.locator('[data-conexion-cerrar]').click();
  assert.equal((await now()).lit, null, 'the places of the step stay lit after closing');
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

test('the first box takes the focus when the texts come late, unless the reader went elsewhere (F-139)', async () => {
  for (const elsewhere of [false, true]) {
    const context = await browser.newContext({ viewport: { width: DESKTOP.width, height: DESKTOP.height } }), page = await context.newPage();
    let release;
    const held = new Promise((r) => { release = r; });
    await page.route((url) => !url.href.startsWith(base.slice(0, base.lastIndexOf('/'))), (r) => r.abort());
    await page.route('**/data.detail.json*', async (r) => { await held; await r.continue(); });
    await page.goto(`${base}#t=50.3`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.BE?.D && window.__be && window.BE.conexion, null, { timeout: 30000 });
    await page.evaluate(() => BE.conexion.abrir(null, null));
    await page.waitForTimeout(200);
    if (elsewhere) await page.locator('#q').focus();
    release();
    await page.locator('#conexion-a').waitFor();
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate(() => document.activeElement.id), elsewhere ? 'q' : 'conexion-a');
    await context.close();
  }
});

test('on a phone the first connection and its passage are in the first screen, over the folded sheet (F-138)', async () => {
  for (const large of [false, true]) {
    const page = await openSite({ width: 390, height: 844, touch: true }, '');
    if (large) await page.evaluate(() => document.documentElement.classList.add('be-letra-grande'));
    await page.locator('#portada-q').fill('timoteo y lidia');
    await page.locator('#portada-op-0').click();
    await page.waitForFunction(() => document.querySelector('#vista-conexion .paso-tarjeta .be-ref'));
    await page.waitForTimeout(300);
    const m = await page.evaluate(() => {
      const card = document.querySelector('#vista-conexion .paso-tarjeta'), top = document.querySelector('#panel').getBoundingClientRect().top;
      const bottom = (q) => Math.round(card.querySelector(q).getBoundingClientRect().bottom);
      const at = card.querySelector('.be-ref').getBoundingClientRect();
      return { top: Math.round(top), title: bottom('.paso-titulo'), ref: bottom('.be-ref'), hit: card.contains(document.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2)), others: document.querySelectorAll('#vista-conexion [data-conexion-opcion]').length };
    });
    assert.ok(m.title < m.top && m.ref < m.top && m.hit, JSON.stringify(m));
    assert.equal(m.others, 2, 'the two options are still there');
    await page.context().close();
  }
});

test('a relation that waits for the detail does not move an address that came later with its own date', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const page = await context.newPage(), held = [];
  await page.route((url) => !url.href.startsWith(base.slice(0, base.lastIndexOf('/'))), (route) => route.abort());
  await page.route(/data\.detail\.json/, (route) => { held.push(route); });
  await page.goto(`${base}#conexion=persona:timoteo~persona:lidia`);
  await page.waitForFunction(() => window.BE?.D && document.querySelector('#vista-conexion:not([hidden])'), null, { timeout: 30000 });
  await page.waitForTimeout(300);
  await page.evaluate(() => { location.hash = '#t=-606.5&conexion=persona:timoteo~persona:lidia'; });
  await page.waitForFunction(() => Math.floor(BE.E.t) === -607);
  assert.ok(held.length, 'the detail was not held');
  for (const route of held.splice(0)) await route.continue();
  await page.waitForFunction(() => document.querySelector('#vista-conexion .cadena-nodo'), null, { timeout: 30000 });
  await page.waitForTimeout(500);
  assert.equal(Math.floor(await page.evaluate(() => BE.E.t)), -607);
  await context.close();
});

test('the answer to a relation is said once, in a region that was there before it, and so is that there is none (F-056)', async () => {
  const page = await openSite(DESKTOP, '#t=50.5');
  await page.evaluate(() => {
    window.said = [];
    const live = document.querySelector('#conexion-estado');   // before anything is asked
    new MutationObserver(() => { if (live.textContent) window.said.push(live.textContent); }).observe(live, { childList: true, characterData: true, subtree: true });
    window.liveRegion = [live.getAttribute('aria-live'), live.checkVisibility(), !!live.closest('[hidden], [inert], [aria-hidden="true"]')];
  });
  assert.deepEqual(await page.evaluate(() => window.liveRegion), ['polite', true, false]);
  const ask = async (a, b) => {
    await page.evaluate(([x, y]) => BE.conexion.abrir(x, y), [a, b]);
    await page.evaluate(() => { BE.sucio.panel = true; BE.programar(); return new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); });
    return page.evaluate(() => window.said.splice(0));
  };
  const [one, ...more] = await ask('persona:timoteo', 'persona:lidia');
  assert.match(one ?? '', /^Timoteo se relaciona con Lidia en (1 paso|\d+ pasos)\.$/);
  assert.deepEqual(more, [], 'said more than once');
  assert.deepEqual(await ask('persona:demetrio-de-3-juan', 'persona:lidia'), ['No encontramos relación entre Demetrio, recomendado en 3 Juan y Lidia.']);
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});
