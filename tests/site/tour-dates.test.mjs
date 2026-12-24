// The date of every stop of every guided tour (data/tours): site/js/trayectorias.js and recorridos.js in node:vm with
// the built data, without a browser.
//
//  - A stop that is an event or a letter has its time inside the stretch the timeline gives that event or letter: the
//    date bar, the card and the map then tell the same moment. The data has to be right by itself.
//  - A stop that is a place or a chapter has no moment of its own: its time is inside an event that tells one of its
//    passages (and, for a place, happens there). Without such an event nothing says when the stop is.
//  - Stops never go back in time.
//  - BE.recorridos.ajustarFechas puts a stop that falls outside inside the nearest edge, and leaves the rest alone: a
//    later change of the calendar cannot separate a stop from its event again.
//
//   BE_DATA_FILE=site/data.json node --test tests/site/tour-dates.test.mjs
//
// Without BE_DATA_FILE it uses site/data.json, or builds the data into a temporary directory with python3
// scripts/build.py (needs requirements.txt).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
let BE, D, tmp;
before(() => {
  let file = process.env.BE_DATA_FILE || path.join(ROOT, 'site/data.json');
  if (!fs.existsSync(file)) {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'be-tours-'));
    execFileSync('python3', [path.join(ROOT, 'scripts/build.py'), '--out', tmp], { cwd: ROOT, stdio: 'pipe' });
    file = path.join(tmp, 'data.json');
  }
  // Only what the two modules touch while loading exists.
  const none = () => null;
  const el = new Proxy({}, { get: (t, k) => (k === 'classList' ? { add: none, remove: none, toggle: none, contains: () => false } : k === 'style' ? {} : none) });
  const document = { querySelector: none, querySelectorAll: () => [], addEventListener: none, documentElement: el, head: el, body: el, createElement: () => el };
  const window = { addEventListener: none, location: { protocol: 'http:', hash: '' }, document };
  const ctx = { window, document, location: window.location, matchMedia: () => ({ matches: false, addEventListener: none }),
    ResizeObserver: class { observe() {} }, MutationObserver: class { observe() {} },
    sessionStorage: { getItem: none, setItem: none }, localStorage: { getItem: none, setItem: none }, setTimeout, clearTimeout, console };
  vm.createContext(ctx);
  for (const f of ['base.js', 'trayectorias.js', 'tipos/libro.js', 'passage-link.js', 'recorridos.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, 'site/js', f), 'utf8'), ctx, { filename: f });
  BE = window.BE;
  D = JSON.parse(fs.readFileSync(file, 'utf8'));
  Object.assign(BE, { D, L: D.lugares, PERS: D.personas, avisar: none, t: (key, es, vars = {}) => es.replace(/\{(\w+)\}/g, (_, k) => vars[k]) });
  BE.P = BE.prepararParadas();
  BE.ponerLibros(D.libros);
  // base.js asks each type module whether a selection exists, and buscar.js for its record: here, the lists do both.
  const lists = { evento: D.eventos, carta: D.cartas };
  BE.parseSel = (s) => { const i = s.indexOf(':'); return { tipo: s.slice(0, i), id: s.slice(i + 1) }; };
  BE.objetoSel = (s) => lists[s.tipo]?.find((x) => x.id === s.id) || null;
});
after(() => { if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); });

function stretch(sel) {
  const s = BE.parseSel(sel), o = BE.objetoSel(s);
  if (s.tipo !== 'evento' && s.tipo !== 'carta') return null;
  assert.ok(o, `${sel} exists`);
  return s.tipo === 'evento' ? BE.ventanaEvento(o) : BE.ventanaCarta(o);
}
/** The stretches a stop may be in: its own, or those of the events that tell its passages. */
function stretches(p) {
  const own = stretch(p.sel);
  if (own) return [own];
  const { parseRefs, overlaps } = BE.pasajeEnlace, place = p.sel.startsWith('lugar:') ? p.sel.slice(6) : null;
  const read = (refs) => (refs || []).flatMap((x) => parseRefs(x)), mine = read(p.pasajes);
  return D.eventos.filter((e) => (!place || (e.lugares || []).includes(place)) && read(e.pasajes).some((a) => mine.some((b) => overlaps(a, b)))).map((e) => BE.ventanaEvento(e)).filter(Boolean);
}
const outside = () => D.recorridos.flatMap((rc) => rc.paradas.map((p, i) => {
  const ws = stretches(p);
  return ws.some((w) => p.t >= w[0] && p.t < w[1]) ? null : `${rc.id}, stop ${i + 1}: ${p.sel} at ${p.t}, outside ${ws.map((w) => w.map((x) => x.toFixed(5)).join('..')).join(', ') || 'every event: none tells its passages'}`;
})).filter(Boolean);
const backwards = () => D.recorridos.flatMap((rc) => rc.paradas.map((p, i, all) => (i && p.t < all[i - 1].t ? `${rc.id}, stop ${i + 1} at ${p.t} after ${all[i - 1].t}` : null))).filter(Boolean);

test('every stop of every tour has its time inside its event or letter, or one that tells its passages, in order', () => {
  assert.ok(D.recorridos.length >= 4 && D.recorridos.every((r) => r.paradas.length > 1), 'the tours are in the data');
  assert.deepEqual(outside(), []);
  assert.deepEqual(backwards(), []);
});

test('a stop on a place or a chapter is held to the events that tell its passages', () => {
  const pedro = D.recorridos.find((r) => r.id === 'pedro'), saved = pedro.paradas[0];
  const at = (sel, t, pasajes) => { pedro.paradas[0] = { ...saved, sel, t, pasajes }; return outside().length; };
  try {
    assert.equal(at('pasaje:jn-1', 29.8, ['Jn 1:35-42']), 1, 'a chapter before its event');
    assert.equal(at('pasaje:jn-1', 29.912, ['Jn 1:35-42']), 0);
    assert.equal(at('lugar:mar-de-galilea', 30.3, ['Mt 4:18-22']), 1, 'a place before its event');
    assert.equal(at('lugar:mar-de-galilea', 30.964, ['Mt 4:18-22']), 0);
    assert.equal(at('lugar:roma', 30.964, ['Mt 4:18-22']), 1, 'a place where its passages do not happen');
    assert.equal(at('pasaje:pr-5', 29.912, ['Pr 5:1']), 1, 'a chapter no event tells');
  } finally { pedro.paradas[0] = saved; }
});

test('a Hebrew month in the date of a stop has ours beside it, once', () => {
  const { withOurMonth } = BE.recorridos;
  const months = D.calendario.meses.flatMap((m) => m.nombres.map((n) => n.nombre.toLowerCase())), ours = [...new Set(D.calendario.meses.flatMap((m) => (m.equivale || '').split('-').filter(Boolean)))];
  const hebrew = (s) => months.some((m) => new RegExp(`(^|[^\\p{L}])${m}(?!\\p{L})`, 'u').test(s.toLowerCase()));
  let seen = 0;
  for (const rc of D.recorridos) for (const p of rc.paradas) {
    const text = BE.objetoSel(BE.parseSel(p.sel))?.fecha?.texto;
    if (!text || !hebrew(text)) continue;
    seen++;
    const said = withOurMonth(text);
    assert.ok(ours.some((m) => said.toLowerCase().includes(m)), `${rc.id}: ${said}`);
    assert.equal(withOurMonth(said), said, 'twice');
  }
  assert.ok(seen >= 5, `${seen} stops with a Hebrew month`);
  assert.equal(withOurMonth('tisri de 537 a.e.c.'), 'tisri de 537 a.e.c. (septiembre u octubre)');
  assert.equal(withOurMonth('c. 50 e.c.'), 'c. 50 e.c.');
});

test('the question on who led the first group comes after a text that names Zorobabel', () => {
  const stops = D.recorridos.find((r) => r.id === 'de-babilonia-a-jerusalen').paradas;
  const k = stops.findIndex((p) => p.pregunta?.respuesta.includes('Zorobabel'));
  assert.ok(k >= 0, 'the question is not there');
  assert.ok(stops.slice(0, k + 1).some((p) => p.texto.includes('Zorobabel')), `no text up to stop ${k + 1} names Zorobabel`);
  assert.doesNotMatch(stops[k].pregunta.texto, /este primer grupo/);
});

test('a stop that falls outside its event is moved inside it, and the others stay', () => {
  const rc = D.recorridos.find((r) => r.id === 'la-ultima-semana');
  const before = rc.paradas.map((p) => p.t);
  const death = rc.paradas.findIndex((p) => p.sel === 'evento:muerte-de-jesus');
  rc.paradas[0].t -= 2 * BE.DIA;        // two days early
  rc.paradas[death].t += 3 * BE.DIA;    // three days late
  assert.equal(outside().length, 2, 'the two changed stops are outside');
  BE.recorridos.ajustarFechas(D);
  assert.deepEqual(outside(), []);
  rc.paradas.forEach((p, i) => { if (i !== 0 && i !== death) assert.equal(p.t, before[i], `stop ${i + 1} moved`); });
});

test('the question on who led the first group comes after a text that names Zorobabel', () => {
  const stops = D.recorridos.find((r) => r.id === 'de-babilonia-a-jerusalen').paradas;
  const k = stops.findIndex((p) => p.pregunta?.respuesta.includes('Zorobabel'));
  assert.ok(k >= 0, 'the question is not there');
  assert.ok(stops.slice(0, k + 1).some((p) => p.texto.includes('Zorobabel')), `no text up to stop ${k + 1} names Zorobabel`);
  assert.doesNotMatch(stops[k].pregunta.texto, /este primer grupo/);
});
