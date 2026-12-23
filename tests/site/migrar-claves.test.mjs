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
const notas = (a, p = 'biblical-atlas:') => Object.keys(JSON.parse(a.todo()[p + 'notes']).notes).sort();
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

test('copia cada clave del prefijo anterior con el mismo valor, quita la de notas tras verificarla y deja las demás', () => {
  const a = almacen(VIEJO);
  cargar(a);
  const t = a.todo();
  for (const [k, v] of Object.entries(VIEJO)) {
    if (k === 'biblical-earth:notes') {
      assert.equal(t[k], undefined, 'biblical-earth:notes se retira tras verificar la copia');
      assert.equal(t['biblical-atlas:notes'], v, `${k} copiada`);
      continue;
    }
    assert.equal(t[k], v, `la clave ${k} sigue igual`);
    if (k.startsWith('biblical-earth:')) assert.equal(t['biblical-atlas:' + k.slice(15)], v, `${k} copiada`);
  }
  assert.deepEqual(Object.keys(marca(a)).sort(), ['leidos', 'marcadores', 'notes', 'notes:unreadable:2026-09-01T00:00:00.000Z', 'pref:reunion']);
  assert.equal(Object.keys(t).filter((k) => !k.startsWith('biblical-')).join(), 'otra-cosa');
});

test('una clave nueva que ya existe conserva su valor', () => {
  const a = almacen({ ...VIEJO, 'biblical-atlas:notes': 'NUEVAS' });
  cargar(a);
  assert.equal(a.todo()['biblical-atlas:notes'], 'NUEVAS');
  assert.equal(a.todo()['biblical-earth:notes'], undefined);
  assert.ok(Object.entries(a.todo()).some(([k, v]) => k.startsWith('biblical-atlas:notes:unreadable:') && v === NOTAS));
});

test('ninguna clave antigua que no sea notas se borra', () => {
  const a = almacen(VIEJO);
  cargar(a);
  for (const k of Object.keys(VIEJO)) {
    if (k === 'biblical-earth:notes') continue;
    assert.ok(k in a.todo(), `${k} sigue ahí`);
  }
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
  a.setItem('biblical-atlas:notes', mkStore({ 'persona:c': mkNote('Nota C', '2026-01-01T00:00:00.000Z') }, 'biblical-atlas-notes'));
  a.setItem('biblical-atlas:notes:deleted', JSON.stringify({ 'persona:b': '2026-02-01T00:00:00.000Z' }));
  cargar(a);
  assert.deepEqual(notas(a), ['persona:c']);
  assert.equal(a.todo()['biblical-earth:notes'], undefined);
  // Even if an older tab later rewrites biblical-earth:notes with B still older than the deletion mark, B does not return.
  a.setItem('biblical-earth:notes', mkStore({ 'persona:b': mkNote('Nota B', '2026-01-01T00:00:00.000Z'), 'persona:d': mkNote('Nota D', '2026-03-01T00:00:00.000Z') }));
  cargar(a);
  assert.deepEqual(notas(a), ['persona:c', 'persona:d']);
  assert.ok(ctx0);
});

test('b: older tab writes a newer version of a note -> arrives on next load without losing newer text, and no storage listener runs mid-session', () => {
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
  const txt = JSON.parse(a.todo()['biblical-atlas:notes']).notes['persona:pablo'].text;
  assert.ok(txt.includes('Versión nueva en pestaña vieja') && txt.includes('Versión vieja'), `lost text: ${txt}`);
  assert.equal(a.todo()['biblical-earth:notes'], undefined);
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
  assert.equal(a.todo()['biblical-earth:notes'], undefined);
});

test('unreadable old store is kept aside once and not copied again, and two reloads in a row write nothing', () => {
  const a = almacen({ 'biblical-earth:notes': 'ROTO {' });
  cargar(a);
  const copies1 = Object.keys(a.todo()).filter((k) => k.startsWith('biblical-atlas:notes:unreadable:'));
  assert.equal(copies1.length, 1);
  assert.equal(a.todo()[copies1[0]], 'ROTO {');
  assert.equal(a.todo()['biblical-earth:notes'], undefined);
  // Same unreadable string reappears -> not copied a second time.
  a.setItem('biblical-earth:notes', 'ROTO {');
  cargar(a);
  const copies2 = Object.keys(a.todo()).filter((k) => k.startsWith('biblical-atlas:notes:unreadable:'));
  assert.equal(copies2.length, 1, 'unreadable store was copied twice');
  // Two reloads in a row write nothing.
  const ctx = cargar(a);
  assert.equal(ctx.migrarClaves(a, ctx.fundirClaves, '2026-10-01T00:00:00.000Z'), 0);
});

test('point 5: older clashing note sets aside only clashing notes, never a note with a deletion mark', () => {
  const a = almacen({
    'biblical-atlas:notes': mkStore({ 'persona:pablo': mkNote('Pablo editado hoy', '2026-03-01T00:00:00.000Z') }, 'biblical-atlas-notes'),
    'biblical-atlas:notes:deleted': JSON.stringify({ 'lugar:corinto': '2026-03-01T00:00:00.000Z' }),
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
  assert.deepEqual(Object.keys(aside.notes), ['persona:pablo'], 'set aside non-clashing or deleted notes');
});
