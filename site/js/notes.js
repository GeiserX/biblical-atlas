/* biblical-atlas · private notes (proposal 14 of the ideas on the graph and relations). A pencil on every card and on
   every chapter of the reading opens a small editor for a note about that entity or chapter; «Mis notas» in the Estudio
   menu lists them, opens the entity of each, exports them to a JSON file and imports them back.
   Notes live only in this browser's localStorage. They never go into the address bar, the shared link, a request or
   the console: nothing here registers a BE.parametros entry, calls fetch or logs.
   Keys are stable across data changes: «<type>:<id>» for an entity (the same text as a shared link's sel), and the wol.jw.org
   book number for Bible text: «chapter:44:16», and «span:44:16:4-9» for a verse range (kept for the reading by spans).
   Nothing written is ever lost by this module: text is never cut once typed, entries it does not understand are written
   back untouched, an unreadable store is kept aside under its own date, and a clash (an import, or another tab) keeps
   both versions until the person chooses. */
'use strict';
(() => {
const BE = window.BE;
const { esc } = BE;

const STORAGE_KEY = 'biblical-atlas:notes';
const EXPORTED_KEY = 'biblical-atlas:notes:exported';   // when the last export started to download
const CHANGED_KEY = 'biblical-atlas:notes:changed';     // when a note was last written or imported
const UNREADABLE_PREFIX = 'biblical-atlas:notes:unreadable';
const REMIND_MS = 30 * 24 * 60 * 60 * 1000;
const t = (key, es, vars) => (BE.t ? BE.t(key, es, vars) : es);
let persistAsked = false;
const FORMAT = 'biblical-atlas-notes';
const FORMATS = [FORMAT, 'biblical-earth-notes'];   // nombre-fijo: files and stores written before keep importing
const VERSION = 1;
const MAX_TEXT = 10000;   // what the note box lets a person type; text already stored or imported is never cut
const LIMIT_MSG = 'Has llegado al máximo de 10 000 caracteres.';
const NARROW = '(max-width: 760px)';

// Spanish names of the kinds of card. A type this list does not know still gets its notes, labelled «Ficha». A Map, so a
// key such as «constructor:x» from a hand-made file finds nothing instead of a function of Object.prototype.
const KIND_LABEL = new Map(Object.entries({
  persona: 'Persona', lugar: 'Lugar', evento: 'Suceso', carta: 'Carta', viaje: 'Viaje', parada: 'Parada', periodo: 'Periodo',
  hallazgo: 'Hallazgo', libro: 'Libro', recorrido: 'Recorrido', pasaje: 'Capítulo', chapter: 'Capítulo', span: 'Versículos',
}));
const kindLabel = (kind) => KIND_LABEL.get(kind) || 'Ficha';

// ---------------------------------------------------------------------------
// Keys
// ---------------------------------------------------------------------------
const chapterKey = (book, chapter) => `chapter:${book}:${chapter}`;
/** Key of a verse range inside one chapter. For the reading by spans (proposal 13): notes already open and list them. */
const spanKey = (book, chapter, from, to = from) => `span:${book}:${chapter}:${from}-${to}`;
/** Key of what a selection shows. A chapter card («pasaje») shares its note with the same chapter in the reading. */
function keyForSel(sel) {
  if (!sel) return null;
  if (sel.tipo === 'pasaje') {
    const p = BE.pasajeDeId?.(sel.id);
    return p ? chapterKey(p.libro.num, p.cap) : null;
  }
  return `${sel.tipo}:${sel.id}`;
}
/** Any «<type>:<id>» is a key: a type this version does not know (a digit, a hyphen, a capital) is still read and kept. */
function parseKey(key) {
  const s = String(key);
  let m = s.match(/^chapter:(\d+):(\d+)$/);
  if (m) return { kind: 'chapter', book: +m[1], chapter: +m[2] };
  m = s.match(/^span:(\d+):(\d+):(\d+)-(\d+)$/);
  if (m) return { kind: 'span', book: +m[1], chapter: +m[2], from: +m[3], to: +m[4] };
  m = s.match(/^([^:\s]+):(\S.*)$/);
  if (m) return { kind: m[1], id: m[2] };
  return null;
}
const validKey = (key) => typeof key === 'string' && !!parseKey(key);
/** «pasaje:hch-16» (a hand-made file, or a shared link's sel pasted in one) is the note of its chapter, «chapter:44:16». */
function normalKey(key) {
  const k = parseKey(key);
  return (k?.kind === 'pasaje' && keyForSel({ tipo: 'pasaje', id: k.id })) || key;
}

/** What a key points at today: { kind, title, open, reading }. title and open are null when the data no longer has it:
    the note stays, with the name it had when it was written. */
function target(key) {
  const k = parseKey(key);
  if (!k) return { kind: 'Ficha', title: null, open: null, reading: false };
  if (k.kind === 'chapter' || k.kind === 'span') {
    const lib = (BE.LIBROS || []).find((l) => l.num === k.book);
    const id = lib && BE.idPasaje?.(lib, k.chapter);
    const ok = !!(id && BE.pasajeDeId?.(id));
    const verses = k.kind === 'span' ? `:${k.from}${k.to !== k.from ? `-${k.to}` : ''}` : '';
    return { kind: kindLabel(k.kind), title: ok ? `${lib.nombre} ${k.chapter}${verses}` : null, open: ok ? () => BE.lectura.abrir(id) : null, reading: true };
  }
  let sel = null;
  try { sel = BE.parseSel(key); } catch { sel = null; }
  const passBy = sel?.tipo === 'parada' && BE.buscaParada?.(sel.id)?.p.pass_by;   // a place the journey only passes is no stop
  return { kind: passBy ? BE.t('stop.passByType', 'De paso') : kindLabel(k.kind), card: passBy ? 'ficha' : '', title: sel ? BE.nombreSel(sel) : null, open: sel ? () => BE.seleccionar(sel) : null, reading: false };
}

// ---------------------------------------------------------------------------
// Storage: { format, version, notes: { key: { text, label, created, updated } } }
// ---------------------------------------------------------------------------
let blocked = '';       // a message when the stored notes must not be written
let blockedRaw = null;  // the stored text that must not be written over: offered as a download in «Mis notas»
let kept = {};          // entries of the store this version cannot read: written back untouched on every save
let lastWriteError = '';
let cachedRaw;          // last raw localStorage string parsed, so animation-frame painters never re-parse unchanged data
let cachedState = null;
const LARGE_IMPORT_BYTES = 10 * 1024 * 1024;
const MAX_IMPORT_BYTES = 50 * 1024 * 1024;   // sanity cap against absurd files; real storage capacity decides on write()

const isDeletion = (n) => !!n && typeof n === 'object' && typeof n.deleted === 'string' && !('text' in n);
/** Reads the notes of a parsed store or export file. Entries it cannot read are counted and returned apart, untouched. */
function readEntries(entries) {
  const notes = {}, rest = {};
  let skipped = 0;
  for (const [key, n] of Object.entries(entries)) {
    const text = typeof n?.text === 'string' ? n.text : '';
    // The date of a deleted note (remove) is no note: it stays in the store and is not counted.
    if (isDeletion(n)) { rest[key] = n; continue; }
    if (!validKey(key) || !text.trim()) { skipped++; rest[key] = n; continue; }
    const date = (x) => (typeof x === 'string' && !Number.isNaN(Date.parse(x)) ? new Date(x).toISOString() : null);
    const updated = date(n.updated) || date(n.created) || new Date(0).toISOString();
    notes[key] = { text, label: typeof n.label === 'string' ? n.label.slice(0, 200) : '', created: date(n.created) || updated, updated };
  }
  return { notes, rest, skipped };
}
/** Checks a parsed store or export file. Returns { notes, rest, skipped }, or { error } with a message for the reader
    (plus the notes it could read, when they come from a newer version of the site). */
function validate(obj) {
  const shaped = !!obj?.notes && typeof obj.notes === 'object' && !Array.isArray(obj.notes);
  if (!obj || typeof obj !== 'object' || !FORMATS.includes(obj.format)) return { error: 'Este fichero no son notas de biblical-atlas.' };
  // The version goes first: a newer one may keep its notes in another shape, and that is not a broken store.
  if (Number.isInteger(obj.version) && obj.version > VERSION) return { ...readEntries(shaped ? obj.notes : {}), error: 'Estas notas vienen de una versión más nueva del sitio: recarga la página y vuelve a probar.', newer: true };
  if (!shaped || !Number.isInteger(obj.version) || obj.version < 1) return { error: 'Este fichero no son notas de biblical-atlas.' };
  // Older versions would be migrated here, one step at a time, before reading them. Version 1 is the first.
  return readEntries(obj.notes);
}
/** Keeps a copy under a key of its own (claveLibre, in migrar-claves.js). False when it could not be kept. */
function setAside(raw) {
  try { localStorage.setItem(window.claveLibre(`${UNREADABLE_PREFIX}:`, Date.now()), raw); return true; } catch { return false; }
}
function read() {
  let raw = null;
  try { raw = localStorage.getItem(STORAGE_KEY); } catch {
    cachedRaw = undefined; cachedState = null;
    blocked = t('notes.storageBlocked', 'Este navegador no deja guardar notas aquí. Para usarlas, activa el almacenamiento local o sal del modo privado.');
    blockedRaw = null; kept = {};
    return {};
  }
  if (cachedState && raw === cachedRaw && !(cachedState.retryAt <= Date.now())) {
    blocked = cachedState.blocked;
    blockedRaw = cachedState.blockedRaw;
    kept = cachedState.kept;
    return { ...cachedState.notes };
  }
  blocked = ''; blockedRaw = null; kept = {};
  if (raw == null) {
    cachedRaw = null;
    cachedState = { notes: {}, blocked: '', blockedRaw: null, kept: {} };
    return {};
  }
  let obj;
  try { obj = JSON.parse(raw); } catch { obj = null; }
  const v = validate(obj);
  if (v.newer) {
    // Shown as they are, read only: this version never writes over what a newer one saved.
    blocked = 'Tus notas se guardaron con una versión más nueva del sitio: recarga la página. Aquí se ven, pero no se cambian, para no perderlas.';
    blockedRaw = raw;
    cachedRaw = raw;
    cachedState = { notes: { ...v.notes }, blocked, blockedRaw, kept: {} };
    return v.notes;
  }
  if (v.error) {
    // Unreadable: a copy goes aside under its own date (never over an older copy), and only then does the store start
    // again empty. With no room for the copy, nothing is written until the person takes the notes away.
    if (!setAside(raw)) {
      blocked = 'No se pudieron leer tus notas guardadas ni apartar una copia en este navegador. No se cambian, para no perderlas: descárgalas desde «Mis notas».';
      blockedRaw = raw;
      cachedRaw = raw;
      // Not for ever: with room again, the next read keeps the copy. Two seconds, so painting does not try at every frame.
      cachedState = { notes: {}, blocked, blockedRaw, kept: {}, retryAt: Date.now() + 2000 };
      return {};
    }
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* the copy is already safe */ }
    cachedRaw = null;
    cachedState = { notes: {}, blocked: '', blockedRaw: null, kept: {} };
    return {};
  }
  kept = v.rest;
  cachedRaw = raw;
  cachedState = { notes: { ...v.notes }, blocked: '', blockedRaw: null, kept };
  return v.notes;
}
/** Writes the notes read by the read() just before, with the entries it could not read put back as they were. */
function write(notes) {
  lastWriteError = '';
  if (blocked) return false;
  // A note written again takes the place of the date of its deletion.
  kept = Object.fromEntries(Object.entries(kept).filter(([k]) => !Object.prototype.hasOwnProperty.call(notes, k)));
  const out = { ...kept, ...notes };
  try {
    if (Object.keys(out).length) {
      const payload = JSON.stringify({ format: FORMAT, version: VERSION, notes: out });
      localStorage.setItem(STORAGE_KEY, payload);
      cachedRaw = payload;
      cachedState = { notes: { ...notes }, blocked: '', blockedRaw: null, kept };
    } else {
      localStorage.removeItem(STORAGE_KEY);
      cachedRaw = null;
      cachedState = { notes: {}, blocked: '', blockedRaw: null, kept };
    }
    return true;
  } catch (err) {
    cachedRaw = undefined;
    cachedState = null;
    lastWriteError = err?.name === 'QuotaExceededError' ? 'quota' : 'other';
    return false;
  }
}
const all = () => read();
const get = (key) => (key ? read()[key] || null : null);
/** Saves the note of key and returns it, or null when it could not be saved. Empty text is not a note: nothing changes. */
function put(key, text, label) {
  const notes = read();
  if (blocked || !String(text).trim()) return null;
  const now = new Date().toISOString();
  notes[key] = { text: String(text), label: label || notes[key]?.label || '', created: notes[key]?.created || now, updated: now };
  if (!write(notes)) return null;
  changed();
  return notes[key];
}
/** Undoes the deletion `gone` (from remove): 'restored'. If the note was written or deleted again since then, what is there
    does not change and the deleted text goes aside, to be downloaded: 'later'. '' when nothing could be saved. */
function restoreNote(key, { mark, ...note }) {
  const notes = read();
  if (blocked || !note.text) return '';
  if (notes[key] || kept[key]?.deleted !== mark) return setAside(JSON.stringify({ format: FORMAT, version: VERSION, notes: { [key]: note } })) ? 'later' : '';
  notes[key] = { ...note, updated: new Date().toISOString() };
  if (!write(notes)) return '';
  changed();
  return 'restored';
}
/** After notes were written or imported: the backup is behind, and the browser is asked once to keep the storage. */
function changed() {
  try { localStorage.setItem(CHANGED_KEY, new Date().toISOString()); } catch { /* no room: the notes are safe */ }
  if (persistAsked) return;
  persistAsked = true;
  try { navigator.storage?.persist?.().catch?.(() => {}); } catch { /* not supported */ }
}
/** Deletes the note of key and returns it as it was, with the mark of this deletion, or null when it could not be saved. The
    mark, its date, takes the place of the note, so that the note does not come back from the store of the old prefix
    (migrar-claves.js) and an undo knows its own deletion. One single write, shorter than the note: it fits in a full storage.
    If another tab had already deleted it, nothing is written and only the mark of that deletion comes back. */
function remove(key) {
  const notes = read();
  if (blocked) return null;
  if (!notes[key]) return { mark: kept[key]?.deleted };
  const gone = { ...notes[key], mark: new Date().toISOString() };
  delete notes[key];
  kept = { ...kept, [key]: { deleted: gone.mark } };
  return write(notes) ? gone : null;
}
const laterDeletion = () => t('notes.laterDeletion', 'Esta nota cambió después: este borrado ya no se puede deshacer. El texto borrado está en una copia que puedes descargar en «Mis notas».');
/** The copies of unreadable stores kept aside: [{ key, when }], oldest first. The date is the start of the name; older copies have nothing after it. */
function unreadableCopies() {
  const out = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(UNREADABLE_PREFIX)) out.push({ key: k, when: k.slice(UNREADABLE_PREFIX.length + 1).slice(0, 24) });
    }
  } catch { /* no storage: no copies */ }
  return out.sort((a, b) => a.key.localeCompare(b.key));
}

// ---------------------------------------------------------------------------
// The pencil
// ---------------------------------------------------------------------------
// An icon with its name for screen readers and a tooltip, so it takes little more room than «Cerrar ficha» took alone. A
// note is marked by a dot (a shape, not a colour) and by its name, «Tu nota».
const PENCIL = '<svg class="be-i be-i--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16Z M13.5 6.5l4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
/** `mark`: a short visible text beside the icon, for when two pencils stand together (the chapters of one reading). */
function pencilHtml(key, label, mark = '') {
  if (!key) return '';
  const has = !!get(key);
  const what = has ? `Ver o cambiar tu nota sobre ${label}` : `Escribir una nota sobre ${label}`;
  const word = has ? t('notes.yourNote', 'Tu nota') : t('notes.note', 'Nota');
  return `<button type="button" class="be-btn be-btn--sm be-btn--ghost note-pencil${has ? ' note-pencil--has' : ''}" data-note-key="${esc(key)}" data-note-label="${esc(label)}"${mark ? ` data-note-mark="${esc(mark)}"` : ''} aria-haspopup="dialog" aria-label="${esc(what)}" title="${esc(what)}. Solo se guarda en este navegador.">${PENCIL}<span class="note-pencil__label">${esc(word)}</span>${mark ? `<span class="note-pencil__mark">${esc(mark)}</span>` : ''}</button>`;
}
/** The pencil of what a card shows (the cards call it through BE.cerrarHtml, in ficha.js). */
function pencilForSel(sel) {
  const key = keyForSel(sel);
  if (!key) return '';
  return pencilHtml(key, target(key).title || BE.nombreSel(sel));
}
/** The pencil of a chapter (the reading calls it for each chapter it shows; with several, each says its number). */
const pencilForChapter = (lib, chapter, several = false) => pencilHtml(chapterKey(lib.num, chapter), `${lib.nombre} ${chapter}`, several ? String(chapter) : '');
/** Short single-line excerpt for the card strip. */
function excerpt(text, max = 90) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}
/** Shows the first words of the note (and a link to «Mis notas») on the open card, plus a sign on a stop card when its place has a note.
    Reuses the existing strip when its content has not changed, so cursor moves never drop focus from the preview. */
function paintCardNote() {
  const cuerpo = document.getElementById('panel-cuerpo');
  if (!cuerpo) return;
  const existing = cuerpo.querySelector(':scope > .note-card-strip');
  const sel = BE.E?.sel;
  if (!sel || cuerpo.hasAttribute('aria-busy')) { existing?.remove(); return; }
  const rows = [];
  const key = keyForSel(sel);
  const own = key ? get(key) : null;
  if (own) {
    rows.push({
      key,
      label: target(key).title || BE.nombreSel(sel),
      tag: '',
      text: own.text,
    });
  }
  if (sel.tipo === 'parada') {
    const stop = BE.buscaParada?.(sel.id);
    const placeId = stop && !stop.lugar?.area ? stop.lugar?.id : null;
    const placeNote = placeId ? get(`lugar:${placeId}`) : null;
    if (placeNote) {
      rows.push({
        key: `lugar:${placeId}`,
        label: stop.lugar.nombre,
        tag: t('notes.placeNote', 'Nota en {place}', { place: stop.lugar.nombre }),
        text: placeNote.text,
      });
    }
  }
  if (!rows.length) { existing?.remove(); return; }
  const sig = rows.map((r) => `${r.key}\0${r.tag}\0${r.text}`).join('\n');
  if (existing && existing.dataset.noteSig === sig) return;
  existing?.remove();
  const strip = document.createElement('div');
  strip.className = 'note-card-strip';
  strip.dataset.noteSig = sig;
  strip.innerHTML = `<div class="note-card-rows">${rows.map((r) => {
    const ex = excerpt(r.text);
    const aria = r.tag ? `${r.tag}: ${ex}` : `${t('notes.yourNote', 'Tu nota')}: ${ex}`;
    return `<button type="button" class="note-card-preview" data-note-key="${esc(r.key)}" data-note-label="${esc(r.label)}" aria-label="${esc(aria)}">${r.tag ? `<span class="note-card-tag">${esc(r.tag)}:</span> ` : ''}<span class="note-card-excerpt">${esc(ex)}</span></button>`;
  }).join('')}</div><button type="button" class="be-btn be-btn--sm be-btn--ghost note-card-all" data-notes-open-list>${esc(t('notes.myNotes', 'Mis notas'))}</button>`;
  const tools = cuerpo.querySelector(':scope > .card-tools');
  if (tools) tools.insertAdjacentElement('afterend', strip);
  else cuerpo.prepend(strip);
}
/** After a save the pencils already on screen change without repainting the card (that would lose its scroll). */
function refreshPencils(key) {
  for (const b of document.querySelectorAll('.note-pencil[data-note-key]')) {
    if (key != null && b.dataset.noteKey !== key) continue;
    const tmp = document.createElement('div');
    tmp.innerHTML = pencilHtml(b.dataset.noteKey, b.dataset.noteLabel, b.dataset.noteMark);
    const nb = tmp.firstElementChild;
    b.className = nb.className;
    b.setAttribute('aria-label', nb.getAttribute('aria-label'));
    b.title = nb.title;
    b.innerHTML = nb.innerHTML;
  }
  paintCardNote();
}

// ---------------------------------------------------------------------------
// Focus
// ---------------------------------------------------------------------------
/** The focus is lost when it sits on the body, on something removed or hidden, or inside a dialog that has closed. */
const lost = (a) => !a || a === document.body || !a.isConnected || !!a.closest('dialog:not([open])') || !(a.checkVisibility?.() ?? true);
/** The visible pencil of key; for Bible text the one in the reading first. */
function pencilOf(key) {
  const reading = target(key).reading;
  const bs = [...document.querySelectorAll(`.note-pencil[data-note-key="${CSS.escape(key)}"]`)].filter((b) => !lost(b));
  return (reading && bs.find((b) => b.closest('#vista-lectura'))) || bs.find((b) => b.closest('#panel-cuerpo')) || bs[0] || null;
}
/** Puts the focus on the pencil of key now and over the next frames: the card and the reading are painted on the next
    frame, and a repaint drops the focus. It never takes the focus from something the person has moved to. When no pencil
    shows up, the focus goes to the card. */
function focusPencilSoon(key, force) {
  const t0 = performance.now();
  let n = 0;
  const step = () => {
    const a = document.activeElement, want = pencilOf(key);
    const onOther = a?.classList?.contains('note-pencil') && a.dataset.noteKey === key && want && a !== want;
    const last = n >= 3 && performance.now() - t0 > 700;   // frames can be slow while the map draws: count time too
    if (want && ((force && n === 0) || lost(a) || onOther)) want.focus();
    else if (!want && last && lost(a)) document.getElementById('panel-cuerpo')?.focus();
    n++;
    if (!last) requestAnimationFrame(step);
  };
  step();
}

// ---------------------------------------------------------------------------
// Editor: one <dialog> for every note
// ---------------------------------------------------------------------------
// base: the «updated» of the note when the editor loaded it, to see a save made meanwhile in another tab. dirty: typed
// since the last save. deleted: snapshot of a note deleted in this open dialog, kept for «Deshacer» until close.
const ED = { key: null, label: '', timer: 0, base: null, dirty: false, failed: false, warned: false, fromList: false, deleted: null };
function dialog(id, cls, html) {
  let d = document.getElementById(id);
  if (d) return d;
  d = document.createElement('dialog');
  d.id = id; d.className = cls;
  d.innerHTML = html;
  // Keys typed in a dialog are for the dialog: the site's own shortcuts (listened in the bubble phase) never see them,
  // so Escape closes the dialog without clearing the selection underneath and the arrows do not move the cursor of time.
  // The presentation mode listens in the capture phase and leaves open dialogs alone itself (recorridos.js).
  d.addEventListener('keydown', (e) => e.stopPropagation());
  document.body.appendChild(d);
  return d;
}
function editor() {
  const d = dialog('note-editor', 'note-dialog note-editor', `<form method="dialog" class="note-form">
      <h2 class="note-title" id="note-editor-title"></h2>
      <p class="note-privacy">${esc(t('notes.editorPrivacy', 'Solo se guarda en este navegador.'))}</p>
      <label class="sr-only" for="note-text">Texto de la nota</label>
      <textarea id="note-text" class="note-text" rows="7" maxlength="${MAX_TEXT}" autocomplete="off"></textarea>
      <div class="note-undo" data-note-undo-box hidden><span>${esc(t('notes.deleted', 'Nota borrada.'))}</span><button type="button" class="be-btn be-btn--sm" data-note-undo>${esc(t('notes.undo', 'Deshacer'))}</button></div>
      <p class="note-status" id="note-status" role="status"></p>
      <div class="note-actions">
        <button type="button" class="be-btn be-btn--ghost note-delete" data-note-delete>${esc(t('notes.delete', 'Borrar la nota'))}</button>
        <span class="be-spacer"></span>
        <button type="button" class="be-btn" data-note-copy hidden>Copiar el texto</button>
        <button type="submit" class="be-btn be-btn--primary" value="done">Listo</button>
      </div>
    </form>`);
  d.setAttribute('aria-labelledby', 'note-editor-title');
  if (!d.dataset.ready) {
    d.dataset.ready = '1';
    const text = d.querySelector('#note-text');
    text.addEventListener('input', () => {
      ED.dirty = true;
      clearTimeout(ED.timer); ED.timer = setTimeout(flush, 400);
      if (text.value.length >= MAX_TEXT) status(LIMIT_MSG);
    });
    // Deleting removes the note and leaves «Deshacer» in its place until the window closes (no question, no clock).
    d.querySelector('[data-note-delete]').addEventListener('click', () => {
      const hasDraft = !!text.value.trim();
      if (ED.dirty && hasDraft) flush();
      if (blocked || (hasDraft && (ED.failed || ED.dirty))) return;   // if a non-empty draft could not be saved, stop deletion and keep the draft
      clearTimeout(ED.timer); ED.dirty = false; ED.failed = false; ED.warned = false;
      d.querySelector('[data-note-copy]').hidden = true;
      const gone = remove(ED.key);
      if (!gone) { status(blocked || 'No se pudo borrar: este navegador no deja guardar aquí.'); return; }
      const now = new Date().toISOString();
      ED.deleted = { text: text.value, label: ED.label, created: now, updated: now, ...gone };   // the text of the box, if another tab had already deleted the note
      if (ED.fromList) IMP.message = '';
      text.value = '';
      text.hidden = true;
      d.querySelector('[data-note-delete]').hidden = true;
      d.querySelector('[data-note-undo-box]').hidden = false;
      status('');
      refreshPencils(ED.key);
      d.querySelector('[data-note-undo]').focus();
    });
    d.querySelector('[data-note-undo]').addEventListener('click', () => {
      if (!ED.deleted || !ED.key) return;
      const done = restoreNote(ED.key, ED.deleted);
      if (!done) { status(blocked || 'No se pudo recuperar: este navegador no deja guardar aquí.'); return; }
      openEditor(ED.key, ED.label);   // what is stored now
      if (ED.fromList) IMP.message = '';
      refreshPencils(ED.key);
      status(done === 'later' ? laterDeletion() : t('notes.restored', 'Nota recuperada.'));
    });
    d.querySelector('[data-note-copy]').addEventListener('click', copyText);
    // «Listo» and Escape save at once: the close event comes later, and a reload could arrive before it. When the save
    // failed, the first «Listo» keeps the editor open, so the text can be copied before it is gone.
    const holdIfFailed = (e) => {
      flush();
      if (ED.failed && !ED.warned) {
        e.preventDefault();
        ED.warned = true;
        status('No se pudo guardar tu nota. Cópiala con «Copiar el texto» antes de cerrar; si pulsas «Listo» otra vez, se cierra sin guardarla.');
        d.querySelector('[data-note-copy]').focus();
      }
    };
    d.querySelector('form').addEventListener('submit', holdIfFailed);
    d.addEventListener('cancel', holdIfFailed);
    d.addEventListener('close', () => {
      flush();
      const key = ED.key;
      if (ED.deleted) d.querySelector('#note-text').value = '';
      ED.key = null;
      ED.deleted = null;
      const listD = document.getElementById('notes-list');
      if (ED.fromList && listD?.open) {
        // Opened from «Mis notas»: the list is repainted and the focus goes back to the same note in it.
        paintList();
        (listD.querySelector(`[data-notes-edit="${CSS.escape(key)}"]`) || listD.querySelector('[data-notes-close]')).focus();
        return;
      }
      // The browser gives the focus back to the pencil that opened the editor; when the card is repainted (now, or on
      // the next frame, after back or forward) it goes to the new pencil, or to the card.
      focusPencilSoon(key, false);
    });
  }
  return d;
}
/** Writes a message in the status line. The same message is not written again, so a screen reader hears it once. */
function status(msg, force) {
  const s = document.getElementById('note-status');
  if (s && (force || s.textContent !== msg)) s.textContent = msg;
}
/** The title and «Borrar la nota» follow whether the note exists: the button shows once the first save creates it. */
function chrome() {
  const d = document.getElementById('note-editor');
  if (!d || !ED.key) return;
  const n = get(ED.key);
  d.querySelector('#note-editor-title').textContent = `${n ? 'Tu nota' : 'Nota'} sobre ${ED.label}`;
  d.querySelector('[data-note-delete]').hidden = !n || !!blocked || !!ED.deleted;
}
async function copyText() {
  const text = document.getElementById('note-text');
  try { await navigator.clipboard.writeText(text.value); status('Texto copiado. Pégalo en otro sitio para no perderlo.'); } catch {
    text.select();
    status('Texto seleccionado: cópialo con Ctrl+C (o Cmd+C) y pégalo en otro sitio.');
  }
}
function flush() {
  clearTimeout(ED.timer); ED.timer = 0;
  if (!ED.key || !ED.dirty || ED.deleted) return;
  const box = document.getElementById('note-text');
  let text = box.value;
  const cur = get(ED.key);   // also tells whether the store may be written (blocked)
  if (blocked) { status(blocked); return; }
  if (!text.trim()) {
    ED.dirty = false; ED.failed = false; ED.warned = false;
    const ed = document.getElementById('note-editor');
    if (ed) ed.querySelector('[data-note-copy]').hidden = true;
    if (cur) status('La nota está vacía: se conserva la anterior. Para borrarla, pulsa «Borrar la nota».');
    else status('');
    return;
  }
  let msg = '';
  if (cur && cur.updated !== ED.base && cur.text !== text) {
    // Saved meanwhile in another tab: both versions stay, joined, and the person is told. The caret does not move.
    const caret = box.selectionStart;
    text = `${text}\n\n[Versión de otra pestaña, ${fmtWhen(cur.updated)}]\n${cur.text}`;
    box.value = text;
    box.setSelectionRange(caret, caret);
    msg = 'Esta nota cambió en otra pestaña: se han juntado las dos versiones. Revisa el texto.';
  }
  if (cur?.text === text) {
    ED.base = cur.updated; ED.dirty = false; ED.failed = false; ED.warned = false;
    const ed = document.getElementById('note-editor');
    if (ed) ed.querySelector('[data-note-copy]').hidden = true;
    status('');
    return;
  }
  const saved = put(ED.key, text, ED.label);
  const d = document.getElementById('note-editor');
  if (saved) {
    ED.base = saved.updated; ED.dirty = false; ED.failed = false; ED.warned = false;
    if (ED.fromList) IMP.message = '';
    d.querySelector('[data-note-copy]').hidden = true;
    const ok = t('notes.saved', 'Guardada ✓');
    status(msg || (text.length >= MAX_TEXT ? `${ok} ${LIMIT_MSG}` : ok));
  } else {
    ED.failed = !blocked;
    d.querySelector('[data-note-copy]').hidden = !ED.failed;
    status(blocked || (lastWriteError === 'quota' ? 'No cabe en este navegador: copia el texto para no perderlo.' : 'No se pudo guardar: este navegador no deja guardar aquí. Copia el texto para no perderlo.'));
  }
  refreshPencils(ED.key);
  chrome();
}
function openEditor(key, label) {
  const d = editor();
  if (d.open) flush();
  ED.key = key; ED.label = label || target(key).title || '';
  ED.fromList = !!document.getElementById('notes-list')?.open;
  ED.dirty = false; ED.failed = false; ED.warned = false; ED.deleted = null;
  const n = get(key);
  ED.base = n?.updated ?? null;
  const text = d.querySelector('#note-text');
  text.value = n?.text || '';
  text.hidden = false;
  text.readOnly = !!blocked;
  d.querySelector('[data-note-undo-box]').hidden = true;
  d.querySelector('[data-note-copy]').hidden = true;
  chrome();
  status(blocked, true);
  if (!d.open) d.showModal();
  text.focus();
  text.setSelectionRange(text.value.length, text.value.length);
}

// ---------------------------------------------------------------------------
// «Mis notas»: the list, export and import
// ---------------------------------------------------------------------------
const IMP = { pending: null, message: '', returnTo: null, opening: false };
const LIST_UNDO = new Map();
let undoSeq = 0;
function list() {
  const d = dialog('notes-list', 'note-dialog notes-list', `<header class="notes-head">
      <h2 class="note-title" id="notes-list-title">Mis notas</h2>
      <button type="button" class="be-btn be-btn--sm be-btn--ghost" data-notes-close>Cerrar <span aria-hidden="true">×</span></button>
    </header>
    <p class="note-privacy">Se guardan solo en este navegador y no van en ningún enlace. Para llevarlas a otro, expórtalas a un fichero e impórtalo allí. ${esc(t('notes.storageNotice', 'Algunos navegadores, como Safari, borran los datos locales tras una semana sin entrar: exporta tus notas de vez en cuando.'))}</p>
    <div class="notes-reminder"></div>
    <div class="notes-tools">
      <button type="button" class="be-btn be-btn--sm" data-notes-export>Exportar a un fichero</button>
      <button type="button" class="be-btn be-btn--sm" data-notes-import>Importar un fichero</button>
      <input type="file" accept=".json,application/json" data-notes-file hidden>
    </div>
    <p class="notes-message" role="status"></p>
    <div class="notes-body"></div>`);
  d.setAttribute('aria-labelledby', 'notes-list-title');
  if (!d.dataset.ready) {
    d.dataset.ready = '1';
    const file = d.querySelector('[data-notes-file]');
    const importButton = () => d.querySelector('[data-notes-import]');
    d.addEventListener('click', (e) => {
      const el = e.target;
      if (el.closest('[data-notes-close]')) { d.close(); focusBack(); return; }
      if (el.closest('[data-notes-export]')) { exportNotes(); return; }
      if (el.closest('[data-notes-import]')) { file.value = ''; file.click(); return; }
      if (el.closest('[data-notes-apply]')) { applyImport(); if (!IMP.pending) importButton().focus(); return; }
      if (el.closest('[data-notes-cancel]')) { IMP.pending = null; IMP.message = 'Importación cancelada: no ha cambiado nada.'; paintList(); importButton().focus(); return; }
      const raw = el.closest('[data-notes-raw]');
      if (raw) { downloadRaw(raw.dataset.notesRaw); return; }
      const open = el.closest('[data-notes-open]');
      if (open) {
        const key = open.dataset.notesOpen, tg = target(key);
        IMP.opening = true;
        d.close();
        // On a phone a study view covers the card: it closes, and a folded sheet opens, so what opened can be seen.
        if (!tg.reading && matchMedia(NARROW).matches) {
          BE.estudio?.abrirSolo?.();
          if (BE.E?.hojaPlegada) document.getElementById('hoja-asa')?.click();
        }
        tg.open?.();
        focusPencilSoon(key, true);   // the card or the chapter it opened shows the pencil of this same note
        return;
      }
      const del = el.closest('[data-notes-delete]');
      if (del) {
        const key = del.dataset.notesDelete;
        const gone = remove(key);
        if (!gone) { IMP.message = blocked || 'No se pudo borrar: este navegador no deja guardar aquí.'; paintList(); return; }
        const id = String(++undoSeq);
        if (gone.text) LIST_UNDO.set(id, { id, key, note: gone, title: target(key).title || gone.label || key });   // not if another tab had already deleted it
        IMP.message = '';
        paintList();
        refreshPencils(key);
        d.querySelector(`[data-notes-undo="${CSS.escape(id)}"]`)?.focus();
        return;
      }
      const undo = el.closest('[data-notes-undo]');
      if (undo) {
        const id = undo.dataset.notesUndo;
        const entry = LIST_UNDO.get(id);
        if (!entry) return;
        const done = restoreNote(entry.key, entry.note);
        if (!done) { IMP.message = blocked || 'No se pudo recuperar la nota.'; paintList(); return; }
        LIST_UNDO.delete(id);
        IMP.message = done === 'later' ? laterDeletion() : '';
        paintList();
        refreshPencils(entry.key);
        (d.querySelector(`[data-notes-edit="${CSS.escape(entry.key)}"]`) || d.querySelector('[data-notes-close]'))?.focus();
        return;
      }
      const edit = el.closest('[data-notes-edit]');
      if (edit) openEditor(edit.dataset.notesEdit, edit.dataset.notesLabel);
    });
    file.addEventListener('change', async () => {
      const f = file.files?.[0];
      if (!f) return;
      if (f.size > MAX_IMPORT_BYTES) {
        IMP.pending = null;
        IMP.message = t('notes.fileTooLarge', 'El fichero es demasiado grande para guardarlo en este navegador. No ha cambiado nada.');
        paintList();
        return;
      }
      if (f.size > LARGE_IMPORT_BYTES) {
        const msgEl = d.querySelector('.notes-message');
        if (msgEl) msgEl.textContent = t('notes.importReading', 'Leyendo el fichero…');
        await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
      }
      let text = '';
      try { text = await f.text(); } catch { text = ''; }
      planImport(text);
    });
    d.addEventListener('close', () => {
      IMP.pending = null; IMP.message = ''; LIST_UNDO.clear();
      if (IMP.opening) { IMP.opening = false; return; }
      focusBack();
    });
  }
  return d;
}
/** The menu entry that opened «Mis notas» is hidden by now: the focus goes back to what opened it, or to «Estudio». */
function focusBack() {
  if (!lost(document.activeElement)) return;
  const back = IMP.returnTo && !lost(IMP.returnTo) ? IMP.returnTo : document.getElementById('estudio-boton');
  back?.focus();
}
const fmtWhen = (iso) => { try { return new Intl.DateTimeFormat(BE.idioma?.current || 'es', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)); } catch { return ''; } };
function itemHtml(key, n) {
  const tg = target(key);
  const title = tg.title || n.label || key;
  return `<li class="notes-item">
    <div class="notes-item-head"><span class="note-kind">${esc(tg.kind)}</span><b class="notes-item-title">${esc(title)}</b><span class="be-muted notes-when">${esc(fmtWhen(n.updated))}</span></div>
    <p class="notes-item-text">${esc(n.text)}</p>
    ${tg.open ? '' : '<p class="be-muted notes-gone">Ya no está en los datos del sitio; la nota se conserva.</p>'}
    <div class="notes-item-actions">
      ${tg.open ? `<button type="button" class="be-btn be-btn--sm" data-notes-open="${esc(key)}" aria-label="${esc(`Abrir ${tg.card || tg.kind.toLowerCase()}: ${title}`)}">Abrir ${esc(tg.card || tg.kind.toLowerCase())}</button>` : ''}
      <button type="button" class="be-btn be-btn--sm be-btn--ghost" data-notes-edit="${esc(key)}" data-notes-label="${esc(title)}" aria-label="${esc(`Editar la nota sobre ${title}`)}">Editar</button>
      ${blocked ? '' : `<button type="button" class="be-btn be-btn--sm be-btn--ghost note-delete" data-notes-delete="${esc(key)}" aria-label="${esc(`Borrar la nota sobre ${title}`)}">${esc(t('notes.deleteShort', 'Borrar'))}</button>`}
    </div></li>`;
}
function undoItemHtml(id, entry) {
  return `<li class="notes-item notes-item--deleted"><div class="notes-item-undo"><span>${esc(t('notes.deletedNamed', 'Nota sobre {title} borrada.', { title: entry.title }))}</span><button type="button" class="be-btn be-btn--sm" data-notes-undo="${esc(id)}" data-notes-undo-key="${esc(entry.key)}">${esc(t('notes.undo', 'Deshacer'))}</button></div></li>`;
}
function clashesHtml(p) {
  const n = p.clashes.length;
  return `<section class="notes-clashes" aria-labelledby="notes-clash-title">
    <h3 class="notes-clash-title" id="notes-clash-title">${n === 1 ? 'Una nota del fichero choca' : `${n} notas del fichero chocan`} con las de este navegador</h3>
    <p>Elige qué hacer con cada una. Hasta que pulses «Aplicar», no cambia nada.${p.added.length === 1 ? ' Además hay una nota nueva, que se añadirá.' : p.added.length ? ` Además hay ${p.added.length} notas nuevas, que se añadirán.` : ''}</p>
    ${p.clashes.map((c, i) => {
      const tg = target(c.key);
      const title = tg.title || c.local.label || c.incoming.label || c.key;
      const localNewer = Date.parse(c.local.updated) >= Date.parse(c.incoming.updated);
      const chosen = p.choices?.get(c.key) || (localNewer ? 'local' : 'file');
      const opt = (v, txt, on) => `<label class="notes-choice"><input type="radio" name="notes-clash-${i}" value="${v}"${on ? ' checked' : ''}> ${txt}</label>`;
      // Deleted in another tab while the reader chose: its text is still here to be joined, or to stay deleted.
      const here = c.deleted ? t('notes.clashDeleted', 'Borrada en otra pestaña') : 'En este navegador';
      return `<fieldset class="note-clash" data-clash="${i}"><legend>${esc(title)} <span class="be-muted">(${esc(tg.kind)})</span></legend>
        <div class="clash-versions">
          <div class="clash-version"><b>${esc(here)}</b> <span class="be-muted">${esc(fmtWhen(c.local.updated))}${localNewer ? ' · la más reciente' : ''}</span><p>${esc(c.local.text)}</p></div>
          <div class="clash-version"><b>En el fichero</b> <span class="be-muted">${esc(fmtWhen(c.incoming.updated))}${localNewer ? '' : ' · la más reciente'}</span><p>${esc(c.incoming.text)}</p></div>
        </div>
        ${opt('local', c.deleted ? esc(t('notes.clashKeepDeleted', 'Dejarla borrada')) : 'Quedarme con la de este navegador', chosen === 'local')}
        ${opt('file', 'Usar la del fichero', chosen === 'file')}
        ${opt('both', 'Juntar las dos en una', chosen === 'both')}
      </fieldset>`;
    }).join('')}
    <div class="notes-tools"><button type="button" class="be-btn be-btn--sm be-btn--primary" data-notes-apply>Aplicar la importación</button><button type="button" class="be-btn be-btn--sm be-btn--ghost" data-notes-cancel>Cancelar</button></div>
  </section>`;
}
function isReadableBackup(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return false;
    const obj = JSON.parse(raw);
    return !validate(obj).error;
  } catch { return false; }
}
function unreadableHtml() {
  const copies = unreadableCopies();
  if (!copies.length) return '';
  const allOlder = copies.every((c) => isReadableBackup(c.key));
  const lead = allOlder
    ? (copies.length === 1 ? t('notes.setAsideOne', 'Se apartó otra versión de algunas notas.') : t('notes.setAsideMany', 'Se apartaron {n} copias con otras versiones de algunas notas.', { n: copies.length }))
    : (copies.length === 1 ? t('notes.unreadableOne', 'Unas notas guardadas antes no se pudieron leer.') : t('notes.unreadableMany', '{n} copias de notas guardadas antes no se pudieron leer.', { n: copies.length }));
  const tail = allOlder
    ? (copies.length === 1 ? t('notes.setAsideTailOne', 'Descárgala si quieres conservarla.') : t('notes.setAsideTailMany', 'Descárgalas si quieres conservarlas.'))
    : t('notes.unreadableTail', 'Se apartaron sin tocarlas: descárgalas para no perderlas.');
  return `<div class="notes-unreadable">
    <p>${esc(lead)} ${esc(tail)} ${esc(t('notes.exportWithoutCopies', 'El fichero que exportas no incluye las copias.'))}</p>
    <div class="notes-tools">${copies.map((c) => `<button type="button" class="be-btn be-btn--sm" data-notes-raw="${esc(c.key)}">${esc(fmtWhen(c.when) ? t('notes.downloadCopyOf', 'Descargar la copia del {fecha}', { fecha: fmtWhen(c.when) }) : t('notes.downloadCopy', 'Descargar la copia'))}</button>`).join('')}</div>
  </div>`;
}
function storedTime(key) {
  try {
    const raw = localStorage.getItem(key);
    const ms = raw ? Date.parse(raw) : NaN;
    return Number.isNaN(ms) ? null : ms;
  } catch { return null; }
}
function exportReminderHtml(notes) {
  if (!Object.keys(notes).length) return '';
  const exp = storedTime(EXPORTED_KEY);
  if (!exp) return `<p class="be-muted note-reminder">${esc(t('notes.exportReminderNever', 'Aún no has exportado tus notas: guárdalas en un fichero para no perderlas.'))}</p>`;
  if (storedTime(CHANGED_KEY) > exp && (Date.now() - exp) >= REMIND_MS) {
    return `<p class="be-muted note-reminder">${esc(t('notes.exportReminderStale', 'Has cambiado notas desde tu última copia de hace más de 30 días: conviene exportarlas.'))}</p>`;
  }
  return '';
}
function paintList() {
  const d = list();
  const notes = all();
  const rows = [];
  for (const [k, n] of Object.entries(notes)) rows.push({ updated: String(n.updated), html: itemHtml(k, n) });
  // Keep every pending undo row visible, even if another tab or an import wrote a replacement for the same key.
  for (const [id, entry] of LIST_UNDO.entries()) {
    rows.push({ updated: String(notes[entry.key]?.updated || entry.note.updated), html: undoItemHtml(id, entry) });
  }
  rows.sort((a, b) => b.updated.localeCompare(a.updated));
  const keys = Object.keys(notes);
  d.querySelector('[data-notes-export]').disabled = !keys.length && !blockedRaw;
  d.querySelector('[data-notes-import]').disabled = !!blocked;
  d.querySelector('.notes-reminder').innerHTML = IMP.pending ? '' : exportReminderHtml(notes);
  d.querySelector('.notes-message').textContent = IMP.message || blocked;
  d.querySelector('.notes-body').innerHTML = IMP.pending ? clashesHtml(IMP.pending)
    : unreadableHtml() + (rows.length ? `<ul class="notes-items" aria-label="${keys.length} ${keys.length === 1 ? 'nota' : 'notas'}">${rows.map((r) => r.html).join('')}</ul>`
      : (blocked || blockedRaw) ? '' : '<p class="be-muted notes-empty">Todavía no tienes notas. Pulsa el lápiz de cualquier ficha o capítulo para escribir una.</p>');
}
function openList() {
  IMP.pending = null; IMP.message = ''; LIST_UNDO.clear();
  const d = list();
  if (!d.open) IMP.returnTo = document.activeElement;
  paintList();
  if (!d.open) d.showModal();
  d.querySelector('[data-notes-close]').focus();
}

/** Starts a download. False when it did not start; whether the file was saved in the end, a page cannot know. */
function download(name, text) {
  const a = document.createElement('a');
  try { a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); } catch { return false; }
  a.download = name;
  document.body.appendChild(a);
  const started = a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return started;
}
const notStarted = () => t('notes.downloadFailed', 'La descarga no ha empezado: tus notas siguen solo en este navegador. Vuelve a probar.');
function exportNotes() {
  const notes = all();
  const day = new Date().toISOString().slice(0, 10);
  const name = `biblical-atlas-notas-${day}.json`;
  if (blockedRaw) {
    // Notes this version cannot write (a newer version, or unreadable with no room for a copy) go out exactly as stored.
    IMP.message = download(name, blockedRaw)
      ? t('notes.rawStarted', 'Ha empezado la descarga de tus notas tal cual, en el fichero {name}. Comprueba que se ha guardado.', { name }) : notStarted();
    paintList();
    return;
  }
  if (!Object.keys(notes).length) return;
  const started = download(name, JSON.stringify({ format: FORMAT, version: VERSION, exported: new Date().toISOString(), notes: { ...Object.fromEntries(Object.entries(kept).filter(([, n]) => !isDeletion(n))), ...notes } }, null, 2) + '\n');
  if (started) { try { localStorage.setItem(EXPORTED_KEY, new Date().toISOString()); } catch { /* the reminder stays */ } }
  const n = Object.keys(notes).length;
  IMP.message = !started ? notStarted()
    : n === 1 ? t('notes.exportStartedOne', 'Ha empezado la descarga de 1 nota en el fichero {name}. Comprueba que se ha guardado.', { name })
      : t('notes.exportStartedMany', 'Ha empezado la descarga de {n} notas en el fichero {name}. Comprueba que se ha guardado.', { n, name });
  paintList();
}
function downloadRaw(key) {
  let raw = null;
  try { raw = localStorage.getItem(key); } catch { raw = null; }
  if (raw == null) return;
  const name = `biblical-atlas-notas-sin-leer-${(key.slice(UNREADABLE_PREFIX.length + 1) || 'copia').slice(0, 10)}.json`;
  IMP.message = download(name, raw)
    ? t('notes.copyStarted', 'Ha empezado la descarga de la copia en el fichero {name}. Comprueba que se ha guardado.', { name }) : notStarted();
  paintList();
}
function formatNames(keys, byKey) {
  const names = keys.map((k) => target(k).title || byKey[k]?.label || k);
  if (names.length <= 3) return names.join(', ');
  return `${names.slice(0, 3).join(', ')} y ${names.length - 3} más`;
}
/** Reads an export file. A file that is not notes changes nothing and says why; clashes wait for the person to choose. */
function planImport(text) {
  if (text.length > MAX_IMPORT_BYTES) {
    IMP.pending = null;
    IMP.message = t('notes.fileTooLarge', 'El fichero es demasiado grande para guardarlo en este navegador. No ha cambiado nada.');
    paintList();
    return;
  }
  let obj = null;
  try { obj = JSON.parse(text); } catch { obj = null; }
  const v = obj == null ? { error: 'No se pudo leer el fichero: no es un fichero de notas.' } : validate(obj);
  if (v.error) { IMP.pending = null; IMP.message = `${v.error} No ha cambiado nada.`; paintList(); return; }
  // A chapter written as «pasaje:<id>» joins the note of that chapter; two notes of one chapter in the file are joined.
  const incoming = {};
  for (const [key0, n] of Object.entries(v.notes)) {
    const key = normalKey(key0);
    incoming[key] = incoming[key] ? { ...incoming[key], text: `${incoming[key].text}\n\n${n.text}` } : n;
  }
  const local = all();
  const p = { added: [], same: 0, sameKeys: [], clashes: [], skipped: v.skipped, incoming };
  for (const [key, n] of Object.entries(incoming)) {
    const l = local[key];
    if (!l) p.added.push([key, n]);
    else if (l.text === n.text) { p.same++; p.sameKeys.push(key); }
    else p.clashes.push({ key, local: l, incoming: n });
  }
  if (!p.added.length && !p.clashes.length) {
    IMP.pending = null;
    const keys = Object.keys(incoming);
    IMP.message = keys.length
      ? `Todas las notas del fichero ya estaban aquí (${formatNames(keys, incoming)}): no ha cambiado nada.`
      : 'El fichero no tiene notas: no ha cambiado nada.';
    paintList();
    return;
  }
  IMP.pending = p;
  if (p.clashes.length) { IMP.message = ''; paintList(); list().querySelector('.notes-clashes input:checked')?.focus(); return; }
  applyImport();
}
function applyImport() {
  const p = IMP.pending;
  if (!p) return;
  const notes = all();
  const d = list();
  const prevChoices = new Map();
  p.clashes.forEach((c, i) => {
    const v = d.querySelector(`input[name="notes-clash-${i}"]:checked`)?.value;
    if (v) prevChoices.set(c.key, v);
  });
  // Re-check every affected key against the live store: if another tab wrote a "new" key or changed a clashing key
  // while the dialog waited, never overwrite it silently — turn it into a fresh conflict to review.
  let changedMeanwhile = false;
  const nextAdded = [];
  const nextClashes = [];
  let skippedLocal = 0;
  for (const c of p.clashes) {
    const cur = notes[c.key];
    if (!cur) {
      const choice = prevChoices.get(c.key);
      if (choice === 'local') { skippedLocal++; continue; }
      // «Both» with a note that is no longer here: the reader sees that it was deleted and chooses again.
      if (!c.deleted) changedMeanwhile = true;
      if (choice === 'both') nextClashes.push({ ...c, deleted: true });
      else nextAdded.push([c.key, c.incoming]);
    } else if (c.deleted || cur.text !== c.local.text || cur.updated !== c.local.updated) {
      changedMeanwhile = true;
      if (cur.text === c.incoming.text) { p.same++; (p.sameKeys || (p.sameKeys = [])).push(c.key); }
      else nextClashes.push({ key: c.key, local: cur, incoming: c.incoming });
    } else {
      nextClashes.push(c);
    }
  }
  for (const [key, n] of p.added) {
    const cur = notes[key];
    if (!cur) nextAdded.push([key, n]);
    else if (cur.text === n.text) { p.same++; (p.sameKeys || (p.sameKeys = [])).push(key); }
    else { changedMeanwhile = true; nextClashes.push({ key, local: cur, incoming: n }); }
  }
  if (changedMeanwhile) {
    if (nextClashes.length) {
      IMP.pending = { ...p, added: nextAdded, clashes: nextClashes, choices: prevChoices };
      IMP.message = t('notes.importChangedMeanwhile', 'Alguna nota cambió en otra pestaña mientras elegías: revisa los conflictos antes de aplicar.');
      paintList();
      list().querySelector('.notes-clashes input:checked')?.focus();
      return;
    }
    if (!nextAdded.length) {
      IMP.pending = null;
      const keys = p.sameKeys || [];
      IMP.message = keys.length
        ? `Todas las notas del fichero ya estaban aquí (${formatNames(keys, p.incoming || notes)}): no ha cambiado nada.`
        : 'Todas las notas del fichero ya estaban aquí: no ha cambiado nada.';
      paintList();
      return;
    }
  }
  p.added = nextAdded;
  p.clashes = nextClashes;
  if (!p.added.length && !p.clashes.length && !p.same && skippedLocal) {
    IMP.pending = null;
    IMP.message = 'No ha cambiado nada.';
    paintList();
    return;
  }
  const counts = { file: 0, local: skippedLocal, both: 0 };
  const touched = [];
  for (const [key, n] of p.added) { notes[key] = n; touched.push(key); }
  p.clashes.forEach((c) => {
    const choice = prevChoices.get(c.key) || (Date.parse(c.local.updated) >= Date.parse(c.incoming.updated) ? 'local' : 'file');
    counts[choice]++;
    touched.push(c.key);
    if (choice === 'file') notes[c.key] = c.incoming;
    else if (choice === 'both') {
      // Both texts whole: stored text is never cut, however long the two together are.
      notes[c.key] = { ...c.local, text: `${c.local.text}\n\n[Del fichero, ${fmtWhen(c.incoming.updated)}]\n${c.incoming.text}`, updated: new Date().toISOString() };
    }
  });
  IMP.pending = null;
  if (!write(notes)) {
    IMP.message = blocked || (lastWriteError === 'quota'
      ? t('notes.fileTooLarge', 'El fichero es demasiado grande para guardarlo en este navegador. No ha cambiado nada.')
      : 'No se pudo guardar: este navegador no deja guardar aquí. No ha cambiado nada.');
    paintList();
    return;
  }
  if (p.added.length || counts.file || counts.both) {
    changed();
  }
  const parts = [];
  if (p.added.length) parts.push(`${p.added.length} ${p.added.length === 1 ? 'nota nueva' : 'notas nuevas'}`);
  if (p.same) parts.push(`${p.same} ${p.same === 1 ? 'ya estaba igual' : 'ya estaban iguales'}`);
  if (counts.file) parts.push(`${counts.file} con la versión del fichero`);
  if (counts.local) parts.push(`${counts.local} con la de este navegador`);
  if (counts.both) parts.push(`${counts.both} con las dos juntas`);
  if (p.skipped) parts.push(`${p.skipped} sin texto o sin ficha que se han dejado fuera`);
  const allKeys = [...touched, ...(p.sameKeys || [])];
  const suffix = allKeys.length ? ` (${formatNames(allKeys, p.incoming || notes)})` : '';
  IMP.message = `Importación hecha: ${parts.join(', ')}${suffix}.`;
  paintList();
  refreshPencils(null);
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
function start() {
  read();   // puts an unreadable store aside before anything is written
  window.addEventListener('pagehide', flush);   // what was typed in the last 400 ms, if the page goes away
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-notes-open-list]')) {
      e.preventDefault();
      openList();
      return;
    }
    const b = e.target.closest('.note-pencil[data-note-key], .note-card-preview[data-note-key]');
    if (!b) return;
    e.preventDefault();
    openEditor(b.dataset.noteKey, b.dataset.noteLabel);
  });
  // Another tab saved notes: the pencils follow, and an editor with nothing typed yet shows the new text.
  window.addEventListener('storage', (e) => {
    const paintOpenList = () => { if (document.getElementById('notes-list')?.open && !IMP.pending) paintList(); };
    if (e.key?.startsWith(UNREADABLE_PREFIX)) paintOpenList();   // a copy set aside there can be downloaded here
    if (e.key !== STORAGE_KEY && e.key !== null) return;
    refreshPencils(null);
    const d = document.getElementById('note-editor');
    if (d?.open && ED.key && !ED.dirty && !ED.deleted) {
      const n = get(ED.key);
      d.querySelector('#note-text').value = n?.text || '';
      ED.base = n?.updated ?? null;
      chrome();
    }
    paintOpenList();
  });
  // Back and forward change the card underneath: the editor saves and closes instead of staying over another card.
  const closeEditor = () => {
    const d = document.getElementById('note-editor');
    if (!d?.open) return;
    flush();
    if (ED.failed) return; // la nota sin guardar sigue en pantalla para copiarla
    d.close();
  };
  window.addEventListener('popstate', closeEditor);
  window.addEventListener('hashchange', closeEditor);
}
BE.inicios.push(start);
BE.pintores?.push(paintCardNote);

BE.notes = { chapterKey, spanKey, keyForSel, parseKey, target, pencilForSel, pencilForChapter, pencilHtml, openEditor, openList, get, all };
})();
