// The other names of a record (`other_names` in the YAML, `otros_nombres` in data.json) find it in the search: jw.org itself
// says «caída de Jerusalén» or «Imperio babilónico», and the title says it in another way. The record keeps its own title in
// the row, and a place found only by one of them says by which, so that Nínive does not seem to be called Mosul.
//
// Each type module gives its own rows (`buscar`), read here in node:vm over the built data, without a browser:
//   BE_DATA_FILE=site/data.json node --test tests/site/search-other-names.test.mjs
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
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'be-names-'));
    execFileSync('python3', [path.join(ROOT, 'scripts/build.py'), '--out', tmp], { cwd: ROOT, stdio: 'pipe' });
    file = path.join(tmp, 'data.json');
  }
  D = JSON.parse(fs.readFileSync(file, 'utf8'));
  // What the modules only read to draw a card or a row answers with an empty list, or with nothing.
  const none = () => null, types = new Map();
  const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const known = { D, L: D.lugares, PERS: D.personas, P: [], E: {}, filtros: null, norm, esc: String, t: (s, v = {}) => s.replace(/\{(\w+)\}/g, (m, k) => v[k] ?? m),
    tipos: types, tipo: (n, def) => (def ? types.set(n, def) : types.get(n)), pintores: [], chunks: { loaded: [], stamp: 0, ready: () => false }, tramo: none, nombreHoy: none, candidatosDe: none, sinSitio: none, idioma: null };
  BE = new Proxy(known, { get: (o, k) => (k in o ? o[k] : () => []) });
  const ctx = vm.createContext({ window: { BE }, document: { addEventListener: none, querySelector: none }, location: { href: 'http://x/' }, console });
  for (const f of ['evento', 'periodo', 'recorrido', 'viaje', 'lugar', 'persona']) vm.runInContext(fs.readFileSync(path.join(ROOT, `site/js/tipos/${f}.js`), 'utf8'), ctx, { filename: f });
});
after(() => { if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); });

/** The rows of every type for a text that has to be a whole name. */
const rows = (q) => {
  const nq = BE.norm(q), score = (names) => (names.some((n) => BE.norm(n) === nq) ? 100 : 0);
  return [...BE.tipos.values()].flatMap((def) => def.buscar?.(q, nq, score) || []);
};
const found = (q) => rows(q).map((r) => `${r.sel.tipo}:${r.sel.id}`);

test('what jw.org also calls an event, a period or a guided story finds it, under its own title', () => {
  assert.ok(found('Imperio babilónico').includes('periodo:potencia-babilonica'));
  assert.ok(found('caída de Jerusalén').includes('evento:destruccion-de-jerusalen-607'));
  const back = rows('regreso del destierro').find((r) => r.sel.tipo === 'recorrido');
  assert.equal(back?.titulo, 'De Babilonia a Jerusalén');
});
test('every other name in the data finds its record', () => {
  const lost = [];
  for (const [type, list] of [['evento', D.eventos], ['periodo', D.periodos], ['viaje', D.viajes], ['recorrido', D.recorridos], ['lugar', Object.values(D.lugares)], ['persona', Object.values(D.personas)]]) {
    for (const x of list) for (const n of x.otros_nombres || []) if (!found(n).includes(`${type}:${x.id}`)) lost.push(`${type}:${x.id} «${n}»`);
  }
  assert.deepEqual(lost, []);
});
test('a place found only by another name says by which', () => {
  const row = rows('frente a Mosul').find((r) => r.sel.id === 'ninive');
  assert.equal(row?.titulo, 'Nínive');
  assert.match(row.meta, /^frente a Mosul/);
});

test('a name that comes with a card of its own is found: each arrival counts, not only the whole detail', () => {
  const person = Object.values(D.personas)[0], event = D.eventos[0], kept = [person.otros_nombres, event.otros_nombres];
  assert.deepEqual(found('nombre recién llegado'), []);
  person.otros_nombres = event.otros_nombres = ['nombre recién llegado'];
  BE.chunks.stamp++;
  assert.deepEqual(found('nombre recién llegado').sort(), [`evento:${event.id}`, `persona:${person.id}`]);
  [person.otros_nombres, event.otros_nombres] = kept;
  BE.chunks.stamp++;
});
