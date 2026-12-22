// The rules of «La lectura de la semana» (site/js/week.js, BE.week.rules), loaded in node:vm without a browser: which
// Monday it is for a reader, how the table is read, the page of a week on jw.org and «En esos mismos años».
//
//   node --test tests/site/week-rules.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const FILE = fileURLToPath(new URL('../../site/js/week.js', import.meta.url));
const window = { BE: {} };
vm.runInNewContext(fs.readFileSync(FILE, 'utf8'), { window, URL });
const R = window.BE.week.rules;

test('the week changes on Monday at 00:00 of the reader’s own clock', () => {
  assert.equal(R.mondayOf(new Date(2026, 11, 27, 23, 59, 59)), '2026-12-21', 'Sunday 23:59');
  assert.equal(R.mondayOf(new Date(2026, 11, 28, 0, 0, 0)), '2026-12-28', 'Monday 00:00');
  assert.equal(R.mondayOf(new Date(2026, 11, 21, 0, 0, 0)), '2026-12-21');
});

test('the same moment is another week on each side of the world, and the change of the clocks moves nothing', () => {
  // The time zone of a process is fixed when it starts, so each one gets its own.
  const monday = (tz, ms) => execFileSync(process.execPath, ['-e', `const window={BE:{}};${fs.readFileSync(FILE, 'utf8')};console.log(window.BE.week.rules.mondayOf(new Date(${ms})))`],
    { env: { ...process.env, TZ: tz }, encoding: 'utf8' }).trim();
  const noon = Date.UTC(2026, 11, 28, 5);   // Monday 28 at 05:00 UTC
  assert.equal(monday('America/Mexico_City', noon), '2026-12-21', 'still Sunday in Mexico');
  assert.equal(monday('Europe/Madrid', noon), '2026-12-28');
  assert.equal(monday('Pacific/Kiritimati', Date.UTC(2026, 11, 27, 10)), '2026-12-28', 'already Monday at UTC+14');
  assert.equal(monday('Europe/Madrid', Date.UTC(2027, 2, 28, 21, 59)), '2027-03-22', 'Sunday 23:59 on the day the clocks go forward');
  assert.equal(monday('Europe/Madrid', Date.UTC(2027, 2, 28, 22)), '2027-03-29');
});

test('a week that crosses the year is one week, and the weeks step across it', () => {
  for (const d of [new Date(2026, 11, 31), new Date(2027, 0, 1), new Date(2027, 0, 3, 23, 59)]) assert.equal(R.mondayOf(d), '2026-12-28');
  assert.equal(R.mondayOf(new Date(2027, 0, 4)), '2027-01-04');
  assert.equal(R.addWeeks('2026-12-28', 1), '2027-01-04');
  assert.equal(R.addWeeks('2027-01-04', -2), '2026-12-21');
});

test('the page of a week on jw.org goes by ISO weeks', () => {
  const page = (m) => R.pageOf(m).split('/').slice(-2).join('/');
  assert.equal(page('2026-12-21'), '2026/52');
  assert.equal(page('2026-12-28'), '2026/53');   // three days of 2027, but it is a week of 2026
  assert.equal(page('2027-01-04'), '2027/1');
  assert.equal(page('2027-03-22'), '2027/12');
  assert.equal(page('2024-12-30'), '2025/1');    // two days of 2024, but it is a week of 2025
});

test('a week outside the table is unknown, never the nearest one', () => {
  const weeks = R.weeksOf({ weekly_reading: [{ weeks: [{ monday: '2027-12-20', book: 'zacarias', first: 12, last: 14 }] }, { weeks: [{ monday: '2027-12-27', book: 'malaquias', first: 1, last: 4 }] }] });
  assert.equal(R.weekAt(weeks, '2027-12-27').book, 'malaquias');
  assert.equal(R.weekAt(weeks, '2028-01-03'), null);
  assert.equal(R.weekAt(weeks, '2027-12-13'), null);
  assert.equal(R.weeksOf({}).length, 0, 'data from before the table');
});

// ---------------------------------------------------------------------------
const span = (f) => (f.desde == null ? null : [f.desde, f.hasta + 1]);   // as BE.tramo: a date without years has none
const date = (desde, hasta = desde, x = {}) => ({ desde, hasta, tipo: 'anclada', aprox: false, ...x });
const event = (id, fecha, book, x = {}) => ({ id, titulo: id, fecha, estado: 'verificado', pasajes: [`${book} 1`], ...x });
const king = (persona, fecha, x = {}) => ({ id: persona, persona, nombre: persona, fecha, estado: 'verificado', ...x });
const found = (passages, eventos, periodos = []) => Array.from(R.sameYears(passages, { eventos, periodos }, 26, { span, cites: (e) => e.pasajes.map((p) => +p.split(' ')[0]) }), (f) => f.sel);
const here = [{ fecha: date(-611), estado: 'verificado', personas: ['ezequiel'] }];

test('«En esos mismos años» takes the same years from other books, people first', () => {
  assert.deepEqual(found(here, [event('jeremias', date(-611), 24), event('mismo-libro', date(-611), 26), event('otro-anio', date(-610), 24)], [king('sedequias', date(-616, -606))]),
    ['persona:sedequias', 'evento:jeremias']);
  assert.deepEqual(found([{ ...here[0], personas: ['sedequias'] }], [], [king('sedequias', date(-616, -606))]), [], 'someone already in the reading');
});

test('it never uses a date that is not sure, on either side', () => {
  for (const x of [{ aprox: true }, { tipo: 'narrativa' }, { tipo: 'derivada' }]) {
    assert.deepEqual(found(here, [event('a', date(-611, -611, x), 24)]), [], JSON.stringify(x));
    assert.deepEqual(found([{ ...here[0], fecha: date(-611, -611, x) }], [event('a', date(-611), 24)]), [], `reading ${JSON.stringify(x)}`);
  }
  assert.deepEqual(found(here, [event('a', date(-611), 24, { estado: 'pendiente' })]), [], 'not checked yet');
  assert.deepEqual(found([], [event('a', date(-611), 24)]), [], 'a reading without passages');
});

test('a passage whose date has no years is left out, and a person with two reigns at once is one row', () => {
  const noYears = { fecha: { tipo: 'anclada', aprox: false }, estado: 'verificado', personas: [] };
  assert.deepEqual(found([noYears], [event('a', date(-611), 24)]), []);
  assert.deepEqual(found([noYears, ...here], [event('a', date(-611), 24)]), ['evento:a']);
  assert.deepEqual(found(here, [], [king('a', date(-616, -606), { id: 'a-1' }), king('a', date(-612, -606), { id: 'a-2' }), king('b', date(-620, -600))]), ['persona:a', 'persona:b']);
});

test('it stops at five, two of them people at most, with the tightest dates first', () => {
  const many = Array.from({ length: 9 }, (_, i) => event(`e${i}`, date(-611), 24));
  assert.deepEqual(found(here, [event('largo', date(-620, -600), 24), ...many], ['a', 'b', 'c'].map((k) => king(k, date(-611)))), ['persona:a', 'persona:b', 'evento:e0', 'evento:e1', 'evento:e2']);
});
