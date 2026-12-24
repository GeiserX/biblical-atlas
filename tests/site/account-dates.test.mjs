// When the events and the stops of the built data fall, read in node:vm from base.js and trayectorias.js, without a browser:
// two events told in an order keep it, also when two books tell them; a traveller leaves before what happens where he goes; a stop
// is inside the date of its journey; and the buttons «Suceso anterior» and «Suceso siguiente» go through every event.
//
//   BE_DATA_FILE=site/data.json node --test tests/site/account-dates.test.mjs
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
/** base.js and trayectorias.js with these data. Only what the two modules touch while loading exists. */
function load(data) {
  const none = () => null;
  const el = new Proxy({}, { get: (t, k) => (k === 'classList' ? { add: none, remove: none, toggle: none, contains: () => false } : k === 'style' ? {} : none) });
  const document = { querySelector: none, querySelectorAll: () => [], addEventListener: none, documentElement: el, head: el, body: el, createElement: () => el };
  const window = { addEventListener: none, location: { protocol: 'http:', hash: '' }, document };
  const ctx = { window, document, location: window.location, matchMedia: () => ({ matches: false, addEventListener: none }),
    ResizeObserver: class { observe() {} }, MutationObserver: class { observe() {} },
    sessionStorage: { getItem: none, setItem: none }, localStorage: { getItem: none, setItem: none }, setTimeout, clearTimeout, console };
  vm.createContext(ctx);
  for (const f of ['base.js', 'trayectorias.js', 'tipos/parada.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, 'site/js', f), 'utf8'), ctx, { filename: f });
  Object.assign(window.BE, { D: data, L: data.lugares, PERS: data.personas, avisar: none });
  window.BE.P = window.BE.prepararParadas();
  return window.BE;
}
before(() => {
  let file = process.env.BE_DATA_FILE || path.join(ROOT, 'site/data.json');
  if (!fs.existsSync(file)) {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'be-account-'));
    execFileSync('python3', [path.join(ROOT, 'scripts/build.py'), '--out', tmp], { cwd: ROOT, stdio: 'pipe' });
    file = path.join(tmp, 'data.json');
  }
  D = JSON.parse(fs.readFileSync(file, 'utf8'));
  BE = load(D);
});
after(() => { if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); });

const win = (id) => { const e = D.eventos.find((x) => x.id === id); assert.ok(e, `${id} is in the data`); return BE.ventanaEvento(e); };
const mid = (id) => { const w = win(id); return (w[0] + w[1]) / 2; };
/** The stops of a journey as the timeline draws them, by their order in the data. */
const stops = (who, id) => new Map((who === 'pablo' ? BE.P : BE.estancias(who)).filter((s) => s.viaje?.id === id).map((s) => [s.p.orden, s]));
const day = (t) => { const d = BE.diaHebreo(t); return `${d.dia} ${d.nombre}`; };
const month = (y, mes, dia) => BE.ventanaFecha({ desde: y, hasta: y, tipo: 'anclada', detalle: { mes, ...(dia ? { dia } : {}) } });

test('what the account tells first comes first, also when two books tell it', () => {
  const pairs = [
    ['muerte-de-saul', 'david-manda-matar-al-amalequita-que-dice-haber-matado-a-saul'], ['muerte-de-saul', 'david-canta-el-arco-por-saul-y-jonatan'],
    ['jehova-instituye-la-pascua', 'primera-pascua'],
    ['jose-se-da-a-conocer', 'jacob-entra-en-egipto'], ['faraon-invita-a-la-familia-de-jacob', 'jacob-entra-en-egipto'], ['jacob-sabe-que-jose-vive', 'jacob-entra-en-egipto'],
    ['muerte-de-acab', 'jehu-reprende-a-jehosafat'], ['agripa-y-berenice-visitan-a-festo', 'defensa-ante-agripa'],
    ['decreto-de-ciro', 'ciro-devuelve-los-utensilios-del-templo'], ['edom-y-libna-se-rebelan-contra-jehoram-de-juda', 'muerte-de-jehoram-de-juda'],
    ['israel-toma-hai', 'los-gabaonitas-enganan-a-josue'], ['dioses-en-listra', 'apedrean-a-pablo-en-listra'],
    ['amasias-adora-a-los-dioses-de-seir', 'jehoas-vence-a-amasias-en-bet-semes'],
    ...['david-habla-a-los-principes-de-israel-sobre-el-templo', 'david-entrega-a-salomon-el-plano-del-templo', 'david-y-los-principes-dan-ofrendas-para-el-templo',
      'david-alaba-a-jehova-ante-la-congregacion', 'salomon-es-ungido-rey-por-segunda-vez', 'david-busca-hebronitas-capaces-en-jazer'].map((id) => [id, 'muerte-de-david']),
  ];
  assert.deepEqual(pairs.filter(([a, b]) => !(mid(a) < mid(b))).map(([a, b]) => `${a} ${mid(a).toFixed(3)}, ${b} ${mid(b).toFixed(3)}`), []);
});

test('José leaves Nazaret before Jesus is born, and is in Belén that day', () => {
  const s = stops('jose-esposo-de-maria', 'de-nazaret-a-belen'), birth = win('nacimiento-de-jesus');
  assert.ok(s.get(1).b < birth[0], `Nazaret until ${day(s.get(1).b)}, the birth on ${day(birth[0])}`);
  assert.ok(s.get(2).a <= birth[0] + 1e-9 && s.get(2).b >= birth[1] - 1e-9, `Belén ${s.get(2).a}..${s.get(2).b}`);
});

test('Israel is back at Cadés in nisán of 1474, after the other camps and before Aarón dies', () => {
  const s = stops('moises', 'treinta-y-ocho-anos-en-el-desierto'), nisan = month(-1473, 'nisan'), cades = s.get(20);
  assert.equal(cades?.lugar.id, 'cades');
  assert.ok(cades.a >= nisan[0] - 1e-9 && cades.a < nisan[1], `${cades.a}, nisán is ${nisan}`);
  for (let i = 15; i < 20; i++) assert.ok(s.get(i).b <= cades.a, `the camp ${i} is before Cadés`);
});

test('the third journey ends in Jerusalén by Pentecostés of 56, and the arrest comes after it', () => {
  const s = stops('pablo', 'tercer-viaje'), bread = month(56, 'nisan', 14), feast = month(56, 'sivan', 6), at = (n) => s.get(n);
  assert.ok(at(8).a < bread[1] + 1e-9 && at(8).b > bread[0], `at Filipos for the feast: ${day(at(8).a)}`);
  for (let i = 9; i <= 21; i++) assert.ok(at(i).a >= at(i - 1).a, `the stop ${i} is after ${i - 1}`);
  assert.ok(at(20).a < feast[1], `Cesarea before Pentecostés: ${day(at(20).a)}`);
  assert.ok(at(21).a <= feast[1] && at(21).a > feast[0] - 20 * BE.DIA, `Jerusalén by Pentecostés: ${day(at(21).a)}`);
  assert.ok(mid('arresto-en-el-templo') > feast[0], 'the arrest is after the feast');
  assert.equal(day(BE.tipo('parada').momento('tercer-viaje/21')), '6 Siván', 'its card opens on the day of the feast');
});

test('«Suceso siguiente» and «Suceso anterior» go through every event once, each way, and never back in time', () => {
  const dated = D.eventos.filter((e) => BE.ventanaEvento(e)), seen = [];
  let id = dated.map((e) => e.id).find((x) => BE.sucesoVecino(x, -1) == null);
  for (; id && seen.length <= dated.length; id = BE.sucesoVecino(id, 1)) seen.push(id);
  assert.equal(seen.length, dated.length);
  assert.equal(new Set(seen).size, seen.length);
  seen.forEach((x, i) => { if (i) { assert.equal(BE.sucesoVecino(x, -1), seen[i - 1]); assert.ok(mid(x) >= mid(seen[i - 1]) - 1e-5, x); } });
  assert.equal(BE.sucesoVecino('dioses-en-listra', 1), 'apedrean-a-pablo-en-listra');
});

// The rules, on made-up data. Ana is the one who travels.
const MONTHS = ['nisan', 'iyar', 'sivan', 'tamuz', 'ab', 'elul', 'tisri', 'bul', 'kislev', 'tebet', 'sebat', 'adar'].map((id, i) => ({ id, orden: i + 1, nombre: id }));
const range = (desde, hasta, extra = {}) => ({ desde, hasta, tipo: 'narrativa', texto: '', ...extra });
const act = (id, lugares, orden, fecha, pasaje, extra = {}) => ({ id, titulo: id, personas: ['ana'], presentes: ['ana'], lugares, pasajes: [pasaje], fecha, ...(orden ? { orden_relato: { serie: 's', orden } } : {}), ...extra });
const stop = (orden, lugar, referencia, fecha) => ({ orden, lugar, referencia, fecha });
function madeUp({ who = 'ana', events, stops: paradas, date, people = {}, places = {}, journeys }) {
  const personas = { [who]: { id: who, nombre: who }, ...people };
  const M = load({ eventos: events, personas, lugares: { ...Object.fromEntries(['a', 'b', 'c', 'd'].map((id, i) => [id, { id, nombre: id, lat: 31 + i, lon: 35 }])), ...places },
    viajes: journeys || [{ id: 'j', persona: who, fecha: date, paradas }], cartas: [], periodos: [], calendario: { meses: MONTHS } });
  const w = (id) => M.ventanaEvento(events.find((e) => e.id === id));
  return { M, w, s: new Map((who === 'pablo' ? M.P : M.estancias(who)).filter((x) => x.viaje).map((x) => [x.p.orden, x])) };
}

test('who sets out towards an event has left before it starts', () => {
  const f = range(-843, -843);
  const { w, s } = madeUp({ date: f, events: [act('before', ['c'], 1, f, 'Jon 1:1'), act('there', ['b', 'a'], 2, f, 'Jon 3:1-4')], stops: [stop(1, 'a', 'Jon 3:1', f), stop(2, 'b', 'Jon 3:4', f)] });
  assert.ok(s.get(1).b < w('there')[0], `at the first stop until ${s.get(1).b}, the event starts at ${w('there')[0]}`);
  assert.ok(s.get(1).a >= w('before')[1] - 1e-9, 'and not before what was told earlier is over');
  assert.ok(s.get(2).a <= w('there')[0] + 1e-9, 'there when it starts');
});

test('an event that only names a camp does not move it when the journey never goes to the place of the event', () => {
  const f = range(-1512, -1473), late = range(-1473, -1473);
  const { w, s } = madeUp({ date: f, events: [act('dies', ['d', 'a'], 1, late, 'Dt 10:6')], stops: [stop(1, 'a', 'Dt 10:6', f), stop(2, 'b', 'Nu 33:32', f)] });
  assert.ok(s.get(1).b < w('dies')[0] - 1, `${s.get(1).b} is years before ${w('dies')[0]}`);
});

test('a stop without a day of its own stays inside its date, also when the next anchor is years later', () => {
  const f = range(-843, -843), later = range(-823, -823, { tipo: 'anclada' });
  const { s } = madeUp({ journeys: [{ id: 'j', persona: 'ana', fecha: f, paradas: [stop(1, 'a', '', f), stop(2, 'b', '', f), stop(3, 'c', '', f)] }, { id: 'k', persona: 'ana', fecha: later, paradas: [stop(9, 'd', '', later)] }], events: [] });
  for (const i of [1, 2, 3]) assert.ok(s.get(i).a >= -843 && s.get(i).b <= -842, `stop ${i}: ${s.get(i).a}..${s.get(i).b}`);
});

test('two events of one stop come in the order of the account, with room for what happens elsewhere between them', () => {
  const f = range(48, 48, { tipo: 'anclada' }), date = { ...f };
  const one = act('one', ['a'], 1, f, 'Hch 14:8-18', { personas: ['pablo', 'bea'], presentes: ['pablo'] }), two = act('two', ['a'], 3, f, 'Hch 14:19', { personas: ['pablo'], presentes: ['pablo'] });
  const between = act('between', ['b'], 2, f, 'Hch 14:18', { personas: ['bea'], presentes: ['bea'] });
  const people = { bea: { id: 'bea', nombre: 'bea' } }, stops = [stop(1, 'c', 'Hch 14:1', f), stop(2, 'a', 'Hch 14:8-19', f), stop(3, 'd', 'Hch 14:20', f)];
  const plain = madeUp({ who: 'pablo', people, date, events: [one, two], stops });
  assert.ok(plain.w('one')[1] <= plain.w('two')[0] + 1e-9 && plain.w('one')[0] < plain.w('two')[0], `${plain.w('one')} then ${plain.w('two')}`);
  const roomy = madeUp({ who: 'pablo', people, date, events: [one, between, two], stops });
  assert.ok(roomy.w('two')[0] - roomy.w('one')[1] > 1e-6, 'the event told between them has its room');
});

test('who has to be at the next event of a block has the days to walk there', () => {
  const f = range(-1070, -1050), stops = [stop(1, 'a', '2Sa 11:1', f), stop(2, 'd', '2Sa 11:14', f)], walk = 333.6 / 30;   // a to d, in days
  const gap = (elapsed) => {
    const tied = act('there', ['d'], 2, f, '2Sa 11:14');
    tied.orden_relato.elapsed = { reason: '2Sa 11:14.', ...elapsed };
    const { w, s, M } = madeUp({ date: f, events: [act('here', ['a'], 1, f, '2Sa 11:1'), tied], stops });
    assert.deepEqual([...M.bloquesSinSitio()], []);
    return { road: (s.get(2).a - s.get(1).b) * 365.2425, from: (w('there')[0] - w('here')[0]) * 365.2425 };
  };
  const none = gap({}), some = gap({ days: 20 }), few = gap({ days: 2 });
  assert.ok(none.road > walk - 0.2 && none.from < walk + 2, `no figure: ${none.road} days on the road, the event ${none.from} days later`);
  assert.ok(some.road > walk - 0.2 && Math.abs(some.from - 20) < 1e-6, `twenty days: ${some.road} on the road`);
  assert.ok(Math.abs(few.from - 2) < 1e-6 && few.road > 1.5, `the figure of the text rules, and the road takes what it leaves: ${few.road}`);
});

/** An event tied to the one before, or to `since`, with the time of the text if it gives one. */
const tiedAct = (id, place, order, date, elapsed, extra) => { const e = act(id, [place], order, date, `2Sa 11:${order}`, extra); e.orden_relato.elapsed = { reason: 'x', ...elapsed }; return e; };

test('a figure of the text wins over the walks and the untimed steps before it', () => {
  const f = range(-1070, -1050);
  const { M, w } = madeUp({ date: f, stops: [stop(1, 'a', '2Sa 10:1', f)], events: [act('head', ['a'], 1, f, '2Sa 11:1'), tiedAct('walk', 'd', 2, f), tiedAct('back', 'a', 3, f), tiedAct('told', 'a', 4, f, { since: 'head', days: 5 })] });
  const days = ['walk', 'back', 'told'].map((id) => (w(id)[0] - w('head')[0]) * 365.2425);
  assert.ok(Math.abs(days[2] - 5) < 1e-6 && days[0] > 0 && days[0] < days[1] && days[1] < days[2], `${days} days after the head`);
  assert.deepEqual([...M.bloquesSinSitio()], []);
});

test('a later figure of the text shortens the untimed steps before it, and leaves the stated ones whole', () => {
  const f = range(-1070, -1050);
  const { M, w } = madeUp({ date: f, stops: [stop(1, 'a', '2Sa 10:1', f)], events: [act('head', ['a'], 1, f, '2Sa 11:1'), tiedAct('walk', 'd', 2, f), tiedAct('stated', 'd', 3, f, { days: 2 }), tiedAct('told', 'a', 4, f, { since: 'head', days: 5 })] });
  const days = ['walk', 'stated', 'told'].map((id) => (w(id)[0] - w('head')[0]) * 365.2425);
  assert.ok(days.every((d, i) => Math.abs(d - [2, 4, 5][i]) < 1e-6), `${days} days after the head, not 2, 4 and 5`);
  assert.deepEqual([...M.bloquesSinSitio()], []);
});

test('a figure that the text gives for the walk belongs to the road, and any other to the time between the events', () => {
  const f = range(-1070, -1050), stops = [stop(1, 'a', '2Sa 11:1', f), stop(2, 'd', '2Sa 11:14', f)];
  const gap = (elapsed) => {
    const { w, s } = madeUp({ date: f, events: [act('here', ['a'], 1, f, '2Sa 11:1'), tiedAct('there', 'd', 14, f, elapsed)], stops });
    return { road: (s.get(2).a - s.get(1).b) * 365.2425, from: (w('there')[0] - w('here')[0]) * 365.2425 };
  };
  const walk = gap({ days: 40, travel: true }), stay = gap({ days: 40 });
  assert.ok(Math.abs(walk.from - 40) < 1e-6 && walk.road > 39, `forty days of walk: ${walk.road} on the road`);
  assert.ok(Math.abs(stay.from - 40) < 1e-6 && stay.road < 13, `forty days between two events: ${stay.road} on the road`);
});

test('who dies where a journey ends is still found there with the date of that stop', () => {
  const f = range(-1070, -1050), dies = tiedAct('muerte-de-ana', 'd', 14, f, { days: 5 }, { titulo: 'Muere Ana' });
  const { s } = madeUp({ date: f, events: [act('here', ['a'], 1, f, '2Sa 11:1'), dies], stops: [stop(1, 'a', '2Sa 11:1', f), stop(2, 'd', '2Sa 11:14', f)] });
  assert.ok(s.get(2).b - s.get(2).a > 1e-4, `${s.get(2).b - s.get(2).a} years at the place of the death`);
});

/** The stops of the journeys with a point on the map, by traveller. */
const travelled = () => [...new Set(D.viajes.map(BE.duenoViaje))].map((o) => [o, (o === 'pablo' ? BE.P : BE.estancias(o)).filter((s) => s.viaje && BE.puntoLugar(s.lugar))]);

/** The places of the events that somebody is present at in t, straight from the data. */
const eventPlaces = (who, t) => D.eventos.filter((e) => (e.presentes || e.personas || []).includes(who) && e.lugares?.length).filter((e) => { const w = BE.ventanaEvento(e); return w && w[0] <= t && t <= w[1]; }).flatMap((e) => e.lugares);

test('every stop is found with its own date, rounded to the four decimals of the address', () => {
  let looked = 0; const lost = [];
  for (const [o, xs] of travelled()) for (const s of xs) {
    looked++;
    const t = +((s.a + s.b) / 2).toFixed(4), w = BE.donde(o, t);
    if (!(t >= s.a && t <= s.b)) { lost.push(`${s.key}: ${t} is outside ${s.a}..${s.b}`); continue; }
    // Anywhere else only for an event of the data that he is at just then; the road or nowhere never does.
    if (!w?.parada || !(w.en.lugar.id === s.lugar.id || s.paralelaDe || eventPlaces(o, t).includes(w.en.lugar.id))) lost.push(`${s.key} ${t}: ${!w ? 'nowhere' : w.parada ? `at ${w.en.lugar.id}` : 'on the way'}`);
  }
  assert.ok(looked > 900, `${looked} stops`);
  assert.deepEqual(lost, []);
});

test('between two stops of a journey the traveller is on the way, unless he is at an event just then', () => {
  let looked = 0; const hidden = [];
  for (const [o, xs] of travelled()) {
    const last = new Map();
    for (const s of [...xs].sort((x, y) => x.a - y.a || x.b - y.b)) {
      const p = last.get(s.viaje); last.set(s.viaje, s);
      if (!p || !(s.a > p.b) || s.a - p.b > 0.25 || p.lugar.id === s.lugar.id) continue;
      for (const f of [0.1, 0.5, 0.9]) {
        const t = p.b + (s.a - p.b) * f, w = BE.donde(o, t);
        looked++;
        if (w && !w.parada) continue;
        if (w && (eventPlaces(o, t).includes(w.en.lugar.id) || xs.some((x) => x.viaje !== s.viaje && x.lugar.id === w.en.lugar.id && x.a <= t && t <= x.b))) continue;
        hidden.push(`${s.key} ${t.toFixed(4)}: ${w ? `at ${w.en.lugar.id} (${w.en.key})` : 'nowhere'}`);
      }
    }
  }
  assert.ok(looked > 1000, `${looked} moments between two stops`);
  assert.deepEqual(hidden, []);
});

test('an event that starts before the stop of its place finds the traveller there, from its first moment', () => {
  const away = [];
  for (const [who, id, place] of [['pedro', 'eleccion-de-matias', 'jerusalen'], ['pedro', 'pedro-predica-a-cornelio', 'cesarea'], ['pedro', 'pedro-resucita-a-dorcas', 'jope'], ['herodes-agripa-i', 'muerte-de-herodes-agripa-i', 'cesarea'], ['apolos', 'apolos-en-acaya', 'corinto']]) {
    const v = win(id), w = BE.donde(who, v[0] + (v[1] - v[0]) * 0.001);
    if (!(w?.parada && w.en.lugar.id === place)) away.push(`${id}: ${w ? 'on the way' : 'nowhere'}`);
  }
  assert.deepEqual(away, []);
});

test('the card of a tied event says whose figure it is', () => {
  const M = load(structuredClone(D)), none = () => '';
  Object.assign(M, { t: (key, es) => es ?? key, migas: none, cerrarHtml: none, chipsCitas: none, pasajesHtml: none, noSabemosHtml: none, pieHtml: none, colorPersona: none, estadoHtml: none, porQueHtml: none, notaHtml: none, fuentesCortas: none });
  let card; M.tipo = (name, def) => { card = def.ficha; };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'site/js/tipos/evento.js'), 'utf8'), { window: { BE: M }, document: { addEventListener: none }, console });
  const line = (id) => card(id).match(/plazo-relato">([^<]*)/)?.[1];
  assert.match(line('abrahan-ofrece-a-isaac'), /^Plazo que da el texto\. Gé 22:3, 4/);
  assert.match(line('rut-en-la-era-de-boaz'), /cálculo nuestro\. Rut 2:23/, 'the two months of the harvests are ours');
  assert.match(line('noemi-y-rut-llegan-a-belen'), /la separación en la línea es una estimación/, 'no figure');
  assert.doesNotMatch(line('noemi-y-rut-llegan-a-belen'), /un día después/);
});

test('Elías walks for the forty days to Horeb, and does not wait in Beer-Seba', () => {
  const s = stops('elias-profeta', 'elias-huye-al-horeb'), from = [...s.values()].find((x) => x.lugar.id === 'beer-seba'), to = [...s.values()].find((x) => x.lugar.id === 'monte-sinai');
  assert.ok((to.a - from.b) / BE.DIA > 38.9, `${(to.a - from.b) / BE.DIA} days on the road (1Re 19:8), and a night in the cave (19:9)`);
  assert.equal(BE.donde('elias-profeta', to.a - 20 * BE.DIA).parada, false, 'halfway he is on the way');
});

test('the events after Urías is called, the three days of Amasá and the census keep the days of the text', () => {
  const days = (a, b) => (win(b)[0] - win(a)[0]) / BE.DIA, month = 29.530556;
  const s = stops('urias-el-hitita', 'urias-va-a-jerusalen').get(2);
  assert.ok((s.b - s.a) / BE.DIA > 2, `Urías spends ${(s.b - s.a) / BE.DIA} days in Jerusalén (2Sa 11:9-14)`);
  assert.ok(days('david-recluye-a-sus-diez-concubinas', 'joab-mata-a-amasa') > 3, 'Amasá is later than his three days (2Sa 20:4, 5)');
  assert.ok(Math.abs(days('david-manda-censar-a-israel-y-a-juda', 'gad-da-a-elegir-a-david-un-castigo') - (9 * month + 20)) < 0.1, 'nine months and twenty days (2Sa 24:8)');
});

test('Joab is on the way on every leg of the census, though it is told in Jerusalén', () => {
  const xs = [...stops('joab-hijo-de-zeruya', 'censo-de-david').values()].sort((x, y) => x.a - y.a), stands = [];
  for (let i = 1; i < xs.length; i++) if (xs[i].a > xs[i - 1].b && BE.donde('joab-hijo-de-zeruya', (xs[i - 1].b + xs[i].a) / 2)?.parada !== false) stands.push(`${xs[i - 1].lugar.id} to ${xs[i].lugar.id}`);
  assert.ok(xs.length > 10, `${xs.length} stops`);
  assert.deepEqual(stands, []);
});

test('Bernabé looks for Saulo in Tarso before their year in Antioquía, not after it', () => {
  const goes = win('bernabe-busca-a-saulo-en-tarso'), year = win('cristianos-en-antioquia'), s = stops('bernabe', 'bernabe-a-antioquia-y-tarso');
  assert.ok(goes[0] >= win('buenas-noticias-en-antioquia')[1] - 1e-9, 'he goes once many believe in Antioquía (11:24)');
  assert.ok(goes[1] <= year[0] + 1e-9, `Tarso until ${goes[1]}, Antioquía from ${year[0]} (Hch 11:25, 26)`);
  assert.ok(s.get(3).lugar.id === 'tarso' && s.get(3).b <= year[0] + 1e-9 && s.get(4).a >= s.get(3).b, `${s.get(3).a}..${s.get(3).b}, then ${s.get(4).a}`);
  assert.equal(BE.donde('bernabe', mid('bernabe-busca-a-saulo-en-tarso')).en.lugar.id, 'tarso');
  assert.equal(BE.donde('bernabe', mid('cristianos-en-antioquia')).en.lugar.id, 'antioquia-de-siria');
  assert.equal(BE.donde('pablo', mid('cristianos-en-antioquia')).en.lugar.id, 'antioquia-de-siria');
});

test('Onésimo flees from Colosas before he meets Pablo in Roma, and not after he goes back with the letter', () => {
  const flees = stops('onesimo', 'huida-de-onesimo').get(1), meets = win('onesimo-se-hace-cristiano-en-roma');
  assert.equal(flees.lugar.id, 'colosas');
  assert.ok(flees.b <= meets[0] + 1e-9, `he is in Colosas until ${flees.b}, and in Roma from ${meets[0]} (Flm 10)`);
});

test('Nabal dies ten days after the morning that follows the meeting of Abigaíl with David', () => {
  const days = (win('muerte-de-nabal')[0] - win('abigail-sale-al-encuentro-de-david')[0]) * 365.2425;
  assert.ok(Math.abs(days - 11) < 0.01, `${days} days: one night and ten days (1Sa 25:36-38)`);
});

test('Rut goes to the threshing floor when the two harvests are over', () => {
  const days = (win('rut-en-la-era-de-boaz')[0] - win('rut-espiga-en-el-campo-de-boaz')[0]) * 365.2425;
  assert.ok(Math.abs(days - 59.06) < 0.1, `${days} days after she starts to glean`);
});

test('months and days of one figure add up', () => {
  const f = range(-1070, -1050);
  const { w } = madeUp({ date: f, stops: [stop(1, 'a', '2Sa 10:1', f)], events: [act('head', ['a'], 1, f, '2Sa 11:1'), tiedAct('told', 'a', 2, f, { months: 9, days: 20 })] });
  assert.ok(Math.abs((w('told')[0] - w('head')[0]) * 365.2425 - (9 * 29.530556 + 20)) < 0.01);
});

test('an event without a date does not take the days of the walk from who arrives', () => {
  const f = range(-1070, -1050), arrives = (extra) => {
    // The event of b names d, where the journey goes after it.
    const there = tiedAct('there', 'b', 2, f); there.lugares = ['b', 'd'];
    const { s, w } = madeUp({ date: f, events: [act('here', ['a'], 1, f, '2Sa 11:1'), there, ...extra], stops: [stop(1, 'b', '2Sa 11:2', f), stop(2, 'd', '2Sa 11:2', f)] });
    return (s.get(2).a - w('there')[1]) * 365.2425;
  };
  const alone = arrives([]), undated = act('undated', ['c'], 0, null, 'Sl 1:1');
  assert.ok(alone > 7, `${alone} days from b to d`);
  assert.ok(Math.abs(arrives([undated]) - alone) < 1e-6, 'the same with an event that has no date');
});

test('a place known only by its candidates counts with the point where it is drawn', () => {
  const f = range(-1070, -1050), near = { id: 'near', nombre: 'near', candidatos: [{ estado: 'favorecido_nivel_1', geometria: { tipo: 'punto', lat: 32.1, lon: 35 } }] };
  const at = (places, from) => { const there = act('there', ['b', from], 2, f, '2Sa 11:2'); const { s, w } = madeUp({ date: f, places, events: [act('before', ['c'], 1, f, '2Sa 10:1'), there], stops: [stop(1, from, '2Sa 11:2', f), stop(2, 'b', '2Sa 11:2', f)] }); return w('there')[0] - s.get(1).a; };
  const plain = { near: { id: 'near', nombre: 'near', lat: 32.1, lon: 35 } };
  assert.ok(Math.abs(at({ near }, 'near') - at(plain, 'near')) < 1e-9, 'eleven kilometres are the same day in both');
});

test('the walk to a place known only by its candidates is as long as to a point', () => {
  const f = range(-1070, -1050), far = { id: 'far', nombre: 'far', candidatos: [{ estado: 'favorecido_nivel_1', geometria: { tipo: 'punto', lat: 34, lon: 35 } }] };
  const days = (places) => { const { w } = madeUp({ date: f, places, stops: [stop(1, 'a', '2Sa 10:1', f)], events: [act('head', ['a'], 1, f, '2Sa 11:1'), tiedAct('there', 'far', 2, f)] }); return (w('there')[0] - w('head')[0]) * 365.2425; };
  const plain = days({ far: { id: 'far', nombre: 'far', lat: 34, lon: 35 } });
  assert.ok(plain > 5 && Math.abs(days({ far }) - plain) < 1e-6, `${days({ far })} and ${plain} days`);
});

test('who is on the way is drawn between the two places', () => {
  let looked = 0; const lost = [];
  for (const id of BE.personasConEstancias()) {
    const xs = BE.estancias(id);
    for (let i = 1; i < xs.length; i++) for (const f of [0.1, 0.5, 0.9]) {
      const t = xs[i - 1].b + (xs[i].a - xs[i - 1].b) * f, w = xs[i].a > xs[i - 1].b && BE.donde(id, t);
      if (!w || w.parada) continue;
      const a = BE.puntoLugar(w.en.lugar)?.c, b = BE.puntoLugar(w.sig.lugar)?.c;
      if (!a || !b) continue;
      looked++;
      if (!(Array.isArray(w.pos) && [0, 1].every((k) => w.pos[k] >= Math.min(a[k], b[k]) - 1 && w.pos[k] <= Math.max(a[k], b[k]) + 1))) lost.push(`${id} ${t.toFixed(3)} ${w.pos}`);
    }
  }
  assert.ok(looked > 500, `${looked} moments on the way`);
  assert.deepEqual(lost, []);
});

test('no file of the site declares two functions with one name in one scope: the second would replace the first', () => {
  const dir = path.join(ROOT, 'site/js'), twice = [];
  for (const file of fs.readdirSync(dir, { recursive: true }).filter((x) => x.endsWith('.js'))) {
    const seen = new Set(), open = [];   // the scope is the nearest line above with less indent
    fs.readFileSync(path.join(dir, file), 'utf8').split('\n').forEach((line, n) => {
      const indent = line.search(/\S/);
      if (indent < 0 || /^\s*(\/\/|\/?\*)/.test(line)) return;
      while (open.length && open.at(-1).indent >= indent) open.pop();
      const name = line.match(/^\s*(?:async )?function\*? ([\w$]+)/)?.[1], key = `${open.at(-1)?.n ?? -1} ${name}`;
      if (name && seen.has(key)) twice.push(`${file}:${n + 1} ${name}`);
      if (name) seen.add(key);
      open.push({ indent, n });
    });
  }
  assert.deepEqual(twice, []);
});

test('what lasts two years in one stop keeps them', () => {
  const w = win('pablo-predica-dos-anos-en-roma');
  assert.ok(w[1] - w[0] > 1.9, `he preaches in Roma ${w}`);
});

test('who dies together with another is dead too, though the event names the other first', () => {
  const f = range(-1511, -1511, { tipo: 'anclada' }), people = { bea: { id: 'bea', nombre: 'bea', relaciones: [{ tipo: 'vivio_en', lugar: 'b', fecha: range(-1520, -1490) }] } };
  const died = act('muerte-de-ana-y-bea', ['a'], 1, f, 'Le 10:2', { titulo: 'Mueren las dos', personas: ['ana', 'bea'], presentes: ['ana', 'bea'], roles: { ana: { role: 'died' }, bea: { role: 'died' } } });
  const { M, w } = madeUp({ people, date: f, events: [died], stops: [stop(1, 'a', 'Le 10:1', f)] });
  const after = w('muerte-de-ana-y-bea')[1] + 0.5;
  for (const who of ['ana', 'bea']) assert.equal(M.donde(who, after), null, `${who} is nowhere after the death`);
});

test('a ruler with a dated office and a home in one same place is there, estimated, while nothing else places him', () => {
  const w = BE.donde('salomon', -1016);   // 1017 a.e.c., between the Song and the conquest of Hamat-Zobá
  assert.equal(w?.parada && w.en.lugar.id, 'jerusalen');
  assert.ok(w.estimada, 'as an estimated position');
  const filled = Object.keys(D.personas).filter((id) => id !== 'pablo').flatMap((id) => BE.estancias(id).filter((s) => s.key.startsWith('cargo:')).map((s) => ({ id, s })));
  assert.ok(new Set(filled.map((x) => x.id)).size > 20, 'the same rule for every ruler');
  const dead = filled.filter(({ id, s }) => D.eventos.some((e) => e.roles?.[id]?.role === 'died' && BE.ventanaEvento(e)?.[1] < s.b - 1e-6)).map((x) => x.id);
  assert.deepEqual(dead, [], 'nobody after his death');
  for (const id of ['ciro', 'tiberio', 'herodes-agripa-ii', 'david']) assert.ok(!filled.some((x) => x.id === id), `${id}: the place of the office alone does not say where he lived`);
});

test('no card says that its event has a series of its own when others are in it', () => {
  const alone = (e) => !D.eventos.some((x) => x !== e && x.orden_relato?.serie === e.orden_relato?.serie);
  assert.deepEqual(D.eventos.filter((e) => /serie propia/i.test(e.razon || '') && !alone(e)).map((e) => e.id), []);
});

test('the first year of an office stays out, also after an event at the seat in that year', () => {
  const early = act('early', ['a'], 1, range(-1000, -1000, { tipo: 'anclada', detalle: { mes: 'nisan' } }), '2Sa 11:1');
  const { M, w } = madeUp({ who: 'bea', date: range(-990, -990), events: [early], journeys: [],
    people: { ana: { id: 'ana', nombre: 'ana', offices: [{ place: 'a', date: range(-1000, -980, { tipo: 'anclada' }) }], relaciones: [{ tipo: 'vivio_en', lugar: 'a' }] } } });
  const seat = M.estancias('ana').filter((x) => x.key.startsWith('cargo:'));
  assert.ok(w('early')[1] < -999, 'the event does not end in the first year: this proves nothing');
  assert.equal(seat[0]?.a, -999, `at the seat from ${seat[0]?.a}`);
});

test('a king is at his seat only in the years that the source counts as his reign, and not once he is a prisoner', () => {
  const at = (who) => (t) => BE.donde(who, t)?.en.lugar.id ?? null;
  // Zacarías: from c. 803 «in some sense», but his six months are of c. 792-791 (2Ki 15:8; appendix A6-B).
  assert.deepEqual([-801, -796, -792.5, -790.5].map(at('zacarias-de-israel')), [null, null, null, 'samaria']);
  // Hosea: nine years from c. 748; in prison before the siege of 742 (2Ki 17:1, 4, 5).
  assert.deepEqual([-756, -750, -746, -743, -740.5, -739.5].map(at('hosea-de-israel')), [null, null, 'samaria', 'samaria', null, null]);
  // Every king whom his office alone keeps at home, with the years of his reign. A new one here: read its source first.
  const reign = (id) => D.personas[id].offices.map((o) => o.date?.texto).filter(Boolean)[0];
  const kept = Object.keys(D.personas).filter((id) => id !== 'pablo' && BE.estancias(id).some((s) => s.key.startsWith('cargo:'))).sort();
  assert.deepEqual(kept.filter((id) => /desde|hacia|oficial|proba/.test(reign(id) || '')), []);
  // Abías and Acaz reign in Jerusalén (2Ch 13:2; 2Ki 16:2), and the war of one and the trip of the other take days. Elá
  // reigns in Tirzá (1Ki 16:8) until Zimrí kills him, a week before his own end. Asá reigns in Jerusalén (1Ki 15:9, 10).
  assert.deepEqual(kept, ['abias-de-juda', 'acaz', 'amasias', 'amon-de-juda', 'ananias-sumo-sacerdote', 'asa', 'caifas', 'ela-de-israel', 'jehoacaz-de-israel', 'jehoas-de-israel', 'jehoas-de-juda', 'jehoiaquim',
    'jehoram-de-juda', 'jehosafat', 'jehu-de-israel', 'jeroboan-ii', 'josias', 'jotan', 'manases-de-juda', 'nabucodonosor-ii', 'ocozias-de-israel', 'pecah', 'pecahias',
    'rehoboam', 'salomon', 'saul', 'sedequias', 'uzias']);
});

test('who dies in an event of many years lives until its end, or until the date of the death', () => {
  const last = (who, place) => Math.max(...BE.estancias(who).filter((s) => s.lugar.id === place).map((s) => s.b));
  assert.ok(last('job', 'uz') > -1473, `Job is in Uz until ${last('job', 'uz')}`);   // 140 years after the trial (Job 42:16)
  assert.ok(!BE.haMuerto('job', -1480) && BE.haMuerto('job', -1470.9));
  for (const who of ['elimelec', 'mahlon', 'kilion']) assert.ok(Math.abs(last(who, 'moab') - win('elimelec-se-va-a-moab')[1]) < 1e-3, `${who} until ${last(who, 'moab')}`);
  assert.ok(Math.abs(last('zacarias-hijo-de-jehoiada', 'monte-moria') - win('muerte-de-zacarias-hijo-de-jehoiada')[1]) < 1e-3);
  // An event of one year or less keeps the moment of its card.
  assert.ok(Math.abs(last('josue-hijo-de-nun', 'timnat-serah') - mid('muerte-de-josue')) < 1e-3);
});

test('Sísara is in Haróset until he goes to the Cisón, and nobody puts him in Hazor', () => {
  const s = stops('sisara-de-haroset', 'huida-de-sisara'), out = win('barac-derrota-a-sisara-junto-al-cison')[0] - s.get(1).b;
  assert.ok(out >= 0 && out < 0.1, `he leaves ${out.toFixed(1)} years before the battle`);
  const [from, to] = win('jabin-oprime-a-israel');
  assert.ok(to - from > 19.9 && s.get(1).b > to - 0.1, 'at the end of the twenty years of the oppression (Jg 4:3), not before');
  assert.ok(!BE.estancias('sisara-de-haroset').some((x) => x.lugar.id === 'hazor'), 'Jabín reigned in Hazor; Sísara lived in Haróset (Jg 4:2)');
});

test('Elías is in Jezreel until he flees, and then in Beer-Seba', () => {
  const s = stops('elias-profeta', 'elias-huye-al-horeb');
  assert.ok(s.get(1).b < win('un-angel-alimenta-a-elias-en-el-desierto')[0], 'he leaves Jezreel before he is in the desert (1Ki 19:2, 3)');
  assert.ok((s.get(2).a - s.get(1).b) / BE.DIA > 3, 'with the days of the road between them');
});

test('Pablo gets from Antípatris to Cesarea the next day', () => {
  const s = stops('pablo', 'custodia-en-cesarea'), days = (s.get(3).a - s.get(2).b) / BE.DIA;
  assert.ok(days > 0 && days < 2.5, `${days.toFixed(1)} days on the road (Acts 23:31-33)`);
});

test('a ruler seen away is not taken home by his office, nor put there in the year he got it', () => {
  const people = { ana: { id: 'ana', nombre: 'ana', relaciones: [{ tipo: 'vivio_en', lugar: 'a' }], offices: [{ office: 'king', place: 'a', date: range(-700, -661, { tipo: 'anclada' }) }] } };
  const at = (...events) => { const { M } = madeUp({ people, journeys: [], events }); return (t) => M.donde('ana', t)?.en.lugar.id ?? null; };
  const on = (y) => range(y, y, { tipo: 'anclada' });
  const captive = at(act('home', ['a'], 1, on(-690), '2Cr 33:1'), act('taken', ['b'], 2, on(-680), '2Cr 33:11'), act('back', ['a'], 3, on(-670), '2Cr 33:13'));
  assert.deepEqual([-699.5, -695, -685, -675, -665].map(captive), [null, 'a', 'a', null, 'a']);
});

test('nobody lives on after the event of his death: not at the events that start later, nor in the list without a place', () => {
  // The date of the death itself wins (Hananías, two months after his words); an event of more than a year without it says
  // only that the person had died by its end.
  const width = (w) => w[1] - w[0];
  const end = (e, r) => {
    const v = BE.ventanaEvento(e), own = r.date && BE.ventanaFecha(r.date);
    if (!v) return null;
    if (own && width(own) < width(BE.ventanaFecha(e.fecha)) - 1e-6) return Math.min(own[1], v[1]);
    return width(v) > 1 + 1e-6 ? v[1] : BE.momentoEvento(e);
  };
  const dead = D.eventos.flatMap((e) => Object.entries(e.roles || {}).filter(([, r]) => r.role === 'died').map(([who, r]) => ({ who, e, t: end(e, r) })))
    .filter((x) => x.t != null && x.e.fecha.tipo !== 'derivada');
  assert.ok(dead.length > 40, `${dead.length} deaths in the data`);
  const moments = D.eventos.map((e) => ({ e, t: BE.momentoEvento(e) })).filter((x) => x.t != null);
  const seen = [];
  for (const { who, t } of dead) {
    assert.ok(!BE.haMuerto(who, t) && BE.haMuerto(who, t + BE.DIA), `${who} dies at the moment of the event`);
    for (const x of moments) {
      if (x.t < t + 1e-4 || x.t > t + 5 || (x.e.presentes || x.e.personas || []).includes(who)) continue;
      const w = BE.donde(who, x.t);
      if (w && !(w.en.key.startsWith('evento:') && BE.momentoEvento(D.eventos.find((e) => `evento:${e.id}` === w.en.key)) > t)) seen.push(`${who} at ${x.e.id}`);
    }
  }
  assert.deepEqual(seen, []);
  // Guedalías hears the warning before he is killed, though another book tells it.
  assert.ok(mid('johanan-avisa-a-guedalias-del-plan-de-ismael') < mid('asesinato-de-guedalias'));
});

test('David is sent to the valley of Elá for months, not for the years since he was a child in Belén', () => {
  const s = stops('david', 'david-va-al-valle-de-ela');
  const trip = Math.max(...[...s.values()].map((x) => x.b)) - Math.min(...[...s.values()].map((x) => x.a));
  assert.ok(trip < 1, `the errand lasts ${trip.toFixed(1)} years`);
});
test('who dies on a journey dies where the event of his death happens, and the stops of his burial come after', () => {
  const where = { acab: ['muerte-de-acab', 'ramot-galaad'], 'ocozias-de-juda': ['muerte-de-ocozias-de-juda', 'meguido'], amasias: ['conspiradores-matan-a-amasias-en-lakis', 'lakis'], josias: ['muerte-de-josias', 'meguido'] };
  for (const [who, [id, place]] of Object.entries(where)) {
    const [a] = win(id);
    for (const t of [a, (a + mid(id)) / 2, mid(id)]) assert.equal(BE.donde(who, t)?.en.lugar.id, place, `${who} at ${t}`);
  }
});
test('the Ark leaves Siló after the defeat, and is in the camp before it is captured', () => {
  const s = stops('grupo:el-arca-en-filistea', 'el-arca-en-filistea'), lost = win('los-filisteos-derrotan-a-israel-junto-a-ebenezer'), taken = win('los-filisteos-capturan-el-arca');
  assert.ok(s.get(1).b > lost[1], `1Sa 4:3: they send for it once they are beaten (${s.get(1).b} and ${lost[1]})`);
  assert.ok(s.get(1).b < s.get(2).a && s.get(2).a < taken[0], `1Sa 4:5, 11: it reaches the camp before the battle in which it is taken (${s.get(2).a} and ${taken[0]})`);
});
test('Priscila and Áquila reach Corinto together', () => {
  const first = (who) => Math.min(...BE.estancias(who).filter((s) => s.lugar.id === 'corinto').map((s) => s.a));
  assert.ok(Math.abs(first('priscila') - first('aquila')) < 1e-9, `${first('priscila')} and ${first('aquila')}`);
});
test('who is at an event is there in the time of that event and no other', () => {
  const differ = Object.keys(D.personas).filter((id) => id !== 'pablo').flatMap((id) => BE.estancias(id).filter((s) => s.origen === 'evento').map((s) => ({ id, s, w: win(s.key.slice(7)) })))
    .filter(({ s, w }) => Math.abs(s.a - w[0]) > 1e-9 || (s.b > w[1] + 1e-9)).map(({ id, s }) => `${id} ${s.key}`);
  assert.deepEqual(differ, []);
});
test('Esteban is killed and Saulo persecutes the congregation in days, not in hours', () => {
  for (const id of ['muerte-de-esteban', 'saulo-persigue-a-la-congregacion']) assert.ok((win(id)[1] - win(id)[0]) / BE.DIA > 5, `${id}: ${((win(id)[1] - win(id)[0]) / BE.DIA).toFixed(1)} days`);
});
test('the Jews may leave Roma from before the spring of 50, and are gone before Pablo meets Áquila in Corinto', () => {
  // «49 o principios de 50 e.c.»: all of it, its end and its middle too, before Pablo crosses to Europa in spring (Hch 16:9).
  const w = win('claudio-expulsa-a-los-judios-de-roma'), vision = win('vision-del-macedonio')[0];
  assert.ok(w[0] < 50 && (w[0] + w[1]) / 2 < vision && w[1] < vision, `it is ${w}, the vision starts at ${vision}`);
  assert.ok(w[1] < win('pablo-llega-a-corinto')[0], `it is ${w}`);
});
test('an event with «tras» does not start before its target, also when the target gives way to a walk', () => {
  const early = D.eventos.filter((e) => e.orden_relato?.tras && D.eventos.some((t) => t.id === e.orden_relato.tras)).filter((e) => { const v = win(e.id), w = win(e.orden_relato.tras); return v && w && v[0] < w[0] - 1e-9; }).map((e) => e.id);
  assert.deepEqual(early, []);
});
test('the exodus runs from the night of the 14th into the 15th', () => {
  assert.deepEqual([...win('exodo')].map((t) => BE.diaHebreo(t).dia), [14, 15]);
});
test('Israel gathers the manna on the 16th, and still reaches Refidim before the Sinai', () => {
  // Éx 16:1, 13: they arrive on the 15th of the second month, and the manna comes the next morning.
  const w = win('codornices-y-mana-en-el-desierto-de-sin');
  assert.deepEqual([...w].map((t, i) => BE.diaHebreo(t + (i ? -1e-6 : 1e-6)).dia), [15, 16]);
  assert.ok(win('agua-de-la-roca-en-horeb')[0] > w[1] && win('batalla-contra-amalec-en-refidim')[1] < win('israel-llega-al-sinai')[0]);
});
test('the chiefs of Manasés join David on his way, before he finds Ziclag burnt', () => {
  const w = win('jefes-de-manases-se-pasan-a-david');   // 1Cr 12:19, 20
  assert.ok(w[0] >= win('los-principes-filisteos-rechazan-a-david')[1] - 1e-9 && w[1] <= win('los-amalequitas-saquean-ziclag')[0] + 1e-9, `it is ${w}`);
});
test('Sansón leaves Timná on the seventh day of the feast, not before', () => {
  const feast = win('la-adivinanza-de-sanson'), days = (feast[1] - feast[0]) * 365.2425;   // Jue 14:17, 18
  assert.ok(days > 6 && days < 7, `the feast lasts ${days} days`);
  assert.ok(win('sanson-mata-a-treinta-hombres-de-asquelon')[0] > feast[1]);
});
test('an «after» that goes round in a circle is not followed for ever', () => {
  const data = structuredClone(D), one = (id) => data.eventos.find((e) => e.id === id), a = one('claudio-expulsa-a-los-judios-de-roma'), b = one('muerte-de-josue');
  for (const [x, y] of [[a, a], [b, b]]) x.orden_relato = { ...x.orden_relato, tras: y.id };
  const c = structuredClone(b); c.id = 'otro'; c.orden_relato.tras = b.id; data.eventos.push(c);
  const at = load(data);
  for (const e of [a, b, c]) assert.ok(at.ventanaEvento(e));
  b.orden_relato = { ...b.orden_relato, tras: c.id };
  const again = load(structuredClone(data));
  for (const id of [b.id, c.id]) assert.ok(again.ventanaEvento(again.D.eventos.find((e) => e.id === id)));
});
/** The window of a date with this text, rounded to the hundredth of a year. */
const said = (desde, hasta, texto) => [...BE.ventanaFecha({ desde, hasta, tipo: 'anclada', texto })].map((x) => +x.toFixed(2));
test('«finales de» and «principios de» read the era of the last year of the date, also when it is 1 a.e.c.', () => {
  // The years are astronomical: 1 a.e.c. is 0 and the window ends where the next year begins, which is already 1 e.c.
  assert.deepEqual(said(-1, 0, 'finales de 2 y principios de 1 a.e.c.'), [-0.28, 0.22]);
  assert.deepEqual(said(0, 0, 'principios de 1 a.e.c.'), [0, 0.22]);
  assert.deepEqual(said(1, 1, 'principios de 1 e.c.'), [1, 1.22]);
  assert.deepEqual(said(0, 1, 'finales de 1 a.e.c. o principios de 1 e.c.'), [0.72, 1.22]);
  assert.deepEqual(said(-1, 1, 'de finales de 2 a.e.c. a 1 e.c.'), [-0.28, 2]);
});
test('a letter dated «principios de» or «finales de» a year keeps to that part of it, as the events do, and so does its mark', () => {
  const data = structuredClone(D), letter = (id) => data.cartas.find((c) => c.id === id);
  const date = (id, y, texto) => { letter(id).fecha = { desde: y, hasta: y, tipo: 'anclada', texto }; };
  date('judas', 65, 'finales de 65 e.c.'); date('1-pedro', 63, 'principios de 63 e.c.'); date('colosenses', 60, 'finales de 60 e.c.');
  const at = load(data), inside = (id, a, b) => { const w = at.ventanaCarta(letter(id)); assert.ok(w[0] >= a - 1e-9 && w[1] <= b + 1e-9, `${id} is ${w}, not in ${a}..${b}`); };
  inside('judas', 65.72, 66); inside('1-pedro', 63, 63.22); inside('colosenses', 60.72, 61);
  // The line round the dot of a letter is drawn by linea.js, from the window and from what the date says.
  const src = fs.readFileSync(path.join(ROOT, 'site/js/linea.js'), 'utf8'), pick = (rx) => src.match(rx)[0];
  const marks = new Function('BE', 'FIL', 'tramo', 'textoFechaDe', `${pick(/function momentoMarca\([\s\S]*?\n\}/)}\n${pick(/function marcasCartas\([\s\S]*?\n\}/)}\nreturn marcasCartas();`)(
    Object.assign(at, { cartasOrdenadas: () => data.cartas }), { certainty: () => '' }, at.tramo, () => '');
  const romans = marks.find((m) => m.id === 'carta:romanos');
  assert.ok(romans.w0 >= 56 && romans.w1 <= 56.22 + 1e-9, `Romanos goes from ${romans.w0} to ${romans.w1}`);
});
