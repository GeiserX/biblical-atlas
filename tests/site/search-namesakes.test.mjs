// Namesakes in the search lists (site/js/buscar.js, distinguishingLine), tested in a real headless browser: when two
// rows of a list have the same name, each one says what tells it apart, taken from its own record, in the search on
// top and in the landing's box, on the desktop and on a 430-wide phone, where the line is cut: the cut must leave the
// two rows different, and the row keeps the height of any other row. Typed before the detail arrives, the rows get
// their line when it does. When the record says the kinship, that is the line. The last two tests read every group of
// namesakes in data/ from scripts/homonyms.py and check that the built site tells each group apart, on the phone too.
//
// Run from the root of the repository, one browser at a time:
//   node --test --test-concurrency=1 tests/site/search-namesakes.test.mjs
// Needs playwright-core with a Chromium (importable, or PLAYWRIGHT_CORE / PLAYWRIGHT_MODULE_DIR) and the data built
// into site/ with python3 scripts/build.py. BE_SITE_DIR=<dir> tests another copy of the site (a checkout of main is the
// control). Every host but the local server is blocked: the map does not load, the lists do not need it.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SITE_DIR = path.resolve(process.env.BE_SITE_DIR || path.join(ROOT, 'site'));
const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 430, height: 932 }, isMobile: true, hasTouch: true };
// The two lists: the box on top of the site (with an address, so no landing) and the landing's box (a cold open).
const LISTS = [
  { name: 'top', hash: 't=50.3000', box: '#q', row: '#resultados .be-result', meta: '.be-row__meta' },
  { name: 'landing', hash: '', box: '#portada-q', row: '#portada-lista .portada-op[data-i]', meta: '.portada-op__meta' },
];

function loadChromium() {
  const req = createRequire(import.meta.url);
  const tries = [process.env.PLAYWRIGHT_CORE, process.env.PLAYWRIGHT_MODULE_DIR && path.join(process.env.PLAYWRIGHT_MODULE_DIR, 'playwright-core'),
    'playwright-core', 'playwright'].filter(Boolean);
  for (const t of tries) { try { const m = req(t); if (m.chromium) return m.chromium; } catch { /* next */ } }
  throw new Error('playwright-core not found: run with `npx -y -p playwright-core@1 node --test tests/site/search-namesakes.test.mjs`.');
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
function serve(dir) {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(dir, rel.endsWith('/') ? `${rel}index.html` : rel);
    if (!file.startsWith(dir) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

let browser, server, base;
before(async () => {
  for (const f of ['data.json', 'data.core.json', 'data.detail.json']) {
    assert.ok(fs.existsSync(path.join(SITE_DIR, f)), `${SITE_DIR}/${f} is missing: run python3 scripts/build.py first.`);
  }
  server = await serve(SITE_DIR);
  base = `http://127.0.0.1:${server.address().port}/`;
  const chromium = loadChromium();
  const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  try { browser = await chromium.launch({ headless: true, args }); }
  catch { browser = await chromium.launch({ headless: true, args, channel: 'chrome' }); }
});
afterEach(async () => { for (const c of browser?.contexts() || []) await c.close().catch(() => {}); });
after(async () => { await browser?.close(); server?.close(); });

/** Opens the site. The line comes with the detail: by default it is loaded before typing, so the list is painted once
    with it; `slowDetail` holds data.detail.json back instead, as on a slow phone, and leaves it loading. */
async function openPage(screen, hash, { slowDetail = false } = {}) {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...screen });
  context.setDefaultTimeout(15000);
  const page = await context.newPage();
  page.pageErrors = [];
  page.on('pageerror', (e) => page.pageErrors.push(e.message));
  await page.route((u) => !u.href.startsWith(base), (r) => r.abort());
  if (slowDetail) {
    page.releaseDetail = null;
    const held = new Promise((ok) => { page.releaseDetail = ok; });
    await page.route(/data\.detail\.json/, async (r) => { await held; await r.continue(); });
  }
  await page.goto(`${base}index.html${hash ? `#${hash}` : ''}`);
  await page.waitForFunction(() => window.BE?.D && window.__be, null, { timeout: 30000 });
  // ready() answers true and calls nobody back when the detail is already there.
  if (!slowDetail) await page.evaluate(() => new Promise((ok) => { if (window.BE.chunks.ready(ok)) ok(); }));
  return page;
}

/** What a row's line shows on screen: the characters inside its box, less the room the ellipsis takes when cut. */
function visibleText(el) {
  const box = el.getBoundingClientRect();
  const right = box.right - (el.scrollWidth > el.clientWidth ? 14 : -0.5);
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), range = document.createRange();
  let out = '';
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    for (let i = 0; i < n.length; i++) {
      range.setStart(n, i); range.setEnd(n, i + 1);
      const r = range.getBoundingClientRect();
      if (r.right <= right) out += n.data[i];
    }
  }
  return out;
}

/** Types `name` in a list's box and returns, for the rows with exactly that title, what their line shows on screen,
    its distinguishing part, the row height and the height of the first row for «Pablo», one name with no namesake. */
async function rowsFor(page, list, name) {
  const box = page.locator(list.box);
  await box.fill('Pablo');
  await page.locator(list.row).first().waitFor();
  const plain = (await page.locator(list.row).first().boundingBox()).height;
  await box.fill(name);
  await page.waitForFunction(({ sel, n }) => [...document.querySelectorAll(sel)]
    .filter((r) => (r.querySelector('.be-result__title, .portada-op__tit')?.textContent || '').trim().startsWith(n)).length >= 2, { sel: list.row, n: name });
  const rows = await page.locator(list.row).evaluateAll((els, { name, meta, fn }) => {
    const visible = new Function(`return (${fn})`)();
    return els.filter((r) => r.querySelector('.be-result__title, .portada-op__tit').textContent.replace(/\d+ con este nombre/, '').trim() === name)
      .map((r) => ({ shown: visible(r.querySelector(meta)), full: r.querySelector(meta).textContent, line: r.querySelector('.be-distinguisher')?.textContent || '', height: r.getBoundingClientRect().height }));
  }, { name, meta: list.meta, fn: visibleText.toString() });
  return { rows, plain };
}

/** The checks shared by a person and a place: two rows, each line showing on screen the word that tells it apart, the
    two lines different where the phone cuts them, rows no taller than a row with no namesake, and no line repeating the
    text of the record the distinguishing line comes from (`absent`). */
async function checkNamesakes(name, words, { absent = [] } = {}) {
  for (const screen of [DESKTOP, PHONE]) {
    for (const list of LISTS) {
      const where = `${list.name} at ${screen.viewport.width}`;
      const page = await openPage(screen, list.hash);
      const { rows, plain } = await rowsFor(page, list, name);
      assert.equal(rows.length, 2, `${where}: ${rows.length} rows named ${name}`);
      for (const w of words) {
        assert.ok(rows.some((r) => r.line.includes(w) && r.shown.includes(w)), `${where}: no row shows «${w}» (${rows.map((r) => r.shown).join(' / ')})`);
      }
      assert.notEqual(rows[0].shown, rows[1].shown, `${where}: the two rows look the same on screen: «${rows[0].shown}»`);
      for (const a of absent) assert.ok(rows.every((r) => !r.full.includes(a)), `${where}: a line repeats «${a}» (${rows.map((r) => r.full).join(' / ')})`);
      for (const r of rows) assert.ok(r.height <= plain + 1, `${where}: a namesake row is ${r.height}px tall, a plain one ${plain}px`);
      assert.deepEqual(page.pageErrors, [], where);
      await page.context().close();
    }
  }
}

test('Mefibóset: each of the two rows says whose son it is, on top and on the landing, on the desktop and the phone', async () => {
  // data/people/mefiboset-hijo-de-jonatan.yaml and mefiboset-hijo-de-saul.yaml: the line comes from the head of each
  // one's `disambiguation`, which is the rest of the row's line without a namesake and must not follow it («cojo desde
  // niño», «entrada núm. 1»).
  await checkNamesakes('Mefibóset', ['Jonatán', 'Saúl'], { absent: ['cojo desde niño', 'entrada núm. 1'] });
});

test('Mefibóset typed before the detail arrives: a home tells the two rows apart, and whose son each is comes with it, on the phone', async () => {
  // A cold open on a slow phone, as in the demo: the list answers with the core and is painted again with the detail.
  // The core knows where the son of Jonatán lived (F-137), and nothing of the son of Saúl: his row has no line yet.
  for (const list of LISTS) {
    const page = await openPage(PHONE, list.hash, { slowDetail: true });
    await page.locator(list.box).fill('Mefibóset');
    await page.locator(list.row).nth(1).waitFor();
    assert.deepEqual(await page.locator(`${list.row} .be-distinguisher`).allTextContents(), ['vivió en Lo-Debar'], `${list.name}: before the detail`);
    assert.equal(await page.evaluate(() => BE.chunks.loaded.length), 0, `${list.name}: the detail came: this test proves nothing`);
    page.releaseDetail();
    await page.waitForFunction((sel) => document.querySelectorAll(`${sel} .be-distinguisher`).length >= 2, list.row);
    const lines = await page.locator(`${list.row} .be-distinguisher`).allTextContents();
    assert.ok(lines.some((l) => l.includes('Jonatán')) && lines.some((l) => l.includes('Saúl')), `${list.name}: ${lines.join(' / ')}`);
    assert.deepEqual(page.pageErrors, [], list.name);
    await page.context().close();
  }
});

test('Ocozías and Jehoacaz: the kinship goes first, even when only the summary starts with it', async () => {
  // data/people/ocozias-de-israel.yaml and ocozias-de-juda.yaml: both `disambiguation` texts open with the reign
  // («Rey de Israel», «Rey de Judá»); the summaries open with the parents, and docs/ideas/homonimos.md puts them first.
  // On a 430-wide phone with Linux fonts the landing cuts the other one at «Hijo de Jehora»: still told apart.
  await checkNamesakes('Ocozías', ['Acab']);
  // Jehoacaz de Israel carries a long date («c. 876 a.e.c. - 859 a.e.c.»): with «2 con este nombre» in the title, the
  // title took two lines on the phone.
  await checkNamesakes('Jehoacaz', ['Jehú', 'Josías']);
});

test('Acán: the kinship right after a short first piece is the line', async () => {
  // data/people/acan-hijo-de-carmi.yaml: «Acán de Judá, hijo de Carmí, …». The first piece, «de Judá», says less than
  // the kinship that follows it, which tells him from the Acán son of Ézer.
  await checkNamesakes('Acán', ['Carmí', 'Ézer']);
});

test('Mizpá: each of the two places says where it was, from its own summary', async () => {
  // Places carry no `disambiguation`: the line is the head of the summary, «Ciudad de Benjamín» and «Ciudad de Galaad».
  await checkNamesakes('Mizpá', ['Benjamín', 'Galaad']);
});

test('Labán: a person named like a place is not a namesake, and keeps its whole line in both lists', async () => {
  // data/people/laban.yaml and data/places/laban.yaml: «persona» and «lugar» already tell the two rows apart, so the
  // person keeps its `disambiguation` («…suegro de Jacob…») and gets no distinguishing line.
  for (const list of LISTS) {
    const page = await openPage(DESKTOP, list.hash);
    await page.locator(list.box).fill('Labán');
    await page.waitForFunction((sel) => [...document.querySelectorAll(sel)].some((r) => /suegro de Jacob/.test(r.textContent)), list.row);
    assert.equal(await page.locator(`${list.row} .be-distinguisher`).count(), 0, `${list.name}: a distinguishing line for Labán`);
    assert.deepEqual(page.pageErrors, [], list.name);
    await page.context().close();
  }
});

test('the line does not end a sentence at the «c.» of a date or the «núm.» of an entry, and keeps the dot of «e.c.»', async () => {
  // data/people/caifas.yaml opens «Sumo sacerdote de c. 18 a c. 36 e.c.»: cut at the first «c.», the line was
  // «Sumo sacerdote de c». data/people/esdras.yaml: «… de 468 a.e.c.», whose last dot closes the sentence too.
  const page = await openPage(DESKTOP, 't=50.3000');
  const line = (id) => page.evaluate((id) => window.BE.distinguishingLine({ tipo: 'persona', id }), id);
  assert.match(await line('caifas'), /^Sumo sacerdote de c\. 18 a c\. 36 e\.c\./);
  assert.match(await line('esdras'), /468 a\.e\.c\.$/);
  // data/people/acub-hijo-de-elioenai.yaml opens with the entry it comes from, «Acub núm. 4 de Perspicacia: descendiente
  // de David, …»: the line was «núm», and the two Acub said the same.
  assert.equal(await line('acub-hijo-de-elioenai'), 'descendiente de David');
  assert.deepEqual(page.pageErrors, []);
});

test('after «padre de X», the apposition that says who X is stays in the line; after «hijo de X» it does not', async () => {
  // data/people/jacob-hijo-de-mattan.yaml: «Jacob padre de José, el esposo de María». «padre de José» alone fits the
  // patriarch Jacob too. data/people/seba-hijo-de-bicri.yaml: «Seba hijo de Bicrí, el benjaminita que se sublevó…»: the
  // apposition is about Seba, and glued to «hijo de Bicrí» it would read as about his father.
  const page = await openPage(DESKTOP, 't=50.3000');
  const line = (id) => page.evaluate((id) => window.BE.distinguishingLine({ tipo: 'persona', id }), id);
  assert.equal(await line('jacob-hijo-de-mattan'), 'padre de José, el esposo de María');
  assert.equal(await line('seba-hijo-de-bicri'), 'hijo de Bicrí');
  assert.deepEqual(page.pageErrors, []);
});

test('every group of namesakes in data/ (scripts/homonyms.py) is told apart in the built site', async () => {
  const groups = JSON.parse(execFileSync('python3', [path.join(ROOT, 'scripts/homonyms.py'), '--json'], { cwd: ROOT, encoding: 'utf8' }));
  const total = Object.values(groups).reduce((n, gs) => n + gs.length, 0);
  assert.ok(total > 100, `scripts/homonyms.py found only ${total} groups`);
  const page = await openPage(DESKTOP, 't=50.3000');
  const fails = await page.evaluate((groups) => {
    const BE = window.BE, kinds = { person: 'persona', place: 'lugar', event: 'evento' }, out = [];
    const repeated = (ls) => ls.some((l, i) => !l || ls.map(BE.norm).indexOf(BE.norm(l)) !== i);
    for (const [kind, gs] of Object.entries(groups)) {
      for (const g of gs) {
        const tipo = kinds[kind];
        // The line of every member, and the lines the search really paints for the members it lists (6 at most). A part
        // of a place («Jardín de Edén», `parte`) opens that place's card too, but it is its own row, not a namesake.
        const lines = g.ids.map((id) => BE.distinguishingLine({ tipo, id }));
        if (repeated(lines)) out.push(`${tipo} ${g.name}: ${lines.map((l) => l || '(nada)').join(' | ')}`);
        const rs = BE.buscar(g.name), mine = rs.filter((r) => !r.parte && r.sel?.tipo === tipo && g.ids.includes(r.sel.id));
        const shown = mine.map((r) => BE.filaResultado(r, rs).distinguisher);
        if (mine.length < Math.min(g.ids.length, 6)) out.push(`${tipo} ${g.name}: la búsqueda lista ${mine.length} de ${g.ids.length}`);
        if (repeated(shown)) out.push(`${tipo} ${g.name}, en la lista: ${shown.map((l) => l || '(nada)').join(' | ')}`);
      }
    }
    return out;
  }, groups);
  console.log(`# ${total} groups: ${Object.entries(groups).map(([k, gs]) => `${gs.length} ${k}`).join(', ')}; ${fails.length} not told apart`);
  assert.deepEqual(fails, []);
  assert.deepEqual(page.pageErrors, []);
});

test('every group of namesakes on a 430-wide phone, in both lists: what tells a row from its namesakes is on screen', async () => {
  // The phone cuts each line at about 25 characters. Two namesakes whose lines open alike («rey amalequita de tiempos
  // de Balaam», «rey amalequita que venció Saúl») lost what told them apart: the shared words go. So past the longest
  // start a row's whole line shares with another row of the same name, at least three more characters, enough to read
  // where the two part («hijo de Matus…» and «hijo de Metus…»), must be inside the cut, or the whole line.
  const groups = JSON.parse(execFileSync('python3', [path.join(ROOT, 'scripts/homonyms.py'), '--json'], { cwd: ROOT, encoding: 'utf8' }));
  const names = [...new Set(Object.values(groups).flat().map((g) => g.name))];
  const fails = [];
  let rowsChecked = 0;
  for (const list of LISTS) {
    const page = await openPage(PHONE, list.hash);
    for (const name of names) {
      await page.locator(list.box).fill(name);
      const rows = await page.locator(list.row).evaluateAll((els, { name, meta, fn }) => {
        const visible = new Function(`return (${fn})`)();
        return els.filter((r) => r.querySelector('.be-result__title, .portada-op__tit').textContent.replace(/\d+ con este nombre/, '').trim() === name)
          .map((r) => ({ full: r.querySelector(meta).textContent, shown: visible(r.querySelector(meta)) }));
      }, { name, meta: list.meta, fn: visibleText.toString() });
      for (const r of rows) {
        let shared = -1;
        for (const o of rows) {
          if (o === r) continue;
          let j = 0;
          while (j < r.full.length && j < o.full.length && r.full[j] === o.full[j]) j++;
          shared = Math.max(shared, j);
        }
        if (shared < 0) continue;
        rowsChecked++;
        const need = r.full.slice(0, Math.min(r.full.length, shared + 3));
        if (shared >= r.full.length || !r.shown.startsWith(need)) fails.push(`${list.name} ${name}: «${r.shown}» needs «${need}»`);
      }
    }
    assert.deepEqual(page.pageErrors, [], list.name);
    await page.context().close();
  }
  console.log(`# ${names.length} names, ${rowsChecked} rows with a namesake on screen; ${fails.length} cut before what tells them apart`);
  assert.ok(rowsChecked > 300, `only ${rowsChecked} rows checked`);
  assert.deepEqual(fails, []);
});

test('typing preserves rank, accents, aliases and ties without repainting the same preview', async () => {
  const page = await openPage(PHONE, 't=50.3000');
  const { ranks, expected } = await page.evaluate(() => {
    const queries = ['Jerusalén', 'JERUSALEN', 'Juan', 'Saulo', 'Jesúa', 'Afec'];
    const ranks = queries.map(q => BE.buscar(q).filter(r => r.sel).map(r => BE.selTexto(r.sel)));
    // Uncached reference for every person, including alternate names and tied exact matches.
    const expected = queries.map(query => {
      const q = BE.norm(query);
      const score = name => {
        const s = BE.norm(name);
        if (s === q) return 100;
        if (s.startsWith(q)) return 80;
        if (s.split(/[\s-]+/).some(word => word.startsWith(q))) return 60;
        return q.length >= 3 && s.includes(q) ? 30 : 0;
      };
      const rows = Object.values(BE.PERS).map(p => {
        const names = [p.nombre, ...(p.nombres || []).map(n => n.nombre), ...(p._es || [])];
        const exact = BE.norm(p.nombre) === q || BE.norm(p.nombre.split(',')[0]).trim() === q;
        const weight = exact ? BE.implicados({ tipo: 'persona', id: p.id }).claves.size : 0;
        return { p, exact, weight, points: Math.max(...names.map(score)) };
      }).filter(x => x.points);
      rows.sort((a, b) => b.exact - a.exact || b.points - a.points || b.weight - a.weight || a.p.nombre.localeCompare(b.p.nombre, 'es'));
      return rows.slice(0, 6).map(x => 'persona:' + x.p.id);
    });
    return { ranks, expected };
  });
  assert.deepEqual(ranks.map(rows => rows.filter(id => id.startsWith('persona:'))), expected);
  assert.deepEqual(ranks[0], ranks[1]);
  assert.equal(ranks[0][0], 'lugar:jerusalen');
  assert.equal(ranks[2][0], 'persona:juan-apostol');
  assert.ok(ranks[2].filter(s => s.startsWith('persona:')).length > 1);
  assert.ok(ranks[3].includes('persona:pablo'));
  assert.ok(ranks[4].length && ranks[5].length);

  // Count the work, not the layouts of the browser: those change with the load of the machine.
  const work = await page.evaluate(() => {
    const people = Object.values(BE.PERS), names = new Set(people.flatMap((p) => [p.nombre, ...(p.nombres || []).map((n) => n.nombre), ...(p._es || [])]));
    const plain = String.prototype.normalize, dated = new Set();
    BE.buscar('ab');   // the first search may fill the caches
    let normalized = 0;
    String.prototype.normalize = function (form) { if (names.has(String(this))) normalized++; return plain.call(this, form); };
    for (const p of people) { const date = p.fecha; Object.defineProperty(p, 'fecha', { configurable: true, enumerable: true, get() { dated.add(p.id); return date; } }); }
    const rows = BE.buscar('ab');
    String.prototype.normalize = plain;
    const q = BE.norm('ab'), matching = people.filter((p) => BE.norm(p.nombre).includes(q)).length;
    return { people: people.length, normalized, matching, shown: rows.filter((r) => r.sel?.tipo === 'persona').length, dated: dated.size };
  });
  console.log('# work of a second search:', JSON.stringify(work));
  assert.ok(work.matching > 50, 'too few people match: this proves nothing');
  assert.ok(work.dated <= work.shown, `${work.dated} dates worked out for ${work.shown} rows`);
  assert.ok(work.normalized < work.people / 2, `${work.normalized} names normalized again, of ${work.people} people`);

  await page.fill('#q', 'Jerusalén');
  await page.waitForFunction(() => window.__be.map?.loaded() && !BE.sucio.etiquetas, null, { timeout: 60000 });
  const typed = await page.evaluate(async () => {
    const q = document.querySelector('#q'), paint = BE.pintarMapa;
    let repaints = 0;
    BE.pintarMapa = () => { repaints++; paint(); };
    for (const text of ['Jerusalen', 'JERUSALÉN', 'Jerusalén']) {
      q.value = text;
      q.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }
    return { repaints, active: q.getAttribute('aria-activedescendant') };
  });
  assert.deepEqual(typed, { repaints: 0, active: 'res-0' });
  assert.deepEqual(page.pageErrors, []);
});

test('people type everyday words: a phrase finds what it tells, with typos and without accents (F-016)', async () => {
  const PHRASES = [
    // The phrase, and the row that has to be the first one.
    ['salida de Egipto', 'evento:exodo'], ['cruzan el mar', 'evento:israel-cruza-el-mar-rojo'], ['regreso de Babilonia', 'evento:regreso-de-537'],
    ['vuelta de Babilonia', 'evento:regreso-de-537'], ['cruce del jordán', 'evento:entrada-en-canaan'], ['salida de ejipto', 'evento:exodo'], ['templo de Jerusalén 587', 'evento:destruccion-de-jerusalen-607'],
    ['tercer viaje de Pablo', 'viaje:tercer-viaje'], ['izmir', 'lugar:esmirna'], ['antakya', 'lugar:antioquia-de-siria'], ['ninive', 'lugar:ninive'],
    // These already worked: their first row stays.
    ['éxodo', 'libro:exodo'], ['mar rojo', 'lugar:mar-rojo'], ['Pedro', 'persona:pedro'], ['Hch 16', 'pasaje:hch-16'],
  ];
  const page = await openPage(DESKTOP, 't=50.3000');
  const got = await page.evaluate((qs) => qs.map((q) => { const r = BE.buscar(q)[0]; return r?.sel ? BE.selTexto(r.sel) : r?.titulo ?? null; }), PHRASES.map((x) => x[0]));
  assert.deepEqual(PHRASES.map(([q], i) => `${q} -> ${got[i]}`), PHRASES.map(([q, sel]) => `${q} -> ${sel}`));
  assert.match(await page.evaluate(() => BE.buscar('607')[0].titulo), /^Ir a 607/);
  assert.deepEqual(page.pageErrors, []);
});

test('the search says aloud how many rows there are, or that there are none, once for each text (F-059)', async () => {
  const page = await openPage(DESKTOP, 't=50.3000');
  const live = () => page.evaluate(() => { const e = document.querySelector('#busqueda-estado'); return e && { text: e.textContent, polite: e.getAttribute('aria-live') }; });
  await page.locator('#q').fill('zzzqqq');
  await page.locator('#resultados .sin-resultados').waitFor();
  assert.deepEqual(await live(), { text: 'No encontramos «zzzqqq».', polite: 'polite' });
  const none = await page.locator('#resultados .sin-resultados').textContent();
  assert.ok(none.includes('No encontramos «zzzqqq».'), none);
  assert.match(none, /un periodo \(«los jueces»\)/);
  assert.match(none, /recorridos guiados/);
  await page.locator('#resultados [data-sugerencia="recorridos guiados"]').click();
  await page.locator('#resultados .be-result').first().waitFor();
  await page.locator('#q').fill('Timoteo');
  await page.waitForFunction(() => document.querySelector('#resultados .be-result__title')?.textContent.includes('Timoteo'));
  const rows = await page.locator('#resultados .be-result').count();
  assert.equal((await live()).text, rows === 1 ? '1 sugerencia' : `${rows} sugerencias`);
  // The arrows repaint the list; the number is not written again, so it is not read again.
  const writes = await page.evaluate(async () => {
    let n = 0;
    const o = new MutationObserver((m) => { n += m.length; });
    o.observe(document.querySelector('#busqueda-estado'), { childList: true, characterData: true, subtree: true });
    const q = document.querySelector('#q');
    q.focus();
    for (let i = 0; i < 3; i++) q.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return { n, active: q.getAttribute('aria-activedescendant') };
  });
  assert.deepEqual(writes, { n: 0, active: 'res-3' });
});

test('the row that opens a connection has no date; an event of the same names keeps its own (F-033)', async () => {
  for (const list of LISTS) {
    const page = await openPage(DESKTOP, list.hash);
    await page.locator(list.box).fill('david y goliat');
    const rows = page.locator(list.row);
    await rows.first().waitFor();
    const texts = await rows.evaluateAll((els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
    const question = texts.find((t) => t.includes('¿Cómo se relaciona')), fight = texts.find((t) => t.includes('David mata a Goliat'));
    assert.ok(question, `${list.name}: ${texts}`);
    assert.doesNotMatch(question, /\d|[ae]\.\s?e\.\s?c\./, `${list.name}: the question has a date`);
    assert.match(fight || '', /1107 a\.e\.c\./, list.name);
    await page.context().close();
  }
});

test('«mosul» finds Nineveh with a line that says it was opposite, not that it is Mosul (F-044)', async () => {
  const page = await openPage(DESKTOP, 't=50.3000');
  await page.locator('#q').fill('mosul');
  const row = page.locator('#resultados .be-result').first();
  await row.waitFor();
  assert.equal(await row.locator('.be-result__title').textContent(), 'Nínive');
  assert.match(await row.textContent(), /frente a Mosul/);
  assert.doesNotMatch(await row.textContent(), /hoy Mosul/);
  assert.deepEqual(page.pageErrors, []);
});

test('«naufragio» finds the storm and the wreck of Acts 27 (F-032)', async () => {
  const page = await openPage(DESKTOP, 't=50.3000');
  const wreck = await page.evaluate(() => BE.buscar('naufragio').filter((r) => r.sel?.tipo === 'evento').map((r) => r.sel.id));
  // Malta belongs to the wreck: the storm passes by Cauda.
  assert.doesNotMatch(await page.evaluate(() => BE.D.eventos.find((e) => e.id === 'tormenta-y-naufragio').buscar), /Malta/);
  assert.ok(wreck.includes('tormenta-y-naufragio') && wreck.includes('el-barco-encalla-en-malta'), `naufragio: ${wreck}`);
  assert.deepEqual(page.pageErrors, []);
});

test('a search with an answer asks each kind once, because the wide second round is only for one with none', async () => {
  const page = await openPage(DESKTOP, 't=50.3000');
  const calls = await page.evaluate(() => {
    const kind = BE.tipos.get('evento'), real = kind.buscar;
    let n = 0;
    kind.buscar = function (...a) { n++; return real.apply(this, a); };
    const count = (q) => { n = 0; const rows = BE.buscar(q).length; return { n, rows: rows > 0 }; };
    const r = { few: count('cruzan el mar'), none: count('zzzqqq') };
    kind.buscar = real;
    return r;
  });
  assert.deepEqual(calls, { few: { n: 1, rows: true }, none: { n: 1, rows: false } });
  assert.deepEqual(page.pageErrors, []);
});

test('a popular word leads to its event, and no other name says what the Bible does not', async () => {
  const page = await openPage(DESKTOP, 't=50.3000');
  const FIRST = [
    // Loose words of `search`: the event answers with its own title.
    ['reyes magos', 'evento:astrologos-en-belen'], ['crucifixión', 'evento:muerte-de-jesus'], ['santa cena', 'evento:cena-del-senor'], ['domingo de ramos', 'evento:entrada-triunfal-en-jerusalen'],
    ['semana santa', 'recorrido:la-ultima-semana'], ['matanza de los inocentes', 'evento:matanza-de-los-ninos-de-belen'], ['jonas y la ballena', 'evento:un-gran-pez-se-traga-a-jonas'],
    // One main event for a name that fits several, or the earlier one first.
    ['las diez plagas', 'evento:primera-plaga-el-agua-se-convierte-en-sangre'], ['la última cena', 'evento:cena-del-senor'], ['el arca de Noé', 'evento:dios-manda-construir-el-arca'],
    ['Nehemías reconstruye las murallas', 'evento:muros-de-jerusalen-455'], ['caída de Jerusalén', 'evento:destruccion-de-jerusalen-607'],
  ];
  const got = await page.evaluate((qs) => qs.map((q) => { const r = BE.buscar(q).find((x) => x.sel && !x.accion); return r ? BE.selTexto(r.sel) : null; }), FIRST.map((x) => x[0]));
  assert.deepEqual(FIRST.map(([q], i) => `${q} -> ${got[i]}`), FIRST.map(([q, sel]) => `${q} -> ${sel}`));
  const names = await page.evaluate(() => [...BE.D.eventos, ...BE.D.recorridos, ...BE.D.periodos].flatMap((x) => (x.otros_nombres || []).map((n) => `${x.id}: ${n}`)));
  assert.ok(names.length > 60, `${names.length} names`);
  assert.deepEqual(names.filter((n) => /magos|crucifi|calvario|caballo|manzana|ramos|santa|inocentes|ballena|El[ií]as sube/i.test(n.split(': ')[1])), []);
  assert.deepEqual(page.pageErrors, []);
});

test('the search starts without the pill of the open card (I-01)', async () => {
  const context = await browser.newContext({ ...DESKTOP });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route((u) => !u.href.startsWith(base), (r) => r.abort());
  await page.route(/index\.html/, async (r) => {
    const res = await r.fetch(), html = await res.text(), without = html.replace(/<button[^>]*id="filtro"[^>]*><\/button>/, '');
    await r.fulfill({ response: res, body: without });
  });
  await page.goto(`${base}index.html#t=50.3000`);
  await page.waitForFunction(() => window.BE?.D && window.__be, null, { timeout: 30000 });
  assert.equal(await page.locator('#filtro').count(), 0);
  await page.locator('#q').fill('Pedro');
  await page.waitForFunction(() => document.querySelector('#resultados .be-result__title')?.textContent.trim() === 'Pedro', null, { timeout: 10000 });
  await page.locator('#resultados [data-i="0"]').click();
  await page.waitForFunction(() => window.BE.E.sel?.id === 'pedro', null, { timeout: 10000 });
  assert.deepEqual(errors, []);
  await context.close();
});

test('a card opens and closes in a page without the pill (I-01)', async () => {
  const page = await openPage(DESKTOP, 't=50.3000');
  const sel = await page.evaluate(() => {
    document.getElementById('filtro').remove();
    window.BE.seleccionar({ tipo: 'persona', id: 'timoteo' });
    const open = window.BE.E.sel?.id;
    window.BE.limpiarSeleccion();
    return [open, window.BE.E.sel];
  });
  assert.deepEqual(sel, ['timoteo', null]);
  await page.context().close();
});

test('the search never ends in a bare no: the words that fit, both wrong names, the reason (I-20)', async () => {
  const page = await openPage(DESKTOP, 't=50.3000');
  const rows = (q) => page.evaluate((x) => BE.buscar(x).map((r) => ({ sel: r.sel && !r.accion ? BE.selTexto(r.sel) : null, title: r.titulo })), q);
  const why = (q) => page.evaluate((x) => BE.avisoTramo(x), q);
  const died = (await rows('donde murio moises')).map((r) => r.sel);
  assert.equal(died[0], 'evento:muerte-de-moises');
  assert.equal(died.filter((s) => s === 'persona:moises').length, 1, `Moisés himself is not among the results: ${died}`);
  const two = await rows('timteo y lidai');
  assert.match(two[0]?.title ?? '', /^¿Cómo se relaciona Timoteo con Lidia\?/);
  for (const sel of ['persona:timoteo', 'persona:lidia']) assert.ok(two.some((r) => r.sel === sel), `${sel} is missing: ${JSON.stringify(two)}`);
  // A chapter or a year that does not exist: the reason, and the book when there is one.
  assert.deepEqual((await rows('hechos 29')).map((r) => r.sel), ['libro:hechos']);
  assert.equal(await why('hechos 29'), 'Hechos tiene 28 capítulos.');
  // In a book of one chapter a number is a verse. A chapter or a verse it does not have says why.
  for (const [q, sel, title] of [['Abdías 4', 'abd-1', 'Abdías 4'], ['Flm 23', 'flm-1', 'Filemón 23'], ['2 Juan 6', '2jn-1', '2 Juan 6'], ['3 Juan 9', '3jn-1', '3 Juan 9'], ['Judas 5', 'jud-1', 'Judas 5'], ['Judas 3-5', 'jud-1', 'Judas 3-5']]) {
    const first = (await rows(q))[0];
    assert.deepEqual([first?.sel, first?.title, await why(q)], [`pasaje:${sel}`, title, ''], q);
  }
  assert.equal(await why('Filemón 2:1'), 'Filemón tiene 1 capítulo.');
  assert.equal(await why('Filemón 26'), 'Filemón tiene 1 capítulo de 25 versículos.');
  assert.deepEqual((await rows('Filemón 26')).map((r) => r.sel), ['libro:filemon']);
  // With its chapter written, the verse is still one it does not have.
  for (const q of ['Flm 1:26', 'Flm 1.26']) assert.equal(await why(q), 'Filemón tiene 1 capítulo de 25 versículos.', q);
  assert.equal(await why('Jud 1:26'), await why('Jud 26'));
  assert.match(await why('Jud 1:26'), /^Judas tiene 1 capítulo de 25 versículos\.$/);
  assert.deepEqual((await rows('Jud 1:26')).map((r) => r.sel), ['libro:judas']);
  for (const q of ['Flm 1:25', 'Jud 1:3-5']) assert.equal(await why(q), '', q);
  assert.equal(await why('hechos 28'), '');
  // A range that ends past the book says the same; the verses of a book of one chapter are no chapters.
  assert.deepEqual((await rows('Eze 47-49')).map((r) => r.sel), ['libro:ezequiel']);
  assert.equal(await why('Eze 47-49'), 'Ezequiel tiene 48 capítulos.');
  assert.equal(await why('Eze 47-0'), 'Ezequiel tiene 48 capítulos.');
  for (const q of ['Eze 47-48', 'Jud 3-5', 'Hch 16:12-40']) assert.equal(await why(q), '', q);
  for (const q of ['año 0', '0', '0 a.e.c.']) {
    assert.deepEqual(await rows(q), [], q);
    assert.equal(await why(q), 'No hay año 0: después de 1 a.e.c. viene 1 e.c.');
  }
  for (const q of ['12345', '5000 a.e.c.']) assert.equal(await why(q), 'La línea de tiempo va de 4026 a.e.c. a 100 e.c.', `${q}: one full stop`);
  // On screen the reason stands over the book.
  await page.locator('#q').fill('hechos 29');
  await page.waitForFunction(() => document.querySelector('#resultados [data-i="0"]'));
  assert.match(await page.locator('#resultados').innerText(), /Hechos tiene 28 capítulos\.[\s\S]*Hechos/);
  // «¿Querías decir…?» opens the one it names, with the mouse and with Enter; with several of that name, it shows them.
  await page.locator('#q').fill('timteo');
  await page.locator('#resultados [data-propuesta]').first().click();
  await page.waitForFunction(() => window.BE.E.sel?.id === 'timoteo');
  await page.locator('#q').fill('nabucodonsor');
  await page.waitForFunction(() => document.querySelector('#resultados [data-propuesta]'));
  await page.locator('#q').press('Enter');
  await page.waitForFunction(() => window.BE.E.sel?.id === 'nabucodonosor-ii');
  await page.locator('#q').fill('jeremais');
  await page.locator('#resultados [data-propuesta]').first().click();
  await page.waitForFunction(() => document.querySelectorAll('#resultados [data-i]').length > 1);
  assert.equal(await page.locator('#resultados .be-result__title').first().evaluate((e) => e.firstChild.textContent), 'Jeremías');
  // What is found by its name stays first.
  const FIRST = { Pedro: 'persona:pedro', Jerusalén: 'lugar:jerusalen', Juan: 'persona:juan-apostol', 'Hch 16': 'pasaje:hch-16', éxodo: 'libro:exodo',
    'mar rojo': 'lugar:mar-rojo', Corinto: 'lugar:corinto', David: 'persona:david', Romanos: 'libro:romanos', Ninive: 'lugar:ninive' };
  for (const [q, sel] of Object.entries(FIRST)) assert.equal((await rows(q))[0].sel, sel, q);
  assert.match((await rows('607'))[0].title, /^Ir a 607 a\.e\.c\./);
  assert.deepEqual(page.pageErrors, []);
});

test('years as other books write them, and English names, find the Spanish entry (F-130)', async () => {
  const page = await openPage(DESKTOP, 't=50.3000');
  const first = (q) => page.evaluate((x) => { const r = BE.buscar(x)[0]; return r ? { title: r.titulo, sel: r.sel ? BE.selTexto(r.sel) : null, tag: r.etiqueta || '' } : null; }, q);
  for (const [q, year] of [['607 BCE', '607 a.e.c.'], ['607 BC', '607 a.e.c.'], ['607 a. de C.', '607 a.e.c.'], ['607 antes de Cristo', '607 a.e.c.'],
    ['1.513 a.e.c.', '1513 a.e.c.'], ['33 AD', '33 e.c.'], ['33 CE', '33 e.c.'], ['33 d. de C.', '33 e.c.'], ['607 a.e.c.', '607 a.e.c.'], ['51 e.c.', '51 e.c.']]) {
    assert.equal((await first(q))?.title, `Ir a ${year}`, q);
  }
  // An era written before the number counts too: AD 607 is not 607 a.e.c.
  assert.equal((await first('AD 33'))?.title, 'Ir a 33 e.c.');
  assert.ok(!/607/.test((await first('AD 607'))?.title ?? ''), 'AD 607 offers another year');
  assert.match(await page.evaluate(() => BE.avisoTramo('AD 607')), /^La línea de tiempo va de 4026 a\.e\.c\. a 100 e\.c\.$/);
  for (const [q, sel] of [['Paul', 'persona:pablo'], ['John', 'persona:juan-apostol'], ['Acts 16', 'pasaje:hch-16'], ['Matt 5', 'pasaje:mt-5'], ['Ephesus', 'lugar:efeso']]) {
    const r = await first(q);
    assert.equal(r?.sel, sel, q);
    assert.match(r.tag, /en inglés/, `${q} says why it is there`);
  }
  assert.deepEqual(page.pageErrors, []);
});

test('each kind stands once, the world powers in their order, and a row without the word says why it is there (F-135, F-136)', async () => {
  const page = await openPage(DESKTOP, 't=50.3000');
  const rows = (q) => page.evaluate((x) => BE.buscar(x).map((r) => ({ sel: r.sel ? BE.selTexto(r.sel) : null, title: r.titulo, group: r.grupo, meta: r.meta, date: r.fechaTexto })), q);
  const jonah = await rows('jonas');
  const heads = jonah.map((r) => r.group).filter((g, i, all) => g !== all[i - 1]);
  assert.equal(heads.length, new Set(heads).size, `a heading comes twice: ${heads}`);
  const at = (title) => jonah.findIndex((r) => r.title === title);
  assert.ok(at('Viaje de Jonás') >= 0 && at('Viaje de Jonás') < at('Pedro'), 'the journey of Jonás before Pedro');
  assert.match(jonah[at('Pedro')].meta, /«Barjonás»/);
  assert.deepEqual((await rows('potencia mundial')).map((r) => r.title.split(',')[0]), ['Egipto', 'Asiria', 'Babilonia', 'Medopersia', 'Grecia', 'Roma']);
  assert.equal((await rows('Asiria')).find((r) => r.sel === 'periodo:potencia-asiria').date, 'hasta 632 a.e.c.');
  assert.deepEqual(page.pageErrors, []);
});

test('the box follows the open card, a tap selects its text and × empties it; the hint is one at every size (F-129, F-185)', async () => {
  const hints = [];
  for (const screen of [PHONE, { viewport: { width: 820, height: 1180 } }, DESKTOP]) {
    const page = await openPage(screen, 't=50.3000');
    if (screen === PHONE) {   // too narrow for the whole hint until it is touched: a word, never an empty box
      await page.waitForFunction(() => document.getElementById('q').placeholder === 'Buscar');
      await page.locator('#q').focus();
      await page.waitForFunction(() => document.getElementById('q').placeholder !== 'Buscar');
    }
    hints.push(await page.locator('#q').getAttribute('placeholder'));
    if (screen !== DESKTOP) { await page.context().close(); continue; }
    assert.equal(await page.locator('#q-vaciar').isVisible(), false, 'nothing to empty yet');
    const choose = async () => {
      await page.locator('#q').fill('Timoteo');
      await page.locator('#resultados [data-i="0"]').click();
      await page.waitForFunction(() => window.BE.E.sel?.id === 'timoteo');
    };
    await choose();
    assert.equal(await page.locator('#q').inputValue(), 'Timoteo');
    await page.locator('#q').click();
    assert.equal(await page.evaluate(() => { const q = document.getElementById('q'); return q.value.slice(q.selectionStart, q.selectionEnd); }), 'Timoteo');
    await page.locator('#q-vaciar').click();
    assert.equal(await page.locator('#q').inputValue(), '');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'q');
    assert.equal(await page.evaluate(() => window.BE.E.sel?.id), 'timoteo', '× empties the box and nothing else');
    await choose();
    await page.locator('#panel-cuerpo [data-sel="persona:loida"]').first().click();
    await page.waitForFunction(() => window.BE.E.sel?.id === 'loida');
    await page.waitForFunction(() => document.getElementById('q').value !== 'Timoteo', null, { timeout: 3000 });
    assert.deepEqual(page.pageErrors, []);
  }
  assert.equal(new Set(hints).size, 1, `hints: ${hints}`);
  assert.match(hints[0], /suceso/);
});

test('two places of one name are told apart before the texts arrive (F-137)', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.route((url) => !url.href.startsWith(base), (r) => r.abort());
  await page.route('**/data.detail.json*', () => { /* never answers */ });
  await page.goto(`${base}index.html#t=30.5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.BE?.D && window.__be, null, { timeout: 30000 });
  await page.locator('#q').fill('Belén');
  await page.waitForFunction(() => !document.querySelector('#resultados').hidden);
  const lines = await page.evaluate(() => { const rs = BE.buscar('Belén').filter((r) => r.sel?.tipo === 'lugar' && r.titulo === 'Belén'); return [BE.chunks.loaded.length, ...rs.map((r) => BE.filaResultado(r, rs).distinguisher)]; });
  assert.equal(lines[0], 0, 'the texts arrived: this proves nothing');
  assert.equal(lines.length, 3);
  assert.ok(lines.slice(1).every((x) => /al (sur|sudoeste|norte|noroeste) de Jerusalén$/.test(x)) && lines[1] !== lines[2], lines.join(' | '));
  await context.close();
});

test('«repaso» and «preguntas» find the tours that have questions (I-20)', async () => {
  const page = await openPage(DESKTOP, 't=50.5');
  const r = await page.evaluate(() => ['repaso', 'preguntas'].map((q) => { const rs = BE.buscar(q).filter((x) => x.grupo === 'Recorridos'); return { q, first: BE.buscar(q)[0]?.grupo, n: rs.length, own: rs.every((x) => BE.D.recorridos.find((y) => y.id === x.sel.id).paradas.some((p) => p.pregunta)) }; }));
  assert.ok(r.every((x) => x.first === 'Recorridos' && x.n > 0 && x.own), JSON.stringify(r));
});

// `other_names` holds only what jw.org itself could call an entry; every other word people type is a loose word of `search`.
// Typed whole, each phrase still has its entry among the first three rows.
const firstThree = (page, qs) => page.evaluate((list) => list.map((q) => BE.buscar(q).filter((r) => r.sel && !r.accion).slice(0, 3).map((r) => BE.selTexto(r.sel))), qs);
const LOOSE = [
  ['Moisés abre el mar', 'evento:israel-cruza-el-mar-rojo'], ['cruce del mar Rojo', 'evento:israel-cruza-el-mar-rojo'],
  ['el pecado original', 'evento:pecado-de-adan-y-eva'], ['el carro de fuego de Elías', 'evento:elias-llevado-en-la-tempestad'],
  ['la venida del espíritu santo', 'evento:pentecostes-33'], ['las lenguas de fuego', 'evento:pentecostes-33'],
  ['la serpiente de bronce', 'evento:moises-hace-la-serpiente-de-cobre'], ['las trompetas de Jericó', 'evento:caida-de-jerico'],
  // No entry means exactly the seventy years: they lead to the period that holds them.
  ['los setenta años', 'periodo:destierro-y-regreso'], ['los 70 años', 'periodo:destierro-y-regreso'],
  ['el arca de la alianza', 'evento:los-filisteos-capturan-el-arca'], ['David y Betsabé', 'evento:david-comete-adulterio-con-bat-seba'],
  ['las bienaventuranzas', 'evento:sermon-del-monte'],
];
test('a phrase that is no name of an entry still finds it among the first three, and is not one of its names', async () => {
  const page = await openPage(DESKTOP, 't=50.3000');
  const rows = await firstThree(page, LOOSE.map(([q]) => q));
  assert.deepEqual(LOOSE.filter(([, sel], i) => !rows[i].includes(sel)).map(([q]) => `${q} -> ${rows[LOOSE.findIndex((x) => x[0] === q)]}`), []);
  const names = await page.evaluate(() => [...BE.D.eventos, ...BE.D.periodos].flatMap((x) => x.otros_nombres || []));
  assert.deepEqual([...LOOSE.map(([q]) => q), 'separación de las aguas'].filter((q) => names.includes(q)), []);
  assert.deepEqual(page.pageErrors, []);
});

test('the start page says why a chapter is not there, over the book it offers (I-20)', async () => {
  const page = await openPage(DESKTOP, '');
  await page.locator('#portada-q').fill('hechos 29');
  await page.locator('#portada-lista .portada-op[data-i]').first().waitFor();
  assert.match(await page.locator('#portada-lista').innerText(), /Hechos tiene 28 capítulos\.[\s\S]*Hechos/);
  assert.match(await page.locator('#portada-estado').textContent(), /Hechos tiene 28 capítulos\./);
  assert.deepEqual(page.pageErrors, []);
});

test('a list closed with Escape stays closed: Enter opens nothing unseen, and late texts do not bring it back (I-08)', async () => {
  const page = await openPage(DESKTOP, 't=50.3000&sel=lugar:corinto');
  await page.locator('#q').fill('Pablo');
  await page.locator('#resultados [data-i="0"]').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#resultados').isVisible(), false);
  assert.equal(await page.locator('#q').getAttribute('aria-activedescendant'), null);
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => BE.selTexto(BE.E.sel)), 'lugar:corinto', 'Enter chose a row that nobody saw');
  assert.equal(await page.locator('#resultados').isVisible(), true, 'Enter shows the list again');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => BE.selTexto(BE.E.sel)), 'persona:pablo');
  assert.deepEqual(page.pageErrors, []);

  for (const [box, list, hash] of [['#q', '#resultados', '#t=30.5'], ['#portada-q', '#portada-lista', '']]) {
    const context = await browser.newContext({ ...DESKTOP }), late = await context.newPage();
    let release;
    const held = new Promise((r) => { release = r; });
    await late.route((url) => !url.href.startsWith(base), (r) => r.abort());
    await late.route('**/data.detail.json*', async (r) => { await held; await r.continue(); });
    await late.goto(`${base}index.html${hash}`, { waitUntil: 'domcontentloaded' });
    await late.waitForFunction(() => window.BE?.D && window.__be, null, { timeout: 30000 });
    await late.locator(box).fill('Belén');
    await late.locator(list).waitFor();
    await late.keyboard.press('Escape');
    release();
    await late.waitForFunction(() => window.BE.chunks.loaded.length > 0, null, { timeout: 20000 });
    await late.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    assert.equal(await late.locator(list).isVisible(), false, `${box}: the list came back`);
    await context.close();
  }
});

test('«¿Querías decir…?» works with the keyboard: it is said, the arrows choose and Tab keeps the list (I-20)', async () => {
  const page = await openPage(DESKTOP, 't=50.3000');
  await page.locator('#q').click();
  await page.keyboard.type('timteo');
  await page.locator('#resultados [data-propuesta]').first().waitFor();
  assert.match(await page.locator('#busqueda-estado').textContent(), /No encontramos «timteo»\. ¿Querías decir Timoteo\?/);
  const active = () => page.evaluate(() => { const e = document.getElementById(document.querySelector('#q').getAttribute('aria-activedescendant')); return e && [e.getAttribute('role'), e.getAttribute('aria-selected'), e.textContent]; });
  assert.deepEqual(await active(), ['option', 'true', 'Timoteo']);
  const n = await page.locator('#resultados [data-propuesta]').count();
  if (n > 1) { await page.keyboard.press('ArrowDown'); assert.equal((await active())[2], await page.locator('#resultados [data-propuesta]').nth(1).textContent()); }
  // Tab goes over × to the proposals and the list waits.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.propuesta), '0');
  assert.equal(await page.locator('#resultados').isVisible(), true, 'the list closed under the keyboard');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.BE.E.sel?.id === 'timoteo');
  assert.deepEqual(page.pageErrors, []);
});

test('the × of the box goes when closing the card empties it (I-08)', async () => {
  const page = await openPage(DESKTOP, 't=50.3000');
  await page.locator('#q').fill('Pablo');
  await page.locator('#resultados [data-i="0"]').click();
  await page.waitForFunction(() => window.BE.E.sel?.id === 'pablo' && document.querySelector('#q-vaciar').checkVisibility());
  await page.evaluate(() => BE.limpiarSeleccion());
  assert.deepEqual(await page.evaluate(() => [document.querySelector('#q').value, document.querySelector('#q-vaciar').checkVisibility()]), ['', false]);
});

test('on a phone the title of a result has two lines at most beside its date, or the date goes under it (I-20)', async () => {
  for (const large of [false, true]) {
    const page = await openPage(PHONE, 't=50.3000');
    if (large) await page.evaluate(() => document.documentElement.classList.add('be-letra-grande'));
    const seen = [];
    for (const q of ['donde murio moises', 'destrucción de Jerusalén', 'Pedro']) {
      await page.locator('#q').fill(q);
      await page.waitForFunction((x) => document.querySelector('#q').value === x && document.querySelector('#resultados .be-result'), q);
      await page.waitForTimeout(250);
      seen.push(...await page.evaluate(() => [...document.querySelectorAll('#resultados .be-result')].filter((r) => r.querySelector('.res-fecha')).map((r) => {
        const t = r.querySelector('.be-result__title'), d = r.querySelector('.res-fecha').getBoundingClientRect(), x = r.querySelector('.res-texto').getBoundingClientRect(), box = r.getBoundingClientRect();
        return { title: t.textContent, lines: Math.round(t.offsetHeight / parseFloat(getComputedStyle(t).lineHeight)), under: d.top >= x.bottom - 1, inside: d.right <= box.right && d.left >= x.left - 2, wide: x.width / box.width };
      })));
    }
    assert.ok(seen.some((r) => r.under) && seen.some((r) => !r.under), JSON.stringify(seen));
    assert.deepEqual(seen.filter((r) => !r.inside || (r.under ? r.wide < 0.75 : r.lines > 2)), [], `large ${large}`);
    assert.deepEqual(page.pageErrors, []);
    await page.context().close();
  }
});
