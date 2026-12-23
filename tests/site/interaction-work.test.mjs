// Compare the complete data set with a linear lookup. Counts follow the data as it grows.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const data = fs.readFileSync(process.env.BE_DATA_FILE || 'site/data.json', 'utf8');

function atlas() {
  const window = {};
  const document = { addEventListener() {}, querySelector() {}, querySelectorAll: () => [] };
  for (const file of ['base', 'trayectorias', 'ahora', 'tipos/pasaje']) {
    const source = fs.readFileSync(path.join('site/js', file + '.js'), 'utf8');
    const load = new Function('window', 'document', 'location', 'ResizeObserver', 'addEventListener', source);
    load(window, document, { protocol: 'file:', hash: '' }, class { observe() {} }, () => {});
  }
  const b = window.BE, D = JSON.parse(data);
  // The words of language.js in Spanish: the text with its {names} filled in.
  b.t = (key, es, vars = {}) => es.replace(/\{(\w+)\}/g, (all, k) => vars[k] ?? all);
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

test('first reading uses a book index and preserves every ordered chapter link', () => {
  const fast = atlas(), slow = atlas();
  slow.pasajeDeId = id => {
    const match = String(id).match(/^([a-z0-9-]+?)-(\d+)$/);
    if (!match) return null;
    const libro = slow.LIBROS.find(l => slow.norm(l.abr) === match[1]) ||
      slow.LIBROS.find(l => l.slug === match[1]);
    const cap = +match[2];
    return libro && cap && !(cap > libro.capitulos) ? { libro, cap } : null;
  };
  let reads = 0;
  for (const book of fast.LIBROS) {
    const abbreviation = book.abr;
    Object.defineProperty(book, 'abr', { get() { reads++; return abbreviation; } });
  }
  const postings = b => [...b.indiceReferencias()].map(([key, links]) => [key, [...links]]);
  const actual = postings(fast);
  assert.ok(reads < fast.LIBROS.length * 10, `${reads} abbreviation reads`);
  assert.ok(actual.flatMap(([, links]) => links).length > 14000);
  assert.deepEqual(actual, postings(slow));
  fast.LIBROS = [{ abr: 'A', slug: 'b', capitulos: 2 }, { abr: 'B', slug: 'c', capitulos: 1 }];
  assert.equal(fast.pasajeDeId('b-1').libro, fast.LIBROS[1]);
  assert.equal(fast.pasajeDeId('b-2'), null);
});

test('the cursor agrees with the full summary on both sides of date boundaries without scanning events', () => {
  const b = atlas();
  const short = p => p.nombre.split(',')[0];
  function expected(t) {
    const r = b.resumenAhora(t), w = b.dondeEsta(t);
    const heading = r.potencias.length > 1 ? `entre ${short(r.potencias[0])} y ${short(r.potencias.at(-1))}`
      : r.potencia?.nombre || r.era?.nombre;
    const paul = w ? `Pablo ${w.parada ? 'en' : 'hacia'} ${(w.parada ? w.en : w.sig).lugar.nombre}`
      : t >= b.P[0].a && t < b.P.at(-1).b + 5 ? 'Sin datos de Pablo' : '';
    const others = r.lugares.flatMap(g => g.xs.filter(x => x.persona !== 'pablo')
      .map(x => b.PERS[x.persona].nombre.replace(/^([^,]+), (.+)$/, '$1 ($2)') + ' en ' + g.lugar.nombre));
    return [heading, ...r.gobierno.filter(p => ['emperador', 'rey'].includes(p.tipo)).slice(0, 2).map(short),
      paul, ...others.slice(0, w ? 1 : 2), r.gobierno.find(p => p.tipo === 'gobernador')?.nombre].filter(Boolean).join(' · ');
  }
  const boundaries = [-4025, -2001, -605.5, -536, 0, 29.912, 31.40545917868714, 33, 48, 49.842, 50.3, 50.301, 51.6, 65, 99,
    b.P[0].a, b.P.at(-1).b + 5, ...b.estancias('pedro').slice(0, 5).flatMap(s => [s.a, s.b])];
  const times = boundaries.flatMap(t => [t - 1e-7, t, t + 1e-7]);
  const labels = times.map(expected);
  let reads = 0;
  const events = b.D.eventos;
  Object.defineProperty(b.D, 'eventos', { get() { reads++; return events; } });
  assert.deepEqual(times.map(t => b.fraseAhora(t)), labels);
  assert.equal(reads, 0);
});

test('«Gobierno» names who reigns at that moment, or says who begins and who ends that year', () => {
  const b = atlas(), at = (t) => { const r = b.resumenAhora(t); return r.gobierno.map((p) => p.id + (r.cambios.get(p) ? ` ${r.cambios.get(p)}` : '')); };
  const event = (id) => b.momentoEvento(b.D.eventos.find((e) => e.id === id));
  assert.deepEqual(at(event('adonias-intenta-hacerse-rey')), ['david'], 'David lives when Adonías tries to become king');
  const edom = at(event('edom-y-libna-se-rebelan-contra-jehoram-de-juda'));
  assert.ok(edom.includes('jehoram-de-juda') && !edom.some((x) => x.startsWith('ocozias')), `${edom}`);
  const death = event('muerte-de-jehoram-de-juda');
  assert.ok(!at(death + 1e-3).includes('jehoram-de-juda'), 'a dead king no longer reigns');
  assert.ok(at(death + 1e-3).includes('ocozias-de-juda'), 'his son reigns from then');
  assert.deepEqual(at(-999.5), ['salomon'], '1000 a.e.c.');
  // No event tells the death of Rehoboam: both are named in the year of the change, and it is said.
  assert.deepEqual(at(-978.5), ['rehoboam acaba', 'jeroboan-i', 'abias-de-juda empieza']);
  // Two kings of one throne in one year always come with their word.
  const mute = [];
  for (let t = -1115.5; t < 100; t += 0.25) {
    const r = b.resumenAhora(t), seen = new Map();
    for (const p of r.gobierno.filter((x) => x.tipo === 'rey' && x.lugares?.length)) for (const l of p.lugares) {
      const q = seen.get(l);
      if (q && !(r.cambios.has(p) && r.cambios.has(q)) && Math.min(q.fecha.hasta, p.fecha.hasta) === Math.max(q.fecha.desde, p.fecha.desde)) mute.push(`${t}: ${q.id} and ${p.id}`);
      seen.set(l, p);
    }
  }
  assert.deepEqual(mute, []);
});

test('the rows of «Ahora mismo» tell namesakes and prophets apart, point from the secular date to 607, and say a handover in words', () => {
  const b = atlas();
  b.chipsCitas = () => '';
  b.distinguishingLine = ({ id }) => `El de ${id}`;   // buscar.js; search-namesakes.test.mjs has its own test
  const rows = (t) => Object.fromEntries(b.filasAhora(b.resumenAhora(t), { max: 99 }).map(([k, v]) => [k, v.replace(/<br>/g, ' / ').replace(/<[^>]*>/g, '')]));
  const all = (t) => Object.values(rows(t)).join(' | ');
  const [stay] = b.estancias('nergal-sarezer-rabmag'), both = all((stay.a + stay.b) / 2);
  assert.match(both, /Nergal-Sarézer \(el de nergal-sarezer-rabmag\)/);
  assert.match(both, /Nergal-Sarézer \(el de nergal-sarezer-samgar\)/);
  assert.match(all(-518.5), /Ageo \(profeta\)/);
  assert.match(all(-518.5), /Zacarías \(profeta\)/);
  assert.doesNotMatch(all(-518.5), /\(profeta\) \(profeta\)/);
  for (const t of [-585.5, -584.5]) assert.equal(rows(t)['Otra fecha'], 'Fecha secular de «Babilonia destruye Jerusalén»; aquí va en 607 a.e.c.');
  for (const t of [-606.5, -583.5]) assert.equal(rows(t)['Otra fecha'], undefined);
  assert.match(rows(-842.5)['Época'], /^entre Egipto y Asiria: no se sabe cuándo pasó el poder/);
});
