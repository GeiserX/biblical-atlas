// The timeline strip in a real headless browser: every mark in view shows its whole name, never covered and never cut;
// clicking a mark selects it and puts the cursor at the pointed moment without moving the scale, the view or the lanes
// (a mark with no date in view brings the view to it and leaves the cursor), and clicking the selected mark again
// releases it;
// no label says «cálculo»; dragging moves time, the ruler moves the cursor, the wheel over it zooms at the pointer and
// the lanes scroll with the wheel or a vertical drag; person lanes
// follow the same rule; selecting a period does not reframe the view; the map follows the cursor.
//
// It walks six scales around three dates (50 e.c., the last Passover in 33 e.c., 1513 a.e.c.) at 1440x900 with a mouse
// and at 430x900 with touch, and prints what it measured.
//
// Run from the repository root, one browser at a time:
//   node --test --test-concurrency=1 tests/site/timeline-marks.test.mjs
// Needs BE_DATA_FILE or python3 with requirements.txt and playwright-core with a
// Chromium: either importable, or PLAYWRIGHT_MODULE_DIR=<a node_modules directory that holds it>. CHROME_PATH picks
// another Chromium binary. BE_ROOT=<a checkout> tests that checkout's data and site instead of this one (the control:
// on a checkout from before this timeline, the click and period tests fail).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import { fixtureData } from './fixture-data.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.env.BE_ROOT ? path.resolve(process.env.BE_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DESKTOP = { name: '1440', viewport: { width: 1440, height: 900 } };
const PHONE = { name: '430', viewport: { width: 430, height: 900 }, isMobile: true, hasTouch: true };
const SCALES = [4125, 400, 40, 8, 1.5, 0.12];
// The time budgets of the speed test were set on a Mac mini. On a slower machine BE_TIME_SCALE_PINTADO=<n> multiplies the
// budget of drawing the lanes and BE_TIME_SCALE_ARRASTRE=<n> the one of a drag frame; BE_TIME_SCALE=<n> is the default
// of both. They are apart because a slower machine is not slower by the same factor in both: GitHub runners (4 shared
// cores, no GPU) took up to 82.5 ms to draw the lanes at milenios, about 1.7 times the budget, and up to 45.2 ms per drag
// frame at 430, about 2.8 times.
const TIME_SCALE = Number(process.env.BE_TIME_SCALE) || 1;
const SCALE_PAINT = Number(process.env.BE_TIME_SCALE_PINTADO) || TIME_SCALE;
const SCALE_DRAG = Number(process.env.BE_TIME_SCALE_ARRASTRE) || TIME_SCALE;
const DAY = 1 / 365.2425;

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
const errors = [], failed = [], external = [];
const report = [];
const note = (s) => { report.push(s); console.log(s); };
async function open(screen, hash = 't=50.5&v=8') {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...screen });
  const p = await context.newPage();
  p.on('pageerror', (e) => errors.push(`${screen.name} pageerror: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/GPU stall|GL Driver Message|ReadPixels/.test(m.text())) errors.push(`${screen.name} console: ${m.text()}`); });
  p.on('requestfailed', (r) => (r.url().startsWith(base.replace(/index\.html$/, '')) ? failed : external).push(`${r.url()} ${r.failure()?.errorText}`));
  p.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(base.replace(/index\.html$/, ''))) failed.push(`${r.url()} ${r.status()}`); });
  await p.goto(`${base}#${hash}`);
  // On a phone the line starts folded, without its lanes: the date on it opens the whole of it.
  await p.waitForFunction(() => window.BE?.lineaMarcas && window.__be, null, { timeout: 25000 });
  // A checkout from before that (BE_ROOT) has no lineaAbierta and always shows it whole.
  await p.evaluate(() => { if (matchMedia('(max-width: 760px)').matches && window.BE.lineaAbierta?.() === false) document.querySelector('#linea-fecha').click(); });
  await p.waitForFunction(() => window.BE?.lineaMarcas && document.querySelector('#linea-filas .m'), null, { timeout: 25000 });
  await frames(p);
  return p;
}
const frames = (p, n = 3) => p.evaluate((k) => new Promise((r) => { const go = (i) => (i ? requestAnimationFrame(() => go(i - 1)) : r()); go(k); }), n);

/** Puts the cursor at t and the view around it (the cursor at 40 %), scrolled to the top, as «Ir a» does. */
async function goTo(p, t, span) {
  await p.evaluate(([t, s]) => {
    const BE = window.BE;
    BE.limpiarSeleccion();
    BE.setT(t);
    const v0 = Math.max(BE.T_MIN, Math.min(BE.T_MAX - s, t - 0.4 * s));
    BE.E.vista = [v0, v0 + s];
    BE.sucio.linea = true; BE.programar();
    document.querySelector('#linea-cuerpo').scrollTop = 0;
  }, [t, span]);
  await frames(p);
}
const state = (p) => p.evaluate(() => ({ t: window.BE.E.t, vista: [...window.BE.E.vista], sel: window.BE.selTexto(window.BE.E.sel), scroll: document.querySelector('#linea-cuerpo').scrollTop }));

/** Is the row of this mark between the ruler and the bottom of the lanes? A mark with the focus stays in the page out of sight. */
const inSight = (p, id) => p.evaluate((id) => {
  const b = document.querySelector(`#linea-filas .m[data-id="${CSS.escape(id)}"]`)?.getBoundingClientRect(), c = document.querySelector('#linea-cuerpo').getBoundingClientRect();
  return !!b && b.top >= c.top + document.querySelector('.linea-cabeza').offsetHeight - 1 && b.bottom <= c.bottom + 1;
}, id);

/** Walks the lanes from top to bottom and checks every mark that the page draws: its whole label, inside the track,
    covering no other mark of its row. Returns what it saw and what was wrong. It walks to the very bottom however tall the
    lanes are (on a phone at milenios they pass 80 000 px, and they grow with every book), and a walk that stops short is
    a problem: marks below where it stopped would read as not drawn. */
function walkLanes(p) {
  return p.evaluate(async () => {
    const cuerpo = document.querySelector('#linea-cuerpo');
    const raf = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const seen = new Map(), problems = [], overLong = new Set();
    const row = parseFloat(getComputedStyle(document.querySelector('#linea-filas')).getPropertyValue('--fila')) || 22;
    // The height is read again at every step: a late repaint (the fonts arriving) can make the lanes taller mid-walk.
    const step = Math.max(120, cuerpo.clientHeight);
    let bottom = false;
    for (let y = 0, guard = 0; guard < Math.ceil(cuerpo.scrollHeight / step) + 2; guard++, y += step) {
      cuerpo.scrollTop = y;
      await raf();
      for (const lane of document.querySelectorAll('#linea-filas .carril:not([hidden])')) {
        const pista = lane.querySelector('.carril-pista'), pr = pista.getBoundingClientRect();
        const marks = [...pista.querySelectorAll(':scope > .m')].map((b) => ({ b, r: b.getBoundingClientRect(), l: b.querySelector('.m-nombre .t').getBoundingClientRect(), id: b.dataset.id, text: b.querySelector('.m-nombre .t').textContent }));
        for (const m of marks) {
          seen.set(m.id, m.text);
          if (m.l.left < pr.left - 2.5 || m.l.right > pr.right + 2.5) problems.push(`${lane.dataset.carril}: «${m.text}» is cut by the track edge (${Math.round(m.l.left - pr.left)}..${Math.round(m.l.right - pr.left)} of ${Math.round(pr.width)})`);
          const dot = m.b.querySelector('.m-punto')?.getBoundingClientRect();
          // A name never covers its own dot. The one case left: on a phone, a name so long that three lines of half the
          // track do not hold it has no side of its dot where it fits whole; it is counted, not hidden.
          if (dot && dot.width && Math.min(m.l.right, dot.right) - Math.max(m.l.left, dot.left) > 1 && Math.min(m.l.bottom, dot.bottom) - Math.max(m.l.top, dot.top) > 1) {
            if (m.l.width - 4 > (pr.width - 24) / 2) overLong.add(m.id); else problems.push(`${lane.dataset.carril}: «${m.text}» covers its own dot`);
          }
          if (m.l.height > row + 1) problems.push(`${lane.dataset.carril}: «${m.text}» is taller (${m.l.height}) than its row (${row})`);
          for (const o of marks) {
            if (o === m || Math.abs(o.r.top - m.r.top) > 1) continue;
            const over = Math.min(m.l.right, o.r.right) - Math.max(m.l.left, o.r.left);
            if (over > 2.5 && (m.l.right <= m.r.right + 3)) problems.push(`${lane.dataset.carril}: «${m.text}» covers «${o.text}» by ${over.toFixed(1)} px`);
          }
        }
      }
      if (y + cuerpo.clientHeight >= cuerpo.scrollHeight) { bottom = true; break; }
    }
    if (!bottom) problems.push(`the walk stopped at ${cuerpo.scrollTop + cuerpo.clientHeight} px of ${cuerpo.scrollHeight}`);
    const height = cuerpo.scrollHeight;
    cuerpo.scrollTop = 0;
    await raf();
    return { seen: [...seen], problems, overLong: overLong.size, height };
  });
}
/** The label of the lane «Viajes de Pablo»: its name whole, in as many lines as it needs, inside the label, and the label
    inside its lane. Height is measured on boxes: with line height 1 the font's ascent and descent pass the line box
    (scrollHeight 32 for two lines of 30 px with «Letra grande») without any letter being cut. */
async function viajesWhole(p, name, pinned = false) {
  const label = await p.evaluate(() => {
    const l = [...document.querySelectorAll('.carril-rotulo .be-lane-label')].find((x) => x.textContent.trim() === 'Viajes de Pablo');
    const s = l?.querySelector('span');
    if (!s) return null;
    const a = l.getBoundingClientRect(), b = s.getBoundingClientRect(), c = l.closest('.carril').getBoundingClientRect(), lh = parseFloat(getComputedStyle(s).lineHeight);
    return { pinned: !!l.querySelector('.carril-pin.on'), lines: Math.round(b.height / lh), label: Math.round(a.height), cutX: s.scrollWidth > s.clientWidth + 0.5, cutY: l.scrollHeight > l.clientHeight + 1 || b.top < a.top - 0.5 || b.bottom > a.bottom + 0.5 || a.top < c.top - 0.5 || a.bottom > c.bottom + 0.5 };
  });
  note(`${name} «Viajes de Pablo»: ${label ? `${label.lines} line(s) in ${label.label} px${label.pinned ? ', pinned' : ''}${label.cutX || label.cutY ? ', cut' : ', whole'}` : 'no label'}`);
  assert.ok(label && !label.cutX && !label.cutY && label.pinned === pinned, JSON.stringify(label));
}
/** The last moment of a mark a click can put the cursor at (FIL.clickTarget): never its end. */
const hiOf = (it) => (it.t1 > it.t0 ? it.t1 - Math.min((it.t1 - it.t0) / 2, DAY / 24) : it.t1);
/** What the timeline says it draws (BE.lineaMarcas) and what a mark in view is, measured from the data alone. */
function hookView(p) {
  return p.evaluate(() => {
    const BE = window.BE, [v0, v1] = BE.E.vista, w = document.querySelector('#pista').clientWidth, ppy = w / (v1 - v0);
    const all = BE.lineaMarcas();
    const lanes = BE.lineaCarriles();
    const missing = [];
    for (const it of all) {
      if (it.visible) continue;
      // A moment whose dot is in view, a bar wholly inside the view however short, or a bar with at least 24 px in view is
      // a mark in view: it must be drawn.
      const inView = it.shape === 'moment' ? it.anchor >= v0 + 6 / ppy && it.anchor <= v1 - 6 / ppy : (it.t0 >= v0 && it.t1 <= v1) || (Math.min(it.t1, v1) - Math.max(it.t0, v0)) * ppy >= 24;
      if (inView) missing.push(`${it.lane}: ${it.name}`);
    }
    return { visible: all.filter((x) => x.visible), missing, lanes, vac: document.querySelector('#linea-vacios').textContent };
  });
}

before(async () => {
  tmp = fixtureData(ROOT);
  server = await serve(path.join(ROOT, 'site'), tmp);
  base = `http://127.0.0.1:${server.address().port}/index.html`;
  const chromium = await loadChromium();
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
});
after(async () => {
  await browser?.close();
  server?.close();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\nSUMMARY\n${report.join('\n')}\nconsole/page errors: ${errors.length}; failed same-origin requests: ${failed.length}; failed external requests: ${external.length}`);
  assert.deepEqual(errors, []);
  assert.deepEqual(failed, []);
  assert.deepEqual(external, []);
});

/** The dates of the walk: 50 e.c., the middle of the window of the last Passover (33 e.c.), 1513 a.e.c. */
async function dates(p) {
  const pascua = await p.evaluate(() => { const e = window.BE.D.eventos.find((x) => x.id === 'ultima-pascua'); const v = e && window.BE.ventanaEvento(e); return v ? (v[0] + v[1]) / 2 : 33.25; });
  return [['50 e.c.', 50.5], ['33 e.c.', pascua], ['1513 a.e.c.', -1512.5]];
}

test('430: touching a name whose dates are out of view brings the view and its row to it', async () => {
  // Its row changes with the dates in view: down to twenty rows away, on a list that shows six.
  const p = await open({ viewport: { width: 430, height: 932 }, isMobile: true, hasTouch: true });
  const start = async () => {
    await goTo(p, 50.5, 40);
    await p.evaluate(() => { const BE = window.BE; BE.E.vista = [34.5, 74.5]; BE.sucio.linea = true; BE.programar(); });
    await frames(p);
  };
  await start();
  const outside = await p.evaluate(() => window.BE.lineaMarcas().filter((x) => x.visible && !x.secular && x.t1 <= 34.5 && x.x + x.w > 20).slice(0, 3));
  assert.ok(outside.length > 0, 'no name stands at the edge with its dates out of view: this test proves nothing');
  const lost = [];
  for (const it of outside) {
    await start();
    await p.evaluate((top) => { document.querySelector('#linea-cuerpo').scrollTop = Math.max(0, top - 30); }, it.top);
    await frames(p);
    const at = await p.evaluate((id) => { const r = document.querySelector(`#linea-filas .m[data-id="${CSS.escape(id)}"] .m-nombre .t`).getBoundingClientRect(); return { x: Math.max(r.left, 1) + 8, y: (r.top + r.bottom) / 2 }; }, it.id);
    await p.touchscreen.tap(at.x, at.y);
    await p.waitForFunction((sel) => window.BE.selTexto(window.BE.E.sel) === sel && !window.BE.sucio.linea, it.sel);
    await frames(p);
    if (!await inSight(p, it.id)) lost.push(it.name);
  }
  await p.context().close();
  assert.deepEqual(lost, [], 'the row stayed out of sight');
});

for (const screen of [DESKTOP, PHONE]) {
  test(`${screen.name}: every mark in view has its whole name, uncovered and uncut; no label says «cálculo»`, async () => {
    const p = await open(screen);
    const all = [];
    for (const [dname, t] of await dates(p)) for (const s of SCALES) {
      await goTo(p, t, s);
      const h = await hookView(p);
      const walk = await walkLanes(p);
      const seen = new Map(walk.seen);
      const notDrawn = h.visible.filter((x) => !seen.has(x.id)).map((x) => `${x.lane}: ${x.name}`);
      const wrongText = h.visible.filter((x) => seen.has(x.id) && seen.get(x.id) !== x.label).map((x) => `«${seen.get(x.id)}» should be «${x.label}»`);
      const calc = [...seen.values()].filter((x) => /c[aá]lculo/i.test(x));
      const approx = h.visible.filter((x) => x.cert === 'approx');
      const approxOk = approx.filter((x) => seen.get(x.id)?.endsWith(' aprox.')).length;
      const plainWithTag = h.visible.filter((x) => (x.cert === 'exact' || x.cert === 'computed') && / aprox\.$|¿\?$/.test(seen.get(x.id) || '')).length;
      note(`${screen.name} ${dname} span ${s}: ${h.visible.length} marks in view, ${seen.size} drawn, ${h.missing.length} missing, ${notDrawn.length} not drawn, ${walk.problems.length} overlap/cut, ${walk.overLong} over-long names beside their dot, ${calc.length} «cálculo», ${approxOk}/${approx.length} «aprox.», lanes ${h.lanes.filter((l) => l.alto).length} shown, ${walk.height} px walked`);
      all.push(...h.missing.map((x) => `${dname} ${s}: missing ${x}`), ...notDrawn.map((x) => `${dname} ${s}: not drawn ${x}`), ...walk.problems.map((x) => `${dname} ${s}: ${x}`),
        ...wrongText.map((x) => `${dname} ${s}: ${x}`), ...calc.map((x) => `${dname} ${s}: says cálculo: ${x}`));
      if (approxOk !== approx.length) all.push(`${dname} ${s}: ${approx.length - approxOk} approximate marks lack «aprox.»`);
      if (plainWithTag) all.push(`${dname} ${s}: ${plainWithTag} exact or calculated marks carry a word`);
      assert.ok(h.visible.length > 0 || s < 1, `${dname} ${s}: nothing in view`);
    }
    await p.context().close();
    assert.deepEqual(all.slice(0, 40), []);
  });

  test(`${screen.name}: clicking a mark keeps the scale, the view and the lanes, and puts the cursor at the pointed moment; with no date in view it brings the view`, async () => {
    const p = await open(screen);
    const bad = [];
    let clicks = 0;
    for (const [dname, t] of await dates(p)) for (const s of SCALES) {
      await goTo(p, t, s);
      const vis = (await hookView(p)).visible.filter((x) => !x.secular && x.x + x.w > 0 && x.x < 5000).sort((a, b) => a.top - b.top || a.x - b.x);
      const sample = vis.length <= 20 ? vis : Array.from({ length: 20 }, (_, i) => vis[Math.floor((i * vis.length) / 20)]);
      // A mark whose dates all lie outside the view can still show its name at the edge, its dot just off screen. A click
      // on it selects it, brings the view to it as the «← nombre» button does and leaves the cursor where it was
      // (FIL.clickTarget: no date of it in view). The sample reaches such a mark only when the font packs the rows one way
      // (Linux, not a Mac), so these are always clicked, on the name, each from the view of this date and scale.
      const { vista } = await state(p);
      const isOut = (it, v) => Math.max(it.t0, v[0]) > Math.min(hiOf(it), v[1]);
      const outside = vis.filter((it) => isOut(it, vista));
      const pick = [...sample.filter((it) => !isOut(it, vista)).map((it, i) => [it, i % 2 === 1, false]), ...outside.slice(0, 3).map((it) => [it, true, true])];
      for (const [it, onLabel, out] of pick) {
        if (out) await goTo(p, t, s);
        // Bring its row into view first (the test scrolls; the click must not).
        const target = await p.evaluate(([id, top, onLabel]) => {
          const cuerpo = document.querySelector('#linea-cuerpo');
          const head = document.querySelector('.linea-cabeza').offsetHeight;
          // The rows of the months stay under the ruler, over the others.
          const months = [...document.querySelectorAll('#linea-filas .carril')].filter((c) => getComputedStyle(c).position === 'sticky').reduce((h, c) => h + c.offsetHeight, 0);
          if (top < cuerpo.scrollTop + months || top + 44 > cuerpo.scrollTop + cuerpo.clientHeight - head) cuerpo.scrollTop = Math.max(0, top - 30 - months);
          return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => {
            const b = document.querySelector(`#linea-filas .m[data-id="${CSS.escape(id)}"]`);
            if (!b) return r(null);
            const pr = b.closest('.carril-pista').getBoundingClientRect();
            const part = onLabel ? b.querySelector('.m-nombre .t') : (b.querySelector('.m-punto') || b.querySelector('.m-barra'));
            const r0 = part.getBoundingClientRect();
            const x0 = Math.max(r0.left, pr.left + 1), x1 = Math.min(r0.right, pr.right - 1);
            const cx = x1 > x0 ? (x0 + x1) / 2 : (b.getBoundingClientRect().left + b.getBoundingClientRect().right) / 2;
            const rect = b.getBoundingClientRect();
            r({ x: cx, y: (r0.top + r0.bottom) / 2, rect: [rect.left, rect.top, rect.width], pista: [pr.left, pr.width] });
          })));
        }, [it.id, it.top, onLabel]);
        if (!target) { bad.push(`${dname} ${s}: «${it.name}» has no button after scrolling to it`); continue; }
        const before = await state(p);
        if (screen.hasTouch) await p.touchscreen.tap(target.x, target.y); else await p.mouse.click(target.x, target.y);
        await frames(p);
        const after = await state(p);
        const rect = await p.evaluate((id) => { const b = document.querySelector(`#linea-filas .m[data-id="${CSS.escape(id)}"]`); if (!b) return null; const r = b.getBoundingClientRect(); return [r.left, r.top, r.width]; }, it.id);
        clicks++;
        const span = before.vista[1] - before.vista[0];
        // The view: where it was; for a mark with no date in view, moved just enough to show it whole, or its start if it
        // does not fit, a twentieth of the span from the edge, at the same scale (irASel in site/js/linea.js).
        let want0 = before.vista[0];
        if (out) {
          const m = span * 0.05, [tMin, tMax] = await p.evaluate(() => [window.BE.T_MIN, window.BE.T_MAX]);
          want0 = it.t0 >= before.vista[1] && it.t1 - it.t0 <= span - 2 * m ? it.t1 + m - span : it.t0 - m;
          want0 = Math.max(tMin, Math.min(tMax - span, want0));
        }
        if (Math.abs(after.vista[0] - want0) > 1e-9 || Math.abs(after.vista[1] - after.vista[0] - span) > 1e-9) bad.push(`${dname} ${s}: «${it.name}» moved the view ${before.vista.map((x) => x.toFixed(3))} → ${after.vista.map((x) => x.toFixed(3))}, expected it to start at ${want0.toFixed(3)}`);
        if (out && isOut(it, after.vista)) bad.push(`${dname} ${s}: «${it.name}» still has no date in view after the click`);
        if (!out && Math.abs(after.scroll - before.scroll) > 0.5) bad.push(`${dname} ${s}: «${it.name}» scrolled the lanes ${before.scroll} → ${after.scroll}`);
        if (!out && (!rect || rect.some((v, k) => Math.abs(v - target.rect[k]) > 1))) bad.push(`${dname} ${s}: «${it.name}» moved on screen ${JSON.stringify(target.rect)} → ${JSON.stringify(rect)}`);
        if (out && !await inSight(p, it.id)) bad.push(`${dname} ${s}: «${it.name}» is not in sight after the view came to it`);
        if (after.sel !== it.sel) bad.push(`${dname} ${s}: «${it.name}» selected ${after.sel || 'nothing'}`);
        // The cursor: the pointed time, clamped into the visible part of [start, end), never at the end; with no part in
        // view, where it was. A pointer lands on whole pixels, so the check allows one and a half pixels of time.
        const tp = before.vista[0] + ((target.x - target.pista[0]) / target.pista[1]) * span;
        const lo = Math.max(it.t0, before.vista[0]), hi = Math.min(hiOf(it), before.vista[1]);
        const want = lo > hi ? before.t : Math.max(lo, Math.min(hi, tp));
        if (Math.abs(after.t - want) > (span / target.pista[1]) * 1.5 + 1e-7) bad.push(`${dname} ${s}: «${it.name}» put the cursor at ${after.t.toFixed(5)}, pointed ${tp.toFixed(5)}, expected ${want.toFixed(5)} in [${it.t0.toFixed(5)}, ${it.t1.toFixed(5)})`);
      }
      note(`${screen.name} ${dname} span ${s}: ${pick.length} marks clicked${outside.length ? `, ${Math.min(3, outside.length)} of them with no date in view (${outside.length} drawn)` : ''}`);
    }
    note(`${screen.name}: ${clicks} clicks, ${bad.length} problems`);
    await p.context().close();
    assert.ok(clicks >= 200, `only ${clicks} clicks`);
    assert.deepEqual(bad.slice(0, 30), []);
  });
}

test('1440: with a person selected, a click on another of their stays moves the cursor there; a second click on the same stay releases the person', async () => {
  // Áquila selected by the address, so no mark was clicked yet. His lane goes away when he is released: the click that
  // releases him must not select him again on its way up the page. Two stays with a mark of their own, «Roma» and «Éfeso».
  const p = await open(DESKTOP, 't=50.7415&v=100&sel=persona:aquila');
  const own = (await hookView(p)).visible.filter((x) => x.sel === 'persona:aquila' && !/ · \d+$/.test(x.name) && x.x > 0 && x.x + x.w < 1200);
  assert.ok(own.length >= 2, `only ${own.length} stays of Áquila in view`);
  const [A, B] = own;
  const clickOn = async (m) => {
    await p.evaluate((id) => { const c = document.querySelector('#linea-cuerpo'); const x = window.BE.lineaMarcas().find((q) => q.id === id); c.scrollTop = Math.max(0, x.top - 120); }, m.id);
    await frames(p);
    const [x, y] = await p.evaluate((id) => { const r = document.querySelector(`#linea-filas .m[data-id="${CSS.escape(id)}"] .m-nombre .t`).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, m.id);
    await p.mouse.click(x, y); await frames(p);
    return state(p);
  };
  const a = await clickOn(A);
  assert.equal(a.sel, 'persona:aquila', 'a click on stay A keeps the person');
  assert.ok(a.t >= A.t0 - 1e-9 && a.t <= A.t1 + 1e-9, 'the cursor is inside stay A');
  const b = await clickOn(B);
  assert.equal(b.sel, 'persona:aquila', 'a click on stay B keeps the person');
  assert.ok(b.t >= B.t0 - 1e-9 && b.t <= B.t1 + 1e-9, 'the cursor is inside stay B');
  const again = await clickOn(B);
  assert.equal(again.sel, '', 'a second click on stay B releases the person');
  assert.equal(again.t, b.t, 'releasing does not move the cursor');
  await p.context().close();
});

test('1440: a second click on the selected mark releases it, Esc releases it, an empty click releases it; the keyboard walks the strip', async () => {
  const p = await open(DESKTOP, 't=50.5&v=8');
  const it = (await hookView(p)).visible.filter((x) => !x.secular && x.top < 250 && x.x > 0 && x.x + x.w < 1200).sort((a, b) => a.top - b.top)[0];
  const box = async () => p.evaluate((id) => { const r = document.querySelector(`#linea-filas .m[data-id="${CSS.escape(id)}"] .m-nombre .t`).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, it.id);
  let [x, y] = await box();
  await p.mouse.click(x, y); await frames(p);
  const first = await state(p);
  assert.equal(first.sel, it.sel, 'the first click selects');
  // A second click on the selected mark lets it go, as on the map, and moves neither the cursor nor the view.
  await p.mouse.click(x, y); await frames(p);
  const second = await state(p);
  assert.equal(second.sel, '', 'a second click releases the selection');
  assert.equal(second.t, first.t); assert.deepEqual(second.vista, first.vista);
  await p.mouse.click(x, y); await frames(p);
  assert.equal((await state(p)).sel, it.sel, 'a third click selects it again');
  const before = await state(p);
  await p.keyboard.press('Escape'); await frames(p);
  const esc = await state(p);
  assert.equal(esc.sel, '', 'Esc releases');
  assert.equal(esc.t, before.t); assert.deepEqual(esc.vista, before.vista);
  // An empty click with a selection only releases it.
  await p.mouse.click(x, y); await frames(p);
  const empty = await p.evaluate(() => { const pr = document.querySelector('#linea-filas .carril:not([hidden]) .carril-pista').getBoundingClientRect(); return [pr.left + 3, pr.bottom - 2]; });
  const withSel = await state(p);
  await p.mouse.click(empty[0], empty[1]); await frames(p);
  const released = await state(p);
  assert.equal(released.sel, ''); assert.equal(released.t, withSel.t, 'the empty click only released the selection');
  // One tab stop, arrows move the focus and nothing else, Enter selects at the nearest point.
  assert.equal(await p.evaluate(() => document.querySelectorAll('#linea-filas .m[tabindex="0"]').length), 1);
  await p.evaluate(() => document.querySelector('#linea-filas .m[tabindex="0"]').focus());
  const k0 = await state(p);
  for (const key of ['ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'End', 'Home']) await p.keyboard.press(key);
  await frames(p);
  const k1 = await state(p);
  const focused = await p.evaluate(() => document.activeElement?.matches('#linea-filas .m') ? document.activeElement.dataset.id : null);
  assert.ok(focused, 'the focus stays on a mark');
  assert.equal(k1.t, k0.t); assert.deepEqual(k1.vista, k0.vista);
  await p.keyboard.press('Enter'); await frames(p);
  const k2 = await state(p);
  const f = (await hookView(p)).visible.find((m) => m.id === focused);
  assert.equal(k2.sel, f.sel);
  assert.ok(k2.t >= Math.max(f.t0, k2.vista[0]) - 1e-9 && k2.t <= Math.min(f.t1, k2.vista[1]) + 1e-9, 'Enter puts the cursor inside the mark');
  assert.deepEqual(k2.vista, k1.vista);
  await p.keyboard.press('Enter'); await frames(p);
  assert.equal((await state(p)).sel, '', 'Enter on the selected mark releases it');
  const ring = await p.evaluate(() => { const s = getComputedStyle(document.activeElement); return `${s.outlineStyle} ${s.outlineWidth}`; });
  note(`1440 keyboard: focus ring ${ring}`);
  await p.context().close();
});

/** Scrolls the lanes to the mark called `name` and clicks or taps its name, as a person would. */
async function pressMark(p, screen, name) {
  const id = await p.evaluate((n) => { const m = window.BE.lineaMarcas().find((q) => q.name === n); const c = document.querySelector('#linea-cuerpo'); c.scrollTop = Math.max(0, m.top - 60); return m.id; }, name);
  await frames(p);
  const [x, y] = await p.evaluate((i) => { const r = document.querySelector(`#linea-filas .m[data-id="${CSS.escape(i)}"] .m-nombre .t`).getBoundingClientRect(); return [r.left + Math.min(r.width / 2, 20), r.top + r.height / 2]; }, id);
  if (screen.hasTouch) await p.touchscreen.tap(x, y); else await p.mouse.click(x, y);
  await frames(p);
  return { id, ...(await state(p)) };
}

test('after Back reselects a mark, the first click or tap on it releases it, on the computer and on the phone', async () => {
  // docs/ideas/atras-adelante-flecos.md, question 4: each entry remembers the mark pressed in it, and Back gives it back
  // to the strip. Before, Back counted as a selection from elsewhere: the first click only moved the cursor, or nothing.
  for (const [screen, first, second, back] of [[DESKTOP, 'Galión, procónsul de Acaya', 'Segundo viaje misional', '#atras'],
    [PHONE, 'La congregación cristiana', 'Roma, sexta potencia mundial', '#hoja-atras']]) {
    const p = await open(screen, 't=50.5&v=8');
    const press = (name) => pressMark(p, screen, name);
    const a = await press(first);
    assert.notEqual(a.sel, '', `${screen.name}: «${first}» was not selected`);
    const b = await press(second);
    assert.notEqual(b.sel, a.sel, `${screen.name}: «${second}» was not selected`);
    await p.locator(back).click();
    await frames(p, 6);
    const back1 = await state(p);
    assert.equal(back1.sel, a.sel, `${screen.name}: Back did not bring «${first}» back`);
    assert.ok(Math.abs(back1.t - a.t) < 1e-4, `${screen.name}: Back did not bring the cursor back (${back1.t}, was ${a.t})`);   // the address keeps 4 decimals
    const released = await press(first);
    assert.equal(released.sel, '', `${screen.name}: the first click after Back on «${first}» did not release it`);
    assert.equal(released.t, back1.t, `${screen.name}: releasing moved the cursor`);
    await p.context().close();
  }
});

test('after Back, a journey bar pressed in a traveller\'s lane comes back in that lane, pressed, and the first click releases it', async () => {
  // The bar of a journey of Jesús lives only in his lane, which stays while one of its marks is selected. A selection
  // from elsewhere takes the lane away; Back brings the bar back, so it brings the lane back with it.
  const p = await open(DESKTOP, 't=30.5&v=8');
  await p.keyboard.press('Shift');   // a key wakes the history: the next view gets its entry
  await p.evaluate(() => window.BE.seleccionar({ tipo: 'persona', id: 'jesus' }, { mover: false }));
  await frames(p, 6);
  const barIn = (id) => p.evaluate((i) => {
    const b = document.querySelector(`#linea-filas .carril[data-carril="jesus"]:not([hidden]) .m[data-id="${CSS.escape(i)}"]`);
    if (!b) return null;
    b.scrollIntoView({ block: 'center' });
    const r = b.querySelector('.m-barra').getBoundingClientRect(), pr = b.closest('.carril-pista').getBoundingClientRect();
    const x0 = Math.max(r.left, pr.left + 2), x1 = Math.min(r.right, pr.right - 2);
    return { x: (x0 + x1) / 2, y: r.top + r.height / 2, pressed: b.getAttribute('aria-pressed') };
  }, id);
  const id = await p.evaluate(() => window.BE.lineaMarcas().find((m) => m.lane === 'jesus' && m.sel.startsWith('viaje:') && m.visible)?.id);
  assert.ok(id, 'a journey bar of Jesús in view');
  const a = await barIn(id);
  await p.mouse.click(a.x, a.y);
  await frames(p, 6);
  assert.equal((await state(p)).sel, id, `the bar «${id}» was not selected`);
  await p.waitForFunction((i) => history.state?.mark === i, id, { timeout: 3000 });
  await p.locator('#q').fill('Corinto');
  await p.waitForFunction(() => !document.querySelector('#resultados').hidden);
  await p.keyboard.press('Enter');
  await frames(p, 6);
  assert.equal(await barIn(id), null, 'the lane of Jesús is still there after selecting Corinto');
  await p.locator('#atras').click();
  await frames(p, 6);
  assert.equal((await state(p)).sel, id, 'Back did not bring the journey back');
  const b = await barIn(id);
  assert.ok(b, 'after Back the bar has no lane to be in: the lane of Jesús is gone');
  assert.equal(b.pressed, 'true', 'after Back the bar is not pressed');
  await p.mouse.click(b.x, b.y);
  await frames(p, 6);
  assert.equal((await state(p)).sel, '', 'the first click after Back on the bar did not release it');
  await p.context().close();
});

test('after a reload, or «Acerca de» and back with «Volver al mapa», the first click or tap on the pressed mark releases it', async () => {
  // The entry keeps the mark pressed in it, and the page gives it back to the strip when it loads, not only on Back.
  const marked = async (p) => { await p.waitForFunction(() => window.BE?.lineaMarcas && document.querySelector('#linea-filas .m'), null, { timeout: 25000 }); await frames(p, 6); };
  for (const [screen, name, way] of [[DESKTOP, 'Galión, procónsul de Acaya', 'reload'], [DESKTOP, 'Galión, procónsul de Acaya', 'volver'],
    [PHONE, 'La congregación cristiana', 'reload']]) {
    const p = await open(screen, 't=50.5&v=8');
    const a = await pressMark(p, screen, name);
    assert.notEqual(a.sel, '', `${screen.name}: «${name}» was not selected`);
    await p.waitForFunction((id) => history.state?.mark === id, a.id, { timeout: 3000 });
    if (way === 'reload') await p.reload();
    else {
      await Promise.all([p.waitForURL(/acerca\.html/), p.locator('#acerca').click()]);
      await Promise.all([p.waitForURL(/index\.html/), p.locator('a.be-btn[data-volver]').click()]);
    }
    await marked(p);
    const back = await state(p);
    assert.equal(back.sel, a.sel, `${screen.name}, ${way}: «${name}» is not selected after it`);
    const released = await pressMark(p, screen, name);
    assert.equal(released.sel, '', `${screen.name}, ${way}: the first click after it on «${name}» did not release it`);
    await p.context().close();
  }
});

test('1440: dragging moves time, the ruler moves the cursor, the wheel zooms at the pointer, the lanes scroll by their names or a vertical drag (Shift pans, Ctrl zooms)', async () => {
  const p = await open(DESKTOP, 't=50.5&v=40');
  await frames(p);
  const w = await p.evaluate(() => document.querySelector('#pista').clientWidth);
  const lane = await p.evaluate(() => { const r = document.querySelector('#linea-filas .carril:not([hidden]) .carril-pista').getBoundingClientRect(); return [r.left + 200, r.top + r.height / 2]; });
  const a = await state(p);
  await p.mouse.move(lane[0], lane[1]); await p.mouse.down();
  for (let i = 1; i <= 20; i++) await p.mouse.move(lane[0] + i * 20, lane[1]);
  await p.mouse.up(); await frames(p);
  const b = await state(p);
  const span = a.vista[1] - a.vista[0];
  note(`1440 drag 400 px at décadas: view moved ${(a.vista[0] - b.vista[0]).toFixed(3)} years (expected ${(400 * span / w).toFixed(3)}), span ${span} → ${b.vista[1] - b.vista[0]}, cursor ${a.t === b.t ? 'unchanged' : 'moved'}, selection ${b.sel || 'none'}`);
  assert.ok(Math.abs((a.vista[0] - b.vista[0]) - (400 * span) / w) < span * 0.01);
  assert.ok(Math.abs((b.vista[1] - b.vista[0]) - span) < 1e-9);
  assert.equal(b.t, a.t); assert.equal(b.sel, '');
  // The ruler: press and drag move the cursor; the view stays.
  const ruler = await p.evaluate(() => { const r = document.querySelector('#pista').getBoundingClientRect(); return [r.left, r.top + r.height / 2]; });
  await p.mouse.move(ruler[0] + 300, ruler[1]); await p.mouse.down(); await p.mouse.move(ruler[0] + 500, ruler[1], { steps: 5 }); await p.mouse.up(); await frames(p);
  const c = await state(p);
  const expectT = c.vista[0] + (500 / w) * (c.vista[1] - c.vista[0]);
  note(`1440 ruler: cursor at ${c.t.toFixed(3)} (expected ${expectT.toFixed(3)}), view ${c.vista[0] === b.vista[0] ? 'unchanged' : 'moved'}; aria-valuetext «${await p.getAttribute('#pista', 'aria-valuetext')}»`);
  assert.ok(Math.abs(c.t - expectT) < (c.vista[1] - c.vista[0]) / w * 2);
  assert.deepEqual(c.vista, b.vista);
  assert.equal(await p.getAttribute('#pista', 'role'), 'slider');
  // The wheel over the ruler zooms at the pointer: the moment under it stays put and the lanes do not scroll.
  const x0 = await p.evaluate(() => document.querySelector('#pista').getBoundingClientRect().left);
  const under = (s) => s.vista[0] + ((lane[0] - x0) / w) * (s.vista[1] - s.vista[0]);
  await p.mouse.move(lane[0], ruler[1]);
  await p.mouse.wheel(0, 300); await frames(p);
  const z = await state(p);
  note(`1440 wheel over the ruler: span ${(c.vista[1] - c.vista[0]).toFixed(3)} → ${(z.vista[1] - z.vista[0]).toFixed(3)}, moment under the pointer ${under(c).toFixed(3)} → ${under(z).toFixed(3)}, scrollTop ${c.scroll} → ${z.scroll}`);
  assert.ok((z.vista[1] - z.vista[0]) > (c.vista[1] - c.vista[0]) * 1.2, 'the wheel did not zoom out');
  assert.ok(Math.abs(under(z) - under(c)) < (z.vista[1] - z.vista[0]) / w * 2, 'the moment under the pointer moved');
  assert.equal(z.scroll, c.scroll);
  // The wheel over the lane names scrolls the lanes and leaves the view; so does a vertical drag on the lanes.
  const names = await p.evaluate(() => { const r = document.querySelector('#linea-filas .carril:not([hidden]) .carril-rotulo').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  await p.mouse.move(names[0], names[1]);
  await p.mouse.wheel(0, 300); await frames(p);
  const y = await state(p);
  note(`1440 wheel over the lane names: scrollTop ${z.scroll} → ${y.scroll}, view ${y.vista[0] === z.vista[0] ? 'unchanged' : 'moved'}`);
  assert.ok(y.scroll > z.scroll); assert.deepEqual(y.vista, z.vista);
  await p.evaluate(() => { document.querySelector('#linea-cuerpo').scrollTop = 0; });
  await p.mouse.move(lane[0], lane[1] + 60); await p.mouse.down();
  for (let i = 1; i <= 10; i++) await p.mouse.move(lane[0] + 1, lane[1] + 60 - i * 10);
  await p.mouse.up(); await frames(p);
  const d = await state(p);
  note(`1440 vertical drag of 100 px: scrollTop 0 → ${d.scroll}, view ${d.vista[0] === y.vista[0] ? 'unchanged' : 'moved'}, selection ${d.sel || 'none'}`);
  assert.ok(d.scroll > 0); assert.deepEqual(d.vista, y.vista); assert.equal(d.sel, '');
  await p.keyboard.down('Shift'); await p.mouse.wheel(0, 200); await p.keyboard.up('Shift'); await frames(p);
  const e = await state(p);
  assert.notEqual(e.vista[0], d.vista[0]); assert.ok(Math.abs((e.vista[1] - e.vista[0]) - (d.vista[1] - d.vista[0])) < 1e-9);
  await p.keyboard.down('Control'); await p.mouse.wheel(0, 100); await p.keyboard.up('Control'); await frames(p);
  const f = await state(p);
  note(`1440 Shift+wheel panned ${(e.vista[0] - d.vista[0]).toFixed(3)} years; Ctrl+wheel span ${(e.vista[1] - e.vista[0]).toFixed(3)} → ${(f.vista[1] - f.vista[0]).toFixed(3)}`);
  assert.ok(Math.abs((f.vista[1] - f.vista[0]) - (e.vista[1] - e.vista[0])) > 1e-6);
  // The map follows the cursor: Pablo's marker moves when the ruler takes the cursor from 50 to 57.
  await goTo(p, 50.5, 40);
  // MapLibre and its worker come from unpkg, so the map can still be loading after the steps above: on 2026-10-13 the
  // worker took 4 s and both reads below came back null. The marker has to be on the map before it can move.
  await p.waitForFunction(() => document.querySelector('.maplibregl-marker.pablo'), null, { timeout: 30000 });
  const pablo = () => p.evaluate(() => { const m = document.querySelector('.maplibregl-marker.pablo'); return m ? `${m.style.transform}|${m.isConnected}` : null; });
  const m0 = await pablo();
  const x57 = await p.evaluate(() => { const BE = window.BE, r = document.querySelector('#pista').getBoundingClientRect(); return [r.left + ((57.3 - BE.E.vista[0]) / (BE.E.vista[1] - BE.E.vista[0])) * r.width, r.top + r.height / 2]; });
  await p.mouse.click(x57[0], x57[1]); await frames(p, 6);
  const m1 = await pablo();
  note(`1440 map: Pablo's marker ${m0 && m1 && m0 !== m1 ? 'moved' : 'did not move'} with the cursor (${(await state(p)).t.toFixed(2)})`);
  assert.ok(m0 && m1 && m0 !== m1, `${m0} → ${m1}`);
  await p.context().close();
});

test('430: a horizontal finger drag moves time, a vertical one scrolls the lanes, a tap near a mark selects it', async () => {
  const p = await open(PHONE, 't=50.5&v=8');
  const cdp = await p.context().newCDPSession(p);
  const touch = async (x0, y0, x1, y1) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
    for (let i = 1; i <= 12; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + ((x1 - x0) * i) / 12, y: y0 + ((y1 - y0) * i) / 12 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await frames(p, 4);
  };
  const r = await p.evaluate(() => { const c = document.querySelector('#linea-cuerpo').getBoundingClientRect(), pr = document.querySelector('#pista').getBoundingClientRect(); return { x: pr.left + 60, y: c.top + c.height * 0.6, w: pr.width }; });
  const a = await state(p);
  await touch(r.x, r.y, r.x + 150, r.y + 4);
  const b = await state(p);
  const span = a.vista[1] - a.vista[0];
  note(`430 finger drag 150 px: view moved ${(a.vista[0] - b.vista[0]).toFixed(3)} years (expected ${(150 * span / r.w).toFixed(3)}), cursor ${a.t === b.t ? 'unchanged' : 'moved'}`);
  assert.ok(Math.abs((a.vista[0] - b.vista[0]) - (150 * span) / r.w) < span * 0.02);
  assert.equal(b.t, a.t);
  // A vertical swipe goes through the browser's own gesture path (touch-action: pan-y lets it scroll natively). It is
  // sent as touch events, like the drag above: Input.synthesizeScrollGesture scrolled on a Mac but never on Linux (the
  // GitHub runners), whatever the start. It starts at the top of the lanes.
  const y0 = await p.evaluate(() => Math.round(document.querySelector('#linea-filas').getBoundingClientRect().top + 30));
  await touch(Math.round(r.x + 40), y0, Math.round(r.x + 40), y0 - 80);
  const c = await state(p);
  note(`430 finger up 80 px: scrollTop ${b.scroll} → ${c.scroll}, view ${c.vista[0] === b.vista[0] ? 'unchanged' : 'moved'}`);
  assert.ok(c.scroll > b.scroll); assert.deepEqual(c.vista, b.vista);
  // A tap a few pixels beside a mark of that row selects it (looked for over a few scroll positions).
  let near = null;
  for (const top of [0, 44, 88, 132, 176, 220]) {
    await p.evaluate((y) => { document.querySelector('#linea-cuerpo').scrollTop = y; }, top);
    await frames(p);
    near = await p.evaluate(() => {
    const head = document.querySelector('.linea-cabeza').getBoundingClientRect().bottom;
    for (const b of document.querySelectorAll('#linea-filas .m')) {
      const r = b.getBoundingClientRect(), pr = b.closest('.carril-pista').getBoundingClientRect(), cr = document.querySelector('#linea-cuerpo').getBoundingClientRect();
      if (r.top < head || r.bottom > cr.bottom + 0.5) continue;
      for (const x of [r.right + 8, r.left - 8]) {
        if (x < pr.left + 2 || x > pr.right - 2 || document.elementFromPoint(x, (r.top + r.bottom) / 2)?.closest('.m')) continue;
        return { x, y: (r.top + r.bottom) / 2, sel: b.dataset.sel, h: r.height, wdt: r.width };
      }
    }
    return { none: [...document.querySelectorAll('#linea-filas .m')].map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.top), Math.round(r.bottom)]; }).slice(0, 12), head };
    });
    if (near && !near.none) break;
  }
  const c2 = await state(p);
  assert.ok(near && !near.none, `a mark with free space beside it: ${JSON.stringify(near)}`);
  await p.touchscreen.tap(near.x, near.y); await frames(p);
  const d = await state(p);
  note(`430 tap 8 px beside a mark (${near.wdt}x${near.h}): selected ${d.sel === near.sel ? 'it' : d.sel || 'nothing'}, view ${d.vista[0] === c2.vista[0] ? 'unchanged' : 'moved'}`);
  assert.equal(d.sel, near.sel); assert.deepEqual(d.vista, c2.vista);
  assert.equal(await p.evaluate(() => visualViewport.scale), 1);
  await p.context().close();
});

test('person lanes follow the row rule; selecting a period does not reframe the view', async () => {
  for (const screen of [DESKTOP, PHONE]) {
    const p = await open(screen, 't=50.5&v=8');
    // A person picked from a card: its lane appears just before «Viajes de Pablo» and its marks pass the same checks.
    await p.evaluate(() => window.BE.seleccionar({ tipo: 'persona', id: 'timoteo' }, { mover: false }));
    await frames(p);
    await p.evaluate(() => { const c = document.querySelector('#panel-cuerpo [data-sel="persona:silas"]'); if (c) c.click(); else window.BE.seleccionar({ tipo: 'persona', id: 'silas' }, { mover: false }); });
    await frames(p);
    const h = await hookView(p);
    const silas = h.lanes.find((l) => l.id === 'silas');
    const walk = await walkLanes(p);
    const seen = new Map(walk.seen);
    const personMarks = h.visible.filter((x) => x.lane === 'silas');
    note(`${screen.name} person lane: silas ${silas ? `${silas.filas} rows, ${personMarks.length} marks, ${personMarks.filter((x) => seen.has(x.id)).length} drawn` : 'absent'}; ${walk.problems.filter((x) => x.startsWith('silas')).length} problems`);
    assert.ok(silas && silas.alto > 0, 'the lane of the selected person shows');
    // The fixed lane says what it shows (only Pablo's journeys); the person lane goes by the person's name, just before it.
    const ids = h.lanes.filter((l) => l.alto).map((l) => l.id);
    assert.equal(h.lanes.find((l) => l.id === 'pablo')?.nombre, 'Viajes de Pablo');
    assert.equal(silas.nombre, 'Silas');
    assert.equal(ids.indexOf('silas') + 1, ids.indexOf('pablo'), ids.join(' '));
    // Its name is whole on both screens: on the phone it goes in two lines inside the label, never cut.
    await viajesWhole(p, screen.name);
    assert.ok(personMarks.length > 0 && personMarks.every((x) => seen.has(x.id)));
    assert.deepEqual(walk.problems.filter((x) => x.startsWith('silas')), []);
    await p.context().close();
    // Pinned person lanes from the address.
    const q = await open(screen, 't=50.5&v=8&carriles=timoteo,silas');
    const lanes = (await hookView(q)).lanes;
    note(`${screen.name} carriles=timoteo,silas: top lanes ${lanes.slice(0, 2).map((l) => `${l.id}(${l.filas})`).join(', ')}`);
    assert.deepEqual(lanes.slice(0, 2).map((l) => l.id), ['timoteo', 'silas']);
    const qw = await walkLanes(q);
    assert.deepEqual(qw.problems, []);
    // Pinned from an old link: the pin takes room from the name, which then goes in two lines, still whole.
    const r = await open(screen, 't=50.5&v=8&carriles=pablo');
    assert.equal((await hookView(r)).lanes[0].id, 'pablo');
    await viajesWhole(r, `${screen.name} carriles=pablo`, true);
    // With «Letra grande» the two lines are taller than the label was: it grows to hold them, inside its lane.
    await r.evaluate(() => window.BE.ponerPreferencia('letra-grande', true));
    await frames(r, 4);
    await viajesWhole(r, `${screen.name} carriles=pablo letra grande`, true);
    await r.context().close();
    // A period chosen from outside the strip (search, a card) keeps the scale; on the strip, clicking one too.
    for (const s of [40, 0.12]) {
      await goTo(q, 50.5, s);
      const before = await state(q);
      await q.evaluate(() => { const p = window.BE.D.periodos.find((x) => x.tipo === 'potencia' && /babilon/i.test(x.id)); window.BE.seleccionar({ tipo: 'periodo', id: p.id }); });
      await frames(q);
      const after = await state(q);
      note(`${screen.name} select Babilonia from outside at span ${s}: span ${(before.vista[1] - before.vista[0]).toFixed(3)} → ${(after.vista[1] - after.vista[0]).toFixed(3)}`);
      assert.ok(Math.abs((after.vista[1] - after.vista[0]) - (before.vista[1] - before.vista[0])) < 1e-9);
    }
    await q.context().close();
  }
});

for (const screen of [DESKTOP, PHONE]) {
  test(`${screen.name}: speed at milenios and décadas, and only the marks near the panel are in the page`, async () => {
    const p = await open(screen, 't=50.5&v=4125');
    await p.evaluate(() => document.fonts.ready);
    await p.waitForFunction(() => window.__be.map?.loaded() && !window.__be.map.isMoving());
    const m = await p.evaluate(async () => {
      const BE = window.BE, raf = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const median = (xs) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
      const render = [];
      for (let i = 0; i < 9; i++) { BE.E.vista = [BE.E.vista[0] + 0.01, BE.E.vista[1] + 0.01]; const t0 = performance.now(); BE.pintarLineaFija(); render.push(performance.now() - t0); await raf(); }
      const cuerpo = document.querySelector('#linea-cuerpo'), row = parseFloat(getComputedStyle(document.querySelector('#linea-filas')).getPropertyValue('--fila'));
      const attached = document.querySelectorAll('#linea-filas .m').length;
      const budget = BE.lineaMarcas().filter((x) => x.visible && x.top + row >= cuerpo.scrollTop - cuerpo.clientHeight && x.top <= cuerpo.scrollTop + 2 * cuerpo.clientHeight).length;
      const total = BE.lineaMarcas().filter((x) => x.visible).length;
      // Keep the original synchronous drawing budgets at both scales.
      const s = 40, v0 = 50.5 - 0.4 * s;
      BE.E.vista = [v0, v0 + s]; BE.pintarLineaFija(); await raf();
      const w = document.querySelector('#pista').clientWidth, drag = [];
      for (let i = 1; i <= 20; i++) { BE.E.vista = [v0 - (i * 20 * s) / w, v0 - (i * 20 * s) / w + s]; const t0 = performance.now(); BE.pintarLineaFija(); drag.push(performance.now() - t0); await raf(); }
      // Also time the input handler, scheduled painters and layout through
      // the following browser frame, with rows held by the real drag handler.
      BE.E.vista = [v0, v0 + s]; BE.sucio.linea = true; BE.programar(); await raf();
      const track = document.querySelector('#linea-filas .carril:not([hidden]) .carril-pista');
      const pointer = (type, x) => track.dispatchEvent(new PointerEvent(type, {
        bubbles: true, pointerId: 42, pointerType: navigator.maxTouchPoints ? 'touch' : 'mouse', clientX: x,
      }));
      const frames = [];
      pointer('pointerdown', 0);
      for (let i = 1; i <= 20; i++) {
        const start = performance.now();
        pointer('pointermove', i * 20);
        // The pointer handler schedules BE's paint before this callback.
        // Flush layout here instead of waiting out another refresh interval.
        await new Promise(requestAnimationFrame);
        void cuerpo.scrollHeight;
        frames.push(performance.now() - start);
      }
      pointer('pointerup', 400);
      return { frame: median(frames), moved: BE.E.vista[0] < v0, render: median(render), drag: median(drag), attached, budget, total, height: cuerpo.scrollHeight };
    });
    note(`${screen.name} speed: milenios render median ${m.render.toFixed(1)} ms, décadas draw median ${m.drag.toFixed(1)} ms, input through next frame ${m.frame.toFixed(1)} ms; at milenios ${m.attached} buttons in the page for ${m.total} marks in view (${m.budget} within three panel heights), lanes ${m.height} px tall`);
    assert.ok(m.attached <= m.budget + 5, `${m.attached} buttons in the page, ${m.budget} expected at most`);
    assert.ok(m.render <= 50 * SCALE_PAINT, `render ${m.render} ms, budget ${50 * SCALE_PAINT}`);
    assert.ok(m.moved, 'pointer events did not move the view');
    // Allow two refresh intervals for scheduling and layout on top of the draw budget.
    assert.ok(m.frame <= 34 + 16 * SCALE_DRAG, `input through next frame ${m.frame} ms, budget ${34 + 16 * SCALE_DRAG}`);
    assert.ok(m.drag <= 16 * SCALE_DRAG, `drag frame ${m.drag} ms, budget ${16 * SCALE_DRAG}`);
    await p.context().close();
  });
}

test('1440: a selected mark out of view is named at the edge, and its button brings it back without changing the scale or the cursor', async () => {
  // The strip raised, as it opened at 900 px tall before: the letters lane is in it and the panel scrolls.
  const p = await open(DESKTOP, 't=50.5&v=8&linea=grande');
  const it = (await hookView(p)).visible.find((x) => x.lane === 'cartas');
  await p.evaluate(({ id }) => { const b = document.querySelector(`#linea-filas .m[data-id="${CSS.escape(id)}"]`); b.scrollIntoView({ block: 'center' }); }, it);
  await frames(p);
  await p.evaluate(({ id }) => document.querySelector(`#linea-filas .m[data-id="${CSS.escape(id)}"]`).click(), it);
  await frames(p);
  // Pan the view two screens later: the letter is out of the view in time.
  const a = await state(p);
  await p.evaluate(() => { const BE = window.BE, s = BE.E.vista[1] - BE.E.vista[0]; BE.E.vista = [BE.E.vista[0] + 2 * s, BE.E.vista[1] + 2 * s]; BE.sucio.linea = true; BE.programar(); });
  await frames(p);
  const btn = await p.evaluate(() => { const b = document.querySelector('#linea-ir-sel'); return b.hidden ? null : { text: b.textContent, side: b.dataset.lado }; });
  note(`1440 selected «${it.name}» out of view: button «${btn?.text}» (${btn?.side})`);
  assert.ok(btn && btn.side === 'izq' && btn.text.includes(it.name));
  const b = await state(p);
  await p.click('#linea-ir-sel'); await frames(p);
  const c = await state(p);
  assert.equal(c.t, b.t, 'the cursor stays');
  assert.ok(Math.abs((c.vista[1] - c.vista[0]) - (b.vista[1] - b.vista[0])) < 1e-9, 'the scale stays');
  assert.ok(c.vista[0] <= it.t0 && c.vista[1] >= it.t1, 'the letter is in view again');
  // Scrolled away vertically: the edge button scrolls back.
  await p.evaluate(() => { document.querySelector('#linea-cuerpo').scrollTop = 0; });
  await frames(p);
  const up = await p.evaluate(() => { const b = document.querySelector('#linea-ir-sel'); return b.hidden ? null : b.dataset.lado; });
  if (up) { await p.click('#linea-ir-sel'); await frames(p); }
  const seen = await p.evaluate(({ id }) => { const b = document.querySelector(`#linea-filas .m[data-id="${CSS.escape(id)}"]`), c = document.querySelector('#linea-cuerpo').getBoundingClientRect(); if (!b) return false; const r = b.getBoundingClientRect(); return r.top >= c.top - 1 && r.bottom <= c.bottom + 1; }, it);
  note(`1440 scrolled to the top: edge button ${up || 'not needed'}; the letter ${seen ? 'is' : 'is not'} in view after it`);
  assert.ok(seen);
  await p.context().close();
  void a;
});

test('1440 × 1100: the panel opens tall, the splitter shrinks it and the size survives a reload; at 900 px tall it opens normal', async () => {
  // A screen 1000 px tall or more opens the strip tall; a lower one, normal, so the map keeps its room.
  const context = await browser.newContext({ deviceScaleFactor: 1, viewport: { width: 1440, height: 1100 } });
  const p = await context.newPage();
  p.on('pageerror', (e) => errors.push(`panel pageerror: ${e.message}`));
  await p.goto(`${base}#t=50.5&v=8`);
  await p.waitForFunction(() => window.BE?.lineaMarcas && document.querySelector('#linea-filas .m') && window.__be.map, null, { timeout: 25000 });   // the map comes after the strip
  await frames(p);
  const h0 = await p.evaluate(() => document.querySelector('#linea').offsetHeight);
  // The map is framed once, with the tall strip already in place: it does not jump when its style and marks load.
  const centre = () => p.evaluate(() => { const c = window.__be.map.getCenter(); return [c.lng, c.lat, window.__be.map.loaded()]; });
  const c0 = await centre();
  await p.waitForFunction(() => window.__be.map.loaded() && document.querySelectorAll('.maplibregl-marker').length > 0, null, { timeout: 30000 });
  await new Promise((r) => setTimeout(r, 1500));
  const c1 = await centre();
  note(`1440 map on load: centre ${c0.slice(0, 2).map((x) => x.toFixed(3))} (loaded ${c0[2]}) → ${c1.slice(0, 2).map((x) => x.toFixed(3))}`);
  assert.ok(Math.abs(c0[0] - c1[0]) < 1e-6 && Math.abs(c0[1] - c1[1]) < 1e-6, 'the map jumped after loading');
  const sep = await p.evaluate(() => { const r = document.querySelector('#sep-linea').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  await p.mouse.move(sep[0], sep[1]); await p.mouse.down(); await p.mouse.move(sep[0], sep[1] + 200, { steps: 8 }); await p.mouse.up();
  await frames(p);
  const h1 = await p.evaluate(() => document.querySelector('#linea').offsetHeight);
  await p.reload();
  await p.waitForFunction(() => window.BE?.lineaMarcas && document.querySelector('#linea-filas .m'), null, { timeout: 25000 });
  await frames(p, 6);
  const h2 = await p.evaluate(() => document.querySelector('#linea').offsetHeight);
  note(`1440 panel: opens at ${h0} px, splitter −200 px → ${h1} px, after a reload ${h2} px; hash «${await p.evaluate(() => location.hash)}»`);
  assert.ok(Math.abs(h0 - Math.min(1100 * 0.62, 600)) <= 2, `opens at ${h0}`);
  assert.ok(Math.abs(h1 - (h0 - 200)) <= 4);
  assert.ok(Math.abs(h2 - h1) <= 2);
  await context.close();
  // On a screen 900 px tall the strip opens at its normal height, so the map keeps its room; T still raises it. With
  // the tall strip a tour opened from the landing had 282 px of map, most of it under the legend and «Mientras tanto».
  const low = await browser.newContext({ deviceScaleFactor: 1, ...DESKTOP });
  const q = await low.newPage();
  q.on('pageerror', (e) => errors.push(`panel 768 pageerror: ${e.message}`));
  await q.goto(`${base}#t=50.5&v=8`);
  await q.waitForFunction(() => window.BE?.lineaMarcas && document.querySelector('#linea-filas .m'), null, { timeout: 25000 });
  await frames(q);
  const l0 = await q.evaluate(() => document.querySelector('#linea').offsetHeight);
  await q.evaluate(() => document.activeElement?.blur());
  await q.keyboard.press('t'); await frames(q, 4);
  const l1 = await q.evaluate(() => document.querySelector('#linea').offsetHeight);
  note(`1440x900 panel: opens at ${l0} px, T → ${l1} px; hash «${await q.evaluate(() => location.hash)}»`);
  assert.ok(l0 <= 260, `opens at ${l0}`);
  assert.ok(l1 > l0 + 100);
  await low.close();
});

test('1440: the sincronía lies above the strip: its place picker takes the click and «Cerrar» closes it', async () => {
  for (const hash of ['t=50.5&v=8', 't=50.5&v=8&linea=normal']) {
    const p = await open(DESKTOP, hash);
    await p.evaluate(() => window.BE.sincronia.alternar());
    await frames(p, 4);
    const sel = await p.evaluate(() => { const r = document.querySelector('#vista-sincronia select[data-sinc="lugar"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    const before = await state(p);
    await p.mouse.click(sel[0], sel[1]); await frames(p);
    const after = await state(p);
    const focus = await p.evaluate(() => document.activeElement?.tagName);
    const cerrar = await p.evaluate(() => { const r = document.querySelector('#vista-sincronia [data-sinc="cerrar"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    await p.keyboard.press('Escape');
    await p.mouse.click(cerrar[0], cerrar[1]); await frames(p);
    const closed = await p.evaluate(() => document.querySelector('#vista-sincronia').hidden);
    note(`1440 sincronía (${hash}): click on the place picker ${after.t === before.t ? 'kept' : 'moved'} the cursor, focus ${focus}; «Cerrar» ${closed ? 'closed it' : 'did not close it'}`);
    assert.equal(after.t, before.t); assert.equal(focus, 'SELECT'); assert.ok(closed);
    await p.context().close();
  }
});

test('1440: with the graph open, T and the menu change what the strip shows, both ways', async () => {
  const p = await open(DESKTOP, 't=50.5&v=8&sel=persona:pablo&grafo=pablo');
  const h = () => p.evaluate(() => document.querySelector('#linea').offsetHeight);
  await p.evaluate(() => document.activeElement?.blur());
  const h0 = await h();
  await p.keyboard.press('t'); await frames(p, 4);
  const h1 = await h();
  await p.keyboard.press('t'); await frames(p, 4);
  const h2 = await h();
  await p.evaluate(() => document.querySelector('#linea-menu-boton, [data-linea="menu"]')?.click());
  await frames(p);
  const label = await p.evaluate(() => document.querySelector('#linea-menu [data-linea="grande"]')?.textContent.trim() || null);
  note(`1440 graph open: strip ${h0} px, T → ${h1} px, T → ${h2} px; menu says «${label}»`);
  assert.ok(h1 > h0 + 100, `T did not raise the strip (${h0} → ${h1})`);
  assert.equal(h2, h0);
  if (label) assert.match(label, /^Ampliar/);
  await p.context().close();
});

test('1440: names on bars read in both themes and faint bars carry a border', async () => {
  const p = await open(DESKTOP, 't=50.5&v=8');
  for (const theme of ['claro', 'reunión']) {
    await p.evaluate((dark) => document.documentElement.classList.toggle('be-reunion', dark), theme === 'reunión');
    let low = [], unbordered = [], names = 0;
    for (const [t, s] of [[-1512.5, 4125], [-480, 400], [50.5, 8]]) {
      await goTo(p, t, s);
      const r = await p.evaluate(async () => {
        const rgb = (c) => (c.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
        const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
        const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
        const cuerpo = document.querySelector('#linea-cuerpo');
        const raf = () => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
        const low = [], unb = []; let n = 0;
        for (let y = 0, g = 0; g < 200; g++, y += cuerpo.clientHeight) {
          cuerpo.scrollTop = y; await raf();
          for (const b of document.querySelectorAll('#linea-filas .carril:not([hidden]) .m')) {
            const bar = b.querySelector('.m-barra'); if (!bar) continue;
            const bg = getComputedStyle(bar).backgroundColor;
            const lab = b.querySelector('.m-nombre');
            if (lab.classList.contains('en-barra')) { n++; const c = ratio(rgb(getComputedStyle(lab).color), rgb(bg)); if (c < 4.5) low.push(`${lab.textContent} ${c.toFixed(2)}`); }
            if (!b.matches('.m--hueca, .m--secular, .atenuado')) {
              // The background the bar sits on: the first ancestor with an opaque one.
              let el = b.closest('.carril'), fondo = 'rgba(0, 0, 0, 0)';
              while (el && /rgba\(.*, 0\)$|transparent/.test(fondo = getComputedStyle(el).backgroundColor)) el = el.parentElement;
              const f = rgb(fondo);
              if (ratio(rgb(bg), f) < 3 && !bar.classList.contains('con-borde')) unb.push(`${lab.textContent} ${ratio(rgb(bg), f).toFixed(2)}`);
            }
          }
          if (y + cuerpo.clientHeight >= cuerpo.scrollHeight) break;
        }
        return { low: [...new Set(low)], unb: [...new Set(unb)], n };
      });
      low.push(...r.low); unbordered.push(...r.unb); names += r.n;
    }
    low = [...new Set(low)]; unbordered = [...new Set(unbordered)];
    note(`1440 theme ${theme}: ${names} names on bars, ${low.length} under 4.5:1${low.length ? ` (${low.slice(0, 4).join('; ')})` : ''}; ${unbordered.length} faint bars without border`);
    assert.deepEqual(low.slice(0, 10), []);
    assert.deepEqual(unbordered.slice(0, 10), []);
  }
  await p.evaluate(() => document.documentElement.classList.remove('be-reunion'));
  await p.context().close();
});

/** The colours of every mark the strip draws, by id: the fill and edge of its dot or bar, its name and the lane under
    it. Computed colours come as rgb() or, for a color-mix(), as color(srgb …) with channels from 0 to 1. */
const markColours = (p) => p.evaluate(() => {
  const rgb = (c) => { const n = (c.match(/-?[\d.]+/g) || []).map(Number).slice(0, 3); return c.startsWith('color(') ? n.map((v) => Math.round(v * 255)) : n; };
  const out = {};
  for (const b of document.querySelectorAll('#linea-filas .carril:not([hidden]) .m')) {
    const f = b.querySelector('.m-barra, .m-punto'), s = getComputedStyle(f), lab = b.querySelector('.m-nombre');
    let el = b.closest('.carril'), fondo;
    while (el && /rgba\(.*, 0\)$|transparent/.test(fondo = getComputedStyle(el).backgroundColor)) el = el.parentElement;
    out[b.dataset.id] = { sel: b.dataset.sel, bar: f.classList.contains('m-barra'), hollow: b.matches('.m--hueca'), secular: b.matches('.m--secular'), dim: b.matches('.atenuado'),
      onBar: lab.classList.contains('en-barra'), name: lab.textContent, fill: rgb(s.backgroundColor), edge: rgb(s.borderTopColor), shadow: s.boxShadow, text: rgb(getComputedStyle(lab).color), lane: rgb(fondo) };
  }
  return out;
});
const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
function hue([r, g, b]) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (!d) return null;
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
const spread = (c) => Math.max(...c) - Math.min(...c);

test('1440: with an event selected the other marks keep their shape and their colour, washed; releasing gives it all back', async () => {
  // The owner: with a mark selected, the others lost their colour (white bars, hollow dots). Now a bar keeps its colour
  // at 45 % toward the background, with its name in ink at 4.5:1 or more, and a dot keeps its circle at 60 %, so the
  // nearly black ones read grey. When nothing is selected, every mark is at full colour again.
  const p = await open(DESKTOP, 't=-605.4422&v=40');
  for (const theme of ['claro', 'reunión']) {
    await p.evaluate((dark) => document.documentElement.classList.toggle('be-reunion', dark), theme === 'reunión');
    await frames(p);
    const full = await markColours(p);
    const a = await pressMark(p, DESKTOP, 'Babilonia destruye Jerusalén');
    assert.equal(a.sel, 'evento:destruccion-de-jerusalen-607');
    assert.equal(await p.evaluate(() => document.querySelector('#linea-filas').classList.contains('sin-foco')), false, `${theme}: nothing is dimmed`);
    const dimmed = await markColours(p);
    const dots = [], bars = [], low = [];
    for (const [id, d] of Object.entries(dimmed)) {
      const f = full[id];
      if (!f) continue;
      if (d.sel === a.sel) { assert.deepEqual([d.fill, d.edge], [f.fill, f.edge], `${theme}: the selected mark changed colour`); continue; }
      if (!d.dim || d.secular) continue;
      if (!d.bar && !d.hollow) {
        // The dot keeps its circle: filled, apart from the lane and lighter than before (toward the background).
        dots.push(`${d.name} ${f.fill} -> ${d.fill}`);
        assert.ok(ratio(d.fill, d.lane) >= 1.5, `${theme}: «${d.name}» lost its dot: ${d.fill} on ${d.lane}`);
        assert.ok(ratio(d.fill, f.lane) < ratio(f.fill, f.lane), `${theme}: «${d.name}» is not washed: ${f.fill} -> ${d.fill}`);
        if (theme === 'claro' && spread(f.fill) < 40) assert.ok(spread(d.fill) < 30 && lum(d.fill) > 0.12, `${theme}: «${d.name}» was dark and is not grey: ${d.fill}`);
      }
      if (d.bar && !d.hollow) {
        // The bar keeps its hue and loses strength.
        bars.push(`${d.name} ${f.fill} -> ${d.fill}`);
        const h0 = hue(f.fill), h1 = hue(d.fill);
        if (h0 != null && spread(f.fill) >= 30) assert.ok(h1 != null && Math.min(Math.abs(h0 - h1), 360 - Math.abs(h0 - h1)) < 15, `${theme}: «${d.name}» changed hue: ${f.fill} -> ${d.fill}`);
        assert.ok(ratio(d.fill, f.lane) < ratio(f.fill, f.lane), `${theme}: «${d.name}» is not washed: ${f.fill} -> ${d.fill}`);
        assert.ok(ratio(d.fill, d.lane) > 1.15, `${theme}: «${d.name}» is the colour of its lane: ${d.fill}`);
        if (d.onBar && ratio(d.text, d.fill) < 4.5) low.push(`${d.name} ${ratio(d.text, d.fill).toFixed(2)}`);
      }
    }
    note(`1440 ${theme}, one event selected: ${dots.length} dots and ${bars.length} bars dimmed, ${low.length} names under 4.5:1; e.g. ${dots[0]}; ${bars[0]}`);
    assert.ok(dots.length >= 3 && bars.length >= 2, `${theme}: too few dimmed marks to judge (${dots.length} dots, ${bars.length} bars)`);
    assert.deepEqual(low, [], `${theme}: names on washed bars under 4.5:1`);
    // A second click releases the selection, and every mark is back to its full colour.
    const r = await pressMark(p, DESKTOP, 'Babilonia destruye Jerusalén');
    assert.equal(r.sel, '');
    const back = await markColours(p);
    for (const [id, f] of Object.entries(full)) if (back[id]) assert.deepEqual([back[id].fill, back[id].edge, back[id].text], [f.fill, f.edge, f.text], `${theme}: «${f.name}» did not get its colour back`);
  }
  await p.evaluate(() => document.documentElement.classList.remove('be-reunion'));
  await p.context().close();
});

test('«Filas» is a button that looks like one and says what it does; a click, a tap and Enter open the lane chooser', async () => {
  // The owner: nobody knew that «CARRILES» could be pressed. It is a button with a border and an arrow, an accessible
  // name that says what it does and aria-expanded, and it fits the lane column in both themes and with «Letra grande».
  for (const screen of [DESKTOP, PHONE]) {
    const p = await open(screen, 't=50.5&v=8');
    const look = () => p.evaluate(() => {
      const b = document.querySelector('#carriles .carriles-boton'), s = getComputedStyle(b), r = b.getBoundingClientRect();
      const col = document.querySelector('#carriles').getBoundingClientRect();
      const menu = document.querySelector('#linea-menu');
      return { tag: b.tagName, name: b.getAttribute('aria-label'), title: b.title, expanded: b.getAttribute('aria-expanded'), popup: b.getAttribute('aria-haspopup'),
        border: `${s.borderTopStyle} ${parseFloat(s.borderTopWidth)}`, cursor: s.cursor, icon: !!b.querySelector('svg'),
        fits: r.left >= col.left - 0.5 && r.right <= col.right + 0.5 && r.top >= col.top - 0.5 && r.bottom <= col.bottom + 0.5, cut: b.scrollWidth > b.clientWidth + 1,
        open: !!menu && !menu.hidden && /Filas/.test(menu.textContent) && !!menu.querySelector('[data-fijar]') };
    });
    for (const cls of ['', 'be-reunion', 'be-letra-grande', 'be-reunion be-letra-grande']) {
      await p.evaluate((c) => { const h = document.documentElement; h.classList.remove('be-reunion', 'be-letra-grande'); if (c) h.classList.add(...c.split(' ')); }, cls);
      await frames(p);
      const l = await look();
      note(`${screen.name} «Filas» ${cls || 'claro'}: ${l.tag}, «${l.name}», border ${l.border}, ${l.fits ? 'inside' : 'outside'} its column${l.cut ? ', cut' : ''}`);
      assert.equal(l.tag, 'BUTTON');
      assert.match(l.name, /^Filas: fijar arriba/);
      assert.ok(l.title, 'no tooltip');
      assert.equal(l.popup, 'dialog');
      assert.equal(l.expanded, 'false');
      assert.equal(l.border, 'solid 1', `${cls}: no border`);
      assert.equal(l.cursor, 'pointer');
      assert.ok(l.icon, 'no arrow');
      assert.ok(l.fits && !l.cut, `${screen.name} ${cls}: the button leaves its column or is cut`);
    }
    await p.evaluate(() => document.documentElement.classList.remove('be-reunion', 'be-letra-grande'));
    await frames(p);
    const b = p.locator('#carriles .carriles-boton');
    if (screen.hasTouch) await b.tap(); else await b.click();
    await frames(p);
    let l = await look();
    assert.ok(l.open, `${screen.name}: a ${screen.hasTouch ? 'tap' : 'click'} did not open the lane chooser`);
    assert.equal(l.expanded, 'true');
    // Each button says it is open only for its own list.
    assert.equal(await p.evaluate(() => document.querySelector('#linea-menu-boton').getAttribute('aria-expanded')), 'false');
    if (screen.hasTouch) await b.tap(); else await b.click();
    await frames(p);
    l = await look();
    assert.ok(!l.open, `${screen.name}: a second press did not close it`);
    assert.equal(l.expanded, 'false');
    await b.focus();
    await p.keyboard.press('Enter');
    await frames(p);
    l = await look();
    assert.ok(l.open, `${screen.name}: Enter did not open the lane chooser`);
    assert.equal(l.expanded, 'true');
    await p.context().close();
  }
});

test('430: a pinch that starts during a drag, and the ruler used with a finger, leave the strip as it was', async () => {
  const p = await open(PHONE, 't=50.5&v=8');
  const cdp = await p.context().newCDPSession(p);
  const r = await p.evaluate(() => { const c = document.querySelector('#linea-cuerpo').getBoundingClientRect(), pr = document.querySelector('#pista').getBoundingClientRect(); return { x: pr.left + 60, y: c.top + c.height * 0.6 }; });
  const T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  await T('touchStart', [{ x: r.x, y: r.y, id: 1 }]);
  for (let i = 1; i <= 8; i++) await T('touchMove', [{ x: r.x + i * 10, y: r.y, id: 1 }]);
  await T('touchStart', [{ x: r.x + 80, y: r.y, id: 1 }, { x: r.x + 160, y: r.y + 10, id: 2 }]);
  await T('touchMove', [{ x: r.x + 70, y: r.y, id: 1 }, { x: r.x + 180, y: r.y + 10, id: 2 }]);
  await T('touchEnd', []);
  await frames(p, 4);
  const dragging = await p.evaluate(() => document.querySelector('#linea-filas').classList.contains('arrastrando'));
  await goTo(p, -1499.5, 40);
  const lanes = await p.evaluate(() => window.BE.lineaCarriles().filter((l) => ['pablo', 'cartas'].includes(l.id)).map((l) => `${l.id}:${l.alto}`));
  note(`430 drag then pinch: «arrastrando» ${dragging ? 'stays' : 'gone'}; at 1500 a.e.c. ${lanes.join(' ')}`);
  assert.equal(dragging, false);
  assert.ok(lanes.every((x) => x.endsWith(':0')), lanes.join(' '));
  // The ruler with a finger, then a one-finger drag: it moves time and keeps the scale.
  await goTo(p, 50.5, 8);
  await p.evaluate(() => { window.BE.lineaEstado.modoRegla = true; document.querySelector('#pista').classList.add('modo-regla'); });
  await T('touchStart', [{ x: r.x, y: r.y, id: 3 }]);
  for (let i = 1; i <= 6; i++) await T('touchMove', [{ x: r.x + i * 15, y: r.y, id: 3 }]);
  await T('touchEnd', []);
  await frames(p, 4);
  const a = await state(p);
  await T('touchStart', [{ x: r.x, y: r.y, id: 4 }]);
  for (let i = 1; i <= 12; i++) await T('touchMove', [{ x: r.x + i * 12, y: r.y + 1, id: 4 }]);
  await T('touchEnd', []);
  await frames(p, 4);
  const b = await state(p);
  const s0 = a.vista[1] - a.vista[0], s1 = b.vista[1] - b.vista[0];
  note(`430 ruler with a finger, then a drag: span ${s0} → ${s1}, view moved ${(a.vista[0] - b.vista[0]).toFixed(3)} years`);
  assert.ok(Math.abs(s1 - s0) < 1e-9, `the drag changed the scale ${s0} → ${s1}`);
  assert.ok(a.vista[0] - b.vista[0] > 0.5);
  await p.context().close();
});

test('430: with «Letra grande» a name on several lines keeps its lines apart and inside its row', async () => {
  const p = await open(PHONE, 't=50.5&v=8');
  await p.evaluate(() => document.documentElement.classList.add('be-letra-grande'));
  await frames(p, 4);
  const bad = [];
  for (const [t, s] of [[50.5, 8], [-1512.5, 4125]]) {
    await goTo(p, t, s);
    const r = await p.evaluate(() => [...document.querySelectorAll('#linea-filas .m-nombre.varias .t')].filter((x) => parseFloat(getComputedStyle(x).lineHeight) < parseFloat(getComputedStyle(x).fontSize)).map((x) => x.textContent));
    const walk = await walkLanes(p);
    bad.push(...r.map((x) => `${t}/${s}: «${x}» lines overlap`), ...walk.problems.map((x) => `${t}/${s}: ${x}`));
  }
  note(`430 letra grande: ${bad.length} problems`);
  assert.deepEqual(bad.slice(0, 10), []);
  await p.context().close();
});

test('1440: lanes alternate their background among the lanes shown, and every mark box lies inside its track', async () => {
  const p = await open(DESKTOP, 't=50.5&v=8');
  for (const [t, s] of [[50.5, 8], [50.5, 40], [-1512.5, 0.12], [-1512.5, 4125]]) {
    await goTo(p, t, s);
    const r = await p.evaluate(() => {
      const lanes = [...document.querySelectorAll('#linea-filas .carril:not([hidden])')];
      const same = [];
      for (let i = 1; i < lanes.length; i++) if (getComputedStyle(lanes[i]).backgroundColor === getComputedStyle(lanes[i - 1]).backgroundColor) same.push(`${lanes[i - 1].dataset.carril}|${lanes[i].dataset.carril}`);
      const out = [];
      for (const b of document.querySelectorAll('#linea-filas .m')) {
        const r = b.getBoundingClientRect(), pr = b.closest('.carril-pista').getBoundingClientRect();
        if (r.left < pr.left - 0.5 || r.right > pr.right + 0.5) out.push(`${b.dataset.id} ${Math.round(r.left - pr.left)}..${Math.round(r.right - pr.left)}`);
      }
      return { same, out, n: lanes.length };
    });
    note(`1440 ${t}/${s}: ${r.n} lanes, ${r.same.length} neighbours with one background, ${r.out.length} mark boxes out of their track`);
    assert.deepEqual(r.same, []); assert.deepEqual(r.out.slice(0, 5), []);
  }
  await p.context().close();
});

test('1440: the focus never falls out of the strip: a person released with Esc, the wheel over a focused mark', async () => {
  const p = await open(DESKTOP, 't=50.5&v=8');
  await p.evaluate(() => window.BE.seleccionar({ tipo: 'persona', id: 'silas' }, { mover: false }));
  await frames(p);
  const id = await p.evaluate(() => { const b = document.querySelector('#linea-filas .carril[data-carril="silas"] .m'); b.scrollIntoView({ block: 'center' }); b.focus(); return b.dataset.id; });
  await frames(p);
  await p.keyboard.press('Escape'); await frames(p, 4);
  const esc = await p.evaluate(() => ({ sel: window.BE.selTexto(window.BE.E.sel), silas: !!document.querySelector('#linea-filas .carril[data-carril="silas"]:not([hidden])'), focus: document.activeElement?.closest('#linea-filas .m') ? document.activeElement.dataset.id : document.activeElement?.tagName }));
  note(`1440 Esc on «${id}» of Silas: selection «${esc.sel}», Silas lane ${esc.silas ? 'still there' : 'gone'}, focus on ${esc.focus}`);
  assert.ok(!['BODY', 'HTML', undefined].includes(esc.focus), `the focus fell to ${esc.focus}`);
  await goTo(p, -1512.5, 4125);
  const first = await p.evaluate(() => { const b = document.querySelector('#linea-filas .m[tabindex="0"]'); b.focus(); return b.dataset.id; });
  // Over the lane names the wheel always scrolls the lanes.
  const r = await p.evaluate(() => { const c = document.querySelector('#linea-cuerpo').getBoundingClientRect(), n = document.querySelector('#linea-filas .carril-rotulo').getBoundingClientRect(); return [n.left + n.width / 2, c.top + c.height / 2]; });
  await p.mouse.move(r[0], r[1]);
  const ids = new Set();
  for (let i = 0; i < 12; i++) { await p.mouse.wheel(0, 400); await frames(p); ids.add(await p.evaluate(() => document.activeElement?.dataset?.id || document.activeElement?.tagName)); }
  note(`1440 wheel ×12 with the focus on «${first}»: focus on ${[...ids].join(', ')}`);
  assert.deepEqual([...ids], [first]);
  await p.context().close();
});

/** The lane of a traveller as the timeline builds it (BE.lineaMarcas): the journeys of that person that have a stop on the
    map, the bars (one per journey), the stops and the rest of the marks, each with its group of rows. */
function travellerLane(p, id) {
  return p.evaluate((id) => {
    const BE = window.BE;
    const ms = BE.lineaMarcas().filter((m) => m.lane === id);
    const P = id === 'pablo' ? BE.P : BE.estancias(id).filter((s) => s.origen === 'viaje');
    const pick = (m) => ({ id: m.id, sel: m.sel, group: m.group, t0: m.t0, t1: m.t1, row: m.rowWorld, visible: m.visible, label: m.label, repite: m.repite });
    return {
      journeys: [...new Set(P.map((s) => s.viaje.id))].sort(),
      bars: ms.filter((m) => m.sel.startsWith('viaje:')).map(pick),
      stops: ms.filter((m) => m.sel.startsWith('parada:')).map((m) => ({ ...pick(m), journey: m.sel.slice(7).split('/')[0] })),
      rest: ms.filter((m) => !m.sel.startsWith('viaje:') && !m.sel.startsWith('parada:')).map(pick),
    };
  }, id);
}

/** Every lane label drawn: its name whole (no ellipsis, no clipped line) inside the label, and the label inside its lane.
    A word is split across lines only when it is wider than the box on its own («Gobernadores» on a phone), never
    «Je-sús» beside the age. */
function lanesLabels(p) {
  return p.evaluate(() => [...document.querySelectorAll('#linea-filas .carril:not([hidden]) .carril-rotulo .be-lane-label')].map((l) => {
    const s = l.querySelector('.carril-nombre') || l.querySelector(':scope > span:not(.edad):not(.be-tier)');
    if (!s) return null;
    const a = l.getBoundingClientRect(), b = s.getBoundingClientRect(), c = l.closest('.carril').getBoundingClientRect();
    const cs = getComputedStyle(s);
    const lh = parseFloat(cs.lineHeight) || b.height;
    const ctx = (window.__lanesCtx ||= document.createElement('canvas').getContext('2d'));
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    // The room the name could have: the label without its padding and its icon; a person's name, 75 % of it at most.
    const lcs = getComputedStyle(l), icon = l.querySelector(':scope > svg');
    const content = l.clientWidth - parseFloat(lcs.paddingLeft) - parseFloat(lcs.paddingRight);
    const room = content - (icon?.checkVisibility() ? icon.getBoundingClientRect().width + (parseFloat(lcs.columnGap) || 0) : 0);
    const inner = (s.classList.contains('carril-nombre') ? Math.min(room, 0.75 * content) : room) - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const split = [];
    const walk = document.createTreeWalker(s, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!n.parentElement.checkVisibility()) continue;
      for (const m of n.data.matchAll(/\S+/g)) {
        const r = document.createRange();
        r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
        const lines = new Set([...r.getClientRects()].map((x) => Math.round(x.top)));
        if (lines.size > 1 && ctx.measureText(m[0]).width <= inner + 0.5) split.push(m[0]);
      }
    }
    // Height on boxes, as in viajesWhole: with line height 1 the font's ascent and descent pass the line box.
    // The text itself, measured on its line boxes: scrollWidth would count the transparent ::after that widens a
    // button for a finger.
    const all = document.createRange();
    all.selectNodeContents(s);
    const tr = all.getBoundingClientRect();
    const why = [[tr.left < b.left - 0.5 || tr.right > b.right + 0.5, 'wider than its box'], [l.scrollHeight > l.clientHeight + 1, 'taller than its label'],
      [b.top < a.top - 0.5 || b.bottom > a.bottom + 0.5 || b.right > a.right + 0.5, 'out of its label'],
      [a.top < c.top - 0.5 || a.bottom > c.bottom + 0.5, `label ${Math.round(a.height)} px out of its lane of ${Math.round(c.height)}`],
      [split.length, `split ${split.map((w) => `«${w}»`).join(', ')}, which fits on its own`]].filter(([x]) => x).map(([, w]) => w);
    return { lane: l.closest('.carril').dataset.carril, name: s.textContent.trim(), lines: Math.round(b.height / lh), cut: why.join(', ') };
  }).filter(Boolean));
}

test('every traveller lane carries one bar per journey with its stops below, like «Viajes de Pablo»', async () => {
  for (const screen of [DESKTOP, PHONE]) {
    const p = await open(screen, 't=30.5&v=40');
    for (const id of ['jesus', 'david', 'abrahan']) {
      await p.evaluate((id) => window.BE.seleccionar({ tipo: 'persona', id }, { mover: false }), id);
      await frames(p);
      const L = await travellerLane(p, id);
      assert.ok(L.bars.length, `${screen.name} ${id}: no journey bar in the lane (${L.journeys.length} journeys, ${L.stops.length} stops as loose marks)`);
      const bad = [];
      if (JSON.stringify(L.bars.map((b) => b.sel.slice(6)).sort()) !== JSON.stringify(L.journeys)) bad.push(`bars ${L.bars.map((b) => b.sel)} for journeys ${L.journeys}`);
      for (const b of L.bars) if (b.group !== 0) bad.push(`${b.sel} in group ${b.group}`);
      for (const s of L.stops) {
        const b = L.bars.find((x) => x.sel === `viaje:${s.journey}`);
        if (s.group !== 1) bad.push(`${s.sel} in group ${s.group}`);
        if (!b || s.t0 < b.t0 - 1e-6 || s.t1 > b.t1 + 3 / 365) bad.push(`${s.sel} outside its bar`);
      }
      for (const r of L.rest) if (r.group !== 2) bad.push(`${r.sel} in group ${r.group}`);
      // In a view around its first journey: bars above stops and stops above the rest (in the rows of the world: a name
      // that does not fit beside a screen edge moves to an edge row at the bottom, as in every lane), every name whole.
      const first = L.bars.sort((a, b) => a.t0 - b.t0)[0];
      await goTo(p, (first.t0 + first.t1) / 2, Math.max(2, (first.t1 - first.t0) * 3));
      await p.evaluate((id) => window.BE.seleccionar({ tipo: 'persona', id }, { mover: false }), id);
      await frames(p);
      const V = await travellerLane(p, id);
      const rows = (xs) => xs.filter((x) => x.row != null).map((x) => x.row);
      const [rb, rs, rr] = [rows(V.bars), rows(V.stops), rows(V.rest)];
      // Every mark of the lane has its row, so an unpacked group cannot hide behind an empty list below.
      const noRow = [...V.bars, ...V.stops, ...V.rest].filter((x) => x.row == null).map((x) => x.sel);
      if (noRow.length) bad.push(`${noRow.length} marks without a row of the world: ${noRow.slice(0, 4).join(', ')}`);
      if (!rb.length || !rs.length || !rr.length) bad.push(`an empty band of rows: bars ${rb.length}, stops ${rs.length}, others ${rr.length}`);
      if (rb.length && rs.length && Math.max(...rb) >= Math.min(...rs)) bad.push(`a bar row ${Math.max(...rb)} is not above the stop rows from ${Math.min(...rs)}`);
      if (rs.length && rr.length && Math.max(...rs) >= Math.min(...rr)) bad.push(`a stop row ${Math.max(...rs)} is not above the other rows from ${Math.min(...rr)}`);
      const inView = V.bars.filter((x) => x.visible).length;
      const walk = await walkLanes(p);
      bad.push(...walk.problems.filter((x) => x.startsWith(`${id}:`)));
      note(`${screen.name} ${id}: ${L.journeys.length} journeys, ${L.bars.length} bars, ${L.stops.length} stops, ${L.rest.length} other marks; rows of the world: bars ${Math.min(...rb)}-${Math.max(...rb)}, stops ${Math.min(...rs)}-${Math.max(...rs)}, others from ${rr.length ? Math.min(...rr) : '-'}; ${inView} bars in view around «${first.sel}»; ${bad.length} problems`);
      assert.ok(inView > 0, `${id}: no bar in view around its first journey`);
      assert.deepEqual(bad, []);
    }
    // Clicking a bar of that lane selects the journey and leaves the lane where it was.
    await goTo(p, 30.5, 8);
    await p.evaluate(() => window.BE.seleccionar({ tipo: 'persona', id: 'jesus' }, { mover: false }));
    await frames(p);
    const bar = await p.evaluate(() => {
      const b = [...document.querySelectorAll('#linea-filas .carril[data-carril="jesus"] .m')].find((x) => x.dataset.sel.startsWith('viaje:'));
      if (!b) return null;
      b.scrollIntoView({ block: 'center' });
      const r = b.querySelector('.m-barra').getBoundingClientRect(), pr = b.closest('.carril-pista').getBoundingClientRect();
      const x0 = Math.max(r.left, pr.left + 2), x1 = Math.min(r.right, pr.right - 2);
      return { sel: b.dataset.sel, x: (x0 + x1) / 2, y: r.top + r.height / 2 };
    });
    assert.ok(bar, 'a bar of Jesús in view');
    if (screen.hasTouch) await p.touchscreen.tap(bar.x, bar.y); else await p.mouse.click(bar.x, bar.y);
    await frames(p);
    const after = await p.evaluate(() => ({ sel: window.BE.selTexto(window.BE.E.sel), lane: !!document.querySelector('#linea-filas .carril[data-carril="jesus"]:not([hidden])') }));
    note(`${screen.name} click on «${bar.sel}» in the lane of Jesús: selected ${after.sel}, lane ${after.lane ? 'still there' : 'gone'}`);
    assert.equal(after.sel, bar.sel);
    assert.ok(after.lane, 'the lane of Jesús stays while one of its marks is selected');
    await p.context().close();
    // The fixed lane keeps its id and its meaning in an old link: Pablo's eight journeys, each with its stops below.
    const q = await open(screen, 't=50.5&v=40&carriles=pablo');
    const P = await travellerLane(q, 'pablo');
    note(`${screen.name} carriles=pablo: ${P.bars.length} bars, ${P.stops.length} stops`);
    assert.equal(P.bars.length, 8);
    assert.ok(P.bars.every((b) => b.group === 0) && P.stops.length > 0 && P.stops.every((s) => s.group === 1));
    await q.context().close();
  }
});

test('no lane name is cut: each goes in as many lines as it needs, pinned, with «Letra grande» and with a person', async () => {
  for (const screen of [DESKTOP, PHONE]) {
    const all = [];
    const p = await open(screen, 't=-600.5&v=4125');
    const ids = await p.evaluate(() => window.BE.lineaCarriles().map((c) => c.id).filter((id) => id !== 'meses'));
    // The traveller with the longest name, selected: its lane goes by its name.
    const larga = await p.evaluate(() => { const BE = window.BE; return [...new Set(BE.D.viajes.map(BE.duenoViaje))].filter((id) => BE.PERS[id]).sort((a, b) => BE.PERS[b].nombre.length - BE.PERS[a].nombre.length)[0]; });
    // Last, eight years around 520 a.e.c.: lanes of a single row, so the lane has to grow to its name. There «Letra
    // grande» goes on, and then the window narrows, with the same lanes: the heights of the names are measured again
    // although the list of lanes did not change. Jesús in 30 e.c. carries his age beside his name, which takes room from it.
    const casos = [['milenios', null], ['persona jesus', 'jesus'], ['pinned', `t=-600.5&v=4125&carriles=${ids.join(',')}`], ['letra grande', 'grande'], [`persona ${larga}`, 'persona'],
      ['8 años', 'cerca'], ['8 años, letra grande', 'grande'], ['8 años, letra grande, más estrecho', 'estrecho']];
    let q = p;
    for (const [nombre, how] of casos) {
      if (how && how.startsWith('t=')) { q = await open(screen, how); }
      else if (how === 'grande') { await q.evaluate(() => window.BE.ponerPreferencia('letra-grande', true)); await frames(q, 4); }
      else if (how === 'jesus') { await goTo(q, 30.9, 8); await q.evaluate(() => window.BE.seleccionar({ tipo: 'persona', id: 'jesus' }, { mover: false })); await frames(q, 4); }
      else if (how === 'persona') { await q.evaluate((id) => window.BE.seleccionar({ tipo: 'persona', id }, { mover: false }), larga); await frames(q, 4); }
      else if (how === 'cerca') { await q.evaluate(() => window.BE.ponerPreferencia('letra-grande', false)); await goTo(q, -519.5, 8); await frames(q, 4); }
      else if (how === 'estrecho') { await q.setViewportSize({ width: screen.viewport.width - 70, height: screen.viewport.height }); await frames(q, 4); }
      const ls = await lanesLabels(q);
      const cut = ls.filter((l) => l.cut);
      note(`${screen.name} lane names (${nombre}): ${ls.length} labels, ${ls.filter((l) => l.lines > 1).map((l) => `«${l.name}» ${l.lines}`).join(', ') || 'all in one line'}; ${cut.length} cut${cut.length ? `: ${cut.map((l) => `«${l.name}» (${l.cut})`).join(', ')}` : ''}`);
      all.push(...cut.map((l) => `${nombre}: «${l.name}» (${l.lane}): ${l.cut}`));
      assert.ok(ls.length >= (nombre.startsWith('8 años') ? 3 : 8), `${nombre}: only ${ls.length} labels`);
    }
    await p.context().close();
    if (q !== p) await q.context().close();
    assert.deepEqual(all, []);
  }
});

test('a journey that repeated every year says «↻ cada año» after its name', async () => {
  for (const screen of [DESKTOP, PHONE]) {
    const p = await open(screen, 't=50.5&v=40');
    const found = [];
    for (const [persona, viaje] of [['elcana-hijo-de-jeroham', 'elcana-sube-a-silo'], ['samuel', 'recorrido-de-samuel'], ['jose-esposo-de-maria', 'pascua-de-jesus-a-los-12']]) {
      await p.evaluate((id) => window.BE.seleccionar({ tipo: 'persona', id }, { mover: false }), persona);
      await frames(p);
      const L = await travellerLane(p, persona);
      const b = L.bars.find((x) => x.sel === `viaje:${viaje}`);
      assert.ok(b, `${viaje}: a bar in the lane of ${persona}`);
      await goTo(p, (b.t0 + b.t1) / 2, 8);
      await p.evaluate((id) => window.BE.seleccionar({ tipo: 'persona', id }, { mover: false }), persona);
      await frames(p);
      const drawn = await p.evaluate((sel) => { const m = document.querySelector(`#linea-filas .m[data-sel="${sel}"] .m-nombre .t`); return m ? m.textContent : null; }, `viaje:${viaje}`);
      const others = L.bars.filter((x) => x.sel !== `viaje:${viaje}` && x.repite).map((x) => x.sel);
      note(`${screen.name} ${viaje}: label «${b.label}», drawn «${drawn}»`);
      found.push(viaje);
      assert.ok(b.repite && b.label.endsWith('↻ cada año'), b.label);
      assert.equal(drawn, b.label);
      assert.deepEqual(others, [], `${persona}: only the yearly journey carries the mark`);
    }
    // A journey that happened once carries no mark.
    const pablo = await travellerLane(p, 'pablo');
    assert.ok(pablo.bars.length && pablo.bars.every((x) => !x.repite && !/cada año/.test(x.label)));
    assert.equal(found.length, 3);
    await p.context().close();
  }
});

// ---------------------------------------------------------------------------
// What a person reads: two lives and the kings, namesakes, saved dates and the ruler
// ---------------------------------------------------------------------------
/** Sets the scale around the cursor. */
async function scaleAt(p, span) {
  await p.evaluate((s) => { const { E } = window.BE; E.vista = [E.t - 0.4 * s, E.t + 0.6 * s]; window.BE.sucio.linea = window.BE.sucio.cursor = true; window.BE.programar(); }, span);
  await frames(p);
}

test('1440: two lives and the kings fit on the screen, with no empty row and no name over another', async () => {
  const p = await open(DESKTOP, 't=-606.5&v=40&carriles=reyes-jerusalen,jeremias-profeta,daniel');
  await p.focus('#sep-linea');
  for (let i = 0; i < 40; i++) await p.keyboard.press('ArrowUp');
  await frames(p, 6);
  const look = () => p.evaluate(() => {
    const body = document.querySelector('#linea-cuerpo').getBoundingClientRect(), head = document.querySelector('.linea-cabeza').getBoundingClientRect();
    const all = window.BE.lineaMarcas();
    return ['reyes-jerusalen', 'jeremias-profeta', 'daniel'].map((id) => {
      const r = document.querySelector(`#linea-filas .carril[data-carril="${id}"]`).getBoundingClientRect(), lane = window.BE.lineaCarriles().find((c) => c.id === id);
      const seen = all.filter((m) => m.lane === id && m.visible);
      return { id, shown: Math.round(Math.min(r.bottom, body.bottom) - Math.max(r.top, head.bottom)), height: Math.round(r.height), rows: lane.filas, used: new Set(seen.map((m) => m.row)).size };
    });
  });
  const lanes = await look();
  note(`1440 two lives and the kings at décadas: ${lanes.map((l) => `${l.id} ${l.rows} rows, ${l.shown} of ${l.height} px in view`).join('; ')}`);
  for (const l of lanes) assert.ok(l.shown >= Math.min(l.height, 60), `${l.id}: ${l.shown} px of ${l.height} in view`);
  for (const span of [400, 40, 8]) {
    await scaleAt(p, span);
    for (const l of await look()) assert.equal(l.rows, l.used, `${l.id} at ${span}: ${l.rows} rows, ${l.used} with a mark`);
    assert.deepEqual((await walkLanes(p)).problems, [], `at ${span}`);
  }
  // A press on a joined mark opens the stay under the pointer, and the cursor goes into it.
  await scaleAt(p, 40);
  const at = await p.evaluate(() => {
    const m = window.BE.lineaMarcas().find((x) => x.lane === 'jeremias-profeta' && x.visible && x.estancias > 3);
    const b = document.querySelector(`#linea-filas .carril[data-carril="jeremias-profeta"] .m[data-id="${CSS.escape(m.id)}"]`), r = b.querySelector('.m-barra').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, t0: m.t0, t1: m.t1, name: b.getAttribute('aria-label') };
  });
  assert.match(at.name, /\d+ estancias/);
  await p.mouse.click(at.x, at.y);
  await frames(p);
  const s = await state(p);
  assert.match(s.sel, /^(evento|persona):/);
  assert.ok(s.t >= at.t0 && s.t <= at.t1, `the cursor went to ${s.t}`);
  await p.context().close();
});

test('«Añadir persona» tells people of one name apart, the best known first, and the row added says which one', async () => {
  const p = await open(DESKTOP, 't=-606.5&v=40');
  await p.click('.carriles-boton');
  await p.waitForFunction(() => /·/.test([...document.querySelectorAll('#linea-menu option')].find((o) => o.value === 'jeremias-profeta')?.textContent || ''));
  const r = await p.evaluate(() => {
    const o = [...document.querySelectorAll('#linea-menu select option')].map((x) => ({ id: x.value, text: x.textContent })), seen = new Set();
    return { same: o.filter((x) => seen.size === seen.add(x.text).size).map((x) => x.text), jer: o.filter((x) => /^Jeremías( |$)/.test(x.text)), dan: o.filter((x) => /^Daniel( |$)/.test(x.text)) };
  });
  note(`«Añadir persona»: ${r.jer.map((x) => x.text).join(' / ')}`);
  assert.deepEqual(r.same, [], 'options that read the same');
  assert.equal(r.jer[0].id, 'jeremias-profeta');
  assert.equal(r.dan[0].id, 'daniel');
  await p.selectOption('#linea-menu select[data-linea="persona"]', 'jeremias-profeta');
  await frames(p);
  assert.match(await p.locator('#linea-filas .carril[data-carril="jeremias-profeta"] .carril-nombre').textContent(), /Jeremías.*Hilquías/);
  await p.context().close();
});

test('a saved date has the date of the event, with the month or the day only when the source gives them', async () => {
  const p = await open(DESKTOP, 't=-738.5&v=1.5&sel=evento:caida-de-samaria');
  const save = async () => { await p.click('#linea-menu-boton'); await p.click('#linea-menu [data-linea="marcar"]'); return p.evaluate(() => [document.querySelector('#aviso').textContent, JSON.parse(localStorage.getItem('biblical-atlas:marcadores')).at(-1).nombre]); };
  for (const span of [1.5, 3.589, 0.12, 40]) {
    await scaleAt(p, span);
    assert.deepEqual(await save(), ['Marcador guardado: 740 a.e.c. · Caída de Samaria', '740 a.e.c. · Caída de Samaria'], `at ${span}`);
  }
  await p.evaluate(() => window.BE.seleccionar({ tipo: 'evento', id: 'caida-de-babilonia' }));
  await scaleAt(p, 40);
  assert.match((await save())[1], /^16 de \S.* de 539 a\.e\.c\. · /);
  await p.evaluate(() => window.BE.seleccionar({ tipo: 'evento', id: 'david-mata-a-goliat' }));
  assert.match((await save())[1], /^c\. 1107-1078 a\.e\.c\. · /, 'an approximate date keeps «c.»');
  await p.context().close();
});

/** Draws the ruler with the mouse from a to b and gives its text. */
async function drawRuler(p, a, b) {
  await p.evaluate(() => { window.BE.lineaEstado.regla = null; window.BE.sucio.linea = true; window.BE.programar(); });
  await frames(p);
  const [x0, x1, y] = await p.evaluate(([a, b]) => { const r = document.querySelector('#pista').getBoundingClientRect(), v = window.BE.E.vista, x = (t) => r.left + ((t - v[0]) / (v[1] - v[0])) * r.width; return [x(a), x(b), r.top + 6]; }, [a, b]);
  await p.keyboard.down('Alt');
  await p.mouse.move(x0, y); await p.mouse.down(); await p.mouse.move((x0 + x1) / 2, y); await p.mouse.move(x1, y); await p.mouse.up();
  await p.keyboard.up('Alt');
  await frames(p);
  return p.locator('.regla-texto').textContent();
}
test('the ruler names the years its ends lie in and counts from them, from any point of those years', async () => {
  const p = await open(DESKTOP, 't=-680&v=400');
  for (const a of [-739 + 0.1, -739 + 0.9]) for (const b of [-606 + 0.1, -606 + 0.9]) {
    assert.equal(await drawRuler(p, a, b), '740 a.e.c. → 607 a.e.c.: 133 años', `from ${a} to ${b}`);
  }
  // Nearer, the years stay years: the ruler does not gain a month nobody pointed at.
  await p.evaluate(() => { window.BE.E.vista = [-607, -605.5]; window.BE.sucio.linea = true; window.BE.programar(); });
  await frames(p);
  assert.equal(await p.locator('.regla-texto').textContent(), '740 a.e.c. → 607 a.e.c.: 133 años');
  await p.context().close();
  const q = await open(DESKTOP, 't=1&v=24');
  assert.equal(await drawRuler(q, 0.2, 1.8), '1 a.e.c. → 1 e.c.: 1 año');
  await q.context().close();
});

test('the ruler works with the keyboard as with the mouse, says what it measures, and Escape leaves it', async () => {
  const p = await open(DESKTOP, 't=-738.5&v=400&sel=evento:caida-de-samaria');
  const start = async () => { await p.focus('#linea-menu-boton'); await p.keyboard.press('Enter'); await p.focus('#linea-menu [data-linea="regla"]'); await p.keyboard.press('Enter'); };
  await start();
  assert.equal(await p.evaluate(() => document.activeElement.id), 'pista');
  assert.match(await p.locator('#aviso').textContent(), /flechas.*Intro.*Esc/);
  await p.keyboard.press('Enter');
  for (let i = 0; i < 3; i++) await p.keyboard.press('ArrowRight');
  await p.keyboard.press('Enter');
  await frames(p);
  const text = await p.locator('.regla-texto').textContent();
  assert.equal(text, '740 a.e.c. → 710 a.e.c.: 30 años');
  assert.equal(await p.locator('#linea-vivo').textContent(), text);
  assert.equal(await drawRuler(p, -738.7, -708.7), text, 'the same with the mouse');
  await p.evaluate(() => { window.BE.lineaEstado.regla = null; window.BE.seleccionar({ tipo: 'evento', id: 'caida-de-samaria' }); });
  await start();
  await p.keyboard.press('Enter');
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('Escape');
  await frames(p);
  const left = await p.evaluate(() => ({ regla: window.BE.lineaEstado.regla, modo: window.BE.lineaEstado.modoRegla, sel: window.BE.selTexto(window.BE.E.sel) }));
  assert.deepEqual(left, { regla: null, modo: false, sel: 'evento:caida-de-samaria' });
  await p.context().close();
});

test('while a guided story runs, its bar pauses it and says so, and the time line stands still', async () => {
  const p = await open(DESKTOP, 'sel=recorrido:pedro&paso=1');
  const play = p.locator('#follow [data-follow="play"]');
  const state = async () => ({ name: await play.getAttribute('aria-label'), on: await p.evaluate(() => window.BE.follow.playing), line: await p.evaluate(() => window.BE.E.play), old: await p.locator('#reproducir').isVisible() });
  assert.deepEqual(await state(), { name: 'Avanzar solo', on: false, line: false, old: false });
  await play.click();
  await frames(p);
  assert.deepEqual(await state(), { name: 'Pausar', on: true, line: false, old: false });
  await play.click();
  await frames(p);
  assert.deepEqual(await state(), { name: 'Avanzar solo', on: false, line: false, old: false });
  await p.context().close();
});

// ---------------------------------------------------------------------------
// The strip and its menus, after the user test
// ---------------------------------------------------------------------------
/** Raises the strip to its greatest height with the keys of its edge. */
async function tallest(p) {
  await p.focus('#sep-linea');
  for (let i = 0; i < 40; i++) await p.keyboard.press('ArrowUp');
  await frames(p, 6);
}
test('the label of the cursor is only the date; the arrow for more rows lies on no name and no pin, and scrolling ends on whole rows', async () => {
  const p = await open(DESKTOP, 'sel=parada:tercer-viaje/14');
  assert.equal(await p.locator('#linea-cursor .cursor-texto').textContent(), 'c. 56 e.c.');
  await p.context().close();
  const q = await open(DESKTOP, 't=-606.5&v=40&carriles=daniel,reyes-jerusalen,jeremias-profeta');
  // Rows a little scrolled, so that the pin of a row lies at the foot of the column, where the arrow was.
  const at = await q.evaluate(async () => {
    const body = document.querySelector('#linea-cuerpo'), raf = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const label = () => document.querySelector('#linea-filas .carril[data-carril="reyes-jerusalen"] .be-lane-label');
    for (let i = 0; i < 6; i++) { body.scrollTop += Math.round(label().getBoundingClientRect().bottom - body.getBoundingClientRect().bottom); await raf(); }
    const r = document.querySelector('.carril-pin[data-fijar="reyes-jerusalen"]').getBoundingClientRect(), a = document.querySelector('#linea-mas-abajo');
    const b = a.getBoundingClientRect(), under = [...document.querySelectorAll('#linea-filas .be-lane-label, #linea-filas .m')].filter((x) => { const c = x.getBoundingClientRect(); return b.left < c.right && b.right > c.left && b.top < c.bottom && b.bottom > c.top && c.top >= document.querySelector('.linea-cabeza').getBoundingClientRect().bottom - 1; });
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, arrow: !a.hidden, under: under.length };
  });
  assert.ok(at.arrow, 'no arrow: this test proves nothing');
  assert.equal(at.under, 0, 'the arrow lies on a name or a mark');
  await q.mouse.click(at.x, at.y);
  await frames(q);
  assert.deepEqual(await q.evaluate(() => [...window.BE.lineaEstado.fijados]), ['daniel', 'jeremias-profeta'], 'the press on the pin did not reach it');
  // The wheel over the names: the top row in view is whole once it rests.
  const names = await q.evaluate(() => { const r = document.querySelector('#linea-cuerpo').getBoundingClientRect(); return [r.left + 60, r.top + 90]; });
  await q.mouse.move(...names);
  for (const dy of [37, 61, 45]) {
    const from = await q.evaluate(() => document.querySelector('#linea-cuerpo').scrollTop);
    await q.mouse.wheel(0, dy);
    const cutNow = () => q.evaluate(() => {
      const head = document.querySelector('.linea-cabeza').getBoundingClientRect().bottom, body = document.querySelector('#linea-cuerpo');
      if (body.scrollTop + body.clientHeight >= body.scrollHeight - 1) return [];
      return [...document.querySelectorAll('#linea-filas .m')].map((m) => m.getBoundingClientRect()).filter((r) => r.top < head - 1 && r.bottom > head + 1).map((r) => [r.top - head, r.bottom - head]);
    });
    // At rest: moved, and in the same place twice. A busy machine takes more than a second to get there.
    let cut = null, last = null;
    for (let k = 0; k < 30; k++) {
      await q.waitForTimeout(300);
      const top = await q.evaluate(() => document.querySelector('#linea-cuerpo').scrollTop);
      if (top !== from && top === last && !(cut = await cutNow()).length) break;
      last = top;
    }
    assert.deepEqual(cut, [], `after the wheel moved ${dy} px a row is cut under the ruler`);
  }
  await q.context().close();
});

test('the two menus have different rows, lie between the top bar and the foot, and keep their rows still; the clock has words', async () => {
  const p = await open(DESKTOP, 't=50.5&v=8');
  const look = () => p.evaluate(() => {
    const m = document.querySelector('#linea-menu'), r = m.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, bar: document.querySelector('.be-topbar').getBoundingClientRect().bottom, foot: innerHeight,
      rows: [...m.querySelectorAll('.menu-fila, .meses-seg, .velocidad')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()),
      at: Object.fromEntries([...m.querySelectorAll('button[data-linea]')].map((x) => [x.dataset.linea, Math.round(x.getBoundingClientRect().top)])),
      open: ['#linea-menu-boton', '.carriles-boton'].map((s) => document.querySelector(s).getAttribute('aria-expanded')).join() };
  });
  assert.match(await p.locator('#ahora-boton').innerText(), /Ahora mismo/);
  assert.equal(await p.evaluate(() => document.querySelectorAll('.linea-barra .velocidad, .linea-barra #velocidad, #fechas-boton').length), 0, 'the speed or the help are still in the bar');
  for (const size of ['as it opens', 'at its greatest height']) {
    if (size !== 'as it opens') await tallest(p);
    await p.click('.carriles-boton');
    const rows = await look();
    await p.click('#linea-menu-boton');
    const more = await look();
    await p.keyboard.press('Escape');
    for (const [name, m] of [['rows', rows], ['«…»', more]]) assert.ok(m.top >= m.bar && m.bottom <= m.foot, `${size}: the menu of ${name} is at ${m.top}–${m.bottom}, the bar ends at ${m.bar}`);
    assert.deepEqual([rows.open, more.open], ['false,true', 'true,false']);
    assert.deepEqual(rows.rows.filter((x) => more.rows.includes(x)), [], 'the two menus repeat rows');
    assert.ok(rows.rows.length > 5 && more.rows.length > 5);
  }
  await p.click('#linea-menu-boton');
  const before = (await look()).at;
  await p.keyboard.press('Escape');
  await p.evaluate(() => { window.BE.lineaEstado.regla = [48, 52]; window.BE.sucio.linea = true; window.BE.programar(); });
  await frames(p);
  await p.click('#linea-menu-boton');
  assert.deepEqual((await look()).at, before, 'the rows moved after a measure was drawn');
  await p.context().close();
});

test('a rest at an event is not the end: the button says «Pausar», one press or Space stops for good, and the message counts the events of one year', async () => {
  const p = await open(DESKTOP, 't=-842.95&v=8&sel=persona:jonas-profeta');   // 844 a.e.c. is -843 to -842
  const watch = () => p.evaluate(() => { const b = document.querySelector('#reproducir'); return { name: b.getAttribute('aria-label'), on: b.classList.contains('en-marcha'), play: window.BE.E.play, t: window.BE.E.t, said: document.querySelector('#aviso')?.textContent || '' }; });
  const toRest = async () => {
    for (let i = 0; i < 1500; i++) {
      const s = await watch();
      assert.deepEqual([s.name, s.on], ['Pausar (barra espaciadora)', true], `at ${s.t} the button does not say that it plays`);
      if (!s.play) return s;
      await p.waitForTimeout(20);
    }
    throw new Error('it never rested');
  };
  await p.click('#reproducir');
  const said = [(await toRest()).said];
  await p.waitForFunction(() => window.BE.E.play);
  said.push((await toRest()).said);
  assert.ok(said.every((x) => /\(\d+(–\d+)? de \d+ en 844 a\.e\.c\.\)$/.test(x)), said.join(' | '));
  assert.notEqual(said[0], said[1]);
  for (const stop of ['button', 'Space']) {
    if (stop === 'button') await p.click('#reproducir'); else { await p.evaluate(() => document.activeElement.blur()); await p.keyboard.press(' '); }
    const a = await watch();
    await p.waitForTimeout(2800);
    const b = await watch();
    assert.deepEqual([b.t, b.play, b.on, b.name], [a.t, false, false, 'Reproducir (barra espaciadora)'], `${stop}: it went on after the rest`);
    if (stop === 'button') { await p.click('#reproducir'); await toRest(); }
  }
  await p.context().close();
});

test('the rows are called «Filas», the kings say whose they are, and the date at the top gives both names of a month', async () => {
  const p = await open(DESKTOP, 'v=1.5&sel=evento:caida-de-babilonia');
  assert.match(await p.locator('#fecha-valor').textContent(), /^16 de tisri \(etanim\) de 539 a\.e\.c\.$|^tisri \(etanim\) de 539 a\.e\.c\.$/);
  assert.doesNotMatch(await p.locator('#linea-cursor .cursor-texto').textContent(), /\(/, 'the label of the cursor is not the short date');
  await p.click('.carriles-boton');
  const rows = await p.evaluate(() => [...document.querySelectorAll('#linea-menu .menu-carril span')].map((x) => x.textContent));
  assert.ok(rows.includes('Reyes · Jerusalén (Judá)'), rows.join(' | '));
  assert.ok(rows.some((x) => /^Reyes · Samaria.*\(Israel\)$/.test(x)), rows.join(' | '));
  assert.ok(rows.includes('Reyes · Tibní (Israel)') && !rows.includes('Reyes'), rows.join(' | '));
  const words = () => p.evaluate(() => [...document.querySelectorAll('#linea, #linea *, #linea-menu, #linea-menu *')].filter((x) => !x.closest('[hidden]')).flatMap((x) => [x.title, x.getAttribute('aria-label'), ...[...x.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data)]).filter((x) => /\bcarril|sincron/i.test(x || '')));
  const bad = await words();
  await p.click('#linea-menu-boton');
  bad.push(...await words());
  // The title of «Alto de la línea» is written in index.html.
  assert.deepEqual(bad.filter((x) => !/^Arrastra hacia arriba/.test(x)), []);
  await p.context().close();
});

test('at the scale of months a change of power falls on its day, and a bar known only to the year fades over that year', async () => {
  const p = await open(DESKTOP, 'v=1.5&sel=evento:caida-de-babilonia');
  const bars = () => p.evaluate(() => {
    const E = window.BE.E, w = document.querySelector('#pista').getBoundingClientRect(), x = (id) => w.left + ((window.BE.momentoEvento(window.BE.D.eventos.find((e) => e.id === id)) - E.vista[0]) / (E.vista[1] - E.vista[0])) * w.width;
    return { fall: x('caida-de-babilonia'), marks: Object.fromEntries(window.BE.lineaMarcas().filter((m) => m.lane === 'imperios').map((m) => [m.sel.slice(8), [m.t0, m.t1, m.cert]])),
      look: Object.fromEntries([...document.querySelectorAll('.carril[data-carril="imperios"] .m')].map((m) => { const r = m.querySelector('.m-barra').getBoundingClientRect(); return [m.dataset.sel.slice(8), { left: r.left, right: r.right, mask: m.querySelector('.m-barra').style.maskImage, text: m.textContent, name: m.getAttribute('aria-label') }]; })) };
  });
  let b = await bars();
  assert.ok(Math.abs(b.look['potencia-babilonica'].right - b.fall) < 2, `Babylon ends ${b.look['potencia-babilonica'].right - b.fall} px from its fall`);
  assert.ok(Math.abs(b.look['potencia-medopersa'].left - b.fall) < 2, `Medo-Persia starts ${b.look['potencia-medopersa'].left - b.fall} px from the fall`);
  await goTo(p, -330.5, 1.5);
  b = await bars();
  const mp = b.look['potencia-medopersa'];
  assert.match(mp.text, /aprox\./);
  assert.match(mp.mask, /transparent/);
  assert.match(mp.name, /sabemos el año, no el día/);
  await goTo(p, -330.5, 40);
  b = await bars();
  assert.doesNotMatch(b.look['potencia-medopersa'].text, /aprox\./, 'at the scale of decades the year is exact');
  assert.doesNotMatch(b.look['potencia-medopersa'].name, /no el día/);
  assert.doesNotMatch(b.look['potencia-medopersa'].mask, /transparent|rgba\(0, 0, 0, 0\)/);
  await p.context().close();
  // Nehemías in 455: he left Susa and came to Jerusalem in that year. A stay known to the month keeps its ends.
  const q = await open(DESKTOP, 't=-453.5&v=1.5&sel=persona:nehemias');
  const stays = await q.evaluate(() => [...document.querySelectorAll('.carril[data-carril="nehemias"] .m')].filter((m) => m.dataset.sel === 'persona:nehemias' && m.querySelector('.m-barra')).map((m) => [m.textContent, m.querySelector('.m-barra').style.maskImage]));
  assert.ok(stays.length >= 2, JSON.stringify(stays));
  for (const [name, mask] of stays) assert.ok(/aprox\./.test(name) && /transparent/.test(mask), `${name} has hard ends`);
  await q.context().close();
});

test('an upright tablet opens with a time line of normal height, a wide screen of 1100 px with the tall one', async () => {
  const at = async (width, height) => {
    const p = await open({ name: `${width}`, viewport: { width, height } }, 'p=Hch13:1-14:28');
    const r = await p.evaluate(() => ({ tall: document.querySelector('#app').classList.contains('linea-grande'), map: document.querySelector('.mapa').getBoundingClientRect().height / innerHeight }));
    await p.context().close();
    return r;
  };
  const tablet = await at(820, 1180), desk = await at(1440, 1100);
  note(`820x1180: map ${(tablet.map * 100).toFixed(0)} % of the height; 1440x1100: tall ${desk.tall}`);
  assert.ok(!tablet.tall && tablet.map > 1 / 3, JSON.stringify(tablet));
  assert.equal(desk.tall, true);
});

/** Is the mark of `sel` inside the panel, below the ruler and the month rows that stay under it? */
const seen = (p, sel) => p.evaluate((s) => {
  const m = document.querySelector(`#linea-filas .m[data-sel="${CSS.escape(s)}"]`), body = document.querySelector('#linea-cuerpo').getBoundingClientRect();
  const months = document.querySelector('.carril--meses:not([hidden])'), top = Math.max(document.querySelector('.linea-cabeza').getBoundingClientRect().bottom, months && getComputedStyle(months).position === 'sticky' ? months.getBoundingClientRect().bottom : 0);
  const r = m?.getBoundingClientRect();
  return !!r && r.top >= top - 1 && r.bottom <= body.bottom + 1;
}, sel);

test('what was chosen has its rows in view: the months at «Meses», the event of each stop of a story, the facts of a place', async () => {
  // The names of the rows are measured after the first paint and push down the ones below: the event stays in view.
  const e = await open(DESKTOP, 'sel=evento:destruccion-de-jerusalen-607&v=40');
  await frames(e, 10);
  const at = await e.evaluate(() => { const b = document.querySelector('#linea-cuerpo').getBoundingClientRect(), m = [...document.querySelectorAll('#linea-filas .m[aria-pressed="true"]')].map((x) => x.getBoundingClientRect())[0]; return m && { top: m.top - b.top, over: m.bottom - b.bottom }; });
  assert.ok(at && at.top > 0 && at.over <= 1, `the event opened by its address is out of view: ${JSON.stringify(at)}`);
  await e.context().close();
  const p = await open(DESKTOP, 'v=1.5&sel=evento:caida-de-babilonia');
  await tallest(p);
  assert.ok(await seen(p, 'evento:caida-de-babilonia'), 'the event is not in view');
  await p.evaluate(() => { const c = document.querySelector('#linea-cuerpo'); c.scrollTop = c.scrollHeight; });
  await frames(p);
  const months = await p.evaluate(() => { const m = document.querySelector('.carril--meses'), h = document.querySelector('.linea-cabeza').getBoundingClientRect(), r = m.getBoundingClientRect(); return { rows: m.querySelectorAll('.be-lane-label').length, below: Math.round(r.top - h.bottom), inside: r.bottom <= document.querySelector('#linea-cuerpo').getBoundingClientRect().bottom, scrolled: document.querySelector('#linea-cuerpo').scrollTop }; });
  assert.ok(months.rows >= 2 && Math.abs(months.below) <= 1 && months.inside, JSON.stringify(months));
  await p.context().close();

  const q = await open(DESKTOP, 'sel=recorrido:pedro');
  const stops = await q.evaluate(() => window.BE.D.recorridos.find((r) => r.id === 'pedro').paradas.map((x) => x.sel));
  for (let i = 6; i <= 10; i++) {
    await q.evaluate((k) => window.BE.recorridos.irA(k), i);
    await frames(q, 5);
    assert.equal(await q.evaluate(() => window.BE.recorridos.pasoDe('pedro')), i, 'the story did not reach the stop: this test proves nothing');
    // The view travels to the date first: on a busy machine that takes seconds. Then the row must stay in view.
    for (let k = 0; k < 40 && !(await seen(q, stops[i])); k++) await q.waitForTimeout(200);
    await frames(q, 10);
    assert.ok(await seen(q, stops[i]), `stop ${i + 1}: ${stops[i]} is not in view`);
  }
  await q.context().close();

  const r = await open(DESKTOP, 't=-1500.5&v=40&sel=lugar:cesarea');
  const said = await r.evaluate(() => { const b = document.querySelector('#linea-ir-sel'); return b.hidden ? '' : b.textContent.trim(); });
  assert.match(said, /^Nada de Cesarea.* a la vista →$/);
  await r.click('#linea-ir-sel');
  await frames(r, 6);
  assert.ok(await r.evaluate(() => document.querySelector('#linea-ir-sel').hidden && [...document.querySelectorAll('#linea-filas .m.resaltado')].length > 0), 'the button did not lead to a fact of the place');
  await r.context().close();
});

test('a stay says its event: on hover, for each stay of a joined mark, and on a tap', async () => {
  const p = await open(DESKTOP, 't=-575.5&v=400&carriles=daniel');
  const box = await p.evaluate(() => { const m = [...document.querySelectorAll('.carril[data-carril="daniel"] .m')].filter((x) => /^Babilonia · \d+/.test(x.textContent)); const r = m[0]?.getBoundingClientRect(); return { n: m.length, x: r?.left, w: r?.width, y: r && r.top + r.height / 2 }; });
  assert.equal(box.n, 1, '«Babilonia» is not one mark with a number');
  const said = new Set();
  for (let i = 1; i < 20; i++) { await p.mouse.move(box.x + (box.w * i) / 20, box.y); said.add(await p.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('.m')?.title || '', [box.x + (box.w * i) / 20, box.y])); }
  said.delete('');
  assert.ok(said.size >= 2, `the joined mark says only ${[...said].join(' | ')}`);
  await p.context().close();
  const q = await open(PHONE, 't=-604.5&v=8&carriles=daniel');
  // At this scale his stays are one mark, «Babilonia · 16»: a tap on it says the event of the stay under the finger.
  const stay = await q.evaluate(() => {
    const track = document.querySelector('.carril[data-carril="daniel"] .carril-pista').getBoundingClientRect(), r = document.querySelector('.carril[data-carril="daniel"] .m').getBoundingClientRect();
    const [v0, v1] = window.BE.E.vista, x = (e) => track.left + ((window.BE.momentoEvento(e) - v0) / (v1 - v0)) * track.width;
    const e = window.BE.D.eventos.find((q) => JSON.stringify(q.lugares || []).includes('"babilonia') && JSON.stringify(q.personas || []).includes('"daniel"') && x(q) > track.left + 20 && x(q) < track.right - 20);
    return e && { x: x(e), y: r.top + r.height / 2, titles: window.BE.D.eventos.map((q) => q.titulo) };
  });
  assert.ok(stay, 'no event of Daniel in Babylon in view');
  await q.touchscreen.tap(stay.x, stay.y);
  await frames(q);
  const told = await q.locator('#aviso').textContent();
  assert.ok(stay.titles.some((x) => told.includes(x)), `the tap says no event: «${told}»`);
  await q.context().close();
});

test('pinned rows look pinned and can be moved with the keyboard, and a tablet shows every pin', async () => {
  const p = await open(DESKTOP, 't=-606.5&v=40&carriles=reyes-jerusalen,jeremias-profeta,daniel');
  const order = () => p.evaluate(() => [[...window.BE.lineaEstado.fijados], window.BE.lineaCarriles().slice(0, 3).map((c) => c.id), [...document.querySelectorAll('#linea-menu .menu-fija [data-fijar]')].map((x) => x.dataset.fijar)]);
  await p.focus('.carriles-boton');
  await p.keyboard.press('Enter');
  await p.focus('#linea-menu [data-mover="-1:daniel"]');
  await p.keyboard.press('Enter');
  await frames(p);
  let want = ['reyes-jerusalen', 'daniel', 'jeremias-profeta'];
  assert.deepEqual(await order(), [want, want, want]);
  assert.equal(await p.evaluate(() => document.activeElement.dataset.mover), '-1:daniel', 'the focus left the button');
  await p.keyboard.press('Enter');
  await frames(p);
  want = ['daniel', 'reyes-jerusalen', 'jeremias-profeta'];
  assert.deepEqual(await order(), [want, want, want]);
  assert.equal(await p.evaluate(() => document.activeElement.dataset.mover), '1:daniel', 'at the top the focus does not go to «Bajar»');
  assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('.carril-pin.on path')).fill !== 'none'), true, 'the pin of a pinned row is not filled');
  await p.context().close();
  const q = await open({ name: '820', viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true }, 't=50.5&v=40');
  const hidden = await q.evaluate(() => [...document.querySelectorAll('#linea-filas .carril:not([hidden]) .carril-pin')].filter((x) => +getComputedStyle(x).opacity < 1 || !x.offsetWidth).map((x) => x.dataset.fijar));
  assert.deepEqual(hidden, []);
  await q.context().close();
});

test('«Solo lo fijado» leaves only the pinned rows, by mouse, finger and address, and «Ver todas las filas» brings the rest back (I-15)', async () => {
  const pins = ['jeremias-profeta', 'ezequiel'], address = `t=-606.5&v=40&carriles=${pins.join(',')}`;
  const rows = (p) => p.evaluate(() => window.BE.lineaCarriles().map((c) => c.id));
  const hash = (p) => p.evaluate(() => window.BE.textoHash());
  for (const screen of [DESKTOP, PHONE]) {
    const p = await open(screen, address), press = (s) => (screen.hasTouch ? p.tap(s) : p.click(s));
    const before = await rows(p);
    assert.ok(before.length > 2);
    await press('.carriles-boton');
    await p.locator('#linea-menu label', { hasText: 'Solo lo fijado' }).click();
    await frames(p);
    assert.deepEqual(await rows(p), pins, screen.name);
    assert.equal(await p.evaluate(() => document.activeElement.dataset.linea), 'solo', 'the focus left the switch');
    assert.match(await hash(p), /carriles=[^&]+&(.*&)?solo=fijadas/);
    await p.keyboard.press('Escape');
    // Somebody else chosen brings no row of their own.
    await p.evaluate(() => window.BE.seleccionar({ tipo: 'persona', id: 'daniel' }));
    await frames(p);
    assert.deepEqual(await rows(p), pins, `${screen.name}, with Daniel chosen`);
    assert.equal(await p.locator('.carriles-boton').innerText().then((x) => x.toLowerCase()), 'fijadas');
    assert.ok(await p.evaluate(() => { const s = document.querySelector('.carriles-boton > span'); return s.scrollWidth <= s.clientWidth; }), `${screen.name}: «Fijadas» is cut`);
    // The way back is on the screen when the rows are at their end, and is as large as a finger needs.
    await p.locator('#linea-todas').scrollIntoViewIfNeeded();
    const back = await p.locator('#linea-todas').boundingBox();
    assert.ok(back.x >= 0 && back.x + back.width <= screen.viewport.width && back.y + back.height <= screen.viewport.height, JSON.stringify(back));
    await press('#linea-todas');
    await frames(p);
    assert.ok((await rows(p)).length >= before.length, screen.name);
    assert.equal(await p.locator('#linea-todas').isVisible(), false);
    assert.equal(await p.evaluate(() => document.activeElement.className.includes('carriles-boton')), true, 'the focus fell to the page');
    assert.doesNotMatch(await hash(p), /solo=/);
    await p.context().close();
  }
  // A shared address opens it; the last pin taken out ends it, and an address without pins never empties the line.
  const q = await open(DESKTOP, `${address}&solo=fijadas`);
  assert.deepEqual(await rows(q), pins);
  for (const id of pins) { await q.click(`.carril-pin[data-fijar="${id}"]`); await frames(q); }
  assert.ok((await rows(q)).length > 2);
  assert.doesNotMatch(await hash(q), /solo=|carriles=/);
  await q.click('.carriles-boton');
  assert.equal(await q.locator('#linea-menu [data-linea="solo"]').count(), 0, 'the switch is offered with nothing pinned');
  await q.context().close();
  const r = await open(DESKTOP, 't=-606.5&v=40&solo=fijadas');
  assert.ok((await rows(r)).length > 2);
  await r.context().close();
});

test('«Viajes de Pablo»: the stops go down in their order, and the frame of a journey ends where the journey ends', async () => {
  const p = await open(DESKTOP, 'sel=viaje:viaje-a-roma&v=1.5');
  const rows = await p.evaluate(() => { const ms = window.BE.lineaMarcas().filter((m) => m.lane === 'pablo'), of = (n) => ms.find((m) => m.name.startsWith(n) && m.group === 1 && m.t0 > 57)?.rowWorld; return ['Mira', 'Cnido', 'Salmone', 'Bellos Puertos'].map(of); });
  note(`rows of Mira, Cnido, Salmone, Bellos Puertos: ${rows}`);
  assert.ok(rows.every((r, i) => r != null && (!i || r > rows[i - 1])), String(rows));
  await p.context().close();
  const q = await open(DESKTOP, 'sel=viaje:primer-viaje&v=8');
  const f = await q.evaluate(() => { const m = document.querySelector('#linea-filas .m[data-sel="viaje:primer-viaje"]'), s = getComputedStyle(m, '::after'), r = m.getBoundingClientRect(), b = m.querySelector('.m-barra').getBoundingClientRect(); return { left: r.left + parseFloat(s.left) - b.left, right: r.right - parseFloat(s.right) - b.right, pressed: m.getAttribute('aria-pressed') }; });
  assert.equal(f.pressed, 'true');
  assert.ok(Math.abs(f.left + 3) < 1.5 && Math.abs(f.right - 3) < 1.5, `the frame leaves the bar: ${JSON.stringify(f)}`);
  await q.context().close();
});

test('the wheel over the rows moves the rows, with Ctrl it changes the scale, and one scale button is always marked', async () => {
  const p = await open(DESKTOP, 'v=1.5&sel=evento:caida-de-samaria');
  const at = () => p.evaluate(() => ({ v: window.BE.E.vista[1] - window.BE.E.vista[0], y: document.querySelector('#linea-cuerpo').scrollTop, more: document.querySelector('#linea-cuerpo').scrollHeight - document.querySelector('#linea-cuerpo').clientHeight, on: [...document.querySelectorAll('.zoom [data-zoom]')].filter((b) => b.classList.contains('on') && b.getAttribute('aria-pressed') === 'true').length }));
  await p.evaluate(() => { document.querySelector('#linea-cuerpo').scrollTop = 0; });
  await frames(p);
  const box = await p.evaluate(() => { const r = document.querySelector('#linea-cuerpo').getBoundingClientRect(); return [r.left + r.width * 0.7, r.top + r.height * 0.7]; });
  await p.mouse.move(...box);
  const a = await at();
  assert.ok(a.more > 60, 'all the rows fit: this test proves nothing');
  await p.mouse.wheel(0, 90);
  await p.waitForTimeout(600);
  const b = await at();
  assert.ok(b.y > 0 && Math.abs(b.v - a.v) < 1e-9, `rows ${a.y} -> ${b.y}, scale ${a.v} -> ${b.v}`);
  for (let i = 0; i < 7; i++) {
    await p.keyboard.down('Control'); await p.mouse.wheel(0, 60); await p.keyboard.up('Control');
    await frames(p);
    const c = await at();
    assert.equal(c.on, 1, `${c.on} scale buttons marked at ${c.v.toFixed(2)} years`);
    if (i === 6) assert.ok(c.v > b.v * 3, `Ctrl and the wheel left the scale at ${c.v}`);
  }
  await p.context().close();
});

test('with a person open, «Suceso siguiente» goes through their events in the order of the card, one press each', async () => {
  const p = await open(DESKTOP, 't=-455.5&v=8&sel=persona:nehemias');
  const list = await p.evaluate(() => window.BE.eventsForPerson('nehemias').filter((e) => window.BE.momentoEvento(e) != null).map((e) => ({ id: e.id, n: e.orden_relato.orden, w: window.BE.ventanaEvento(e) })).sort((a, b) => a.n - b.n));
  assert.ok(list.findIndex((e) => e.id === 'nehemias-entrega-las-cartas-a-los-gobernadores') < 4, 'Ne 2:9, 10 is not among the first four');
  const eps = 0.02;
  let last = -Infinity;
  for (const e of list) {
    await p.click('#siguiente');
    const t = await p.evaluate(() => window.BE.E.t);
    assert.ok(t > last, `${e.id}: the cursor did not move`);
    assert.ok(t >= e.w[0] - eps && t <= e.w[1] + eps, `${e.id}: the cursor is at ${t}, the event at ${e.w}`);
    last = t;
  }
  await p.click('#anterior');
  assert.ok(await p.evaluate((x) => window.BE.E.t < x, last), '«Suceso anterior» does not go back');
  await p.context().close();
});

test('at 607 the event stands out at 607: its secular note is neither pressed nor the only bright mark', async () => {
  const p = await open(DESKTOP, 'v=400&sel=evento:destruccion-de-jerusalen-607');
  const sel = 'evento:destruccion-de-jerusalen-607';
  assert.ok(await seen(p, sel) || await p.evaluate((s) => [...document.querySelectorAll(`#linea-filas .m[data-sel="${s}"]:not(.m--secular)`)].some((m) => { const r = m.getBoundingClientRect(), b = document.querySelector('#linea-cuerpo').getBoundingClientRect(); return r.top >= b.top + 26 && r.bottom <= b.bottom + 1; }), sel), 'the mark at 607 is not in view');
  const marks = await p.evaluate((s) => [...document.querySelectorAll('#linea-filas .m')].filter((m) => m.dataset.sel === s || m.getAttribute('aria-pressed') === 'true').map((m) => [m.classList.contains('m--secular'), m.getAttribute('aria-pressed')]), sel);
  assert.ok(marks.some(([sec, on]) => !sec && on === 'true'), JSON.stringify(marks));
  assert.ok(marks.every(([sec, on]) => !sec || on === 'false'), `the secular note is pressed: ${JSON.stringify(marks)}`);
  assert.equal(await p.evaluate(() => document.querySelectorAll('#linea-svg .sel-regla').length), 1, 'the ruler marks the secular date too');
  await p.context().close();
});

test('a deleted date mark leaves «Deshacer» in its place, and it comes back also after a reload', async () => {
  const p = await open(DESKTOP, 't=33.2480&v=8');
  await p.click('#linea-menu-boton');
  await p.click('#linea-menu [data-linea="marcar"]');
  const saved = () => p.evaluate(() => JSON.parse(localStorage.getItem('biblical-atlas:marcadores') || JSON.stringify(Object.entries(localStorage).filter(([k]) => /marca/i.test(k)).flatMap(([, v]) => JSON.parse(v)))));
  const before = await saved();
  assert.equal(before.length, 1);
  await p.click('#linea-menu-boton');
  await p.click('#linea-menu [data-borrar-marcador]');
  assert.deepEqual(await saved(), []);
  assert.match(await p.locator('#aviso').textContent(), /^Marcador borrado/);
  assert.equal(await p.evaluate(() => document.activeElement.textContent), 'Deshacer', 'the focus is not on «Deshacer»');
  await p.keyboard.press('Enter');
  assert.deepEqual(await saved(), before);
  await p.reload();
  await p.waitForSelector('#linea-menu-boton');
  assert.deepEqual(await saved(), before);
  await p.context().close();
});

test('the time line by keyboard and screen reader: a pin keeps the focus, the ruler has the keys of a slider, Tab goes to the chosen mark, and playback says little', async () => {
  const p = await open(DESKTOP, 't=50.5&v=40');
  await p.focus('.carril-pin[data-fijar="eras"]');
  const pinned = [];
  for (let i = 0; i < 2; i++) {
    await p.keyboard.press('Enter');
    await frames(p);
    pinned.push(await p.evaluate(() => [document.activeElement.dataset.fijar, window.BE.lineaEstado.fijados.includes('eras')]));
  }
  assert.deepEqual(pinned, [['eras', true], ['eras', false]]);
  await p.focus('#pista');
  const t = () => p.evaluate(() => { const E = window.BE.E; return { t: E.t, seen: E.t >= E.vista[0] && E.t <= E.vista[1] }; });
  await p.keyboard.press('PageDown');
  await frames(p);
  assert.ok(Math.abs((await t()).t - 40.5) < 0.01, JSON.stringify(await t()));
  for (const [key, want] of [['Home', 'T_MIN'], ['End', 'T_MAX']]) {
    await p.keyboard.press(key);
    await frames(p);
    const at = await t();
    assert.ok(Math.abs(at.t - await p.evaluate((k) => window.BE[k], want)) < 1e-6 && at.seen, `${key}: ${JSON.stringify(at)}`);
  }
  const nameless = await p.evaluate(() => [...document.querySelectorAll('#linea-filas svg, #linea-filas [role="img"], #carriles svg')].filter((x) => x.getAttribute('aria-hidden') !== 'true' && !x.closest('[aria-hidden="true"]') && !x.getAttribute('aria-label')).map((x) => x.outerHTML.slice(0, 80)));
  assert.deepEqual(nameless, []);
  await p.context().close();

  const q = await open(DESKTOP, 'sel=evento:dioses-en-listra');
  await q.focus('#pista');
  await q.keyboard.press('Tab');
  assert.equal(await q.evaluate(() => document.activeElement.dataset.sel), 'evento:dioses-en-listra');
  await q.context().close();

  const r = await open(DESKTOP, 't=29.5&v=40');
  const said = await r.evaluate(async () => {
    const a = document.querySelector('#aviso'), out = [];
    a.textContent = '';
    new MutationObserver(() => out.push([a.textContent, a.getAttribute('aria-live'), window.BE.E.play])).observe(a, { childList: true, characterData: true, subtree: true });
    document.querySelector('#reproducir').click();
    await new Promise((ok) => setTimeout(ok, 5000));
    return out;
  });
  note(`5 s of playback: ${JSON.stringify(said)}`);
  assert.ok(said.length >= 1 && said.length <= 3, `${said.length} messages in 5 s`);
  assert.ok(said.every(([, live, playing]) => !playing || live === 'off'), 'a passing event is announced');
  await r.context().close();
});

test('Escape in a menu closes it from a checkbox and from the list of people, gives the focus back and keeps what is chosen', async () => {
  const p = await open(DESKTOP, 't=-606.5&v=40&sel=evento:destruccion-de-jerusalen-607');
  const look = () => p.evaluate(() => ({ open: !document.querySelector('#linea-menu').hidden, focus: document.activeElement.id || document.activeElement.className, sel: window.BE.selTexto(window.BE.E.sel) }));
  for (const [opener, control, focus] of [['#linea-menu-boton', '[data-linea="marcar"]', 'linea-menu-boton'], ['.carriles-boton', '[data-linea="secular"]', 'carriles-boton'], ['.carriles-boton', 'select', 'carriles-boton']]) {
    await p.click(opener);
    await p.focus(`#linea-menu ${control}`);
    await p.keyboard.press('Escape');
    assert.deepEqual(await look(), { open: false, focus, sel: 'evento:destruccion-de-jerusalen-607' }, `${opener} ${control}`);
  }
  await p.keyboard.press('Escape');
  assert.equal((await look()).sel, '', 'with no menu open, Escape lets go of what is chosen');
  await p.context().close();
});

test('a measure left half done, with Escape from elsewhere or with «Quitar la medida», leaves no date behind for the next one', async () => {
  const p = await open(DESKTOP, 't=-606.5&v=40&sel=evento:destruccion-de-jerusalen-607');
  const at = (t) => p.evaluate((x) => window.BE.setT(x), t);
  const look = () => p.evaluate(() => { const L = window.BE.lineaEstado; return { mode: L.modoRegla, cursor: document.querySelector('#pista').classList.contains('modo-regla'), span: L.regla, sel: window.BE.selTexto(window.BE.E.sel) }; });
  const measure = async () => { await p.click('#linea-menu-boton'); await p.click('#linea-menu [data-linea="regla"]'); };
  const ways = {
    'Escape from the play button': async () => { await p.focus('#reproducir'); await p.keyboard.press('Escape'); },
    'Quitar la medida': measure,
  };
  for (const [name, leave] of Object.entries(ways)) {
    await at(-606.5);
    await measure();
    await p.keyboard.press('Enter');
    await leave();
    assert.deepEqual(await look(), { mode: false, cursor: false, span: null, sel: 'evento:destruccion-de-jerusalen-607' }, name);
    await at(-586.5);
    await measure();
    await p.keyboard.press('Enter');
    const s = await look();
    assert.ok(s.mode && s.span[0] === s.span[1], `${name}: the first Enter of the next measure closed one from the old date: ${JSON.stringify(s)}`);
    await p.keyboard.press('Escape');
  }
  await p.context().close();
});

test('opening the menu «Estudio», a reading or a story ends the ruler, so the first Escape is for what is open', async () => {
  const p = await open(DESKTOP, 't=-606.5&v=40');
  const ruler = () => p.evaluate(() => ({ mode: window.BE.lineaEstado.modoRegla, cursor: document.querySelector('#pista').classList.contains('modo-regla'), span: window.BE.lineaEstado.regla }));
  const start = async () => {
    await p.click('#linea-menu-boton');
    await p.click('#linea-menu [data-linea="regla"]');
    await p.keyboard.press('Enter');
    assert.equal((await ruler()).mode, true);
  };
  const closed = { mode: false, cursor: false, span: null };
  await start();
  await p.click('#estudio-boton');
  assert.deepEqual(await ruler(), closed, 'the menu «Estudio»');
  await p.keyboard.press('Escape');
  assert.equal(await p.evaluate(() => document.querySelector('#estudio-menu').hidden), true, 'the first Escape did not close the menu');
  for (const [name, view, go] of [['a reading', '#vista-lectura', () => window.BE.lectura.abrir('hch-1')], ['a story', '#follow', () => window.BE.seleccionar(window.BE.parseSel(`recorrido:${window.BE.D.recorridos[0].id}`))]]) {
    await start();
    await p.evaluate(go);
    await p.waitForFunction((v) => !document.querySelector(v).hidden, view);
    await frames(p);
    assert.deepEqual(await ruler(), closed, name);
  }
  await p.context().close();
});

test('«Medir entre dos fechas»: its instruction goes with it, after the second Enter Escape takes the measure away, and any window ends it (NEW-07)', async () => {
  const p = await open(DESKTOP, 't=-606.5&v=40&leer=2re-25');
  const look = () => p.evaluate(() => { const L = window.BE.lineaEstado, n = document.querySelector('#aviso'); return { mode: L.modoRegla, span: !!L.regla, hint: !n.hidden && /pulsa Intro/.test(n.textContent) }; });
  const start = async () => { await p.click('#linea-menu-boton'); await p.click('#linea-menu [data-linea="regla"]'); assert.deepEqual(await look(), { mode: true, span: false, hint: true }); };
  const gone = { mode: false, span: false, hint: false };
  await start();
  await p.keyboard.press('Enter');
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('Enter');
  assert.deepEqual(await look(), { mode: false, span: true, hint: false }, 'measured');
  await p.keyboard.press('Escape');
  assert.deepEqual(await look(), gone, 'Escape after the second Enter');
  await start();
  await p.keyboard.press('Escape');
  assert.deepEqual(await look(), gone, 'Escape at once');
  assert.equal(await p.evaluate(() => window.BE.lectura.abierta), true, 'Escape closed the reading that was open before the ruler');
  for (const [name, go, shut] of [
    ['«Ayuda»', () => window.BE.openHelp(), () => window.BE.closeHelp()],
    ['«Compartir o imprimir»', () => document.querySelector('#vista-lectura [data-share-view]').click(), () => window.BE.shareMenu.close()],
    ['a dialog', () => { const d = document.body.appendChild(document.createElement('dialog')); d.id = 'test-dialog'; d.showModal(); }, () => document.querySelector('#test-dialog').remove()],
    ['a relation', () => window.BE.conexion.abrir(null, null), () => window.BE.conexion.cerrar?.()],
  ]) {
    await start();
    await p.evaluate(go);
    await frames(p);
    assert.deepEqual(await look(), gone, name);
    await p.evaluate(shut);
  }
  await p.context().close();
});

test('the mouse over a mark measures the page once when it enters a joined mark, never over another, and a joined mark still names the stay under it', async () => {
  const p = await open(DESKTOP, 't=-575.5&v=400&carriles=daniel');
  const s = await p.evaluate(() => {
    const track = document.querySelector('#pista'), read = Element.prototype.getBoundingClientRect;
    const marks = window.BE.lineaMarcas().filter((m) => m.visible).map((m) => ({ stays: m.estancias, b: document.querySelector(`#linea-filas .m[data-id="${CSS.escape(m.id)}"]`) })).filter((m) => m.b);
    let reads = 0;
    Element.prototype.getBoundingClientRect = function () { if (this === track) reads++; return read.call(this); };
    const over = (b, n) => { const r = read.call(b), titles = new Set(); reads = 0; const t0 = performance.now(); for (let k = 0; k < n; k++) { b.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: r.left + ((k + 0.5) / n) * r.width, clientY: r.top + 5 })); titles.add(b.title); } return { reads, titles: titles.size, usPerMove: Math.round((performance.now() - t0) / n * 1000) }; };
    const joined = marks.filter((m) => m.stays > 1).sort((a, b) => read.call(b.b).width - read.call(a.b).width)[0], plain = marks.find((m) => m.stays === 1);
    const out = { joined: over(joined.b, 400), plain: over(plain.b, 400) };
    Element.prototype.getBoundingClientRect = read;
    return out;
  });
  note(`mouse over marks: ${JSON.stringify(s)}`);
  assert.equal(s.plain.reads, 0);
  assert.equal(s.joined.reads, 1);
  assert.ok(s.joined.titles > 1, 'the joined mark always says the same stay');
  await p.context().close();
});

test('with a journey chosen, its bar plays from stop to stop, also when it is not one of Paul: Jonah at Jope and at Nineveh', async () => {
  const p = await open(DESKTOP, 't=-842.95&v=8&sel=viaje:viaje-de-jonas');
  const stops = await p.evaluate(() => window.BE.paradasDe(window.BE.D.viajes.find((v) => v.id === 'viaje-de-jonas')).map((s) => [s.lugar.nombre, s.key, s.a, s.b]));
  assert.deepEqual(stops.map(([name]) => name), ['Jope', 'Nínive']);
  await p.click('#follow [data-follow="play"]');
  for (const [name, key, a, b] of stops) {
    await p.waitForFunction((k) => window.BE.E.sel?.id === k, key, { timeout: 15000 });
    await frames(p);
    const s = await p.evaluate(() => ({ t: window.BE.E.t, said: document.querySelector('#follow-said').textContent, line: window.BE.E.play }));
    assert.ok(s.t >= a - 1e-4 && s.t <= b + 1e-4, `it is at ${s.t}, ${name} lasts from ${a} to ${b}`);
    assert.ok(s.said.endsWith(name) && !s.line, JSON.stringify(s));
  }
  await p.context().close();
});

test('the button to what lies out of view is measured when it changes place, not on each frame of a drag, and never covers the date', async () => {
  const p = await open(DESKTOP, 't=-1500.5&v=40&sel=lugar:cesarea');
  // The texts of the detail and the letters paint the rows once more when they come, and the button with them. On a slow
  // machine they came during the drag.
  await p.waitForFunction(() => window.BE.chunks.ready() && document.fonts.status === 'loaded', null, { timeout: 60000 });
  await frames(p, 20);
  const r = await p.evaluate(async () => {
    const b = document.querySelector('#linea-ir-sel'), read = b.getBoundingClientRect, BE = window.BE, [v0, v1] = BE.E.vista;
    let reads = 0, covered = 0, moved = 0;
    b.getBoundingClientRect = function () { reads++; return read.call(this); };
    const go = async (from, to, n) => {
      reads = 0;
      const places = new Set();
      for (let k = 0; k < n; k++) {
        BE.setT(from + ((to - from) * k) / (n - 1));
        await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
        const a = read.call(b), f = document.querySelector('#linea-cursor .cursor-bandera').getBoundingClientRect();
        if (a.left < f.right && a.right > f.left && a.top < f.bottom && a.bottom > f.top) covered++;
        places.add(Math.round(a.left));
      }
      moved += places.size - 1;
      return reads;
    };
    const far = await go(v0 + 8, v0 + 20, 25), across = await go(v0 + 20, v1 - 0.5, 40);
    return { shown: !b.hidden, far, across, covered, moved, still: BE.E.vista[0] === v0 };
  });
  note(`measures of the button in a drag: ${JSON.stringify(r)}`);
  assert.ok(r.shown && r.still && r.moved >= 1, `this drag proves nothing: ${JSON.stringify(r)}`);
  assert.equal(r.far, 0, 'it was measured while the date was far from it');
  assert.ok(r.across <= 3, `measured ${r.across} times`);
  assert.equal(r.covered, 0, 'it covered the date');
  await p.context().close();
});

test('on a phone, the button of a place with nothing in view shows its whole name, also in large text, and does not cover the date', async () => {
  for (const [place, large] of [['cesarea', false], ['cesarea', true], ['antioquia-de-pisidia', false], ['antioquia-de-pisidia', true], ['tesalonica', true]]) {
    const p = await open({ name: '390', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, `t=-1500.5&v=40&sel=lugar:${place}`);
    if (large) await p.evaluate(() => window.BE.ponerPreferencia('letra-grande', true));
    await frames(p, 20);
    const s = await p.evaluate(() => {
      const b = document.querySelector('#linea-ir-sel'), n = b.querySelector('.boton-nombre'), r = b.getBoundingClientRect(), f = document.querySelector('#linea-cursor .cursor-bandera').getBoundingClientRect(), box = document.querySelector('#linea').getBoundingClientRect();
      const range = document.createRange(); range.selectNodeContents(n);
      const words = [...range.getClientRects()];
      return { hidden: b.hidden, name: n.textContent, want: window.BE.nombreSel(window.BE.E.sel), label: b.getAttribute('aria-label'), arrow: /[←→]/.test(b.textContent),
        cut: words.some((w) => w.left < r.left || w.right > r.right || w.top < r.top - 1 || w.bottom > r.bottom + 1) || n.scrollWidth > n.clientWidth + 1 || r.bottom > box.bottom + 1,
        onDate: r.left < f.right && r.right > f.left && r.top < f.bottom && r.bottom > f.top };
    });
    const why = `${place}${large ? ', large text' : ''}: ${JSON.stringify(s)}`;
    assert.ok(!s.hidden && s.arrow && !s.cut && !s.onDate, why);
    assert.ok(s.name.includes(s.want), why);
    assert.match(s.label, /^Nada de .+ a la vista\. /, why);
    await p.context().close();
  }
});

test('on a phone, the longest names of a place with nothing in view stay on the screen and off the names of rows and marks', async () => {
  for (const width of [360, 390]) {
    const p = await open({ name: String(width), viewport: { width, height: width === 360 ? 740 : 844 }, isMobile: true, hasTouch: true }, 't=-1500.5&v=40');
    // Wider: on Linux the letters take some more, and the name of Betania one line more.
    for (const [large, wider] of [[false, false], [true, false], [false, true]]) {
      await p.evaluate((on) => window.BE.ponerPreferencia('letra-grande', on), large);
      if (wider) await p.addStyleTag({ content: '#linea-ir-sel .boton-nombre { font-stretch: 100%; word-spacing: 1px; padding-inline: 1px; font-size: 1.03em; }' });
      for (const place of ['region-al-oeste-del-eufrates', 'betania-del-otro-lado-del-jordan', 'llanuras-deserticas-de-jerico']) {
        await p.evaluate((id) => { const B = window.BE; B.seleccionar(null); B.seleccionar(B.parseSel(`lugar:${id}`)); }, place);
        await frames(p, 8);
        await p.evaluate(() => { const B = window.BE; B.setT(-1500.5); B.E.vista = [-1516.5, -1476.5]; B.sucio.linea = true; B.programar(); });
        await frames(p, 8);
        const s = await p.evaluate(() => {
          const b = document.querySelector('#linea-ir-sel'), r = b.getBoundingClientRect(), foot = document.querySelector('#linea').getBoundingClientRect().bottom;
          const over = [...document.querySelectorAll('#linea-filas .m-nombre .t, #linea-filas .be-lane-label > :is(.carril-nombre, span)')].filter((x) => { const a = x.getBoundingClientRect(); return a.width && a.left < r.right - 1 && a.right > r.left + 1 && a.top < r.bottom - 1 && a.bottom > r.top + 1; }).map((x) => x.textContent);
          return { shown: !b.hidden, below: Math.round(r.bottom - foot), over };
        });
        const why = `${width}${large ? ' large' : wider ? ' wider' : ''} ${place}: ${JSON.stringify(s)}`;
        assert.ok(s.shown && s.below <= 0, why);
        assert.deepEqual(s.over, [], why);
      }
    }
    await p.context().close();
  }
});

test('no line of the ruler crosses a date, in normal and large text, and the years keep their dates as the view moves', async () => {
  for (const [screen, large] of [[DESKTOP, false], [DESKTOP, true], [PHONE, false], [PHONE, true]]) {
    const p = await open(screen);
    if (large) await p.evaluate(() => window.BE.ponerPreferencia('letra-grande', true));
    const r = await p.evaluate(async () => {
      const BE = window.BE, crossed = [], blank = [];
      let seen = 0;
      for (const t of [-1500.5, 50.5]) for (const v of [4125, 1000, 400, 150, 40, 20, 8, 4, 1.5, 0.6, 0.12]) for (const step of [0, 0.13]) {
        BE.setT(t);
        const v0 = Math.max(BE.T_MIN, Math.min(BE.T_MAX - v, t - (0.4 - step) * v));
        BE.E.vista = [v0, v0 + v]; BE.sucio.linea = true; BE.programar();
        await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
        const lines = [...document.querySelectorAll('#pista .tick-mayor')].map((l) => l.getBoundingClientRect()), dates = [...document.querySelectorAll('#pista .tick-texto')].map((x) => [x.textContent, x.getBoundingClientRect()]);
        seen += dates.length;
        for (const [name, d] of dates) for (const l of lines) if (l.left > d.left - 1 && l.left < d.right + 1 && l.top < d.bottom - 2) crossed.push(`${v}: ${name}`);
        if (v <= 1000 && v >= 20 && dates.length < lines.length) blank.push(`${v}: ${lines.length - dates.length}`);
      }
      return { crossed, blank, seen };
    });
    note(`${screen.name}${large ? ' large' : ''}: ${r.seen} dates on the ruler, ${r.crossed.length} crossed, blank ${r.blank.join(', ') || 'none'}`);
    assert.ok(r.seen > 40, `only ${r.seen} dates`);
    assert.deepEqual(r.crossed, [], `${screen.name}${large ? ' large' : ''}`);
    assert.deepEqual(r.blank, [], `${screen.name}${large ? ' large' : ''}: years without their date`);
    await p.context().close();
  }
});

test('the page calls the rows «filas», as their menu does, and no title or name says «carriles» or «Sincronía»', () => {
  const html = fs.readFileSync(path.join(ROOT, 'site/index.html'), 'utf8');
  const said = [...html.matchAll(/(?:title|aria-label|placeholder)="([^"]*)"/g)].map((m) => m[1]);
  assert.ok(said.some((s) => /más filas/.test(s)));
  assert.deepEqual(said.filter((s) => /carril|sincron/i.test(s)), []);
});

test('no rule is left for the speed, «Sobre las fechas» or the chronology in the bar, which are not there any more', () => {
  const css = ['linea.css', 'base.css', 'tactil.css'].map((f) => fs.readFileSync(path.join(ROOT, 'site/css', f), 'utf8')).join('\n');
  assert.deepEqual(css.match(/fechas-boton|cronologia|\.linea-barra (?:\.velocidad|\.fechas)|data-compacta="3"\] :is\(\.velocidad/g), null);
  assert.match(css, /\.velocidad\.manual/, 'the speed of the menu «…» lost its rules');
});

test('moving the date ends a rest: the button says «Reproducir» and the first Space plays', async () => {
  const p = await open(DESKTOP, 't=-842.95&v=8&sel=persona:jonas-profeta');
  const [stop] = await p.evaluate(() => window.BE.paradasDe(window.BE.D.viajes.find((v) => v.id === 'viaje-de-jonas')).map((s) => s.a));
  const look = () => p.evaluate(() => { const b = document.querySelector('#reproducir'); return { play: window.BE.E.play, green: b.classList.contains('en-marcha'), label: b.getAttribute('aria-label') }; });
  await p.evaluate((t) => window.BE.setT(t), stop - 0.03);
  await frames(p);
  await p.click('#reproducir');
  // In the frame of the rest itself: a rest lasts a second and a half, less than a slow machine may take to come back.
  const s = await p.evaluate(() => new Promise((ok, no) => {
    const end = performance.now() + 15000, b = document.querySelector('#reproducir');
    const wait = () => {
      if (performance.now() > end) { no(new Error('it never rested')); return; }
      if (window.BE.E.play || !b.classList.contains('en-marcha')) { requestAnimationFrame(wait); return; }
      const rest = b.getAttribute('aria-label');
      window.BE.setT(window.BE.E.t + 0.5);
      requestAnimationFrame(() => requestAnimationFrame(() => ok({ rest, after: b.getAttribute('aria-label'), green: b.classList.contains('en-marcha') })));
    };
    requestAnimationFrame(wait);
  }));
  assert.deepEqual(s, { rest: 'Pausar (barra espaciadora)', after: 'Reproducir (barra espaciadora)', green: false });
  await p.evaluate(() => document.activeElement?.blur());
  await p.waitForTimeout(2800);   // longer than any rest: it does not go on by itself from the new date
  assert.equal((await look()).play, false, 'the old rest started playback again');
  await p.keyboard.press('Space');
  await frames(p);
  assert.equal((await look()).play, true, 'the first Space did not play');
  await p.context().close();
});

test('a place opened has a stay in it in view, by its address and from another date, and no row is cut at the foot', async () => {
  for (const screen of [DESKTOP, PHONE]) {
    const p = await open(screen, 'sel=lugar:corinto');
    const look = () => p.evaluate(() => {
      const body = document.querySelector('#linea-cuerpo').getBoundingClientRect(), head = document.querySelector('.linea-cabeza').getBoundingClientRect().bottom;
      const names = [...document.querySelectorAll('#linea-filas .m')].map((m) => ({ name: m.textContent, r: m.querySelector('.m-nombre .t').getBoundingClientRect() }));
      return { place: names.filter((x) => /^Corinto/.test(x.name) && x.r.top >= head - 1 && x.r.bottom <= body.bottom + 1).length, cut: names.filter((x) => x.r.top < body.bottom - 4 && x.r.bottom > body.bottom + 1 && x.r.right > body.left).map((x) => x.name) };
    });
    const settled = async () => { for (let k = 0; k < 40 && !(await look()).place; k++) await p.waitForTimeout(200); await frames(p, 10); return look(); };
    let s = await settled();
    assert.ok(s.place, `${screen.name}: opened by its address, Corinto is not in view`);
    if (screen === DESKTOP) assert.deepEqual(s.cut, [], 'opened by its address, a row is cut');
    await p.evaluate(() => { const B = window.BE; B.seleccionar(null); B.setT(-606.5); B.seleccionar(B.parseSel('evento:destruccion-de-jerusalen-607')); });
    await frames(p, 20);
    await p.evaluate(() => window.BE.seleccionar(window.BE.parseSel('lugar:corinto')));
    // The date goes to a date in which Corinto has something (e9e62614), so there is nothing to lead to.
    s = await settled();
    assert.ok(s.place, `${screen.name}: opened from another date, Corinto is not in view`);
    assert.equal(await p.locator('#linea-ir-sel').isVisible(), false, `${screen.name}: the line says that nothing of Corinto is in view`);
    await p.context().close();
  }
});

test('a name above that is measured late moves the rows a story brought, and cuts none of them', async () => {
  const p = await open(DESKTOP, 'sel=recorrido:pedro&paso=4');
  const rows = () => p.evaluate(() => {
    const body = document.querySelector('#linea-cuerpo'), r = body.getBoundingClientRect(), end = r.top + body.clientHeight;
    const marks = [...document.querySelectorAll('#linea-filas .carril[data-carril="sucesos"] .m')].map((e) => e.getBoundingClientRect());
    return { top: body.scrollTop, cut: marks.filter((m) => m.top < end - 3 && m.bottom > end + 3).length };
  });
  await p.waitForTimeout(1300);   // the row of the stop is brought again for one second only
  await p.evaluate(() => { window.BE.sucio.linea = true; window.BE.programar(); });
  await frames(p, 4);
  const before = await rows();
  assert.ok(before.top > 0 && before.cut === 0, JSON.stringify(before));
  // The names are measured again when the width changes: one of them now needs 9 px more.
  await p.evaluate(() => { const name = document.querySelector('.carril[data-carril="reyes-iturea"] .carril-rotulo').firstElementChild; name.style.minHeight = `${name.closest('.carril').offsetHeight + 9}px`; });
  await p.setViewportSize({ width: 1439, height: 900 });
  await frames(p, 6);
  const after = await rows();
  assert.equal(after.cut, 0, JSON.stringify({ before, after }));
  assert.equal(after.top, before.top + 9);
  await p.context().close();
});

test('a row pinned above the months lets them go from the top', async () => {
  const p = await open(DESKTOP, 'v=1.5&sel=evento:caida-de-babilonia');
  await tallest(p);
  const months = () => p.evaluate(() => { const m = document.querySelector('.carril--meses'); return [m.classList.contains('meses-fijos'), m.style.top !== '']; });
  assert.deepEqual(await months(), [true, true]);
  await p.evaluate(() => document.querySelector('.carril-pin[data-fijar="imperios"]').click());
  await frames(p);
  assert.deepEqual(await months(), [false, false]);
  await p.context().close();
});
