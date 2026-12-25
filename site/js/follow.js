/* biblical-atlas · the bar of whatever you follow (#follow): a journey, a chapter or a guided story. One place for the
   three: previous, name with the position (it opens the list), next and play. While it is there, the time line has no
   buttons of its own (css/linea.css, .following).

   What is followed comes from the view, never from a state of its own, so Back, a shared link and a reload are right:
   the guided story that is open (recorridos.js), the reading (lectura.js), or the journey of the open card
   (tipos/viaje.js). Each gives { kind, id, name, items: [{ name, meta, n, t }], total, at, go(k, auto) }, where `at` is -1
   before the first step. A place, a person or an event of what you were following keeps the bar, which then offers the
   way back: BE.historia.from says where the card was opened from (buscar.js). */
'use strict';
(() => {
const BE = window.BE;
const { E, esc, $ } = BE;

// timer: the next step of the playback. at: the step it is on. Any other step stops it, and so does whatever the reader does
// that has an entry in the history (BE.historia, buscar.js).
const S = { timer: 0, kind: null, id: null, at: null, open: false, key: '', now: null };
const SOURCES = { tour: (id) => BE.recorridos.followed(id), reading: (id) => BE.lectura.followed(id), journey: (id) => BE.followedJourney(id) };

/** The words of each kind, as whole sentences for BE.t. */
const words = {
  tour: {
    before: (v) => (v.passBy ? BE.t('follow.passByBefore', 'Anterior, de paso, {n}: {name}', v) : BE.t('follow.stopBefore', 'Parada anterior, {n}: {name}', v)),
    after: (v) => (v.passBy ? BE.t('follow.passByAfter', 'Siguiente, de paso, {n}: {name}', v) : BE.t('follow.stopAfter', 'Parada siguiente, {n}: {name}', v)),
    first: () => BE.t('follow.firstStop', 'Es la primera parada'), last: () => BE.t('follow.lastStop', 'Es la última parada'),
    count: (v) => (v.n === 1 ? BE.t('follow.oneStop', '1 parada') : BE.t('follow.stops', '{n} paradas', v)), list: (v) => BE.t('follow.stopList', 'Ver la lista de paradas', v),
    back: () => BE.t('follow.backToTour', 'Volver al recorrido'),
  },
  reading: {
    before: (v) => BE.t('follow.passageBefore', 'Pasaje anterior, {n}: {name}', v), after: (v) => BE.t('follow.passageAfter', 'Pasaje siguiente, {n}: {name}', v),
    first: () => BE.t('follow.firstPassage', 'Es el primer pasaje'), last: () => BE.t('follow.lastPassage', 'Es el último pasaje'),
    count: (v) => (v.n === 1 ? BE.t('follow.onePassage', '1 pasaje') : BE.t('follow.passages', '{n} pasajes', v)), list: (v) => BE.t('follow.passageList', 'Ver la lista de pasajes', v),
    back: () => BE.t('follow.backToReading', 'Volver a la lectura'),
  },
};
words.journey = { ...words.tour, back: () => BE.t('follow.backToJourney', 'Volver al viaje') };

/** Does the open card belong to what was being followed? Its places, its people and its events. */
function belongs(f, sel) {
  const related = BE.implicados(f.sel);
  if (sel.tipo === 'lugar') return related.lugares.has(sel.id);
  if (related.claves.has(BE.selTexto(sel))) return true;
  return sel.tipo === 'persona' && (f.people || BE.D.eventos.filter((e) => related.claves.has(`evento:${e.id}`)).flatMap((e) => e.personas || [])).includes(sel.id);
}
/** The graph and «¿Cómo se relacionan dos?» lie over the map: nothing is followed behind them. */
const covered = () => !!(BE.estudio?.vistas.grafo?.abierta() || BE.estudio?.vistas.conexion?.abierta());
/** What is followed now, or null. `away`: the open card is one of its own, not one of its steps. */
function look() {
  if (!BE.D || BE.portada?.abierta || covered()) return null;
  const own = E.sel?.tipo === 'recorrido' ? SOURCES.tour() : BE.lectura.abierta ? SOURCES.reading() : ['viaje', 'parada'].includes(E.sel?.tipo) ? SOURCES.journey() : null;
  if (own) return own.items.length ? own : null;
  const from = !BE.lectura.abierta && E.sel ? BE.historia.from : null;
  const f = from && SOURCES[from.kind](from.id);
  return f?.items.length && belongs(f, E.sel) ? { ...f, at: Math.min((from.stop ?? 0) - 1, f.items.length - 1), away: from.back || 1 } : null;
}
let cached = { key: null };
/** look(), once per view: the frames of a playback ask for it over and over. */
function current() {
  const from = BE.historia.from;
  const key = [BE.selTexto(E.sel), E.sel?.tipo === 'recorrido' && BE.recorridos.pasoDe(E.sel.id), BE.lectura.place, from?.kind, from?.id, from?.stop, from?.back, BE.portada?.abierta, covered()].join('|');
  if (cached.key !== key || cached.D !== BE.D) cached = { key, D: BE.D, f: look() };
  return cached.f;
}

const position = (f, k = f.at) => {
  if (k < 0) return words[f.kind].count({ n: f.total });
  const { n, label, passBy } = f.items[k], v = { n, total: f.total };
  return n == null ? label : passBy ? BE.t('stop.passBy', 'De paso · {n} de {total}', v) : BE.t('follow.position', '{n} de {total}', v);
};

/** Goes to a step. By hand it stops the playback; `auto`: the playback itself, which adds nothing to the history. */
function go(k, auto = false) {
  const f = current();
  if (!f || k < 0 || k >= f.items.length || (k === f.at && !f.away)) return;
  if (!auto) { stop(); BE.escribirHash(); }   // the step the playback has just made is saved before leaving it: Back returns to it
  if (auto) BE.historia.seguir(() => f.go(k, true)); else f.go(k, false);
  BE.programar();
}
/** One step on or back, with the bar, the arrows or a presenter. false when nothing is followed. */
function step(d) {
  const f = current();
  if (f) go(f.at + d);
  return !!f;
}
function stop() {
  clearTimeout(S.timer);
  if (S.timer) { S.timer = 0; S.key = null; BE.programar(); }
}
/** Is the reader still on the step the playback left them on? */
const onStep = (f) => !!f && !f.away && f.kind === S.kind && f.id === S.id && f.at === S.at;
const rest = (f) => (f.kind === 'tour' ? 9000 : BE.reducido() ? 6000 : 4500);
function wait() {
  const f = current();
  Object.assign(S, { kind: f.kind, id: f.id, at: f.at, key: null, timer: setTimeout(() => {
    const next = current();
    if (!onStep(next)) { stop(); return; }   // moved by hand since the last frame: paint() has not seen it yet
    if (next.at >= next.items.length - 1) { stop(); BE.avisar(BE.t('follow.end', 'Has llegado al final.')); return; }
    go(next.at + 1, true);
    wait();
  }, rest(f)) });
  BE.programar();
}
/** Play and pause, with the button or the space bar. Before the first step, or after the last, it goes to the first at
    once; on a step, that one keeps its time to be read. false when nothing is followed. */
function toggle() {
  const f = current();
  if (!f) return false;
  if (S.timer) { stop(); return true; }
  if (f.away) go(Math.max(0, f.at), true); else if (f.at < 0 || f.at === f.items.length - 1) go(0, true);
  wait();
  return true;
}

// ---------------------------------------------------------------------------
// The bar and its list
// ---------------------------------------------------------------------------
const part = (name) => $(`#follow [data-follow="${name}"]`);
const set = (el, attrs) => { for (const [k, v] of Object.entries(attrs)) { if (v == null) el.removeAttribute(k); else if (el.getAttribute(k) !== String(v)) el.setAttribute(k, v); } };
function paint() {
  const f = current(), bar = $('#follow');
  if (S.timer && !onStep(f)) stop();
  const key = f ? [f.kind, f.id, f.at, f.away, f.items.length, S.open, !!S.timer, BE.chunks.loaded.length].join('|') : '';
  if (key === S.key) return;
  const moved = !!S.now && !!f && S.now.id === f.id && S.now.at !== f.at;
  S.key = key; S.now = f;
  if (!f) S.open = false;
  // The time line stops: from here on, playing means going from step to step.
  if (f && (E.play || E.rest)) BE.reproducir(false);
  const focused = document.activeElement, had = bar.contains(focused);
  // The bar comes or goes: the time line and the map have another size.
  if (bar.hidden !== !f) {
    bar.hidden = !f;
    $('#app').classList.toggle('following', !!f);
    BE.sucio.linea = BE.sucio.etiquetas = true;
    BE.programar();
  }
  if (!f) { if (had) $('#reproducir').focus(); return; }
  const w = words[f.kind], n = f.items.length, at = (k) => ({ n: f.items[k].n ?? f.items[k].label, name: f.items[k].name, passBy: f.items[k].passBy });
  for (const [d, word, end] of [[-1, w.before, w.first], [1, w.after, w.last]]) {
    const b = part(d), k = f.at + d, can = k >= 0 && k < n, label = can ? word(at(k)) : end();
    b.disabled = !can;
    set(b, { 'aria-label': label, title: label });
  }
  const name = part('list'), where = position(f);
  name.classList.toggle('follow__name--back', !!f.away);
  name.innerHTML = `<b>${esc(f.away ? w.back() : f.name)}</b><span class="follow__at">${esc(where)}</span>`;
  set(name, { title: f.name, 'aria-label': f.away ? `${w.back()}: ${f.name}, ${where}` : `${f.name}, ${where}. ${w.list()}`,
    'aria-expanded': f.away ? null : S.open, 'aria-controls': f.away ? null : 'follow-list' });
  const play = part('play'), label = S.timer ? BE.t('follow.pause', 'Pausar') : BE.t('follow.play', 'Avanzar solo');
  set(play, { 'aria-label': label, title: label });
  play.classList.toggle('en-marcha', !!S.timer);
  // A thin line fills until the next step: pressing play shows at once that something has begun.
  const line = bar.querySelector('.follow__time');
  line.style.animation = 'none';
  if (S.timer) { void line.offsetWidth; line.style.animation = `follow-time ${rest(f)}ms linear forwards`; }
  if (moved && f.at >= 0) $('#follow-said').textContent = `${where}. ${f.items[f.at].name}`;
  paintList(f);
  if (had && focused.disabled) name.focus({ preventScroll: true });
}
function paintList(f) {
  const list = $('#follow-list');
  list.hidden = !S.open;
  if (!S.open) { list.innerHTML = ''; return; }
  list.setAttribute('aria-label', f.name);
  const focused = list.contains(document.activeElement) ? document.activeElement.dataset.followGo : null;
  list.innerHTML = f.items.map((x, k) => `<li><button type="button" data-follow-go="${k}"${k === f.at ? ' aria-current="step"' : ''}><span class="follow__n">${esc(x.n ?? '·')}</span><span><b>${esc(x.name)}</b>${x.meta ? `<span class="be-row__meta">${esc(x.meta)}</span>` : ''}</span></button></li>`).join('');
  // Every row is new: the keyboard goes on from the one it was on.
  if (focused != null) list.querySelector(`[data-follow-go="${focused}"]`)?.focus({ preventScroll: true });
}
function openList(on, focusBar = false) {
  S.open = on;
  paint();
  if (on) {
    const list = $('#follow-list'), row = list.querySelector('[aria-current]') || list.querySelector('button');
    row.focus({ preventScroll: true });
    list.scrollTop = row.offsetTop - (list.clientHeight - row.offsetHeight) / 2;
  } else if (focusBar) part('list').focus({ preventScroll: true });
}

BE.inicios.push(() => {
  const chevron = (d) => `<svg class="be-i" viewBox="0 0 24 24" aria-hidden="true"><path d="${d < 0 ? 'm15 6-6 6 6 6' : 'm9 6 6 6-6 6'}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const bar = $('#follow');
  bar.setAttribute('aria-label', BE.t('follow.label', 'Lo que sigues'));
  bar.innerHTML = `<button type="button" class="follow__step" data-follow="-1">${chevron(-1)}</button><button type="button" class="follow__name" data-follow="list"></button><button type="button" class="follow__step" data-follow="1">${chevron(1)}</button><button type="button" class="be-play__main" data-follow="play">${$('#reproducir').innerHTML}</button><span class="follow__time" aria-hidden="true"></span><p class="sr-only" id="follow-said" aria-live="polite"></p><ol class="follow__list" id="follow-list" role="list" hidden></ol>`;
  bar.addEventListener('click', (e) => {
    const row = e.target.closest('[data-follow-go]'), b = e.target.closest('[data-follow]');
    if (row) { openList(false, true); go(+row.dataset.followGo); return; }
    if (!b) return;
    if (b.dataset.follow === 'play') toggle();
    else if (b.dataset.follow !== 'list') step(+b.dataset.follow);
    else if (S.now?.away) BE.historia.back(S.now.away);
    else openList(!S.open);
  });
  bar.addEventListener('keydown', (e) => {
    if (e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const rows = [...bar.querySelectorAll('[data-follow-go]')], i = rows.indexOf(document.activeElement);
    const to = i < 0 ? null : { ArrowDown: Math.min(i + 1, rows.length - 1), ArrowUp: Math.max(i - 1, 0), Home: 0, End: rows.length - 1 }[e.key];
    if (to != null) rows[to].focus();
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') step(e.key === 'ArrowRight' ? 1 : -1);
    else return;
    e.preventDefault(); e.stopPropagation();
  });
  document.addEventListener('pointerdown', (e) => { if (S.open && !e.target.closest('#follow')) openList(false); });
  bar.addEventListener('focusout', (e) => { if (S.open && e.relatedTarget && !bar.contains(e.relatedTarget)) openList(false); });
});
BE.pintores.push(paint);
BE.follow = { step, toggle, stop, go, closeList: (inside) => openList(false, inside), get playing() { return !!S.timer; }, get now() { return current(); } };
})();
