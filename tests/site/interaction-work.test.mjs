// Compare the complete data set with a linear lookup. Counts follow the data as it grows.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const data = fs.readFileSync(process.env.BE_DATA_FILE || 'site/data.json', 'utf8');

function atlas() {
  const window = {};
  const document = { addEventListener() {}, querySelector() {}, querySelectorAll: () => [] };
  for (const file of ['base', 'trayectorias']) {
    const source = fs.readFileSync(path.join('site/js', file + '.js'), 'utf8');
    const load = new Function('window', 'document', 'location', 'ResizeObserver', 'addEventListener', source);
    load(window, document, { protocol: 'file:', hash: '' }, class { observe() {} }, () => {});
  }
  const b = window.BE, D = JSON.parse(data);
  Object.assign(b, { D, PERS: D.personas, L: D.lugares });
  b.ponerLibros(D.libros);
  b.P = b.prepararParadas();
  return b;
}

test('startup checks events in bounded passes and preserves all stays in order', () => {
  const fast = atlas(), slow = atlas();
  slow.eventsForPerson = id => slow.D.eventos.filter(e => e.personas?.includes(id));
  let reads = 0;
  for (const e of fast.D.eventos) {
    const people = e.personas;
    Object.defineProperty(e, 'personas', { get() { reads++; return people; } });
  }
  const stays = b => b.personasConEstancias().map(id =>
    [id, b.estancias(id).map(s => [s.key, s.a, s.b, s.lugar.id])]);
  const actual = stays(fast);
  assert.ok(reads < fast.D.eventos.length * 200, `${reads} event membership reads`);
  assert.ok(actual.length > 1000);
  assert.deepEqual(actual, stays(slow));
});
