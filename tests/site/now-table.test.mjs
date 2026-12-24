// The table «Ahora mismo», read in node:vm from base.js, trayectorias.js and ahora.js, without a browser: its heading
// gives a month or a day only when the data do, and its rows say who begins and ends a reign in the year and who is a prophet.
//
//   BE_DATA_FILE=site/data.json node --test tests/site/now-table.test.mjs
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
const SITE = path.resolve(process.env.BE_SITE_DIR || path.join(ROOT, 'site'));
let BE, tmp;
function load(data) {
  const none = () => null;
  const el = new Proxy({}, { get: (t, k) => (k === 'classList' ? { add: none, remove: none, toggle: none, contains: () => false } : k === 'style' || k === 'dataset' ? {} : none) });
  const document = { querySelector: none, querySelectorAll: () => [], getElementById: none, addEventListener: none, documentElement: el, head: el, body: el, createElement: () => el };
  const window = { addEventListener: none, location: { protocol: 'http:', hash: '' }, document };
  const ctx = { window, document, location: window.location, matchMedia: () => ({ matches: false, addEventListener: none }),
    ResizeObserver: class { observe() {} }, MutationObserver: class { observe() {} }, requestAnimationFrame: none,
    sessionStorage: { getItem: none, setItem: none }, localStorage: { getItem: none, setItem: none }, setTimeout, clearTimeout, console };
  vm.createContext(ctx);
  for (const f of ['base.js', 'trayectorias.js', 'tipos/parada.js', 'ahora.js']) vm.runInContext(fs.readFileSync(path.join(SITE, 'js', f), 'utf8'), ctx, { filename: f });
  const t = (key, text = key, vars = {}) => text.replace(/\{(\w+)\}/g, (all, k) => vars[k] ?? all);   // language.js in Spanish
  Object.assign(window.BE, { t, D: data, L: data.lugares, PERS: data.personas, avisar: none, cartaVisible: () => false, migas: () => '', fmtMes: (t, month) => `${month ? 'jul. ' : ''}${window.BE.fmtAnio(Math.floor(t))}`, chipsCitas: () => '', botonSel: () => '', distinguishingLine: () => '' });
  window.BE.P = window.BE.prepararParadas();
  return window.BE;
}
before(() => {
  let file = process.env.BE_DATA_FILE || path.join(ROOT, 'site/data.json');
  if (!fs.existsSync(file)) {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'be-now-'));
    execFileSync('python3', [path.join(ROOT, 'scripts/build.py'), '--out', tmp], { cwd: ROOT, stdio: 'pipe' });
    file = path.join(tmp, 'data.json');
  }
  BE = load(JSON.parse(fs.readFileSync(file, 'utf8')));
});
after(() => { if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); });

/** The table at `t`, on a scale of `span` years, with `event` chosen: its heading without the power, and its text. */
function table(t, { span = 40, event = null } = {}) {
  Object.assign(BE.E, { t, vista: [t - span / 2, t + span / 2], sel: event ? { tipo: 'evento', id: event } : null });
  const html = BE.fichaAhora();
  return { heading: /be-card__title">([^<]*)</.exec(html)[1].split(' · ')[0], text: html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ') };
}
const moment = (id) => BE.momentoEvento(BE.D.eventos.find((e) => e.id === id));

test('the heading gives a day or a month only when the data do, in the Hebrew calendar with ours beside it', () => {
  assert.equal(table(-605.5).heading, '607 a.e.c.', 'the middle of a year is where a date of a whole year puts the cursor');
  assert.equal(table(-605.5, { span: 2 }).heading, '607 a.e.c.');
  assert.equal(table(moment('destruccion-de-jerusalen-607')).heading, '10 de ab (julio-agosto) de 607 a.e.c.');
  assert.equal(table(moment('asesinato-de-guedalias'), { event: 'asesinato-de-guedalias' }).heading, 'etanim (septiembre-octubre) de 607 a.e.c.');
  const onlyYear = 'nabucodonosor-ejecuta-en-ribla-a-los-principales-de-jerusalen';
  for (const span of [40, 2]) assert.equal(table(moment(onlyYear), { span, event: onlyYear }).heading, '607 a.e.c.');
  assert.equal(table(-605.45, { span: 40 }).heading, '607 a.e.c.', 'a cursor moved by hand, on a scale of years');
  assert.equal(table(-605.45, { span: 2 }).heading, 'tamuz (junio-julio) de 607 a.e.c.', 'and on a scale of months');
});

test('who begins and ends a reign in the same year has both said', () => {
  const said = (y, name) => new RegExp(`${name}[^()]*(?:\\(el [^)]*\\)[^()]*)?\\(([^)]*este año)\\)`).exec(table(y + 0.5).text)?.[1];
  const both = 'empieza y acaba este año';
  assert.deepEqual([said(69, 'Galba'), said(69, 'Otón'), said(69, 'Vitelio'), said(69, 'Vespasiano')], ['acaba este año', both, both, 'empieza este año']);
  assert.deepEqual([said(-521, 'Cambises II'), said(-521, 'Bardiya'), said(-521, 'Darío I')], ['acaba este año', both, 'empieza este año']);
  assert.equal(said(-627, 'Jehoacaz'), 'acaba este año', 'his reign begins with the death of Josías, which has its own date');
});

test('a name that already says prophet, in Spanish or in English, does not say it twice', () => {
  const zechariah = Object.values(BE.PERS).find((p) => p.nombre === 'Zacarías (profeta)');
  assert.ok(zechariah, 'the prophet Zacarías is in the data');
  const twice = () => /\(prof?p?h?eta?\) ?\((?:profeta|prophet)\)|\(prophet\) ?\(profeta\)/.test(table(-518.5).text);
  assert.match(table(-518.5).text, /Zacarías \(profeta\)/);
  assert.equal(twice(), false);
  zechariah.nombre = 'Zechariah (prophet)';
  try { assert.match(table(-518.5).text, /Zechariah \(prophet\)/); assert.equal(twice(), false); } finally { zechariah.nombre = 'Zacarías (profeta)'; }
});

test('on the later days of an event of several days, the heading gives the day of the cursor', () => {
  const long = BE.D.eventos.filter((e) => e.fecha?.detalle?.hasta_dia && e.fecha.detalle.hasta_dia > e.fecha.detalle.dia);
  assert.ok(long.length, 'no event of several days in the data');
  for (const e of long) {
    const v = BE.ventanaFecha(e.fecha), t = v[1] - 0.0005;
    const { dia } = BE.diaHebreo(t);
    assert.ok(dia > e.fecha.detalle.dia, e.id);
    assert.match(table(t, { event: e.id }).heading, new RegExp(`^${dia} de `), e.id);
  }
});
