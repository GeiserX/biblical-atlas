// Accessibility guard: axe-core (WCAG 2.2 A and AA rules) over every view of the site, at 1440 x 900 and 430 x 932, in
// the light theme, with the browser asking for a dark theme, and in meeting mode. Any violation fails, unless ALLOW
// below names it with its reason. Run from the root of the repository, after `python3 scripts/build.py`:
//
//   npm install --prefix /tmp/pw playwright-core@1.63.0 @axe-core/playwright@4.13.0 axe-core@4.13.0
//   PLAYWRIGHT_MODULE_DIR=/tmp/pw/node_modules node --test --test-concurrency=1 tests/site/accesibilidad.test.mjs
//
// PLAYWRIGHT_MODULE_DIR (or PLAYWRIGHT_CORE, whose parent folder is used) is the node_modules folder that holds both
// playwright-core and @axe-core/playwright. BE_SITE_DIR=<dir> tests another copy of the site. BE_AXE_REPORT=<file>
// writes every violation found, allowed or not, one JSON line each, for the tables of a review. Hosts other than the
// local server and unpkg.com (MapLibre) are blocked: the map draws its own relief, and its controls are scanned too.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SITE_DIR = path.resolve(process.env.BE_SITE_DIR || path.join(ROOT, 'site'));
const REPORT = process.env.BE_AXE_REPORT || '';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SCREENS = {
  1440: { viewport: { width: 1440, height: 900 } },
  430: { viewport: { width: 430, height: 932 }, isMobile: true, hasTouch: true },
};
// The site has one dark look, meeting mode. «oscuro» is a browser that asks for a dark theme (prefers-color-scheme):
// the site does not follow it, and the scan proves nothing breaks when it is asked.
const THEMES = ['claro', 'oscuro', 'reunión'];

/** What axe may report and the guard lets pass, each with its reason. `rule` is the axe rule id; `when` reads what
    the page says of the element (`facts`, below); `views` (optional) limits it to some views. Nothing else passes. */
const ALLOW = [
  { rule: 'target-size', when: (f) => f.marker && f.big,
    reason: 'A map marker whose own button is 24 x 24 px or more, partly or wholly covered by neighbours (close places) or '
      + 'by what floats over the map (the sheet, a card); axe throws on the wholly covered ones (see axe(), below). Its '
      + 'place fixes where it goes: WCAG 2.5.8 counts map pins as essential. '
      + 'A click where zones overlap goes to the nearest point (marcaCercana). A marker under 24 px still fails, and so '
      + 'does a control that a marker covers: axe reports it on the control.' },
];

/** What an allowlist entry can ask of a reported element, measured in the page: `marker`, it is a MapLibre marker
    (a point, a name or a number drawn on the map); `big`, its own box is 24 x 24 px or more. `covers` (for the report)
    is what axe names as covering it or near it. A target that is not a selector (a measured mark, «.cal-nada #3») has
    no facts. */
const facts = (page, nodes) => page.evaluate((nodes) => nodes.map(({ target, related }) => {
  const q = (t) => { try { return document.querySelector(t); } catch { return null; } };
  const el = q(target);
  if (!el) return {};
  const r = el.getBoundingClientRect();
  return { marker: !!el.closest('.maplibregl-marker'), big: r.width >= 23.95 && r.height >= 23.95, covers: related };
}), nodes);

// ---------------------------------------------------------------------------
// Browser, axe and server
// ---------------------------------------------------------------------------
function requireFrom() {
  const dirs = [process.env.PLAYWRIGHT_MODULE_DIR, process.env.PLAYWRIGHT_CORE && path.dirname(path.resolve(process.env.PLAYWRIGHT_CORE))].filter(Boolean);
  const reqs = dirs.map((d) => createRequire(path.join(path.resolve(d), 'index.js')));
  reqs.push(createRequire(import.meta.url));
  return (name) => {
    for (const r of reqs) { try { return r(name); } catch { /* next */ } }
    throw new Error(`${name} not found: set PLAYWRIGHT_MODULE_DIR to a node_modules folder that holds playwright-core and @axe-core/playwright`);
  };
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

let browser, server, base, AxeBuilder;
before(async () => {
  if (!fs.existsSync(path.join(SITE_DIR, 'data.json'))) throw new Error(`${SITE_DIR}/data.json is missing: run python3 scripts/build.py first`);
  const req = requireFrom();
  const { chromium } = req('playwright-core');
  ({ AxeBuilder } = req('@axe-core/playwright'));
  server = await serve(SITE_DIR);
  base = `http://127.0.0.1:${server.address().port}/`;
  const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  try { browser = await chromium.launch({ headless: true, args }); }
  catch { browser = await chromium.launch({ headless: true, args, channel: 'chrome' }); }
  if (REPORT) fs.writeFileSync(REPORT, '');
});
after(async () => { await browser?.close(); server?.close(); });

// ---------------------------------------------------------------------------
// The views
// ---------------------------------------------------------------------------
/** Waits for the app to settle: data in, map loaded and still, no card «Cargando…», two painted frames. */
async function settle(page) {
  await page.waitForFunction(() => window.BE?.D && window.__be, null, { timeout: 60000 });
  await page.waitForFunction(() => { const m = window.__be.map; return m ? m.loaded() && !m.isMoving() : window.BE.portada.abierta; }, null, { timeout: 60000 }).catch(() => {});   // the map comes after the data, except under the landing page
  await page.waitForFunction(() => window.BE.portada.abierta || !document.querySelector('#panel-cuerpo[aria-busy], #panel-cuerpo :is([aria-busy="true"], [data-place-videos], [data-person-videos], [data-chapter-videos])'), null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(500);
  await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
}
const app = (hash, then) => async (page) => {
  await page.goto(`${base}index.html${hash ? `#${hash}` : ''}`, { waitUntil: 'domcontentloaded' });
  await settle(page);
  if (then) { await then(page); await settle(page); }
};
const plain = (file) => async (page) => {
  await page.goto(`${base}${file}`, { waitUntil: 'load' });
  await page.waitForTimeout(400);
};
const TOUR = 'sel=recorrido:cartas-y-ciudades';
const VIEWS = [
  { name: 'portada', open: app('') },
  { name: 'ficha de persona', open: app('sel=persona:pablo&t=50.3000') },
  { name: 'ficha de lugar', open: app('sel=lugar:corinto&t=50.3000') },
  { name: 'línea de tiempo', open: app('sel=viaje:segundo-viaje&t=50.3000&linea=grande') },
  { name: 'grafo', open: app('grafo=pablo&t=50.3000') },
  { name: 'lectura', open: app('leer=hch-16') },
  // On the phone the tour card is one line, and a tap opens it whole; at 1440 it is always whole.
  { name: 'recorrido', open: app(TOUR) },
  { name: 'recorrido abierto', screens: ['430'], open: app(TOUR, (p) => p.locator('[data-recorrido-abrir]').click()) },
  { name: 'búsqueda', open: app('t=50.3000', async (p) => {
    await p.evaluate(() => document.querySelector('#q').focus());
    await p.keyboard.type('Pablo', { delay: 10 });
    await p.waitForFunction(() => document.querySelectorAll('#resultados [role="option"]').length > 2, null, { timeout: 10000 });
  }) },
  // A passage nothing cites opens its chapter card with a line that says so; one that does not read gets a notice.
  { name: 'pasaje sin coincidencias', open: app('p=Snt1:5') },
  // A place whose site is not known: its «?» marks.
  { name: 'lugar incierto', open: app('sel=lugar:tarsis&t=-1000.5000') },
  { name: 'aviso de un enlace a un pasaje', open: app('p=Hch16:1,5') },
  { name: 'calendario', open: plain('calendario.html') },
  { name: 'acerca de', open: plain('acerca.html') },
];

// ---------------------------------------------------------------------------
// The scan
// ---------------------------------------------------------------------------
const used = new Set();
const marksSeen = new Set();   // the MARKS selectors measured at least once: a renamed class would measure nothing
let scans = 0;
const allowedBy = (v, view, f) => ALLOW.find((a) => a.rule === v.id && (!a.views || a.views.includes(view)) && a.when(f));

/** axe leaves undecided the contrast of text whose background it cannot read: the cards that float over the map, the
    names of the map. This measures the HTML text among them: its colour over the background colours of the element and
    its ancestors, composited, and where they stay translucent down to the map, over white and over black, keeping the
    worse. Not measured: names on the map itself (MapLibre markers carry a halo, not a background), SVG text, whose
    background is another shape, text painted over a ::before or ::after (the shapes of the graph's nodes) or a
    gradient, and marks that are not letters or digits (a «·» in an empty cell): those that carry meaning are in MARKS
    and measured apart, every element of each selector, against 3:1 (WCAG 1.4.11). Returns every measure. */
const MARKS = ['.cal-nada'];
const measure = (page, targets, marks = []) => page.evaluate(([targets, marks]) => {
  const parse = (c) => {
    let m = /^rgba?\(([^)]+)\)$/.exec(c);
    if (m) { const p = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat); return [p[0], p[1], p[2], p[3] ?? 1]; }
    m = /^color\(srgb ([^)]+)\)$/.exec(c);
    if (m) { const p = m[1].split(/[\s/]+/).filter(Boolean).map(parseFloat); return [p[0] * 255, p[1] * 255, p[2] * 255, p[3] ?? 1]; }
    return null;
  };
  const over = (a, b) => { const al = a[3] + b[3] * (1 - a[3]); return al ? [0, 1, 2].map((i) => (a[i] * a[3] + b[i] * b[3] * (1 - a[3])) / al).concat(al) : [0, 0, 0, 0]; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const canvas = document.querySelector('#mapa-gl canvas');
  const out = [];
  const items = targets.map((t) => ({ t, el: document.querySelector(t), mark: '' }))
    .concat(marks.flatMap((m) => [...document.querySelectorAll(m)].map((el, k) => ({ t: `${m} #${k + 1}`, el, mark: m }))));
  for (const { t, el, mark } of items) {
    if (!el || el instanceof SVGElement || el.closest('.maplibregl-marker') || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    if (!mark && !/[\p{L}\p{N}]/u.test(el.textContent)) continue;
    const cs = getComputedStyle(el);
    let fg = parse(cs.color);
    if (!fg) continue;
    const layers = [];
    let alpha = 1, base = null, unknown = false;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      if (canvas && n !== el && n.contains(canvas)) break;   // under here is the map, of any colour
      const s = getComputedStyle(n);
      alpha *= parseFloat(s.opacity);
      if (s.backgroundImage !== 'none' && !s.backgroundImage.startsWith('url(')) { unknown = 'gradient'; break; }
      if (n === el && ['::before', '::after'].some((ps) => { const q = getComputedStyle(n, ps); return q.content !== 'none' && (parse(q.backgroundColor)?.[3] || 0) > 0; })) { unknown = 'pseudo'; break; }
      const bg = parse(s.backgroundColor);
      if (bg && bg[3] > 0) { layers.push(bg); if (bg[3] >= 1) { base = bg; break; } }
    }
    if (unknown) continue;
    fg = [fg[0], fg[1], fg[2], fg[3] * alpha];
    // layers run from the element down; with an opaque one it is the last, else white and black stand under them.
    const bases = base ? [layers[layers.length - 1]] : [[255, 255, 255, 1], [0, 0, 0, 1]];
    const rest = base ? layers.slice(0, -1) : layers;
    let worst = Infinity, at = null;
    for (const b of bases) {
      let bg = b;
      for (const l of [...rest].reverse()) bg = over(l, bg);
      const r = ratio(over(fg, bg), bg);
      if (r < worst) { worst = r; at = bg; }
    }
    const size = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight, 10) >= 700;
    const need = mark || size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
    out.push({ target: t, mark, ratio: Math.round(worst * 100) / 100, need, ok: worst >= need - 0.005, fg: fg.map(Math.round).join(','), bg: at.map(Math.round).join(','), translucent: !base });
  }
  return out;
}, [targets, marks]);

/** axe over the page. A rule that throws comes back as «incomplete» with an error and checks nothing on the page: axe 4.13
    throws in target-size on a marker that other markers cover whole. The element it threw on is reported as a violation
    of that rule, so the allowlist judges it, and the rule runs again without it until it runs through. A rule that throws
    with no element to set aside, or more than 100 times, is a violation that nothing allows. */
async function axe(page) {
  const { violations, incomplete } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const crashed = (list) => list.filter((v) => v.error);
  const keep = incomplete.filter((v) => !v.error);
  for (const v of crashed(incomplete)) {
    const skip = [];
    let r = v;
    while (r?.error) {
      const n = r.nodes[0];
      const why = `axe threw\n${r.error.message}`.slice(0, 200);
      if (!n || skip.length >= 100) { violations.push({ id: `${v.id} (axe threw)`, impact: 'serious', nodes: [{ target: [n ? n.target.flat().join(' ') : 'html'], failureSummary: why }] }); break; }
      skip.push(n.target);   // tal cual: el de un iframe o un shadow DOM es una lista, y unida con espacios no casaría con nada
      violations.push({ id: v.id, impact: v.impact || 'serious', nodes: [{ target: n.target, failureSummary: why, any: n.any, all: n.all, none: n.none }] });
      let b = new AxeBuilder({ page }).withRules([v.id]);
      for (const t of skip) b = b.exclude(t);
      const again = await b.analyze();
      violations.push(...again.violations);
      keep.push(...again.incomplete.filter((x) => !x.error));
      r = crashed(again.incomplete)[0];
    }
  }
  return { violations, incomplete: keep };
}

async function scan(view, screen, theme) {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...SCREENS[screen], colorScheme: theme === 'oscuro' ? 'dark' : 'light', reducedMotion: 'reduce' });
  context.setDefaultTimeout(15000);
  context.setDefaultNavigationTimeout(60000);   // MapLibre comes from unpkg.com, slow on a loaded machine
  if (theme === 'reunión') await context.addInitScript(() => { try { localStorage.setItem('biblical-atlas:pref:reunion', '1'); } catch { /* none */ } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route((u) => !u.href.startsWith(base) && !u.hostname.endsWith('unpkg.com'), (r) => r.abort());
  try {
    await view.open(page);
    const { violations, incomplete } = await axe(page);
    // What axe could not decide (a contrast over the map or a gradient) is not a failure; the report keeps it for review.
    if (REPORT) for (const v of incomplete) for (const n of v.nodes) fs.appendFileSync(REPORT, `${JSON.stringify({ rule: v.id, view: view.name, screen, theme, target: n.target.flat().join(' '), incomplete: true, why: (n.any[0]?.message || '').slice(0, 160) })}\n`);
    const undecided = incomplete.filter((v) => v.id === 'color-contrast').flatMap((v) => v.nodes.map((n) => n.target.flat().join(' ')));
    for (const m of await measure(page, undecided, MARKS)) {
      if (m.mark) marksSeen.add(m.mark);
      if (REPORT) fs.appendFileSync(REPORT, `${JSON.stringify({ rule: 'contrast-measured', view: view.name, screen, theme, ...m })}\n`);
      if (m.ok) continue;
      violations.push({ id: 'color-contrast', impact: 'serious', nodes: [{ target: [m.target],
        failureSummary: `measured\n${m.ratio}:1 for ${m.need}:1, text rgba(${m.fg}) on rgb(${m.bg})${m.translucent ? ', the worse over white or black under a translucent card' : ''}` }] });
    }
    const out = [];
    const known = await facts(page, violations.flatMap((v) => v.nodes.map((n) => ({ target: n.target.flat().join(' '),
      related: (n.any || []).concat(n.all || [], n.none || []).flatMap((c) => c.relatedNodes || []).map((x) => x.target.flat().join(' ')) }))));
    let k = 0;
    for (const v of violations) {
      for (const n of v.nodes) {
        const target = n.target.flat().join(' ');
        const f = known[k++];
        const allow = allowedBy(v, view.name, f);
        if (allow) used.add(allow);
        const row = { rule: v.id, impact: v.impact, view: view.name, screen, theme, target, allowed: !!allow, ...f,
          why: (n.failureSummary || '').split('\n').slice(1, 2).join('').trim() };
        if (REPORT) fs.appendFileSync(REPORT, `${JSON.stringify(row)}\n`);
        if (!allow) out.push(row);
      }
    }
    scans += 1;
    return { out, errors };
  } finally {
    await context.close();
  }
}

for (const view of VIEWS) {
  for (const screen of view.screens || Object.keys(SCREENS)) {
    test(`axe finds nothing outside the allowlist: ${view.name} at ${screen}`, { timeout: 300000 }, async () => {
      // One line per rule and element, with the themes it fails in.
      const found = new Map();
      for (const theme of THEMES) {
        const { out, errors } = await scan(view, screen, theme);
        for (const r of out) {
          const k = `${r.rule} (${r.impact}) on ${r.target}: ${r.why}`;
          found.set(k, [...(found.get(k) || []), theme]);
        }
        assert.deepEqual(errors, [], `page errors in ${view.name} at ${screen}, ${theme}`);
      }
      const lines = [...found].map(([k, themes]) => `[${themes.join(', ')}] ${k}`);
      assert.equal(lines.length, 0, `${lines.length} violations in ${view.name} at ${screen}:\n  ${lines.join('\n  ')}`);
    });
  }
}

const TOTAL = VIEWS.reduce((n, v) => n + (v.screens || Object.keys(SCREENS)).length * THEMES.length, 0);
test('every allowlist entry is still needed and says why', () => {
  for (const a of ALLOW) assert.ok(a.reason && a.reason.length > 20 && typeof a.when === 'function', `allowlist entry ${a.rule} without a reason or a condition`);
  // Only meaningful when every scan ran (a --test-name-pattern run skips the rest).
  if (scans < TOTAL) return;
  const stale = ALLOW.filter((a) => !used.has(a)).map((a) => `${a.rule}: ${a.reason}`);
  assert.deepEqual(stale, [], 'allowlist entries that no longer match anything: remove them');
  assert.deepEqual(MARKS.filter((m) => !marksSeen.has(m)), [], 'marks in MARKS that no view drew: their contrast went unmeasured');
});

// ---------------------------------------------------------------------------
// What axe cannot see: the keyboard
// ---------------------------------------------------------------------------
async function keyboardPage(screen, hash) {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...SCREENS[screen], reducedMotion: 'reduce' });
  context.setDefaultTimeout(15000);
  context.setDefaultNavigationTimeout(60000);   // MapLibre comes from unpkg.com, slow on a loaded machine
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.route((u) => !u.href.startsWith(base) && !u.hostname.endsWith('unpkg.com'), (r) => r.abort());
  await app(hash)(page);
  return page;
}
/** Whether the control with the focus shows: at the middle of its part inside the window there is itself, or a child. */
const focusOnScreen = (page) => page.evaluate(() => {
  const a = document.activeElement, r = a.getBoundingClientRect();
  const l = Math.max(0, r.left), t = Math.max(0, r.top), right = Math.min(innerWidth, r.right), b = Math.min(innerHeight, r.bottom);
  return a !== document.body && right - l > 20 && b - t > 20 && a.contains(document.elementFromPoint((l + right) / 2, (t + b) / 2));
});
const focused = (page) => page.evaluate(() => {
  const a = document.activeElement;
  return { id: a?.id || '', foco: a?.dataset?.foco || '', salto: a?.dataset?.salto || '', text: (a?.getAttribute('aria-label') || a?.textContent || '').trim().slice(0, 60) };
});
const outline = (page) => page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
const where = (page) => page.evaluate(() => ({ t: window.BE.E.t, sel: window.BE.E.sel ? `${window.BE.E.sel.tipo}:${window.BE.E.sel.id}` : null, step: window.BE.recorridos.pasoDe('cartas-y-ciudades') }));

test('the first three Tab stops are the jumps: «Ir a la ficha», «Ir al mapa» and «Ir a la línea de tiempo»', async () => {
  const page = await keyboardPage('1440', 'sel=persona:pablo&t=50.3000');
  await page.keyboard.press('Tab');
  assert.equal((await focused(page)).salto, '#panel-cuerpo');
  await page.keyboard.press('Tab');
  assert.deepEqual([(await focused(page)).salto, (await focused(page)).text], ['.maplibregl-canvas', 'Ir al mapa']);
  await page.keyboard.press('Tab');
  assert.equal((await focused(page)).salto, '#pista');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  assert.ok(await page.evaluate(() => document.activeElement.matches('.maplibregl-canvas')), '«Ir al mapa» did not move the focus to the map');
  await page.locator('.salto[data-salto=".maplibregl-canvas"]').focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  assert.equal((await focused(page)).id, 'panel-cuerpo', '«Ir a la ficha» did not move the focus to the card');
  assert.notEqual(await outline(page), 'none', 'the focus on the card is not drawn');
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('the keyboard in «Estudio»: End, Home, a tick that keeps its row, and Tab that closes it', async () => {
  const page = await keyboardPage('1440', 't=50.3000');
  const row = () => page.evaluate(() => document.activeElement.dataset.menu ?? document.activeElement.id);
  await page.locator('#estudio-boton').press('Enter');
  const first = await row();
  await page.keyboard.press('End');
  assert.ok(await page.evaluate(() => { const r = [...document.querySelectorAll('#estudio-menu [role^="menuitem"]')].filter((x) => x.checkVisibility()); return document.activeElement === r.at(-1); }), 'End');
  await page.keyboard.press('Home');
  assert.equal(await row(), first);
  await page.locator('[data-menu="letra-grande"]').press('Enter');
  assert.equal(await row(), 'letra-grande');
  assert.equal(await page.locator('[data-menu="letra-grande"]').getAttribute('aria-checked'), 'true');
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('#estudio-menu').isVisible(), false);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('the stops of a story are buttons inside a list, and the reading jumps no heading level', async () => {
  const page = await keyboardPage('1440', 'sel=recorrido:pedro&paso=1');
  const list = page.getByRole('list', { name: 'Paradas del recorrido' });
  const n = await page.evaluate(() => BE.D.recorridos.find((r) => r.id === 'pedro').paradas.length);
  assert.equal(await list.getByRole('listitem').count(), n);
  assert.equal(await list.getByRole('button').count(), n);
  await page.context().close();
  const reading = await keyboardPage('1440', 'leer=hch-16');
  const levels = await reading.locator('#vista-lectura :is(h1, h2, h3, h4, h5, h6)').evaluateAll((hs) => hs.filter((h) => h.checkVisibility()).map((h) => +h.localName[1]));
  assert.equal(levels[0], 2);
  levels.forEach((l, i) => assert.ok(!i || l <= levels[i - 1] + 1, `levels ${levels}`));
  // The title shows a whole frame when the keyboard is on it.
  await reading.locator('[data-lectura-elegir]').focus();
  await reading.keyboard.press('Tab'); await reading.keyboard.press('Shift+Tab');
  assert.notEqual(await outline(reading), 'none');
  await reading.context().close();
});

test('430: with the sheet folded, «Ir a la ficha» unfolds it and moves the focus to the card', async () => {
  const page = await keyboardPage('430', 'sel=persona:pablo&t=50.3000');
  await page.evaluate(() => window.BE.plegarFicha(true));
  assert.equal(await page.locator('#hoja-asa').getAttribute('aria-expanded'), 'false', 'the sheet did not fold');
  await page.locator('.salto[data-salto="#panel-cuerpo"]').focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#hoja-asa').getAttribute('aria-expanded'), 'true', '«Ir a la ficha» left the sheet folded');
  assert.equal((await focused(page)).id, 'panel-cuerpo', '«Ir a la ficha» did not move the focus to the card');
  assert.notEqual(await outline(page), 'none', 'the focus on the card is not drawn');
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('choosing in the card or in the search keeps the focus in the card', async () => {
  const page = await keyboardPage('1440', 'sel=persona:pablo&t=50.3000');
  // A visible one: the card folds a big group of relations, and a button in a folded group takes no focus.
  await page.locator('#panel-cuerpo [data-sel="lugar:tarso"]:visible').first().focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.BE.E.sel?.id === 'tarso');
  await settle(page);
  assert.equal((await focused(page)).id, 'panel-cuerpo', 'a relation chosen from the card dropped the focus');
  await page.keyboard.press('/');
  await page.keyboard.type('Corinto', { delay: 10 });
  await page.waitForFunction(() => document.querySelectorAll('#resultados [role="option"]').length > 0);
  await page.keyboard.press('Enter');
  await settle(page);
  assert.equal((await focused(page)).id, 'panel-cuerpo', 'a search result dropped the focus');
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('a search result that opens no card («Pablo y Pedro», the connection) does not send the focus to the old card', async () => {
  const page = await keyboardPage('1440', 'sel=persona:pablo&t=50.3000');
  await page.keyboard.press('/');
  await page.keyboard.type('Pablo y Pedro', { delay: 10 });
  await page.waitForFunction(() => document.querySelectorAll('#resultados [role="option"]').length > 0);
  await page.keyboard.press('Enter');
  await settle(page);
  assert.ok(await page.evaluate(() => document.querySelector('#vista-conexion').checkVisibility()), 'the connection did not open');
  assert.notEqual((await focused(page)).id, 'panel-cuerpo', 'the focus went to the card of the previous selection');
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('Enter twice on «Parada siguiente» in the card goes two stops on, with the focus kept on that button', async () => {
  const page = await keyboardPage('1440', TOUR);
  await page.locator('#panel-cuerpo .recorrido-sig').focus();
  const a = await where(page);
  for (let k = 1; k <= 2; k += 1) {
    await page.keyboard.press('Enter');
    await page.waitForFunction((n) => window.BE.recorridos.pasoDe('cartas-y-ciudades') === n, a.step + k);
    await settle(page);
    assert.ok(await page.evaluate(() => document.activeElement.matches('#panel-cuerpo .recorrido-sig')), `after Enter ${k} the focus is not on «Parada siguiente»`);
  }
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

for (const screen of ['1440', '430']) {
  test(`${screen}: on the tour card ← and → change the stop, not the date`, async () => {
    const page = await keyboardPage(screen, TOUR);
    // At 1440 the story is only in the card of the panel; on the phone it is also one line over the map.
    const box = screen === '1440' ? '#panel-cuerpo' : '#vista-recorrido', button = screen === '1440' ? '.recorrido-sig' : '[data-recorrido-abrir]';
    if (screen === '1440') assert.equal(await page.locator('#vista-recorrido').isVisible(), false, 'the story is on the map too');
    await page.locator(`${box} ${button}`).focus();
    const a = await where(page);
    await page.keyboard.press('ArrowRight');
    await settle(page);
    const b = await where(page);
    assert.equal(b.step, a.step + 1, 'ArrowRight did not go to the next stop');
    assert.ok(await page.evaluate((b) => document.querySelector(b).contains(document.activeElement), box), 'the focus left the card');
    await page.keyboard.press('ArrowLeft');
    await settle(page);
    const c = await where(page);
    assert.equal(c.step, a.step, 'ArrowLeft did not go back');
    assert.equal(c.t, a.t, 'the date is not the stop\'s own');
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });
}

test('430: ← → from the title button of the open tour card change the stop and leave the focus on it', async () => {
  const page = await keyboardPage('430', TOUR);
  const title = '#vista-recorrido [data-recorrido-abrir]';
  await page.locator(title).focus();
  await page.keyboard.press('Enter');
  await page.locator('#recorrido-flota').waitFor();
  const { step } = await where(page);
  await page.keyboard.press('ArrowRight');
  await settle(page);
  assert.equal((await where(page)).step, step + 1);
  assert.ok(await page.evaluate((q) => document.activeElement.matches(q), title), 'the focus fell out of the card');
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('the map speaks Spanish to a screen reader: «Mapa: …», «Acercar», «Alejar»', async () => {
  const page = await keyboardPage('1440', 't=50.3000');
  const names = await page.evaluate(() => ({
    canvas: document.querySelector('#mapa-gl canvas')?.getAttribute('aria-label') || '',
    zoomIn: document.querySelector('.maplibregl-ctrl-zoom-in')?.getAttribute('aria-label') || '',
    zoomOut: document.querySelector('.maplibregl-ctrl-zoom-out')?.getAttribute('aria-label') || '',
  }));
  assert.match(names.canvas, /^Mapa: /);
  assert.equal(names.zoomIn, 'Acercar');
  assert.equal(names.zoomOut, 'Alejar');
  await page.context().close();
});

// On a phone the view folds the sheet of the card and opens it again when it closes, so the card is there to take the
// focus. A sheet the person had folded stays folded: then the focus goes to «Estudio», which opens the views.
for (const [screen, want, folded] of [['1440', 'panel-cuerpo'], ['430', 'panel-cuerpo'], ['430', 'estudio-boton', true]]) {
  test(`${screen}${folded ? ', with the sheet folded before' : ''}: Escape closes the connection and leaves the focus on ${want}, never on the page`, async () => {
    const page = await keyboardPage(screen, 'sel=persona:pablo&t=50.3000');
    if (folded) {
      await page.evaluate(() => window.BE.plegarFicha(true));   // a tap on the handle goes from half to high; folding is a drag down
      await page.evaluate(() => document.activeElement.blur());   // nothing opened the view: the handle would get the focus back
    }
    await page.evaluate(() => window.BE.conexion.abrir('persona:pablo', 'persona:pedro'));
    await settle(page);
    await page.locator('#vista-conexion button:not(.casilla)').first().focus();
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.querySelector('#vista-conexion').checkVisibility()), false, 'Escape did not close the connection');
    assert.equal((await focused(page)).id, want, 'the focus is somewhere else');
    assert.ok(await focusOnScreen(page), `${want} has the focus and is not on screen`);
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });
}

for (const [screen, want] of [['1440', 'panel-cuerpo'], ['430', 'panel-cuerpo']]) {
  test(`${screen}: Escape closes the graph and leaves the focus on ${want}, never on the page`, async () => {
    const page = await keyboardPage(screen, 'grafo=pablo&t=50.3000');
    await page.locator('#vista-grafo button').first().focus();
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.querySelector('#vista-grafo').checkVisibility()), false, 'Escape did not close the graph');
    assert.equal((await focused(page)).id, want, 'the focus is somewhere else');
    assert.ok(await focusOnScreen(page), `${want} has the focus and is not on screen`);
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });
}

for (const screen of ['1440', '430']) {
  test(`${screen}: on the tour card in the side panel ← and → change the stop; with the focus elsewhere they move the date`, async () => {
    const page = await keyboardPage(screen, TOUR);
    await page.locator('#panel-cuerpo .recorrido-sig').focus();
    const a = await where(page);
    await page.keyboard.press('ArrowRight');
    await settle(page);
    const b = await where(page);
    assert.equal(b.step, a.step + 1, 'ArrowRight in the panel card did not go to the next stop');
    assert.ok(await page.evaluate(() => document.querySelector('#panel-cuerpo').contains(document.activeElement)), 'the focus left the panel card');
    await page.keyboard.press('ArrowLeft');
    await settle(page);
    const c = await where(page);
    assert.equal(c.step, a.step, 'ArrowLeft in the panel card did not go back');
    assert.equal(c.t, a.t, 'the date is not the stop\'s own');
    // On «Salir y explorar», above the card in the panel, the arrows move the date: it is not one of the tour's controls.
    await page.locator('#panel-cuerpo [data-recorrido-salir]').focus();
    await page.keyboard.press('ArrowRight');
    await settle(page);
    const e = await where(page);
    assert.equal(e.step, c.step, 'with the focus on «Salir y explorar», ArrowRight changed the stop');
    assert.ok(e.t > c.t, 'with the focus on «Salir y explorar», ArrowRight did not move the date');
    await page.keyboard.press('ArrowLeft');
    await settle(page);
    // Outside the card the arrows keep moving the date, tour or not.
    await page.evaluate(() => document.activeElement.blur());
    await page.keyboard.press('ArrowRight');
    await settle(page);
    const d = await where(page);
    assert.equal(d.step, c.step, 'with the focus outside the card, ArrowRight changed the stop');
    assert.ok(d.t > c.t, 'with the focus outside the card, ArrowRight did not move the date');
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });
}

// ---------------------------------------------------------------------------
// The map points: a zone of 24 x 24 px around each (44 with a finger), the nearest point when two zones overlap
// ---------------------------------------------------------------------------
/** Where to click in the zone of a point and nowhere else: off its dot and its name, inside no other point's zone. */
const zoneOnly = (page) => page.evaluate(() => {
  const mc = window.__be.map.getContainer();
  const drawn = '.marca-lugar .punto, .marca-lugar .etiqueta, .marca-lugar .etiqueta *';
  for (const el of [...mc.querySelectorAll('.marca-lugar')].filter((m) => m.checkVisibility())) {
    const p = el.querySelector('.punto').getBoundingClientRect(), b = el.getBoundingClientRect();
    const x0 = (p.left + p.right) / 2, y0 = (p.top + p.bottom) / 2;
    for (const [dx, dy] of [[-10, -10], [10, -10], [-10, 10], [10, 10]]) {
      const x = x0 + dx, y = y0 + dy;
      const pila = document.elementsFromPoint(x, y);
      if (pila[0]?.closest('.marca-lugar') !== el || pila.some((n) => n.matches(drawn))) continue;
      if (new Set(pila.map((n) => n.closest('.marca-lugar')).filter(Boolean)).size !== 1) continue;
      return { id: el.dataset.sel.slice(6), x, y, button: [b.width, b.height], dot: [p.width, p.height] };
    }
  }
  return null;
});
/** Two points whose zones overlap, and a spot in the overlap that is nearer the point drawn underneath. */
const overlapSpot = (page) => page.evaluate(() => {
  const mc = window.__be.map.getContainer();
  const drawn = '.marca-lugar .punto, .marca-lugar .etiqueta, .marca-lugar .etiqueta *';
  const ms = [...mc.querySelectorAll('.marca-lugar')].filter((m) => m.checkVisibility()).map((el) => {
    const r = el.querySelector('.punto').getBoundingClientRect();
    return { el, id: el.dataset.sel.slice(6), x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
  });
  for (const a of ms) {
    for (const b of ms) {
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (a === b || d > 40) continue;
      for (const k of [6, 7, 8, 9, 10]) {
        if (d - k <= k + 1) continue;   // the spot must be clearly nearer b
        const x = b.x + ((a.x - b.x) * k) / d, y = b.y + ((a.y - b.y) * k) / d;
        const pila = document.elementsFromPoint(x, y);
        if (pila[0]?.closest('.marca-lugar') !== a.el || pila.some((n) => n.matches(drawn))) continue;
        if (!pila.some((n) => n === b.el)) continue;
        // A third zone there too (Epafras at the map's opening zoom, or a third place): the spot is not between two, and
        // a finger over three zooms in instead of choosing (map-labels.test.mjs).
        if (new Set(pila.map((n) => n.closest('.marca-lugar, .marca-hallazgo, .viajero, .cand')).filter(Boolean)).size !== 2) continue;
        return { top: a.id, near: b.id, x, y, d: Math.round(d * 10) / 10, k };
      }
    }
  }
  return null;
});
const press = (page, screen, x, y) => (screen === '430' ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
const selected = (page) => page.evaluate(() => (window.BE.E.sel ? `${window.BE.E.sel.tipo}:${window.BE.E.sel.id}` : null));

for (const screen of ['1440', '430']) {
  test(`${screen}: a point takes a click in its zone, off the dot, and keeps its drawn size`, async () => {
    const page = await keyboardPage(screen, 't=50.3000');
    const z = await zoneOnly(page);
    assert.ok(z, 'no point has a zone of its own around its dot');
    assert.ok(z.button[0] >= 24 && z.button[1] >= 24, `the button of ${z.id} is ${z.button.join(' x ')} px, under 24`);
    assert.ok(z.dot[0] <= 14 && z.dot[1] <= 14, `the dot of ${z.id} is drawn at ${z.dot.join(' x ')} px`);
    await press(page, screen, z.x, z.y);
    await page.waitForFunction((id) => window.BE.E.sel?.id === id, z.id, { timeout: 5000 }).catch(() => {});
    assert.equal(await selected(page), `lugar:${z.id}`, `a click 10 px off the dot of ${z.id} did not select it`);
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });

  test(`${screen}: where two zones overlap, a click goes to the nearer point, not to the one drawn on top`, async () => {
    const page = await keyboardPage(screen, 't=50.3000');
    let s = null;
    // Zoomed out, the points come together; the first zoom where two zones overlap with a free spot between them.
    for (const zoom of [null, 6, 5.5, 5, 4.5, 4]) {
      if (zoom) { await page.evaluate((z) => window.__be.map.jumpTo({ zoom: z }), zoom); await settle(page); }
      s = await overlapSpot(page);
      if (s) break;
    }
    assert.ok(s, 'no two points with overlapping zones at any zoom tried');
    await press(page, screen, s.x, s.y);
    await page.waitForFunction(() => window.BE.E.sel, null, { timeout: 5000 }).catch(() => {});
    assert.equal(await selected(page), `lugar:${s.near}`, `${s.k} px from ${s.near} and ${Math.round((s.d - s.k) * 10) / 10} from ${s.top}, the click chose ${await selected(page)}`);
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });
}

// A name or a find square drawn under the zone of another marker that is nearer: what is drawn there wins, not the
// nearer point. Nearness alone would give the click to the other marker.
test('1440: a click on what is drawn wins over the zone of a nearer marker on top of it', async () => {
  let page, s = null;
  for (const hash of [TOUR, 'sel=persona:pablo&t=50.3000']) {
    page = await keyboardPage('1440', hash);
    s = await page.evaluate(() => {
      const ZONA = '.marca-lugar, .marca-hallazgo, .viajero';
      const DRAWN = '.marca-lugar .punto, .marca-lugar .etiqueta, .marca-lugar .etiqueta *, .hallazgo-dibujo, .hallazgo-dibujo *, .viajero-punto, .viajero-rotulo';
      const SOLID = '.marca-lugar > .punto, .hallazgo-dibujo > span, .viajero-punto, .cand-punto';
      const mid = (e) => { const r = e.querySelector('.punto, .hallazgo-dibujo > span, .viajero-punto').getBoundingClientRect(); return [(r.left + r.right) / 2, (r.top + r.bottom) / 2]; };
      for (const d of window.__be.map.getContainer().querySelectorAll('.marca-lugar .etiqueta, .hallazgo-dibujo > span')) {
        const own = d.closest(ZONA);
        if (!own.checkVisibility() || !d.checkVisibility({ visibilityProperty: true })) continue;
        const [ox, oy] = mid(own), r = d.getBoundingClientRect();
        for (let x = Math.ceil(r.left) + 1; x < r.right - 1; x += 1) {
          for (let y = Math.ceil(r.top) + 1; y < r.bottom - 1; y += 1) {
            const top = document.elementFromPoint(x, y), other = top?.closest(ZONA);
            if (!other || other === own || top.matches(DRAWN)) continue;
            const pila = document.elementsFromPoint(x, y);
            if (pila.find((n) => n.matches(DRAWN))?.closest(ZONA) !== own) continue;
            // Over the dot of another marker, the dot wins (next tests): only pixels clear of other dots.
            if (pila.some((n) => n.matches(SOLID) && n.closest(ZONA) !== own)) continue;
            const [px, py] = mid(other);
            const dOther = Math.hypot(px - x, py - y), dOwn = Math.hypot(ox - x, oy - y);
            if (dOther < dOwn - 1) return { id: own.dataset.sel, over: other.dataset.sel, x, y, dOther: Math.round(dOther * 10) / 10, dOwn: Math.round(dOwn * 10) / 10 };
          }
        }
      }
      return null;
    });
    if (s) break;
    await page.context().close();
  }
  assert.ok(s, 'no name or find square drawn under the zone of a nearer marker');
  await page.mouse.click(s.x, s.y);
  await page.waitForFunction((id) => `${window.BE.E.sel?.tipo}:${window.BE.E.sel?.id}` === id, s.id, { timeout: 5000 }).catch(() => {});
  assert.equal(await selected(page), s.id, `a click on what ${s.id} draws, under the zone of ${s.over}, ${s.dOther} px from its point and ${s.dOwn} from its own, chose ${await selected(page)}`);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

// A region, sea or river name drawn under the zone of a point: the name wins, as it did when the point had no zone.
test('1440: a click on a region, sea or river name wins over the zone of a point on top of it', async () => {
  let page, s = null;
  for (const hash of ['t=33.3000', 't=62.0000', 't=30.3000', 't=50.3000']) {
    page = await keyboardPage('1440', hash);
    s = await page.evaluate(() => {
      const MARCA = '.marca-lugar, .marca-hallazgo, .viajero, .cand, .marca-region, .marca-agua';
      const NAME = '.region-texto, .region-texto *, .marca-agua .etiqueta, .marca-agua .etiqueta *';
      for (const d of window.__be.map.getContainer().querySelectorAll('.region-texto, .marca-agua .etiqueta')) {
        const own = d.closest(MARCA);
        if (!own.checkVisibility() || !d.checkVisibility({ visibilityProperty: true })) continue;
        const r = d.getBoundingClientRect();
        for (let x = Math.ceil(r.left) + 1; x < r.right - 1; x += 1) {
          for (let y = Math.ceil(r.top) + 1; y < r.bottom - 1; y += 1) {
            const top = document.elementFromPoint(x, y);
            // On top, the bare zone of another marker (its button itself, not what it draws).
            if (!top?.matches('.marca-lugar, .marca-hallazgo, .viajero, .cand') || top === own) continue;
            const pila = document.elementsFromPoint(x, y);
            const first = pila.find((n) => n.matches(NAME) || n.matches('.punto, .etiqueta, .etiqueta *, .hallazgo-dibujo, .hallazgo-dibujo *, .viajero-punto, .viajero-rotulo, .cand-punto, .cand-rotulo, .cand-rotulo *'));
            if (first?.closest(MARCA) !== own) continue;
            // Over a dot, the dot wins (next tests): only pixels of the name clear of every dot.
            if (pila.some((n) => n.matches('.marca-lugar > .punto, .hallazgo-dibujo > span, .viajero-punto, .cand-punto'))) continue;
            return { id: own.dataset.sel, over: top.dataset.sel, x, y };
          }
        }
      }
      return null;
    });
    if (s) break;
    await page.context().close();
  }
  assert.ok(s, 'no region, sea or river name drawn under the zone of a point');
  await page.mouse.click(s.x, s.y);
  await page.waitForFunction((id) => `${window.BE.E.sel?.tipo}:${window.BE.E.sel?.id}` === id, s.id, { timeout: 5000 }).catch(() => {});
  assert.equal(await selected(page), s.id, `a click on the name of ${s.id}, under the zone of ${s.over}, chose ${await selected(page)}`);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

// A dot under the bare zone of a neighbour: the mouse on the dot shows no other place's name, and the click takes the dot.
test('1440: a dot under the zone of a neighbour keeps its own hover and click', async () => {
  const page = await keyboardPage('1440', 't=50.3000');
  let s = null;
  for (const zoom of [null, 6, 5.5, 5]) {
    if (zoom) { await page.evaluate((z) => window.__be.map.jumpTo({ zoom: z }), zoom); await settle(page); }
    s = await page.evaluate(() => {
      for (const el of window.__be.map.getContainer().querySelectorAll('.marca-lugar')) {
        if (!el.checkVisibility()) continue;
        const r = el.querySelector('.punto').getBoundingClientRect();
        const x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2;
        const top = document.elementFromPoint(x, y);
        // On top of the dot's centre, the button of another place itself: its transparent zone, nothing it draws.
        if (top === el || !top?.matches('.marca-lugar')) continue;
        return { id: el.dataset.sel, over: top.dataset.sel, x, y };
      }
      return null;
    });
    if (s) break;
  }
  assert.ok(s, 'no dot under the zone of a neighbour at any zoom tried');
  await page.mouse.move(s.x, s.y);
  await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
  const shown = await page.evaluate((id) => [...window.__be.map.getContainer().querySelectorAll('.marca-lugar.sin-etiqueta')]
    .filter((m) => m.dataset.sel !== id && getComputedStyle(m.querySelector('.etiqueta')).visibility === 'visible').map((m) => m.dataset.sel), s.id);
  assert.deepEqual(shown, [], `with the mouse on the dot of ${s.id}, under the zone of ${s.over}, another hidden name shows`);
  await page.mouse.click(s.x, s.y);
  await page.waitForFunction(() => window.BE.E.sel, null, { timeout: 5000 }).catch(() => {});
  assert.equal(await selected(page), s.id, `a click on the centre of the dot of ${s.id}, under the zone of ${s.over}, chose ${await selected(page)}`);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

// A dot under a region, sea or river name: the name's box is mostly air between letters, so the dot under it keeps its
// click (Atalía under «PANFILIA» went to Panfilia on CI, where the fonts put the name over the dot).
test('1440: a dot under a region, sea or river name keeps its click', async () => {
  let page, s = null;
  for (const hash of ['t=33.3000', 't=50.3000', 't=62.0000', 't=30.3000', 't=-1473.5000']) {
    page = await keyboardPage('1440', hash);
    for (const zoom of [null, 6, 5.5, 5]) {
      if (zoom) { await page.evaluate((z) => window.__be.map.jumpTo({ zoom: z }), zoom); await settle(page); }
      s = await page.evaluate(() => {
        const NAME = '.region-texto, .region-texto *, .marca-agua .etiqueta, .marca-agua .etiqueta *';
        for (const el of window.__be.map.getContainer().querySelectorAll('.marca-lugar:not(.agrupado)')) {
          if (!el.checkVisibility()) continue;
          const dot = el.querySelector(':scope > .punto'), r = dot.getBoundingClientRect();
          const x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2;
          if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
          const pila = document.elementsFromPoint(x, y), at = pila.indexOf(dot);
          // The dot is in the stack, and a visible region, sea or river name is painted above it.
          if (at < 0) continue;
          // Another place's dot on this one (the Areópago on Atenas, zoomed out) may take the click: that is a tie.
          if (pila.slice(0, at).some((n) => n.matches('.marca-lugar > .punto'))) continue;
          const name = pila.slice(0, at).find((n) => n.matches(NAME));
          if (!name) continue;
          return { id: el.dataset.sel, over: name.closest('.marca-region, .marca-agua').dataset.sel, x, y };
        }
        return null;
      });
      if (s) break;
    }
    if (s) break;
    await page.context().close();
  }
  assert.ok(s, 'no dot under a region, sea or river name in any view tried');
  await page.mouse.click(s.x, s.y);
  await page.waitForFunction(() => window.BE.E.sel, null, { timeout: 5000 }).catch(() => {});
  assert.equal(await selected(page), s.id, `a click on the centre of the dot of ${s.id}, under the name of ${s.over}, chose ${await selected(page)}`);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

// A sea, river or region whose name is hidden draws nothing: its 24 px button must take no click, nor turn the cursor.
test('1440: a hidden sea, river or region name takes no click', async () => {
  const page = await keyboardPage('1440', 't=-1473.5000');
  await page.evaluate(() => window.__be.map.jumpTo({ zoom: 6 }));
  await settle(page);
  const r = await page.evaluate(() => {
    const out = { hidden: 0, hit: [] };
    for (const el of window.__be.map.getContainer().querySelectorAll('.marca-agua.sin-etiqueta, .marca-region.sin-etiqueta')) {
      if (!el.checkVisibility()) continue;
      const b = el.getBoundingClientRect();
      if (b.right < 0 || b.bottom < 0 || b.left > innerWidth || b.top > innerHeight) continue;
      out.hidden += 1;
      const x = (b.left + b.right) / 2, y = (b.top + b.bottom) / 2;
      for (const [dx, dy] of [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5]]) {
        if (el.contains(document.elementFromPoint(x + dx, y + dy))) { out.hit.push(el.dataset.sel); break; }
      }
    }
    return out;
  });
  assert.ok(r.hidden > 0, 'no hidden sea, river or region name on screen');
  assert.deepEqual(r.hit, [], `${r.hit.length} of ${r.hidden} hidden names take a click`);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

// Every marker that takes a click measures 24 x 24 px or more (WCAG 2.5.8). axe lets a small target pass when it has 24 px
// of free space around it, so a find or a traveller that lost its zone would still pass the scan: this measures them.
test('1440: every map marker that takes a click measures at least 24 x 24 px', async () => {
  const KINDS = { lugar: '.marca-lugar', hallazgo: '.marca-hallazgo', viajero: '.viajero', candidato: '.cand',
    'región': '.marca-region:not(.sin-etiqueta)', agua: '.marca-agua:not(.sin-etiqueta)' };
  const seen = Object.fromEntries(Object.keys(KINDS).map((k) => [k, 0]));
  const small = [];
  for (const hash of ['sel=persona:pablo&t=50.3000', 'sel=lugar:tarsis&t=-1000.5000', 'p=Snt1:5']) {
    const page = await keyboardPage('1440', hash);
    const got = await page.evaluate((KINDS) => {
      const out = [];
      for (const [kind, sel] of Object.entries(KINDS)) {
        for (const el of window.__be.map.getContainer().querySelectorAll(sel)) {
          if (!el.checkVisibility({ visibilityProperty: true }) || getComputedStyle(el).pointerEvents === 'none') continue;
          const r = el.getBoundingClientRect();
          out.push({ kind, id: el.dataset.sel || el.getAttribute('aria-label') || '', w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 });
        }
      }
      return out;
    }, KINDS);
    for (const m of got) {
      seen[m.kind] += 1;
      if (m.w < 23.95 || m.h < 23.95) small.push(`${m.kind} ${m.id}: ${m.w} x ${m.h}`);
    }
    assert.deepEqual(page.errors, []);
    await page.context().close();
  }
  assert.deepEqual(Object.keys(seen).filter((k) => !seen[k]), [], 'kinds of marker that no view drew: their size went unmeasured');
  assert.deepEqual(small, [], `${small.length} markers under 24 x 24 px`);
});
