// The name of a lane of the timeline never runs over the lane below it, in a real headless browser.
//
// A lane is at least as tall as its name, which may take several lines, and that height is measured once and kept. It
// has to be measured again when the same name takes more room:
//   - the letter of the site arrives after the first paint (kit/fonts.css comes after the data): «Reyes · Jerusalén
//     (Judá)» went from two lines to three and fell on «Reyes · Iturea» until the window changed its width;
//   - the detail of the data arrives, and a pinned person who shares a name gets a second line that tells who it is.
// A change of width or height of the window, the large text and the two separators are checked as well.
//
// Run from the repository root, one browser at a time:
//   node --test --test-concurrency=1 tests/site/timeline-lane-names.test.mjs
// Needs BE_DATA_FILE or python3 with requirements.txt and playwright-core with a
// Chromium: either importable, or PLAYWRIGHT_MODULE_DIR=<a node_modules directory that holds it>. CHROME_PATH picks
// another Chromium binary. BE_ROOT=<a checkout> tests that checkout instead (the control: before the fix the first two
// tests fail). BE_SITE_DIR=<dir> tests another copy of the site, such as a published one.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import { fixtureData } from './fixture-data.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.env.BE_ROOT ? path.resolve(process.env.BE_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SITE = path.resolve(process.env.BE_SITE_DIR || path.join(ROOT, 'site'));
const VIEW = '#t=50.3000&v=40&linea=grande';
const LANE = 'Reyes · Jerusalén (Judá)';
// Two people called Sóstenes, both with a mark in this view.
const NAMESAKES = ['sostenes', 'sostenes-companero-de-pablo'];

async function loadChromium() {
  for (const name of ['playwright-core', 'playwright']) {
    try { return (await import(name)).chromium; } catch { /* next */ }
    if (process.env.PLAYWRIGHT_MODULE_DIR) {
      try { return createRequire(path.join(path.resolve(process.env.PLAYWRIGHT_MODULE_DIR), 'index.js'))(name).chromium; } catch { /* next */ }
    }
  }
  throw new Error('playwright-core not found: install it or set PLAYWRIGHT_MODULE_DIR to a node_modules directory that holds it');
}
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webp': 'image/webp' };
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
const frames = (p, n = 6) => p.evaluate((k) => new Promise((r) => { const go = (i) => (i ? requestAnimationFrame(() => go(i - 1)) : r()); go(k); }), n);
const fonts = (p) => p.evaluate(async () => { await window.atlasFonts.ready; await document.fonts.ready; });

/** Opens the page with the lanes painted. Requests that match `hold` wait until `release()`; `css` is added before the first paint. */
async function open(view, { hold, css } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
  const p = await context.newPage();
  let release;
  const gate = new Promise((ok) => { release = ok; });
  await p.route((u) => u.hostname !== '127.0.0.1', (r) => r.abort());
  if (hold) await p.route(hold, async (r) => { await gate; await r.continue().catch(() => { /* the page is closed */ }); });
  // document.fonts.check() is true before kit/fonts.css (no such letter is declared) and once its files are there. Only a
  // paint in the instant between the two saw it false and measured the names again, by luck: here no paint falls there.
  if (css) await p.addInitScript(() => { document.fonts.check = () => true; });
  if (css) await p.addInitScript((text) => addEventListener('DOMContentLoaded', () => document.head.append(Object.assign(document.createElement('style'), { id: 'before-the-font', textContent: text }))), css);
  await p.goto(base + view, { waitUntil: 'commit' });
  await p.waitForFunction(() => window.BE?.lineaMarcas && document.querySelector('#linea-filas .m'), null, { timeout: 60000 });
  await frames(p);
  return { p, release, close: async () => { release(); await context.close(); } };
}
/** Every lane on the page: its name, how tall the name is and how tall the lane is. The months have a row for each name. */
const lanes = (p) => p.evaluate(() => [...document.querySelectorAll('#linea-filas .carril:not([hidden]):not(.carril--meses)')].map((e) => {
  const label = e.querySelector('.be-lane-label');
  return { id: e.dataset.carril, name: label.querySelector('.carril-nombre, span').textContent, label: label.offsetHeight, lane: e.offsetHeight };
}));
async function fits(p, when) {
  const all = await lanes(p);
  assert.ok(all.length > 3, `${when}: only ${all.length} lanes`);
  assert.deepEqual(all.filter((x) => x.label > x.lane), [], `${when}: a name is taller than its lane and covers the next one`);
  return all;
}

before(async () => {
  tmp = fixtureData(ROOT);
  server = await serve(SITE, tmp);
  base = `http://127.0.0.1:${server.address().port}/index.html`;
  const chromium = await loadChromium();
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined });
});
after(async () => {
  await browser?.close();
  server?.close();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

test('a name that takes one more line when the letter of the site arrives gets a taller lane', async () => {
  // The system letter until then is another one on each machine: made narrower here, so the name has fewer lines on all.
  const { p, release, close } = await open(VIEW, { hold: /kit\/fonts\.css|\.woff2/, css: '.carril-rotulo { letter-spacing: -.06em; }' });
  try {
    const first = (await fits(p, 'before the letter')).find((x) => x.name === LANE);
    await p.evaluate(() => document.querySelector('#before-the-font').remove());
    release();
    await fonts(p);
    await frames(p);
    const then = (await lanes(p)).find((x) => x.name === LANE);
    assert.ok(then.label > first.label, `«${LANE}» takes more lines with the letter (${first.label} -> ${then.label} px)`);
    await fits(p, 'after the letter');
  } finally { await close(); }
});

test('a pinned person who gets a second line when the detail arrives gets a taller lane', async () => {
  const { p, release, close } = await open(`${VIEW}&carriles=${NAMESAKES.join(',')}`, { hold: /data\.detail\.json/ });
  try {
    await fonts(p);
    await frames(p);
    const first = await fits(p, 'before the detail');
    release();
    await p.waitForFunction((ids) => ids.every((id) => document.querySelector(`.carril[data-carril="${id}"] .carril-nombre small`)), NAMESAKES, { timeout: 60000 });
    await frames(p);
    const then = await lanes(p), of = (list, id) => list.find((x) => x.id === id);
    for (const id of NAMESAKES) assert.ok(of(then, id).label > of(first, id).label, `${id} takes more lines with the detail (${of(first, id).label} -> ${of(then, id).label} px)`);
    await fits(p, 'after the detail');
  } finally { await close(); }
});

test('the names fit after the window, the text size or a separator changes', async () => {
  const { p, close } = await open(VIEW);
  try {
    await fonts(p);
    await frames(p);
    await fits(p, 'at the start');
    for (const [width, height] of [[1440, 640], [1000, 640], [761, 900], [1440, 900]]) {
      await p.setViewportSize({ width, height });
      await frames(p);
      await fits(p, `at ${width} x ${height}`);
    }
    for (const on of [true, false]) {
      await p.evaluate((x) => document.documentElement.classList.toggle('be-letra-grande', x), on);
      await frames(p);
      await fits(p, `large text ${on ? 'on' : 'off'}`);
    }
    for (const [sep, dx, dy] of [['#sep-panel', -150, 0], ['#sep-panel', 100, 0], ['#sep-linea', 0, 120], ['#sep-linea', 0, -200]]) {
      const box = () => p.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, sep);
      const [x, y] = await box();
      await p.mouse.move(x, y);
      await p.mouse.down();
      await p.mouse.move(x + dx, y + dy, { steps: 4 });
      await p.mouse.up();
      await frames(p);
      const [x1, y1] = await box();
      assert.ok(Math.abs(x1 - x) + Math.abs(y1 - y) > 20, `${sep} moved`);
      await fits(p, `${sep} dragged by ${dx || dy} px`);
    }
  } finally { await close(); }
});
