// Where everybody is, over all the people, journeys and events of the built data. Four rules, written from the data and from
// what the site answers to «where is this person at this moment» (BE.donde), and never from how the engine gets there:
//   (a) whoever is present at an event is in its place from its first moment to its last;
//   (b) the stops of a journey keep their order and never overlap, and each one is there when its own event happens;
//   (c) nobody is in two places at once;
//   (d) no leg on land is faster than 40 km a day for a group, or 60 for one person, unless the text says so (SAME_DAYS).
//
//   BE_DATA_FILE=site/data.json node --test tests/site/presence-rules.test.mjs
//
// PRINT=1 prints every violation, and the lists of exceptions as they are now. Without BE_DATA_FILE it uses site/data.json,
// or builds the data into a temporary directory with python3 scripts/build.py (needs requirements.txt).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { ROUTES } from './route-events.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DAYS = 365.2425, HERE = 2;   // two places closer than this, in km, are one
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
  for (const f of ['base.js', 'trayectorias.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, 'site/js', f), 'utf8'), ctx, { filename: f });
  Object.assign(window.BE, { D: data, L: data.lugares, PERS: data.personas, avisar: none });
  window.BE.P = window.BE.prepararParadas();
  return window.BE;
}
before(() => {
  let file = process.env.BE_DATA_FILE || path.join(ROOT, 'site/data.json');
  if (!fs.existsSync(file)) {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'be-presence-'));
    execFileSync('python3', [path.join(ROOT, 'scripts/build.py'), '--out', tmp], { cwd: ROOT, stdio: 'pipe' });
    file = path.join(tmp, 'data.json');
  }
  D = JSON.parse(fs.readFileSync(file, 'utf8'));
  BE = load(D);
});
after(() => { if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); });

/** Kilometres in a straight line between two places as they are drawn, or Infinity if one is not on the map. */
function km(a, b) {
  const x = BE.puntoLugar(a)?.c, y = BE.puntoLugar(b)?.c, r = Math.PI / 180;
  return x && y ? Math.hypot(x[1] - y[1], (x[0] - y[0]) * Math.cos((x[1] + y[1]) / 2 * r)) * 111.2 : Infinity;
}
const same = (a, b) => a === b || (a?.id != null && a.id === b?.id) || km(a, b) < HERE;
const placesOf = (e) => (e.lugares || []).map((id) => D.lugares[id]);
/** Where an event may have somebody: at its first place; at any of them if it is a route (ROUTES) or is named
    after the place where it ends (STARTS_ELSEWHERE); and at another one where
    a journey of that person stops, if the event tells the verses of that stop (Israel camps at Dofca and then at Alús). */
function whereIs(e, who) {
  const places = placesOf(e), says = verses((e.pasajes || []).join(';'));
  return places.filter((p, i) => !i || ROUTES[e.id] || STARTS_ELSEWHERE[`${who} ${e.id}`] || stopsOf(who).some((s) => same(p, s.lugar) && tells(says, s)));
}
const tells = (says, s) => { const vs = verses(s.p.referencia); return vs.size > 0 && [...vs].every((v) => says.has(v)); };
const presentAt = (e) => e.presentes || e.personas || [];
/** Every event with a time, a place and somebody there: [{ e, w }]. */
const events = () => D.eventos.map((e) => ({ e, w: BE.ventanaEvento(e) })).filter(({ e, w }) => w && placesOf(e).length && presentAt(e).length);
/** The stops of each journey as the site draws them, in the order of the data: [{ id, who, group, stops }]. */
function journeys() {
  const drawn = new Map();
  for (const who of new Set(D.viajes.map((j) => BE.duenoViaje(j)))) for (const s of who === 'pablo' ? BE.P : BE.estancias(who)) if (s.viaje && BE.duenoViaje(s.viaje) === who) (drawn.get(s.viaje.id) || drawn.set(s.viaje.id, []).get(s.viaje.id)).push(s);
  return D.viajes.filter((j) => drawn.has(j.id)).map((j) => ({ id: j.id, who: BE.duenoViaje(j), group: !j.persona || (j.companeros || []).length > 0,
    stops: drawn.get(j.id).filter((s) => s.p.branches_from == null).sort((x, y) => x.p.orden - y.p.orden) }));
}
const show = (t) => t.toFixed(4), span = (w) => `${show(w[0])}..${show(w[1])}`;
/** The violations that are not in the list of exceptions, and the exceptions that no longer happen. */
function check(rule, found, allowed) {
  if (process.env.PRINT) console.log([...found].map(([k, v]) => `${allowed[k] ? 'exception' : 'VIOLATION'} (${rule}) ${k}: ${v}`).join('\n') || 'none');
  assert.deepEqual([...found].filter(([k]) => !allowed[k]).map(([k, v]) => `${k}: ${v}`), []);
  assert.deepEqual(Object.keys(allowed).filter((k) => !found.has(k)), [], 'an exception that is not needed any more goes');
}

// The event is named after the place where it ends, or after the whole province.
const STARTS_ELSEWHERE = {
  'pablo pablo-en-peligro-de-muerte-en-asia': '2Co 1:8: the province of Asia, and he lives in its capital, Éfeso',
};
// The event lasts all the doubt on its date, and they leave Roma with the letters inside it.
const LEAVES_BEFORE = {
  'tiquico pablo-escribe-colosenses': 'Col 4:7, 8: he takes the letter',
  'onesimo pablo-escribe-colosenses': 'Col 4:9: he goes with Tíquico',
  'onesimo pablo-escribe-filemon': 'Flm 10-12: Pablo sends him back with it',
  'onesimo onesimo-se-hace-cristiano-en-roma': 'Flm 10-12: he becomes a Christian before Pablo sends him back',
};
test('(a) who is present at an event is in its place from its first moment to its last', () => {
  const found = new Map();
  for (const { e, w } of events()) {
    const long = w[1] - w[0], edge = Math.min(1e-7, long / 100);
    // The very first moment counts too. The last one does not: what comes next may start there.
    for (const [who, places] of presentAt(e).map((id) => [id, whereIs(e, id)])) for (const part of [0, 0.05, 0.2, 0.35, 0.5, 0.65, 0.8, 0.95, 1]) {
      const t = Math.min(w[0] + long * part, w[1] - edge), at = BE.donde(who, t);
      if (!at) { if (!(part >= 0.5 && BE.haMuerto(who, t))) found.set(`${who} ${e.id}`, `nowhere at ${show(t)}, the event is ${span(w)}`); continue; }
      const ok = at.parada ? same(at.en.lugar, places[0]) || (part > 0 && places.some((p) => same(at.en.lugar, p)))
        : part > 0 && [at.en, at.sig].every((s) => places.some((p) => same(s.lugar, p)));
      if (!ok) found.set(`${who} ${e.id}`, `${at.parada ? 'at' : 'on the road from'} ${at.en.lugar.id}${at.parada ? '' : ` to ${at.sig.lugar.id}`} at ${show(t)}, the event is ${span(w)} in ${e.lugares[0]}`);
    }
  }
  check('a', found, { ...STARTS_ELSEWHERE, ...LEAVES_BEFORE });
});

test('an event without a place says nothing of where anybody was, and moves nothing', () => {
  const data = structuredClone(D), told = (at) => new Map(at.D.eventos.map((e) => [e.id, at.ventanaEvento(e)]));
  for (const e of data.eventos) if (!e.lugares?.length && !presentAt(e).includes('pablo')) e.presentes = [];
  const now = told(load(data)), moved = [...told(BE)].filter(([id, w]) => w && w.some((t, i) => Math.abs(t - now.get(id)[i]) > 1e-9)).map(([id]) => id);
  assert.deepEqual(moved, []);
});

/** The verses of a list of references of one book each: a Set of «book chapter:verse». */
function verses(text) {
  const out = new Set();
  for (const part of String(text || '').split(';')) {
    const m = part.trim().match(/^((?:[123]\s?)?\p{L}+)?\s*(\d+:.+)$/u);
    if (!m) continue;
    verses.book = m[1] || verses.book;
    let chapter = 0;
    for (const bit of m[2].split(',')) {
      const r = bit.trim().match(/^(?:(\d+):)?(\d+)(?:\s*[-–]\s*(?:(\d+):)?(\d+))?/);
      if (!r) continue;
      chapter = +(r[1] || chapter);
      const last = +(r[3] || chapter);
      for (let c = chapter; c <= last; c++) for (let v = c === chapter ? +r[2] : 1; v <= (c === last ? +(r[4] || r[2]) : 80); v++) out.add(`${verses.book} ${c}:${v}`);
      chapter = last;
    }
  }
  return out;
}
const HOURS = 1.1e-3;   // what the engine may leave between one event and the next
// The first stop only says where the journey sets out from: its event can be of years before.
test('the walk between two events does not cut what Paul lives at sea', () => {
  const w = BE.ventanaEvento(D.eventos.find((e) => e.id === 'tormenta-y-naufragio'));
  assert.ok((w[1] - w[0]) * DAYS > 5, `Hch 27:27 tells of fourteen nights, and the storm lasts ${((w[1] - w[0]) * DAYS).toFixed(1)} days`);
  const before = BE.ventanaEvento(D.eventos.find((e) => e.id === 'pablo-advierte-en-bellos-puertos'));
  assert.ok((before[1] - before[0]) * DAYS > 5, `Hch 27:9 says that much time had passed there, and it lasts ${((before[1] - before[0]) * DAYS).toFixed(1)} days`);
});

test('nobody is at a place that their journey only passes, with the stop and with the event that tells it', () => {
  const passes = D.viajes.flatMap((v) => v.paradas.filter((p) => p.pass_by).map((p) => ({ v, p })));
  assert.deepEqual(passes.map(({ p }) => p.lugar), ['salmone', 'cauda']);
  for (const { v, p } of passes) {
    const s = BE.P.find((x) => x.key === `${v.id}/${p.orden}`), told = D.eventos.filter((e) => e.lugares?.[0] === p.lugar && BE.passedIn(e));
    const who = new Set([BE.duenoViaje(v), ...BE.acompanantes(v, p.orden), ...told.flatMap((e) => e.personas)]);
    for (const t of [s.a, (s.a + s.b) / 2, s.b]) {
      for (const x of who) { const w = BE.donde(x, t); if (w?.parada && w.en.lugar.id === p.lugar) assert.equal(w.passBy, true, `${x} is in ${p.lugar} at ${t}`); }
      assert.deepEqual([...BE.presentes(t)].filter((x) => x.w.en.lugar.id === p.lugar).map((x) => x.persona), [], `at ${p.lugar}, ${t}`);
    }
  }
  assert.ok(BE.passedIn(D.eventos.find((e) => e.id === 'tormenta-y-naufragio')), 'the storm goes past Cauda');
  // The passages of an event in any form that validate.py allows.
  const goesPast = (pasaje) => BE.passedIn({ lugares: ['cauda'], pasajes: [pasaje] });
  assert.deepEqual(['Hch 27:13-38', 'Hechos 27:13-38', 'Hch 27', 'Hechos 26-28', 'Hch 26:32; 27:16', 'Hch 27:1, 13-38', 'Hch 26:30–27:20'].filter((x) => !goesPast(x)), []);
  assert.deepEqual(['Hechos 27:17-38', 'Hch 28', 'Hechos 1-26', 'Hch 27:1, 17', 'Hch 2:27, 16', 'Flm 16', 'Sl 27'].filter(goesPast), []);
  const real = BE.P.find((x) => x.lugar.id === 'cnido');
  assert.equal(BE.dondeEsta((real.a + real.b) / 2).passBy, false, 'the ship reaches Cnido');
});

test('(b) the stops of a journey keep their order and never overlap, and a stop is there when its event happens', () => {
  const found = new Map(), all = events();
  for (const j of journeys()) {
    j.stops.forEach((s, i) => {
      if (s.b < s.a) found.set(s.key, `it ends before it starts: ${span([s.a, s.b])}`);
      const p = j.stops[i - 1];
      if (p && s.a < p.b - 1e-9) found.set(s.key, `${s.lugar.id} ${span([s.a, s.b])} starts before ${p.lugar.id} ${span([p.a, p.b])} is over`);
    });
    const told = j.stops.map((s) => verses(s.p.referencia));
    for (const { e, w } of all) {
      if (!presentAt(e).includes(j.who)) continue;
      const says = verses((e.pasajes || []).join(';')), own = j.stops.filter((s, i) => same(s.lugar, placesOf(e)[0]) && told[i].size && [...told[i]].every((v) => says.has(v)));
      if (own.some((s) => s !== j.stops[0]) && !own.some((s) => s.a < w[1] + HOURS && s.b > w[0] - HOURS)) found.set(`${own.at(-1).key} ${e.id}`, `the stop is ${span([own.at(-1).a, own.at(-1).b])}, its event ${span(w)}`);
    }
  }
  check('b', found, {});
});

/** The stops of the journeys of a person, with a place on record. */
const stopsOf = (who) => (who === 'pablo' ? BE.P : BE.estancias(who)).filter((s) => s.viaje && s.lugar.id);
/** The events each person is present at: Map(person -> [{ e, w }]). */
function attended() {
  const by = new Map();
  for (const x of events()) for (const who of presentAt(x.e)) (by.get(who) || by.set(who, []).get(who)).push(x);
  return by;
}
// A long event that sums up months or years, and the trip really happened inside them.
const INSIDE = {
  'acaz-va-a-damasco/2 acaz-cierra-el-templo-y-sirve-a-otros-dioses': '2Re 16:10-16; 2Cr 28:22-25: the event sums up thirteen years of his reign, and he goes to Damasco in one of them',
  'acaz acaz-cierra-el-templo-y-sirve-a-otros-dioses acaz-va-a-damasco-a-ver-a-tiglat-pileser': '2Re 16:10-16: the same trip, told as an event',
  'tiquico-lleva-las-cartas-a-asia/2 onesimo-se-hace-cristiano-en-roma': 'Flm 10-12: Onésimo goes back after it, and the event lasts all the doubt on its date',
  'tiquico-lleva-las-cartas-a-asia/2 pablo-escribe-filemon': 'Flm 10-12: Onésimo goes back with the letter, and the event lasts all the doubt on its date',
  'tiquico-lleva-las-cartas-a-asia/3 onesimo-se-hace-cristiano-en-roma': 'Flm 10-12: Onésimo goes back after it, and the event lasts all the doubt on its date',
  'tiquico-lleva-las-cartas-a-asia/3 pablo-escribe-filemon': 'Flm 10-12: Onésimo goes back with the letter, and the event lasts all the doubt on its date',
  'tiquico-lleva-las-cartas-a-asia/3 pablo-escribe-colosenses': 'Col 4:7-9: he takes the letter as far as Colosas, and the event lasts all the doubt on its date',
  'tiquico-lleva-las-cartas-a-asia/2 pablo-escribe-colosenses': 'Col 4:7-9: he leaves with the letter, and the event lasts all the doubt on its date, c. 60-61',
};
test('(c) nobody is in two places at once, at two events or at an event and at a stop', () => {
  const found = new Map();
  for (const [who, xs] of attended()) {
    for (const s of stopsOf(who)) for (const { e, w } of xs) {
      if (s.a < w[1] - 1e-9 && s.b > w[0] + 1e-9 && !whereIs(e, who).some((p) => same(p, s.lugar))) found.set(`${s.key} ${e.id}`, `${who} in ${s.lugar.id} ${span([s.a, s.b])}, the event is ${span(w)} in ${e.lugares[0]}`);
    }
    xs.sort((x, y) => x.w[0] - y.w[0]);
    xs.forEach((x, i) => {
      for (let k = i + 1; k < xs.length && xs[k].w[0] < x.w[1] - 1e-9; k++) {
        if (!whereIs(x.e, who).some((p) => whereIs(xs[k].e, who).some((q) => same(p, q)))) found.set(`${who} ${x.e.id} ${xs[k].e.id}`, `${span(x.w)} and ${span(xs[k].w)}`);
      }
    });
  }
  check('c', found, INSIDE);
});

// Legs on land that the text itself puts in a day, or in the days it says.
const SAME_DAYS = {
  'evento:exodo de-egipto-al-sinai/1': 'Éx 12:37: they leave Rameses, a town of Egipto, and the event is told in the country',
  'saul-contra-los-filisteos-en-micmash/6': '1Sa 14:23: the battle reaches Bet-Aven that day',
  'saul-contra-los-filisteos-en-micmash/7': '1Sa 14:31: that day they strike the Philistines from Micmash to Ayalón',
  'israel-contra-benjamin/4': 'Jue 20:21, 23: they go up to ask between two days of fighting',
  'israel-contra-benjamin/5': 'Jue 20:24: they attack on the second day',
  'israel-contra-benjamin/6': 'Jue 20:26: after the second defeat they go to Betel and fast until the evening',
  'los-600-benjaminitas/2': 'Jue 20:47: they run from the battle to the rock',
  'barac-contra-sisara/6': 'Jue 4:15, 16: he pursues the chariots from the battle',
  'barac-contra-sisara/7': 'Jue 4:22: he arrives in pursuit of Sísara',
  'huida-de-sisara/3': 'Jue 4:15-17, 23: he runs from the battle, and it all happens that day',
  'elias-vuelve-ante-acab/3': '1Re 18:40: he takes the prophets down to the Cisón after the fire',
  'elias-vuelve-ante-acab/4': '1Re 18:42: he goes up again before the rain of that day',
  'huida-de-david-de-absalon/5': '2Sa 17:16, 22: they are told not to stay there that night, and by dawn all have crossed the Jordan',
  'jonatan-y-ahimaaz-avisan-a-david/3': '2Sa 17:16, 21: they hurry to the king that same night',
  'david-vuelve-a-jerusalen/3': '2Sa 19:39, 40: he crosses the Jordan and goes on to Guilgal',
  'david-con-akis-en-afec/3': '1Sa 30:1: they arrive at Ziclag on the third day',
  'campana-central-de-josue/3': 'Jos 4:19: they come up from the Jordan on the tenth, and that day they camp in Guilgal',
  'evento:barzilai-se-despide-de-david-en-el-jordan evento:juda-e-israel-discuten-por-el-rey-en-guilgal': '2Sa 19:39, 40: they cross the Jordan and go on to Guilgal',
  'evento:camino-de-emaus evento:aparicion-a-los-discipulos-sin-tomas': 'Lu 24:29-36: that same evening he is with the disciples in Jerusalén',
  'viaje-a-emaus/2 evento:aparicion-a-los-discipulos-sin-tomas': 'Lu 24:33: they go back to Jerusalén that same hour',
};
// Legs by sea: a ship may go faster than somebody on foot, but not faster than this, in km a day.
const SHIP = 150;
const BY_SEA = {
  'segundo-viaje/19': 'Hch 18:21, 22', 'tercer-viaje/15': 'Hch 21:1', 'tercer-viaje/16': 'Hch 21:1', 'tercer-viaje/17': 'Hch 21:1', 'tercer-viaje/18': 'Hch 21:2, 3',
  'viaje-a-roma/3': 'Hch 27:4, 5', 'viaje-a-roma/8': 'Hch 27:27; 28:1', 'ultimos-anos-de-pablo/2': 'Tit 1:5', 'ultimos-anos-de-pablo/3': '1Ti 1:3', 'ultimos-anos-de-pablo/4': '1Ti 1:3',
};
test('(d) no leg on land is faster than somebody can walk, unless the text says so', () => {
  const found = new Map();
  for (const j of journeys()) for (let i = 1; i < j.stops.length; i++) {
    const p = j.stops[i - 1], s = j.stops[i], far = km(p.lugar, s.lugar), days = (s.a - p.b) * DAYS;
    if (far >= HERE && far < Infinity && far > (j.group ? 40 : 60) * days) found.set(s.key, `${p.lugar.id} to ${s.lugar.id}, ${far.toFixed(0)} km in ${days.toFixed(2)} days`);
  }
  // And from one place to the next one where anybody is known to be, at an event or at a stop, in one journey or between two.
  const by = attended();
  for (const who of new Set([...by.keys(), ...D.viajes.flatMap((j) => [BE.duenoViaje(j), ...BE.acompanantes(j)])])) {
    // The edges of the stays as the site has them, too: somebody was once at an event before its own first moment.
    const stays = (who === 'pablo' ? BE.P : BE.estancias(who)).filter((s) => s.viaje || s.origen === 'evento');
    const turns = [...new Set([...stays.flatMap((s) => [s.a, s.b]), ...(by.get(who) || []).flatMap(({ w }) => w)])].sort((x, y) => x - y);
    let p = null;
    for (const t of turns.flatMap((x, i) => (i + 1 < turns.length ? [x, (x + turns[i + 1]) / 2] : [x]))) {
      const at = BE.donde(who, t);
      if (!at?.parada || at.entre || !(at.en.viaje || at.en.origen === 'evento') || !at.en.lugar.id) continue;
      const s = at.en, far = p && p.s.lugar !== s.lugar ? km(p.s.lugar, s.lugar) : 0, days = p ? (t - p.t) * DAYS : 0;
      if (far >= HERE && far < Infinity && far > 60 * days + 1e-6 && !found.has(s.key)) found.set(`${p.s.key} ${s.key}`, `${who}, ${p.s.lugar.id} to ${s.lugar.id}, ${far.toFixed(0)} km in ${days.toFixed(2)} days`);
      p = { s, t };
    }
  }
  check('d', found, { ...SAME_DAYS, ...BY_SEA });
  const pace = (v) => { const [, far, days] = v.match(/(\d+) km in ([\d.]+) days/); return far / days; };
  assert.deepEqual([...found].filter(([k, v]) => BY_SEA[k] && pace(v) > SHIP).map(([k, v]) => `${k}: ${v}`), [], 'no ship is that fast');
});

/** Each companion at each stop of a journey the data give them: [{ j, s, who, owner }]. */
const together = () => D.viajes.flatMap((j) => {
  const owner = BE.duenoViaje(j), stops = (owner === 'pablo' ? BE.P : BE.estancias(owner)).filter((s) => s.viaje === j);
  return stops.flatMap((s) => BE.acompanantes(j, s.p.orden).filter((who) => who !== owner).map((who) => ({ j, s, who, owner })));
});
const placeAt = (who, t) => { const at = BE.donde(who, t); return at && (at.parada ? at.en.lugar : null); };
test('who travels with somebody is with them at every stop the text gives to both', () => {
  const all = together(), apart = [];
  // The place of the stop, and not that of whoever leads the journey: both may be wrong at once.
  for (const { s, who, owner } of all) for (const id of [who, owner]) {
    const mine = placeAt(id, (s.a + s.b) / 2);
    if (!mine || !same(mine, s.lugar)) apart.push(`${id} at ${s.key} (${s.lugar.id}): ${mine?.id}`);
  }
  assert.ok(all.length > 1200, `only ${all.length} stops with a companion`);
  assert.deepEqual(apart, []);
});
test('Tíquico and Onésimo are in Roma until they leave with the letters, and then in Éfeso and Colosas', () => {
  for (const who of ['tiquico', 'onesimo']) {
    const at = (n) => BE.estancias(who).find((s) => s.key === `tiquico-lleva-las-cartas-a-asia/${n}`), stays = BE.estancias(who).filter((s) => s.key === 'evento:pablo-escribe-colosenses');
    assert.equal(stays.length, 1);
    assert.ok(stays[0].b <= at(1).b + 1e-9, `${who} leaves Roma at ${at(1).b}, and the letter keeps him until ${stays[0].b} (Col 4:7-9)`);
    assert.deepEqual([1, 2, 3].map((n) => placeAt(who, (at(n).a + at(n).b) / 2).id), ['roma', 'efeso', 'colosas']);
  }
});
test('Sara and Lot reach Harán with Abrahán, and Rebeca reaches Guerar with Isaac', () => {
  for (const [key, owner, ...with_] of [['abrahan-de-ur-a-haran/2', 'abrahan', 'sara', 'lot'], ['isaac-en-guerar/2', 'isaac', 'rebeca'], ['viaje-de-los-doce-espias/4', 'josue-hijo-de-nun', 'caleb-hijo-de-jefune']]) {
    const s = BE.estancias(owner).find((x) => x.key === key);
    for (const who of with_) assert.ok(Math.abs(BE.estancias(who).find((x) => x.key === key)?.a - s.a) * DAYS < 1, `${who} arrives at ${s.lugar.id} when ${owner} does`);
  }
});
test('a companion has no stop where the text does not have them together', () => {
  // Gé 13:11, 18; 1Sa 13:2, 16; 14:1-3, 17; Jn 21:2; 1Te 3:2. Silas did go back to Jerusalén (Hch 15:33). The sources give
  // only the year: it is our own placing of Pablo's stops that leaves eight days until he sets out with Silas from Antioquía, and
  // the way there and back takes a month.
  for (const [who, key] of [['lot', 'abrahan-en-egipto/5'], ['jonatan-hijo-de-saul', 'saul-contra-los-filisteos-en-micmash/1'], ['jonatan-hijo-de-saul', 'saul-contra-los-filisteos-en-micmash/4'], ['andres', 'los-apostoles-en-galilea/2'], ['silas', 'timoteo-de-berea-a-corinto/2'],
    ['silas', 'judas-y-silas-llevan-la-carta/3'], ['lucas', 'segundo-viaje/13'], ['juan-marcos', 'primer-viaje/6']]) assert.ok(!BE.estancias(who).some((s) => s.key === key), `${who} is not at ${key}`);
  const extra = Object.keys(D.personas).filter((who) => who !== 'pablo').flatMap((who) => BE.estancias(who).filter((s) => s.viaje && BE.duenoViaje(s.viaje) !== who && !BE.acompanantes(s.viaje, s.p.orden).includes(who)).map((s) => `${who} at ${s.key}`));
  assert.deepEqual(extra, []);
});
test('the event of the letter and the journey of Judas say the same: Silas went back to Jerusalén too', () => {
  const e = D.eventos.find((x) => x.id === 'la-carta-de-jerusalen-llega-a-antioquia'), j = D.viajes.find((x) => x.id === 'judas-y-silas-llevan-la-carta');
  assert.match(e.resumen, /Judas y Silas.* vuelven a Jerusalén/);
  assert.match(j.resumen, /los dos vuelven a Jerusalén/);
  assert.match(j.paradas[2].nota, /Silas también vuelve/);
  for (const x of [e, j, j.paradas[2]]) assert.ok(x.fuentes.includes('bt-14'), 'the newest publication settles it');
});

// Counted, and not timed: the clock of a loaded machine says nothing.
test('the first answer to «who is where» does not search the same data again for each person', () => {
  const data = structuredClone(D), read = { passages: 0, owners: 0 };
  const spy = (o, key, count) => { const v = o[key]; Object.defineProperty(o, key, { get() { read[count]++; return v; }, enumerable: true, configurable: true }); };
  for (const e of data.eventos) spy(e, 'pasajes', 'passages');
  for (const j of data.viajes) spy(j, 'persona', 'owners');
  load(data).presentes(33);
  const people = Object.keys(data.personas).length, per = (n, of) => Math.round(n / of);
  assert.ok(read.passages < 6 * data.eventos.length, `the passages of each event are read ${per(read.passages, data.eventos.length)} times`);
  assert.ok(read.owners < people * data.viajes.length / 4, `the owner of each journey is asked ${per(read.owners, data.viajes.length)} times, for ${people} people`);
});
test('«who is where» at a date does not place the journeys of other centuries', () => {
  const data = structuredClone(D), old = data.viajes.filter((j) => j.fecha?.hasta < -100), placed = new Set();
  for (const j of old) for (const s of j.paradas) { const v = s.referencia; Object.defineProperty(s, 'referencia', { get() { placed.add(j.id); return v; }, enumerable: true, configurable: true }); }
  load(data).presentes(33);
  assert.ok(old.length > 50, `only ${old.length} journeys to tell by`);
  assert.ok(placed.size < old.length / 4, `${placed.size} of ${old.length} journeys of other centuries are placed to answer for 33`);
});
test('the answer for one date is the same whether or not the journeys of other years are placed', () => {
  const quick = load(D), wrong = [], say = (at) => at && `${at.en.key} ${at.en.lugar.id} ${show(at.en.a)}..${show(at.en.b)}`;
  // The first moment, the middle and the last of every shared stop, and the middle of every event.
  const dates = [...new Set([...together().flatMap(({ s }) => [s.a + 1e-4, (s.a + s.b) / 2, s.b - 1e-4]), ...events().map(({ w }) => (w[0] + w[1]) / 2)].map((t) => +t.toFixed(4)))];
  for (const t of dates) {
    const now = new Map(quick.presentes(t).map(({ persona, w }) => [persona, say(w)]));
    for (const who of BE.personasCerca(t)) { const at = BE.donde(who, t), full = at?.parada && !at.passBy && at.en.lugar.id ? say(at) : undefined; if (full !== now.get(who)) wrong.push(`${who} at ${t}: ${full} / ${now.get(who)}`); }
  }
  assert.deepEqual(wrong, []);
});
test('who is where does not depend on what was asked before, even when a journey of years ago cuts an event short', () => {
  /** The people whose answer changes if all their stays were worked out before. */
  const differ = (data, asked) => {
    const fresh = load(data), later = load(data), wrong = [];
    for (const who of new Set(asked.map((x) => x.who))) later.estancias(who);
    const say = (site, t) => new Map(site.presentes(t).map(({ persona, w }) => [persona, `${w.en.key} ${show(w.en.a)}..${show(w.en.b)}`]));
    for (const t of new Set(asked.flatMap((x) => x.dates))) {
      const one = say(fresh, t), two = say(later, t);
      for (const who of new Set([...one.keys(), ...two.keys()])) if (one.get(who) !== two.get(who)) wrong.push(`${who} at ${t}: ${one.get(who)} / ${two.get(who)}`);
    }
    return wrong;
  };
  const companions = [...new Set(together().map((x) => x.who))].filter((who) => who !== 'pablo');
  const long = companions.map((who) => ({ who, dates: BE.estancias(who).filter((s) => s.origen === 'evento' && s.b - s.a > 0.5).flatMap((s) => [s.a, (s.a + s.b) / 2, s.b]).map((t) => +t.toFixed(4)) }));
  assert.ok(long.filter((x) => x.dates.length).length > 40, 'few companions have an event of years');
  assert.deepEqual(differ(D, long), []);
  // No event of today lasts long enough to show it. So one companion of each journey gets one of eight years where it starts.
  const data = structuredClone(D), asked = [];
  for (const { j, s, who } of together()) {
    if (s.p.orden !== 1 || who === 'pablo' || asked.some((x) => x.who === who || x.j === j)) continue;
    const y = Math.floor(s.a);
    asked.push({ who, j, dates: [2, 3.5, 5, 6.5, 8].map((n) => y + n) });
    data.eventos.push({ id: `long-${who}`, titulo: 'Long', lugares: [s.lugar.id], personas: [who], pasajes: [], fecha: { desde: y, hasta: y + 8, precision: 'rango', aprox: true, tipo: 'anclada', texto: 'long' } });
  }
  assert.ok(asked.length > 40, `only ${asked.length} companions to tell by`);
  assert.deepEqual(differ(data, asked), []);
});
test('to say who is where in 50 nobody places the journeys of Jesús because Pedro went with him', () => {
  const reads = (alone) => {
    const data = structuredClone(D);
    let n = 0;
    for (const j of data.viajes) {
      if (alone) { j.companeros = []; delete j.tramos_companeros; }
      if (j.persona === 'jesus') for (const s of j.paradas) { const v = s.referencia; Object.defineProperty(s, 'referencia', { get() { n++; return v; }, enumerable: true, configurable: true }); }
    }
    load(data).presentes(50.5);
    return n;
  };
  assert.equal(reads(false), reads(true));
});
test('nobody who is somewhere at a date is left out of those near it', () => {
  const lost = [];
  const dates = [...new Set(events().flatMap(({ w }) => [w[0], (w[0] + w[1]) / 2, w[1] + 0.2]).map((t) => +t.toFixed(4)))].sort((x, y) => x - y).filter((t, i) => i % 7 === 0);
  const everybody = BE.personasConEstancias();
  for (const t of dates) {
    const near = new Set(BE.personasCerca(t));
    for (const id of everybody) if (!near.has(id) && BE.donde(id, t)) lost.push(`${id} at ${t}`);
  }
  assert.deepEqual(lost, []);
});
test('the time of an event does not depend on what was asked before', () => {
  const back = load(D), late = [...D.eventos].reverse().filter((e) => String(back.ventanaEvento(e)) !== String(BE.ventanaEvento(e)));
  assert.deepEqual(late.map((e) => e.id), []);
});
