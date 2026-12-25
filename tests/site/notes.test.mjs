// Private notes (proposal 14 of the ideas on the graph and relations), tested in a real headless browser.
//
// Run from the root of the repository, after `python3 scripts/build.py` has written site/data.json:
//
//   npx -y -p playwright-core@1 node --test tests/site/notes.test.mjs
//
// It serves site/ itself on a free local port. It needs Chrome installed, or a Chromium downloaded by Playwright.
// Optional: BE_SITE_DIR=<dir> tests another copy of the site (a checkout of main, to see these tests fail there);
// BE_DATA=_local/<x>/data.json loads another data file through the site's ?datos=; PLAYWRIGHT_CORE=<path> points at
// an installed playwright-core.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SITE_DIR = path.resolve(process.env.BE_SITE_DIR || path.join(ROOT, 'site'));
const DATA = process.env.BE_DATA || '';
const WAIT = 5000;   // what a control or button gets to appear; the site without notes fails fast
// How long starting the site may take before a test gives up. 60 s cut a test with one page load once at a load of 10
// to 17 on a Mac mini, so it is 120 s, and every test's own timeout leaves room for each of its loads to use it.
const START = 120000;
const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 430, height: 932 }, isMobile: true, hasTouch: true };

// ---------------------------------------------------------------------------
// Browser and server
// ---------------------------------------------------------------------------
function loadChromium() {
  const req = createRequire(import.meta.url);
  const tries = [process.env.PLAYWRIGHT_CORE, 'playwright-core', 'playwright'].filter(Boolean);
  // `npx -p playwright-core` puts <cache>/node_modules/.bin on PATH: its package sits next to that folder.
  for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
    if (dir.endsWith(path.join('node_modules', '.bin'))) tries.push(path.join(dir, '..', 'playwright-core'), path.join(dir, '..', 'playwright'));
  }
  for (const t of tries) {
    try { const m = req(t); if (m.chromium) return m.chromium; } catch { /* next */ }
  }
  throw new Error('playwright-core not found: run the tests with `npx -y -p playwright-core@1 node --test tests/site/notes.test.mjs`.');
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.pmtiles': 'application/octet-stream' };
function serve(dir) {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(dir, rel.endsWith('/') ? `${rel}index.html` : rel);
    if (!file.startsWith(dir) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
    const body = fs.readFileSync(file);
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    if (range) {
      const a = +range[1], b = range[2] ? Math.min(+range[2], body.length - 1) : body.length - 1;
      res.writeHead(206, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'content-range': `bytes ${a}-${b}/${body.length}`, 'accept-ranges': 'bytes' });
      res.end(body.subarray(a, b + 1));
      return;
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'accept-ranges': 'bytes' });
    res.end(body);
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

let browser, server, base;
before(async () => {
  if (!DATA && !fs.existsSync(path.join(SITE_DIR, 'data.json'))) throw new Error(`${SITE_DIR}/data.json is missing: run python3 scripts/build.py first.`);
  server = await serve(SITE_DIR);
  base = `http://127.0.0.1:${server.address().port}/`;
  const chromium = loadChromium();
  const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  try { browser = await chromium.launch({ headless: true, args }); }
  catch { browser = await chromium.launch({ headless: true, args, channel: 'chrome' }); }
});
after(async () => { await browser?.close(); server?.close(); });

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const url = (hash = '') => `${base}index.html${DATA ? `?datos=${DATA}` : ''}${hash ? `#${hash}` : ''}`;
async function newContext(opts = DESKTOP) {
  const context = await browser.newContext({ deviceScaleFactor: 1, acceptDownloads: true, ...opts });
  context.setDefaultTimeout(WAIT);
  // A navigation is a page starting, not a control appearing: it gets the same START as ready() below. On a loaded box a
  // reload took more than 5 s just to commit, while the old page ran its pagehide save and its last frames.
  context.setDefaultNavigationTimeout(START);
  return context;
}
/** Waits until the page has finished starting: the data is in, the map has loaded and stands still (or the site said
    it has no map: without MapLibre, mapa.js writes .sin-mapa and the cards work without it), and nothing waits
    to be painted (BE.sucio). Until then the main thread spends seconds on the map and the first paints on a loaded
    machine (SwiftShader draws on the CPU), and a click or a tap sent in that time waits behind them until its own 5 s
    timeout runs out. The map's load handler paints and may frame Paul a couple of frames later, so the state has to
    hold for three frames in a row. START is only how long starting may take before the test gives up: on a box
    running other work, the 1440 page took 17 s to reach this state at a load of 70. Every navigation before it waits
    only for the new page to be committed: the «load» event, which waits for every script, font and map file, is not
    what these tests need, and under load it came after the context's 5 s. When the data comes in chunks (BE.chunks),
    the cards and their pencils need the detail too, so at least one chunk must have arrived.
    The same wait follows a selection or a click that repaints the card, instead of a fixed pause that a loaded machine
    outruns, and a navigation that only changes the hash, which keeps the page. Each call counts its own quiet frames
    from zero: a count left by the call before would let it return at once, before the repaint. */
async function ready(page) {
  await page.waitForFunction((call) => {
    const m = window.__be?.map, BE = window.BE;
    const still = m ? m.loaded() && !m.isMoving() : !!document.querySelector('#mapa .sin-mapa');
    const quiet = !!(BE?.D && BE.sucio && still && !Object.values(BE.sucio).some(Boolean))
      && (!BE.chunks || BE.chunks.loaded.length > 0);
    const q = window.__quietFrames?.call === call ? window.__quietFrames : (window.__quietFrames = { call, n: 0 });
    q.n = quiet ? q.n + 1 : 0;
    return q.n >= 3;
  }, Math.random(), { timeout: START, polling: 'raf' });
}
async function openSite(context, hash = '') {
  const page = await context.newPage();
  page.pageErrors = [];
  page.on('pageerror', (e) => page.pageErrors.push(e.message));
  await page.goto(url(hash), { waitUntil: 'commit' });
  await ready(page);
  return page;
}
async function reload(page) { await page.reload({ waitUntil: 'commit' }); await ready(page); }
/** Opens the editor with the pencil, writes the text as a person types it and closes with «Listo». */
async function writeNote(page, pencil, text) {
  await page.locator(pencil).first().click();
  const box = page.locator('#note-editor #note-text');
  await box.fill('');
  await box.pressSequentially(text, { delay: 5 });
  await page.locator('#note-editor button[type="submit"]').click();
  await page.locator('#note-editor').waitFor({ state: 'hidden' });
}
async function openMyNotes(page) {
  await page.locator('#estudio-boton').click();
  await page.locator('[data-menu="notas"]').click();
  await page.locator('#notes-list').waitFor({ state: 'visible' });
}
async function importFile(page, name, content) {
  // paintList replaces the body after the asynchronous file read, even for
  // repeated errors with exactly the same message.
  await page.evaluate(() => {
    const body = document.querySelector('#notes-list .notes-body');
    window.__imported = false;
    const observer = new MutationObserver(() => { observer.disconnect(); window.__imported = true; });
    observer.observe(body, { childList: true });
  });
  await page.locator('#notes-list [data-notes-file]').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(content) });
  await page.waitForFunction(() => window.__imported);
}
/** Every key of the storage but the last view (portada.js writes it 400 ms after any paint, notes never touch it):
    without the map the page is ready sooner, and that key landing between two reads made an import look like a change. */
const storage = (page) => page.evaluate(() => JSON.stringify(Object.fromEntries(Object.entries(localStorage)
  .filter(([k]) => k !== 'biblical-atlas:ultima').sort())));
const token = () => `nota${Math.random().toString(36).slice(2, 10)}`;

const KEY = 'biblical-atlas:notes';
const note = (text, when = '2026-01-01T00:00:00.000Z', label = '') => ({ text, label, created: when, updated: when });
const store = (notes, version = 1) => JSON.stringify({ format: 'biblical-atlas-notes', version, notes });
/** Puts a store in localStorage and reloads, so the site reads it as it would on a later visit. */
async function setStore(page, raw) { await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, raw]); await reload(page); }
/** The notes in the storage, without the dates that deleted notes leave there. */
const stored = (page) => page.evaluate((k) => { const s = JSON.parse(localStorage.getItem(k) || 'null')?.notes; return s ? Object.fromEntries(Object.entries(s).filter(([, n]) => !n.deleted)) : null; }, KEY);
/** The texts of key in the copies set aside to download. */
const setAside = (page, key) => page.evaluate(([k, n]) => Object.keys(localStorage).filter((x) => x.startsWith(`${k}:unreadable:`)).map((x) => JSON.parse(localStorage.getItem(x)).notes[n].text), [KEY, key]);
/** What has the keyboard focus. */
const active = (page) => page.evaluate(() => {
  const a = document.activeElement;
  return { id: a?.id || '', tag: a?.tagName || '', key: a?.dataset?.noteKey || '', text: (a?.textContent || '').trim().slice(0, 40),
    inPanel: !!a?.closest?.('#panel-cuerpo'), inReading: !!a?.closest?.('#vista-lectura'), visible: !!a?.checkVisibility?.() };
});
/** Waits (up to 3 s: frames are slow while the map draws in a headless browser) until the focus rests on something. */
const focusSettles = (page, key = '') => page.waitForFunction((k) => {
  const a = document.activeElement;
  return a && a !== document.body && !a.closest('dialog:not([open])') && (!k || a.dataset.noteKey === k);
}, key, { timeout: 3000 });
/** Waits until the focus is on the visible pencil of key inside where (#panel-cuerpo or #vista-lectura), with ready()'s
    START and no catch: «Abrir» opens the card or the reading and focuses over the next frames, and a loaded machine
    can take seconds to paint them. A wait that gave up quietly let the check read the focus before the reading opened. */
const focusOn = (page, key, where) => page.waitForFunction(([k, w]) => {
  const a = document.activeElement;
  return a?.dataset?.noteKey === k && !!a.closest(w) && !!a.checkVisibility?.();
}, [key, where], { timeout: START });
/** Waits (up to 3 s) until the note of key is stored with text: the save runs 400 ms after the last key, later on a busy page. */
const savedSoon = (page, key, text) => page.waitForFunction(([k, n, t]) => JSON.parse(localStorage.getItem(k) || 'null')?.notes?.[n]?.text === t,
  [KEY, key, text], { timeout: 3000 });
const sel = (page) => page.evaluate(() => (window.BE.E.sel ? window.BE.selTexto(window.BE.E.sel) : null));

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------
test('a note survives a reload (1440 x 900)', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:pablo');
    const text = `Leer Hechos 9 otra vez, ${token()}: ¿por qué Damasco?`;
    await writeNote(page, '#panel-cuerpo .note-pencil', text);
    await reload(page);
    const pencil = page.locator('#panel-cuerpo .note-pencil').first();
    assert.match(await pencil.textContent(), /Tu nota/);
    await pencil.click();
    assert.equal(await page.locator('#note-text').inputValue(), text);
    assert.deepEqual(page.pageErrors, []);
  } finally { await context.close(); }
});

test('without MapLibre the site opens without the map, and a note still survives a reload', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    await context.route('**/vendor/maplibre-gl/*.mjs', (r) => r.abort());
    const page = await openSite(context, 'sel=persona:pablo');   // ready() would wait its START for a map that never comes
    assert.equal(await page.locator('#mapa .sin-mapa').count(), 1, 'MapLibre loaded with its files blocked: this test proves nothing');
    const text = `Sin mapa ${token()}`;
    await writeNote(page, '#panel-cuerpo .note-pencil', text);
    await reload(page);
    await page.locator('#panel-cuerpo .note-pencil').first().click();
    assert.equal(await page.locator('#note-text').inputValue(), text);
    assert.deepEqual(page.pageErrors, []);
  } finally { await context.close(); }
});

test('430 wide with touch: a tap by the pencil writes a note that survives a reload, and every control is 44 px tall', { timeout: 180000 }, async () => {
  const context = await newContext(PHONE);
  try {
    const page = await openSite(context, 'sel=persona:pablo');
    const tapNear = async (locator, dy = 0) => { const b = await locator.boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2 + dy); };
    const tall = async (scope) => {
      const small = await page.locator(`${scope} button:visible, ${scope} .notes-choice:visible`).evaluateAll((els) => els
        .map((e) => [e.textContent.trim().slice(0, 30), Math.round(e.getBoundingClientRect().height)]).filter(([, h]) => h < 44));
      assert.deepEqual(small, [], `controls under 44 px in ${scope}`);
    };
    // The pencil is 28 px tall; tactil.css gives it a 44 px zone, so a tap 20 px above its centre still opens it.
    await tapNear(page.locator('#panel-cuerpo .note-pencil').first(), -20);
    await page.locator('#note-editor').waitFor();
    const text = `Desde el móvil ${token()}`;
    await page.locator('#note-text').pressSequentially(text, { delay: 5 });
    await savedSoon(page, 'persona:pablo', text);
    await page.locator('#note-editor [data-note-delete]').waitFor({ state: 'visible', timeout: 3000 });
    await tall('#note-editor');
    await page.locator('#note-editor [data-note-delete]').tap();
    await tall('#note-editor');
    await page.locator('#note-editor [data-note-undo]').tap();
    await page.locator('#note-editor button[type="submit"]').tap();
    await page.locator('#note-editor').waitFor({ state: 'hidden' });
    await reload(page);
    await page.locator('#panel-cuerpo .note-pencil').first().tap();
    assert.equal(await page.locator('#note-text').inputValue(), text);
    await page.locator('#note-editor button[type="submit"]').tap();
    await page.locator('#estudio-boton').tap();
    await page.locator('[data-menu="notas"]').tap();
    await page.locator('#notes-list').waitFor();
    await tall('#notes-list');
    assert.deepEqual(page.pageErrors, []);
  } finally { await context.close(); }
});

test('the keyboard reaches the pencil, Escape saves and closes, and the focus comes back to the pencil', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:pablo');
    await page.locator('#panel-cuerpo').focus();
    let a;
    for (let i = 0; i < 12; i++) { await page.keyboard.press('Tab'); a = await active(page); if (a.key) break; }
    assert.equal(a.key, 'persona:pablo', 'Tab never reached the pencil of the card');
    const ring = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
    assert.notEqual(ring, 'none', 'the pencil has no visible focus');
    await page.keyboard.press('Enter');
    assert.equal((await active(page)).id, 'note-text', 'Enter did not open the editor with the focus in the text');
    const text = `Con el teclado ${token()}`;
    await page.keyboard.type(text, { delay: 5 });
    await page.keyboard.press('Escape');
    await page.locator('#note-editor').waitFor({ state: 'hidden' });
    assert.equal((await stored(page))['persona:pablo'].text, text, 'Escape did not save');
    assert.match(await page.evaluate(() => window.BE.textoHash()), /sel=persona:pablo/, 'Escape cleared the selection underneath');
    a = await active(page);
    assert.equal(a.key, 'persona:pablo', `the focus went to ${JSON.stringify(a)}, not to the pencil`);
  } finally { await context.close(); }
});

test('back and forward close the editor and keep the note under its own card', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:pablo');
    // As a click on Timoteo: a press, then the choice, so it is a new entry of the history. Without the press the site
    // takes it for part of the view the address brought, which makes no entry.
    await page.evaluate(() => { window.dispatchEvent(new PointerEvent('pointerdown')); window.BE.seleccionar({ tipo: 'persona', id: 'timoteo' }); });
    await ready(page);
    await page.locator('#panel-cuerpo .note-pencil').first().click();
    const text = `Sobre Timoteo ${token()}`;
    await page.locator('#note-text').pressSequentially(text, { delay: 5 });
    await page.goBack();
    await focusSettles(page);
    assert.equal(await page.locator('#note-editor').isVisible(), false, 'the editor stayed open over another card');
    assert.equal(await sel(page), 'persona:pablo');
    const notes = await stored(page);
    assert.equal(notes?.['persona:timoteo']?.text, text);
    assert.equal(notes?.['persona:pablo'], undefined);
    assert.notEqual((await active(page)).tag, 'BODY', 'the focus fell to the page');
  } finally { await context.close(); }
});

// Three page loads: see the unreadable store below.
test('the note saves itself while typing and when the page goes away, and says so once', { timeout: 360000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:pablo');
    await page.locator('#panel-cuerpo .note-pencil').first().click();
    await page.evaluate(() => {
      window.__said = [];
      new MutationObserver(() => window.__said.push(document.getElementById('note-status').textContent))
        .observe(document.getElementById('note-status'), { childList: true, characterData: true, subtree: true });
    });
    const t = token();
    let typed = '';
    for (const part of [`Uno ${t}`, ' dos', ' tres']) {
      await page.locator('#note-text').pressSequentially(part, { delay: 5 });
      typed += part;
      await savedSoon(page, 'persona:pablo', typed);
    }
    assert.equal((await stored(page))?.['persona:pablo']?.text, `Uno ${t} dos tres`, 'the 400 ms save did not write');
    const said = await page.evaluate(() => window.__said.filter((x) => x === 'Guardada ✓').length);
    assert.equal(said, 1, 'the status line announced the save more than once');
    await reload(page);   // no «Listo»: the 400 ms save already wrote it
    assert.equal((await stored(page))['persona:pablo'].text, `Uno ${t} dos tres`);
    await page.locator('#panel-cuerpo .note-pencil').first().click();
    await page.locator('#note-text').pressSequentially(' cuatro', { delay: 1 });
    await reload(page);   // at once: pagehide saves what the 400 ms timer had not
    assert.equal((await stored(page))['persona:pablo'].text, `Uno ${t} dos tres cuatro`);
  } finally { await context.close(); }
});

test('an emptied box never deletes, and deleting offers Deshacer until closed', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe');
    await page.locator('#panel-cuerpo .note-pencil').first().click();
    const del = page.locator('#note-editor [data-note-delete]');
    assert.equal(await del.isVisible(), false, '«Borrar la nota» shows before there is a note');
    const text = `Una nota que no quiero perder ${token()}.`;
    await page.locator('#note-text').pressSequentially(text, { delay: 5 });
    await savedSoon(page, 'persona:bernabe', text);
    await del.waitFor({ state: 'visible', timeout: 3000 });
    assert.equal(await del.isVisible(), true, '«Borrar la nota» does not show once the note exists');
    // Emptying the box keeps the note.
    await page.locator('#note-text').fill('');
    await page.locator('#note-text').dispatchEvent('input');
    await page.waitForFunction(() => /se conserva/.test(document.getElementById('note-status').textContent), null, { timeout: 3000 });
    assert.equal((await stored(page))?.['persona:bernabe']?.text, text, 'emptying the box deleted the note');
    assert.match(await page.locator('#note-status').textContent(), /se conserva/);
    await page.locator('#note-text').fill(text);
    await page.locator('#note-text').dispatchEvent('input');
    // One press deletes and leaves «Deshacer» until closed.
    await del.click();
    await page.locator('#note-editor [data-note-undo]').waitFor({ state: 'visible' });
    await page.locator('#note-editor button[type="submit"]').click();
    await page.locator('#note-editor').waitFor({ state: 'hidden' });
    assert.equal((await stored(page))?.['persona:bernabe'], undefined, 'closing after delete did not delete');
    assert.doesNotMatch(await page.locator('#panel-cuerpo .note-pencil').first().textContent(), /Tu nota/);
  } finally { await context.close(); }
});

test('the shared link, the address bar, the console and every request carry no text of the note', { timeout: 180000 }, async () => {
  const context = await newContext();
  try {
    const secret = token();
    const seen = [];
    context.on('request', (r) => seen.push([r.url(), r.postData() || '', JSON.stringify(r.headers())].join('\n')));
    const logs = [];
    const page = await openSite(context, 'sel=persona:pablo');
    page.on('console', (m) => logs.push(m.text()));
    await writeNote(page, '#panel-cuerpo .note-pencil', `Privado ${secret} sobre Pablo`);
    await page.goto(url('leer=hch-16'), { waitUntil: 'commit' });
    await ready(page);
    await writeNote(page, '#vista-lectura .note-pencil', `Privado ${secret} sobre Hechos 16`);
    await page.evaluate(() => window.BE.escribirHash());   // the deferred address write must not be pending
    const shared = await page.evaluate(() => [location.href, window.BE.textoHash()]);
    for (const s of shared) assert.ok(!decodeURIComponent(s).includes(secret), `the link carries the note: ${s}`);
    assert.ok(seen.length > 0, 'no request seen: the check would pass by accident');
    for (const r of seen) assert.ok(!decodeURIComponent(r).includes(secret), `a request carries the note: ${r.slice(0, 200)}`);
    for (const l of logs) assert.ok(!l.includes(secret), `the console shows the note: ${l}`);
    assert.ok((await storage(page)).includes(secret), 'the note was not saved: the check would pass by accident');
  } finally { await context.close(); }
});

test('export, clear the storage and import restores every note', { timeout: 240000 }, async () => {
  const context = await newContext();
  try {
    const t = token();
    const page = await openSite(context, 'sel=persona:pablo');
    const place = await page.evaluate(() => Object.keys(window.BE.L).find((id) => window.BE.existe('lugar', id)));
    const notes = [`Pablo ${t}`, `Lugar ${t}`, `Capítulo ${t}\ncon dos líneas`];
    await writeNote(page, '#panel-cuerpo .note-pencil', notes[0]);
    await page.evaluate((id) => window.BE.seleccionar({ tipo: 'lugar', id }), place);
    await writeNote(page, '#panel-cuerpo .note-pencil', notes[1]);
    await page.goto(url('leer=hch-16'), { waitUntil: 'commit' });
    await ready(page);
    await writeNote(page, '#vista-lectura .note-pencil', notes[2]);

    await openMyNotes(page);
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#notes-list [data-notes-export]').click()]);
    const file = fs.readFileSync(await download.path(), 'utf8');
    for (const n of notes) assert.ok(file.includes(JSON.stringify(n).slice(1, -1)), `the export lacks «${n}»`);

    await page.evaluate(() => localStorage.clear());
    await reload(page);
    await openMyNotes(page);
    await page.locator('#notes-list .notes-empty').waitFor();
    await importFile(page, download.suggestedFilename(), file);
    assert.match(await page.locator('#notes-list .notes-message').textContent(), /3 notas nuevas/);
    const listed = await page.locator('#notes-list .notes-item-text').allTextContents();
    assert.deepEqual([...listed].sort(), [...notes].sort());
    await page.locator('#notes-list [data-notes-close]').click();
    await page.evaluate(() => window.BE.seleccionar({ tipo: 'persona', id: 'pablo' }));
    await page.locator('#panel-cuerpo .note-pencil').first().click();
    assert.equal(await page.locator('#note-text').inputValue(), notes[0]);
    assert.deepEqual(page.pageErrors, []);
  } finally { await context.close(); }
});

test('importing a file that is not notes fails with a message in Spanish and changes nothing', { timeout: 180000 }, async () => {
  const context = await newContext();
  try {
    const page = await openSite(context, 'sel=persona:pablo');
    await writeNote(page, '#panel-cuerpo .note-pencil', `Una nota ${token()}`);
    const before = await storage(page);
    await openMyNotes(page);
    const message = page.locator('#notes-list .notes-message');
    for (const [name, content, expected] of [
      ['datos.json', JSON.stringify({ personas: { pablo: { nombre: 'Pablo' } } }), /Este fichero no son notas de biblical-atlas\. No ha cambiado nada\./],
      ['otro.json', JSON.stringify({ format: 'otra-cosa', version: 1, notes: {} }), /Este fichero no son notas de biblical-atlas\. No ha cambiado nada\./],
      ['texto.json', 'esto no es JSON', /No se pudo leer el fichero: no es un fichero de notas\. No ha cambiado nada\./],
    ]) {
      await importFile(page, name, content);
      assert.match(await message.textContent(), expected);
      assert.equal(await storage(page), before, `importing ${name} changed the storage`);
    }
    assert.equal(await page.locator('#notes-list .notes-item').count(), 1);
  } finally { await context.close(); }
});

test('a store and a file written with the previous format identifier are read, and the next save writes the current one', { timeout: 180000 }, async () => {
  const context = await newContext();
  try {
    const page = await openSite(context, 'sel=persona:pablo');
    const before = 'biblical-earth-notes';   // nombre-fijo: the identifier of stores and files written before
    await setStore(page, JSON.stringify({ format: before, version: 1, notes: { 'persona:pablo': note('Nota de antes', '2026-01-01T00:00:00.000Z', 'Pablo') } }));
    assert.equal(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes(':notes:unreadable')).length), 0, 'the store went aside');
    await openMyNotes(page);
    assert.deepEqual(await page.locator('#notes-list .notes-item-text').allTextContents(), ['Nota de antes']);
    await importFile(page, 'notas-de-antes.json', JSON.stringify({ format: before, version: 1, notes: { 'chapter:44:16': note('Importada de antes') } }));
    assert.match(await page.locator('#notes-list .notes-message').textContent(), /1 nota nueva/);
    await page.locator('#notes-list [data-notes-close]').click();
    await writeNote(page, '#panel-cuerpo .note-pencil', 'Nota de antes, otra vez');
    const saved = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
    assert.equal(saved.format, JSON.parse(store({})).format);
    assert.deepEqual(Object.keys(saved.notes).sort(), ['chapter:44:16', 'persona:pablo']);
    assert.deepEqual(page.pageErrors, []);
  } finally { await context.close(); }
});

test('an import never silently overwrites a newer note: the person chooses, and joining keeps both texts whole', { timeout: 180000 }, async () => {
  const context = await newContext();
  try {
    const page = await openSite(context, 'sel=persona:pablo');
    const mine = `La mía, más reciente ${token()}`;
    const theirs = `La del fichero, más vieja ${token()}`;
    await writeNote(page, '#panel-cuerpo .note-pencil', mine);
    const file = store({ 'persona:pablo': note(theirs, '2020-01-01T00:00:00.000Z', 'Pablo') });
    await openMyNotes(page);
    const before = await storage(page);

    await importFile(page, 'viejas.json', file);
    const clash = page.locator('#notes-list .note-clash');
    await clash.waitFor();
    assert.ok((await clash.textContent()).includes(mine) && (await clash.textContent()).includes(theirs), 'the clash does not show both notes');
    assert.equal(await clash.locator('input[value="local"]').isChecked(), true, 'the newer note is not the default');
    assert.equal(await storage(page), before, 'the storage changed before the person chose');
    await page.locator('#notes-list [data-notes-cancel]').click();
    assert.equal(await storage(page), before, 'cancel changed the storage');
    assert.match((await active(page)).text, /Importar un fichero/, 'after «Cancelar» the focus is not on «Importar un fichero»');

    await importFile(page, 'viejas.json', file);
    await clash.locator('input[value="file"]').check();
    await page.locator('#notes-list [data-notes-apply]').click();
    assert.deepEqual(await page.locator('#notes-list .notes-item-text').allTextContents(), [theirs]);
    assert.match((await active(page)).text, /Importar un fichero/, 'after «Aplicar» the focus is not on «Importar un fichero»');

    // Two long notes joined, and a new note longer than the note box allows: nothing is cut.
    const long = (end) => `${'x'.repeat(6000)} ${end}`;
    await page.locator('#notes-list [data-notes-close]').click();
    await setStore(page, store({ 'persona:pablo': note(long('FIN-LOCAL'), '2026-09-01T00:00:00.000Z') }));
    await openMyNotes(page);
    await importFile(page, 'largas.json', store({ 'persona:pablo': note(long('FIN-FICHERO'), '2026-01-01T00:00:00.000Z'), 'persona:timoteo': note(`${'y'.repeat(12000)} FIN-NUEVA`) }));
    await clash.locator('input[value="both"]').check();
    await page.locator('#notes-list [data-notes-apply]').click();
    const notes = await stored(page);
    assert.ok(notes['persona:pablo'].text.includes('FIN-LOCAL') && notes['persona:pablo'].text.endsWith('FIN-FICHERO'), '«Juntar las dos en una» lost the end of a note');
    assert.equal(notes['persona:timoteo'].text.length, 12010, 'a long imported note was cut');
    assert.match(await page.locator('#notes-list .notes-message').textContent(), /1 nota nueva, 1 con las dos juntas/);
  } finally { await context.close(); }
});

test('«Mis notas»: «Abrir» shows the card and focuses its pencil, «Editar» edits, and closing gives the focus back', { timeout: 240000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe');
    await setStore(page, store({ 'persona:pablo': note('Nota de Pablo', '2026-02-01T00:00:00.000Z', 'Pablo'), 'chapter:44:16': note('Nota de Hechos 16', '2026-01-01T00:00:00.000Z') }));
    await openMyNotes(page);
    const open = page.locator('#notes-list [data-notes-open="persona:pablo"]');
    assert.equal(await open.getAttribute('aria-label'), 'Abrir persona: Pablo');
    await page.locator('#notes-list [data-notes-close]').click();
    assert.equal((await active(page)).id, 'estudio-boton', '«Cerrar» left the focus nowhere');
    await openMyNotes(page);
    await page.keyboard.press('Escape');
    await focusSettles(page);   // the close event of a dialog comes after the key
    assert.equal((await active(page)).id, 'estudio-boton', 'Escape left the focus nowhere');

    await openMyNotes(page);
    await page.locator('#notes-list [data-notes-edit="persona:pablo"]').click();
    assert.equal(await page.locator('#note-text').inputValue().catch(() => null), 'Nota de Pablo', '«Editar» did not open the note');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#notes-list').isVisible(), true);

    await open.click();
    await focusOn(page, 'persona:pablo', '#panel-cuerpo');
    await ready(page);   // and it stays there after the card repaints
    assert.equal(await sel(page), 'persona:pablo', '«Abrir» did not open the card');
    let a = await active(page);
    assert.ok(a.key === 'persona:pablo' && a.inPanel && a.visible, `after «Abrir» the focus is on ${JSON.stringify(a)}`);

    await openMyNotes(page);
    await page.locator('#notes-list [data-notes-open="chapter:44:16"]').click();
    await focusOn(page, 'chapter:44:16', '#vista-lectura');
    await ready(page);
    a = await active(page);
    assert.ok(a.key === 'chapter:44:16' && a.inReading && a.visible, `after «Abrir capítulo» the focus is on ${JSON.stringify(a)}`);
    assert.deepEqual(page.pageErrors, []);
  } finally { await context.close(); }
});

test('430 wide: «Abrir» from «Mis notas» with the reading open shows the card, not the reading', { timeout: 180000 }, async () => {
  const context = await newContext(PHONE);
  try {
    const page = await openSite(context, 'leer=hch-16');
    await setStore(page, store({ 'persona:pablo': note('Nota de Pablo', '2026-02-01T00:00:00.000Z', 'Pablo') }));
    await page.locator('#estudio-boton').tap();
    await page.locator('[data-menu="notas"]').tap();
    await page.locator('#notes-list [data-notes-open="persona:pablo"]').tap();
    await focusOn(page, 'persona:pablo', '#panel-cuerpo');
    await ready(page);
    assert.equal(await sel(page), 'persona:pablo');
    assert.equal(await page.evaluate(() => window.BE.estudio.vistas.lectura.abierta()), false, 'the reading still covers the card');
    const seen = await page.evaluate(() => {
      const a = document.activeElement, r = a.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { key: a.dataset.noteKey || '', onTop: !!hit && a.contains(hit) };
    });
    assert.deepEqual(seen, { key: 'persona:pablo', onTop: true }, 'the focused pencil is not the one on top');
  } finally { await context.close(); }
});

test('in presentation mode the arrows and page keys inside «Mis notas» do not move the presentation', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:pablo');
    await setStore(page, store({ 'persona:pablo': note('Nota de Pablo') }));
    await openMyNotes(page);   // before it: a presentation hides «Estudio»
    await page.evaluate(() => document.documentElement.classList.add('be-presentando'));
    const t0 = await page.evaluate(() => window.BE.E.t);
    for (const k of ['ArrowDown', 'PageDown', 'ArrowRight', 'ArrowUp']) await page.keyboard.press(k);
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    assert.equal(await page.evaluate(() => window.BE.E.t), t0, 'a key inside the dialog moved the presentation');
    assert.equal(await page.locator('#notes-list').isVisible(), true);
  } finally { await context.close(); }
});

test('with the site in two tabs, a save in one never silently overwrites the other', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const a = await openSite(context, 'sel=persona:pablo');
    await writeNote(a, '#panel-cuerpo .note-pencil', 'Primera versión');
    await a.locator('#panel-cuerpo .note-pencil').first().click();   // tab A opens the editor on the old text
    const b = await openSite(context, 'sel=persona:pablo');
    const fromB = `Escrita en la pestaña B ${token()}`;
    await writeNote(b, '#panel-cuerpo .note-pencil', fromB);
    await a.bringToFront();
    await a.waitForFunction(text => document.querySelector('#note-text').value === text, fromB);
    assert.equal(await a.locator('#note-text').inputValue(), fromB, 'an editor with nothing typed still shows the old text');
    // Tab A types while tab B saves again: both versions stay.
    await a.locator('#note-text').press('End');
    await a.locator('#note-text').pressSequentially(' y más', { delay: 1 });
    const again = `Otra vez desde B ${token()}`;
    await b.evaluate(([k, t]) => localStorage.setItem(k, JSON.stringify({ format: 'biblical-atlas-notes', version: 1,
      notes: { 'persona:pablo': { text: t, label: 'Pablo', created: new Date().toISOString(), updated: new Date().toISOString() } } })), [KEY, again]);
    await a.waitForFunction(() => /otra pestaña/.test(document.getElementById('note-status').textContent), null, { timeout: 3000 });
    const text = (await stored(a))['persona:pablo'].text;
    assert.ok(text.includes(again) && text.includes(`${fromB} y más`), `one version was lost: ${text}`);
    assert.match(await a.locator('#note-status').textContent(), /otra pestaña/);
  } finally { await context.close(); }
});

test('when the browser refuses to save, «Listo» keeps the editor open and offers to copy the text', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:pablo');
    await page.evaluate((k) => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, v) { if (key === k) throw new DOMException('full', 'QuotaExceededError'); return set.call(this, key, v); };
    }, KEY);
    await page.locator('#panel-cuerpo .note-pencil').first().click();
    await page.locator('#note-text').pressSequentially('No cabe', { delay: 5 });
    await page.locator('#note-editor button[type="submit"]').click();
    assert.equal(await page.locator('#note-editor').isVisible(), true, '«Listo» closed the editor and the text is gone');
    assert.equal(await page.locator('#note-editor [data-note-copy]').isVisible(), true);
    assert.equal(await page.locator('#note-text').inputValue(), 'No cabe');
    await page.locator('#note-editor button[type="submit"]').click();
    assert.equal(await page.locator('#note-editor').isVisible(), false, 'a second «Listo» does not close');
  } finally { await context.close(); }
});

test('every one of the 10 kinds of card keys its pencil by its own sel, and every chapter of the reading by its book and chapter', { timeout: 240000 }, async () => {
  const context = await newContext();
  try {
    const page = await openSite(context, 't=50.3000');   // not the landing page, which has no map
    const sels = await page.evaluate(() => {
      const { BE } = window, D = BE.D;
      const first = (tipo, ids) => { const id = ids.find((x) => BE.existe(tipo, x)); return id ? `${tipo}:${id}` : `${tipo}: none found`; };
      return [
        first('persona', Object.keys(BE.PERS)), first('lugar', Object.keys(BE.L)), first('evento', D.eventos.map((x) => x.id)),
        first('carta', D.cartas.map((x) => x.id)), first('viaje', D.viajes.map((x) => x.id)), first('parada', BE.P.map((x) => x.key)),
        first('periodo', D.periodos.map((x) => x.id)), first('hallazgo', (D.hallazgos || []).map((x) => x.id)),
        first('libro', (BE.LIBROS || []).map((x) => x.slug).filter(Boolean)), first('recorrido', (D.recorridos || []).map((x) => x.id)),
      ];
    });
    assert.deepEqual(sels.filter((s) => s.endsWith('none found')), [], 'a kind of card has nothing to test');
    assert.equal(new Set(sels.map((s) => s.split(':')[0])).size, 10);
    for (const s of sels) {
      await page.evaluate((x) => window.BE.seleccionar(window.BE.parseSel(x)), s);
      const key = await page.locator('#panel-cuerpo .note-pencil').first().getAttribute('data-note-key', { timeout: WAIT }).catch(() => null);
      assert.ok(key, `no pencil on the card of ${s}`);
      assert.equal(key, s, `the pencil of ${s} keeps its note under ${key}`);
    }
    const chapters = await page.evaluate(() => {
      const { BE } = window, other = BE.LIBROS.find((l) => l.slug && l.num !== 44 && BE.idPasaje(l, 1) && BE.pasajeDeId(BE.idPasaje(l, 1)));
      return ['hch-16', 'hch-17', BE.idPasaje(other, 1)].map((id) => { const p = BE.pasajeDeId(id); return [id, `chapter:${p.libro.num}:${p.cap}`]; });
    });
    for (const [id, expected] of chapters) {
      await page.goto(url(`leer=${id}`), { waitUntil: 'commit' });
      await ready(page);
      assert.equal(await page.locator('#vista-lectura .note-pencil').getAttribute('data-note-key').catch(() => null), expected, `no pencil, or another key, in the reading of ${id}`);
    }
  } finally { await context.close(); }
});

// Three page loads: see the unreadable store below.
test('notes survive a change of the data, and entries of a type this version does not know are kept', { timeout: 360000 }, async () => {
  const context = await newContext();
  try {
    const page = await openSite(context, 'sel=persona:pablo');   // with a hash the front page does not cover the site
    // A note about something the data no longer has stays, with the name it had.
    await setStore(page, store({ 'persona:ya-no-existe': note('Nota de alguien que se fue de los datos', '2026-01-01T00:00:00.000Z', 'Alguien de antes') }));
    await openMyNotes(page);
    const item = page.locator('#notes-list .notes-item');
    assert.match(await item.textContent(), /Alguien de antes/);
    assert.match(await item.textContent(), /Ya no está en los datos del sitio; la nota se conserva\./);
    await page.locator('#notes-list [data-notes-close]').click();

    // Keys of a type this version does not know are written back untouched, and a name from Object.prototype is no kind.
    const odd = { 'tipo2:x': note('dos'), 'mi-tipo:x': note('guion'), 'Persona:x': note('mayúscula'), 'constructor:prototype': note('prototipo') };
    await setStore(page, store({ 'persona:pablo': note('Pablo'), ...odd }));
    await writeNote(page, '#panel-cuerpo .note-pencil', 'Pablo, otra vez');
    const after = await stored(page);
    for (const k of Object.keys(odd)) assert.equal(after?.[k]?.text, odd[k].text, `saving another note dropped ${k}`);
    await openMyNotes(page);
    const kinds = await page.locator('#notes-list .note-kind').allTextContents();
    assert.equal(kinds.length, 5, `«Mis notas» lists ${kinds.length} of the 5 notes`);
    assert.ok(!kinds.some((k) => /function|native/.test(k)), `a kind shows code: ${kinds}`);
    // A chapter written as a card's sel («pasaje:hch-17») joins the note of that chapter, the one its pencils open.
    await importFile(page, 'pasaje.json', store({ 'pasaje:hch-17': note('Hechos 17 escrito a mano') }));
    const keys = Object.keys(await stored(page));
    assert.ok(keys.includes('chapter:44:17') && !keys.includes('pasaje:hch-17'), `imported under ${keys}`);
  } finally { await context.close(); }
});

// Three page loads, and ready() gives each up to START: at a load of 20 they took 26, 43 and 49 s, and 90 s cut the test.
test('an unreadable store goes aside under its own date, a second one never replaces the first, and «Mis notas» offers both', { timeout: 360000 }, async () => {
  const context = await newContext();
  try {
    const page = await openSite(context, 'sel=persona:pablo');
    for (const raw of ['{"format":"biblical-atlas-notes","version":1,"notes":{"persona:pablo":{"text":"ROTO-1 con notas', 'ROTO-2 {']) await setStore(page, raw);
    const copies = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('biblical-atlas:notes:unreadable')).map((k) => localStorage.getItem(k)));
    assert.equal(copies.length, 2, `copies kept aside: ${copies.length}`);
    assert.ok(copies.some((c) => c.includes('ROTO-1')) && copies.some((c) => c.includes('ROTO-2')));
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), KEY), null);
    await openMyNotes(page);
    assert.equal(await page.locator('#notes-list [data-notes-raw]').count(), 2, '«Mis notas» does not offer the copies');
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#notes-list [data-notes-raw]').first().click()]);
    assert.ok(copies.includes(fs.readFileSync(await download.path(), 'utf8')), 'the download is not the copy kept aside');
  } finally { await context.close(); }
});

test('notes saved by a newer version of the site are shown read only, never overwritten, and can be taken away', { timeout: 180000 }, async () => {
  const context = await newContext();
  try {
    const page = await openSite(context, 'sel=persona:pablo');
    const newer = store({ 'persona:pablo': { text: 'del futuro' } }, 99);
    await setStore(page, newer);
    await page.locator('#panel-cuerpo .note-pencil').first().click();
    assert.equal(await page.locator('#note-text').getAttribute('readonly'), '');
    assert.match(await page.locator('#note-status').textContent(), /versión más nueva/);
    assert.equal(await page.locator('#note-text').inputValue(), 'del futuro', 'the notes of a newer version do not show');
    await page.evaluate(() => { const t = document.getElementById('note-text'); t.value = 'escrito encima'; t.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.locator('#note-editor button[type="submit"]').click();
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), KEY), newer, 'a write reached a newer store');
    await openMyNotes(page);
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#notes-list [data-notes-export]').click()]);
    assert.equal(fs.readFileSync(await download.path(), 'utf8'), newer, 'the newer store cannot be taken away');
  } finally { await context.close(); }
});

test('an unreadable store is never destroyed, even with no room to keep a copy aside', { timeout: 180000 }, async () => {
  const context = await newContext();
  try {
    await context.addInitScript(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, v) { if (String(key).startsWith('biblical-atlas:notes:unreadable')) throw new DOMException('full', 'QuotaExceededError'); return set.call(this, key, v); };
    });
    const page = await openSite(context, 'sel=persona:pablo');
    const raw = '{"format":"biblical-atlas-notes","version":1,"notes":{"persona:pablo":{"text":"ROTO sin sitio';
    await setStore(page, raw);
    await page.locator('#panel-cuerpo .note-pencil').first().click();
    await page.evaluate(() => { const t = document.getElementById('note-text'); t.value = 'nueva'; t.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.locator('#note-editor button[type="submit"]').click();
    await page.locator('#note-editor').waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), KEY), raw, 'the unreadable store was replaced');
  } finally { await context.close(); }
});

test('layout: with «Letra grande» neither the crumbs nor the head of a story run under the pencil, and the pencil keeps the row of the reading', { timeout: 240000 }, async () => {
  for (const opts of [DESKTOP, PHONE]) {
    const context = await newContext(opts);
    try {
      const page = await openSite(context, 'sel=persona:pablo');
      await page.evaluate(() => document.documentElement.classList.add('be-letra-grande'));
      for (const s of ['recorrido:cartas-y-ciudades', 'lugar:monte-de-la-transfiguracion', 'viaje:visita-a-jerusalen-49', 'periodo:bardiya-o-gaumata']) {
        const overlap = await page.evaluate(async (x) => {
          const { BE } = window, y = BE.parseSel(x);
          if (!y) return `missing ${x}`;
          BE.seleccionar(y, { mover: false, encuadrar: false });
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const pc = document.getElementById('panel-cuerpo'), crumbs = pc.querySelector('.be-crumbs');
          // A story has no crumbs: its pencil stands in one row with the way out, over the card (next and previous are in the bar, I-02).
          const tools = pc.querySelector(crumbs ? '.card-tools' : '.card-tools .note-pencil').getBoundingClientRect(), near = crumbs ? [] : [...pc.querySelectorAll('.card-tools > :not(.note-pencil), .be-card.recorrido')];
          if (!crumbs && near.length !== 2) return `no head ${x}`;
          const rg = document.createRange(); if (crumbs) rg.selectNodeContents(crumbs);
          return [...(crumbs ? rg.getClientRects() : near.map((e) => e.getBoundingClientRect()))].some((r) => Math.min(r.right, tools.right) - Math.max(r.left, tools.left) > 0.5 && Math.min(r.bottom, tools.bottom) - Math.max(r.top, tools.top) > 0.5) ? `overlap ${x}` : '';
        }, s);
        assert.equal(overlap, '', `with «Letra grande» at ${opts.viewport.width}`);
      }
      if (opts === DESKTOP) {
        await page.evaluate(() => document.documentElement.classList.remove('be-letra-grande'));
        await page.goto(url('leer=hch-16'), { waitUntil: 'commit' });
        await ready(page);
        const h = await page.locator('#vista-lectura .lectura-controles').evaluate((e) => e.getBoundingClientRect().height);
        assert.ok(h < 24, `the pencil makes the row of the reading ${h} px tall`);
      }
      assert.deepEqual(page.pageErrors, []);
    } finally { await context.close(); }
  }
});

test('the edge of the note box has 3:1 contrast in both themes, and on a phone the editor sits at the top with 16 px letters', { timeout: 180000 }, async () => {
  for (const opts of [DESKTOP, PHONE]) {
    const context = await newContext(opts);
    try {
      const page = await openSite(context, 'sel=persona:pablo');
      for (const theme of ['', 'be-reunion']) {
        await page.evaluate((t) => { document.documentElement.classList.toggle('be-reunion', !!t); }, theme);
        await page.evaluate(() => window.BE.notes.openEditor('persona:pablo', 'Pablo'));
        const ratio = await page.evaluate(() => {
          const rgb = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
          const lum = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
          const a = lum(rgb(getComputedStyle(document.getElementById('note-text')).borderTopColor)), b = lum(rgb(getComputedStyle(document.getElementById('note-editor')).backgroundColor));
          return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        });
        assert.ok(ratio >= 3, `the edge of the note box has a contrast of ${ratio.toFixed(2)} (${theme || 'light'})`);
        if (opts === PHONE) {
          const geo = await page.evaluate(() => ({ top: document.getElementById('note-editor').getBoundingClientRect().top, font: parseFloat(getComputedStyle(document.getElementById('note-text')).fontSize) }));
          assert.ok(geo.top <= 16 && geo.font >= 16, `on a phone the editor starts at ${geo.top} px with ${geo.font} px letters`);
        }
        await page.keyboard.press('Escape');
      }
    } finally { await context.close(); }
  }
});

test('a long «Mis notas» scrolls inside: the title and «Cerrar» stay in view', { timeout: 180000 }, async () => {
  for (const opts of [DESKTOP, PHONE]) {
    const context = await newContext(opts);
    try {
      const page = await openSite(context, 'sel=persona:pablo');
      await setStore(page, store(Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`persona:p${i}`, note(`Nota ${i}\ncon\nvarias\nlíneas`)]))));
      await openMyNotes(page);
      await page.locator('#notes-list').evaluate((d) => { d.scrollTop = 5000; const b = d.querySelector('.notes-body'); if (b) b.scrollTop = 5000; });
      const close = await page.locator('#notes-list [data-notes-close]').boundingBox();
      assert.ok(close && close.y >= 0 && close.y + close.height <= opts.viewport.height, `«Cerrar» left the screen: ${JSON.stringify(close)}`);
      assert.deepEqual(page.pageErrors, []);
    } finally { await context.close(); }
  }
});

test('I-14: editor says less, deletion offers Deshacer without a clock, and undo survives reload, two tabs and window close', { timeout: 240000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe');
    await page.locator('#panel-cuerpo .note-pencil').first().click();
    const privacy = (await page.locator('#note-editor .note-privacy').textContent()).trim();
    assert.equal(privacy, 'Solo se guarda en este navegador.');
    assert.doesNotMatch(privacy, /Safari/i);

    const text = `Nota sobre Bernabé ${token()}`;
    await page.locator('#note-text').pressSequentially(text, { delay: 5 });
    await savedSoon(page, 'persona:bernabe', text);
    assert.equal((await page.locator('#note-status').textContent()).trim(), 'Guardada ✓');

    // Delete in editor: no question, shows Deshacer; clicking Deshacer restores and survives reload.
    await page.locator('#note-editor [data-note-delete]').click();
    await page.locator('#note-editor [data-note-undo]').waitFor({ state: 'visible' });
    assert.doesNotMatch(await page.locator('#note-editor').textContent(), /No se puede deshacer/);
    await page.locator('#note-editor [data-note-undo]').click();
    assert.equal(await page.locator('#note-text').inputValue(), text);
    await page.locator('#note-editor button[type="submit"]').click();
    await reload(page);
    assert.equal((await stored(page))?.['persona:bernabe']?.text, text, 'undone note did not survive reload');

    // Delete from «Mis notas»: leaves Deshacer in place, restores on click, survives reload.
    await openMyNotes(page);
    await page.locator('#notes-list [data-notes-delete="persona:bernabe"]').click();
    await page.locator('#notes-list [data-notes-undo-key="persona:bernabe"]').waitFor({ state: 'visible' });
    await page.locator('#notes-list [data-notes-undo-key="persona:bernabe"]').click();
    await page.locator('#notes-list [data-notes-delete="persona:bernabe"]').waitFor({ state: 'visible' });
    await page.locator('#notes-list [data-notes-close]').click();
    await reload(page);
    assert.equal((await stored(page))?.['persona:bernabe']?.text, text, 'list undo did not survive reload');

    // Two tabs: Tab A deletes, Tab B writes a new note, Tab A clicks Deshacer -> the new note stays, the old text goes aside.
    await page.locator('#panel-cuerpo .note-pencil').first().click();
    await page.locator('#note-editor [data-note-delete]').click();
    await page.locator('#note-editor [data-note-undo]').waitFor({ state: 'visible' });
    const tabB = await openSite(context, 'sel=persona:bernabe');
    const fromB = `Escrita en pestaña B ${token()}`;
    await writeNote(tabB, '#panel-cuerpo .note-pencil', fromB);
    await page.bringToFront();
    await page.locator('#note-editor [data-note-undo]').click();
    const live = (await stored(page))?.['persona:bernabe']?.text || '';
    assert.equal(live, fromB, 'the undo changed the note of the other tab');
    assert.deepEqual(await setAside(page, 'persona:bernabe'), [text]);
    // Close window immediately after undo -> reopening in a fresh page still has it.
    await page.close();
    await tabB.close();
    const fresh = await openSite(context, 'sel=persona:bernabe');
    assert.equal((await stored(fresh))?.['persona:bernabe']?.text, live, 'note lost after closing window');

    // Closing editor without clicking Deshacer finalizes deletion.
    await fresh.locator('#panel-cuerpo .note-pencil').first().click();
    await fresh.locator('#note-editor [data-note-delete]').click();
    await fresh.locator('#note-editor [data-note-undo]').waitFor({ state: 'visible' });
    await fresh.locator('#note-editor button[type="submit"]').click();
    await reload(fresh);
    assert.equal((await stored(fresh))?.['persona:bernabe'], undefined, 'note came back after closing without undo');
    assert.deepEqual(fresh.pageErrors, []);
  } finally { await context.close(); }
});

test('F-157b and F-158: card shows note words and Mis notas, stop shows place note, import names notes and rejects 6M chars', { timeout: 240000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe');
    const text = `Primeras palabras de prueba ${token()} sobre Bernabé`;
    await writeNote(page, '#panel-cuerpo .note-pencil', text);
    const strip = page.locator('#panel-cuerpo .note-card-strip');
    await strip.waitFor({ state: 'visible' });
    assert.match(await strip.textContent(), /Primeras palabras de prueba/);
    await strip.locator('[data-notes-open-list]').click();
    await page.locator('#notes-list').waitFor({ state: 'visible' });
    await page.locator('#notes-list [data-notes-close]').click();

    // Note on Mileto shows a sign on the stop card tercero/14.
    await setStore(page, store({
      'persona:bernabe': note(text, '2026-02-01T00:00:00.000Z', 'Bernabé'),
      'lugar:mileto': note('Discurso a los ancianos', '2026-02-02T00:00:00.000Z', 'Mileto'),
    }));
    await page.goto(url('sel=parada:tercer-viaje/14'), { waitUntil: 'commit' });
    await ready(page);
    const stopStrip = page.locator('#panel-cuerpo .note-card-strip');
    await stopStrip.waitFor({ state: 'visible' });
    assert.match(await stopStrip.textContent(), /Mileto/);
    assert.match(await stopStrip.textContent(), /Discurso a los ancianos/);

    // Import same file twice: names in message; deleting clears the import message.
    await openMyNotes(page);
    const dup = store({
      'persona:bernabe': note(text, '2026-02-01T00:00:00.000Z', 'Bernabé'),
      'lugar:mileto': note('Discurso a los ancianos', '2026-02-02T00:00:00.000Z', 'Mileto'),
    });
    await importFile(page, 'mismas.json', dup);
    const msg = await page.locator('#notes-list .notes-message').textContent();
    assert.match(msg, /Bernabé/);
    assert.match(msg, /Mileto/);
    await page.locator('#notes-list [data-notes-delete="lugar:mileto"]').click();
    assert.equal((await page.locator('#notes-list .notes-message').textContent()).trim(), '', 'import message stayed after deletion');

    // 6 million letters file is rejected with a size message and storage stays unchanged.
    await page.locator('#notes-list [data-notes-undo-key="lugar:mileto"]').click();
    const before = await storage(page);
    const huge = JSON.stringify({ format: 'biblical-atlas-notes', version: 1, notes: { 'persona:pablo': note('a'.repeat(6_000_000)) } });
    await importFile(page, 'enorme.json', huge);
    assert.match(await page.locator('#notes-list .notes-message').textContent(), /demasiado grande/i);
    assert.equal(await storage(page), before, 'huge import changed storage');
    assert.deepEqual(page.pageErrors, []);
  } finally { await context.close(); }
});

test('F-084e and F-188b: pencil shows visible Nota label on phone and reading, and blocked storage shows one message only', { timeout: 180000 }, async () => {
  const context = await newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const page = await openSite(context, 'sel=lugar:filipos&t=50.5');
    const label = page.locator('#panel-cuerpo .note-pencil .note-pencil__label').first();
    await label.waitFor({ state: 'visible' });
    assert.equal((await label.textContent()).trim(), 'Nota');
    const box = await label.boundingBox();
    assert.ok(box && box.width > 10 && box.height > 8, `Nota label not visibly rendered: ${JSON.stringify(box)}`);

    // Blocked storage: «Mis notas» shows only the blocked message, never «Pulsa el lápiz».
    await page.evaluate(() => {
      Storage.prototype.getItem = function () { throw new DOMException('blocked', 'SecurityError'); };
    });
    await page.evaluate(() => window.BE.notes.openList());
    await page.locator('#notes-list').waitFor({ state: 'visible' });
    const msg = (await page.locator('#notes-list .notes-message').textContent()).trim();
    assert.match(msg, /no deja guardar/i);
    assert.equal(await page.locator('#notes-list .notes-empty').count(), 0, 'blocked storage still showed «Pulsa el lápiz»');
    assert.doesNotMatch(await page.locator('#notes-list .notes-body').textContent(), /Pulsa el lápiz/i);
  } finally { await context.close(); }
});

test('point 1: undo row stays beside a replacement written in another tab, and the deleted text can then be downloaded', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe');
    const orig = `Original ${token()}`;
    await writeNote(page, '#panel-cuerpo .note-pencil', orig);
    await openMyNotes(page);
    await page.locator('#notes-list [data-notes-delete="persona:bernabe"]').click();
    await page.locator('#notes-list [data-notes-undo]').first().waitFor({ state: 'visible' });
    const tabB = await openSite(context, 'sel=persona:bernabe');
    const fromB = `Reemplazo B ${token()}`;
    await writeNote(tabB, '#panel-cuerpo .note-pencil', fromB);
    await page.bringToFront();
    await page.locator('#notes-list [data-notes-undo]').first().waitFor({ state: 'visible' });
    await page.locator('#notes-list [data-notes-undo]').first().click();
    // The note of the other tab does not change. The deleted text is a copy, and the list says so and gives it.
    assert.equal((await stored(page))?.['persona:bernabe']?.text, fromB);
    assert.match(await page.locator('#notes-list .notes-message').textContent(), /El texto borrado está en una copia que puedes descargar/);
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#notes-list [data-notes-raw]').click()]);
    assert.equal(JSON.parse(fs.readFileSync(await download.path(), 'utf8')).notes['persona:bernabe'].text, orig, 'point 1 lost the deleted text');
    await tabB.close();
  } finally { await context.close(); }
});

test('point 2: import recheck turns a key saved in another tab into a fresh conflict instead of overwriting', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe');
    await writeNote(page, '#panel-cuerpo .note-pencil', `Local Bernabé ${token()}`);
    await openMyNotes(page);
    const conflictFile = store({
      'persona:bernabe': note('Del fichero conflicto', '2020-01-01T00:00:00.000Z', 'Bernabé'),
      'persona:timoteo': note('Timoteo del backup', '2020-01-01T00:00:00.000Z', 'Timoteo'),
    });
    await importFile(page, 'conflicto.json', conflictFile);
    await page.locator('#notes-list .note-clash').waitFor({ state: 'visible' });
    const freshTim = `Timoteo fresco otra pestaña ${token()}`;
    await page.evaluate(([k, t]) => {
      const s = JSON.parse(localStorage.getItem(k));
      s.notes['persona:timoteo'] = { text: t, label: 'Timoteo', created: new Date().toISOString(), updated: new Date().toISOString() };
      localStorage.setItem(k, JSON.stringify(s));
    }, [KEY, freshTim]);
    await page.locator('#notes-list [data-notes-apply]').click();
    assert.equal((await stored(page))?.['persona:timoteo']?.text, freshTim, 'point 2 silently overwrote fresh text');
    assert.equal(await page.locator('#notes-list .note-clash').count(), 2, 'point 2 did not turn changed key into a conflict');
  } finally { await context.close(); }
});

test('point g: import recheck keeps choices, avoids empty conflict or message, and focuses first conflict', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe');
    await writeNote(page, '#panel-cuerpo .note-pencil', `Local Bernabé ${token()}`);
    await openMyNotes(page);
    const conflictFile = store({
      'persona:bernabe': note('Del fichero conflicto', '2020-01-01T00:00:00.000Z', 'Bernabé'),
      'persona:timoteo': note('Timoteo del backup', '2020-01-01T00:00:00.000Z', 'Timoteo'),
    });
    await importFile(page, 'conflicto.json', conflictFile);
    await page.locator('#notes-list .note-clash').waitFor({ state: 'visible' });
    await page.locator('#notes-list input[name="notes-clash-0"][value="both"]').check();
    await page.evaluate(([k]) => {
      const s = JSON.parse(localStorage.getItem(k));
      s.notes['persona:timoteo'] = { text: 'Otro Timoteo', label: 'Timoteo', created: new Date().toISOString(), updated: new Date().toISOString() };
      localStorage.setItem(k, JSON.stringify(s));
    }, [KEY]);
    await page.locator('#notes-list [data-notes-apply]').click();
    assert.equal(await page.locator('#notes-list input[name="notes-clash-0"][value="both"]').isChecked(), true, 'point g lost prior radio choice');
    const focusedName = await page.evaluate(() => document.activeElement?.getAttribute('name') || '');
    assert.equal(focusedName, 'notes-clash-0', `point g moved focus to ${focusedName} instead of first conflict`);
    await page.evaluate(([k]) => {
      const s = JSON.parse(localStorage.getItem(k));
      s.notes['persona:bernabe'].text = 'Del fichero conflicto';
      s.notes['persona:timoteo'].text = 'Timoteo del backup';
      localStorage.setItem(k, JSON.stringify(s));
    }, [KEY]);
    await page.locator('#notes-list [data-notes-apply]').click();
    assert.doesNotMatch(await page.locator('#notes-list').textContent(), /0 notas del fichero chocan|Importación hecha:\s*\./);
  } finally { await context.close(); }
});

test('point 3: failed flush stops deletion and keeps the draft', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe');
    const baseTxt = `Guardada ${token()}`;
    await writeNote(page, '#panel-cuerpo .note-pencil', baseTxt);
    await page.locator('#panel-cuerpo .note-pencil').first().click();
    await page.evaluate((k) => {
      window.__origSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, v) {
        if (key === k && v.includes('BORRADOR_LARGO')) throw new DOMException('full', 'QuotaExceededError');
        return window.__origSetItem.call(this, key, v);
      };
    }, KEY);
    const draft = `${baseTxt} BORRADOR_LARGO`;
    await page.locator('#note-text').fill(draft);
    await page.locator('#note-text').dispatchEvent('input');
    await page.locator('#note-editor [data-note-delete]').click();
    assert.equal(await page.locator('#note-editor [data-note-undo]').isVisible(), false, 'point 3 deleted despite failed flush');
    assert.equal(await page.locator('#note-text').inputValue(), draft, 'point 3 lost the draft');
    await page.evaluate(() => { Storage.prototype.setItem = window.__origSetItem; });
  } finally { await context.close(); }
});

test('point 4: >5 MB accented backup imports cleanly', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe');
    await openMyNotes(page);
    const accented = {};
    const chunk = 'áéíóúñ '.repeat(1200);
    for (let i = 0; i < 400; i++) accented[`persona:acc${i}`] = note(chunk, '2026-01-01T00:00:00.000Z', `Acc ${i}`);
    const bigBackup = store(accented);
    assert.ok(Buffer.byteLength(bigBackup, 'utf8') > 5 * 1024 * 1024, 'test backup must exceed 5 MB UTF-8');
    await importFile(page, 'respaldo-acentos.json', bigBackup);
    assert.match(await page.locator('#notes-list .notes-message').textContent(), /400 notas nuevas/, 'point 4 rejected its own >5 MB accented backup');
  } finally { await context.close(); }
});

test('point i: >10 MB import file shows working status before parsing finishes', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe');
    await openMyNotes(page);
    await page.evaluate(() => {
      window.__msgs = [];
      new MutationObserver(() => {
        window.__msgs.push(document.querySelector('#notes-list .notes-message')?.textContent || '');
      }).observe(document.querySelector('#notes-list .notes-message'), { childList: true, characterData: true, subtree: true });
    });
    const over10 = `${' '.repeat(10_500_000)}{}`;
    await importFile(page, 'grande.json', over10);
    assert.ok((await page.evaluate(() => window.__msgs)).some((m) => /Leyendo/i.test(m)), 'point i did not show working status for >10 MB file');
  } finally { await context.close(); }
});

test('point 8: card preview keeps focus on cursor move without parsing storage on animation frames', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe');
    await writeNote(page, '#panel-cuerpo .note-pencil', `Foco ${token()}`);
    const preview = page.locator('#panel-cuerpo .note-card-preview').first();
    await preview.waitFor({ state: 'visible' });
    await preview.focus();
    const res = await page.evaluate(async () => {
      let parses = 0;
      const origParse = JSON.parse;
      JSON.parse = function (...args) {
        if (typeof args[0] === 'string' && args[0].includes('biblical-atlas-notes')) parses++;
        return origParse.apply(this, args);
      };
      try {
        window.BE.setT(window.BE.E.t + 1);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))));
        return { focused: document.activeElement?.classList?.contains('note-card-preview'), parses };
      } finally {
        JSON.parse = origParse;
      }
    });
    assert.equal(res.focused, true, 'point 8 lost focus on .note-card-preview when cursor moved');
    assert.equal(res.parses, 0, `point 8 parsed notes storage ${res.parses} times on animation frames`);
  } finally { await context.close(); }
});

test('point 10: deleting in editor has no duplicate toast and empties hidden textarea on close', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe');
    await writeNote(page, '#panel-cuerpo .note-pencil', `Para borrar ${token()}`);
    await page.locator('#panel-cuerpo .note-pencil').first().click();
    await page.locator('#note-editor [data-note-delete]').click();
    await page.locator('#note-editor [data-note-undo]').waitFor({ state: 'visible' });
    const toastHidden = await page.evaluate(() => {
      const a = document.getElementById('aviso');
      return !a || a.hidden || !/Nota borrada/.test(a.textContent || '');
    });
    assert.equal(toastHidden, true, 'point 10 showed duplicate «Nota borrada» toast behind modal');
    await page.locator('#note-editor button[type="submit"]').click();
    await page.locator('#note-editor').waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => document.getElementById('note-text').value), '', 'point 10 left deleted text in hidden textarea');
  } finally { await context.close(); }
});

test('point 11: card preview is at least 44 px on phone with Letra grande and does not repeat Tu nota', { timeout: 180000 }, async () => {
  const context = await newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const page = await openSite(context, 'sel=persona:bernabe');
    await writeNote(page, '#panel-cuerpo .note-pencil', `Nota móvil ${token()}`);
    await page.evaluate(() => document.documentElement.classList.add('be-letra-grande'));
    const preview = page.locator('#panel-cuerpo .note-card-preview').first();
    await preview.waitFor({ state: 'visible' });
    const box = await preview.boundingBox();
    assert.ok(box && box.height >= 44, `point 11 preview height is ${box?.height} px (< 44)`);
    assert.doesNotMatch(await preview.textContent(), /^\s*Tu nota:/, 'point 11 repeated «Tu nota» beside preview');
  } finally { await context.close(); }
});

test('point d: clearing text and pressing Borrar la nota deletes the note', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe');
    await writeNote(page, '#panel-cuerpo .note-pencil', `Texto inicial ${token()}`);
    await page.locator('#panel-cuerpo .note-pencil').first().click();
    await page.locator('#note-text').fill('');
    await page.locator('#note-text').dispatchEvent('input');
    await page.locator('#note-editor [data-note-delete]').click();
    await page.locator('#note-editor [data-note-undo]').waitFor({ state: 'visible' });
    assert.equal((await stored(page))?.['persona:bernabe'], undefined, 'point d did not delete after clearing text');
  } finally { await context.close(); }
});

test('point e: reverting to saved text after a failed save resets ED.failed so deletion works', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe');
    const savedTxt = `Guardada ${token()}`;
    await writeNote(page, '#panel-cuerpo .note-pencil', savedTxt);
    await page.locator('#panel-cuerpo .note-pencil').first().click();
    await page.evaluate((k) => {
      window.__origSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, v) {
        if (key === k && v.includes('FALLA')) throw new DOMException('full', 'QuotaExceededError');
        return window.__origSetItem.call(this, key, v);
      };
    }, KEY);
    await page.locator('#note-text').fill(`${savedTxt} FALLA`);
    await page.locator('#note-text').dispatchEvent('input');
    await page.locator('#note-editor [data-note-copy]').waitFor({ state: 'visible' });
    // Go back to the saved text -> flush resets ED.failed, so Delete works.
    await page.locator('#note-text').fill(savedTxt);
    await page.locator('#note-text').dispatchEvent('input');
    await page.locator('#note-editor [data-note-delete]').click();
    await page.locator('#note-editor [data-note-undo]').waitFor({ state: 'visible' });
    assert.equal((await stored(page))?.['persona:bernabe'], undefined, 'point e kept deletion blocked after reverting to saved text');
    await page.evaluate(() => { Storage.prototype.setItem = window.__origSetItem; });
  } finally { await context.close(); }
});

test('point f: a second deletion of the same key keeps both undo rows', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe');
    const first = `Primera ${token()}`;
    const second = `Segunda ${token()}`;
    await writeNote(page, '#panel-cuerpo .note-pencil', first);
    await openMyNotes(page);
    await page.locator('#notes-list [data-notes-delete="persona:bernabe"]').click();
    await page.locator('#notes-list [data-notes-undo]').waitFor({ state: 'visible' });
    // Another tab writes a second version; delete it too -> BOTH undo rows must stay.
    const tabB = await openSite(context, 'sel=persona:bernabe');
    await writeNote(tabB, '#panel-cuerpo .note-pencil', second);
    await page.bringToFront();
    await page.locator('#notes-list [data-notes-delete="persona:bernabe"]').click();
    assert.equal(await page.locator('#notes-list [data-notes-undo]').count(), 2, 'point f replaced the first undo row');
    await page.locator('#notes-list [data-notes-undo]').first().click();
    await page.locator('#notes-list [data-notes-undo]').first().click();
    assert.equal((await stored(page))?.['persona:bernabe']?.text, second);
    assert.deepEqual(await setAside(page, 'persona:bernabe'), [first], 'point f lost one deleted version');
    await tabB.close();
  } finally { await context.close(); }
});

test('review3 point 3: clearing text after a failed save resets ED.failed so Delete works and new empty note closes cleanly', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe');
    const savedTxt = `Guardada ${token()}`;
    await writeNote(page, '#panel-cuerpo .note-pencil', savedTxt);
    await page.locator('#panel-cuerpo .note-pencil').first().click();
    await page.evaluate((k) => {
      window.__origSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, v) {
        if (key === k && v.includes('LLENO')) throw new DOMException('full', 'QuotaExceededError');
        return window.__origSetItem.call(this, key, v);
      };
    }, KEY);
    await page.locator('#note-text').fill(`${savedTxt} LLENO`);
    await page.locator('#note-text').dispatchEvent('input');
    await page.locator('#note-editor [data-note-copy]').waitFor({ state: 'visible' });
    // Clear the box and press Borrar la nota -> must delete (not stay stuck).
    await page.locator('#note-text').fill('');
    await page.locator('#note-text').dispatchEvent('input');
    await page.locator('#note-editor [data-note-delete]').click();
    await page.locator('#note-editor [data-note-undo]').waitFor({ state: 'visible' });
    await page.locator('#note-editor button[type="submit"]').click();
    await page.locator('#note-editor').waitFor({ state: 'hidden' });

    // New note: failed save, then clear box and press Listo -> closes without warning.
    await page.locator('#panel-cuerpo .note-pencil').first().click();
    await page.locator('#note-text').fill('Nueva LLENO');
    await page.locator('#note-text').dispatchEvent('input');
    await page.locator('#note-editor [data-note-copy]').waitFor({ state: 'visible' });
    await page.locator('#note-text').fill('');
    await page.locator('#note-text').dispatchEvent('input');
    await page.locator('#note-editor button[type="submit"]').click();
    await page.locator('#note-editor').waitFor({ state: 'hidden' });
    await page.evaluate(() => { Storage.prototype.setItem = window.__origSetItem; });
  } finally { await context.close(); }
});

test('review3 point 4: choosing local on a conflict skips that key if deleted in another tab before Apply', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe');
    await writeNote(page, '#panel-cuerpo .note-pencil', `Local ${token()}`);
    await openMyNotes(page);
    await importFile(page, 'local.json', store({ 'persona:bernabe': note('Del fichero', '2020-01-01T00:00:00.000Z', 'Bernabé') }));
    await page.locator('#notes-list input[name="notes-clash-0"][value="local"]').check();
    // Another tab deletes Bernabé before Apply.
    await page.evaluate((k) => localStorage.removeItem(k), KEY);
    await page.locator('#notes-list [data-notes-apply]').click();
    assert.equal((await stored(page))?.['persona:bernabe'], undefined, 'review3 point 4 imported file version despite local choice');
  } finally { await context.close(); }
});

test('review3 point 5: older clashing version in Mis notas says otra versión, not no se pudieron leer', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe');
    await page.evaluate(() => {
      localStorage.setItem('biblical-atlas:notes:unreadable:2026-01-01T00:00:00.000Z', JSON.stringify({
        format: 'biblical-earth-notes', version: 1,
        notes: { 'persona:bernabe': { text: 'Vieja', label: 'Bernabé', created: '2026-01-01T00:00:00.000Z', updated: '2026-01-01T00:00:00.000Z' } },
      }));
    });
    await openMyNotes(page);
    const txt = await page.locator('#notes-list .notes-unreadable').textContent();
    assert.match(txt, /otra versión/i, `review3 point 5 gave misleading message: ${txt}`);
    assert.doesNotMatch(txt, /no se pudieron leer/i);
  } finally { await context.close(); }
});

test('review3 point 6: when another tab adds the same note as a pending added key, Apply does not count it twice', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe');
    await writeNote(page, '#panel-cuerpo .note-pencil', `Local Bernabé ${token()}`);
    await openMyNotes(page);
    const file = store({
      'persona:bernabe': note('Bernabé fichero', '2020-01-01T00:00:00.000Z', 'Bernabé'),
      'persona:pablo': note('Misma nota Pablo', '2020-01-01T00:00:00.000Z', 'Pablo'),
    });
    await importFile(page, 'duplicado.json', file);
    await page.locator('#notes-list .note-clash').waitFor({ state: 'visible' });
    // Another tab saves the exact same Pablo note while the conflict is pending.
    await page.evaluate(([k]) => {
      const s = JSON.parse(localStorage.getItem(k));
      s.notes['persona:pablo'] = { text: 'Misma nota Pablo', label: 'Pablo', created: '2020-01-01T00:00:00.000Z', updated: '2020-01-01T00:00:00.000Z' };
      localStorage.setItem(k, JSON.stringify(s));
    }, [KEY]);
    await page.locator('#notes-list [data-notes-apply]').click();
    const msg = await page.locator('#notes-list .notes-message').textContent();
    assert.doesNotMatch(msg, /1 nota nueva/, `review3 point 6 counted Pablo as new AND same: ${msg}`);
    assert.match(msg, /1 ya estaba igual/);
  } finally { await context.close(); }
});

/** Presses in the page itself: these tests are about what is stored, and a loaded machine paints too few frames for a mouse. */
const press = (page, q) => page.evaluate((s) => document.querySelector(s).click(), q);
const openNotes = async (page) => { await press(page, '#estudio-boton'); await press(page, '[data-menu="notas"]'); await page.locator('#notes-list').waitFor({ state: 'visible' }); };
/** Deletes the note through the editor; returns what the editor says. */
async function deleteInEditor(page) {
  await press(page, '#panel-cuerpo .note-pencil');
  await press(page, '#note-editor [data-note-delete]');
  return page.evaluate(() => ({ undo: !document.querySelector('[data-note-undo-box]').hidden, text: document.getElementById('note-text').value }));
}

const OLD_KEY = 'biblical-earth:notes';   // nombre-fijo
test('«Deshacer» undoes its own deletion only, not a later one made in another tab', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe'), A = 'persona:bernabe';
    const other = () => page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, store({ [A]: { deleted: '2099-01-01T00:00:00.000Z' } })]);
    const write = () => page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, store({ [A]: note('Primera') })]);
    await write();
    assert.equal((await deleteInEditor(page)).undo, true);
    await other();   // another tab wrote the note again and deleted it
    await press(page, '#note-editor [data-note-undo]');
    assert.deepEqual(await stored(page), {});
    assert.match(await page.locator('#note-status').textContent(), /ya no se puede deshacer/);
    await page.keyboard.press('Escape');
    await page.locator('#note-editor').waitFor({ state: 'hidden' });
    await write();
    await openNotes(page);
    await press(page, `#notes-list [data-notes-delete="${A}"]`);
    await other();
    await press(page, '#notes-list [data-notes-undo]');
    assert.deepEqual(await stored(page), {});
    assert.match(await page.locator('#notes-list .notes-message').textContent(), /ya no se puede deshacer/);
    assert.deepEqual(await setAside(page, A), ['Primera', 'Primera'], 'the deleted text is not among the copies');
  } finally { await context.close(); }
});

test('an undo never loses what another tab saved while the note was being deleted', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe'), A = 'persona:bernabe';
    // The other tab saves just before the second time that this one reads the notes.
    const arm = () => page.evaluate(([k, first, newer]) => {
      localStorage.setItem(k, first);
      const get = window.__get ||= Storage.prototype.getItem;
      let reads = 0;
      Storage.prototype.getItem = function (key) { if (key === k && ++reads === 2) localStorage.setItem(k, newer); return get.call(this, key); };
    }, [KEY, store({ [A]: note('Primera') }), store({ [A]: note('Más nueva', '2026-02-01T00:00:00.000Z') })]);
    const disarm = () => page.evaluate(() => { Storage.prototype.getItem = window.__get; });
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, store({ [A]: note('Primera') })]);
    await press(page, '#panel-cuerpo .note-pencil');
    await arm();
    await press(page, '#note-editor [data-note-delete]');
    await disarm();
    await press(page, '#note-editor [data-note-undo]');
    assert.equal((await stored(page))[A]?.text, 'Más nueva', 'in the editor');
    assert.equal(await page.locator('#note-text').inputValue(), 'Más nueva');
    await page.keyboard.press('Escape');
    await page.locator('#note-editor').waitFor({ state: 'hidden' });
    await openNotes(page);
    await arm();
    await press(page, `#notes-list [data-notes-delete="${A}"]`);
    await disarm();
    await press(page, '#notes-list [data-notes-undo]');
    assert.equal((await stored(page))[A]?.text, 'Más nueva', 'in the list');
  } finally { await context.close(); }
});

test('a deletion is one write: done or not done, without losing the note of another tab, also with the storage full', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe');
    const A = 'persona:bernabe', text = `Bernabé ${token()}`, two = { [A]: note(text), 'lugar:roma': note('Roma') };
    const set = (old, now) => page.evaluate(([o, k, a, b]) => { Storage.prototype.setItem = window.__set ||= Storage.prototype.setItem; localStorage.setItem(o, a); localStorage.setItem(k, b); }, [OLD_KEY, KEY, old, now]);
    const close = async () => { await page.keyboard.press('Escape'); await page.locator('#note-editor').waitFor({ state: 'hidden' }); };

    // Nothing can be written: the note is still there, and the page does not say that it was deleted.
    await set(store({ [A]: note(text) }), store({ [A]: note(text) }));
    await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
    assert.deepEqual(await deleteInEditor(page), { undo: false, text });
    assert.equal((await stored(page))[A].text, text);
    await close();
    await openNotes(page);
    await press(page, `#notes-list [data-notes-delete="${A}"]`);
    assert.equal(await page.locator('#notes-list [data-notes-undo]').count(), 0);
    assert.match(await page.locator('#notes-list .notes-message').textContent(), /No se pudo borrar/);
    await press(page, '#notes-list [data-notes-close]');

    // Another tab saves a note while this one deletes its own and a mark apart does not fit.
    await set(store(two), store(two));
    await page.evaluate((k) => {
      let tries = 0;
      window.__other = () => { const s = JSON.parse(localStorage.getItem(k)); s.notes['lugar:corinto'] = { text: 'De la otra pestaña' }; window.__set.call(localStorage, k, JSON.stringify(s)); window.__other = () => {}; };
      Storage.prototype.setItem = function (key, v) { if (key === `${k}:deleted`) { if (++tries === 2) window.__other(); throw new DOMException('full', 'QuotaExceededError'); } return window.__set.call(this, key, v); };
    }, KEY);
    await deleteInEditor(page);
    await page.evaluate(() => window.__other());
    assert.equal((await stored(page))['lugar:corinto']?.text, 'De la otra pestaña');
    await close();

    // Full: only what takes no more room than before can be written. The note goes, and does not come back from the old key.
    await set(store(two), store(two));
    await page.evaluate(() => { Storage.prototype.setItem = function (key, v) { if (v.length > (localStorage.getItem(key) ?? '').length) throw new DOMException('full', 'QuotaExceededError'); return window.__set.call(this, key, v); }; });
    assert.equal((await deleteInEditor(page)).undo, true);
    await close();
    await page.evaluate(() => localStorage.removeItem('biblical-atlas:migrado'));
    await reload(page);
    assert.deepEqual(await page.evaluate((k) => Object.entries(JSON.parse(localStorage.getItem(k)).notes).filter(([, n]) => n.text).map(([key]) => key), KEY), ['lugar:roma']);
    await openNotes(page);
    assert.equal(await page.locator('#notes-list [data-notes-delete]').count(), 1);
    assert.deepEqual(page.pageErrors, []);
  } finally { await context.close(); }
});

test('two copies set aside in the same millisecond are both kept, and notes of a newer version with another shape are not touched', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe');
    const newer = '{"format":"biblical-atlas-notes","version":2,"entries":{"persona:pablo":"v2"}}';
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, newer]);
    await openNotes(page);
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), KEY), newer, 'the newer notes were taken away');
    assert.equal(await page.locator('#notes-list [data-notes-import]').isDisabled(), true);
    assert.match(await page.locator('#notes-list .notes-message').textContent(), /versión más nueva/);

    const old = store({ 'persona:pablo': note('Pablo') });
    await page.addInitScript(() => {
      const Real = Date, at = Real.now();
      window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(at); } static now() { return at; } };
    });
    await page.evaluate(([k, o, v]) => { localStorage.setItem(k, 'ROTO {'); localStorage.setItem(o, v); }, [KEY, OLD_KEY, old]);
    await page.reload({ waitUntil: 'commit' });
    await page.waitForFunction((k) => localStorage.getItem(k) === null, KEY, { timeout: START });
    assert.deepEqual(await page.evaluate((k) => Object.keys(localStorage).filter((x) => x.startsWith(`${k}:unreadable`)).map((x) => localStorage.getItem(x)).sort(), KEY), ['ROTO {', old].sort());
  } finally { await context.close(); }
});

test('«both» for a note that another tab deleted goes back to the list, and the reader chooses again', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe');
    const local = `Local ${token()}`;
    for (const choice of ['both', 'local', 'file']) {
      await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, store({ 'persona:bernabe': note(local, '2026-03-01T00:00:00.000Z', 'Bernabé') })]);
      if (!await page.locator('#notes-list').isVisible()) await openNotes(page);
      await importFile(page, 'both.json', store({ 'persona:bernabe': note('Del fichero', '2020-01-01T00:00:00.000Z', 'Bernabé') }));
      await press(page, '#notes-list input[name="notes-clash-0"][value="both"]');
      await page.evaluate((k) => localStorage.removeItem(k), KEY);   // another tab deletes it
      await press(page, '#notes-list [data-notes-apply]');
      assert.equal(await stored(page), null, 'something was imported without asking again');
      assert.match(await page.locator('#notes-list .note-clash').textContent(), /borrada en otra pestaña/i);
      await press(page, `#notes-list input[name="notes-clash-0"][value="${choice}"]`);
      await press(page, '#notes-list [data-notes-apply]');
      await page.locator('#notes-list .note-clash').waitFor({ state: 'detached' });
      const text = (await stored(page))?.['persona:bernabe']?.text;
      if (choice === 'both') assert.ok(text.startsWith(local) && text.endsWith('Del fichero'), text);
      else assert.equal(text, choice === 'file' ? 'Del fichero' : undefined);
    }
  } finally { await context.close(); }
});

test('an unreadable store that had no room for its copy is tried again once there is room', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:pablo');
    await page.evaluate((k) => {
      const set = window.__set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, v) { if (String(key).startsWith(`${k}:unreadable`)) throw new DOMException('full', 'QuotaExceededError'); return set.call(this, key, v); };
      localStorage.setItem(k, 'ROTO {');
    }, KEY);
    await openNotes(page);
    assert.equal(await page.locator('#notes-list [data-notes-import]').isDisabled(), true);
    await press(page, '#notes-list [data-notes-close]');
    await page.evaluate(() => { Storage.prototype.setItem = window.__set; });
    // A failed copy is tried again after 2 s: wait until the clock of the page has passed them.
    const from = await page.evaluate(() => Date.now());
    await page.waitForFunction((t) => Date.now() - t > 2100, from);
    await openNotes(page);
    assert.equal(await page.locator('#notes-list [data-notes-import]').isDisabled(), false);
    assert.equal(await page.evaluate((k) => Object.keys(localStorage).filter((x) => x.startsWith(`${k}:unreadable`) && localStorage.getItem(x) === 'ROTO {').length, KEY), 1);
  } finally { await context.close(); }
});

test('without migrar-claves.js an unreadable store stays where it is, and the reader can take it away', { timeout: 180000 }, async () => {
  // The published page has the script inside it (scripts/publish.py), under a hash of its CSP: there the name is changed.
  const context = await newContext({ ...DESKTOP, bypassCSP: true });
  try {
    await context.route(/migrar-claves\.js/, (route) => route.abort());
    await context.route(/index\.html/, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replace(/\bclaveLibre\b/g, 'claveAusente') });
    });
    await context.addInitScript((k) => { if (!sessionStorage.once) { sessionStorage.once = '1'; localStorage.setItem(k, 'ROTO {'); } }, KEY);
    const page = await openSite(context, 'sel=persona:pablo');
    assert.equal(await page.evaluate(() => typeof window.claveLibre), 'undefined');
    await openNotes(page);
    assert.match(await page.locator('#notes-list .notes-message').textContent(), /No se cambian, para no perderlas: descárgalas/);
    const [download] = await Promise.all([page.waitForEvent('download'), press(page, '#notes-list [data-notes-export]')]);
    assert.equal(fs.readFileSync(await download.path(), 'utf8'), 'ROTO {');
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), KEY), 'ROTO {');
  } finally { await context.close(); }
});

test('two tabs that set a copy aside in the same instant keep both, in order with the copies of older names', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe'), A = 'persona:bernabe', B = 'lugar:roma';
    const set = (v) => page.evaluate(([k, x]) => localStorage.setItem(k, x), [KEY, v]);
    const older = ['2020-01-01T00:00:00.000Z', '2090-01-01T00:00:00.000Z'];
    await page.evaluate(([k, days, v]) => { for (const d of days) localStorage.setItem(`${k}:unreadable:${d}`, v); }, [KEY, older, store({ [A]: note('Antigua') })]);
    await set(store({ [A]: note('Bernabé'), [B]: note('Roma') }));
    await openNotes(page);
    for (const key of [A, B]) await press(page, `#notes-list [data-notes-delete="${key}"]`);
    await set(store({ [A]: note('Otra'), [B]: note('Otra') }));
    // The clock stands still, and neither tab sees yet the copy of the other.
    await page.evaluate((k) => {
      const now = Date.now(), get = Storage.prototype.getItem;
      Date.now = () => now;
      Storage.prototype.getItem = function (key) { return key.startsWith(`${k}:unreadable`) ? null : get.call(this, key); };
      window.__see = () => { Storage.prototype.getItem = get; };
    }, KEY);
    for (const key of [A, B]) await press(page, `#notes-list [data-notes-undo-key="${key}"]`);
    await page.evaluate(() => window.__see());
    await openNotes(page);
    const buttons = await page.locator('#notes-list [data-notes-raw]').evaluateAll((all) => all.map((b) => ({ key: b.dataset.notesRaw, name: b.textContent, notes: JSON.parse(localStorage.getItem(b.dataset.notesRaw)).notes })));
    assert.deepEqual(buttons.slice(1, -1).map((b) => Object.values(b.notes)[0].text).sort(), ['Bernabé', 'Roma']);
    assert.deepEqual([buttons[0], buttons.at(-1)].map((b) => b.key), older.map((d) => `${KEY}:unreadable:${d}`));
    for (const b of buttons) assert.match(b.name, /Descargar la copia del \d/);
    const [download] = await Promise.all([page.waitForEvent('download'), press(page, '#notes-list [data-notes-raw]')]);
    assert.equal(JSON.parse(fs.readFileSync(await download.path(), 'utf8')).notes[A].text, 'Antigua');
  } finally { await context.close(); }
});

test('deleting a note that another tab already deleted leaves the mark of that deletion, and shows no error', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe'), A = 'persona:bernabe';
    const set = (v) => page.evaluate(([k, x]) => localStorage.setItem(k, x), [KEY, v]);
    const raw = () => page.evaluate((k) => localStorage.getItem(k), KEY);
    const there = store({ [A]: note('Bernabé') }), deleted = store({ [A]: { deleted: '2026-02-01T00:00:00.000Z' } });
    // The list has not been painted again yet when the reader deletes.
    await set(there);
    await openNotes(page);
    await set(deleted);
    await press(page, `#notes-list [data-notes-delete="${A}"]`);
    assert.equal(await raw(), deleted, 'in the list');
    assert.equal(await page.locator('#notes-list .notes-message').textContent(), '');
    assert.equal(await page.locator(`#notes-list [data-notes-undo], #notes-list [data-notes-delete="${A}"]`).count(), 0);
    await press(page, '#notes-list [data-notes-close]');
    // The editor still has the text: its undo brings it back.
    await set(there);
    await press(page, '#panel-cuerpo .note-pencil');
    await set(deleted);
    await press(page, '#note-editor [data-note-delete]');
    assert.equal(await raw(), deleted, 'in the editor');
    assert.equal(await page.locator('#note-status').textContent(), '');
    await press(page, '#note-editor [data-note-undo]');
    assert.equal((await stored(page))[A].text, 'Bernabé');
  } finally { await context.close(); }
});

test('a copy that an undo makes appears in «Mis notas» open in another tab', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe'), other = await openSite(context, 'sel=persona:bernabe'), A = 'persona:bernabe';
    const set = (v) => page.evaluate(([k, x]) => localStorage.setItem(k, x), [KEY, v]);
    await set(store({ [A]: note('Primera') }));
    await openNotes(page);
    await openNotes(other);
    await press(page, `#notes-list [data-notes-delete="${A}"]`);
    await set(store({ [A]: note('Más nueva') }));
    await other.locator('#notes-list', { hasText: 'Más nueva' }).waitFor({ state: 'visible' });
    await press(page, '#notes-list [data-notes-undo]');
    await other.locator('#notes-list [data-notes-raw]').waitFor({ state: 'visible' });
  } finally { await context.close(); }
});

test('undoing the deletion of a note that was gone without a mark brings it back, but never over a newer note', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe'), A = 'persona:bernabe';
    const set = (v) => page.evaluate(([k, x]) => (x ? localStorage.setItem(k, x) : localStorage.removeItem(k)), [KEY, v]);
    for (const newer of ['', 'Más nueva']) {
      await set(store({ [A]: note('Bernabé') }));
      await press(page, '#panel-cuerpo .note-pencil');
      await set('');   // a tab with the previous version of the site deletes it: no mark
      await press(page, '#note-editor [data-note-delete]');
      if (newer) await set(store({ [A]: note(newer) }));
      await press(page, '#note-editor [data-note-undo]');
      assert.equal((await stored(page))[A].text, newer || 'Bernabé');
      assert.deepEqual(await setAside(page, A), newer ? ['Bernabé'] : []);
      await press(page, '#note-editor button[type="submit"]');
      await page.locator('#note-editor').waitFor({ state: 'hidden' });
    }
  } finally { await context.close(); }
});

test('«Mis notas» says that the export does not include the copies, only when there are copies', { timeout: 180000 }, async () => {
  const context = await newContext(DESKTOP);
  try {
    const page = await openSite(context, 'sel=persona:bernabe'), says = /El fichero que exportas no incluye las copias\./;
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, store({ 'persona:bernabe': note('Bernabé') })]);
    await openNotes(page);
    assert.doesNotMatch(await page.locator('#notes-list').textContent(), says);
    await page.evaluate(([k, v]) => localStorage.setItem(`${k}:unreadable:2026-01-01T00:00:00.000Z`, v), [KEY, store({ 'lugar:roma': note('Roma') })]);
    await openNotes(page);
    assert.match(await page.locator('#notes-list .notes-unreadable').textContent(), says);
    // It is true: the file has the note and not the copy.
    const [download] = await Promise.all([page.waitForEvent('download'), press(page, '#notes-list [data-notes-export]')]);
    assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(await download.path(), 'utf8')).notes), ['persona:bernabe']);
  } finally { await context.close(); }
});
