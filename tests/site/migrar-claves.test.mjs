// site/js/migrar-claves.js: lo guardado con el prefijo anterior se junta con el nuevo, sin borrar ni pisar nada.
//
// No necesita navegador: carga el script con node:vm sobre un almacenamiento falso que se porta como localStorage.
//
//   node --test tests/site/migrar-claves.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const leer = (f) => fs.readFileSync(fileURLToPath(new URL(`../../site/js/${f}`, import.meta.url)), 'utf8');
const FUNDIR = leer('fundir-claves.js');
const CODE = leer('migrar-claves.js');

// Un almacenamiento con el orden de inserción de un Map. `falla(k)` decide qué setItem lanza un error de cuota.
function almacen(inicial = {}, { falla = () => false, getItemRoto = false } = {}) {
  const m = new Map(Object.entries(inicial));
  return {
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => { if (getItemRoto) throw new Error('SecurityError'); return m.has(k) ? m.get(k) : null; },
    setItem: (k, v) => { if (falla(k)) throw new Error('QuotaExceededError'); m.set(String(k), String(v)); },
    removeItem: (k) => { m.delete(k); },
    todo: () => Object.fromEntries(m),
  };
}
// Ejecuta el script como lo haría la página, con este almacenamiento como localStorage.
// Como en index.html, fundir-claves.js va antes; `sinFundir` prueba la página sin él.
function cargar(a, { sinFundir = false } = {}) {
  const ctx = { localStorage: a };
  ctx.window = ctx;
  vm.createContext(ctx);
  if (!sinFundir) vm.runInContext(FUNDIR, ctx);
  vm.runInContext(CODE, ctx);
  return ctx;
}
const marca = (a) => JSON.parse(a.todo()['biblical-atlas:migrado']);
// Las notas que se leen: una borrada deja solo la fecha de su borrado.
const notas = (a, p = 'biblical-atlas:') => Object.entries(JSON.parse(a.todo()[p + 'notes']).notes).filter(([, n]) => n.text).map(([k]) => k).sort();
const conNota = (raw, k, text) => { const o = JSON.parse(raw); o.notes[k] = { text }; return JSON.stringify(o); };

const NOTAS = '{"format":"biblical-earth-notes","version":1,"notes":{"persona:pablo":{"text":"Tarso"}}}';
const VIEJO = {
  'biblical-earth:notes': NOTAS,
  'biblical-earth:marcadores': '[{"t":50.3,"sel":"lugar:filipos"}]',
  'biblical-earth:leidos': '["hch-16"]',
  'biblical-earth:pref:reunion': '1',
  'biblical-earth:notes:unreadable:2026-09-01T00:00:00.000Z': 'ROTO {',
  'otra-cosa': 'x',
};

test('copia cada clave del prefijo anterior con el mismo valor y no quita ninguna', () => {
  const a = almacen(VIEJO);
  cargar(a);
  const t = a.todo();
  for (const [k, v] of Object.entries(VIEJO)) {
    assert.equal(t[k], v, `la clave ${k} sigue igual`);
    if (k.startsWith('biblical-earth:')) assert.equal(t['biblical-atlas:' + k.slice(15)], v, `${k} copiada`);
  }
  assert.deepEqual(Object.keys(marca(a)).sort(), ['leidos', 'marcadores', 'notes', 'notes:each', 'notes:unreadable:2026-09-01T00:00:00.000Z', 'pref:reunion']);
  assert.equal(Object.keys(t).filter((k) => !k.startsWith('biblical-')).join(), 'otra-cosa');
});

test('una clave nueva que ya existe conserva su valor', () => {
  const a = almacen({ ...VIEJO, 'biblical-atlas:notes': 'NUEVAS' });
  cargar(a);
  assert.equal(a.todo()['biblical-atlas:notes'], 'NUEVAS');
  assert.equal(a.todo()['biblical-earth:notes'], NOTAS);
  assert.ok(Object.entries(a.todo()).some(([k, v]) => k.startsWith('biblical-atlas:notes:unreadable:') && v === NOTAS));
});

test('ninguna clave antigua se borra', () => {
  const a = almacen(VIEJO);
  cargar(a);
  for (const k of Object.keys(VIEJO)) assert.ok(k in a.todo(), `${k} sigue ahí`);
});

test('una clave quitada después de migrar no vuelve en la carga siguiente', () => {
  const a = almacen(VIEJO);
  cargar(a);
  a.removeItem('biblical-atlas:marcadores');
  cargar(a);
  assert.ok(!('biblical-atlas:marcadores' in a.todo()));
});

test('si una copia falla, las otras se hacen, la marca no se pone y nada lanza', () => {
  const a = almacen(VIEJO, { falla: (k) => k === 'biblical-atlas:notes' });
  assert.doesNotThrow(() => cargar(a));
  const t = a.todo();
  assert.equal(t['biblical-atlas:leidos'], '["hch-16"]');
  assert.ok(!('biblical-atlas:notes' in t));
  assert.ok(!('biblical-atlas:migrado' in t));
  for (const [k, v] of Object.entries(VIEJO)) assert.equal(t[k], v);
});

test('la carga siguiente reintenta lo que falló', () => {
  let lleno = true;
  const a = almacen(VIEJO, { falla: (k) => lleno && k === 'biblical-atlas:notes' });
  cargar(a);
  lleno = false;
  cargar(a);
  assert.equal(a.todo()['biblical-atlas:notes'], NOTAS);
  assert.ok(marca(a).notes);
});

test('un almacenamiento que lanza al leer no para la página', () => {
  assert.doesNotThrow(() => cargar(almacen(VIEJO, { getItemRoto: true })));
  const ctx = { get localStorage() { throw new Error('SecurityError'); } };
  ctx.window = ctx;
  vm.createContext(ctx);
  assert.doesNotThrow(() => vm.runInContext(CODE, ctx));
});

test('una nota escrita en el prefijo nuevo mientras la copia no cabía no impide juntar las antiguas', () => {
  let lleno = true;
  const a = almacen(VIEJO, { falla: (k) => lleno && k === 'biblical-atlas:notes' });
  cargar(a);
  lleno = false;
  a.setItem('biblical-atlas:notes', '{"format":"biblical-atlas-notes","version":1,"notes":{"lugar:corinto":{"text":"Nueva"}}}');
  cargar(a);
  assert.deepEqual(notas(a), ['lugar:corinto', 'persona:pablo']);
  assert.equal(JSON.parse(a.todo()['biblical-atlas:notes']).notes['lugar:corinto'].text, 'Nueva');
});

test('lo que una pestaña con la versión anterior guarda después de migrar llega en la carga siguiente', () => {
  const a = almacen(VIEJO);
  cargar(a);
  a.setItem('biblical-earth:notes', conNota(NOTAS, 'lugar:corinto', 'Guardada en la pestaña vieja'));
  a.setItem('biblical-earth:leidos', '["hch-16","hch-17"]');
  cargar(a);
  assert.deepEqual(notas(a), ['lugar:corinto', 'persona:pablo']);
  assert.deepEqual(JSON.parse(a.todo()['biblical-atlas:leidos']), ['hch-16', 'hch-17']);
});

test('con los dos prefijos, los marcadores se unen y las notas se juntan por ficha', () => {
  const a = almacen({ ...VIEJO,
    'biblical-atlas:marcadores': '[{"t":-607,"sel":null}]',
    'biblical-atlas:notes': '{"format":"biblical-atlas-notes","version":1,"notes":{"lugar:roma":{"text":"Roma"}}}' });
  cargar(a);
  assert.deepEqual(JSON.parse(a.todo()['biblical-atlas:marcadores']), [{ t: -607, sel: null }, { t: 50.3, sel: 'lugar:filipos' }]);
  assert.deepEqual(notas(a), ['lugar:roma', 'persona:pablo']);
});

test('una clave antigua que no cambia no se vuelve a juntar, y la que cambia no trae de vuelta las demás', () => {
  const a = almacen(VIEJO);
  cargar(a);
  a.removeItem('biblical-atlas:pref:reunion');
  a.setItem('biblical-atlas:marcadores', '[]');
  cargar(a);
  a.setItem('biblical-earth:leidos', '["hch-16","hch-18"]');
  cargar(a);
  const t = a.todo();
  assert.ok(!('biblical-atlas:pref:reunion' in t));
  assert.equal(t['biblical-atlas:marcadores'], '[]');
  assert.deepEqual(JSON.parse(t['biblical-atlas:leidos']), ['hch-16', 'hch-18']);
});

test('juntar dos veces lo mismo no escribe nada la segunda', () => {
  const a = almacen({ ...VIEJO, 'biblical-atlas:notes': conNota(NOTAS, 'persona:pablo', 'Otra') });
  const ctx = cargar(a);
  const antes = JSON.stringify(a.todo());
  a.removeItem('biblical-atlas:migrado');
  assert.equal(ctx.migrarClaves(a, ctx.fundirClaves, '2026-10-01T00:00:00.000Z'), 0);
  const despues = a.todo();
  delete despues['biblical-atlas:migrado'];
  const previo = JSON.parse(antes);
  delete previo['biblical-atlas:migrado'];
  assert.deepEqual(despues, previo);
});

test('una marca en otro formato cuenta como vacía y se junta todo una vez', () => {
  const a = almacen({ ...VIEJO, 'biblical-atlas:migrado': '1' });
  cargar(a);
  assert.equal(a.todo()['biblical-atlas:notes'], NOTAS);
  assert.ok(marca(a).notes);
});

test('sin fundir-claves.js no escribe nada ni lanza', () => {
  const a = almacen(VIEJO);
  assert.doesNotThrow(() => cargar(a, { sinFundir: true }));
  assert.ok(!Object.keys(a.todo()).some((k) => k.startsWith('biblical-atlas:')));
});

// ---------------------------------------------------------------------------
// Re-check a, b, c + full matrix for biblical-earth:notes
// ---------------------------------------------------------------------------
const mkStore = (notes, fmt = 'biblical-earth-notes') => JSON.stringify({ format: fmt, version: 1, notes });
const mkNote = (text, updated) => ({ text, label: '', created: updated, updated });

test('a: A, B, C migrated, A deleted on released version (no mark), B deleted with mark -> reload never revives A or B', () => {
  const oldRaw = mkStore({
    'persona:a': mkNote('Nota A', '2026-01-01T00:00:00.000Z'),
    'persona:b': mkNote('Nota B', '2026-01-01T00:00:00.000Z'),
    'persona:c': mkNote('Nota C', '2026-01-01T00:00:00.000Z'),
  });
  // Simulate state left by released version: old store still present with known fingerprint, A already deleted from new store.
  const a = almacen({ 'biblical-earth:notes': oldRaw });
  const ctx0 = cargar(a);
  // Restore oldRaw + known fingerprint as released v3.3.0 left it, delete A (without mark) and B (with mark).
  const fp = marca(a).notes;
  a.setItem('biblical-earth:notes', oldRaw);
  a.setItem('biblical-atlas:migrado', JSON.stringify({ notes: fp }));
  a.setItem('biblical-atlas:notes', mkStore({ 'persona:b': { deleted: '2026-02-01T00:00:00.000Z' }, 'persona:c': mkNote('Nota C', '2026-01-01T00:00:00.000Z') }, 'biblical-atlas-notes'));
  cargar(a);
  assert.deepEqual(notas(a), ['persona:c']);
  assert.equal(a.todo()['biblical-earth:notes'], oldRaw);
  // Even if an older tab later rewrites biblical-earth:notes with B still older than the deletion mark, B does not return.
  a.setItem('biblical-earth:notes', mkStore({ 'persona:b': mkNote('Nota B', '2026-01-01T00:00:00.000Z'), 'persona:d': mkNote('Nota D', '2026-03-01T00:00:00.000Z') }));
  cargar(a);
  assert.deepEqual(notas(a), ['persona:c', 'persona:d']);
  assert.ok(ctx0);
});

test('b: older tab writes a newer version of a note -> the note here does not change, the other goes aside, and no storage listener runs mid-session', () => {
  const listeners = [];
  const a = almacen({
    'biblical-atlas:notes': mkStore({ 'persona:pablo': mkNote('Versión vieja', '2026-01-01T00:00:00.000Z') }, 'biblical-atlas-notes'),
    'biblical-earth:notes': mkStore({ 'persona:pablo': mkNote('Versión nueva en pestaña vieja', '2026-02-01T00:00:00.000Z') }),
  });
  const ctx = { localStorage: a, addEventListener: (ev, fn) => listeners.push([ev, fn]) };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(FUNDIR, ctx);
  vm.runInContext(CODE, ctx);
  assert.equal(JSON.parse(a.todo()['biblical-atlas:notes']).notes['persona:pablo'].text, 'Versión vieja');
  assert.deepEqual(asides(a).map((x) => JSON.parse(x).notes['persona:pablo'].text), ['Versión nueva en pestaña vieja']);
  assert.equal(listeners.some(([ev]) => ev === 'storage'), false, 'points 1+2: migrar-claves.js must not attach a storage listener');
});

test('c: edit a migrated note and delete another -> reload creates zero false unreadable copies', () => {
  const oldRaw = mkStore({
    'persona:pablo': mkNote('Pablo original', '2026-01-01T00:00:00.000Z'),
    'persona:bernabe': mkNote('Bernabé original', '2026-01-01T00:00:00.000Z'),
  });
  const a = almacen({ 'biblical-earth:notes': oldRaw });
  cargar(a);
  const fp = marca(a).notes;
  // Simulate released version state: old key still there with known fingerprint, pablo edited, bernabe deleted.
  a.setItem('biblical-earth:notes', oldRaw);
  a.setItem('biblical-atlas:migrado', JSON.stringify({ notes: fp }));
  a.setItem('biblical-atlas:notes', mkStore({ 'persona:pablo': mkNote('Pablo editado', '2026-02-01T00:00:00.000Z') }, 'biblical-atlas-notes'));
  cargar(a);
  const unreadable = Object.keys(a.todo()).filter((k) => k.startsWith('biblical-atlas:notes:unreadable:'));
  assert.deepEqual(unreadable, [], `false unreadable copies: ${unreadable.join(', ')}`);
  assert.equal(JSON.parse(a.todo()['biblical-atlas:notes']).notes['persona:pablo'].text, 'Pablo editado');
  assert.equal(a.todo()['biblical-earth:notes'], oldRaw);
});

test('unreadable old store is kept aside once and not copied again, and two reloads in a row write nothing', () => {
  const a = almacen({ 'biblical-earth:notes': 'ROTO {' });
  cargar(a);
  const copies1 = Object.keys(a.todo()).filter((k) => k.startsWith('biblical-atlas:notes:unreadable:'));
  assert.equal(copies1.length, 1);
  assert.equal(a.todo()[copies1[0]], 'ROTO {');
  assert.equal(a.todo()['biblical-earth:notes'], 'ROTO {');
  // Same unreadable string reappears -> not copied a second time.
  a.setItem('biblical-earth:notes', 'ROTO {');
  cargar(a);
  const copies2 = Object.keys(a.todo()).filter((k) => k.startsWith('biblical-atlas:notes:unreadable:'));
  assert.equal(copies2.length, 1, 'unreadable store was copied twice');
  // Two reloads in a row write nothing.
  const ctx = cargar(a);
  assert.equal(ctx.migrarClaves(a, ctx.fundirClaves, '2026-10-01T00:00:00.000Z'), 0);
});

test('point 5: older clashing note sets aside only what clashes and what was deleted here without having been moved', () => {
  const a = almacen({
    'biblical-atlas:notes': mkStore({ 'persona:pablo': mkNote('Pablo editado hoy', '2026-03-01T00:00:00.000Z'), 'lugar:corinto': { deleted: '2026-03-01T00:00:00.000Z' } }, 'biblical-atlas-notes'),
    'biblical-earth:notes': mkStore({
      'persona:pablo': mkNote('Pablo versión vieja', '2026-01-01T00:00:00.000Z'),
      'lugar:corinto': mkNote('Corinto borrada', '2026-01-01T00:00:00.000Z'),
      'persona:timoteo': mkNote('Timoteo solo en vieja', '2026-01-01T00:00:00.000Z'),
    }),
  });
  cargar(a);
  assert.deepEqual(notas(a), ['persona:pablo', 'persona:timoteo']);
  const asideKey = Object.keys(a.todo()).find((k) => k.startsWith('biblical-atlas:notes:unreadable:'));
  assert.ok(asideKey, 'clashing older version was not set aside');
  const aside = JSON.parse(a.todo()[asideKey]);
  assert.deepEqual(Object.keys(aside.notes).sort(), ['lugar:corinto', 'persona:pablo'], 'only what clashes and what was never moved');
});

// ---------------------------------------------------------------------------
// The old key stays: what was moved is known note by note
// ---------------------------------------------------------------------------
const DAY = (n) => `2026-0${n}-01T00:00:00.000Z`;
const asides = (a) => Object.entries(a.todo()).filter(([k]) => k.startsWith('biblical-atlas:notes:unreadable:')).map(([, v]) => v);

test('notes of a newer version of the site stay untouched, and the old ones go aside whole', () => {
  const newer = JSON.stringify({ format: 'biblical-atlas-notes', version: 2, notes: { 'persona:pablo': { body: ['v2'] } }, more: 1 });
  const old = mkStore({ 'persona:pablo': mkNote('Pablo', DAY(5)), 'lugar:corinto': mkNote('Corinto', DAY(5)) });
  const a = almacen({ 'biblical-atlas:notes': newer, 'biblical-earth:notes': old });
  cargar(a);
  assert.equal(a.todo()['biblical-atlas:notes'], newer, 'the newer store was rewritten');
  assert.deepEqual(asides(a), [old]);
  const before = a.todo();
  cargar(a);
  assert.deepEqual(a.todo(), before, 'the second load wrote something');
});

test('old notes of a version or a format this site does not know go aside whole and are not mixed in', () => {
  for (const old of [JSON.stringify({ format: 'biblical-earth-notes', version: 2, notes: { 'lugar:roma': { body: 'v2' } } }), JSON.stringify({ format: 'otra-cosa', version: 1, notes: { 'lugar:roma': mkNote('Roma', DAY(1)) } })]) {
    const now = mkStore({ 'persona:pablo': mkNote('Pablo', DAY(1)) }, 'biblical-atlas-notes');
    const a = almacen({ 'biblical-atlas:notes': now, 'biblical-earth:notes': old });
    cargar(a);
    assert.equal(a.todo()['biblical-atlas:notes'], now);
    assert.deepEqual(asides(a), [old]);
  }
});

test('what a tab with the old code saves while the notes are being moved arrives on the next load', () => {
  const first = mkStore({ 'persona:pablo': mkNote('Pablo', DAY(1)) });
  const later = mkStore({ 'persona:pablo': mkNote('Pablo', DAY(1)), 'lugar:corinto': mkNote('Corinto, de la otra pestaña', DAY(2)) });
  const a = almacen({ 'biblical-earth:notes': first });
  const { setItem } = a;
  a.setItem = (k, v) => { setItem(k, v); if (k === 'biblical-atlas:notes') setItem('biblical-earth:notes', later); };
  cargar(a);
  a.setItem = setItem;
  assert.equal(a.todo()['biblical-earth:notes'], later, 'the note saved meanwhile was removed with its key');
  cargar(a);
  assert.deepEqual(notas(a), ['lugar:corinto', 'persona:pablo']);
});

test('what another tab saves in the new key just before ours is written is not lost', () => {
  const a = almacen({ 'biblical-earth:notes': mkStore({ 'persona:pablo': mkNote('Pablo', DAY(1)) }) });
  const { getItem } = a;
  const other = mkStore({ 'lugar:roma': mkNote('Roma', DAY(2)) }, 'biblical-atlas-notes');
  // The other tab saves after this one has read the whole storage.
  a.getItem = (k) => { const v = getItem(k); if (k === 'biblical-earth:notes' && getItem('biblical-atlas:notes') === null) a.setItem('biblical-atlas:notes', other); return v; };
  cargar(a);
  a.getItem = getItem;
  cargar(a);
  assert.deepEqual(notas(a), ['lugar:roma', 'persona:pablo']);
});

test('a note deleted here does not come back when the old store changes in another note, with or without its mark', () => {
  const old = { 'persona:pablo': mkNote('Pablo', DAY(1)), 'lugar:roma': mkNote('Roma', DAY(1)) };
  const a = almacen({ 'biblical-earth:notes': mkStore(old) });
  cargar(a);
  a.setItem('biblical-atlas:notes', mkStore({ 'lugar:roma': old['lugar:roma'] }, 'biblical-atlas-notes'));   // Pablo deleted; the mark could not be saved
  a.setItem('biblical-earth:notes', mkStore({ ...old, 'lugar:corinto': mkNote('Corinto', DAY(3)) }));
  cargar(a);
  assert.deepEqual(notas(a), ['lugar:corinto', 'lugar:roma']);
  // Written again in the old tab, it is a new note: it comes.
  a.setItem('biblical-earth:notes', mkStore({ ...old, 'persona:pablo': mkNote('Pablo otra vez', DAY(4)) }));
  cargar(a);
  assert.deepEqual(notas(a), ['lugar:corinto', 'lugar:roma', 'persona:pablo']);
});

test('the notes already moved stay known when another key does not fit', () => {
  let full = true;
  const a = almacen(VIEJO, { falla: (k) => full && k === 'biblical-atlas:marcadores' });
  cargar(a);
  a.removeItem('biblical-atlas:notes');   // the reader deletes the only note
  cargar(a);
  assert.ok(!('biblical-atlas:notes' in a.todo()), 'the deleted note came back');
  full = false;
  cargar(a);
  assert.ok('biblical-atlas:marcadores' in a.todo());
  assert.ok(!('biblical-atlas:notes' in a.todo()));
});

test('two sets of notes set aside at the same moment are both kept', () => {
  const at = '2026-10-01T00:00:00.000Z';
  const a = almacen({ ['biblical-atlas:notes:unreadable:' + at]: 'OTRA', 'biblical-earth:notes': 'ROTO {' });
  const ctx = cargar(almacen({}));
  ctx.migrarClaves(a, ctx.fundirClaves, at);
  assert.deepEqual(asides(a).sort(), ['OTRA', 'ROTO {']);
});

test('two tabs that set notes aside in the same instant keep both copies', () => {
  const at = '2026-10-01T00:00:00.000Z', a = almacen({ 'biblical-earth:notes': 'ROTO-1 {' });
  const one = cargar(almacen({})), two = cargar(almacen({})), { setItem } = a;
  a.setItem = (k, v) => {   // the other tab does all its work between the name that this one chose and its write
    a.setItem = setItem;
    a.setItem('biblical-earth:notes', 'ROTO-2 {');
    two.migrarClaves(a, two.fundirClaves, at);
    a.setItem(k, v);
  };
  one.migrarClaves(a, one.fundirClaves, at);
  assert.deepEqual(asides(a).sort(), ['ROTO-1 {', 'ROTO-2 {']);
});

test('a tab that began before another one does not write its older record over the newer', () => {
  const A = mkNote('Pablo', DAY(1)), both = { 'persona:pablo': A, 'lugar:roma': mkNote('Roma', DAY(2)) };
  const a = almacen({ 'biblical-atlas:notes': mkStore({ 'persona:pablo': A }, 'biblical-atlas-notes'), 'biblical-earth:notes': mkStore({ 'persona:pablo': A }) });
  const { getItem } = a;
  a.getItem = (k) => {
    const v = getItem(k);
    if (k === 'biblical-earth:notes') {   // the last key this tab reads: a tab with the old code adds Roma, and another tab moves it
      a.getItem = getItem;
      a.setItem('biblical-earth:notes', mkStore(both));
      cargar(a);
    }
    return v;
  };
  cargar(a);
  assert.deepEqual(notas(a), ['lugar:roma', 'persona:pablo']);
  a.setItem('biblical-atlas:notes', mkStore({ 'persona:pablo': A }, 'biblical-atlas-notes'));   // Roma deleted by a tab that leaves no mark
  cargar(a);
  assert.deepEqual(notas(a), ['persona:pablo']);
  assert.deepEqual(asides(a), []);
});

test('a version of a deleted note that the reader never saw here is set aside, neither lost nor put back', () => {
  const a = almacen({ 'biblical-earth:notes': mkStore({ 'persona:pablo': mkNote('Pablo', DAY(1)) }) });
  cargar(a);
  a.setItem('biblical-earth:notes', mkStore({ 'persona:pablo': mkNote('Pablo, cambiada en la otra pestaña', DAY(2)) }));
  a.setItem('biblical-atlas:notes', mkStore({ 'persona:pablo': { deleted: DAY(3) } }, 'biblical-atlas-notes'));
  cargar(a);
  assert.deepEqual(notas(a), []);
  assert.deepEqual(asides(a).map((x) => JSON.parse(x).notes['persona:pablo'].text), ['Pablo, cambiada en la otra pestaña']);
});

test('an old note never moved, whose card had another note made and deleted here, is set aside; one moved and deleted is not', () => {
  const moved = { 'persona:a': mkNote('A', DAY(1)) };
  const a = almacen({ 'biblical-earth:notes': mkStore(moved) });
  cargar(a);
  a.setItem('biblical-earth:notes', mkStore({ ...moved, 'persona:b': mkNote('B, de la pestaña vieja', DAY(2)) }));
  a.setItem('biblical-atlas:notes', mkStore({ 'persona:a': { deleted: DAY(3) }, 'persona:b': { deleted: DAY(3) } }, 'biblical-atlas-notes'));
  cargar(a);
  cargar(a);
  assert.deepEqual(notas(a), []);
  assert.deepEqual(asides(a).map((x) => JSON.parse(x).notes), [{ 'persona:b': mkNote('B, de la pestaña vieja', DAY(2)) }]);
});

test('a deletion dated at the start of the clock is a deletion', () => {
  const zero = new Date(0).toISOString(), a = almacen({
    'biblical-atlas:notes': mkStore({ 'persona:pablo': { deleted: zero } }, 'biblical-atlas-notes'),
    'biblical-earth:notes': mkStore({ 'persona:pablo': mkNote('Pablo', DAY(1)) }) });
  cargar(a);
  assert.deepEqual(notas(a), ['persona:pablo'], 'a later note comes');
  assert.deepEqual(asides(a), []);
});

test('a record of another tab that is not a list of notes is left out', () => {
  for (const each of ['texto', ['x', 'y']]) {
    const a = almacen({ 'biblical-earth:notes': mkStore({ 'persona:pablo': mkNote('Pablo', DAY(1)) }) });
    const { getItem } = a;
    a.getItem = (k) => { const v = getItem(k); if (k === 'biblical-earth:notes') a.setItem('biblical-atlas:migrado', JSON.stringify({ leidos: '1:a', 'notes:each': each })); return v; };
    cargar(a);
    assert.deepEqual(Object.keys(marca(a)['notes:each']), ['persona:pablo']);
    assert.equal(marca(a).leidos, '1:a');
  }
});
