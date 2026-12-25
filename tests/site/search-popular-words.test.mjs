// The words people write, after the bar of `search` in the YAML («| magos estrella oriente reyes»), bring up their record in
// the list the visitor sees: BE.buscar shows six rows of each kind and has no way to see the rest, and «reyes» left the
// astrologers in seventh place. The record comes after the six, so no better match loses its place.
//
// buscar.js and the type modules run in node:vm over the built data, without a browser:
//   BE_DATA_FILE=site/data.json node --test tests/site/search-popular-words.test.mjs
//
// Without BE_DATA_FILE it uses site/data.json, or builds the data into a temporary directory (needs requirements.txt).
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
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'be-words-'));
    execFileSync('python3', [path.join(ROOT, 'scripts/build.py'), '--out', tmp], { cwd: ROOT, stdio: 'pipe' });
    file = path.join(tmp, 'data.json');
  }
  D = JSON.parse(fs.readFileSync(file, 'utf8'));
  // A page where every element answers with nothing: the search only needs the data.
  const none = () => null, blank = () => new Proxy(function () {}, { get: (o, k) => (k === Symbol.toPrimitive ? () => '' : k === 'getContext' ? none : k in o ? o[k] : (o[k] = blank())), set: (o, k, v) => { o[k] = v; return true; }, apply: () => null });
  const document = Object.assign(blank(), { querySelector: blank, querySelectorAll: () => [], getElementById: none, addEventListener: none, createElement: blank, documentElement: blank(), body: blank(), head: blank() });
  const window = { addEventListener: none, document, location: { protocol: 'http:', hash: '', search: '', pathname: '/', href: 'http://x/' }, history: { state: null, pushState: none, replaceState: none, back: none, forward: none } };
  const store = { getItem: none, setItem: none, removeItem: none };
  const ctx = vm.createContext({ window, document, location: window.location, history: window.history, matchMedia: () => ({ matches: false, addEventListener: none }), addEventListener: none,
    navigator: {}, localStorage: store, sessionStorage: store, setTimeout, clearTimeout, console, URL, URLSearchParams, requestAnimationFrame: none,
    ResizeObserver: class { observe() {} }, MutationObserver: class { observe() {} } });
  const run = (f) => vm.runInContext(fs.readFileSync(path.join(ROOT, 'site/js', f), 'utf8'), ctx, { filename: f });
  run('base.js');
  BE = Object.assign(window.BE, { D, L: D.lugares, PERS: D.personas, P: [], T_MIN: -4025, avisar: none, candidatosDe: none, nombreHoy: none, sinSitio: none, ventanaDeCarta: none, t: (s, v = {}) => s.replace(/\{(\w+)\}/g, (m, k) => v[k] ?? m), chunks: { loaded: [], ready: () => true } });
  for (const f of ['ficha.js', 'trayectorias.js', 'visit-history.js', 'buscar.js', ...['lugar', 'carta', 'hallazgo', 'viaje', 'parada', 'evento', 'periodo', 'persona', 'pasaje', 'libro', 'recorrido'].map((t) => `tipos/${t}.js`)]) run(f);
  BE.P = BE.prepararParadas();
});
after(() => { if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); });

/** The rows of a search, as `type:id`, in the order of the list. */
const rows = (q) => BE.buscar(q).filter((r) => r.sel && !r.accion).map((r) => `${r.sel.tipo}:${r.sel.id}`);
/** The words of a record that only the search reads, without the ones that lead nowhere alone («de», «las»). */
const popular = (x) => ((x.buscar || '').split('|')[1] || '').split(/\s+/).filter((w) => w && !BE.popularStopWords.has(BE.norm(w)));

test('«reyes» brings up the astrologers and «arca» the Flood, after the six rows that were there', () => {
  for (const [q, want] of [['reyes', 'evento:astrologos-en-belen'], ['arca', 'evento:diluvio']]) {
    const events = rows(q).filter((k) => k.startsWith('evento:'));
    assert.ok(events.includes(want), `${q}: ${events}`);
    assert.ok(events.indexOf(want) >= 6, `${q} puts it before better matches: ${events}`);
  }
  // Only the whole word points to the record: half of it, while it is being written, adds no row.
  assert.ok(!rows('reye').includes('evento:astrologos-en-belen'));
  assert.equal(rows('Jesús').filter((k) => k.startsWith('evento:')).length, 6, 'a word that is nobody\'s popular word still shows six');
});
test('«pasión» and «santa» lead to the guided story of the last week of Jesús', () => {
  for (const q of ['pasión', 'santa']) assert.ok(rows(q).includes('recorrido:la-ultima-semana'), `${q}: ${rows(q)}`);
});
test('every popular word shows its record, in every kind of record that has them', () => {
  const words = new Set(D.eventos.flatMap(popular));
  for (const short of ['Ley', 'Noé', '10']) assert.ok(words.has(short), `«${short}» is checked too`);
  const lost = [['evento', D.eventos], ['periodo', D.periodos], ['recorrido', D.recorridos], ['viaje', D.viajes], ['carta', D.cartas], ['hallazgo', D.hallazgos], ['lugar', Object.values(D.lugares)], ['persona', Object.values(D.personas)]]
    .flatMap(([type, list]) => list.flatMap((x) => popular(x).filter((w) => !rows(w).includes(`${type}:${x.id}`)).map((w) => `${type}:${x.id} «${w}»`)));
  assert.deepEqual(lost, []);
});
test('the name of a whole series, or of a thing in the event, is a popular word and not another name of the event', () => {
  // `otros_nombres` says how jw.org could call the same event. The ten plagues are not the first one, nor a tomb the resurrection.
  const wrong = { 'las diez plagas': 'primera-plaga-el-agua-se-convierte-en-sangre', 'las 10 plagas': 'primera-plaga-el-agua-se-convierte-en-sangre', 'José y sus hermanos': 'sus-hermanos-venden-a-jose', 'la túnica de José': 'sus-hermanos-venden-a-jose',
    'el árbol del conocimiento': 'pecado-de-adan-y-eva', 'el arca de Noé': 'dios-manda-construir-el-arca', 'la zarza que no se consume': 'moises-ante-la-zarza-ardiente', 'las tablas de la Ley': 'diez-mandamientos',
    'los muros de Jericó': 'caida-de-jerico', 'el pesebre': 'nacimiento-de-jesus', 'el huerto de Getsemaní': 'arresto-en-getsemani', 'la tumba vacía': 'resurreccion-de-jesus' };
  const names = Object.entries(wrong).filter(([n, id]) => (D.eventos.find((e) => e.id === id).otros_nombres || []).some((o) => o.startsWith(n)));
  assert.deepEqual(names.map(([n]) => n), []);
  for (const [n, id] of Object.entries(wrong)) assert.ok(rows(n).includes(`evento:${id}`), `${n}: ${rows(n)}`);
});
/** What a question with a year opens: the record, or the group and the title of the first row when it opens none. */
const asked = (q) => { const r = BE.buscar(q)[0]; return r?.grupo === 'Preguntas' ? `${r.sel.tipo}:${r.sel.id}` : `${r?.grupo}: ${r?.titulo}`; };
test('a popular expression with a year opens its event on that year, also when the record has several', () => {
  const want = { 'las diez plagas en 1513 a.e.c.': 'primera-plaga-el-agua-se-convierte-en-sangre', 'las diez plagas de Egipto en 1513 a.e.c.': 'primera-plaga-el-agua-se-convierte-en-sangre', 'las 10 plagas en 1513 a.e.c.': 'primera-plaga-el-agua-se-convierte-en-sangre',
    'José y sus hermanos en 1749 a.e.c.': 'sus-hermanos-venden-a-jose', 'la túnica de José en 1750 a.e.c.': 'sus-hermanos-venden-a-jose', 'el árbol del conocimiento en 4000 a.e.c.': 'pecado-de-adan-y-eva', 'el arca de Noé en 2400 a.e.c.': 'dios-manda-construir-el-arca',
    'la zarza que no se consume en 1514 a.e.c.': 'moises-ante-la-zarza-ardiente', 'las tablas de la Ley en 1513 a.e.c.': 'diez-mandamientos', 'los muros de Jericó en 1473 a.e.c.': 'caida-de-jerico', 'el pesebre en 2 a.e.c.': 'nacimiento-de-jesus',
    'el huerto de Getsemaní en 33': 'arresto-en-getsemani', 'la tumba vacía en 33': 'resurreccion-de-jesus', 'domingo de ramos en 33': 'entrada-triunfal-en-jerusalen', 'la ballena en 844 a.e.c.': 'un-gran-pez-se-traga-a-jonas' };
  assert.deepEqual(Object.keys(want).map((q) => `${q} -> ${asked(q)}`), Object.entries(want).map(([q, id]) => `${q} -> evento:${id}`));
  // The names of the records go first, and one loose word out of several is not a name: «estrella en 33» is only a date.
  assert.equal(asked('Muerte de Jesús en 33'), 'evento:muerte-de-jesus');
  for (const q of ['estrella en 33', 'hermanos en 33', 'las tablas en 33', 'la de en 33']) assert.match(asked(q), /^Fechas: /, q);
});
test('a shared name with a year opens the person alive then, and the better known of two', () => {
  const want = { 'José en 1749 a.e.c.': 'jose-hijo-de-jacob', 'José 1749 a.e.c.': 'jose-hijo-de-jacob', 'José en 2 a.e.c.': 'jose-esposo-de-maria', 'María en 2 a.e.c.': 'maria-madre-de-jesus', 'María en 33': 'maria-madre-de-jesus', 'María en 56': 'maria-de-roma',
    // Two called Juan lived in 33: the apostle and one of the rulers (Hch 4:6).
    'Juan en 33': 'juan-apostol', 'Herodes en 2 a.e.c.': 'herodes-el-grande', 'Herodes en 33': 'herodes-antipas', 'Herodes en 43': 'herodes-agripa-i', 'Herodes en 58': 'herodes-agripa-ii',
    // Nobody called José is known to live then: the first of the list without a year.
    'José en 1000 a.e.c.': 'jose-hijo-de-jacob' };
  assert.deepEqual(Object.keys(want).map((q) => `${q} -> ${asked(q)}`), Object.entries(want).map(([q, id]) => `${q} -> persona:${id}`));
  assert.equal(rows('José').find((k) => k.startsWith('persona:')), 'persona:jose-hijo-de-jacob');
  // A place keeps its own name: Judá had died long before 600 a.e.c.
  assert.match(asked('Judá 600 a.e.c.'), /^lugar:/);
  assert.equal(asked('Jerusalén 33'), 'lugar:jerusalen');
});
test('of a person and a place with the same name, the one the atlas knows more about goes first; a reign never goes before its king', () => {
  const first = { Edén: 'lugar:eden', Hebrón: 'lugar:hebron', Moab: 'lugar:moab', Siquem: 'lugar:siquem', Dan: 'persona:dan-hijo-de-jacob', Juan: 'persona:juan-apostol', Ciro: 'persona:ciro', Caifás: 'persona:caifas', Boaz: 'persona:boaz', Filemón: 'persona:filemon' };
  assert.deepEqual(Object.fromEntries(Object.keys(first).map((q) => [q, rows(q)[0]])), first);
});
test('a person or a place that is called exactly that goes before a weaker match of the other kind, in a list of groups that can be read', () => {
  const exact = (r, q) => [r.titulo, r.titulo.split(',')[0].trim()].some((x) => BE.norm(x) === BE.norm(q));
  for (const q of ['Efraín', 'Judá', 'Elam']) {
    const found = BE.buscar(q), last = Math.max(...['persona', 'lugar'].map((t) => found.findIndex((r) => r.sel?.tipo === t && exact(r, q))));
    assert.ok(last > 0, `${q}: a person and a place with this name are not both there`);
    assert.equal(found.slice(0, last).filter((r) => !exact(r, q)).map((r) => r.titulo).join(' · '), '', q);
  }
  // Every name of a person or a place that the other kind has too.
  const names = (o) => new Set(Object.values(o).map((x) => x.nombre.split(',')[0].trim())), places = names(D.lugares), both = [...names(D.personas)].filter((n) => places.has(n));
  assert.ok(both.length > 30, `${both.length} shared names, this proves little`);
  for (const q of both) {
    const found = BE.buscar(q), last = found.findLastIndex((r) => ['persona', 'lugar'].includes(r.sel?.tipo) && exact(r, q));
    for (const [i, r] of found.entries()) if (i < last && ['persona', 'lugar'].includes(r.sel?.tipo) && !exact(r, q)) assert.ok(!found.slice(i, last + 1).some((x) => x.sel?.tipo !== r.sel.tipo && ['persona', 'lugar'].includes(x.sel?.tipo) && exact(x, q)), `${q}: «${r.titulo}» is above an exact name`);
    // At most one heading more than the groups there are, and never the same one twice in a row.
    const heads = found.map((r) => r.grupo).filter((g, i, a) => g !== a[i - 1]);
    assert.ok(heads.length <= new Set(heads).size + 1, `${q}: ${heads}`);
  }
});
