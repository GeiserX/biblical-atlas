// Each node button opens its own card (ideas doc, «Frontal»: a headless test that compares the label of every node
// button with the header of the card it opens). Over the selections of the overlap test (Jesús, Pablo, Abrahán, David,
// Moisés, Jerusalén and the node with the most relations), at 1440 x 900 with a mouse (hover) and at 430 x 932 with
// touch (a tap, then Esc), with «Solo lo vigente» on and off:
// - the card's header reads «<centre> · <label of the button>», and the button's accessible name starts with its label;
// - every connection in the card has a verb and a reference (a passage chip or a source);
// - every node counted in the sector filters is on the canvas or inside a «+N» bubble: none is lost. Also at 390 x 844
//   (touch) and at a short desktop window of 1280 x 720, where a sector used to vanish; if the canvas has no room at all
//   the view falls back to the list, which must then show every counted node. There every node and bubble on the canvas
//   must also be within reach: a finger on its shape lands on it, not on the folded sheet or on another node.
// - an edge whose group word this file does not know (the data may move to English) is still drawn: on the canvas, in
//   a «+N» list and in the list view, and it is counted.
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
const FIXED = ['jesus', 'pablo', 'abrahan', 'david', 'moises', 'lugar:jerusalen'];
const SCREENS = [
  { name: '1440', width: 1440, height: 900, touch: false },
  { name: '430', width: 430, height: 932, touch: true },
];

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

async function openGraph(screen, hash) {
  const context = await browser.newContext({ viewport: { width: screen.width, height: screen.height }, deviceScaleFactor: 1, isMobile: screen.touch, hasTouch: screen.touch });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);   // a CI machine can be several times slower; a card that never opens still fails
  page.pageErrors = [];
  page.on('pageerror', (e) => page.pageErrors.push(e.message));
  // Only the local site: map tiles and fonts from other hosts are not needed to lay out the graph.
  await page.route((url) => !url.href.startsWith(base.slice(0, base.lastIndexOf('/'))), (route) => route.abort());
  await page.goto(`${base}#${hash}`);
  await page.waitForFunction(() => window.BE?.D && document.querySelector('#vista-grafo:not([hidden])') && (!window.BE.chunks || window.BE.chunks.loaded.length), null, { timeout: 30000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(700);
  return page;
}

/** In the page: the centre, the node buttons, and what the sector filters count against what the canvas shows. */
function snapshot() {
  const v = document.querySelector('#vista-grafo');
  const num = (s) => +(String(s).match(/\d+/) || [0])[0];
  const counted = [...v.querySelectorAll('[data-grafo-sector][aria-pressed="true"]')].reduce((x, b) => x + num(b.textContent), 0);
  const nodes = [...v.querySelectorAll('.grafo-lienzo .gnodo[data-gnodo]')].map((b) => ({ i: b.dataset.gnodo, label: b.querySelector('.be-gnode__label')?.textContent.trim() || '', name: b.getAttribute('aria-label') || '' }));
  const folded = [...v.querySelectorAll('.grafo-lienzo [data-grafo-abrir] .burbuja')].reduce((x, b) => x + num(b.textContent), 0);
  return { graph: !!v.querySelector('.grafo-lienzo'), centre: v.querySelector('.gnodo-centro .be-gnode__label')?.textContent.trim() || '', counted, folded, nodes };
}
/** In the page: the visible card, its header and its connections. */
function readCard() {
  const c = document.querySelector('#grafo-tarjeta');
  if (!c || c.hidden) return null;
  return {
    header: c.querySelector('.be-card__eyebrow')?.textContent.trim() || '',
    rows: [...c.querySelectorAll('.tarjeta-arista')].map((r) => ({ verb: r.querySelector('.tarjeta-verbo b')?.textContent.trim() || '', refs: r.querySelectorAll('.be-ref').length, sources: r.querySelectorAll('.be-tier').length })),
  };
}

test('every node button opens the card of its own node, with verb and reference', async (t) => {
  const probe = await openGraph(SCREENS[0], 'grafo=jesus&gvista=grafo');
  const most = await probe.evaluate(() => {
    let best = null;
    for (const id of Object.keys(BE.PERS)) { const n = BE.grafo.aristas(`persona:${id}`).length; if (!best || n > best[1]) best = [`persona:${id}`, n]; }
    for (const id of Object.keys(BE.L)) { const n = BE.grafo.aristas(`lugar:${id}`).length; if (n > best[1]) best = [`lugar:${id}`, n]; }
    return best[0];
  });
  await probe.context().close();
  const entities = [...new Set([...FIXED, most.replace(/^persona:/, '')])];

  const failures = [];
  let opened = 0;
  for (const screen of SCREENS) {
    for (const all of [false, true]) {
      for (const e of entities) {
        const view = `${screen.name} ${all ? 'all dates' : 'current'} ${e}`;
        const page = await openGraph(screen, `grafo=${e}&gvista=grafo${all ? '&gtodo=1' : ''}`);
        const s = await page.evaluate(snapshot);
        if (!s.graph || !s.nodes.length) { failures.push(`${view}: no radial graph drawn`); await page.context().close(); continue; }
        if (s.nodes.length + s.folded !== s.counted) failures.push(`${view}: the filters count ${s.counted}, the canvas shows ${s.nodes.length} nodes and ${s.folded} folded`);
        let seen = 0;
        for (const n of s.nodes) {
          const where = `${view} «${n.label}»`;
          if (!n.name.startsWith(n.label)) failures.push(`${where}: accessible name «${n.name.slice(0, 60)}» does not start with the label`);
          const el = page.locator(`#vista-grafo .gnodo[data-gnodo="${n.i}"]`);
          try {
            if (screen.touch) await el.tap(); else { await page.mouse.move(2, 2); await el.hover(); }
            await page.waitForFunction(() => { const c = document.querySelector('#grafo-tarjeta'); return c && !c.hidden; }, null);
          } catch { failures.push(`${where}: no card opens`); }
          const card = await page.evaluate(readCard);
          const now = await page.evaluate(() => document.querySelector('#vista-grafo .gnodo-centro .be-gnode__label')?.textContent.trim() || '');
          if (now !== s.centre) { failures.push(`${where}: the ${screen.touch ? 'tap' : 'hover'} changed the centre to «${now}» instead of opening a card`); break; }
          if (!card) break;   // one is enough: each of the others would wait for its whole time limit
          seen++;
          const expected = `${s.centre} · ${n.label}`;
          if (card.header !== expected) failures.push(`${where}: the card says «${card.header}», expected «${expected}»`);
          card.rows.forEach((r, k) => {
            if (!r.verb) failures.push(`${where}: connection ${k + 1} has no verb`);
            if (!r.refs && !r.sources) failures.push(`${where}: connection ${k + 1} «${r.verb}» has no reference`);
          });
          if (screen.touch) await page.keyboard.press('Escape');
        }
        opened += seen;
        t.diagnostic(`${view}: ${s.nodes.length} nodes, ${seen} cards read, ${s.folded} folded of ${s.counted}`);
        if (page.pageErrors.length) failures.push(`${view}: page errors: ${page.pageErrors.join(' | ')}`);
        await page.context().close();
      }
    }
  }
  assert.ok(opened > 0, 'no card was read');
  assert.deepEqual(failures, []);
});

test('no sector is lost at 390 x 844 or in a short desktop window', async (t) => {
  const failures = [];
  for (const screen of [{ name: '390', width: 390, height: 844, touch: true }, { name: '1280x720', width: 1280, height: 720, touch: false }]) {
    for (const all of [false, true]) {
      for (const e of [...FIXED, 'judas-hermano-de-jesus', 'ananias-de-damasco']) {
        const view = `${screen.name} ${all ? 'all dates' : 'current'} ${e}`;
        const page = await openGraph(screen, `grafo=${e}&gvista=grafo${all ? '&gtodo=1' : ''}`);
        const s = await page.evaluate(() => {
          const v = document.querySelector('#vista-grafo');
          const num = (x) => +(String(x).match(/\d+/) || [0])[0];
          const counted = [...v.querySelectorAll('[data-grafo-sector][aria-pressed="true"]')].reduce((x, b) => x + num(b.textContent), 0);
          if (v.classList.contains('vista-grafo--lista')) return { list: true, counted, rows: v.querySelectorAll('.grafo-lista .lista-fila').length };
          // Reachable: a finger or a pointer on the shape of each node or bubble lands on it (not on the folded sheet,
          // not on another node, not outside the window).
          const unreachable = [...v.querySelectorAll('.grafo-lienzo .gnodo')].filter((b) => {
            const r = b.querySelector('.be-node').getBoundingClientRect();
            return !b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
          }).map((b) => b.textContent.trim().slice(0, 30));
          return { counted, unreachable, nodes: v.querySelectorAll('.grafo-lienzo .gnodo[data-gnodo]').length, folded: [...v.querySelectorAll('.grafo-lienzo [data-grafo-abrir] .burbuja')].reduce((x, b) => x + num(b.textContent), 0) };
        });
        t.diagnostic(`${view}: ${s.list ? `list, ${s.rows} rows` : `${s.nodes} nodes, ${s.folded} folded, ${s.unreachable.length} out of reach`} of ${s.counted}`);
        if (s.list ? s.rows !== s.counted : s.nodes + s.folded !== s.counted) failures.push(`${view}: the filters count ${s.counted}, the view shows ${s.list ? `${s.rows} rows` : `${s.nodes} nodes and ${s.folded} folded`}`);
        if (s.unreachable?.length) failures.push(`${view}: ${s.unreachable.length} nodes out of reach: ${s.unreachable.slice(0, 3).join(' | ')}`);
        if (page.pageErrors.length) failures.push(`${view}: page errors: ${page.pageErrors.join(' | ')}`);
        await page.context().close();
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('an edge with a group word the graph does not know is still drawn and counted', async () => {
  const found = {};
  for (const mode of ['grafo', 'lista']) {
    const page = await openGraph(SCREENS[0], 'grafo=jesus&gvista=grafo');
    found[mode] = await page.evaluate(async (mode) => {
      const real = BE.aristas;
      // Another relation type and another group word, as a data model in English could send them.
      BE.aristas = (id) => (id === 'pablo' ? [...real(id), { sel: 'persona:aaron', grupo: 'People', verbo: 'lo enseña', tipoRel: 'mentor_of', origen: 'relation', tr: null, ref: 'Hch 22:3', fuentes: ['x'], razon: '', estado: 'verificado', deducido: false }] : real(id));
      BE.grafo.abrir('pablo');
      const sw = document.querySelector('[data-grafo-vigente]');
      if (sw.getAttribute('aria-checked') === 'true') sw.click();   // all dates: the new edge has no date span
      if (mode === 'lista') document.querySelector('[data-grafo-modo="lista"]').click();
      const v = document.querySelector('#vista-grafo');
      const num = (x) => +(String(x).match(/\d+/) || [0])[0];
      const counted = [...v.querySelectorAll('[data-grafo-sector]')].reduce((x, b) => x + num(b.textContent), 0);
      const said = num(v.querySelector('.sr-only')?.textContent.split(':').pop());
      let where = '';
      if (v.querySelector('[data-gnodo-sel="persona:aaron"], .grafo-lista [data-grafo-centro="persona:aaron"]')) where = mode === 'lista' ? 'list' : 'canvas';
      else {
        for (const b of v.querySelectorAll('[data-grafo-abrir]')) {
          b.click();
          await new Promise((r) => setTimeout(r, 50));
          if (document.querySelector('#grafo-tarjeta [data-grafo-centro="persona:aaron"]')) { where = `«+N» ${b.dataset.grafoAbrir}`; break; }
          b.click();
        }
      }
      return { where, counted, said };
    }, mode);
    assert.deepEqual(page.pageErrors, []);
    await page.context().close();
  }
  assert.ok(found.grafo.where, 'Aarón is not on the canvas nor in any «+N» list');
  assert.equal(found.lista.where, 'list', 'Aarón is not in the list view');
  assert.equal(found.grafo.counted, found.grafo.said, `the filters count ${found.grafo.counted}, the summary for screen readers says ${found.grafo.said}`);
});

/** A page with the card of a selection open, on the map. */
async function openCard(sel) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.pageErrors = [];
  page.on('pageerror', (e) => page.pageErrors.push(e.message));
  await page.route((url) => !url.href.startsWith(base.slice(0, base.lastIndexOf('/'))), (route) => route.abort());
  await page.goto(`${base}#sel=${sel}`);
  await page.waitForFunction(() => window.BE?.D && document.querySelector('#panel-cuerpo .be-card'), null, { timeout: 30000 });
  await page.evaluate(() => new Promise((ok) => { if (window.BE.chunks.ready(ok)) ok(); }));
  return page;
}
/** Selects and reads the open card: its correction links and the hint beside them. */
const readCorrections = (page, sel) => page.evaluate(async (sel) => {
  window.__be.seleccionar(BE.parseSel(sel), { mover: false, encuadrar: false });
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  return [...document.querySelectorAll('#panel-cuerpo a.proponer')].map((a) => ({ body: new URL(a.href).searchParams.get('body') || '', beside: a.parentElement.textContent }));
}, sel);

test('a card of each kind offers a correction, of a file that exists, and says that GitHub needs an account (F-063, F-046)', async () => {
  const page = await openCard('viaje:segundo-viaje');
  const FILES = [
    ['viaje:segundo-viaje', 'data/journeys/segundo-viaje.yaml', /Segundo viaje/], ['parada:segundo-viaje/9', 'data/journeys/segundo-viaje.yaml', /parada 9/],
    ['libro:hechos', 'data/books.yaml', /Hechos/], 
    ['lugar:filipos', 'data/places/filipos.yaml', /Filipos/], ['persona:lidia', 'data/people/lidia.yaml', /Lidia/], ['evento:exodo', 'data/events/exodo.yaml', /xodo/],
    ['periodo:potencia-romana', 'data/periods/potencia-romana.yaml', /Roma/],
  ];
  for (const [sel, file, names] of FILES) {
    const links = await readCorrections(page, sel);
    assert.equal(links.length, 1, `${sel}: ${links.length} links`);
    assert.ok(links[0].body.includes(`\`${file}\``), `${sel}: ${links[0].body.slice(0, 120)}`);
    assert.ok(fs.existsSync(path.join(ROOT, file)), `${file} does not exist`);
    assert.match(links[0].body, names, sel);
    assert.match(links[0].beside, /Se abre GitHub; hace falta una cuenta gratuita\./, sel);
  }
  // The line about the account is under the link: beside it, it broke in the middle.
  const place = await page.evaluate(() => { const a = document.querySelector('#panel-cuerpo a.proponer'); return { link: a.getBoundingClientRect().bottom, hint: a.nextElementSibling.getBoundingClientRect().top }; });
  assert.ok(place.hint >= place.link - 1, `the line starts at ${place.hint}, the link ends at ${place.link}`);
  // The end of the reading of a chapter offers it too, and a chapter the atlas says nothing about has nothing to correct.
  await page.evaluate(() => BE.lectura.abrir('hch-16'));
  const chapter = await page.locator('#vista-lectura a.proponer').evaluateAll((as) => as.map((a) => new URL(a.href).searchParams.get('body')));
  assert.equal(chapter.length, 1);
  assert.match(chapter[0], /`data\/coverage\/hechos\.yaml`/);
  assert.match(chapter[0], /Hechos 16/);
  const empty = await page.evaluate(() => {
    const box = document.createElement('div'), r = { linked: [], plain: [] };
    for (const l of BE.LIBROS || BE.D.libros) for (let c = 1; c <= l.capitulos; c++) {
      const told = BE.lectura.pasajes(l, c).map((p) => p.sel);
      box.innerHTML = BE.restoHtml(l, c, told);
      if (!told.length && !box.querySelector('.ficha-sec .be-list')) (box.querySelector('.proponer') ? r.linked : r.plain).push(`${l.slug} ${c}`);
    }
    return r;
  });
  assert.ok(empty.plain.length > 0, 'no chapter without data: this proves nothing');
  assert.deepEqual(empty.linked, [], 'a chapter without data offers a correction');
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

test('the card of a world power names its own rulers and its own events first (F-042)', async () => {
  const page = await openCard('periodo:potencia-asiria');
  const read = (id) => page.evaluate((id) => {
    const div = document.createElement('div');
    div.innerHTML = BE.tipo('periodo').ficha(id);
    const sections = [...div.querySelectorAll('.ficha-sec')].map((s) => ({ title: s.querySelector('.be-card__eyebrow')?.textContent.replace(/\s*\d+$/, '').trim(), rows: [...s.querySelectorAll('.be-list [data-sel]')].map((b) => b.dataset.sel) }));
    const events = sections.find((s) => /^Sucesos/.test(s.title));
    return { sections, eventsTitle: events?.title, first: events && BE.momentoEvento(BE.D.eventos.find((e) => `evento:${e.id}` === events.rows[0])),
      own: events?.rows.every((r) => { const e = BE.D.eventos.find((x) => `evento:${x.id}` === r); const p = BE.D.periodos.find((x) => x.id === id); return (p.sucesos || []).includes(e.id) || (e.lugares || []).some((l) => p.lugares.includes(l)); }),
      more: div.querySelector('[data-encuadrar]')?.dataset.encuadrar || '', text: div.textContent };
  }, id);
  const kingdoms = await page.evaluate(() => BE.D.periodos.filter((p) => p.tipo === 'rey' && / (en|sobre todo) (Judá|Israel)/.test(p.nombre)).map((p) => `periodo:${p.id}`));
  assert.ok(kingdoms.length > 20, `${kingdoms.length} kings of Israel and Judah`);
  const asiria = await read('potencia-asiria'), rulers = asiria.sections.find((s) => s.title === 'Gobernantes en orden')?.rows || [];
  assert.deepEqual(rulers.filter((r) => kingdoms.includes(r)), [], 'kings of Israel or Judah among the rulers of Assyria');
  assert.equal(asiria.eventsTitle, 'Sucesos');
  assert.ok(asiria.own, 'an event that is not of Assyria among its own');
  assert.ok(asiria.first >= -740, `the first event is of ${asiria.first}`);
  assert.doesNotMatch(asiria.text, /más en la línea de tiempo\./, 'a line that says there is more and leads nowhere');
  const roma = await read('potencia-romana');
  assert.ok((roma.sections.find((s) => s.title === 'Gobernantes en orden')?.rows || []).length >= 3, 'the emperors of Rome');
  // The card of an age with many kings shows the first ones and keeps the others behind one line.
  const age = await page.evaluate(() => {
    const div = document.createElement('div');
    div.innerHTML = BE.tipo('periodo').ficha('reyes-de-israel-y-juda');
    const rulers = [...div.querySelectorAll('.ficha-sec')].find((s) => /^Gobernantes/.test(s.querySelector('.be-card__eyebrow').textContent.trim()));
    const all = rulers.querySelectorAll('[data-sel]').length, folded = rulers.querySelectorAll('details [data-sel]').length;
    return { all, seen: all - folded, says: rulers.querySelector('details > summary')?.textContent, count: +rulers.querySelector('.cuenta').textContent };
  });
  assert.equal(age.seen, 12, `${age.seen} kings on screen at once`);
  assert.equal(age.all, age.count, 'a king is missing');
  assert.equal(age.says, `Ver los ${age.all - 12} que faltan`);
  // The last line is a button that moves the timeline.
  assert.match(asiria.more, /^-?\d/);
  const before = await page.evaluate(() => JSON.stringify(BE.E.vista));
  await page.locator('#panel-cuerpo [data-encuadrar]').last().click();
  await page.waitForFunction((b) => JSON.stringify(BE.E.vista) !== b, before);
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

test('a card leads to what belongs to it: the letter, the powers beside it and what else happened then (F-146)', async () => {
  const page = await openCard('evento:pablo-escribe-romanos');
  await page.locator('#panel-cuerpo [data-sel="carta:romanos"]', { hasText: 'Abrir la carta: Romanos' }).click();
  await page.waitForFunction(() => BE.E.sel?.tipo === 'carta' && BE.E.sel.id === 'romanos');
  const beside = await page.evaluate(() => {
    const box = document.createElement('div');
    box.innerHTML = BE.tipo('periodo').ficha('potencia-babilonica');
    return [...box.querySelectorAll('.be-list [data-sel]')].map((b) => [b.dataset.sel, b.textContent.replace(/\s+/g, ' ').trim()]).filter(([, t]) => /^(Antes|Después): /.test(t));
  });
  assert.deepEqual(beside.map(([sel]) => sel), ['periodo:potencia-asiria', 'periodo:potencia-medopersa']);
  await page.evaluate(() => BE.seleccionar({ tipo: 'evento', id: 'caida-de-samaria' }));
  await page.locator('#panel-cuerpo [data-que-mas]').click();
  await page.waitForFunction(() => !BE.E.sel && /740 a\.e\.c\./.test(document.querySelector('#panel-cuerpo')?.textContent || ''));
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => BE.E.sel?.id === 'caida-de-samaria');
  // Paul has a stop on the day of Romans: the overview was asked for, not his stop. Moving the date gives the stop back.
  await page.evaluate(() => BE.seleccionar({ tipo: 'evento', id: 'pablo-escribe-romanos' }));
  await page.locator('#panel-cuerpo [data-que-mas]').click();
  await page.waitForFunction(() => !BE.E.sel);
  const card = () => page.evaluate(() => { const box = document.createElement('div'); box.innerHTML = BE.fichaAhora(); return { overview: document.querySelector('#panel-cuerpo .be-card__title')?.textContent === box.querySelector('.be-card__title')?.textContent, stop: !!document.querySelector('#panel-cuerpo [data-parada], #panel-cuerpo .parada-nav'), title: document.querySelector('#panel-cuerpo .be-card__title')?.textContent.trim(), at: BE.dondeEsta(BE.E.t)?.en.key }; });
  await page.waitForTimeout(300);
  const asked = await card();
  assert.ok(asked.at, 'Paul has a stop on that day');
  assert.doesNotMatch(asked.title, /Corinto/, JSON.stringify(asked));
  assert.doesNotMatch(await page.locator('#panel-cuerpo').textContent(), /No sabemos dónde estaba Pablo/, 'he is in Corinto that day');
  await page.evaluate(() => BE.setT(BE.E.t + 0.01));
  await page.waitForFunction(() => /Corinto/.test(document.querySelector('#panel-cuerpo .be-card__title')?.textContent || ''));
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});

test('a journey shows that it is still to be checked, and its history (F-154)', async () => {
  const page = await openCard('viaje:abrahan-de-ur-a-haran');
  const read = (id) => page.evaluate((id) => { const box = document.createElement('div'); box.innerHTML = BE.tipo('viaje').ficha(id); return { foot: box.querySelector('.be-card__foot')?.textContent.trim() || '', text: box.textContent }; }, id);
  const by = await page.evaluate(() => ({ pending: BE.D.viajes.filter((v) => v.estado === 'pendiente').map((v) => v.id), history: BE.D.viajes.filter((v) => v.historial?.length || v.historia?.length).map((v) => v.id) }));
  assert.ok(by.pending.length && by.history.length, JSON.stringify(by));
  for (const id of by.pending) assert.match((await read(id)).foot, /Pendiente de verificar/, id);
  for (const id of by.history) assert.match((await read(id)).text, /Historial/, id);
  await page.context().close();
});

test('a person has one row of actions, the same and at the same place as a place (I-12, F-090)', async () => {
  const page = await openCard('persona:ezequiel');
  const row = async (sel) => {
    await page.evaluate((s) => BE.seleccionar(BE.parseSel(s)), sel);
    await page.waitForFunction((s) => document.querySelector('#panel-cuerpo [data-compartir-ficha]')?.dataset.compartirFicha === s, sel);
    return page.evaluate(() => {
      const body = document.querySelector('#panel-cuerpo'), rows = body.querySelectorAll('.acciones-estudio'), bs = [...rows[0].querySelectorAll('button')], card = body.querySelector('.be-card').getBoundingClientRect();
      return { rows: rows.length, relations: body.querySelectorAll('[data-relacionar]').length,
        look: bs.map((b) => `${b.textContent.trim()}|${b.className}`), left: Math.round(bs[0].getBoundingClientRect().left), under: Math.round(bs[0].getBoundingClientRect().top - card.bottom) };
    });
  };
  const person = await row('persona:ezequiel');
  assert.deepEqual([person.rows, person.relations, person.look.length], [1, 1, 2], JSON.stringify(person));
  assert.deepEqual(person, await row('lugar:listra'));
  await page.context().close();
});

test('a card marks only what is still to be checked, and has no empty foot (I-16)', async () => {
  const page = await openCard('persona:pedro');
  const seen = await page.evaluate(() => {
    const D = BE.D, lists = { persona: Object.values(BE.PERS), lugar: Object.values(BE.L), evento: D.eventos, periodo: D.periodos, carta: D.cartas, viaje: D.viajes, hallazgo: D.hallazgos,
      parada: BE.P.map((s) => ({ id: s.key, estado: s.p.estado })), libro: BE.LIBROS.map((l) => ({ id: l.slug, estado: 'verificado' })) };
    const out = {};
    for (const [kind, all] of Object.entries(lists)) {
      const r = out[kind] = { checked: 0, pending: 0, wrong: [] };
      for (const state of ['verificado', 'pendiente']) {
        for (const x of all.filter((o) => (o.estado === 'verificado') === (state === 'verificado')).slice(0, 25)) {
          const box = document.createElement('div');
          box.innerHTML = BE.tipo(kind).ficha(x.id);
          const marks = [...box.querySelectorAll('.estado')].map((e) => e.textContent), feet = [...box.querySelectorAll('.be-card__foot')];
          const right = state === 'verificado' ? !marks.includes('Pendiente de verificar') : marks.includes('Pendiente de verificar');
          if (!right || marks.includes('Verificado') || feet.some((f) => !f.textContent.trim() && !f.querySelector('a, button, [title], [aria-label]'))) r.wrong.push(x.id);
          r[state === 'verificado' ? 'checked' : 'pending']++;
        }
      }
    }
    return out;
  });
  for (const [kind, r] of Object.entries(seen)) { assert.ok(r.checked > 0, `${kind}: none was read`); assert.deepEqual(r.wrong, [], kind); }
  assert.ok(Object.values(seen).some((r) => r.pending > 0), 'no pending record was read');
  // The sources stay where they were.
  assert.ok(await page.locator('#panel-cuerpo .por-que, #panel-cuerpo [class*="fuente"]').count() > 0);
  assert.deepEqual(page.pageErrors, []);
  await page.context().close();
});
