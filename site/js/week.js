/* biblical-atlas · «La lectura de la semana»: the Bible chapters scheduled for each week (data/weekly-reading.yaml, in
   data.json as `weekly_reading`), on the home page, in the Estudio menu and in the reading mode, which it opens as any
   other range (BE.lectura.abrirTramo). In the reading it also adds «En esos mismos años» and the page to print.
   The table says what it knows and no more: a week without a reading says so, and a week outside the table links to
   its page on jw.org. So an old offline copy never names the wrong chapters.
   The pure rules go in BE.week.rules and are tested without a browser (tests/site/week-rules.test.mjs). */
'use strict';
(() => {
const BE = window.BE;

// ---------------------------------------------------------------------------
// Pure rules: no DOM
// ---------------------------------------------------------------------------
const DAY = 864e5;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
/** The Monday («2026-12-21») of the week of `now`, on the reader's own clock: the week changes on Monday at 00:00. */
const mondayOf = (now) => iso(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7)));
const addWeeks = (monday, n) => iso(Date.parse(monday) + n * 7 * DAY);
/** The page of a week on wol.jw.org. It counts ISO weeks: a week belongs to the year of its Thursday. */
function pageOf(monday) {
  const thursday = Date.parse(monday) + 3 * DAY, year = new Date(thursday).getUTCFullYear();
  return `https://wol.jw.org/es/wol/meetings/r4/lp-s/${year}/${Math.floor((thursday - Date.UTC(year, 0, 1)) / (7 * DAY)) + 1}`;
}
const weeksOf = (D) => (D?.weekly_reading || []).flatMap((s) => s.weeks);
const weekAt = (weeks, monday) => weeks.find((w) => w.monday === monday) || null;

/** A date the source gives, not one we worked out or rounded («c.»). */
const sure = (o) => o.fecha?.tipo === 'anclada' && !o.fecha.aprox && o.estado === 'verificado';
/** At most `max` things of the same years as the passages of a reading, from other books: first up to two people who
    ruled or served then and are not in the reading, then events. Only sure dates, on both sides.
    `passages`: [{ fecha, estado, personas }]; `span(fecha)` gives [from, to); `cites(evento)`, the numbers of its books. */
function sameYears(passages, { eventos, periodos }, bookNum, { span, cites, max = 5 }) {
  const own = passages.filter(sure).map((p) => span(p.fecha)).filter(Boolean);
  const people = new Set(passages.flatMap((p) => p.personas));
  const near = (o) => { const s = sure(o) && span(o.fecha); return !!s && own.some((w) => s[0] < w[1] && w[0] < s[1]); };
  const width = (o) => { const s = span(o.fecha); return s[1] - s[0]; };
  const byWidth = (a, b) => width(a) - width(b);
  const rulers = periodos.filter((p) => p.persona && !people.has(p.persona) && near(p)).sort(byWidth)
    .filter((p, i, all) => all.findIndex((q) => q.persona === p.persona) === i).slice(0, 2);   // two reigns of one person are one row
  const events = eventos.filter((e) => { const books = cites(e); return books.length && !books.includes(bookNum) && near(e); }).sort(byWidth);
  return [...rulers.map((p) => ({ sel: `persona:${p.persona}`, title: p.nombre, fecha: p.fecha })),
    ...events.map((e) => ({ sel: `evento:${e.id}`, title: e.titulo, fecha: e.fecha, ref: (e.pasajes || []).join('; ') }))].slice(0, max);
}
const rules = { mondayOf, addWeeks, pageOf, weeksOf, weekAt, sameYears };
if (typeof document === 'undefined') { BE.week = { rules }; return; }

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------
const { esc, $, EXTERNO, t } = BE;
const table = () => weeksOf(BE.D);
const today = () => mondayOf(new Date());
const dayName = (monday, year) => new Intl.DateTimeFormat(BE.idioma.current, { day: 'numeric', month: 'long', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(Date.parse(monday));
/** «Ezequiel 7, 8», «Oseas 1-3», «Ezequiel 33» or «Abdías», which has one chapter. */
function rangeName(lib, c1, c2) {
  if (lib.capitulos === 1) return lib.nombre;
  const vars = { book: lib.nombre, c1, c2 };
  return c1 === c2 ? t('week.one', '{book} {c1}', vars) : c2 === c1 + 1 ? t('week.two', '{book} {c1},\u00a0{c2}', vars) : t('week.range', '{book} {c1}-{c2}', vars);
}
const nameOf = (w) => rangeName(BE.libroPorSlug(w.book), w.first, w.last);
/** The whole sentence for a week, whatever the table knows of it. */
function sentence(monday) {
  const w = weekAt(table(), monday), now = monday === today(), day = dayName(monday);
  if (w?.book) return now ? t('week.now', 'Lectura de esta semana: {reading}', { reading: nameOf(w) }) : t('week.other', 'Semana del {day}: {reading}', { day, reading: nameOf(w) });
  if (w) return now ? t('week.noneNow', 'Esta semana no toca lectura: es la semana de la Conmemoración de la muerte de Jesús.')
    : t('week.none', 'La semana del {day} no toca lectura: es la semana de la Conmemoración de la muerte de Jesús.', { day });
  return now ? t('week.unknownNow', 'No tenemos apuntada la lectura de esta semana.') : t('week.unknown', 'No tenemos apuntada la lectura de la semana del {day}.', { day });
}
const hashOf = (w) => { const id = BE.idPasaje(BE.libroPorSlug(w.book), w.first); return `leer=${id}${w.last > w.first ? `-${w.last}` : ''}`; };
const chevron = (d) => `<svg class="be-i" viewBox="0 0 24 24" aria-hidden="true"><path d="${d < 0 ? 'm15 6-6 6 6 6' : 'm9 6 6 6-6 6'}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const stepName = (d) => (d < 0 ? t('week.previous', 'Semana anterior') : t('week.next', 'Semana siguiente'));

// ---------------------------------------------------------------------------
// The home page: this week, with the one before and the one after
// ---------------------------------------------------------------------------
let offset = window.atlasEarly?.weeks() ?? 0;   // weeks from this one: the arrows pressed before this file came (js/early.js) count
function paintHome() {
  const box = $('#portada-semana-texto');
  if (!box || !BE.D) return;
  $('#portada-semana').setAttribute('aria-label', t('week.title', 'La lectura de la semana'));
  for (const b of document.querySelectorAll('#portada-semana [data-week-step]')) { b.title = stepName(+b.dataset.weekStep); b.setAttribute('aria-label', b.title); }
  const monday = addWeeks(today(), offset), w = weekAt(table(), monday), text = esc(sentence(monday));
  box.innerHTML = w?.book ? `<a class="week-go" href="#${hashOf(w)}" data-p="semana">${text}</a>`
    : `<span>${text}</span> <a class="week-out" href="${pageOf(monday)}" ${EXTERNO}>${esc(t('week.seeOnJw', 'Ver esa semana en jw.org'))}</a>`;
}
$('#portada-semana')?.addEventListener('click', (e) => {
  const b = e.target.closest('[data-week-step]');
  if (b) { offset += +b.dataset.weekStep; paintHome(); }   // before the data it only counts: the start paints the week asked for
});
// A page left open over Sunday night changes week when someone looks at it again, or at midnight if it is in view.
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') paintHome(); });
(function atMidnight() {
  const now = new Date();
  setTimeout(() => { paintHome(); atMidnight(); }, new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) - now + 500);
})();

// ---------------------------------------------------------------------------
// The Estudio menu (recorridos.js paints it and asks for this row)
// ---------------------------------------------------------------------------
/** The row of this week. The way to the other weeks is inside the reading («‹ ›») and on the home page. */
function menuItem() {
  const monday = today();
  return weekAt(table(), monday)?.book ? `<button type="button" role="menuitem" data-menu="week:${monday}">${esc(sentence(monday))}</button>`
    : `<a role="menuitem" data-menu="" href="${pageOf(monday)}" ${EXTERNO}>${esc(t('week.menuOnJw', 'La lectura de esta semana, en jw.org'))}</a>`;
}
function open(monday) {
  const w = weekAt(table(), monday);
  return !!w?.book && BE.lectura.abrirTramo(w.book, w.first, w.last);
}

// ---------------------------------------------------------------------------
// The reading mode (lectura.js asks for these two pieces)
// ---------------------------------------------------------------------------
const weekOfReading = (x) => table().find((w) => w.book === x.libro.slug && w.first === x.cap && w.last === x.fin) || null;
/** The head of the reading of a week: which week these chapters are for, the way to the weeks beside it in place of the
    chapters («‹ ›»), and a word on a week that is skipped. For any other chapter, null. */
function readingHead(x, ps) {
  reading = { x, ps };
  const w = weekOfReading(x);
  if (!w) return null;
  const step = (d) => {
    let to = addWeeks(w.monday, d);
    if (weekAt(table(), to)?.no_reading) to = addWeeks(to, d);
    return `<button type="button" class="be-btn be-btn--icon be-btn--ghost lectura-paso" data-week-open="${to}" data-dir="${d}" aria-label="${esc(stepName(d))}" title="${esc(stepName(d))}"${weekAt(table(), to)?.book ? '' : ' disabled'}>${chevron(d)}</button>`;
  };
  const skipped = [-1, 1].map((d) => addWeeks(w.monday, d)).filter((m) => weekAt(table(), m)?.no_reading);
  return {
    label: w.monday === today() ? t('week.labelNow', 'Lectura de esta semana') : t('week.label', 'Semana del {day}', { day: dayName(w.monday) }),
    steps: step(-1) + step(1),
    note: skipped.map((m) => `<p class="be-muted week-skipped">${esc(sentence(m))}</p>`).join(''),
  };
}
/** The names of these people. Two of the same name in the reading (`all`) each say which one they are («Jaazanías (hijo
    de Safán)»), when their detail has arrived. */
function personNames(ids, all = ids) {
  const same = (id) => new Set(all.filter((other) => BE.PERS[other].nombre === BE.PERS[id].nombre)).size > 1;
  return ids.map((id) => {
    const name = BE.PERS[id].nombre, which = same(id) && BE.distinguishingLine({ tipo: 'persona', id });
    return which ? `${name} (${which.replace(/^(?:El|La|Hij[oa]|Padre|Madre|Espos[oa]|Herman[oa])\b/, (word) => word.toLowerCase())})` : name;
  });
}
/** «En esos mismos años», or nothing when no date is sure. */
function sameYearsHtml(x, ps) {
  const byId = new Map(BE.D.eventos.map((e) => [`evento:${e.id}`, e]));
  const own = ps.map((p) => ({ ...p, estado: byId.get(p.sel)?.estado ?? BE.P.find((s) => p.sel === `parada:${s.key}`)?.p.estado }));
  const found = sameYears(own, BE.D, x.libro.num, { span: BE.tramo, cites: (e) => BE.citas((e.pasajes || []).join('; ')).map((c) => c.libro.num) });
  if (!found.length) return '';
  return `<section class="be-card"><div class="be-card__pad"><h3 class="be-card__eyebrow">${esc(t('week.sameYears', 'En esos mismos años'))}</h3>
    <div class="be-list">${found.map((f) => BE.botonSel(f.sel, f.title, esc([f.fecha.texto || BE.fechaCorta(f.fecha), f.ref].filter(Boolean).join(' · ')))).join('')}</div></div></section>`;
}

// ---------------------------------------------------------------------------
// The page to print: one or two A4 pages, in the sheet the tours already use (#hoja-recorrido, css/estudio.css)
// ---------------------------------------------------------------------------
// Our own reliefs, in Mercator: the first that holds the whole frame. The world one is the first map any visit loads,
// so it is there offline too.
const RELIEFS = [
  { src: 'maps/mediterraneo-antiguo.webp', west: 10, east: 44, south: 28, north: 44 },
  { src: 'maps/mundo-antiguo.webp', west: -20, east: 100, south: -40, north: 58 },
];
const yOf = (lat) => (-BE.mercY(lat) * 180) / Math.PI;   // degrees, as a longitude, growing to the south
/** A small map with the numbers and names of the places, or '' when none has a sure point. A place whose site is not sure
    is only in the list, which says so. A name goes to the right of its number, or to the left; where it would lie on
    another, the number stands alone. */
function printMap(places) {
  const pts = places.map((p) => ({ n: p.n, x: p.lon, y: yOf(p.lat) }));
  if (!pts.length) return '';
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y), RATIO = 2.8;   // as .week-map in css/week.css
  const w = Math.max(6, (Math.max(...xs) - Math.min(...xs)) * 1.3, (Math.max(...ys) - Math.min(...ys)) * 1.4 * RATIO), h = w / RATIO;
  const box = (r) => ({ x0: r.west, x1: r.east, y0: yOf(r.north), y1: yOf(r.south) });
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const r = RELIEFS.find((q) => { const b = box(q); return cx - w / 2 >= b.x0 && cx + w / 2 <= b.x1 && cy - h / 2 >= b.y0 && cy + h / 2 <= b.y1; }) || RELIEFS[1];
  const b = box(r), x = cx - w / 2, y = cy - h / 2, pc = (v) => `${(v * 100).toFixed(3)}%`;
  // Places on the same spot share one mark: «1·3».
  const marks = [];
  for (const p of pts) { const m = marks.find((q) => Math.hypot(q.x - p.x, q.y - p.y) < w * 0.035); if (m) m.n.push(p.n); else marks.push({ x: p.x, y: p.y, n: [p.n], name: places.find((q) => q.n === p.n).name }); }
  // In hundredths of the map: a number is about 5 wide and 9 high, and a letter of 9 points about 1.
  const at = (m) => [((m.x - x) / w) * 100, ((m.y - y) / h) * 100], taken = marks.map((m) => { const [px, py] = at(m); return [px - 2.5, px + 2.5, py - 4.5, py + 4.5, m]; });
  for (const m of marks) {
    const [px, py] = at(m), len = m.name.length + 1;
    const side = [['end', px + 2.6, px + 2.6 + len], ['start', px - 2.6 - len, px - 2.6]].find(([, a, z]) => a >= 0 && z <= 100
      && !taken.some(([a2, z2, t2, b2, of]) => of !== m && a < z2 && a2 < z && py - 4 < b2 && t2 < py + 4));
    if (side) { m.side = side[0]; taken.push([side[1], side[2], py - 4, py + 4, null]); }
  }
  return `<div class="week-map"><img alt="" src="${r.src}" style="left:${pc((b.x0 - x) / w)};top:${pc((b.y0 - y) / h)};width:${pc((b.x1 - b.x0) / w)};height:${pc((b.y1 - b.y0) / h)}">
    ${marks.map((m) => `<span style="left:${pc((m.x - x) / w)};top:${pc((m.y - y) / h)}">${m.n.join('·')}${m.side ? `<b class="week-map__name week-map__name--${m.side}">${esc(m.name)}</b>` : ''}</span>`).join('')}</div>`;
}
/** The questions the guided tours ask about these chapters. */
function questionsOf(x) {
  const here = (p) => BE.citas((p.pasajes || []).join('; ')).some((c) => c.libro.num === x.libro.num && c.cap <= x.fin && c.capFin >= x.cap);
  return (BE.D.recorridos || []).flatMap((r) => r.paradas || []).filter((p) => p.pregunta && here(p)).map((p) => p.pregunta);
}
/** The people of a passage that these chapters tell of. An event can go on into chapters of another week («Eze 8:1-11:25»):
    whoever is known only from those (Eze 11:1) belongs to that sheet. */
function peopleOf(p, x) {
  const spans = BE.citas(p.ref).filter((c) => c.libro.num === x.libro.num), slug = x.libro.slug;
  if (spans.every((c) => c.cap >= x.cap && c.capFin <= x.fin)) return p.personas;
  return p.personas.filter((id) => {
    const person = BE.PERS[id];
    if (!person.razon && !person.fuentes) return false;   // the detail did not come: nobody goes on the sheet unchecked
    const told = [...BE.citas(person.razon || '').filter((c) => c.libro.num === x.libro.num).flatMap((c) => Array.from({ length: c.capFin - c.cap + 1 }, (_, i) => c.cap + i)),
      ...(person.fuentes || []).filter((f) => f.startsWith(`${slug}-`)).map((f) => +f.slice(slug.length + 1))]
      .filter((n) => spans.some((c) => n >= c.cap && n <= c.capFin));
    return !told.length || told.some((n) => n >= x.cap && n <= x.fin);
  });
}
/** An event that began before these chapters: where, and its text, for whoever was not there the week before. */
function startedBefore(p, x) {
  const c = BE.citas(p.ref).find((r) => r.libro.num === x.libro.num && r.cap < x.cap);
  return c ? `<br>${esc([t('week.startedBefore', 'Empezó en {chapter}, antes de esta lectura.', { chapter: `${x.libro.nombre} ${c.cap}` }), p.resumen].filter(Boolean).join(' '))}` : '';
}
function sheetHtml(x, ps) {
  const w = weekOfReading(x);
  const places = [...new Set(ps.flatMap((p) => p.lugares))].map((id) => BE.L[id]).map((l) => { const p = BE.puntoLugar(l); return { name: l.nombre, sure: !!p && (!p.incierto || l.precision === 'zona'), lon: p?.c[0], lat: p?.c[1] }; });
  places.forEach((p, i) => { p.n = i + 1; });
  const people = [...new Set(personNames([...new Set(ps.flatMap((p) => peopleOf(p, x)))]))];
  const questions = questionsOf(x), lib = x.libro;
  const urls = Array.from({ length: x.fin - x.cap + 1 }, (_, i) => BE.urlCapitulo(lib, x.cap + i));
  const map = printMap(places.filter((p) => p.sure));
  const h = (key, es) => `<h2>${esc(t(key, es))}</h2>`;
  return `<div class="week-sheet"><h1>${esc(rangeName(lib, x.cap, x.fin))}</h1>
    <p class="hoja-meta">${esc(w ? t('week.sheetWeek', 'Lectura de la semana del {day} · biblical-atlas', { day: dayName(w.monday, true) }) : 'biblical-atlas')}</p>
    ${ps.length ? '' : `<p>${esc(t('week.sheetEmpty', 'Estos capítulos no cuentan ningún suceso con lugar o fecha. Abajo hay sitio para apuntar lo que más te guste.'))}</p>`}
    ${places.length ? `${h('week.where', 'Dónde')}${map}<ol class="week-places">${places.map((p) => `<li>${esc(p.sure ? p.name : t('week.placeOffMap', '{place} (no está en el mapa: no se sabe bien dónde estaba)', { place: p.name }))}</li>`).join('')}</ol>` : ''}
    ${people.length ? `${h('week.who', 'Quién')}<p>${esc(people.join(', '))}</p>` : ''}
    ${ps.length ? `${h('week.what', 'Qué pasó y cuándo')}<ol class="week-events">${ps.map((p) => `<li><b>${esc(p.titulo)}</b> <i>${esc(p.ref)}</i><br><span class="hoja-fecha">${esc([BE.recorridos.withOurMonth(BE.lectura.passageDate(p)), BE.precisionFecha(p.fecha)?.t].filter(Boolean).join(' · '))}</span>${startedBefore(p, x)}</li>`).join('')}</ol>` : ''}
    ${questions.length ? `${h('week.questions', 'Preguntas')}<ol>${questions.map((q) => `<li>${esc(q.texto)} (${esc(q.opciones.join(' · '))})</li>`).join('')}</ol>` : ''}
    <section class="week-notes">${h('week.notes', 'Lo que hemos aprendido')}${'<div></div>'.repeat(7)}</section>
    ${questions.length ? `<p class="hoja-meta">${esc(t('week.answers', 'Respuestas: {answers}', { answers: questions.map((q, i) => `${i + 1}. ${q.respuesta}`).join(' · ') }))}</p>` : ''}
    <p class="hoja-meta">${esc(t('week.readAt', 'La Biblia se lee en jw.org:'))} ${urls.map((u) => `<a href="${u}">${esc(u)}</a>`).join(' · ')}</p>
    ${map ? `<p class="hoja-meta week-credit">${esc(t('week.mapCredit', 'Mapa: Natural Earth, USGS, NOAA, Copernicus, Mapzen. Puntos: OpenBible.info (CC BY 4.0).'))}</p>` : ''}</div>`;
}
let reading = null;   // the last reading painted: { x, ps }
const DETAIL_MS = 4000;   // what a press waits for the detail; without it the sheet comes out with less
let turn = 0;
async function printReading() {
  const asked = reading, mine = ++turn, { chunks } = BE;
  if (!chunks.loaded.some((n) => n === 'whole' || n === 'detail')) {
    await Promise.race([chunks.load('detail').catch(() => {}), new Promise((go) => setTimeout(go, DETAIL_MS))]);
    if (mine !== turn) return;   // pressed again meanwhile: that press prints
  }
  // The reading is painted again with the detail; if another one is open by now, the sheet is still the one asked for.
  const { x, ps } = reading.x.libro === asked.x.libro && reading.x.cap === asked.x.cap && reading.x.fin === asked.x.fin ? reading : asked;
  let sheet = $('#hoja-recorrido');
  if (!sheet) { sheet = document.createElement('div'); sheet.id = 'hoja-recorrido'; sheet.className = 'hoja-impresion'; document.body.appendChild(sheet); }
  sheet.classList.remove('print-ready');
  sheet.innerHTML = sheetHtml(x, ps);
  // Without its relief the map is only loose numbers: it goes with its credit, and the list of places stays.
  const page = sheet.firstElementChild, img = page.querySelector('.week-map img');
  if (img) await Promise.race([img.decode(), new Promise((_, no) => setTimeout(no, 5000))]).catch(() => { for (const e of page.querySelectorAll('.week-map, .week-credit')) e.remove(); });
  if (mine !== turn || sheet.firstElementChild !== page) return;   // another sheet took its place while the relief came, and prints itself
  BE.printSheet(sheet);
}

// The arrows of the week in the reading.
document.addEventListener('click', (e) => {
  const go = e.target.closest('[data-week-open]');
  if (go) {
    const dir = go.dataset.dir;
    open(go.dataset.weekOpen);
    // The reading is painted again: the keyboard stays on the same arrow, or on the title at the end of the table.
    const bar = $('#vista-lectura');
    (bar.querySelector(`[data-week-open][data-dir="${dir}"]:not([disabled])`) || bar.querySelector('.lectura-titulo'))?.focus({ preventScroll: true });
  }
});
BE.inicios.push(paintHome);   // after js/tipos/libro.js, which sets the 66 books: index.html loads this file later
/** #leer=semana, the link the home page has before the data: base.js reads the address after this, with this week's
    chapters. In a week without them the home page says why. */
function thisWeeksAddress() {
  if (new URLSearchParams(location.hash.slice(1)).get('leer') !== 'semana') return;
  const w = weekAt(table(), today());
  history.replaceState(history.state, '', `#${w?.book ? hashOf(w) : 'portada=1'}`);
}
BE.inicios.push(thisWeeksAddress);

BE.week = { rules, menuItem, open, thisWeeksAddress,
  readingHead, personNames, sameYearsHtml, print: printReading };
})();
