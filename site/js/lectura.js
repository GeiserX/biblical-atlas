/* biblical-atlas · modo lectura (pantalla 12, #vista-lectura): cualquier capítulo de cualquier libro con datos, al lado
   del mapa (A-02). Índice de pasajes con título nuestro, el mapa que sigue la lectura con las paradas numeradas,
   capítulos leídos guardados solo en este navegador (A-09), enlaces a jw.org con las notas de estudio (B-18) y los
   vídeos de jw.org que citan el capítulo. El texto bíblico no está aquí: se lee en jw.org.
   Dueño durante el reparto: app-estudio. */
'use strict';
(() => {
const BE = window.BE;
const { E, esc, $, EXTERNO, fechaCorta } = BE;

const CLAVE_LEIDOS = 'biblical-atlas:leidos';
function leidos() { try { return new Set(JSON.parse(localStorage.getItem(CLAVE_LEIDOS) || '[]')); } catch { return new Set(); } }
function marcarLeido(lib, cap, si = true) {
  const s = leidos();
  const k = `${lib.num}-${cap}`;
  if (si) s.add(k); else s.delete(k);
  try { localStorage.setItem(CLAVE_LEIDOS, JSON.stringify([...s])); } catch { /* sin almacenamiento: no se guarda */ }
}

// id: el capítulo abierto, o el primero de los que se leen seguidos; fin: el número del último (el mismo si es uno).
const L = { id: null, fin: 0, pas: -1, sigue: true, play: 0, marcas: [] };
const abierta = () => !!L.id;
/** Los capítulos que se leen: «eze-7» → { libro, cap: 7, fin: 7 }; «eze-7-8» (leer= de la dirección) → fin: 8. null si no
    existen. */
function tramoDeId(v) {
  const m = String(v || '').match(/^(.+-\d+)-(\d+)$/), p = m && BE.pasajeDeId(m[1]);
  if (p) return +m[2] > p.cap && +m[2] <= (p.libro.capitulos || 0) ? { ...p, fin: +m[2] } : null;
  const uno = v ? BE.pasajeDeId(v) : null;
  return uno && { ...uno, fin: uno.cap };
}
const idTramo = () => (L.id && L.fin > BE.pasajeDeId(L.id).cap ? `${L.id}-${L.fin}` : L.id);
/** «Ezequiel 7», «Ezequiel 7-8», o null sin tramo. */
const nombreTramo = (x) => (x ? `${x.libro.nombre} ${x.cap}${x.fin > x.cap ? `-${x.fin}` : ''}` : null);
const capitulosDe = ({ cap, fin }) => Array.from({ length: fin - cap + 1 }, (_, i) => cap + i);
/** Los pasajes de varios capítulos seguidos, en su orden. Un suceso que cuentan dos sale una vez, con sus dos citas. */
function pasajesTramo(x) {
  const por = new Map();
  for (const c of capitulosDe(x)) {
    for (const p of pasajes(x.libro, c)) {
      const y = por.get(p.sel);
      if (!y) por.set(p.sel, { ...p });
      else y.ref = [...new Set([...y.ref.split('; '), ...p.ref.split('; ')])].join('; ');
    }
  }
  return [...por.values()];
}
// Solo reduce los paneles de contexto; no filtra los datos geográficos del mapa.
let foco = false;
function aplicarFoco() {
  document.documentElement.classList.toggle('be-lectura-foco', abierta() && foco);
  requestAnimationFrame(() => BE.mapa?.gl?.resize());
}

/** Versículo en que empieza una cita dentro del capítulo (0 si viene del capítulo anterior). */
function versoInicial(ref, lib, cap) {
  for (const c of BE.citas(ref)) {
    if (c.libro.num !== lib.num || cap < c.cap || cap > c.capFin) continue;
    if (c.cap < cap) return 0;
    const m = c.texto.match(/\d+:(\d+)/);
    return m ? +m[1] : 0;
  }
  return 999;
}
const citaEnCap = (ref, lib, cap) => BE.citas(ref).filter((c) => c.libro.num === lib.num && cap >= c.cap && cap <= c.capFin).map((c) => c.texto).join('; ');

/** Pasajes del capítulo: los sucesos y las paradas que lo citan, en el orden del relato. */
function pasajes(lib, cap) {
  const out = [];
  for (const e of BE.D.eventos || []) {
    const ref = (e.pasajes || []).join('; ');
    const aqui = citaEnCap(ref, lib, cap);
    if (!aqui) continue;
    out.push({ sel: `evento:${e.id}`, ref: aqui, verso: versoInicial(ref, lib, cap), titulo: e.titulo, resumen: e.resumen, lugares: (e.lugares || []).filter((x) => BE.L[x]), personas: (e.personas || []).filter((x) => BE.PERS[x]), fecha: e.fecha, narrativa: e.fecha?.tipo !== 'anclada', orden: e.orden_relato?.orden ?? 0 });
  }
  for (const s of BE.P) {
    const aqui = citaEnCap(s.p.referencia, lib, cap);
    if (!aqui) continue;
    if (versoInicial(s.p.referencia, lib, cap) === 0 && BE.citas(s.p.referencia).some((c) => c.cap < cap && c.capFin >= cap + 1)) continue;   // un tramo que cruza el capítulo entero no es un pasaje de este
    if (s.lugar.area) { out.push(pasajeArea(s, aqui, lib, cap)); continue; }
    out.push({ sel: `parada:${s.key}`, ref: aqui, verso: versoInicial(s.p.referencia, lib, cap), titulo: `${BE.nombreDueno(s.viaje, true)} en ${s.lugar.nombre}`, resumen: s.p.resumen || s.p.nota || '', lugares: [s.lugar.id], personas: [BE.duenoViaje(s.viaje), ...BE.acompanantes(s.viaje, s.p.orden)].filter((x) => x && BE.PERS[x]), fecha: s.p.fecha, narrativa: s.narrativa, orden: s.g + 0.5 });
  }
  // Las demás paradas las cuentan sus sucesos; un área desconocida no tiene suceso, así que va como pasaje propio.
  for (const v of BE.D.viajes) {
    if (BE.duenoViaje(v) === 'pablo' || !(v.paradas || []).some((p) => p.unknown_area)) continue;
    for (const s of BE.paradasDe(v)) {
      const aqui = s.lugar.area && citaEnCap(s.p.referencia, lib, cap);
      if (aqui) out.push(pasajeArea(s, aqui, lib, cap));
    }
  }
  return out.sort((a, b) => a.verso - b.verso || a.orden - b.orden);
}

/** Pasaje de un área que la fuente no sitúa: sin lugares, así que el mapa no se mueve («Lugar no indicado»); el origen va
    antes que lo demás de su versículo y el destino, después. */
function pasajeArea(s, aqui, lib, cap) {
  const llega = s.vecina && s.i < s.vecina.i;
  // «de el campamento» y «a el campamento» se contraen, como en el habla.
  const prep = (llega ? 'de ' : 'a ') + s.lugar.nombre;
  const titulo = prep.replace(/^de el /, 'del ').replace(/^a el /, 'al ');
  return { sel: `parada:${s.key}`, ref: aqui, verso: versoInicial(s.p.referencia, lib, cap), titulo: `${BE.nombreDueno(s.viaje, true)}: ${titulo}, la fuente no dice dónde`,
    vecina: s.vecina?.lugar.id, resumen: s.p.nota || '', lugares: [], personas: [BE.duenoViaje(s.viaje)].filter((x) => BE.PERS[x]), fecha: s.p.fecha, narrativa: true, orden: llega ? -1e9 : 1e9 };
}

function marcasMapa(ps) {
  for (const m of L.marcas) m.remove();
  L.marcas = [];
  const map = BE.mapa.gl, ML = window.maplibregl;
  if (!abierta() || !map || !ML?.Marker) return;
  const por = new Map();
  ps.forEach((p, i) => { const l = p.lugares.find((x) => BE.puntoLugar(BE.L[x])); if (l) { if (!por.has(l)) por.set(l, []); por.get(l).push(i); } });
  for (const [l, is] of por) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `marca-num${is.includes(L.pas) ? ' marca-num--activa' : ''}${is.every((i) => i < L.pas) ? ' marca-num--vista' : ''}`;
    el.textContent = is.length > 3 ? BE.t('{n} pasajes', { n: is.length }) : is.map((i) => i + 1).join('·');
    // El primer lugar del pasaje, el mismo que la ficha y la hoja. Una región se marca en su punto aproximado, y si el
    // primero no tiene ninguno, el pasaje se marca en otro y se dice.
    const sitio = BE.puntoLugar(BE.L[l]), primero = BE.L[ps[is[0]].lugares[0]];
    el.setAttribute('aria-label', [`Pasaje ${is.map((i) => i + 1).join(' y ')}: ${BE.L[l].nombre}`,
      sitio.incierto ? BE.t('sitio aproximado') : '', primero && primero !== BE.L[l] ? BE.t('{lugar} no tiene un punto en el mapa', { lugar: primero.nombre }) : ''].filter(Boolean).join('. '));
    el.title = el.getAttribute('aria-label');
    el.addEventListener('click', (ev) => { ev.stopPropagation(); abrirPasaje(is[0]); });
    L.marcas.push(new ML.Marker({ element: el, anchor: 'bottom', offset: [0, -14] }).setLngLat(sitio.c).addTo(map));
  }
}

/** El resumen de un suceso llega con el detalle de los datos: el pasaje abierto antes se vuelve a pintar con él. */
/** El control de la lectura que tiene el foco, como selector: repintar cambia todos los elementos, y quien usa el teclado
    sigue en el mismo. Una flecha de semana es la de su lado, aunque ya lleve a otra. Sin foco en la lectura, null. */
function controlConFoco(v) {
  const el = document.activeElement;
  if (!el || el === v || !v.contains(el)) return null;
  if (el.dataset.dir) return `[data-week-open][data-dir="${el.dataset.dir}"]`;
  const datos = [...el.attributes].filter((x) => x.name.startsWith('data-'));
  return datos.length ? el.localName + datos.map((x) => `[${x.name}="${CSS.escape(x.value)}"]`).join('') : '.lectura-titulo';
}
const alLlegarDetalle = () => { if (abierta()) pintar(); };
function pintar() {
  aplicarFoco();
  const v = $('#vista-lectura');
  if (!abierta()) { if (!v.hidden) { v.hidden = true; v.innerHTML = ''; } marcasMapa([]); return; }
  const p = tramoDeId(idTramo());
  if (!p) { cerrar(); return; }
  BE.chunks.whenReady(alLlegarDetalle);
  const { libro: lib, cap, fin } = p, caps = capitulosDe(p), nombre = nombreTramo(p);
  const ps = pasajesTramo(p);
  if (L.pas >= ps.length) L.pas = ps.length - 1;
  const lds = leidos();
  const conDatos = BE.capitulosConDatos(lib);
  const leido = caps.every((c) => lds.has(`${lib.num}-${c}`));
  const actual = ps[L.pas];
  const sigCap = fin < (lib.capitulos || fin) ? fin + 1 : null;
  const sigLugares = sigCap ? [...new Set(pasajes(lib, sigCap).flatMap((x) => x.lugares))].map((x) => BE.L[x].nombre) : [];
  const anclada = ps.find((x) => !x.narrativa);
  const conFoco = controlConFoco(v);
  v.hidden = false;
  v.innerHTML = `<header class="vista-cab lectura-cab">
      <div><div class="be-card__eyebrow">Modo lectura</div>
      <label class="lectura-libro"><span class="sr-only">Libro</span><select data-lectura-libro>${(BE.LIBROS || []).filter((l) => l.slug).map((l) => `<option value="${esc(l.slug)}"${l.num === lib.num ? ' selected' : ''}>${esc(l.nombre)}</option>`).join('')}</select></label>
      <h2 class="lectura-titulo" tabindex="-1">${esc(nombre)}</h2></div>
      ${BE.historia?.pareja() || ''}<button type="button" class="be-btn be-btn--sm be-btn--ghost vista-cerrar" data-lectura-cerrar aria-label="Cerrar el modo lectura">Cerrar <span aria-hidden="true">×</span></button>
    </header>
    <div class="lectura-cuerpo">
    ${BE.week?.readingTop(p, ps) ?? ''}
    <nav class="capitulos capitulos--lectura" aria-label="Capítulos de ${esc(lib.nombre)}">${Array.from({ length: lib.capitulos || cap }, (_, i) => i + 1).map((c) => `<button type="button" class="cap${conDatos[c] ? ' cap--datos' : ''}${lds.has(`${lib.num}-${c}`) ? ' cap--leido' : ''}${c >= cap && c <= fin ? ' cap--actual' : ''}" data-lectura-cap="${c}"${c >= cap && c <= fin ? ' aria-current="page"' : ''} aria-label="Capítulo ${c}${lds.has(`${lib.num}-${c}`) ? ', leído' : ''}">${c}</button>`).join('')}</nav>
    ${caps.map((c) => `<a class="be-btn be-btn--primary lectura-wol" href="${BE.urlCapitulo(lib, c)}" ${EXTERNO} data-lectura-wol="${c}">Leer ${esc(lib.nombre)} ${c} en jw.org <span aria-hidden="true">↗</span></a>`).join('\n    ')}
    <p class="be-muted lectura-nota">El texto y las notas de estudio se leen en jw.org. Aquí van el mapa, la fecha y el orden.</p>
    <div class="lectura-controles">
      <label class="interruptor"><input type="checkbox" data-lectura-sigue ${L.sigue ? 'checked' : ''}> El mapa sigue la lectura</label>
      <label class="interruptor"><input type="checkbox" data-lectura-leido ${leido ? 'checked' : ''}> Leído</label>
      <span class="lectura-lapices">${caps.map((c) => BE.notes?.pencilForChapter(lib, c, caps.length > 1) || '').join('')}</span>
    </div>
    <div class="lectura-foco"><label class="interruptor"><input type="checkbox" data-lectura-foco ${foco ? 'checked' : ''}> Solo lectura y mapa</label></div>
    ${foco ? '<p class="be-muted lectura-nota">Los paneles de contexto están ocultos. El mapa conserva los demás lugares y rutas.</p>' : ''}
    ${ps.length ? `<div class="lectura-fecha be-note${anclada ? '' : ' be-note--uncertain'}">${anclada && ps.some((x) => x.narrativa) ? 'Orden cierto; fechas aproximadas salvo donde la fuente las da.' : anclada ? 'Cada pasaje con su fecha según la fuente.' : 'Orden cierto; sin fecha exacta: tiempo narrativo.'}</div>
    <div class="lectura-acciones"><button type="button" class="be-btn be-btn--sm" data-lectura-play>${L.play ? 'Pausar' : 'Seguir en el mapa ▶'}</button>
      <button type="button" class="be-btn be-btn--sm be-btn--ghost" data-lectura-paso="-1" ${L.pas <= 0 ? 'disabled' : ''}>‹ Pasaje anterior</button>
      <button type="button" class="be-btn be-btn--sm be-btn--ghost" data-lectura-paso="1" ${L.pas >= ps.length - 1 ? 'disabled' : ''}>Pasaje siguiente ›</button></div>
    <ol class="indice-pasajes">${ps.map((x, i) => `<li class="pasaje-item${i === L.pas ? ' pasaje-item--abierto' : ''}${i < L.pas ? ' pasaje-item--visto' : ''}">
      <button type="button" class="pasaje-boton" data-lectura-pasaje="${i}" aria-expanded="${i === L.pas}"><span class="pasaje-num">${i + 1}</span><span class="pasaje-texto"><span class="pasaje-ref">${esc(x.ref)}</span><span class="pasaje-tit">${esc(x.titulo)}</span></span>${x.narrativa ? '<span class="be-chrono be-chrono--approx">tiempo narrativo</span>' : `<span class="be-chrono be-chrono--tnm">${esc(x.fecha?.texto || fechaCorta(x.fecha))}</span>`}</button>
      ${i === L.pas ? `<div class="pasaje-detalle">${x.resumen ? `<p>${esc(x.resumen)}</p>` : ''}
        ${x.lugares.length ? `<div class="fila-chips"><span class="be-muted">Lugares</span>${x.lugares.map((l) => `<button type="button" class="be-chip" data-sel="lugar:${esc(l)}">${esc(BE.L[l].nombre)}</button>`).join('')}</div>` : '<p class="be-muted">Lugar no indicado: el mapa se queda en el último lugar cierto.</p>'}
        ${x.personas.length ? `<div class="fila-chips"><span class="be-muted">Personas</span>${x.personas.map((pp) => `<button type="button" class="be-chip" data-sel="persona:${esc(pp)}">${esc(BE.PERS[pp].nombre)}</button>`).join('')}</div>` : ''}
        <div class="fila-chips">${BE.chipsCitas(x.ref)}</div></div>` : ''}</li>`).join('')}</ol>`
    : `<div class="be-card"><div class="be-card__pad"><p class="lectura-sin-fecha"><b>${esc(BE.t(fin > cap ? 'Estos capítulos no cuentan ningún suceso con lugar o fecha.' : BE.SIN_SUCESOS))}</b></p><h3 class="be-card__eyebrow">${esc(BE.t('Sobre el libro de {libro}', { libro: lib.nombre }))}</h3>${BE.hechosLibroHtml(lib)}</div></div>`}
    ${BE.week?.sameYearsHtml(p, ps) ?? ''}
    ${sigCap ? `<button type="button" class="siguiente-cap" data-lectura-cap="${sigCap}" data-lectura-terminar><span class="be-caps">Siguiente capítulo</span><span class="siguiente-cap__tit">${esc(lib.nombre)} ${sigCap}</span>${sigLugares.length ? `<span class="siguiente-cap__lug">${esc(sigLugares.slice(0, 6).join(' · '))}</span>` : ''}</button>` : ''}
    <div class="lectura-extra">${caps.map((c) => { const h = BE.videosPasajeHtml(lib, c); return h && fin > cap ? `<h3 class="be-caps">${esc(lib.nombre)} ${c}</h3>${h}` : h; }).join('')}</div>
    </div>`;
  marcasMapa(ps);
  L.ps = ps;
  if (conFoco) (v.querySelector(`${conFoco}:not([disabled])`) || v.querySelector('.lectura-titulo')).focus({ preventScroll: true });
}

function abrirPasaje(i, { encuadrar } = {}) {
  const ps = L.ps || [];
  const x = ps[i];
  if (!x) return;
  L.pas = i;
  const sel = BE.parseSel(x.sel);
  pintar();
  // Un área que la fuente no sitúa no mueve el mapa si su parada vecina, junto a la que se dibuja, ya se ve; si no, el
  // mapa va a la vecina, nunca a la época.
  const vecina = x.vecina && BE.puntoLugar(BE.L[x.vecina]), gl = BE.mapa.gl;
  const quieto = x.sel.startsWith('parada:') && !x.lugares.length && !!vecina && !!gl?.getBounds().contains(vecina.c);
  if (sel) BE.seleccionar(sel, { mover: true, encuadrar: encuadrar ?? (L.sigue && !quieto) });
  $('#vista-lectura').querySelector('.pasaje-item--abierto')?.scrollIntoView({ block: 'nearest' });
  BE.guardarHash();
}
/** `id`: un capítulo («eze-7») o varios seguidos («eze-7-8»). */
function abrir(id, { pas = -1, desdeHash = false, sel = null } = {}) {
  const p = tramoDeId(id);
  if (!p) return;
  BE.estudio.abrirSolo('lectura');
  L.id = BE.idPasaje(p.libro, p.cap);
  L.fin = p.fin;
  L.pas = pas;
  parar();
  BE.cargarVideosPasajes?.();
  pintar();
  BE.estudio.relleno?.();
  if (!desdeHash) {
    if (L.pas < 0) BE.seleccionar(sel || selTramo(p), { mover: true, encuadrar: L.sigue });
    BE.guardarHash();
  } else {
    // Desde un enlace sin fecha ni selección: el cursor y el mapa van al capítulo, como al abrirlo a mano.
    BE.estudio.trasEnlace?.(() => {
      if (!abierta() || BE.E.sel) return;
      if (L.pas >= 0 && L.ps?.[L.pas]) abrirPasaje(L.pas);
      else BE.seleccionar(selTramo(p), { mover: true, encuadrar: L.sigue });
    });
  }
}
/** El capítulo que queda elegido al abrir un tramo: el primero que cuenta algo con fecha o, si ninguno, el primero. */
function selTramo(x) {
  const sels = capitulosDe(x).map((c) => ({ tipo: 'pasaje', id: BE.idPasaje(x.libro, c) }));
  return sels.find((s) => BE.momentoDe(s) != null) || sels[0];
}
/** Abre varios capítulos seguidos como una sola lectura: un índice, una casilla «Leído» y un enlace a jw.org por capítulo.
    `libro` es un libro de BE.LIBROS o cualquiera de sus formas escritas («eze», «Ezequiel»); la dirección queda en
    leer=eze-7-8. Devuelve si la abrió: false si el libro no tiene esos capítulos. */
function abrirTramo(libro, c1, c2 = c1) {
  const lib = typeof libro === 'string' ? BE.libro(libro) || BE.libroPorSlug(libro) : libro;
  if (!lib || !(c2 >= c1)) return false;
  const id = `${BE.idPasaje(lib, c1)}${c2 > c1 ? `-${c2}` : ''}`;
  if (!tramoDeId(id)) return false;
  abrir(id);
  return true;
}
/** Capítulo en que abre un libro elegido entero: el que se está leyendo de ese libro, o el de la última lectura que
    recuerda «Seguir donde lo dejaste» (biblical-atlas:ultima) si era de ese libro; si no, el 1. */
function capituloDeLibro(lib) {
  const de = (id) => { const p = tramoDeId(id); return p && p.libro.num === lib.num ? p.cap : null; };
  let ultima = null;
  try { ultima = new URLSearchParams(String(JSON.parse(localStorage.getItem('biblical-atlas:ultima') || 'null')?.hash || '').replace(/^#/, '')).get('leer'); } catch { /* sin almacenamiento */ }
  return de(L.id) || de(ultima) || 1;
}
/** Un libro o un capítulo elegidos en la búsqueda abren el modo lectura, con el mapa al lado. Un libro queda elegido
    él mismo, con su ficha y su fecha (Romanos, c. 56 e.c.), y la lectura abre en su capítulo. Con `tramo` (el que da la
    búsqueda, de passage-link.js) abre todos sus capítulos y, si nombra versículos, el pasaje que los cuenta. Devuelve si
    la abrió. */
function leerSel(sel, tramo = null) {
  if (tramo) {
    if (!abrirTramo(tramo.book, tramo.c1, tramo.c2)) return false;
    const i = tramo.verses ? pasajeDeVersos(tramo) : -1;
    if (i >= 0) abrirPasaje(i);
    return true;
  }
  const lib = sel?.tipo === 'libro' && BE.libroPorSlug(sel.id);
  const id = lib ? BE.idPasaje(lib, capituloDeLibro(lib)) : sel?.tipo === 'pasaje' ? sel.id : null;
  if (!id || !BE.pasajeDeId(id)) return false;
  abrir(id, { sel: lib ? sel : null });
  return true;
}
/** El primer pasaje del índice que cuenta los versículos de un tramo, o -1. Un versículo que abre un capítulo de una sola
    pieza (Filemón 1) es el capítulo entero. */
function pasajeDeVersos(r) {
  if (r.book.capitulos === 1 && r.v1 === 1 && r.v2 === 1) return -1;
  const { parseRefs, overlaps } = BE.pasajeEnlace;
  return (L.ps || []).findIndex((x) => parseRefs(x.ref).some((s) => overlaps(s, r)));
}
function cerrar(silencioso) {
  if (!abierta()) return;
  L.id = null; L.fin = 0; L.pas = -1; parar();
  pintar();
  BE.estudio.relleno?.();
  // Con la lectura abierta la ficha del capítulo es más corta (tipos/pasaje.js): al cerrarla vuelve entera.
  if (E.sel?.tipo === 'pasaje') { BE.pintarPanel(true); BE.programar(); }
  if (!silencioso) BE.guardarHash();
}
function parar() { clearTimeout(L.play); L.play = 0; }
function reproducir() {
  if (L.play) { parar(); pintar(); return; }
  const paso = () => {
    const sig = L.pas + 1;
    if (sig >= (L.ps || []).length) { parar(); pintar(); return; }
    abrirPasaje(sig);
    L.play = setTimeout(paso, BE.reducido?.() ? 6000 : 4500);
    pintar();
  };
  L.play = setTimeout(paso, 10);
  pintar();
}
function mover(d) {
  if (!abierta()) return false;
  const i = Math.max(0, Math.min((L.ps || []).length - 1, L.pas + d));
  if (i === L.pas) return false;
  abrirPasaje(i);
  return true;
}

function marcarTramo(si) { const x = tramoDeId(idTramo()); for (const c of capitulosDe(x)) marcarLeido(x.libro, c, si); }

function iniciar() {
  const v = $('#vista-lectura');
  v.addEventListener('click', (e) => {
    const t = e.target;
    if (t.closest('[data-lectura-cerrar]')) { cerrar(); return; }
    const cap = t.closest('[data-lectura-cap]');
    if (cap) {
      if (cap.hasAttribute('data-lectura-terminar')) marcarTramo(true);
      const p = BE.pasajeDeId(L.id);
      abrir(BE.idPasaje(p.libro, +cap.dataset.lecturaCap));
      return;
    }
    const pa = t.closest('[data-lectura-pasaje]');
    if (pa) { parar(); const i = +pa.dataset.lecturaPasaje; if (i === L.pas) { L.pas = -1; pintar(); BE.guardarHash(); } else abrirPasaje(i); return; }
    const d = t.closest('[data-lectura-paso]');
    if (d) { parar(); mover(+d.dataset.lecturaPaso); return; }
    if (t.closest('[data-lectura-play]')) { reproducir(); return; }
    const wol = t.closest('[data-lectura-wol]');
    if (wol) { marcarLeido(BE.pasajeDeId(L.id).libro, +wol.dataset.lecturaWol); setTimeout(pintar, 50); }
  });
  v.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-lectura-foco]')) { foco = t.checked; pintar(); BE.guardarHash(); BE.escribirHash(); return; }
    if (t.matches('[data-lectura-sigue]')) { L.sigue = t.checked; return; }
    if (t.matches('[data-lectura-leido]')) { marcarTramo(t.checked); pintar(); if (BE.E.sel?.tipo === 'libro') BE.pintarPanel(true); return; }
    if (t.matches('[data-lectura-libro]')) { const l = BE.libroPorSlug(t.value); if (l) abrir(BE.idPasaje(l, 1)); }
  });
  // «Modo lectura» desde cualquier ficha (pasaje, libro) o desde un número de capítulo.
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-leer]');
    if (b && !b.closest('#vista-lectura')) { e.preventDefault(); abrir(b.dataset.leer); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && abierta() && v.contains(document.activeElement)) { e.stopImmediatePropagation(); cerrar(); }
  }, true);
  // El mapa llega después que la lectura abierta desde la portada o desde un enlace: se ponen las marcas cuando esté.
  BE.mapa.conMapa(() => { if (abierta()) marcasMapa(L.ps || []); });
}
BE.inicios.push(iniciar);
BE.estudio = BE.estudio || { vistas: {} };
BE.estudio.vistas.lectura = { abierta, cerrar };

BE.parametros.push(
  { nombre: 'leer', historia: true, escribir: idTramo,
    leer(v) { if (tramoDeId(v)) { if (v !== idTramo()) abrir(v, { desdeHash: true }); } else if (abierta()) cerrar(true); } },
  { nombre: 'foco', escribir: () => (abierta() && foco ? '1' : null),
    leer(v) { foco = v === '1'; if (abierta()) pintar(); else aplicarFoco(); } },
  { nombre: 'pas', escribir: () => (abierta() && L.pas >= 0 ? String(L.pas + 1) : null),
    leer(v) { if (abierta()) { const n = (+v || 0) - 1; if (n !== L.pas) { L.pas = n; pintar(); } } } },
);

BE.lectura = { abrir, abrirTramo, tramoDeId, nombreTramo, cerrar, mover, pasajes, leerSel,
  /** Personas que aparecen en los pasajes del capítulo abierto y, si es una carta, su escritor. */
  personas: () => {
    const s = new Set((L.ps || []).flatMap((x) => x.personas || []));
    const lib = L.id && BE.pasajeDeId(L.id)?.libro?.nombre;
    if (lib) {
      const c = (BE.D.cartas || []).find((x) => x.libro === lib);
      if (c?.escritor) s.add(c.escritor);
    }
    return s;
  },
  /** ¿Se está leyendo este capítulo? */
  abarca: (lib, cap) => { const x = tramoDeId(idTramo()); return !!x && x.libro.num === lib.num && cap >= x.cap && cap <= x.fin; },
  repintar: () => { if (abierta()) pintar(); }, get abierta() { return abierta(); } };
Object.assign(BE, { leidos, marcarLeido });
})();
