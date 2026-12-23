// The scroll bar of the timeline lanes stays when a change of scale makes the lanes fit, in a real headless browser.
//
// At many moments the lanes at «Meses» are shorter than at «Años» (fewer rows of events). With the
// line tall enough to hold the «Meses» lanes but not the «Años» ones, the bar used to vanish on «Años» -> «Meses» and come
// back on the way back, and the ruler and the lanes gained and lost its width (15 px), so every mark jumped sideways. The
// test sets the line to that height, measured on the page itself, and checks that neither the bar nor the width moves.
//
// The moment comes from the data: of the stays and events of Jesús, the first one where the two heights differ by more than
// a row (or the one where they differ most) and the height between them is one the line can take. A fixed moment stopped
// working when a journey added rows that belong there. Nobody is selected: a person brings a lane, and a journey more
// makes it taller.
//
// Run from the repository root, one browser at a time:
//   node --test --test-concurrency=1 tests/site/timeline-scrollbar.test.mjs
// Needs BE_DATA_FILE or python3 with requirements.txt and playwright-core with a
// Chromium: either importable, or PLAYWRIGHT_MODULE_DIR=<a node_modules directory that holds it>. CHROME_PATH picks
// another Chromium binary. BE_ROOT=<a checkout> tests that checkout instead (the control: before the fix it fails).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import { fixtureData } from './fixture-data.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.env.BE_ROOT ? path.resolve(process.env.BE_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCREEN = { viewport: { width: 1728, height: 1117 } };
const PERSON = 'jesus';
const YEARS = 8, MONTHS = 1.5;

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
const frames = (p, n = 4) => p.evaluate((k) => new Promise((r) => { const go = (i) => (i ? requestAnimationFrame(() => go(i - 1)) : r()); go(k); }), n);

/** Opens the page with nobody selected, at the moment `t` if there is one; `lineHeight` is a line height dragged earlier in the session, as the separator saves it. */
async function open(lineHeight, t) {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...SCREEN });
  const p = await context.newPage();
  if (lineHeight) await p.addInitScript((v) => sessionStorage.setItem('biblical-atlas:marco:linea', String(v)), lineHeight);
  // macOS draws overlay scroll bars that take no width, and a styled one takes it: so the test measures there too.
  if (process.platform === 'darwin') await p.addInitScript(() => addEventListener('DOMContentLoaded', () => document.head.append(Object.assign(document.createElement('style'), { textContent: '#linea-cuerpo::-webkit-scrollbar { width: 15px; }' }))));
  await p.goto(`${base}#t=${t ?? 0}`);
  await p.waitForFunction(() => window.BE?.lineaMarcas && document.querySelector('#linea-filas .m'), null, { timeout: 25000 });
  await frames(p);
  return p;
}
/** Clicks a scale button, as a person does, and measures the lanes. */
async function scale(p, s, n = 6) {
  await p.click(`.linea-barra [data-zoom="${s}"]`);
  await p.waitForFunction((v) => Math.abs(window.BE.E.vista[1] - window.BE.E.vista[0] - v) < 1e-6, s);
  await frames(p, n);
  return p.evaluate(() => {
    const c = document.querySelector('#linea-cuerpo');
    return { bar: c.offsetWidth - c.clientWidth, content: c.scrollHeight, view: c.clientHeight, track: document.querySelector('#pista').clientWidth, line: document.querySelector('#linea').offsetHeight };
  });
}
/** The moment to test: { t, years, months }, with the height of the lanes at both scales. `room` is the tallest panel. The page
    has the shortest line: the height of the lanes never reads less than that of their panel. */
async function chooseMoment(p, room) {
  const moments = await p.evaluate((id) => {
    const windows = [...BE.estancias(id).map((s) => [s.a, s.b]), ...BE.eventsForPerson(id).filter((e) => e.fecha).map((e) => BE.ventanaEvento(e))];
    return [...new Set(windows.filter(Boolean).map(([a, b]) => ((a + b) / 2).toFixed(1)))].map(Number);
  }, PERSON);
  let best = null;
  for (const t of moments) {
    await p.evaluate((v) => BE.setT(v), t);
    const { content: years } = await scale(p, YEARS, 2), { content: months, view } = await scale(p, MONTHS, 2);
    if (months > view && years > months + 4 && (years + months) / 2 <= room && years - months > (best ? best.years - best.months : 0)) best = { t, years, months };
    if (best && best.years - best.months >= 30) break;   // more than a row: enough, and the rest of his life takes minutes to measure
  }
  assert.ok(best, `at none of the ${moments.length} moments are the lanes shorter at «Meses» than at «Años» with a height between them that the line can take (${room} px)`);
  return best;
}

before(async () => {
  tmp = fixtureData(ROOT);
  server = await serve(path.join(ROOT, 'site'), tmp);
  base = `http://127.0.0.1:${server.address().port}/index.html`;
  const chromium = await loadChromium();
  // Headless Chromium hides scroll bars unless told not to (Playwright passes --hide-scrollbars): this test needs them.
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined, ignoreDefaultArgs: ['--hide-scrollbars'],
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
});
after(async () => {
  await browser?.close();
  server?.close();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

test('«Años» -> «Meses» -> «Años» with the lanes fitting only at «Meses»: the scroll bar and the width of the lanes stay', async () => {
  // 1. The tallest panel the line can have, and a moment whose lanes fit it at «Meses» and not at «Años».
  let p = await open(5000);
  const room = (await scale(p, YEARS)).view;
  await p.context().close();
  p = await open(1);
  const { t } = await chooseMoment(p, room);
  await p.context().close();

  // 2. Measure the lanes there at both scales, with the line as it opens.
  p = await open(null, t);
  const years0 = await scale(p, YEARS), months0 = await scale(p, MONTHS);
  await p.context().close();
  assert.ok(years0.bar > 0, `at «Años» the lanes overflow (${years0.content}/${years0.view} px) but show no scroll bar`);
  assert.ok(years0.content > months0.content + 4, `the lanes at «Meses» (${months0.content} px) should be shorter than at «Años» (${years0.content} px); without that this test proves nothing`);

  // 3. A line whose lanes panel lies halfway between the two: «Años» overflows it, «Meses» fits.
  const chrome = years0.line - years0.view;
  const lineHeight = Math.round(chrome + (years0.content + months0.content) / 2);
  p = await open(lineHeight, t);
  const steps = [['Años', await scale(p, YEARS)], ['Meses', await scale(p, MONTHS)], ['Años again', await scale(p, YEARS)]];
  await p.context().close();
  console.log(`moment ${t}, tallest panel ${room} px\n` + steps.map(([n, m]) => `${n}: bar ${m.bar} px, lanes ${m.content}/${m.view} px, track ${m.track} px`).join('\n'));
  const [[, years], [, months]] = steps;
  assert.ok(years.content > years.view, `at «Años» the lanes (${years.content} px) should overflow the panel (${years.view} px): the line did not take ${lineHeight} px`);
  assert.ok(months.content <= months.view, `at «Meses» the lanes (${months.content} px) should fit the panel (${months.view} px)`);
  for (const [name, m] of steps) {
    assert.equal(m.bar, years0.bar, `at ${name} the scroll bar of the lanes is ${m.bar} px wide, not ${years0.bar}: it went away`);
    assert.equal(m.track, years.track, `at ${name} the track is ${m.track} px wide, not ${years.track}: the marks jumped sideways`);
  }
});
