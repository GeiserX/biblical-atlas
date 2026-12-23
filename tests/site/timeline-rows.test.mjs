// The row engine of the timeline (site/js/linea-filas.js), in plain node: no browser, no build, no data.
// Every mark keeps the room of its drawing and of its whole name, the first free row of its lane takes it, and no name
// is covered or cut. This file checks that on synthetic lanes, plus where a click puts the cursor, the certainty of a
// date, and the story order of events that share a day.
//
// Run from the repository root (light, it may run anywhere):
//   node --test tests/site/timeline-rows.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = process.env.BE_ROOT ? path.resolve(process.env.BE_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const context = { window: { BE: {} } };
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'site/js/linea-filas.js'), 'utf8'), context);
const F = context.window.BE.filas;

const DAY = 1 / 365.2425;
const T0 = -4025;
const G = { maxLabel: 0, row: 22, dotR: 5, pad: 6, fade: 14, fadeOpen: 36, gap: 10, coarse: false };
const GC = { ...G, maxLabel: 160, row: 44, dotR: 6, coarse: true };
// 7 px per character: a fixed stand-in for the real font.
const MEAS = { name: (s) => s.length * 7, tag: (s) => s.length * 7, space: 3 };
const SCALES = [4125, 400, 40, 8, 1.5, 0.12];

// A small seeded generator, so a failure is the same failure on the next run.
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
const WORDS = ['Pablo', 'en', 'Corinto', 'Éfeso', 'llega', 'a', 'Roma', 'predica', 'Jerusalén', 'concilio', 'viaje', 'carta', 'Timoteo', 'Silas'];
const CERTS = ['exact', 'approx', 'computed', 'uncertain'];
/** 200 marks around 50 e.c.: moments of a day to decades, spans of days to centuries. */
function syntheticLane(seed, id = 'x') {
  const r = rng(seed);
  const items = [];
  for (let i = 0; i < 200; i++) {
    const name = Array.from({ length: 1 + Math.floor(r() * 5) }, () => WORDS[Math.floor(r() * WORDS.length)]).join(' ');
    const cert = CERTS[Math.floor(r() * 4)];
    const start = 20 + r() * 60;
    const len = [DAY, 7 * DAY, 0.3, 2, 12, 150][Math.floor(r() * 6)];
    if (r() < 0.55) {
      const w0 = start, w1 = start + len;
      items.push({ id: `${id}${i}`, name, cert, shape: 'moment', start: w0, end: w1, anchor: (w0 + w1) / 2, w0, w1, group: 0 });
    } else items.push({ id: `${id}${i}`, name, cert, shape: 'span', start, end: start + len, group: r() < 0.2 ? 1 : 0, openEnd: cert === 'uncertain' && r() < 0.5 ? 'end' : null });
  }
  F.measure(items, MEAS, G);
  return { id, items };
}
const geom = (w, g = G) => ({ w, t0: T0, G: g, key: 'test' });

test('T1 no two marks of a row overlap, at six scales and four view starts', () => {
  const lane = syntheticLane(7);
  let checked = 0;
  for (const span of SCALES) for (const c of [33, 45, 50.5, 62]) {
    const out = F.layoutLane(lane, { v0: c - 0.4 * span, span }, geom(800));
    const byRow = new Map();
    for (const it of out.visible) { if (!byRow.has(it._drow)) byRow.set(it._drow, []); byRow.get(it._drow).push(it); }
    for (const list of byRow.values()) {
      list.sort((a, b) => a._hit[0] - b._hit[0]);
      for (let i = 1; i < list.length; i++) {
        const over = list[i - 1]._hit[1] - list[i]._hit[0];
        assert.ok(over <= 0.5, `span ${span}, view at ${c}: «${list[i - 1].name}» and «${list[i].name}» overlap by ${over.toFixed(1)} px in row ${list[i]._drow}`);
        checked++;
      }
    }
  }
  assert.ok(checked > 200, `only ${checked} neighbour pairs were checked`);
});

test('T2 every visible name lies inside the track', () => {
  const lane = syntheticLane(11);
  for (const span of SCALES) for (const c of [33, 50.5]) {
    const w = 800;
    for (const it of F.layoutLane(lane, { v0: c - 0.4 * span, span }, geom(w)).visible) {
      const lw = F.lwOf(it);
      assert.ok(it._lx >= -0.01 && it._lx + lw <= w + 0.01, `span ${span}: «${it.name}» label [${it._lx.toFixed(1)}, ${(it._lx + lw).toFixed(1)}] is outside [0, ${w}]`);
    }
  }
});

test('T3 a label is the whole name, never cut', () => {
  for (const it of syntheticLane(3).items) {
    const t = F.labelText(it);
    assert.ok(t.startsWith(it.name), t);
    assert.ok(!t.includes('…'), t);
  }
});

test('T4 a lane with nothing in view takes no rows, even with marks one screen away', () => {
  const items = [{ id: 'a', name: 'Lejos', cert: 'exact', shape: 'span', start: 10, end: 12, group: 0 }];
  F.measure(items, MEAS, G);
  assert.equal(F.layoutLane({ id: 'e', items: [] }, { v0: 40, span: 8 }, geom(800)).nRows, 0);
  // [10, 12) is within one span (8 years) of the view [20, 28), and not in it.
  assert.equal(F.layoutLane({ id: 'n', items }, { v0: 20, span: 8 }, geom(800)).nRows, 0);
  assert.equal(F.layoutLane({ id: 'v', items }, { v0: 9, span: 8 }, geom(800)).nRows, 1);
});

test('T5 a bar that only peeks in under 24 px and whose name does not fit there is not in the view yet', () => {
  // 800 px for 8 years: 0.01 year = 1 px of the bar inside the view that starts at 10. A moment 30 px in, in the same
  // row, leaves no room at the left edge for the long name.
  const items = [
    { id: 'p', name: 'Un nombre bastante largo para no caber', cert: 'exact', shape: 'span', start: 0, end: 10.01, group: 0 },
    { id: 'm', name: 'Aquí', cert: 'exact', shape: 'moment', start: 10.3, end: 10.3, anchor: 10.3, w0: 10.3, w1: 10.3, group: 0 },
  ];
  F.measure(items, MEAS, G);
  const out = F.layoutLane({ id: 'p', items }, { v0: 10, span: 8 }, geom(800));
  assert.equal(items[0].row, items[1].row, 'both marks share a world row');
  assert.deepEqual([...out.visible].map((x) => x.id), ['m']);
  const wide = F.layoutLane({ id: 'p2', items: [{ ...items[0], end: 10.5 }] }, { v0: 10, span: 8 }, geom(800));
  assert.equal(wide.visible.length, 1, 'a bar with 50 px in view shows');
});

test('T5b a short bar wholly inside the view shows with its whole name, even when the name does not fit on its right', () => {
  // 800 px for 8 years: a bar of 8 px that ends 60 px from the right edge, with a name far wider than 60 px, right after
  // a bar of the same world row, so its name fits neither on its right nor between the two.
  const items = [
    { id: 'a', name: 'Aquí', cert: 'exact', shape: 'span', start: 16, end: 17.2, group: 0 },
    { id: 'b', name: 'Tito, emperador de Roma', cert: 'exact', shape: 'span', start: 17.32, end: 17.4, group: 0 },
  ];
  F.measure(items, MEAS, G);
  const out = F.layoutLane({ id: 'b', items }, { v0: 10, span: 8 }, geom(800));
  assert.equal(items[0].row, items[1].row, 'both bars share a world row');
  const bar = out.visible.find((x) => x.id === 'b');
  assert.ok(bar, 'the short bar is in the layout');
  const lw = F.lwOf(bar);
  assert.ok(bar._lx >= 0 && bar._lx + lw <= 800, `its name [${bar._lx}, ${bar._lx + lw}] is inside the track`);
  for (const o of out.visible) if (o !== bar && o._drow === bar._drow) assert.ok(o._hit[1] <= bar._hit[0] || bar._hit[1] <= o._hit[0], `«${o.name}» and the bar overlap`);
});

test('T5c a name pushed against the right edge never covers its own dot or bar', () => {
  // The Job case on the phone: a moment 180 px from the right edge, with a neighbour just on its left, and a name of
  // 175 px. Its name fits neither on its right nor on its left; pressed against the edge, it would sit on its own dot.
  for (const g of [G, GC]) {
    const items = [
      { id: 'a', name: 'Antes', cert: 'exact', shape: 'span', start: 10.5, end: 16, group: 0 },
      { id: 'j', name: 'Satanás pone en duda', cert: 'approx', shape: 'moment', start: 16.2, end: 16.2, anchor: 16.2, w0: 16.2, w1: 16.2, group: 0 },
    ];
    F.measure(items, MEAS, g);
    const w = 800;
    const out = F.layoutLane({ id: 'j', items }, { v0: 10, span: 8 }, geom(w, g));
    const it = out.visible.find((x) => x.id === 'j');
    assert.ok(it, 'the moment is drawn');
    const lw = F.lwOf(it);
    assert.ok(it._lx >= it._dot + g.dotR || it._lx + lw <= it._dot - g.dotR, `its name [${it._lx.toFixed(1)}, ${(it._lx + lw).toFixed(1)}] covers its dot at ${it._dot.toFixed(1)}`);
    assert.ok(it._lx >= 0 && it._lx + lw <= w, 'its name is inside the track');
  }
});

/** Pairs of marks of one row whose boxes overlap. */
function overlaps(out) {
  const bad = [], byRow = new Map();
  for (const it of out.visible) { if (!byRow.has(it._drow)) byRow.set(it._drow, []); byRow.get(it._drow).push(it); }
  for (const list of byRow.values()) {
    list.sort((a, b) => a._hit[0] - b._hit[0]);
    for (let i = 1; i < list.length; i++) if (list[i - 1]._hit[1] - list[i]._hit[0] > 0.5) bad.push(`«${list[i - 1].name}» / «${list[i].name}»`);
  }
  return bad;
}

test('T6 while dragging no lane shrinks, no name covers another, and a mark changes row only to get out of the way', () => {
  for (const [seed, span, from, dir] of [[19, 8, 46, 1], [19, 8, 52, -1], [31, 40, 30, 1], [37, 40, 60, -1], [41, 1.5, 49.5, 1]]) {
    const lane = syntheticLane(seed);
    const w = 800;
    let v0 = from;
    const hold = { rows: new Map(), edge: new Map() };
    let prev = F.layoutLane(lane, { v0, span }, geom(w), hold);
    let prevRows = new Map(prev.visible.map((it) => [it.id, it._drow]));
    let moved = 0, kept = 0;
    for (let step = 0; step < 60; step++) {
      v0 += dir * (7 / w) * span;
      const out = F.layoutLane(lane, { v0, span }, geom(w), hold);
      assert.ok(out.nRows >= prev.nRows, `seed ${seed}, step ${step}: the lane shrank from ${prev.nRows} to ${out.nRows} rows`);
      assert.deepEqual(overlaps(out), [], `seed ${seed}, span ${span}, step ${step}: names cover each other while dragging`);
      for (const it of out.visible) if (prevRows.has(it.id)) { if (it._drow === prevRows.get(it.id)) kept++; else moved++; }
      prev = out; prevRows = new Map(out.visible.map((it) => [it.id, it._drow]));
    }
    assert.ok(moved <= kept / 50, `seed ${seed}: ${moved} row changes against ${kept} marks that kept their row`);
  }
  const lane = syntheticLane(19);
  const span = 8, w = 800, hold = { rows: new Map(), edge: new Map() };
  let held = null;
  for (let v0 = 46; v0 < 50; v0 += 0.1) held = F.layoutLane(lane, { v0, span }, geom(w), hold);
  const released = F.layoutLane(lane, { v0: 50, span }, geom(w));
  assert.ok(released.nRows <= held.nRows, 'after release the lane packs again');
  const used = new Set(released.visible.map((it) => it._drow));
  assert.equal(used.size <= released.nRows, true);
});

test('T7 the row of a mark does not depend on where the view starts', () => {
  const lane = syntheticLane(23);
  const a = new Map(F.layoutLane(lane, { v0: 44, span: 8 }, geom(800)).visible.map((it) => [it.id, it.row]));
  const b = F.layoutLane(lane, { v0: 47, span: 8 }, geom(800)).visible;
  let same = 0;
  for (const it of b) if (a.has(it.id)) { assert.equal(it.row, a.get(it.id), it.name); same++; }
  assert.ok(same > 10, `only ${same} marks were in both views`);
});

test('T8 no label says «cálculo»; approximate ones end in «aprox.», doubtful ones carry «¿?», the rest no word', () => {
  for (const it of syntheticLane(5).items) {
    const t = F.labelText(it);
    assert.doesNotMatch(t, /c[aá]lculo/i, t);
    if (it.cert === 'approx') assert.ok(t.endsWith(' aprox.'), t);
    else if (it.cert === 'uncertain') assert.ok(t.includes('¿?'), t);
    else assert.equal(t, it.name);
  }
  assert.equal(F.hollow({ cert: 'computed' }), true);
  assert.equal(F.hollow({ cert: 'approx' }), false);
});

test('T9 a click puts the cursor at the pointed moment inside the mark, never at its end', () => {
  const view = { v0: 30, span: 40 };
  const bar = { shape: 'span', start: 40, end: 50 };
  assert.equal(F.clickTarget(bar, 44, 10, view, DAY), 44, 'pointer inside: that moment');
  const right = F.clickTarget(bar, 55, 10, view, DAY);   // on the label, right of the bar
  assert.ok(right < 50 && right > 50 - DAY / 24 - 1e-9, `on the label: just before the end, got ${right}`);
  assert.equal(F.clickTarget(bar, 30, 10, view, DAY), 40, 'pointer left of the bar: its start, which is where it points');
  assert.equal(F.clickTarget(bar, null, 45.5, view, DAY), 45.5, 'keyboard with the cursor inside: stays');
  assert.equal(F.clickTarget(bar, null, 10, view, DAY), 40, 'keyboard with the cursor before: the nearest point');
  const cut = { shape: 'span', start: 20, end: 35 };   // only [30, 35) is in view
  assert.equal(F.clickTarget(cut, null, 10, view, DAY), 30, 'clamped to the visible part');
  assert.equal(F.clickTarget({ shape: 'span', start: 0, end: 10 }, 5, 50, view, DAY), null, 'no date in view: null');
  const moment = { shape: 'moment', w0: 33.2, w1: 33.2 + DAY, anchor: 33.2 + DAY / 2 };
  const t = F.clickTarget(moment, 40, 50, view, DAY);
  assert.ok(t >= 33.2 && t < 33.2 + DAY, 'a one-day moment keeps the cursor in that day');
  assert.equal(F.clickTarget({ shape: 'moment', w0: 35, w1: 35, anchor: 35 }, 40, 50, view, DAY), 35, 'zero length: its only point');
});

test('T10 certainty of a date', () => {
  const cases = [
    [{ desde: 49, hasta: 49, texto: '49 e.c.' }, 'exact'],
    [{ desde: 49, hasta: 49, texto: 'c. 49 e.c.', aprox: true }, 'approx'],
    [{ desde: -488, hasta: -484, texto: '488-484 a.e.c.', tipo: 'derivada' }, 'computed'],
    [{ desde: 33, hasta: 33, texto: '33 e.c.', tipo: 'narrativa' }, 'computed'],
    [{ desde: 62, texto: 'd. 62 e.c.' }, 'uncertain'],
    [{ desde: 60, hasta: 62, texto: 'quizá 61 e.c.' }, 'uncertain'],
    [{ desde: 31, hasta: 32, texto: '31 o 32 e.c.' }, 'uncertain'],
    [{ desde: 50, hasta: 52, texto: 'después de 50 y antes de 52' }, 'exact'],
  ];
  for (const [f, want] of cases) assert.equal(F.certainty(f), want, f.texto);
  assert.equal(F.certainty({ desde: 1, hasta: 2, texto: '1-2' }, 'end'), 'uncertain', 'an open end is uncertain');
});

test('T11 events of one day stack in story order, not by name length', () => {
  const day = [33.2, 33.2 + DAY];
  const ev = (id, name, passages) => ({ id, name, cert: 'exact', shape: 'moment', start: day[0], end: day[1], anchor: (day[0] + day[1]) / 2, w0: day[0], w1: day[1], group: 0, passages });
  const items = [
    ev('c', 'Ponen su cuerpo en una tumba', ['Mt 27:57-61']),
    ev('a', 'Celebra la Pascua con los apóstoles, un nombre largo', ['Mt 26:17-19']),
    ev('b', 'Muere', ['Mt 27:45-50']),
  ];
  F.storyOrder(items);
  assert.deepEqual(items.map((x) => x.seq), [2, 0, 1]);
  F.measure(items, MEAS, G);
  const out = F.layoutLane({ id: 's', items }, { v0: 33.19, span: 0.12 }, geom(800));
  const byRow = [...out.visible].sort((a, b) => a._drow - b._drow).map((x) => x.id);
  assert.deepEqual(byRow, ['a', 'b', 'c']);
  // A cycle (a before b in one book, b before a in another, and a tie) falls back to the order of the data.
  const cyc = [ev('x', 'X', ['Mt 1:1', 'Mr 2:1']), ev('y', 'Y', ['Mt 2:1', 'Mr 1:1'])];
  F.storyOrder(cyc);
  assert.deepEqual(cyc.map((x) => x.seq), [0, 1]);
});

test('T12 on a touch screen long names wrap to at most three lines and every target is at least 44 px wide', () => {
  const lane = syntheticLane(29);
  lane.items.push({ id: 'long', name: 'Pablo y Bernabé predican en la sinagoga de Antioquía de Pisidia y muchos creen', cert: 'approx', shape: 'moment', start: 47, end: 47.01, anchor: 47.005, w0: 47, w1: 47.01, group: 0 });
  F.measure(lane.items, MEAS, GC);
  for (const it of lane.items) {
    assert.ok(it.lines <= 3, `«${it.name}» takes ${it.lines} lines`);
    if (it.fullW > GC.maxLabel + 2) assert.ok(it.labelW <= it.fullW, it.name);
  }
  assert.ok(lane.items.at(-1).lines >= 2);
  for (const it of F.layoutLane(lane, { v0: 45, span: 8 }, geom(390, GC)).visible) assert.ok(it._hit[1] - it._hit[0] >= 44 - 1e-9, `${it.name}: ${it._hit[1] - it._hit[0]} px`);
});

test('T13 a traveller lane packs its journeys (group 0), their stops (1) and the rest (2) in three bands of rows, top down', () => {
  const items = [];
  for (let i = 0; i < 4; i++) {
    items.push({ id: `v${i}`, name: `Viaje ${i}`, cert: 'approx', shape: 'span', start: 30 + i, end: 32 + i, group: 0 });
    items.push({ id: `p${i}`, name: `Parada ${i}`, cert: 'approx', shape: 'span', start: 30.5 + i, end: 31 + i, group: 1 });
    items.push({ id: `s${i}`, name: `Suceso ${i}`, cert: 'exact', shape: 'moment', start: 31 + i, end: 31.01 + i, anchor: 31.005 + i, w0: 31 + i, w1: 31.01 + i, group: 2 });
  }
  F.measure(items, MEAS, G);
  const lane = { id: 'viajero', items };
  F.pack(lane, 800 / 8, T0, G, 'k');
  const rows = (g) => items.filter((it) => it.group === g).map((it) => it.row);
  const [r0, r1, r2] = [rows(0), rows(1), rows(2)];
  for (const r of [...r0, ...r1, ...r2]) assert.ok(Number.isInteger(r), `a mark without a row: ${r0} | ${r1} | ${r2}`);
  assert.ok(Math.max(...r0) < Math.min(...r1), `journeys ${r0} not above stops ${r1}`);
  assert.ok(Math.max(...r1) < Math.min(...r2), `stops ${r1} not above the rest ${r2}`);
});

test('T14 a bar or a window that goes on past an edge of the track says so on that side, at six scales; one that ends inside does not', () => {
  // A reign of 55 years (716-661 a.e.c.), a bar of 2 years in the middle of it and a moment whose window spans the reign.
  // For every scale, a view inside the reign (both ends cut), one that starts inside it (only the right end cut), one
  // that ends inside it, and one that holds it whole.
  const reign = { id: 'r', name: 'Reinado de Manasés en Judá', cert: 'exact', shape: 'span', start: -715, end: -660, group: 0 };
  const win = { id: 'w', name: 'Algo de su reinado', cert: 'exact', shape: 'moment', start: -715, end: -660, anchor: -687.5, w0: -715, w1: -660, group: 0 };
  // The same years with an approximate date, whose two ends fade: a cut end loses that fade, a whole end keeps it.
  const approx = { id: 'a', name: 'Lo mismo en fecha aproximada', cert: 'approx', shape: 'span', start: -715, end: -660, group: 0 };
  const seen = new Set();
  let checked = 0;
  for (const g of [G, GC]) for (const span of SCALES) {
    const items = [{ ...reign }, { ...win }, { ...approx }];
    F.measure(items, MEAS, g);
    const lane = { id: `c${span}`, items };
    const w = 800, ppy = w / span;
    // The middle of the reign, a view whose left edge falls 10 years into it, one whose right edge falls 10 years before
    // its end, and the reign whole in the middle of the view.
    for (const v0 of [-687.5 - span / 2, -705, -670 - span, -687.5 - span / 2 - 0.0001]) {
      const out = F.layoutLane(lane, { v0, span }, { w, t0: T0, G: g, key: 'edge' });
      const bar = out.visible.find((x) => x.id === 'r');
      assert.ok(bar, `span ${span}, view at ${v0}: the reign is in view`);
      const x0 = (bar.start - v0) * ppy, x1 = (bar.end - v0) * ppy;
      const want = [x0 < -0.5, x1 > w + 0.5];
      seen.add(`${g.coarse}|${want}`);
      assert.deepEqual([...bar._cut], want, `span ${span}, view at ${v0}: the reign [${x0.toFixed(0)}, ${x1.toFixed(0)}] px says it goes on ${JSON.stringify(bar._cut)}`);
      // A cut end is not faded as a doubtful date: the edge mark replaces it. A whole end keeps its fade.
      const ap = out.visible.find((x) => x.id === 'a');
      assert.ok(ap, `span ${span}, view at ${v0}: the approximate bar is in view`);
      const fade = Math.min(g.fade, (Math.max(x1, x0 + 3) - x0) / 3);
      assert.deepEqual([ap._bar[2], ap._bar[3]], [want[0] ? 0 : fade, want[1] ? 0 : fade], `span ${span}, view at ${v0}: the fade of the approximate bar, cut ${JSON.stringify(want)}`);
      // A name inside a bar cut on the left starts after the edge mark.
      if (want[0] && bar._in) assert.ok(bar._lx >= F.EDGE, `span ${span}: the name inside the bar starts at ${bar._lx.toFixed(1)} px, over the edge mark`);
      const mo = out.visible.find((x) => x.id === 'w');
      if (mo && mo._win) {
        const a = (mo.w0 - v0) * ppy, b = (mo.w1 - v0) * ppy;
        assert.deepEqual([...mo._cut], [a < -0.5, b > w + 0.5], `span ${span}: the window [${a.toFixed(0)}, ${b.toFixed(0)}] px says it goes on`);
      }
      checked++;
    }
  }
  // Every case happened on the computer and on the phone: both ends cut, one, the other, and none.
  for (const coarse of [false, true]) for (const k of ['true,true', 'true,false', 'false,true', 'false,false']) assert.ok(seen.has(`${coarse}|${k}`), `the case ${k} never happened (coarse ${coarse})`);
  assert.equal(checked, 2 * 6 * 4);
});

test('T15 a name never covers the edge arrow of its own mark, and still lies inside the track; only a name with no room beside its dot hides the arrow, never the dot', () => {
  let cut = 0, checked = 0, hidden = 0;
  for (const g of [G, GC]) for (const seed of [5, 13]) {
    const lane = syntheticLane(seed);
    F.measure(lane.items, MEAS, g);
    for (const span of SCALES) for (const c of [21, 33, 50.5, 79]) {
      const w = g.coarse ? 338 : 800;
      for (const it of F.layoutLane(lane, { v0: c - 0.5 * span, span }, { w, t0: T0, G: g, key: `t15${seed}` }).visible) {
        const a = it._lx, b = it._lx + F.lwOf(it);
        checked++;
        assert.ok(a >= -0.01 && b <= w + 0.01, `span ${span}: «${it.name}» label [${a.toFixed(1)}, ${b.toFixed(1)}] is outside [0, ${w}]`);
        if (!it._cut[0] && !it._cut[1]) continue;
        cut++;
        // Keeping off the arrows never puts a name over its own dot, save one too long for half the track (as on the page).
        if (it.shape === 'moment' && !(F.lwOf(it) - 4 > (w - 24) / 2)) {
          assert.ok(b <= it._dot - g.dotR + 0.01 || a >= it._dot + g.dotR - 0.01, `span ${span} at ${c}: «${it.name}» label [${a.toFixed(1)}, ${b.toFixed(1)}] covers its own dot at ${it._dot.toFixed(1)} of ${w} px`);
        }
        const shown = F.arrows(it, w);
        // An arrow that is drawn is never under the name (it spans 2 to 9 px from its edge).
        if (shown[0]) assert.ok(a >= 10, `span ${span} at ${c}: «${it.name}» label starts at ${a.toFixed(1)} px, over its left arrow`);
        if (shown[1]) assert.ok(b <= w - 10, `span ${span} at ${c}: «${it.name}» label ends at ${b.toFixed(1)} of ${w} px, over its right arrow`);
        for (const i of [0, 1]) {
          if (!it._cut[i]) continue;
          // Without the name over the arrow zone, the arrow is drawn; a name there is one with no room beside its dot or
          // bar inside the limits that keep it off the arrows.
          if (i === 0 ? a >= F.EDGE - 0.01 : b <= w - F.EDGE + 0.01) { assert.ok(shown[i], `span ${span}: «${it.name}» hides an arrow it does not cover`); continue; }
          hidden++;
          const lw = F.lwOf(it), d0 = it.shape === 'moment' ? it._dot - g.dotR : it._g[0], d1 = it.shape === 'moment' ? it._dot + g.dotR : it._g[1];
          const lim = [it._cut[0] ? F.EDGE : 0, w - (it._cut[1] ? F.EDGE : 0)];
          // Beside it means wholly inside the limits: on the left with the dot itself left of the right arrow zone, on the
          // right with the dot right of the left one.
          assert.ok(!(d0 - 4 - lw >= lim[0] + 2 && d0 - 4 <= lim[1]) && !(d1 + 4 >= lim[0] && d1 + 4 + lw <= lim[1] - 2), `span ${span} at ${c}: «${it.name}» label [${a.toFixed(1)}, ${b.toFixed(1)}] sits in the ${i ? 'right' : 'left'} arrow zone although it fits beside its drawing [${d0.toFixed(1)}, ${d1.toFixed(1)}]`);
          // And it does not cover its own dot.
          if (it.shape === 'moment') assert.ok(b <= d0 + 0.01 || a >= d1 - 0.01, `span ${span} at ${c}: «${it.name}» covers its own dot`);
        }
      }
    }
  }
  console.log(`T15: ${cut} cut marks among ${checked}; ${hidden} ends where the name has no room beside its dot and covers the arrow zone`);
  assert.ok(cut > 200 && checked > 2000, `only ${cut} cut marks among ${checked}`);
  // A name that fits on both sides of its dot goes on the side clear of the arrow zone, and the arrow is drawn. A moment
  // whose window starts before the view, its dot 44 px from the left edge, held in an edge row as during a drag: on the
  // left its name would start at 5 px, over the arrow; on the right it fits whole.
  const m = { id: 'p', name: 'Roma', cert: 'exact', shape: 'moment', start: 38, end: 41, anchor: 40.44, w0: 38, w1: 41, group: 0 };
  F.measure([m], MEAS, G);
  const w = 800, hold = { rows: new Map(), edge: new Map([['p', 100000]]) };
  const it = F.layoutLane({ id: 'pref', items: [m] }, { v0: 40, span: 8 }, { w, t0: T0, G, key: 'pref' }, hold).visible[0];
  const d0 = it._dot - G.dotR, d1 = it._dot + G.dotR, lw = F.lwOf(it);
  assert.deepEqual([...it._cut], [true, false]);
  assert.ok(d0 - 4 - lw >= 2 && d0 - 4 - lw < F.EDGE, 'the left side is only free over the arrow zone');
  assert.equal(it._lx, d1 + 4, `«Roma» sits at ${it._lx.toFixed(1)} px, not right of its dot at ${it._dot.toFixed(1)}`);
  assert.deepEqual([...F.arrows(it, w)], [true, false], 'the left arrow is drawn');
});

test('T16 events spread inside one shared date window stack in story order, not by name width', () => {
  // The plagues of Egypt, 1514-1513 a.e.c.: each event sits in its own slice of the window (the story spread) while
  // the declared range widens w0/w1 to the same years, so every left extent ties. The tiebreak is the slice inside the
  // shared window; before it, ext1 ruled and the widest name sank to the bottom (the sixth plague showed above the
  // second, the first at the very end).
  const NAMES = ['Primera plaga: el agua de Egipto se convierte en sangre', 'Segunda plaga: las ranas', 'Tercera plaga: los mosquitos',
    'Cuarta plaga: los tábanos', 'Quinta plaga: muere el ganado de Egipto', 'Sexta plaga: las úlceras', 'Séptima plaga: el granizo'];
  const mk = (i, seq) => { const a = -1512.47 + i * 0.037; return { id: `p${i}`, name: NAMES[i], cert: 'computed', shape: 'moment', start: a, end: a + 0.037, anchor: a + 0.0185, w0: -1513, w1: -1512, group: 0, seq }; };
  const items = NAMES.map((_, i) => mk(i, null));
  F.measure(items, MEAS, G);
  F.pack({ id: 's', items }, 800 / 40, T0, G, 'k');
  assert.deepEqual([...items].sort((a, b) => a.row - b.row).map((x) => x.id), NAMES.map((_, i) => `p${i}`), 'the stack follows the story spread, not the name width');
  // Same slice for all: the passage order (seq) still rules, as before.
  const same = NAMES.map((_, i) => ({ ...mk(i, i), start: -1512.4, end: -1512.36, anchor: -1512.38 }));
  F.measure(same, MEAS, G);
  F.pack({ id: 's', items: same }, 800 / 40, T0, G, 'k');
  assert.deepEqual([...same].sort((a, b) => a.row - b.row).map((x) => x.id), NAMES.map((_, i) => `p${i}`), 'same slice: seq (passages) still rules');
});

// ---------------------------------------------------------------------------
// A life takes few rows (F-024)
// ---------------------------------------------------------------------------
/** The stays of a prophet in the last years of Jerusalén, like those of Jeremías: many in one place, a few elsewhere. */
function lifeLane() {
  const items = [];
  const stay = (place, start, end, cert = 'computed', group = 0) => items.push({ id: `s${items.length}`, sel: `evento:s${items.length}`, name: place, place, cert, shape: 'span', start, end, group });
  for (let i = 0; i < 20; i++) stay('Jerusalén', -626 + i, -625.9 + i);
  for (let i = 0; i < 12; i++) stay('Jerusalén', -606 + i * 0.02, -605.99 + i * 0.02, i % 3 ? 'computed' : 'exact');
  for (let i = 0; i < 5; i++) stay('Monte Moria', -620.5 + i * 3, -620.4 + i * 3);
  for (let i = 0; i < 3; i++) stay('Kimham', -605.12 + i * 0.01, -605.11 + i * 0.01);
  stay('Jerusalén', -613.7, -613.1, 'uncertain');
  stay('Egipto', -605, -600);
  F.measure(items, MEAS, G);
  return { id: 'vida', items, join: true, meas: MEAS };
}
const boxes = (out) => {
  const bad = [];
  for (const a of out.visible) for (const b of out.visible) if (a !== b && a._drow === b._drow && a._hit[0] < b._hit[0] && a._hit[1] > b._hit[0] + 0.5) bad.push(`«${a.name}» covers «${b.name}»`);
  return bad;
};

test('T17 a life takes a few rows at four scales: stays in one place whose names do not fit share one mark that counts them', () => {
  for (const [span, limit] of [[4125, 6], [400, 6], [40, 6], [8, 6]]) {
    const lane = lifeLane();
    const view = { v0: -606 - 0.5 * span, span }, out = F.layoutLane(lane, view, geom(1290));
    assert.ok(out.nRows <= limit, `span ${span}: ${out.nRows} rows for ${out.visible.length} marks, ${limit} at most`);
    assert.deepEqual(boxes(out), [], `span ${span}`);
    // No stay is lost, and none is counted twice.
    const all = Array.from(lane.drawn, (it) => Array.from(F.members(it), (m) => m.id)).flat().sort();
    assert.deepEqual(all, lane.items.map((it) => it.id).sort(), `span ${span}: the stays`);
    for (const it of lane.drawn) if (it.members) assert.equal(it.name, `${it.members[0].name} · ${it.members.length}`);
  }
});

test('T18 no row of a lane is empty', () => {
  for (const lane of [lifeLane(), syntheticLane(7), syntheticLane(19)]) for (const span of SCALES) for (const c of [-606, 33, 50.5]) {
    const out = F.layoutLane(lane, { v0: c - 0.4 * span, span }, geom(800));
    assert.equal(out.nRows, new Set(out.visible.map((it) => it._drow)).size, `span ${span} at ${c}`);
  }
});

test('T19 a joined mark draws each stay and claims nothing in between; doubtful stays keep their own mark and word', () => {
  const lane = lifeLane();
  F.layoutLane(lane, { v0: -800, span: 400 }, geom(1290));
  const joined = lane.drawn.filter((it) => it.members);
  assert.ok(joined.length >= 3);
  for (const it of joined) {
    // Any moment covered by a drawn segment is covered by a stay, but for gaps no wider than nothing: they touch.
    for (const s of it.segs) assert.ok(it.members.some((m) => m.start === s.start) && it.members.some((m) => m.end === s.end));
    for (const m of it.members) assert.ok(it.segs.some((s) => s.start <= m.start && s.end >= m.end), 'a stay is not drawn');
    assert.equal(new Set(it.members.map((m) => m.cert === 'uncertain')).size, 1, 'a doubtful stay joined with a sure one');
  }
  const gap = joined.find((it) => it.name.startsWith('Monte Moria'));
  assert.equal(gap.segs.length, 5, 'five visits apart are five segments');
  assert.ok(F.labelText(lane.drawn.find((it) => it.cert === 'uncertain')).endsWith('¿?'));
});

test('T20 pointing at a joined mark gives the stay under the pointer, the shortest if several share the moment', () => {
  const lane = lifeLane();
  lane.items.push({ ...lane.items[0], id: 'larga', sel: 'persona:x', start: -627, end: -600 });
  F.measure(lane.items, MEAS, G);
  F.layoutLane(lane, { v0: -800, span: 400 }, geom(1290));
  const it = lane.drawn.find((x) => x.members?.some((m) => m.id === 'larga'));
  assert.equal(F.memberAt(it, -625.95).id, 's0');
  assert.equal(F.memberAt(it, -625.5).id, 'larga');
  assert.equal(F.memberAt(it, 40).id, 'larga', 'past its end, the nearest');
  assert.ok(F.hasSel(it, 'evento:s0') && !F.hasSel(it, 'evento:none'));
});

test('T21: at the scale of months or days, an end that is a whole year is known only to the year', () => {
  const y = (o, span) => Array.from(F.yearOnly({ shape: 'span', cert: 'exact', start: 48, end: 50, ...o }, span));
  assert.deepEqual(y({}, 1.5), [true, true]);
  assert.deepEqual(y({}, 8), [false, false], 'at the scale of years a year is exact');
  assert.deepEqual(y({ end: 49.7 }, 1.5), [true, false], 'an end with its day is hard');
  assert.deepEqual(y({ cert: 'computed' }, 1.5), [false, false], 'hollow already says it');
  assert.deepEqual(y({ openEnd: 'end' }, 1.5), [false, false]);
});

test('T22: the stops of a journey go down in the order of the account; a stop clear of the one before starts at the top', () => {
  const G = { row: 22, dotR: 5, pad: 6, fade: 14, fadeOpen: 36, gap: 10, maxLabel: 0 };
  const stop = (id, start, end, within = 'a-roma') => ({ id, name: id, sel: id, cert: 'exact', shape: 'span', start, end, group: 1, within });
  // Two journeys at once: the end of the first leaves the top row free under the stops of the second.
  const items = [stop('Antioquía de Siria', 0, 1, 'otro'), stop('Mira', 0.5, 0.6), stop('Cnido', 0.6, 0.7), stop('Salmone', 1.4, 1.5), stop('Buenos Puertos', 1.5, 1.6), stop('Roma', 9, 11)];
  const lane = { id: 'x', items };
  F.measure(items, { name: (s) => s.length * 7, tag: (s) => s.length * 6, space: 3 }, G);
  F.pack(lane, 60, 0, G, 'k');
  const row = Object.fromEntries(items.map((x) => [x.id, x.row]));
  assert.ok(row.Mira < row.Cnido && row.Cnido < row.Salmone && row.Salmone < row['Buenos Puertos'], JSON.stringify(row));
  assert.equal(row.Roma, 0);
  // At decades the stops of a journey fall on one spot: an order nobody can read must not cost rows.
  const rows = (within) => { const xs = Array.from({ length: 12 }, (_, i) => stop(`p${i}`, i * 0.3, i * 0.3 + 0.1, within)); F.measure(xs, { name: (s) => s.length * 7, tag: (s) => s.length * 6, space: 3 }, G); F.pack({ id: 'y', items: xs }, 20, 0, G, 'k'); return Math.max(...xs.map((x) => x.row)) + 1; };
  assert.equal(rows('un-viaje'), rows(undefined));
});

test('the rules of the time line for a low window are written once', () => {
  const files = fs.readdirSync(path.join(ROOT, 'site/css')).filter((f) => f.endsWith('.css'));
  const low = files.flatMap((f) => [...fs.readFileSync(path.join(ROOT, 'site/css', f), 'utf8').matchAll(/@media \(max-height: 500px\) \{\s*\.be-timeline/g)].map(() => f));
  assert.deepEqual(low, ['tactil.css']);
});
