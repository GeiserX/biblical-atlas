// The person card (site/js/tipos/persona.js), in a real headless browser:
//  - «Familia y cargo» sits inside the first card, right under the summary: parents, spouses, children, siblings if few,
//    predecessor and successor in an office (the vocabulary's `succeeds`, both ways) and the offices with their period,
//    each person a button that selects it. Nabucodonosor shows his successor Evil-Merodac and his reign, and his father
//    and predecessor Nabopolasar, whom only Perspicacia names: a relation backed by a jw.org publication is shown, with
//    a chip that links that publication.
//  - The other relations come in groups by kind. A group of more than three is folded behind a button with its count
//    (aria-expanded, aria-controls, Enter opens it) and opens to the same rows as before: verb, name, passage chip and
//    caption. A group of three or fewer stays open. What was opened stays open when the card is painted again.
//  - Nothing is lost: over every person in the data, every person or place a relation of theirs names is still in the
//    card, the group counts add up to the header, and only groups of more than three are folded.
//  - On a phone (390 x 844, touch) a group's button is at least 44 px tall.
//  - A person lights up only the places tied to them (lazosLugar), and the card of a place opened from the person says
//    first what ties the two.
//  - The place card (site/js/tipos/lugar.js) names the same year as the header, and a place with no date says so and
//    leaves the date alone.
//
// Run from the root of the repository, one browser at a time:
//   node --test --test-concurrency=1 tests/site/ficha-persona.test.mjs
// Needs playwright-core with a Chromium (importable, or PLAYWRIGHT_CORE=<path to playwright-core>). It uses
// site/data.json when it exists, BE_DATA_FILE=<data.json> when given, or builds the data into a temporary directory
// with python3 scripts/build.py. BE_SITE_DIR=<dir> tests another copy of the site (a checkout of main is the control,
// and fails: it has one flat list and no «Familia y cargo»).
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
  if (process.env.PLAYWRIGHT_MODULE_DIR) tries.push(path.join(process.env.PLAYWRIGHT_MODULE_DIR, 'playwright-core'), path.join(process.env.PLAYWRIGHT_MODULE_DIR, 'playwright'));
  for (const t of tries) { try { const m = req(t); if (m.chromium) return m.chromium; } catch { /* next */ } }
  throw new Error('playwright-core not found: run with `npx -y -p playwright-core@1 node --test tests/site/ficha-persona.test.mjs`.');
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
function serve(dir, dataFile) {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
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
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'be-ficha-persona-'));
    execFileSync('python3', [path.join(ROOT, 'scripts/build.py'), '--salida', tmp], { cwd: ROOT, stdio: 'pipe' });
    data = path.join(tmp, 'data.json');
  }
  server = await serve(SITE_DIR, data);
  base = `http://127.0.0.1:${server.address().port}/`;
  const chromium = loadChromium();
  try { browser = await chromium.launch({ headless: true }); }
  catch { browser = await chromium.launch({ headless: true, channel: 'chrome' }); }
});
afterEach(async () => { for (const c of browser?.contexts() || []) await c.close().catch(() => {}); });
after(async () => { await browser?.close(); server?.close(); if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); });

/** The map page with a card open and painted (the detail chunk loaded): of a person, by its id, or of any selection
    («lugar:corinto»). The map itself never loads: every host but the local server is blocked. */
async function openCard(what, screen = DESKTOP, t = -600) {
  const sel = what.includes(':') ? what : `persona:${what}`, id = sel.slice(sel.indexOf(':') + 1);
  const context = await browser.newContext({ deviceScaleFactor: 1, ...screen });
  context.setDefaultTimeout(15000);
  const page = await context.newPage();
  page.pageErrors = [];
  page.on('pageerror', (e) => page.pageErrors.push(e.message));
  await page.route((url) => !url.href.startsWith(base), (r) => r.abort());
  await page.goto(`${base}index.html#t=${t}&v=40&sel=${sel}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction((id) => window.BE?.D && window.BE.E.sel?.id === id && document.querySelector('#panel-cuerpo h2')
    && window.BE.chunks.loaded.length, id, { timeout: 30000 });   // the texts of the other cards too
  return page;
}
const frames = (page) => page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));

test('Nabucodonosor: «Familia y cargo» under the summary names his successor and his reign, and each is a button', async () => {
  const page = await openCard('nabucodonosor-ii');
  const block = await page.evaluate(() => {
    const cuerpo = document.querySelector('#panel-cuerpo');
    const b = cuerpo.querySelector('.familia-cargo');
    if (!b) return null;
    const first = cuerpo.querySelector('.be-card');
    const summary = first.querySelector('.en-una-frase');
    const rows = [...b.querySelectorAll('dt')].map((dt) => ({ dt: dt.textContent.trim(), sels: [...dt.nextElementSibling.querySelectorAll('[data-sel]')].map((x) => x.dataset.sel) }));
    return {
      inFirstCard: first.contains(b),
      afterSummary: !!summary && !!(summary.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING),
      heading: b.querySelector('.be-card__eyebrow')?.textContent.trim(), rows,
    };
  });
  assert.ok(block, 'the card has a «Familia y cargo» block');
  assert.ok(block.inFirstCard && block.afterSummary, 'the block sits in the first card, under the summary');
  assert.equal(block.heading, 'Familia y cargo');
  const row = (t) => block.rows.find((r) => r.dt === t);
  assert.deepEqual(row('Hijos')?.sels || row('Hijo')?.sels, ['persona:evil-merodac']);
  assert.deepEqual(row('Sucesor')?.sels, ['persona:evil-merodac'], 'his successor in office, from the vocabulary\'s succeeds');
  assert.deepEqual(row('Cargo')?.sels, ['periodo:nabucodonosor-ii'], 'his office links its period');
  // His father and predecessor Nabopolasar: the Bible does not name him, Perspicacia does. A relation backed by a jw.org
  // publication counts as referenced, and its chip links that publication instead of a passage.
  assert.deepEqual(row('Predecesor')?.sels, ['persona:nabopolasar'], 'his predecessor, backed only by Perspicacia');
  const padre = block.rows.find((r) => r.sels.includes('persona:nabopolasar') && r.dt !== 'Predecesor');
  assert.ok(padre, `his father is in the block: ${JSON.stringify(block.rows)}`);
  const chip = await page.evaluate(() => [...document.querySelectorAll('.familia-cargo dd')].find((dd) => dd.querySelector('[data-sel="persona:nabopolasar"]'))
    ?.querySelector('a.chip-fuente')?.getAttribute('href'));
  assert.match(chip || '', /^https:\/\/www\.jw\.org\//, 'the chip links the jw.org publication that names him');
  // The chip selects that person, by the same path as any data-sel button.
  await page.locator('.familia-cargo dt:text-is("Sucesor") + dd [data-sel="persona:evil-merodac"]').click();
  await page.waitForFunction(() => window.BE.E.sel?.id === 'evil-merodac');
  assert.deepEqual(page.pageErrors, []);
});

test('Nabucodonosor: the relations come in groups; a big one is folded and opens to the same rows, by mouse and by keyboard', async () => {
  const page = await openCard('nabucodonosor-ii');
  const groups = await page.evaluate(() => [...document.querySelectorAll('#panel-cuerpo .rel-grupo')].map((g) => {
    const btn = g.querySelector('.rel-grupo__boton');
    const list = g.querySelector('.relaciones');
    return { title: g.querySelector('.rel-grupo__titulo').textContent.replace(/\s+/g, ' ').trim(), button: !!btn, expanded: btn?.getAttribute('aria-expanded') ?? null,
      controls: btn ? document.getElementById(btn.getAttribute('aria-controls')) === list : null, hidden: list.hidden, visible: list.getClientRects().length > 0, n: list.children.length };
  }));
  const servicio = groups.find((g) => g.title.startsWith('A su servicio'));
  assert.ok(servicio, `a group of those who served him: ${JSON.stringify(groups.map((g) => g.title))}`);
  assert.equal(servicio.n, 14);
  assert.deepEqual([servicio.button, servicio.expanded, servicio.controls, servicio.hidden, servicio.visible], [true, 'false', true, true, false], 'folded behind its button');
  for (const g of groups) assert.equal(g.button, g.n > 3, `${g.title}: folded only when it has more than three`);
  for (const g of groups.filter((x) => !x.button)) assert.ok(g.visible, `${g.title}: a small group stays open`);
  const header = await page.evaluate(() => [...document.querySelectorAll('#panel-cuerpo .ficha-sec h3')].find((h) => /^Relaciones/.test(h.textContent))?.querySelector('.cuenta')?.textContent);
  assert.equal(Number(header), groups.reduce((s, g) => s + g.n, 0), 'the header counts every row of the groups');
  // Keyboard: focus the button and press Enter.
  const btn = page.locator('.rel-grupo__boton', { hasText: 'A su servicio' });
  await btn.focus();
  await page.keyboard.press('Enter');
  assert.equal(await btn.getAttribute('aria-expanded'), 'true');
  const rows = await page.evaluate(() => {
    const b = [...document.querySelectorAll('.rel-grupo__boton')].find((x) => x.textContent.includes('A su servicio'));
    const list = document.getElementById(b.getAttribute('aria-controls'));
    return { visible: list.getClientRects().length > 0, rows: [...list.children].map((li) => ({ verb: li.querySelector('.rel-verbo')?.textContent.trim(), sel: li.querySelector('[data-sel]')?.dataset.sel, ref: !!li.querySelector('.be-ref'), caption: !!li.querySelector('.rel-razon') })) };
  });
  assert.ok(rows.visible);
  const abednego = rows.rows.find((r) => r.sel === 'persona:abednego');
  assert.ok(abednego, 'Abednego is in the group');
  assert.match(abednego.verb, /Nabucodonosor es su señor/);
  assert.ok(rows.rows.every((r) => r.ref && r.caption), 'each row keeps its passage chip and its caption');
  // A repaint of the same card (the videos arriving) keeps it open; the mouse closes it again.
  await page.evaluate(() => window.BE.pintarPanel(true));
  await frames(page);
  assert.equal(await page.locator('.rel-grupo__boton', { hasText: 'A su servicio' }).getAttribute('aria-expanded'), 'true', 'still open after a repaint');
  await page.locator('.rel-grupo__boton', { hasText: 'A su servicio' }).click();
  assert.equal(await page.locator('.rel-grupo__boton', { hasText: 'A su servicio' }).getAttribute('aria-expanded'), 'false');
  // The name in a row selects that person.
  await page.locator('.rel-grupo__boton', { hasText: 'A su servicio' }).click();
  await page.locator('.rel-grupo [data-sel="persona:abednego"]').click();
  await page.waitForFunction(() => window.BE.E.sel?.id === 'abednego');
  assert.deepEqual(page.pageErrors, []);
});

test('every person: no relation is lost, the counts add up and only groups of more than three fold', async () => {
  const page = await openCard('jesus');
  const bad = await page.evaluate(() => {
    const BE = window.BE;
    const out = [];
    const div = document.createElement('div');
    for (const id of Object.keys(BE.PERS)) {
      div.innerHTML = BE.tipo('persona').ficha(id);
      const shown = new Set([...div.querySelectorAll('.familia-cargo [data-sel], .relaciones [data-sel]')].map((x) => x.dataset.sel));
      for (const a of BE.aristas(id)) {
        if (a.origen === 'relacion' && !shown.has(a.sel)) { out.push(`${id}: ${a.verbo} ${a.sel} is not in the card`); break; }
      }
      const groups = [...div.querySelectorAll('.rel-grupo')];
      const n = groups.reduce((s, g) => s + g.querySelector('.relaciones').children.length, 0);
      const header = [...div.querySelectorAll('.ficha-sec h3')].find((h) => /^Relaciones/.test(h.textContent))?.querySelector('.cuenta');
      if (n && Number(header?.textContent) !== n) out.push(`${id}: header ${header?.textContent} for ${n} rows`);
      for (const g of groups) {
        const k = g.querySelector('.relaciones').children.length;
        if (!!g.querySelector('.rel-grupo__boton') !== k > 3) out.push(`${id}: a group of ${k} is ${k > 3 ? 'open' : 'folded'}`);
      }
      // Nobody is listed twice inside «Familia y cargo» under the same row.
      for (const dd of div.querySelectorAll('.familia-cargo dd')) {
        const sels = [...dd.querySelectorAll('[data-sel]')].map((x) => x.dataset.sel);
        if (new Set(sels).size !== sels.length) out.push(`${id}: a «Familia y cargo» row repeats someone`);
      }
      if (out.length > 20) break;
    }
    return out;
  });
  assert.deepEqual(bad, []);
});

test('big and small cards render the block and the groups; on a phone the group buttons are 44 px tall', async () => {
  for (const id of ['jesus', 'pablo', 'david', 'pedro', 'moises']) {
    const page = await openCard(id, PHONE);
    const r = await page.evaluate(() => ({
      groups: document.querySelectorAll('#panel-cuerpo .rel-grupo').length,
      heights: [...document.querySelectorAll('#panel-cuerpo .rel-grupo__boton')].map((b) => b.getBoundingClientRect().height).filter((h) => h > 0),
    }));
    assert.ok(r.groups > 0, `${id}: the relations come in groups`);
    for (const h of r.heights) assert.ok(h >= 44, `${id}: a group button ${h} px tall on a phone`);
    assert.deepEqual(page.pageErrors, []);
    await page.context().close();
  }
  // David: his children are many, so they go in one wrapping row; his nine brothers go below, folded.
  const page = await openCard('david');
  const d = await page.evaluate(() => ({
    children: document.querySelector('.familia-cargo dt:nth-of-type(n)') && [...document.querySelectorAll('.familia-cargo dt')].find((dt) => dt.textContent === 'Hijos')?.nextElementSibling.querySelector('ul').className,
    brothers: [...document.querySelectorAll('.rel-grupo__boton')].some((b) => b.textContent.startsWith('Hermanos')),
  }));
  assert.equal(d.children, 'fam-fila');
  assert.ok(d.brothers, 'many brothers fold below');
});

test('a person lights up the places tied to them, not those of an event that only names them', async () => {
  const page = await openCard('ciro');
  const r = await page.evaluate(() => {
    const { BE } = window, out = { ajenos: [], cartas: [], sinLazo: [], personas: 0 };
    for (const id of Object.keys(BE.PERS)) {
      const { lugares, principales } = BE.implicados({ tipo: 'persona', id }), lazos = BE.lazosLugar(id);
      if (!lugares.size) continue;
      out.personas++;
      const con = new Set(lazos.map((x) => x.lugar));
      for (const l of lugares) if (!con.has(l)) out.sinLazo.push(`${id}: ${l}`);
      for (const l of principales) if (!lugares.has(l)) out.sinLazo.push(`${id}: ${l} (principal)`);
      // An event whose list of those present leaves the person out ties them to nothing, unless it gives them a role.
      for (const x of lazos.filter((x) => x.sel?.startsWith('evento:'))) {
        const e = BE.D.eventos.find((v) => `evento:${v.id}` === x.sel);
        if (e.presentes && !e.presentes.includes(id) && !e.roles?.[id]?.place) out.ajenos.push(`${id}: ${e.id}`);
      }
    }
    // Philemon gets the letter at Colossae; it was written in Rome, where he never was.
    const f = BE.implicados({ tipo: 'persona', id: 'filemon' }).lugares;
    out.cartas = [f.has('colosas'), f.has('roma')];
    return out;
  });
  assert.ok(r.personas > 300, `only ${r.personas} people have places`);
  assert.deepEqual(r.sinLazo, []);
  assert.deepEqual(r.ajenos, []);
  assert.deepEqual(r.cartas, [true, false]);
  assert.deepEqual(page.pageErrors, []);
});

test('a place opened from a person says first what ties the two, and opened otherwise it does not', async () => {
  const page = await openCard('rut');
  const lugar = await page.evaluate(() => document.querySelector('#panel-cuerpo [data-sel^="lugar:"]')?.dataset.sel);
  assert.ok(lugar, 'the card of Rut has a place to open');
  await page.click(`#panel-cuerpo [data-sel="${lugar}"]`);
  await page.waitForFunction((sel) => `lugar:${window.BE.E.sel?.id}` === sel && document.querySelector('#panel-cuerpo h2'), lugar);
  await frames(page);
  const r = await page.evaluate(() => {
    const secs = [...document.querySelectorAll('#panel-cuerpo .be-card')], lazo = document.querySelector('.lazo-lugar');
    return { orden: secs.indexOf(lazo), titulo: lazo?.querySelector('h3')?.textContent, filas: lazo?.querySelectorAll('li').length, vuelta: !!lazo?.querySelector('[data-sel="persona:rut"]') };
  });
  assert.equal(r.orden, 1, `right under the place's own card: ${JSON.stringify(r)}`);
  assert.match(r.titulo, /^Rut y este lugar/);
  assert.ok(r.filas >= 1 && r.vuelta, JSON.stringify(r));
  await page.evaluate(() => { location.hash = 't=-600&sel=lugar:jerico'; });
  await page.waitForFunction(() => window.BE.E.sel?.id === 'jerico');
  await frames(page);
  assert.equal(await page.locator('.lazo-lugar').count(), 0);
  assert.deepEqual(page.pageErrors, []);
});

test('a person who ruled a place «lo gobernó»; a high priest had an office there', async () => {
  const page = await openCard('caifas');
  const r = await page.evaluate(() => {
    const { BE } = window, tipo = new Map(BE.D.periodos.map((p) => [`periodo:${p.id}`, p.tipo])), out = {};
    for (const id of Object.keys(BE.PERS)) for (const x of BE.lazosLugar(id)) if (tipo.has(x.sel)) (out[tipo.get(x.sel)] ??= {})[x.texto.split(':')[0]] = true;
    const de = (id, l) => BE.lazosLugar(id).filter((x) => x.lugar === l && tipo.has(x.sel)).map((x) => x.texto);
    return { palabras: Object.fromEntries(Object.entries(out).map(([k, v]) => [k, Object.keys(v)])), aaron: de('aaron', 'monte-hor'), caifas: de('caifas', 'jerusalen') };
  });
  assert.deepEqual(r.aaron, ['su cargo aquí: Aarón, sumo sacerdote']);
  assert.deepEqual(r.caifas, ['su cargo aquí: Caifás, sumo sacerdote']);
  const gobierna = ['rey', 'emperador', 'gobernador'];
  assert.ok(r.palabras.rey && r.palabras['sumo-sacerdote'], JSON.stringify(r.palabras));
  for (const [tipo, palabras] of Object.entries(r.palabras)) assert.deepEqual(palabras, [gobierna.includes(tipo) ? 'lo gobernó' : 'su cargo aquí'], tipo);
  assert.deepEqual(page.pageErrors, []);
});

test('what ties a place to a person goes with the click that opened it, not with the place', async () => {
  const page = await openCard('caifas');
  const lazo = page.locator('.lazo-lugar');
  await page.locator('#panel-cuerpo [data-sel="lugar:jerusalen"]:visible').first().click();
  await lazo.waitFor();
  // The date moves and the card is painted again: it still comes from Caiaphas.
  await page.evaluate(() => window.BE.setT(window.BE.E.t + 1));
  await frames(page); await frames(page);
  assert.equal(await lazo.count(), 1);
  // Nothing chosen, and then Jerusalem on its own, from the search and from another card.
  await page.evaluate(() => window.BE.seleccionar(null));
  await page.waitForFunction(() => !window.BE.E.sel);
  await page.locator('#q').fill('Jerusalén');
  await page.locator('#resultados [data-i]').first().waitFor();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.BE.E.sel?.id === 'jerusalen' && /Jerusalén/.test(document.querySelector('#panel-cuerpo h2')?.textContent || ''));
  await frames(page); await frames(page);
  assert.equal(await lazo.count(), 0, await page.locator('#panel-cuerpo').innerText());
  assert.deepEqual(page.pageErrors, []);
});

test('the place card names the year of the header, on both sides of the change of era', async () => {
  const page = await openCard('pablo');
  for (const [de, a] of [[0.6, 1.2], [1.2, 0.9], [-585.4, -584.9]]) {
    await page.evaluate(async ([de, a]) => {
      window.BE.seleccionar({ tipo: 'lugar', id: 'roma' }, { mover: false, encuadrar: false });
      for (const t of [de, a]) { window.BE.setT(t); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); }
    }, [de, a]);
    const r = await page.evaluate(() => ({ ficha: document.querySelector('#lugar-ahora .titulo-ahora')?.textContent, esperado: window.BE.fmtAnio(Math.floor(window.BE.E.t)) }));
    assert.ok(r.ficha?.includes(r.esperado), `from ${de} to ${a}: ${JSON.stringify(r)}`);
  }
  assert.deepEqual(page.pageErrors, []);
});

test('a place with no date says «sin fecha en los datos» and leaves the date alone', async () => {
  const page = await openCard('pablo');
  const r = await page.evaluate(async () => {
    const { BE } = window, paint = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    const con = new Set([...BE.D.eventos.flatMap((e) => e.lugares || []), ...BE.D.viajes.flatMap((v) => v.paradas.map((p) => p.lugar)), ...BE.D.periodos.flatMap((p) => p.lugares || []),
      ...BE.D.cartas.flatMap((c) => [...BE.origenesCarta(c), ...BE.destinosCarta(c)]), ...(BE.D.hallazgos || []).map((h) => h.lugar_hallazgo), ...Object.values(BE.PERS).flatMap((p) => [...(p.relaciones || []).map((x) => x.lugar), ...(p.offices || []).map((o) => o.place)])]);
    const id = Object.values(BE.L).find((l) => l.lat != null && !con.has(l.id) && !(l.nombres || []).some((n) => n.desde != null || n.hasta != null))?.id;
    BE.setT(-600); await paint();
    BE.seleccionar({ tipo: 'lugar', id }); await paint(); await paint();
    return { id, t: BE.E.t, texto: document.querySelector('#lugar-ahora')?.textContent.replace(/\s+/g, ' ') };
  });
  assert.ok(r.id, 'the data have a place with no date');
  assert.match(r.texto, /sin fecha en los datos/);
  assert.doesNotMatch(r.texto, /e\.c\./, `no year of the cursor: ${JSON.stringify(r)}`);
  assert.equal(r.t, -600);
  assert.deepEqual(page.pageErrors, []);
});

test('one timeline paint per selection frame and late videos preserve the open card', async () => {
  const page = await openCard('nabucodonosor-ii', PHONE);
  // A fresh navigation starts a new video request. Hold it until the reader has scrolled.
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/videos-personas.json', async route => {
    await gate;
    await route.fulfill({ json: { pedro: [{ titulo: 'Pedro', url: 'https://example.org/' }] } });
  });
  await page.goto(base + '#t=-600&v=40');
  await page.waitForFunction(() => window.__be && BE.chunks.loaded.length);
  await frames(page);
  const paints = await page.evaluate(async () => {
    let count = 0;
    const paint = BE.pintarLineaFija;
    BE.pintarLineaFija = Object.assign(function () {
      count++;
      paint();
      BE.pintarLineaFija.claveV = paint.claveV;
    }, paint);
    BE.seleccionar({ tipo: 'persona', id: 'pedro' });
    await new Promise(requestAnimationFrame);
    if (document.querySelector('#panel-cuerpo[aria-busy=true]')) await new Promise(requestAnimationFrame);
    return count;
  });
  await page.waitForSelector('#panel-cuerpo [data-grafo="persona:pedro"]');
  await frames(page);
  const scroll = await page.evaluate(() => {
    const body = document.querySelector('#panel-cuerpo');
    window.cardHeading = body.querySelector('h2');
    body.querySelector('[data-grafo="persona:pedro"]').focus({ preventScroll: true });
    body.scrollTop = 60;
    return body.scrollTop;
  });
  release();
  await page.waitForSelector('#panel-cuerpo .videos', { state: 'attached' });
  const after = await page.evaluate(() => ({
    heading: window.cardHeading === document.querySelector('#panel-cuerpo h2'),
    focus: document.activeElement.dataset.grafo,
    scroll: document.querySelector('#panel-cuerpo').scrollTop,
  }));
  assert.ok(scroll > 0);
  assert.deepEqual({ paints, ...after }, { paints: 1, heading: true, focus: 'persona:pedro', scroll });
  assert.deepEqual(page.pageErrors, []);
});

test('the first frame keeps the selected heading while details arrive and Back cancels pending work', async () => {
  const page = await openCard('nabucodonosor-ii', PHONE);
  await frames(page);
  const result = await page.evaluate(async () => {
    const body = document.querySelector('#panel-cuerpo');
    const frame = () => new Promise(requestAnimationFrame);
    window.dispatchEvent(new PointerEvent('pointerdown'));
    BE.seleccionar({ tipo: 'lugar', id: 'jerusalen' });
    await frame();
    const heading = body.querySelector('h2');
    const top = heading.getBoundingClientRect().top;
    const early = !body.querySelector('#lugar-ahora, .acciones-estudio') && body.getAttribute('aria-busy') === 'true';
    body.focus({ preventScroll: true });
    await frame();
    return { early, complete: !!body.querySelector('#lugar-ahora') && !!body.querySelector('.acciones-estudio') && !body.hasAttribute('aria-busy'),
      heading: heading.textContent, stable: heading.isConnected && top === heading.getBoundingClientRect().top,
      focused: document.activeElement === body };
  });
  assert.deepEqual(result, { early: true, complete: true, heading: 'Jerusalén', stable: true, focused: true });
  await page.evaluate(() => {
    BE.seleccionar({ tipo: 'persona', id: 'pedro' });
    document.getElementById('atras').click();
  });
  await page.waitForFunction(() => BE.E.sel?.id === 'jerusalen' && !document.querySelector('#panel-cuerpo[aria-busy]'));
  await frames(page);
  assert.equal(await page.locator('#panel-cuerpo h2').first().textContent(), 'Jerusalén');
  assert.equal(await page.locator('#panel-cuerpo [data-grafo="persona:pedro"]').count(), 0);
  assert.deepEqual(page.pageErrors, []);
});

test('a card half painted is finished before printing, and never moves the map from the frame Back restores', async () => {
  const page = await openCard('nabucodonosor-ii');
  await frames(page);
  const result = await page.evaluate(async () => {
    const body = document.querySelector('#panel-cuerpo'), frame = () => new Promise(requestAnimationFrame);
    const now = () => ({ busy: body.hasAttribute('aria-busy'), details: body.querySelectorAll('#lugar-ahora').length });
    BE.seleccionar({ tipo: 'lugar', id: 'jerusalen' });
    await frame();
    const half = now();
    dispatchEvent(new Event('beforeprint'));
    const paper = now();
    await frame(); await frame();
    const later = now();
    BE.seleccionar({ tipo: 'persona', id: 'pedro' });
    await frame();
    const pending = now().busy, calls = [], { encuadrar, ponerMarco } = BE.mapa, { marco } = BE.historia;
    BE.mapa.encuadrar = () => calls.push('selection');
    BE.mapa.ponerMarco = () => calls.push('saved');
    BE.historia.marco = () => ({ lon: 35, lat: 32, zoom: 6 });
    history.replaceState(history.state, '', '#t=40&v=40&sel=persona:pedro');
    BE.aplicarHash(false);   // what Back does
    await frame(); await frame(); await frame();
    Object.assign(BE.mapa, { encuadrar, ponerMarco });
    BE.historia.marco = marco;
    return { half, paper, later, pending, calls, busy: now().busy, whole: !!body.querySelector('.acciones-estudio') && body.querySelectorAll(':scope > .be-card').length > 1 };
  });
  assert.deepEqual(result, { half: { busy: true, details: 0 }, paper: { busy: false, details: 1 }, later: { busy: false, details: 1 },
    pending: true, calls: ['saved'], busy: false, whole: true });
  assert.deepEqual(page.pageErrors, []);
});

test('the videos of a chapter that come late fill their place without painting the card again', async () => {
  const page = await openCard('nabucodonosor-ii', PHONE);
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  await page.route('**/videos-pasajes.json', async (route) => {
    await gate;
    await route.fulfill({ json: { hechos: { capitulos: { 16: [{ titulo: 'Un vídeo', url: 'https://example.org/' }] } } } });
  });
  await page.goto(`${base}index.html#sel=pasaje:hch-16`);
  await page.waitForSelector('#panel-cuerpo [data-chapter-videos]', { state: 'attached' });
  await page.waitForFunction(() => BE.chunks.loaded.length && document.querySelector('#panel-cuerpo .acciones-estudio'));
  await frames(page);
  await page.evaluate(() => { window.cardHeading = document.querySelector('#panel-cuerpo h2'); });
  release();
  await page.waitForSelector('#panel-cuerpo .videos', { state: 'attached' });
  await frames(page);
  assert.equal(await page.evaluate(() => window.cardHeading === document.querySelector('#panel-cuerpo h2')), true);
  assert.deepEqual(page.pageErrors, []);
});

test('a list of videos that fails leaves no empty slot in the card of a person or of a chapter', async () => {
  const page = await openCard('nabucodonosor-ii', PHONE);
  await page.route('**/videos-p*.json', (route) => route.abort());
  for (const sel of ['persona:pablo', 'pasaje:hch-16']) {
    await page.goto(`${base}index.html?${sel.length}#sel=${sel}`);
    await page.waitForFunction(() => BE.chunks.loaded.length && document.querySelector('#panel-cuerpo h2'));
    await page.waitForFunction(() => !document.querySelector('#panel-cuerpo template'), null, { timeout: 10000 });
    await page.evaluate(() => BE.pintarPanel(true));
    await frames(page);
    assert.equal(await page.locator('#panel-cuerpo template').count(), 0, `${sel}: painted again, it waits for a list that will not come`);
  }
});

test('the videos of a place or of a stop that come late fill their place, and the card is not painted again', async () => {
  for (const [sel, place] of [[{ tipo: 'lugar', id: 'jerusalen' }, 'jerusalen'], [{ tipo: 'parada', id: 'abrahan-de-ur-a-haran/1' }, 'ur']]) {
    const page = await openCard('nabucodonosor-ii', PHONE);
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    await page.route('**/videos.json', async (route) => {
      await gate;
      await route.fulfill({ json: { [place]: [{ titulo: 'Un vídeo que llega tarde', url: 'https://example.org/' }] } });
    });
    await page.evaluate((sel) => BE.seleccionar(sel), sel);
    await page.waitForSelector('#panel-cuerpo [data-place-videos]', { state: 'attached' });
    await frames(page);
    const top = await page.evaluate(() => {
      const body = document.querySelector('#panel-cuerpo');
      window.cardHeading = body.querySelector('h2');
      body.focus({ preventScroll: true });
      body.scrollTop = 60;
      return body.scrollTop;
    });
    release();
    await page.waitForSelector('#panel-cuerpo .videos', { state: 'attached' });
    await frames(page);
    assert.deepEqual(await page.evaluate(() => {
      const body = document.querySelector('#panel-cuerpo');
      return { same: window.cardHeading.isConnected, focused: document.activeElement === body, top: body.scrollTop,
        lists: [...body.querySelectorAll('.videos')].filter((x) => x.textContent.includes('Un vídeo que llega tarde')).length };
    }), { same: true, focused: true, top, lists: 1 }, sel.tipo);
    assert.deepEqual(page.pageErrors, []);
    await page.context().close();
  }
});

test('the path stands on stops only, where it opens the journey, and «Cerrar ficha» covers nothing (I-01)', async () => {
  const page = await openCard('persona:pedro', DESKTOP, 50.5);
  const read = (sel) => page.evaluate(async (x) => {
    const { BE } = window;
    BE.seleccionar(BE.parseSel(x), { mover: false, encuadrar: false });
    await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    const pc = document.getElementById('panel-cuerpo'), row = pc.querySelector('.be-crumbs');
    const tools = (pc.querySelector('.card-tools') || pc.querySelector('.cerrar-ficha')).getBoundingClientRect(), card = pc.querySelector('.be-card').getBoundingClientRect();
    return { row: !!row, text: row?.textContent.trim() ?? null, nav: row?.tagName === 'NAV', links: [...(row?.querySelectorAll('[data-sel]') || [])].map((b) => b.dataset.sel), covers: tools.bottom > card.top + 0.5 };
  }, sel);
  for (const sel of ['persona:pedro', 'lugar:corinto', 'evento:caida-de-babilonia', 'periodo:potencia-babilonica', 'viaje:viaje-a-roma', 'carta:romanos', 'libro:hechos', 'pasaje:hch-16', 'hallazgo:inscripcion-de-poncio-pilato']) {
    assert.deepEqual(await read(sel), { row: true, text: '', nav: false, links: [], covers: false }, sel);
  }
  // A story has its own head instead of the row: its name in the bar and, over the card, the way out.
  assert.deepEqual(await read('recorrido:pedro'), { row: false, text: null, nav: false, links: [], covers: false }, 'recorrido:pedro');
  const head = await page.evaluate(() => {
    const out = document.querySelector('#panel-cuerpo > .card-tools [data-recorrido-salir]'), r = out.getBoundingClientRect();
    return { out: out.textContent.trim(), hit: out.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)), name: document.querySelector('#follow .follow__name b').textContent, title: BE.D.recorridos.find((x) => x.id === 'pedro').titulo };
  });
  assert.deepEqual(head, { out: 'Salir y explorar ×', hit: true, name: head.title, title: head.title });
  await page.locator('#panel-cuerpo [data-recorrido-salir]').click();
  await page.waitForFunction(() => !window.BE.E.sel && !document.querySelector('#panel-cuerpo .recorrido'));
  const stop = await read('parada:viaje-a-roma/6');
  assert.deepEqual(stop, { row: true, text: 'Pablo›Viaje a Roma', nav: true, links: ['viaje:viaje-a-roma'], covers: false });
  await page.locator('#panel-cuerpo .be-crumbs button').click();
  await page.waitForFunction(() => window.BE.E.sel?.tipo === 'viaje' && window.BE.E.sel.id === 'viaje-a-roma');
  // «Ahora mismo» keeps its date, which is the title of that card.
  await page.evaluate(() => { window.BE.limpiarSeleccion(); window.BE.setT(-606.5); });   // in 50 it is the stop of Pablo
  await page.waitForFunction(() => /Ahora mismo/.test(document.querySelector('#panel-cuerpo .be-crumbs')?.textContent || ''));
  assert.deepEqual(page.pageErrors, []);
});

/** The blocks of the open card in reading order: what each selector shows first, by its place in the document. */
const orderOf = (page, sel, blocks) => page.evaluate(async ([x, bs]) => {
  const { BE } = window;
  BE.seleccionar(BE.parseSel(x), { mover: false, encuadrar: false });
  await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
  const pad = document.querySelector('#panel-cuerpo .be-card__pad'), all = [...pad.querySelectorAll('*')];
  return Object.entries(bs).map(([name, css]) => [name, all.indexOf(pad.querySelector(css))]).sort((a, b) => a[1] - b[1]).map(([name, i]) => (i < 0 ? `${name}: missing` : name));
}, [sel, blocks]);

test('a card says first who or what it is, then up to four passages, then the rest, and hides nothing (I-05)', async () => {
  const page = await openCard('persona:pedro', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, 50.5);
  const person = { title: '.be-card__title', dates: '.vida, .be-chrono', summary: '.en-una-frase', names: '.nombres' };
  assert.deepEqual(await orderOf(page, 'persona:pedro', person), ['title', 'summary', 'dates', 'names']);
  // The other names stand in one line, and open with their period and their note.
  const names = await page.evaluate(() => {
    const d = document.querySelector('#panel-cuerpo .otros-nombres'), p = window.BE.PERS.pedro;
    return { line: d.querySelector('summary').textContent, open: d.open, listed: d.querySelectorAll('.nombres li').length, all: p.nombres.filter((n) => n.nombre !== p.nombre).length };
  });
  assert.match(names.line, /^Otros nombres: Simón, /);
  assert.deepEqual([names.open, names.listed], [false, names.all]);

  assert.deepEqual(await orderOf(page, 'evento:destruccion-de-jerusalen-607', { title: '.be-card__title', date: '.be-chrono', place: '[data-sel="lugar:jerusalen"]', summary: '.be-card__body', passages: 'a.be-ref' }), ['title', 'date', 'place', 'passages', 'summary']);
  const fold = await page.evaluate(() => {
    const BE = window.BE, box = document.createElement('div'), refs = BE.D.eventos.find((e) => e.id === 'destruccion-de-jerusalen-607').pasajes.join('; ');
    box.innerHTML = BE.chipsCitas(refs);
    const b = document.querySelector('#panel-cuerpo [data-mas-pasajes]'), row = b.parentElement;
    const seen = () => [...row.querySelectorAll('a')].filter((a) => a.getClientRects().length).map((a) => a.textContent);
    const before = seen(), says = b.textContent;
    b.focus(); b.click();
    return { every: [...box.querySelectorAll('a')].map((a) => a.textContent), before, says, after: seen(), focus: document.activeElement.textContent, button: !!row.querySelector('[data-mas-pasajes]') };
  });
  assert.ok(fold.every.length > 10, `${fold.every.length} passages`);
  assert.deepEqual(fold.before, fold.every.slice(0, 4));
  assert.equal(fold.says, `y ${fold.every.length - 4} más`);
  assert.deepEqual(fold.after, fold.every, 'the fold lost a passage or changed their order');
  assert.equal(fold.focus, fold.every[4], 'the keyboard goes on at the first passage that was hidden');
  assert.equal(fold.button, false);

  const moses = await page.evaluate(() => window.BE.PERS.moises.resumen);
  assert.match(moses, /Murió en el monte Nebo en 1473 a\.e\.c\./);
  assert.match(await page.evaluate(() => window.BE.PERS['nabucodonosor-ii'].resumen), /trono de Babilonia en 625; ese año no se cuenta/);
  assert.deepEqual(page.pageErrors, []);
});

test('on a phone what a person came for is in the first screen of the card, with large text too (I-05)', async () => {
  const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
  for (const large of [false, true]) {
    const page = await openCard('evento:destruccion-de-jerusalen-607', phone, -606.5);
    if (large) await page.evaluate(() => document.documentElement.classList.add('be-letra-grande'));
    // The bottom of the last line of a block against the bottom of the part of the card that shows, nothing scrolled.
    const left = async (sel, css) => {
      await page.evaluate((s) => { BE.seleccionar(BE.parseSel(s)); }, sel);
      await page.waitForFunction((s) => BE.selTexto(BE.E.sel) === s && !document.querySelector('#panel [aria-busy="true"]'), sel);
      await page.waitForTimeout(400);
      return page.evaluate((c) => {
        const box = document.querySelector('#panel-cuerpo'), els = [...box.querySelectorAll(c)].slice(0, c === 'a.be-ref' ? 4 : 1), last = els.at(-1);
        const range = document.createRange(); range.selectNodeContents(last);
        const clip = Math.min(box.getBoundingClientRect().bottom, document.querySelector('#panel').getBoundingClientRect().bottom);
        return { top: box.scrollTop, n: els.length, room: Math.round(clip - Math.max(...[...range.getClientRects()].map((r) => r.bottom))) };
      }, css);
    };
    const passages = await left('evento:destruccion-de-jerusalen-607', 'a.be-ref');
    assert.ok(passages.n === 4 && passages.top === 0 && passages.room >= 0, `large ${large}: passages ${JSON.stringify(passages)}`);
    const moses = await left('persona:moises', '.en-una-frase');
    assert.ok(moses.n === 1 && moses.room >= 0, `large ${large}: the death of Moisés ${JSON.stringify(moses)}`);
    const role = await left('hallazgo:inscripcion-de-poncio-pilato', '.be-card__sub');
    assert.ok(role.n >= 1 && role.room >= 0, `large ${large}: the role of the find ${JSON.stringify(role)}`);
    // The map keeps the height its buttons need.
    assert.ok(await page.evaluate(() => document.querySelector('#panel').getBoundingClientRect().top - document.querySelector('.be-topbar').getBoundingClientRect().bottom) >= 199);
    assert.deepEqual(page.pageErrors, []);
    await page.context().close();
  }
});

test('a person keeps the date you have when their life covers it, and coming from the start page goes to their own time (I-04)', async () => {
  const page = await openCard('lugar:babilonia', DESKTOP, -606.5);
  const at = (id, t) => page.evaluate(([id, t]) => { BE.setT(t); return BE.tipo('persona').momento(id); }, [id, t]);
  // -605.5 is the middle of 607 a.e.c., with Ezequiel at Tel-Abib; -606.5 is 608.
  for (const [id, t] of [['ezequiel', -605.5], ['jeremias-profeta', -606.7], ['loida', 50.5]]) {
    assert.equal(await at(id, t), null, `${id} leaves ${t}, a date of their own life`);
  }
  // In the middle of 608 the data place Jeremías nowhere for some weeks: the nearest moment of that year, not 647.
  assert.equal(Math.floor(await at('jeremias-profeta', -606.5)), -607);
  assert.ok(await at('ezequiel', 50.5) < -500, 'a date outside the life of Ezequiel stays');
  // On the start page nobody chose the date of the map behind it: Loida, looked up there, goes to her own time.
  await page.evaluate(() => BE.setT(50.5));
  await page.locator('#inicio').click();
  await page.waitForFunction(() => BE.portada.abierta);
  const behind = await page.evaluate(() => BE.E.t);
  assert.equal(await at('loida', behind), null, `${behind} is not a date Loida keeps: this test proves nothing`);
  await page.locator('#portada-q').fill('Loida');
  await page.locator('#portada-op-0').click();
  await page.waitForFunction(() => BE.E.sel?.id === 'loida' && !BE.portada.abierta);
  assert.notEqual(await page.evaluate(() => BE.E.t), behind, 'from the start page Loida keeps a date nobody chose');
  assert.deepEqual(page.pageErrors, []);
});

test('the card of an event says the month once with its two names and ours, and one «c.» (I-19, F-190)', async () => {
  const page = await openCard('evento:caida-de-babilonia', DESKTOP, -538.5);
  const when = () => page.evaluate(() => [...document.querySelectorAll('#panel-cuerpo .ficha-sec')].find((s) => /^Cuándo/.test(s.textContent.trim())).textContent.replace(/\s+/g, ' '));
  const fall = await when();
  assert.match(fall, /16 de tisri \(etanim\)/i);
  assert.equal(fall.match(/etanim/gi).length, 1, fall);
  assert.match(fall, /octubre/);
  const cs = await page.evaluate(() => ['llegada-a-roma', 'pablo-escribe-romanos'].map((id) => {
    const box = document.createElement('div');
    box.innerHTML = BE.tipo('evento').ficha(id);
    return box.querySelector('.fecha-tnm .fecha-grande').textContent.replace(/\s+/g, ' ').trim();
  }));
  assert.ok(cs.every((x) => (x.match(/(^|\s)c\./g) || []).length <= 1), cs.join(' | '));
  assert.match(cs[1], /^principios de/, 'a «c.» before words does not read');
  const manna = await page.evaluate(() => { const box = document.createElement('div'); box.innerHTML = BE.tipo('evento').ficha('codornices-y-mana-en-el-desierto-de-sin'); return box.querySelector('.fecha-tnm .fecha-grande').textContent; });
  assert.match(manna, /segundo mes \(iyar o ziv\)/, 'a month in brackets opens no second pair');
  // No date of any event says a month twice, in whichever order its text gives the two names.
  const twice = await page.evaluate(() => {
    const months = BE.D.calendario.meses.flatMap((m) => [m.nombre, ...(m.nombres || []).map((n) => n.nombre)]).map((x) => x.toLowerCase());
    return BE.D.eventos.filter((e) => e.fecha).flatMap((e) => {
      const box = document.createElement('div');
      box.innerHTML = BE.tipo('evento').ficha(e.id);
      const says = box.querySelector('.fecha-tnm .fecha-grande')?.textContent.toLowerCase() || '', own = (e.fecha.texto || '').toLowerCase();
      const times = (t, m) => (t.match(new RegExp(`(?<![\\p{L}])${m}(?![\\p{L}])`, 'gu')) || []).length;
      return [...new Set(months)].some((m) => times(says, m) > Math.max(1, times(own, m))) || /\([^)]*\(/.test(says) ? [`${e.id}: ${says}`] : [];
    });
  });
  assert.deepEqual(twice, []);
  assert.deepEqual(page.pageErrors, []);
});

test('the date box of an event answers when the map is already there (F-192)', async () => {
  const page = await openCard('evento:caida-de-babilonia', DESKTOP, 50.5);
  const box = page.locator('#panel-cuerpo .fecha-tnm[data-ir-t]').first();
  await box.click();
  await page.waitForFunction(() => BE.E.t < -500);
  await box.click();
  await page.waitForFunction(() => [...document.querySelectorAll('[role="status"], [aria-live], .aviso')].some((x) => /El mapa ya está en/.test(x.textContent)), null, { timeout: 5000 });
  assert.deepEqual(page.pageErrors, []);
});

test('each source of a secular note says which work or part it is (F-147)', async () => {
  const page = await openCard('evento:destruccion-de-jerusalen-607', DESKTOP, -606.5);
  const row = await page.evaluate(() => {
    const as = [...document.querySelectorAll('#panel-cuerpo .fecha-fuentes a')];
    return { links: as.map((a) => `${a.textContent.trim()} · ${a.nextElementSibling?.matches('.be-muted') ? a.nextElementSibling.textContent.trim() : ''}`),
      why: BE.D.eventos.find((x) => x.id === 'destruccion-de-jerusalen-607').razon };
  });
  assert.ok(row.links.length >= 2 && row.links.every((x) => !/ · $/.test(x)), row.links.join(' | '));
  assert.match(row.links[0], /Primera parte: cuenta los setenta años desde el regreso de 537/);
  assert.match(row.links[1], /Segunda parte: examina las tablillas/);
  assert.match(row.why, /537.*setenta años.*607/s);
});

test('two people of one name on one event are told apart in words (F-137)', async () => {
  const page = await openCard('evento:ezequiel-ve-en-vision-la-apostasia-de-jerusalen', DESKTOP, -611.5);
  const chips = await page.evaluate(() => [...document.querySelectorAll('#panel-cuerpo .be-chip[data-sel^="persona:"]')].map((x) => x.textContent.trim()));
  const two = chips.filter((x) => /^Jaazanías/.test(x));
  assert.equal(two.length, 2, chips.join(' | '));
  assert.notEqual(two[0], two[1]);
  assert.ok(two.every((x) => /^Jaazanías \(.+\)$/.test(x)), two.join(' | '));
  assert.ok(chips.includes('Ezequiel'), 'a name that stands alone gets nothing beside it');
});

test('relations read the right way round, grandparents are family, and one king with three periods is one entry (F-141, F-142)', async () => {
  const page = await openCard('nehemias', DESKTOP, -454.5);
  const read = (id) => page.evaluate((id) => {
    const box = document.createElement('div');
    box.innerHTML = BE.tipo('persona').ficha(id);
    const section = (rx) => [...box.querySelectorAll('.ficha-sec')].find((s) => rx.test(s.querySelector('h3')?.textContent.trim() || ''));
    const events = section(/^Sucesos/), by = new Map(BE.D.eventos.map((e) => [`evento:${e.id}`, e]));
    return { verbs: [...box.querySelectorAll('.rel-verbo')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()),
      family: Object.fromEntries([...box.querySelectorAll('.familia-cargo dt')].map((dt) => [dt.textContent.trim(), [...dt.nextElementSibling.querySelectorAll('[data-sel]')].map((b) => b.dataset.sel)])),
      king: [...box.querySelectorAll('li')].filter((li) => li.querySelector(':scope > .rel-verbo + [data-sel^="persona:artajerjes"]')).map((li) => li.querySelectorAll('.rel-meta').length),
      events: [...(events?.querySelectorAll('[data-sel]') || [])].map((b) => ({ text: b.textContent.replace(/\s+/g, ' '), place: BE.L[by.get(b.dataset.sel)?.lugares?.[0]]?.nombre || '' })) };
  }, id);
  const n = await read('nehemias');
  assert.ok(n.verbs.includes('Guésem es su enemigo'), n.verbs.join(' | '));
  assert.ok(!n.verbs.some((x) => /^Nehemías es su /.test(x)), n.verbs.join(' | '));
  assert.deepEqual(n.king, [3], 'Artajerjes: one entry with three dates');
  assert.ok(n.events.length > 3 && n.events.every((e) => e.text.includes(e.place)), JSON.stringify(n.events.filter((e) => !e.text.includes(e.place))));
  assert.ok(n.events.some((e) => e.place === 'Jerusalén'));
  assert.ok(!n.events.some((e) => /undefined|· ·/.test(e.text)), 'an event without a place leaves a gap');
  const t = await read('timoteo');
  assert.deepEqual([t.family.Madre, t.family.Abuela], [['persona:eunice'], ['persona:loida']], JSON.stringify(t.family));
  assert.deepEqual(page.pageErrors, []);
});

test('texts and videos that are late or fail say so, with a button that asks again (F-076)', async () => {
  const context = await browser.newContext(DESKTOP);
  context.setDefaultTimeout(15000);
  const page = await context.newPage();
  let detail = 'wait', videos = 500;
  const waiting = [];
  await page.route((url) => !url.href.startsWith(base), (r) => r.abort());
  await page.route('**/data.detail.json*', (r) => (detail === 'wait' ? waiting.push(r) : r.continue()));
  await page.route('**/videos-personas.json*', (r) => (videos === 500 ? r.fulfill({ status: 500, body: '' }) : r.continue()));
  await page.goto(`${base}index.html#t=50.3&v=40`, { waitUntil: 'domcontentloaded' });
  const why = () => page.evaluate(() => [...document.querySelectorAll('#panel-cuerpo .por-que')].map((x) => x.textContent.replace(/\s+/g, ' ')).join(' '));
  await page.waitForFunction(() => /Cargando los textos…/.test(document.querySelector('#panel-cuerpo .por-que')?.textContent || ''));
  while (!waiting.length) await page.waitForTimeout(50);   // the texts are asked for some seconds after the start
  for (const r of waiting.splice(0)) await r.abort();
  await page.waitForFunction(() => /No se pudieron cargar los textos\./.test(document.querySelector('#panel-cuerpo .por-que')?.textContent || ''));
  detail = 'ok';
  await page.locator('#panel-cuerpo [data-reintentar="textos"]').first().click();
  await page.waitForFunction(() => BE.chunks.loaded.length && !document.querySelector('#panel-cuerpo [data-reintentar]'));
  assert.doesNotMatch(await why(), /Cargando los textos|No se pudieron/);
  await page.evaluate(() => BE.seleccionar({ tipo: 'persona', id: 'pablo' }));
  await page.waitForFunction(() => /No se pudo cargar la lista de vídeos\./.test(document.querySelector('#panel-cuerpo').textContent));
  videos = 200;
  await page.locator('#panel-cuerpo [data-reintentar="videos-persona"]').click();
  await page.waitForFunction(() => document.querySelector('#panel-cuerpo .videos') && !document.querySelector('#panel-cuerpo [data-reintentar]'));
});

test('a list of videos of a place that fails says so, and its button brings it (F-076)', async () => {
  for (const [sel, place] of [['lugar:jerusalen', 'jerusalen'], ['parada:abrahan-de-ur-a-haran/1', 'ur']]) {
    const page = await openCard('nabucodonosor-ii', PHONE);
    let answer = 500;
    await page.route('**/videos.json', (r) => (answer === 200 ? r.fulfill({ json: { [place]: [{ titulo: 'Un vídeo', url: 'https://example.org/' }] } }) : r.fulfill({ status: answer, body: '' })));
    await page.evaluate((s) => BE.seleccionar(BE.parseSel(s)), sel);
    await page.waitForFunction(() => /No se pudo cargar la lista de vídeos\./.test(document.querySelector('#panel-cuerpo').textContent));
    answer = 200;
    await page.locator('#panel-cuerpo [data-reintentar="videos-lugar"]').click();
    await page.waitForSelector('#panel-cuerpo .videos', { state: 'attached' });
    assert.equal(await page.locator('#panel-cuerpo [data-reintentar]').count(), 0);
    assert.deepEqual(page.pageErrors, []);
    await page.context().close();
  }
});

test('the videos of a chapter say whose chapter number a title has, and where the player is (F-105)', async () => {
  const page = await openCard('nabucodonosor-ii');
  await page.route('**/videos-pasajes.json', (r) => r.fulfill({ json: { ezequiel: { serie: [], capitulos: { 7: [{ titulo: 'Presentación del capítulo 6', url: 'https://example.org/' }], 8: [{ titulo: 'Un vídeo sin número', url: 'https://example.org/' }] } } } }));
  for (const [id, number] of [['eze-7', true], ['eze-8', false]]) {
    await page.evaluate((id) => BE.seleccionar({ tipo: 'pasaje', id }), id);
    await page.waitForFunction((id) => BE.E.sel?.id === id && document.querySelector('#panel-cuerpo .videos'), id);
    const text = await page.evaluate(() => document.querySelector('#panel-cuerpo .videos').closest('.ficha-sec').textContent);
    assert.match(text, /el reproductor está más abajo en ella/, id);
    assert.equal(/es el del libro del que trata el vídeo/.test(text), number, id);
  }
  assert.deepEqual(page.pageErrors, []);
});

test('the videos of a chapter are asked again from the reading, with an event in the card (F-076)', async () => {
  const context = await browser.newContext(DESKTOP);
  context.setDefaultTimeout(15000);
  const page = await context.newPage();
  let asked = 0;
  await page.route((url) => !url.href.startsWith(base), (r) => r.abort());
  await page.route('**/videos-pasajes.json*', (r) => { asked += 1; return asked === 1 ? r.fulfill({ status: 500, body: '' }) : r.fulfill({ json: { ezequiel: { serie: [], capitulos: { 7: [{ titulo: 'Un vídeo', url: 'https://example.org/' }] } } } }); });
  await page.goto(`${base}index.html#leer=eze-7`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.BE?.D && window.__be);
  await page.evaluate(() => { const s = BE.D.eventos.find((e) => (e.pasajes || []).some((p) => /^Eze/.test(p))); BE.seleccionar({ tipo: 'evento', id: s.id }); });
  const again = page.locator('#vista-lectura [data-reintentar="videos-pasaje"]');
  await again.click();
  await page.waitForFunction(() => document.querySelector('#vista-lectura .videos') && !document.querySelector('#vista-lectura [data-reintentar]'));
  assert.equal(asked, 2);
  await context.close();
});

test('each stay of Paul in a city says its year (F-142)', async () => {
  const page = await openCard('lugar:corinto', DESKTOP, 50.5);
  const rows = await page.evaluate(() => [...document.querySelectorAll('#panel-cuerpo [data-sel^="parada:"] .be-row__meta')].map((x) => x.textContent.trim()));
  assert.ok(rows.some((x) => /tres meses de invierno, .*55-56 e\.c\./.test(x)), rows.join(' | '));
  const bare = await page.evaluate(() => { const box = document.createElement('div'); return Object.keys(BE.L).flatMap((id) => { box.innerHTML = BE.tipo('lugar').ficha(id); return [...box.querySelectorAll('.ficha-sec')].filter((s) => /^Pablo estuvo aquí/.test(s.querySelector('h3')?.textContent || '')).flatMap((s) => [...s.querySelectorAll('[data-sel^="parada:"] .be-row__meta')]).filter((x) => !/\d{2}/.test(x.textContent.split(' · ').slice(1).join(' '))).map((x) => `${id}: ${x.textContent}`); }); });
  assert.deepEqual(bare, []);
  assert.deepEqual(page.pageErrors, []);
});

test('a find says its role, and the mark stands at the date when only the date is unchecked (F-148)', async () => {
  const page = await openCard('hallazgo:inscripcion-de-poncio-pilato', DESKTOP, 30);
  const finds = await page.evaluate(() => BE.D.hallazgos.map((h) => {
    const box = document.createElement('div');
    box.innerHTML = BE.tipo('hallazgo').ficha(h.id);
    const dd = [...box.querySelectorAll('dt')].find((x) => x.textContent === 'Fecha del objeto').nextElementSibling;
    return { id: h.id, state: h.estado, own: h.fecha_objeto?.tipo === 'derivada', role: /Un hallazgo acompaña al relato: ni lo prueba ni lo corrige\./.test(box.querySelector('.be-card').textContent),
      date: /Pendiente de verificar/.test(dd.textContent), foot: /Pendiente de verificar/.test(box.querySelector('.be-card__foot')?.textContent || '') };
  }));
  assert.deepEqual(finds.filter((h) => !h.role), []);
  assert.deepEqual(await orderOf(page, 'hallazgo:inscripcion-de-poncio-pilato', { title: '.be-card__title', role: '.be-card__sub', summary: '.be-card__body' }), ['title', 'role', 'summary']);
  const pilate = finds.find((h) => h.id === 'inscripcion-de-poncio-pilato');
  assert.deepEqual([pilate.date, pilate.foot], [true, false]);
  const checked = finds.filter((h) => h.state === 'verificado');
  assert.ok(checked.length > 0 && checked.every((h) => !h.date && !h.foot));
});

test('the chapters of a book are buttons inside a list, and a book of one chapter says so (F-173, F-191)', async () => {
  const page = await openCard('libro:hechos', DESKTOP, 50.5);
  const list = await page.evaluate(() => { const bs = [...document.querySelectorAll('#panel-cuerpo button.cap')]; return { n: bs.length, roles: bs.filter((b) => b.hasAttribute('role')).length, items: bs.filter((b) => b.parentElement.getAttribute('role') === 'listitem' && b.closest('[role="list"]')).length }; });
  assert.deepEqual(list, { n: 28, roles: 0, items: 28 });
  const meta = await page.evaluate(() => BE.buscar('Filemón').find((r) => r.sel?.tipo === 'libro')?.meta);
  assert.match(meta, /^1 capítulo( |$)/);
});
