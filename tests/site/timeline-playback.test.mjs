// Playback on the timeline, in a real headless browser, with Jesús selected during his ministry.
//  - At «Décadas» (and up) a stop is earned: it comes only after 3 s of playback since the last one and lasts about
//    2.5 s; the events in between do not stop it, the bottom message names them as they pass and their marks stay
//    highlighted (.de-paso).
//  - At «Años» (and down) every event stops playback for about 1.5 s, as always, and nothing is highlighted.
//  - «Pausar un momento en cada suceso» off: no stop at all. A pause by hand stays paused until play is pressed again.
//  - The strip slides under the cursor, held near a third of the track, instead of jumping at the right edge; no lane
//    shrinks while playing, and a pause lays the rows out again. At «Meses» the month rows appear above the lane being
//    read without pushing it down.
//
// Run from the repository root, one browser at a time:
//   node --test --test-concurrency=1 tests/site/timeline-playback.test.mjs
// Needs BE_DATA_FILE or python3 with requirements.txt and playwright-core with a
// Chromium: either importable, or PLAYWRIGHT_MODULE_DIR=<a node_modules directory that holds it>. CHROME_PATH picks
// another Chromium binary. BE_ROOT=<a checkout> tests that checkout instead (the control: before the change, the
// «Décadas» test fails).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import { fixtureData } from './fixture-data.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.env.BE_ROOT ? path.resolve(process.env.BE_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCREEN = { viewport: { width: 1440, height: 900 } };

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

async function open(hash) {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...SCREEN });
  const p = await context.newPage();
  await p.route('**/umami.geiser.cloud/**', route => route.abort());
  await p.goto(`${base}#${hash}`);
  await p.waitForFunction(() => window.BE?.lineaMarcas && document.querySelector('#linea-filas .m'), null, { timeout: 25000 });
  await frames(p);
  return p;
}

/** Records every frame (time, cursor, playing), every bottom message and every switch of playback,
    then presses play and lets it run `ms`. With `untilStops`, it runs instead until that many stops have ended (playback
    stopped, then went on by itself), however long a slow machine takes: a fixed window sees none when frames are slow,
    because each frame advances playback by at most 0.1 s. */
async function run(p, ms, { untilStops = 0 } = {}) {
  await p.evaluate(() => {
    const BE = window.BE, log = (window.__frames = []), msgs = (window.__msgs = []), sw = (window.__switches = []);
    const avisar = BE.avisar;
    BE.avisar = (texto, d) => { msgs.push({ now: performance.now(), texto, play: BE.E.play }); return avisar(texto, d); };
    const f = () => { log.push({ now: performance.now(), t: BE.E.t, play: BE.E.play, v: BE.velocidad() }); if (!window.__stop) requestAnimationFrame(f); };
    requestAnimationFrame(f);
    // Playback itself, not the button: at a rest the button still says «Pausar», because playback goes on by itself.
    // The setter runs in the call that starts or stops playback, so these times are exact, not sampled.
    let on = BE.E.play;
    Object.defineProperty(BE.E, 'play', { configurable: true, enumerable: true, get: () => on,
      set: (v) => { if (!!v !== on) { on = !!v; sw.push({ now: performance.now(), play: on }); } } });
  });
  await p.click('#reproducir');
  if (untilStops) {
    await p.waitForFunction((n) => window.__switches.slice(1).filter((x) => x.play).length >= n, untilStops, { timeout: ms })
      .catch(() => { /* too few stops: the assertions report how many */ });
  } else {
    await p.waitForTimeout(ms);
  }
  return p.evaluate(async () => {
    window.__stop = true;
    Object.defineProperty(window.BE.E, 'play', { configurable: true, enumerable: true, writable: true, value: window.BE.E.play });
    if (window.BE.E.play) document.querySelector('#reproducir').click();
    // Only the marks near the visible rows are in the page: walk the lanes top to bottom to see every highlighted one.
    const cuerpo = document.querySelector('#linea-cuerpo'), dePaso = new Set();
    const raf = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    for (let y = 0; ; y += Math.max(100, cuerpo.clientHeight)) {
      cuerpo.scrollTop = y; await raf();
      for (const e of document.querySelectorAll('#linea-filas .m.de-paso .m-nombre .t')) dePaso.add(e.textContent);
      if (y + cuerpo.clientHeight >= cuerpo.scrollHeight) break;
    }
    return { frames: window.__frames, msgs: window.__msgs, switches: window.__switches, dePaso: [...dePaso] };
  });
}

/** The stops of a run: when playback went from playing to stopped, the seconds of playback before it (since the last
    stop or since play), and how long it stayed stopped. The last frames (stopped by the test) do not count. */
function stops({ frames }) {
  const out = [];
  let played = 0, since = null;
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1], b = frames[i];
    if (a.play && b.play) played += (b.t - a.t) / b.v;
    if (a.play && !b.play) { since = { at: b.now, t: b.t, played }; played = 0; }
    if (!a.play && b.play && since) { out.push({ ...since, lasted: (b.now - since.at) / 1000 }); since = null; }
  }
  return out;
}

/** The stops of a run, read from the switches of playback: how long each stop lasted, from the moment playback
    stopped to the moment it went on by itself. */
function switchStops({ switches }) {
  const out = [];
  for (let i = 1; i < switches.length; i++) {
    if (!switches[i - 1].play && switches[i].play) out.push({ lasted: (switches[i].now - switches[i - 1].now) / 1000 });
  }
  return out;
}

before(async () => {
  tmp = fixtureData(ROOT);
  server = await serve(path.resolve(process.env.BE_SITE_DIR || path.join(ROOT, 'site')), tmp);
  base = `http://127.0.0.1:${server.address().port}/index.html`;
  const chromium = await loadChromium();
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
});
after(async () => {
  await browser?.close();
  server?.close();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

test('«Décadas»: a stop comes only after 3 s of playback and lasts about 2.5 s; the events in between pass in the message and stay highlighted', async () => {
  const p = await open('t=29.8&v=40&sel=persona:jesus&vel=3-meses');
  const r = await run(p, 16000);
  await p.context().close();
  const s = stops(r);
  const passing = r.msgs.filter((m) => m.play);
  console.log(`Décadas: ${s.length} stops (${s.map((x) => `${x.played.toFixed(2)} s played, ${x.lasted.toFixed(2)} s stopped`).join('; ')}), ${passing.length} events named in passing, ${r.dePaso.length} highlighted`);
  assert.ok(s.length >= 1, 'playback never stopped at an event');
  for (const x of s) {
    assert.ok(x.played >= 2.9, `a stop came after only ${x.played.toFixed(2)} s of playback`);
    // The pause is sampled, so on a loaded runner its start can be seen a few hundred ms late (2.25 s measured for a
    // 2.5 s stop). 2.0 still tells it apart from the 1.5 s stop of the finer scales, which is what this guards.
    assert.ok(x.lasted >= 2.0 && x.lasted <= 3.5, `a stop lasted ${x.lasted.toFixed(2)} s, not about 2.5`);
  }
  assert.ok(passing.length >= 2, `only ${passing.length} events were named while playback went on`);
  assert.ok(r.dePaso.length >= 1, 'no event passed in playback is highlighted on the timeline');
});

test('«Años»: every event stops playback for about 1.5 s, and nothing is highlighted', async () => {
  const p = await open('t=30.6&v=8&sel=persona:jesus');
  // Wait for a whole stop rather than a fixed time: on a slow runner playback crawls and reaches the event late.
  const r = await run(p, 120000, { untilStops: 1 });
  await p.context().close();
  const s = switchStops(r);
  const secs = (r.frames.at(-1).now - r.frames[0].now) / 1000;
  console.log(`Años: ${s.length} stops (${s.map((x) => `${x.lasted.toFixed(2)} s stopped`).join('; ')}), messages ${r.msgs.length}, ${(r.frames.length / secs).toFixed(1)} fps over ${secs.toFixed(1)} s`);
  assert.ok(s.length >= 1, 'playback never stopped at an event and went on by itself');
  for (const x of s) assert.ok(x.lasted >= 1.3 && x.lasted <= 2.2, `a stop lasted ${x.lasted.toFixed(2)} s, not about 1.5`);
  assert.deepEqual(r.msgs.filter((m) => m.play).map((m) => m.texto), [], 'an event was named without stopping playback');
  assert.deepEqual(r.dePaso, [], 'marks were highlighted at «Años»');
});

test('an old link with pausa=0: «Décadas» never stops; a pause by hand stays until play is pressed', async () => {
  let p = await open('t=29.8&v=40&sel=persona:jesus&vel=3-meses&pausa=0');
  let r = await run(p, 6000);
  await p.context().close();
  assert.equal(stops(r).length, 0, 'playback stopped with the pause off');
  assert.deepEqual(r.dePaso, [], 'marks were highlighted with the pause off');

  p = await open('t=29.8&v=40&sel=persona:jesus&vel=3-meses');
  await p.click('#reproducir');
  await p.waitForTimeout(1000);
  // Pause while it plays, in one go: a stop at an event between a check and a click would turn the click into a resume.
  await p.waitForFunction(() => window.BE.E.play && (document.querySelector('#reproducir').click(), true));
  const t0 = await p.evaluate(() => window.BE.E.t);
  await p.waitForTimeout(3500);
  const quieto = await p.evaluate(() => ({ play: window.BE.E.play, t: window.BE.E.t }));
  assert.equal(quieto.play, false, 'a pause by hand resumed by itself');
  assert.equal(quieto.t, t0, 'the cursor moved while paused by hand');
  await p.click('#reproducir');
  await p.waitForTimeout(800);
  const sigue = await p.evaluate(() => ({ play: window.BE.E.play, t: window.BE.E.t }));
  await p.context().close();
  assert.ok(sigue.t > t0, 'play after a pause by hand did not move the cursor');
});

/** Plays with the bottom message's stops off and records, on every frame while playing, how far the view moved (px),
    where the cursor is (fraction of the track), and which lanes shrank. */
async function slide(p, ms) {
  await p.evaluate(() => {
    const BE = window.BE, R = (window.__slide = { frames: 0, jump: 0, frac: [], shrinks: [] });
    let prev = null;
    const f = () => {
      const w = document.querySelector('#pista').clientWidth;
      const lanes = new Map([...document.querySelectorAll('#linea-filas .carril')].map((e) => [e.dataset.carril, e.hidden ? 0 : e.offsetHeight]));
      const cur = { v0: BE.E.vista[0], s: BE.E.vista[1] - BE.E.vista[0], t: BE.E.t, play: BE.E.play, lanes };
      if (prev?.play && cur.play) {
        R.frames++;
        R.jump = Math.max(R.jump, Math.abs(cur.v0 - prev.v0) / cur.s * w);
        R.frac.push((cur.t - cur.v0) / cur.s);
        for (const [id, h] of lanes) if (prev.lanes.has(id) && h < prev.lanes.get(id)) R.shrinks.push(`${id} ${prev.lanes.get(id)} -> ${h}`);
      }
      prev = cur;
      if (!window.__slideStop) requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  });
  await p.click('#reproducir');
  await p.waitForTimeout(ms);
  return p.evaluate(() => {
    window.__slideStop = true;
    if (window.BE.E.play) document.querySelector('#reproducir').click();
    return window.__slide;
  });
}
const laneHeights = (p) => p.evaluate(() => Object.fromEntries([...document.querySelectorAll('#linea-filas .carril')].map((e) => [e.dataset.carril, e.hidden ? 0 : e.offsetHeight])));

test('while playing the strip slides under a cursor held near a third, never jumps, and no lane shrinks; a pause lays the rows out again', async () => {
  // Six months per second at «Años»: in 12 s the cursor crosses most of the 8-year view, past where the view used to jump.
  const p = await open('t=29.5&v=8&sel=persona:jesus&pausa=0&vel=6-meses');
  const w = await p.evaluate(() => document.querySelector('#pista').clientWidth);
  const r = await slide(p, 12000);
  const last = r.frac.slice(-20);
  console.log(`slide: ${r.frames} frames, largest move ${r.jump.toFixed(1)} px, cursor from ${(r.frac[0] * 100).toFixed(0)} % to ${(r.frac[r.frac.length - 1] * 100).toFixed(0)} %, shrinks ${r.shrinks.length}`);
  assert.ok(r.frames >= 20, `only ${r.frames} frames played`);
  // One frame of six months per second moves the view a few px; the old jump moved it about 70 % of the track at once.
  assert.ok(r.jump < w * 0.05, `the view jumped ${r.jump.toFixed(0)} px in one frame (track ${w} px)`);
  assert.ok(Math.max(...r.frac) <= 0.45, `the cursor went as far as ${(Math.max(...r.frac) * 100).toFixed(0)} % of the track`);
  for (const f of last) assert.ok(Math.abs(f - 1 / 3) < 0.03, `after a while the cursor should sit at a third, not at ${(f * 100).toFixed(0)} %`);
  assert.deepEqual(r.shrinks, [], 'a lane shrank while playing');

  // Paused: the rows are laid out again, as a fresh page with the same view lays them out.
  await p.waitForTimeout(400);
  const held = await laneHeights(p);
  const view = await p.evaluate(() => ({ t: window.BE.E.t, vista: [...window.BE.E.vista] }));
  const q = await open('t=29.5&v=8&sel=persona:jesus&pausa=0&vel=6-meses');
  await q.evaluate(({ t, vista }) => { const BE = window.BE; BE.setT(t); BE.E.vista = vista; BE.sucio.linea = true; BE.programar(); }, view);
  await frames(q, 8);
  const fresh = await laneHeights(q);
  await p.context().close(); await q.context().close();
  assert.deepEqual(held, fresh, 'after the pause the lanes keep the rows frozen while playing');
});

test('«Años» -> «Meses»: the month rows appear above without pushing down the lane being read', async () => {
  const p = await open('sel=persona:jesus');
  const top = () => p.evaluate(() => {
    const c = document.querySelector('#linea-cuerpo'), y0 = c.getBoundingClientRect().top;
    const lanes = [...document.querySelectorAll('#linea-filas .carril:not([hidden])')].map((e) => ({ id: e.dataset.carril, y: e.getBoundingClientRect().top - y0, h: e.offsetHeight }));
    return { scroll: c.scrollTop, lanes };
  });
  await p.click('.linea-barra [data-zoom="8"]'); await frames(p, 8);
  const a = await top();
  await p.click('.linea-barra [data-zoom="1.5"]'); await frames(p, 8);
  const b = await top();
  const months = await p.evaluate(() => [...document.querySelectorAll('#linea-filas .carril--meses:not([hidden])')].length);
  await p.context().close();
  assert.ok(a.scroll > 0, 'the lanes should start scrolled down to Jesús; without that this test proves nothing');
  assert.ok(months > 0, 'no month rows at «Meses»');
  const lane = a.lanes.find((x) => x.y + x.h > 27 && b.lanes.some((y) => y.id === x.id));
  const after = b.lanes.find((x) => x.id === lane.id);
  console.log(`read lane ${lane.id}: ${lane.y.toFixed(0)} px -> ${after.y.toFixed(0)} px (scroll ${a.scroll} -> ${b.scroll})`);
  assert.ok(Math.abs(after.y - lane.y) <= 1, `the lane «${lane.id}» moved from ${lane.y.toFixed(0)} to ${after.y.toFixed(0)} px`);
});

test('stable playback ticks move the ruler and grid without rebuilding their SVG nodes', async () => {
  const p = await open('t=50.3&v=40');
  const result = await p.evaluate(async () => {
    const b = window.BE, frame = () => new Promise(requestAnimationFrame);
    await document.fonts.ready;
    // Binary fractions keep the span exactly 40. No year tick crosses a boundary.
    b.E.play = true;
    const tick = async i => {
      const delta = i / 128;
      b.E.vista = [34.25 + delta, 74.25 + delta];
      b.sucio.linea = true;
      b.setT(50.25 + delta);
      await frame();
    };
    await tick(0);
    const selector = '#linea-svg .tick-mayor, #linea-svg .tick-menor, #linea-fondo .rejilla';
    const nodes = [...document.querySelectorAll(selector)];
    const x = () => document.querySelector(selector).getBoundingClientRect().left;
    const start = x();
    let rebuilt = 0;
    for (let i = 1; i <= 6; i++) {
      await tick(i);
      rebuilt += [...document.querySelectorAll(selector)].filter(node => !nodes.includes(node)).length;
    }
    b.reproducir(false);
    return { rebuilt, count: nodes.length, shift: start - x(), expected: document.querySelector('#pista').clientWidth * 6 / 128 / 40 };
  });
  await p.context().close();
  assert.ok(result.count > 10);
  assert.ok(Math.abs(result.shift - result.expected) < 0.05, JSON.stringify(result));
  assert.equal(result.rebuilt, 0);
});

test('while it plays, the events are listed once, the edge of the lanes is measured once and a marker that stays put is not moved', async () => {
  const p = await open('t=50.3&v=40');
  await p.waitForFunction(() => window.__be.map?.loaded() && !window.BE.sucio.etiquetas && window.BE.chunks.loaded.length, null, { timeout: 60000 });
  const r = await p.evaluate(async () => {
    const b = window.BE, frame = () => new Promise(requestAnimationFrame);
    await document.fonts.ready;
    const count = { moments: 0, edges: 0, moves: 0 };
    const moment = b.momentoEvento, body = document.querySelector('#linea-cuerpo'), edge = document.querySelector('#linea-mas-abajo');
    b.momentoEvento = (e) => { count.moments++; return moment(e); };
    // Only the check of «more lanes below» writes this attribute.
    const hidden = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'hidden');
    Object.defineProperty(edge, 'hidden', { configurable: true, get() { return hidden.get.call(this); }, set(v) { count.edges++; hidden.set.call(this, v); } });
    const Marker = window.maplibregl.Marker.prototype, move = Marker.setLngLat;
    let painted = 0;
    b.E.play = true;
    const tick = async (i) => { b.E.vista = [34.25 + i / 128, 74.25 + i / 128]; b.sucio.linea = true; b.setT(50.25 + i / 128); await frame(); painted += !b.sucio.linea; };
    await tick(0); await tick(1);
    count.moments = count.edges = 0;
    for (let i = 2; i <= 7; i++) await tick(i);
    const played = { ...count };
    b.reproducir(false);
    b.pintarMapa();
    Marker.setLngLat = function (...a) { count.moves++; return move.apply(this, a); };
    for (let i = 0; i < 3; i++) b.pintarMapa();   // the same date: nobody has moved
    Marker.setLngLat = move;
    b.momentoEvento = moment;
    delete edge.hidden;
    return { ...played, moves: count.moves, painted, markers: document.querySelectorAll('#mapa-gl .maplibregl-marker').length, lanes: body.scrollHeight > 0 };
  });
  await p.context().close();
  assert.ok(r.markers > 0 && r.lanes && r.painted === 8, `this proves nothing: ${JSON.stringify(r)}`);
  assert.deepEqual({ moments: r.moments, edges: r.edges, moves: r.moves }, { moments: 0, edges: 0, moves: 0 });
});

test('dragging the date leaves the summary alone until release and then paints the final stop', async () => {
  const p = await open('t=50.3&v=8');
  await p.waitForFunction(() => window.BE.chunks.loaded.length);
  await frames(p);
  const result = await p.evaluate(async () => {
    const b = window.BE, frame = () => new Promise(requestAnimationFrame);
    const track = document.querySelector('#pista'), box = track.getBoundingClientRect();
    const move = (type, x) => track.dispatchEvent(new PointerEvent(type, {
      pointerId: 3, pointerType: 'touch', bubbles: true, clientX: box.left + box.width * x,
    }));
    const summary = b.fichaAhora;
    let paints = 0;
    b.fichaAhora = () => { paints++; return summary(); };
    const start = b.E.t;
    move('pointerdown', 0.3);
    // A busy machine can take longer than the idle delay to deliver a frame.
    // Hold timers only while dispatching the move, so this tests release, not a pause.
    const later = window.setTimeout;
    window.setTimeout = () => 0;
    try { move('pointermove', 0.8); } finally { window.setTimeout = later; }
    await frame();
    const during = paints, changed = b.E.scrubbing && b.E.t !== start;
    move('pointerup', 0.8);
    await frame();
    return { during, changed, paints, settled: !b.sucio.panel && !b.E.scrubbing };
  });
  await p.context().close();
  assert.deepEqual(result, { during: 0, changed: true, paints: 1, settled: true });
});

test('a frame that ends one day and starts the next tells both events; a slow scale does not pause twice in one day', async () => {
  const p = await open('sel=recorrido:la-ultima-semana&paso=12');
  const seen = await p.evaluate(async () => {
    const b = window.BE, ev = (id) => b.D.eventos.find((e) => e.id === id), at = (id) => b.momentoEvento(ev(id)), said = [];
    const frame = () => new Promise(requestAnimationFrame), avisar = b.avisar;
    b.avisar = (texto, ...rest) => { said.push(texto); return avisar(texto, ...rest); };
    const tick = async (t) => { b.E.play = true; b.setT(t); await frame(); return !b.E.play; };
    const start = async (t) => { b.setT(t); b.E.play = false; await frame(); await frame(); said.length = 0; await tick(t); };
    // One frame from before the burial (14 nisan, the day it starts in) to after the guard at the tomb (15 nisan).
    await start(at('entierro-de-jesus') - 1e-4);
    const both = { stopped: await tick(at('guardia-en-la-tumba') + 1e-5), times: said.length, said: said.join(' | ') };
    // At the slowest scale the afternoon of 14 nisan takes more than the 3 s after which a coarse scale stops again.
    const zoom = at('arresto-en-getsemani'); b.E.vista = [zoom - 0.01, zoom + 0.01]; b.sucio.linea = true; b.programar();
    await frame(); await frame();
    await start(at('arresto-en-getsemani') - 1e-5);
    const end = at('entierro-de-jesus') + 1e-5, stops = [];
    const seconds = (end - b.E.t) / b.velocidad();
    for (let t = b.E.t; t < end; t += b.DIA / 40) if (await tick(t)) stops.push(t);
    return { both, seconds, stops, all: ['arresto-en-getsemani', 'muerte-de-jesus'].map((id) => said.some((s) => s.includes(ev(id).titulo))),
      titles: ['entierro-de-jesus', 'guardia-en-la-tumba'].map((id) => ev(id).titulo) };
  });
  await p.context().close();
  // The mark of an event of the 14th passed in a frame that ends on the 15th. The lane folds the burial away with so many
  // events in one week; the washing of the feet, the same day, has a mark on the page when nothing is selected.
  const q = await open('t=33.2480');
  const mark = await q.evaluate(async () => {
    const b = window.BE, at = (id) => b.momentoEvento(b.D.eventos.find((e) => e.id === id)), feet = at('lava-los-pies-a-los-apostoles');
    const frame = () => new Promise(requestAnimationFrame);
    b.setT(feet - 1e-5); b.E.vista = [feet - 0.004, feet + 0.005]; b.sucio.linea = true; b.programar();
    await frame(); await frame();
    // Only the marks of the rows in view are on the page: go down until this one is.
    const rows = document.querySelector('#linea-cuerpo'), its = () => document.querySelector('.m[data-sel="evento:lava-los-pies-a-los-apostoles"]');
    for (let top = 0; !its() && top < rows.scrollHeight; top += 100) { rows.scrollTop = top; await frame(); await frame(); }
    for (const t of [feet - 1e-5, at('guardia-en-la-tumba') + 1e-5]) { b.E.play = true; b.setT(t); await frame(); }
    await frame();
    return its()?.className ?? null;
  });
  await q.context().close();
  assert.ok(mark, 'the mark is not on the page: this proves nothing');
  assert.match(mark, /\bde-paso\b/, 'the event of the day before is not marked');
  assert.ok(seen.both.stopped, 'the first event of the next day did not stop it');
  assert.equal(seen.both.times, 1, `one frame, one message: ${seen.both.said}`);
  for (const title of seen.titles) assert.ok(seen.both.said.includes(title), `«${title}» passed unsaid: ${seen.both.said}`);
  assert.ok(seen.seconds > 3, `the day lasts ${seen.seconds} s: this proves nothing`);
  assert.deepEqual(seen.stops, []);
  assert.deepEqual(seen.all, [true, true]);
});

test('the events of one day are one pause, wherever in the day it starts; the next day is another', async () => {
  const p = await open('sel=recorrido:la-ultima-semana&paso=12');
  const stops = await p.evaluate(async () => {
    const b = window.BE, at = (id) => b.momentoEvento(b.D.eventos.find((e) => e.id === id)), out = [];
    const frame = () => new Promise(requestAnimationFrame);
    const play = async (from, to) => {
      b.setT(from); b.E.play = false; await frame(); await frame();
      b.E.play = true;   // no loop of its own: the test moves the date, a tenth of a day at a time
      const seen = [];
      // After a pause the line starts again by itself, which ends the rest: with the rest still on, a new date stops it.
      for (let t = from; t < to; t += b.DIA / 10) { b.E.play = true; b.E.rest = false; b.setT(t); await frame(); if (!b.E.play) seen.push(Math.floor((t - b.ventanaFecha(b.D.eventos.find((e) => e.id === 'muerte-de-jesus').fecha)[0]) / b.DIA) + 14); }
      return seen;
    };
    out.push(await play(at('muerte-de-jesus') - 1e-4, at('entierro-de-jesus') + b.DIA / 5));   // the burial comes hours later, the same day
    out.push(await play(at('preparativos-de-la-pascua') + b.DIA, at('guardia-en-la-tumba') + b.DIA / 5));
    return out;
  });
  await p.context().close();
  assert.deepEqual(stops, [[], [15]]);
});

test('«Ahora mismo» shows the one place that is left, and a button opens the rest, by keyboard too', async () => {
  const p = await open('t=-605.5&sel=persona:ezequiel&ahora=1');
  const rows = () => p.evaluate(() => [...document.querySelectorAll('#vista-ahora .ahora-kv dt')].map((x) => x.textContent.trim()));
  await p.waitForSelector('#vista-ahora .ahora-kv');
  const goTo = async (from, to) => {
    const t = await p.evaluate(([a, b]) => { for (let y = 60; y > -1200; y -= 0.5) { const n = BE.resumenAhora(y).lugares.length; if (n >= a && n <= b) return y; } return null; }, [from, to]);
    assert.notEqual(t, null, `no date has ${from} to ${to} places: this proves nothing`);
    await p.evaluate((x) => BE.setT(x), t);
    await frames(p);
    return p.evaluate(() => BE.resumenAhora(BE.E.t).lugares.map((g) => g.lugar.nombre));
  };
  // The box shows four places; with five, the fifth takes the room of saying that it is missing.
  const five = await goTo(5, 5), all = await rows();
  assert.deepEqual(five.filter((n) => !all.includes(n)), []);
  assert.equal(await p.locator('#vista-ahora [data-ahora="lugares"]').count(), 0);
  const names = await goTo(6, 99), before = await rows();
  assert.equal(names.filter((n) => before.includes(n)).length, 4);
  const more = p.locator('#vista-ahora [data-ahora="lugares"]');
  assert.equal(await more.textContent(), `Ver ${names.length - 4} lugares más con personas`);
  await more.focus();
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => document.querySelector('#vista-ahora [data-ahora="lugares"]')?.getAttribute('aria-expanded') === 'true');
  await frames(p);
  const after = await rows();
  assert.deepEqual(names.filter((n) => !after.includes(n)), []);
  assert.equal(await p.evaluate(() => document.activeElement.textContent.trim()), names[4], 'the keys go to the first place that was hidden');
  // More of the data arrives and the box is written again: the keys stay on that place.
  await p.evaluate(() => { document.querySelector('#vista-ahora dl, #vista-ahora .ahora-kv').dataset.old = '1'; Object.defineProperty(BE.chunks, 'stamp', { value: 'more', configurable: true }); BE.sucio.panel = true; BE.programar(); });
  await p.waitForFunction(() => !document.querySelector('#vista-ahora [data-old]'), null, { timeout: 5000 });
  assert.equal(await p.evaluate(() => document.activeElement.textContent.trim()), names[4], 'the keys left their place when the box was written again');
  await p.context().close();
});

test('at a rest the play button still says «Pausar», and a press there stops for good', async () => {
  const p = await open('t=50.3');
  const label = () => p.evaluate(() => { const b = document.querySelector('#reproducir'); return [b.getAttribute('aria-label').split(' ')[0], b.classList.contains('en-marcha'), BE.E.play]; });
  await p.evaluate(() => BE.reproducir(true));
  assert.deepEqual(await label(), ['Pausar', true, true]);
  await p.evaluate(() => { BE.reproducir(false, true); document.activeElement.blur(); });
  assert.deepEqual(await label(), ['Pausar', true, false], 'the label changed at a rest');
  await p.keyboard.press('Space');
  assert.deepEqual([...await label(), await p.evaluate(() => BE.E.rest)], ['Reproducir', false, false, false], 'the press went on playing');
  await p.keyboard.press('Space');
  assert.deepEqual(await label(), ['Pausar', true, true]);
  await p.context().close();
});

test('Space stops a story that goes on by itself, and does not start the line', async () => {
  const p = await open('sel=recorrido:pedro&paso=4');
  const state = () => p.evaluate(() => [BE.follow.playing, BE.E.play]);
  await p.evaluate(() => { document.activeElement.blur(); BE.follow.toggle(); });
  assert.deepEqual(await state(), [true, false]);
  await p.keyboard.press('Space');
  assert.deepEqual(await state(), [false, false], 'the press stops the story only');
  await p.keyboard.press('Space');
  assert.deepEqual(await state(), [true, false], 'and the next one goes on with it');
  await p.evaluate(() => { BE.follow.stop(); BE.limpiarSeleccion(); });
  await p.waitForFunction(() => document.querySelector('#follow').hidden);
  await p.keyboard.press('Space');
  assert.deepEqual(await state(), [false, true], 'with nothing followed, it plays the line');
  await p.context().close();
});
