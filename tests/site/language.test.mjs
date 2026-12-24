// The reader's language (docs/ideas/ingles.md, js/language.js), in a real headless browser, plus one check without it.
//
//  - Without «lang» and before launch, the site is the Spanish site of always, even in an English browser: no switch,
//    <html lang="es">, no «lang» in the address.
//  - «?lang=en» opens the English card of Filipos, Lidia and her baptism: the texts of site/data.en.json, the interface
//    strings of site/i18n/en.js, Acts with its English abbreviation and its link to the English study Bible at the same
//    verses, and the sources with their English pages. The view in the hash is kept. The Spanish names still search.
//  - A record with no English yet keeps its Spanish text and says so.
//  - apply() can run again after a chunk of the data is merged: only what the data has gets its English.
//  - The switch (bar button, and the Estudio menu on a phone) stores the choice and opens the same view in Spanish;
//    Back returns to the language before; the stored choice holds on the next visit; «?lang=» in a shared link wins over it.
//  - Once launched, the browser's language decides: en-GB is English, es-MX is Spanish, fr-FR gets English.
//  - Every key of site/i18n/en.js still appears in site/js, so a string changed in the code leaves no dead translation.
//
// Run from the repository root, one browser at a time:
//   node --test --test-concurrency=1 tests/site/language.test.mjs
// Needs BE_DATA_FILE or python3 with requirements.txt, network access for MapLibre
// (unpkg.com) and playwright-core with a Chromium: either importable, or PLAYWRIGHT_MODULE_DIR=<a node_modules directory
// that holds it>. CHROME_PATH picks another Chromium binary.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import { fixtureData } from './fixture-data.mjs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SITE = path.join(ROOT, 'site');
const DATA_FILES = ['data.json', 'data.js', 'data.en.json', 'data.en.js'];

async function loadChromium() {
  for (const name of ['playwright-core', 'playwright']) {
    try { return (await import(name)).chromium; } catch { /* next */ }
    if (process.env.PLAYWRIGHT_MODULE_DIR) {
      try { return createRequire(path.join(path.resolve(process.env.PLAYWRIGHT_MODULE_DIR), 'index.js'))(name).chromium; } catch { /* next */ }
    }
  }
  throw new Error('playwright-core not found: install it or set PLAYWRIGHT_MODULE_DIR to a node_modules directory that holds it');
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webp': 'image/webp' };
function serve(dataDir) {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const rel = url === '/' ? 'index.html' : url.slice(1);
    const file = DATA_FILES.includes(rel) ? path.join(dataDir, rel) : path.join(SITE, rel);
    if (!file.startsWith(SITE) && !file.startsWith(dataDir)) { res.writeHead(403).end(); return; }
    fs.readFile(file, (err, body) => {
      if (err) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(body);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

let browser, server, origin, tmp;
const errors = [];
/** A page of the atlas with its data loaded. `launched` sets the flag that turns on the browser's language. */
async function open(query, hash, { locale = 'en-US', launched = false, width = 1440, height = 900, context = null } = {}) {
  const ctx = context || await browser.newContext({ locale, viewport: { width, height }, deviceScaleFactor: 1 });
  if (launched) await ctx.addInitScript(() => { window.BE_LANGUAGE_LAUNCHED = true; });
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await p.route((url) => !url.href.startsWith(origin) && !url.hostname.endsWith('unpkg.com'), (route) => route.abort());
  await p.goto(`${origin}/index.html${query}#${hash}`);
  await p.waitForFunction(() => window.__be?.D && document.querySelector('#panel-cuerpo .be-card__title'), null, { timeout: 30000 });
  return p;
}
// The card paints its header in one frame and the rest in the next, with aria-busy in between: wait for the whole card.
const card = async (p) => {
  await p.waitForFunction(() => !document.getElementById('panel-cuerpo')?.hasAttribute('aria-busy'));
  return p.evaluate(() => ({
    title: document.querySelector('#panel-cuerpo .be-card__title')?.textContent.trim(),
    body: document.querySelector('#panel-cuerpo .be-card__body')?.textContent.trim(),
    eyebrow: document.querySelector('#panel-cuerpo .be-card__eyebrow')?.textContent.trim(),
    text: document.getElementById('panel-cuerpo').textContent,
    lang: document.documentElement.lang,
    search: location.search,
    hash: location.hash,
    button: document.getElementById('idioma-boton') && getComputedStyle(document.getElementById('idioma-boton')).display !== 'none'
      ? document.getElementById('idioma-boton').textContent.trim() : null,
  }));
};

before(async () => {
  tmp = fixtureData(ROOT);
  server = await serve(tmp);
  origin = `http://127.0.0.1:${server.address().port}`;
  const chromium = await loadChromium();
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
});
after(async () => {
  await browser?.close();
  server?.close();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

test('every key of the English catalog still appears in the site code', () => {
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(SITE, 'i18n/en.js'), 'utf8'), ctx);
  const keys = Object.keys(ctx.window.BE_I18N.en);
  assert.ok(keys.length > 20, `only ${keys.length} keys`);
  const code = [];
  const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (f.endsWith('.js')) code.push(fs.readFileSync(p, 'utf8')); } };
  walk(path.join(SITE, 'js'));
  const all = code.join('\n');
  const dead = keys.filter((k) => !all.includes(`'${k}'`));
  assert.deepEqual(dead, [], 'keys of site/i18n/en.js that no longer appear in site/js');
});

test('every text that the time line and the date panel hand to the translator has its English', () => {
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(SITE, 'i18n/en.js'), 'utf8'), ctx);
  const en = ctx.window.BE_I18N.en;
  for (const file of ['linea.js', 'datepicker.js']) {
    const used = [...fs.readFileSync(path.join(SITE, 'js', file), 'utf8').matchAll(/\btr\('((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]);
    assert.ok(used.length >= 4, `${file}: only ${used.length} texts found`);
    assert.deepEqual(used.filter((k) => !(k in en)), [], `${file}: no English for these`);
    assert.deepEqual(used.map((k) => en[k]).filter((s) => /[«»]/.test(s)), [], `${file}: English with Spanish quotes`);
  }
});

test('in English, the clock, «Nada de … a la vista», the year field and the help of the dates are in English', async () => {
  const p = await open('?lang=en', 'sel=lugar:cesarea&t=-1500.5&v=40');
  await p.waitForFunction(() => !document.querySelector('#linea-ir-sel').hidden, null, { timeout: 25000 });
  const shown = await p.evaluate(() => ({ clock: document.querySelector('#ahora-boton .reloj-texto')?.textContent, out: document.querySelector('#linea-ir-sel .boton-nombre').textContent }));
  assert.equal(shown.clock, 'Right now');
  assert.match(shown.out, /^Nothing of .+ in view$/);
  await p.click('#fecha');
  const year = p.locator('[data-dp-year-input]');
  await year.fill('0');
  await year.press('Enter');
  assert.match(await p.locator('#date-picker-year-note').textContent(), /^There was no year 0/);
  assert.match(await p.locator('#date-picker-choice').textContent(), /^Chosen: /);
  await p.evaluate(() => window.BE.sobreLasFechas());
  const help = await p.evaluate(() => [...document.querySelectorAll('#fechas-ayuda :is(h2, h3, dt, dd, p, li > span, a)')].map((x) => x.textContent.trim()));
  assert.ok(help.length > 30, `only ${help.length} texts`);
  assert.deepEqual(help.filter((x) => /\b(la|el|los|las|una?|fecha|con|del?)\b/i.test(x)), [], 'still in Spanish');
  assert.deepEqual(help.filter((x) => /[«»]/.test(x)), [], 'Spanish quotes in English');
  await p.context().close();
});

/** The keys that a script asks with BE.t, tr or t: the text itself, or the two of a choice (`many ? 'a' : 'b'`). A key in
    a variable cannot be read here. */
function askedKeys(code) {
  const text = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/y, keys = [];
  for (const call of code.matchAll(/(?:\bBE\??\.t|(?<![\w.$])tr?|\bBE_T)\(\s*/g)) {
    if (/function\s+$/.test(code.slice(0, call.index))) continue;
    let i = call.index + call[0].length, depth = 0, before = '';
    while (i < code.length) {
      text.lastIndex = i;
      const s = text.exec(code);
      if (s) {
        if (!depth && (before === '' || before === '?' || before === ':')) keys.push(vm.runInNewContext(s[0]));
        i += s[0].length; before = 'text'; continue;
      }
      const c = code[i++];
      if ('([{'.includes(c)) depth++;
      else if (')]}'.includes(c)) { if (!depth--) break; } else if (c === ',' && !depth) break;
      if (/\S/.test(c)) before = c;
    }
  }
  return keys;
}
test('every text that the site asks in the language of the reader has its English', () => {
  assert.deepEqual(askedKeys("BE.t('a', 'b') tr(n === 1 ? 'c' : 'd', { n }) BE.t(x['no'] ? 'e' : y) at('f') BE.t('it\\'s')"), ['a', 'c', 'd', 'e', "it's"]);
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(SITE, 'i18n/en.js'), 'utf8'), ctx);
  const asked = new Map();
  for (const f of fs.readdirSync(path.join(SITE, 'js'), { recursive: true }).map(String).filter((x) => x.endsWith('.js'))) {
    for (const k of askedKeys(fs.readFileSync(path.join(SITE, 'js', f), 'utf8'))) if (!asked.has(k)) asked.set(k, f);
  }
  assert.ok(asked.size > 250, `only ${asked.size} keys`);
  const missing = [...asked].filter(([k]) => !Object.hasOwn(ctx.window.BE_I18N.en, k)).map(([k, f]) => `${f}: ${k}`);
  assert.deepEqual(missing, [], 'texts of site/js without English in site/i18n/en.js');
});

test('without lang and before launch, an English browser gets the Spanish site of always', async () => {
  const p = await open('', 'sel=lugar:filipos&t=50.5');
  const c = await card(p);
  assert.equal(c.title, 'Filipos');
  assert.match(c.body, /^Colonia romana/);
  assert.equal(c.lang, 'es');
  assert.equal(c.search, '');
  assert.equal(c.button, null, 'no switch before launch');
  await p.context().close();
});

test('?lang=en shows the English cards of Filipos, Lidia and her baptism', async () => {
  const p = await open('?lang=en', 'sel=lugar:filipos&t=50.5');
  let c = await card(p);
  assert.equal(c.title, 'Philippi');
  assert.match(c.body, /^A Roman colony and the principal city/);
  assert.match(c.eyebrow, /^City/);
  assert.equal(c.lang, 'en');
  assert.equal(c.button, 'ES');
  assert.match(c.text, /Why we say this/);
  assert.match(c.text, /Insight: “Philippi”/);
  const src = await p.evaluate(() => [...document.querySelectorAll('#panel-cuerpo .fuentes a')].map((a) => [a.textContent.trim(), a.href]));
  assert.ok(src.some(([t, h]) => t === 'Philippi' && h === 'https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Philippi/'), JSON.stringify(src));
  assert.ok(src.some(([t, h]) => t === 'Acts 16' && h === 'https://www.jw.org/en/library/bible/study-bible/books/acts/16/'), JSON.stringify(src));
  assert.ok(src.some(([t]) => t === 'Bible Geocoding Data'), 'a source that is not on jw.org stays as it is');

  await p.evaluate(() => window.__be.seleccionar(window.__be.BE.parseSel('persona:lidia')));
  await p.waitForFunction(() => document.querySelector('#panel-cuerpo .be-card__title')?.textContent.trim() === 'Lydia');
  c = await card(p);
  assert.match(c.body, /^A seller of purple from Thyatira/);
  assert.match(c.text, /Paul meets her by the river outside Philippi/);

  await p.evaluate(() => window.__be.seleccionar(window.__be.BE.parseSel('evento:lidia-se-bautiza')));
  await p.waitForFunction(() => document.querySelector('#panel-cuerpo .be-card__title')?.textContent.trim().startsWith('Lydia and'));
  c = await card(p);
  assert.equal(c.title, 'Lydia and her household are baptized in Philippi');
  assert.match(c.eyebrow, /^Event/);
  assert.match(c.text, /c\. 50 C\.E\./);
  const ref = await p.evaluate(() => { const a = document.querySelector('#panel-cuerpo .be-ref'); return [a.textContent, a.href]; });
  assert.deepEqual(ref, ['Ac 16:13-15', 'https://www.jw.org/en/library/bible/study-bible/books/acts/16/#v44016013-v44016015']);
  // Searching in English finds the English title.
  await p.fill('#q', 'Lydia and her household');
  await p.waitForFunction(() => document.querySelector('#resultados')?.textContent.includes('Lydia and her household'));
  // The Spanish names still find the records: «Lidia» gives Lydia, «Filipos» gives the place Philippi.
  for (const [q, want] of [['Lidia', 'Lydia'], ['Filipos', 'Philippi']]) {
    await p.fill('#q', q);
    await p.waitForFunction((w) => [...document.querySelectorAll('#resultados .be-result__title')].some((r) => r.textContent.trim() === w), want);
  }
  assert.deepEqual(errors, []);
  await p.context().close();
});

test('apply() runs again after a chunk: a text that arrives later gets its English, one still missing is not added', async () => {
  const p = await open('?lang=en', 'sel=lugar:tiatira&t=50.5');
  await p.waitForFunction(() => window.BE.chunks.loaded.length);
  const r = await p.evaluate(async () => {
    const { BE } = window.__be;
    const f = BE.D.lugares.filipos;
    // As a core chunk without the detail: no summary, no names. apply() must not invent them.
    const english = f.resumen;
    delete f.resumen;
    await BE.idioma.apply(BE.D);
    const absent = !('resumen' in f);
    // The detail chunk arrives with the Spanish summary (the loader merges it), then calls apply() again.
    f.resumen = 'Colonia romana y ciudad principal de su distrito de Macedonia.';
    await BE.idioma.apply(BE.D);
    return { absent, again: f.resumen === english, name: f.nombre };
  });
  assert.deepEqual(r, { absent: true, again: true, name: 'Philippi' });
  assert.deepEqual(errors, []);
  await p.context().close();
});

test('a record with no English yet keeps its Spanish text and says so', async () => {
  const p = await open('?lang=en', 'sel=lugar:tiatira&t=50.5');
  const c = await card(p);
  assert.equal(c.title, 'Tiatira');
  assert.match(c.text, /This card is not translated yet: you are reading it in Spanish\./);
  await p.context().close();
});

test('the switch keeps the view, stores the choice, and a shared link wins over it', async () => {
  const ctx = await browser.newContext({ locale: 'en-US', viewport: { width: 1440, height: 900 } });
  let p = await open('?lang=en', 'sel=persona:lidia&t=50.5', { context: ctx });
  const before = await card(p);
  await Promise.all([p.waitForURL(/lang=es/), p.click('#idioma-boton')]);
  await p.waitForFunction(() => document.querySelector('#panel-cuerpo .be-card__title')?.textContent.trim() === 'Lidia', null, { timeout: 30000 });
  let c = await card(p);
  assert.equal(c.lang, 'es');
  assert.equal(new URLSearchParams(c.search).get('lang'), 'es');
  assert.equal(new URLSearchParams(c.hash.slice(1)).get('sel'), new URLSearchParams(before.hash.slice(1)).get('sel'));
  assert.equal(await p.evaluate(() => localStorage.getItem('biblical-atlas:pref:idioma')), 'es');
  // The switch is a new entry in the history: Back returns to the English view.
  await p.goBack();
  await p.waitForFunction(() => document.querySelector('#panel-cuerpo .be-card__title')?.textContent.trim() === 'Lydia', null, { timeout: 30000 });
  assert.equal(new URLSearchParams((await card(p)).search).get('lang'), 'en');
  // Next visit without lang: the stored Spanish; a link with lang=en: English, without changing what is stored.
  await p.close();
  p = await open('', 'sel=lugar:filipos&t=50.5', { context: ctx });
  assert.equal((await card(p)).title, 'Filipos');
  await p.close();
  p = await open('?lang=en', 'sel=lugar:filipos&t=50.5', { context: ctx });
  assert.equal((await card(p)).title, 'Philippi');
  assert.equal(await p.evaluate(() => localStorage.getItem('biblical-atlas:pref:idioma')), 'es');
  await ctx.close();
});

test('the landing page has its own switch and opens again in the other language', async () => {
  const p = await browser.newPage({ locale: 'en-US', viewport: { width: 390, height: 844 } });
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await p.route((url) => !url.href.startsWith(origin) && !url.hostname.endsWith('unpkg.com'), (route) => route.abort());
  await p.goto(`${origin}/index.html?lang=en`);
  const b = p.locator('#idioma-portada');
  await b.waitFor({ state: 'visible' });
  assert.equal((await b.textContent()).trim().slice(0, 2), 'ES');
  await Promise.all([p.waitForURL(/lang=es/), b.click()]);
  await p.waitForFunction(() => document.documentElement.lang === 'es' && document.documentElement.classList.contains('be-con-portada')
    && /portada=1/.test(location.hash));
  assert.equal(await p.locator('#idioma-portada').count(), 0, 'before launch the Spanish landing page has no switch');
  assert.deepEqual(errors, []);
  await p.context().close();
});

test('on a phone the switch is in the Estudio menu', async () => {
  const p = await open('?lang=en', 'sel=lugar:filipos&t=50.5', { width: 390, height: 844 });
  assert.equal((await card(p)).button, null, 'the bar has no room for it');
  await p.click('#estudio-boton');
  const item = p.locator('#estudio-menu [data-idioma="es"]');
  assert.equal((await item.textContent()).trim(), 'Español');
  await Promise.all([p.waitForURL(/lang=es/), item.click()]);
  await p.waitForFunction(() => document.querySelector('#panel-cuerpo .be-card__title')?.textContent.trim() === 'Filipos', null, { timeout: 30000 });
  await p.context().close();
});

test('once launched, the browser language decides and the address carries it', async () => {
  for (const [locale, title, lang] of [['en-GB', 'Philippi', 'en'], ['es-MX', 'Filipos', 'es'], ['fr-FR', 'Philippi', 'en']]) {
    const p = await open('', 'sel=lugar:filipos&t=50.5', { locale, launched: true });
    const c = await card(p);
    assert.equal(c.title, title, locale);
    assert.equal(new URLSearchParams(c.search).get('lang'), lang, locale);
    assert.ok(c.button, `${locale}: the switch shows once launched`);
    await p.context().close();
  }
});

test('without the English texts the site says so in plain words, with a button that loses nothing (F-076)', async () => {
  const ctx = await browser.newContext({ locale: 'en-US', viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  p.setDefaultTimeout(40000);   // the map starts at the same time and a slow machine takes the click late
  await p.route((url) => !url.href.startsWith(origin), (route) => route.abort());
  let fails = true;
  await p.route('**/data.en.json*', (route) => (fails ? route.fulfill({ status: 500, body: '' }) : route.continue()));
  await p.goto(`${origin}/index.html?lang=en#t=50.5&sel=lugar:filipos`);
  const box = p.locator('#idioma-fallo');
  await box.waitFor();
  assert.match(await box.innerText(), /The English texts could not be loaded; showing Spanish\./);
  assert.doesNotMatch(await box.innerText(), /json|500/);
  await box.locator('[data-idioma-reintentar]').click();
  await p.waitForFunction(() => !document.querySelector('[data-idioma-reintentar]').disabled);
  assert.equal(await p.evaluate(() => BE.E.sel?.id), 'filipos', 'a second failure lost the view');
  fails = false;
  await box.locator('[data-idioma-reintentar]').click();
  await p.waitForFunction(() => document.querySelector('#panel-cuerpo .be-card__title')?.textContent.trim() === 'Philippi', null, { timeout: 30000 });
  await ctx.close();
});

test('in English the copies of notes set aside are told in English, one or several', async () => {
  const p = await open('?lang=en', 'sel=lugar:filipos&t=50.5');
  const copy = (n, body) => p.evaluate(([n, body]) => localStorage.setItem(`biblical-atlas:notes:unreadable:2026-01-0${n}T10:00:00.000Z`, body), [n, body]);
  const older = JSON.stringify({ format: 'biblical-atlas-notes', version: 1, notes: { 'persona:bernabe': { text: 'x', label: 'Bernabé', created: '2026-01-01T00:00:00.000Z', updated: '2026-01-01T00:00:00.000Z' } } });
  const says = async () => {
    await p.locator('#estudio-boton').click();
    await p.locator('[data-menu="notas"]').click();
    const text = (await p.locator('#notes-list .notes-unreadable').textContent()).replace(/\s+/g, ' ').trim();
    await p.locator('#notes-list [data-notes-close]').click();
    return text;
  };
  await copy(1, older);
  assert.match(await says(), /^Another version of some notes was set aside\. Download it if you want to keep it\. The file you export does not include the copies\. Download the copy of Jan 1, 2026/);
  await copy(2, older);
  assert.match(await says(), /^2 copies with other versions of some notes were set aside\. Download them if you want to keep them\./);
  await copy(3, 'not json');
  assert.match(await says(), /^3 copies of notes saved earlier could not be read\. They were set aside untouched: download them so you do not lose them\./);
  await p.context().close();
});

test('without the English texts the start page says so too, within reach, and the page says it is in Spanish (F-076)', async () => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const ctx = await browser.newContext({ locale: 'en-US', viewport });
    const p = await ctx.newPage();
    p.setDefaultTimeout(15000);
    await p.route((url) => !url.href.startsWith(origin), (route) => route.abort());
    await p.route('**/data.en.json*', (route) => route.fulfill({ status: 500, body: '' }));
    await p.goto(`${origin}/index.html?lang=en`);
    const box = p.locator('#idioma-fallo');
    await box.waitFor();
    assert.equal(await p.evaluate(() => document.documentElement.lang), 'es');
    const state = () => box.evaluate((b) => { const k = b.querySelector('[data-idioma-cerrar]').getBoundingClientRect(); return { inert: !!b.closest('[inert]'), hit: b.contains(document.elementFromPoint(k.x + k.width / 2, k.y + k.height / 2)) }; });
    assert.deepEqual(await state(), { inert: false, hit: true }, `${viewport.width}: the notice is covered on the start page`);
    assert.ok((await box.boundingBox()).height < 140, `${viewport.width}: the notice takes the screen`);
    await p.locator('#portada-q').fill('Filipos');
    await p.locator('#portada-op-0').click();
    await p.waitForFunction(() => !document.documentElement.classList.contains('be-con-portada'));
    await p.waitForTimeout(300);
    assert.deepEqual(await state(), { inert: false, hit: true }, `${viewport.width}: the notice is covered on the map`);
    await box.locator('[data-idioma-cerrar]').click();
    assert.equal(await box.count(), 0);
    await ctx.close();
  }
});

test('in English the results name their groups and kinds, and the box says what it finds (I-19)', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await context.newPage();
  p.setDefaultTimeout(15000);
  await p.goto(`${origin}/index.html?lang=en#t=50.3`, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => window.BE?.D && window.__be);
  // The hint is measured again when the letter of the site and the width of the box are there.
  await p.waitForFunction(() => document.querySelector('#q').placeholder !== 'Search', null, { timeout: 10000 }).catch(() => {});
  assert.deepEqual(await p.evaluate(() => { const q = document.querySelector('#q'); return [q.placeholder, q.getAttribute('aria-description')]; }), ['Name, place, event or year', 'Name, place, event or year']);
  await p.locator('#q').fill('Filipos');
  await p.locator('#resultados .be-result').first().waitFor();
  const groups = await p.locator('#resultados .be-results__group').allTextContents();
  assert.ok(groups.includes('Places'), groups.join());
  assert.ok(!groups.some((g) => /^(Personas|Lugares|Libros|Cartas|Viajes|Sucesos|Periodos|Hallazgos|Recorridos)$/.test(g)), groups.join());
  assert.match(await p.locator('#resultados .be-result .be-row__meta').first().textContent(), /^place\b/);
  await context.close();
});
