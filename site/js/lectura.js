/* biblical-atlas · «El capítulo en el mapa» (pantalla 12, #vista-lectura): cualquier capítulo de cualquier libro con datos, al lado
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
  try { localStorage.setItem(CLAVE_LEIDOS, JSON.stringify([...s])); return true; } catch { return false; }   // sin almacenamiento: no se guarda
}

// id: el capítulo abierto, o el primero de los que se leen seguidos; fin: el número del último (el mismo si es uno).
// choosing: la caja de «Hechos 27 ▾» (libro y capítulos) está abierta; ask: el libro de la pregunta «¿Qué capítulo?», sin
// ningún capítulo abierto. before: { sel, t }, la ficha que había al abrir la lectura, a la que vuelve «Cerrar»; own: lo
// último que eligió la propia lectura.
const L = { id: null, fin: 0, pas: -1, marcas: [], choosing: false, ask: null, before: null, own: null };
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
// Solo reduce los paneles de contexto; no filtra los datos geográficos del mapa. La elección se guarda para la próxima lectura.
const FOCUS_KEY = 'biblical-atlas:pref:lectura-foco';
const keptFocus = () => { try { return localStorage.getItem(FOCUS_KEY) === '1'; } catch { return false; } };
let foco = keptFocus();
function setFocus(on) { if (on && BE.presenting()) BE.recorridos.presentar(false); foco = on; try { localStorage.setItem(FOCUS_KEY, on ? '1' : '0'); } catch { /* sin almacenamiento */ } }
function aplicarFoco() {
  document.documentElement.classList.toggle('be-lectura-foco', abierta() && foco);
  requestAnimationFrame(() => BE.mapa?.gl?.resize());
}

/** A presentation begins: «Solo lectura y mapa» ends, and the choice kept for the next reading does not change. */
function leaveOnlyReading() {
  if (!foco) return;
  foco = false;
  if (abierta()) pintar(); else aplicarFoco();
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
    out.push({ sel: `parada:${s.key}`, ref: aqui, verso: versoInicial(s.p.referencia, lib, cap), titulo: s.p.pass_by ? BE.t('stop.personPasses', '{person} pasa junto a {place}', { person: BE.nombreDueno(s.viaje, true), place: s.lugar.nombre }) : `${BE.nombreDueno(s.viaje, true)} en ${s.lugar.nombre}`, resumen: s.p.resumen || s.p.nota || '', lugares: [s.lugar.id], personas: [BE.duenoViaje(s.viaje), ...BE.acompanantes(s.viaje, s.p.orden)].filter((x) => x && BE.PERS[x]), fecha: s.p.fecha, narrativa: s.narrativa, orden: s.g + 0.5 });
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

// A known region has a label position, even when its shape has no single coordinate.
const passagePoint = (place) => place && !BE.sinSitio(place) && BE.puntoLugar(place)?.c;
function marcasMapa(ps) {
  for (const m of L.marcas) m.remove();
  L.marcas = [];
  const map = BE.mapa.gl, ML = window.maplibregl;
  if (!abierta() || !map || !ML?.Marker) return;
  const por = new Map();
  ps.forEach((p, i) => {
    const place = p.lugares[0];
    if (!place) return;
    if (!por.has(place)) por.set(place, []);
    por.get(place).push(i);
  });
  for (const [l, is] of por) {
    const point = passagePoint(BE.L[l]);
    if (!point) continue;
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `marca-num${is.includes(L.pas) ? ' marca-num--activa' : ''}${is.every((i) => i < L.pas) ? ' marca-num--vista' : ''}`;
    el.textContent = is.length > 3 ? BE.t('{n} pasajes', { n: is.length }) : is.map((i) => i + 1).join('·');
    // El primer lugar del pasaje, el mismo que la ficha y la hoja; sin sitio conocido, el pasaje no se numera en otro. Una
    // región se marca en su punto aproximado.
    el.setAttribute('aria-label', [`Pasaje ${is.map((i) => i + 1).join(' y ')}: ${BE.L[l].nombre}`, BE.puntoLugar(BE.L[l]).incierto ? BE.t('sitio aproximado') : ''].filter(Boolean).join('. '));
    el.title = el.getAttribute('aria-label');
    el.addEventListener('click', (ev) => { ev.stopPropagation(); abrirPasaje(is[0]); });
    L.marcas.push(new ML.Marker({ element: el, anchor: 'bottom', offset: [0, -14] }).setLngLat(point).addTo(map));
  }
}

function passageDetails(x) {
  const place = BE.L[x.lugares[0]];
  const names = BE.week.personNames(x.personas, (L.ps || []).flatMap((y) => y.personas));
  return `<div class="pasaje-detalle">${place && !passagePoint(place) ? `<p class="be-muted">${esc(BE.t('reading.unknownPlace', 'Lugar sin localizar con certeza: {place}.', { place: place.nombre }))}</p>` : ''}
        ${x.resumen ? `<p>${esc(x.resumen)}</p>` : ''}
        ${x.lugares.length ? `<div class="fila-chips"><span class="be-muted">Lugares</span>${x.lugares.map((l) => `<button type="button" class="be-chip" data-sel="lugar:${esc(l)}">${esc(BE.L[l].nombre)}</button>`).join('')}</div>` : '<p class="be-muted">Lugar no indicado: el mapa se queda en el último lugar cierto.</p>'}
        ${x.personas.length ? `<div class="fila-chips"><span class="be-muted">Personas</span>${x.personas.map((pp, i) => `<button type="button" class="be-chip" data-sel="persona:${esc(pp)}">${esc(names[i])}</button>`).join('')}</div>` : ''}
        <div class="fila-chips">${BE.chipsCitas(x.ref)}</div></div>`;
}

// Moving through one reading leaves its scroller, keyboard controls and chapter list in place.
function showPassage(i, reveal = true) {
  const v = $('#vista-lectura'), items = v.querySelectorAll('.pasaje-item');
  L.pas = i;
  const focused = document.activeElement;
  const detail = v.querySelector('.pasaje-detalle');
  detail?.remove();
  items.forEach((item, k) => {
    item.classList.toggle('pasaje-item--abierto', k === i);
    item.classList.toggle('pasaje-item--visto', k < i);
    item.querySelector('button').setAttribute('aria-expanded', String(k === i));
  });
  if (items[i]) {
    items[i].insertAdjacentHTML('beforeend', passageDetails(L.ps[i]));
    if (detail?.contains(focused)) items[i].querySelector('button').focus({ preventScroll: true });
    if (reveal) items[i].scrollIntoView({ block: 'start' });
  }
  marcasMapa(L.ps);
}

/** El control de la lectura que tiene el foco, como selector: repintar cambia todos los elementos, y quien usa el teclado
    sigue en el mismo. Una flecha de capítulo o de semana es la de su lado, aunque ya lleve a otra. Sin foco en la lectura, null. */
function controlConFoco(v) {
  const el = document.activeElement;
  if (!el || el === v || !v.contains(el)) return null;
  if (el.dataset.dir) return `.lectura-paso[data-dir="${el.dataset.dir}"]`;
  const datos = [...el.attributes].filter((x) => x.name.startsWith('data-'));
  return datos.length ? el.localName + datos.map((x) => `[${x.name}="${CSS.escape(x.value)}"]`).join('') : '.lectura-titulo';
}
const alLlegarDetalle = () => { if (abierta()) pintar(); };
const chevron = (d) => `<svg class="be-i" viewBox="0 0 24 24" aria-hidden="true"><path d="${d < 0 ? 'm15 6-6 6 6 6' : 'm9 6 6 6-6 6'}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
/** «‹ ›» al lado del título: el capítulo de antes y el de después. En la lectura de una semana, week.js pone las semanas. */
function chapterSteps(lib, cap, fin) {
  return [[-1, cap - 1, BE.t('reading.chapterBefore', 'Capítulo anterior')], [1, fin + 1, BE.t('reading.chapterAfter', 'Capítulo siguiente')]].map(([d, c, label]) =>
    `<button type="button" class="be-btn be-btn--icon be-btn--ghost lectura-paso" data-dir="${d}"${c >= 1 && c <= (lib.capitulos || fin) ? ` data-lectura-cap="${c}"` : ' disabled'} aria-label="${esc(label)}" title="${esc(label)}">${chevron(d)}</button>`).join('');
}
/** El libro y sus capítulos, con el abierto marcado y los leídos en verde. */
function chooserHtml(lib, cap, fin) {
  const conDatos = BE.capitulosConDatos(lib), lds = leidos();
  return `<div class="lectura-elegir" id="lectura-elegir"${L.choosing || L.ask ? '' : ' hidden'}>
      <label class="lectura-libro"><span class="sr-only">Libro</span><select data-lectura-libro>${(BE.LIBROS || []).filter((l) => l.slug).map((l) => `<option value="${esc(l.slug)}"${l.num === lib.num ? ' selected' : ''}>${esc(l.nombre)}</option>`).join('')}</select></label>
      <nav class="capitulos capitulos--lectura" aria-label="Capítulos de ${esc(lib.nombre)}">${Array.from({ length: lib.capitulos || cap || 1 }, (_, i) => i + 1).map((c) => `<button type="button" class="cap${conDatos[c] ? ' cap--datos' : ''}${lds.has(`${lib.num}-${c}`) ? ' cap--leido' : ''}${c >= cap && c <= fin ? ' cap--actual' : ''}" data-lectura-cap="${c}"${c >= cap && c <= fin ? ' aria-current="page"' : ''} aria-label="Capítulo ${c}${lds.has(`${lib.num}-${c}`) ? ', leído' : ''}">${c}</button>`).join('')}</nav>
    </div>`;
}
const closeHtml = () => '<button type="button" class="be-btn be-btn--sm be-btn--ghost vista-cerrar" data-lectura-cerrar aria-label="Cerrar la lectura">Cerrar <span aria-hidden="true">×</span></button>';
/** Abre o cierra la caja del libro y los capítulos, con el capítulo abierto a la vista. */
function choose(on) {
  L.choosing = on;
  const v = $('#vista-lectura'), box = v.querySelector('.lectura-elegir');
  box.hidden = !on;
  v.querySelector('[data-lectura-elegir]').setAttribute('aria-expanded', String(on));
  if (on) showChapter();
}
function showChapter() {
  const strip = $('#vista-lectura .capitulos'), now = strip.querySelector('.cap--actual');
  if (now) strip.scrollTop = now.offsetTop - (strip.clientHeight - now.offsetHeight) / 2;
}
/** «¿Qué capítulo?», desde el menú y sin nada abierto que cite uno: el libro y sus capítulos. La fecha y el mapa no cambian. */
function ask(lib = BE.pasajeDeId(ultimaLectura())?.libro || BE.LIBROS[0]) {
  const reading = abierta();
  if (reading) cerrar(true);
  if (reading && E.sel?.tipo === 'pasaje') BE.seleccionar(null, { mover: false, encuadrar: false });   // un capítulo elegido es un capítulo que se lee
  BE.estudio.abrirSolo('lectura');
  L.ask = lib;
  pintar();
  BE.estudio.relleno?.();
  if (reading) BE.guardarHash();
  focusTitle();
}
function paintQuestion(v) {
  const focused = controlConFoco(v);
  v.hidden = false;
  v.innerHTML = `<header class="vista-cab lectura-cab"><div class="lectura-linea"><h2 class="lectura-titulo" tabindex="-1">${esc(BE.t('reading.ask', '¿Qué capítulo quieres leer?'))}</h2>${closeHtml()}</div></header>${chooserHtml(L.ask, 0, -1)}`;
  if (focused) v.querySelector(focused)?.focus({ preventScroll: true });
}
/** Dónde se lee: un enlace a jw.org por capítulo y, si los hay, el salto a sus vídeos, que van al final. */
function linksHtml(lib, caps) {
  const link = (c, text) => `<a class="be-wol lectura-wol" href="${BE.urlCapitulo(lib, c)}" ${EXTERNO} data-lectura-wol="${c}">${esc(text)}</a>`;
  const n = caps.reduce((sum, c) => sum + BE.videosDe(lib, c).length, 0);
  return `${caps.length > 1 ? `<span class="be-muted">${esc(BE.t('reading.readSeveral', 'Leer en jw.org:'))}</span>` : ''}
      ${caps.map((c) => { const chapter = `${lib.nombre} ${c}`; return link(c, caps.length > 1 ? chapter : BE.t('reading.readOne', 'Leer {chapter} en jw.org', { chapter })); }).join('')}
      ${n ? `<button type="button" class="enlace-texto" data-lectura-videos>${esc(n === 1 ? BE.t('reading.oneVideo', '1 vídeo') : BE.t('reading.videos', '{n} vídeos', { n }))} <span aria-hidden="true">↓</span></button>` : ''}`;
}
/** La fecha de un pasaje, como en su ficha: la de la fuente o, si solo se sabe el orden, los años entre los que cae, con «c.». */
const passageDate = ({ fecha: f, narrativa }) => (!f || (f.desde ?? f.hasta) == null ? '' : narrativa ? fechaCorta({ ...f, aprox: true }) : /\d/.test(f.texto || '') ? f.texto : fechaCorta(f));
function pintar(reset = false) {
  aplicarFoco();
  const v = $('#vista-lectura');
  if (!abierta()) {
    marcasMapa([]);
    if (L.ask) paintQuestion(v);
    else if (!v.hidden) { v.hidden = true; v.innerHTML = ''; }
    return;
  }
  const p = tramoDeId(idTramo());
  if (!p) { cerrar(); return; }
  const whole = BE.chunks.whenReady(alLlegarDetalle);   // «Aparece en» lee todos los textos: sale cuando están
  const { libro: lib, cap, fin } = p, caps = capitulosDe(p), nombre = nombreTramo(p);
  const ps = pasajesTramo(p);
  if (L.pas >= ps.length) L.pas = ps.length - 1;
  const lds = leidos();
  const leido = caps.every((c) => lds.has(`${lib.num}-${c}`));
  const sigCap = fin < (lib.capitulos || fin) ? fin + 1 : null;
  const sigLugares = sigCap ? [...new Set(pasajes(lib, sigCap).flatMap((x) => x.lugares))].map((x) => BE.L[x].nombre) : [];
  const week = BE.week?.readingHead(p, ps);
  const links = `<div class="lectura-enlaces">${linksHtml(lib, caps)}</div>`;   // de varios capítulos, en su propia línea
  const uncited = fin === cap && BE.lineaDeEnlace(L.id);   // the line of passage-link.js: each repaint writes it again
  const conFoco = controlConFoco(v);
  const body = v.querySelector('.lectura-cuerpo'), chapters = v.querySelector('.capitulos');
  const top = reset ? 0 : body?.scrollTop;
  const chapterPosition = chapters && !reset && chapters.scrollTop;
  v.hidden = false;
  v.innerHTML = `<header class="vista-cab lectura-cab">
      ${foco ? `<button type="button" class="be-btn be-btn--sm lectura-volver" data-lectura-volver><span aria-hidden="true">‹</span> ${esc(BE.t('reading.wholeAtlas', 'Volver al atlas entero'))}</button>` : ''}
      <div class="lectura-linea"><h2 class="lectura-titulo" tabindex="-1"><button type="button" data-lectura-elegir aria-expanded="${L.choosing}" aria-controls="lectura-elegir" title="${esc(BE.t('reading.choose', 'Elegir otro libro u otro capítulo'))}">${esc(nombre)}</button></h2>
        <div class="lectura-pasos">${week?.steps || chapterSteps(lib, cap, fin)}</div>${closeHtml()}</div>
      <div class="lectura-sub">${BE.historia?.pareja() || ''}${week ? `<b class="week-label">${esc(week.label)}</b>` : caps.length > 1 ? '' : links}${BE.shareButton()}</div>
      ${week || caps.length > 1 ? links : ''}
      ${chooserHtml(lib, cap, fin)}
    </header>
    <div class="lectura-cuerpo">
    ${uncited ? BE.pasajeEnlace.noneHtml() : ''}
    ${week?.note || ''}
    ${ps.length && ps.every((x) => x.narrativa) ? `<p class="be-muted lectura-nota">${esc(BE.t('reading.orderOnly', 'El orden es cierto; las fechas son aproximadas.'))}</p>` : ''}
    ${ps.length ? `<ol class="indice-pasajes">${ps.map((x, i) => { const date = passageDate(x); return `<li class="pasaje-item">
      <button type="button" class="pasaje-boton" data-lectura-pasaje="${i}"><span class="pasaje-num">${i + 1}</span><span class="pasaje-texto"><span class="pasaje-ref">${esc(x.ref)}</span><span class="pasaje-tit">${esc(x.titulo)}</span>${date ? `<span class="be-chrono be-chrono--${x.narrativa ? 'approx' : 'tnm'}">${esc(date)}</span>` : ''}</span></button></li>`; }).join('')}</ol>`
    : `<div class="be-card"><div class="be-card__pad"><p class="lectura-sin-fecha">${uncited ? '' : `<b>${esc(BE.t(fin > cap ? 'Estos capítulos no cuentan ningún suceso con lugar o fecha.' : BE.SIN_SUCESOS))}</b>`}${BE.momentoDe(selTramo(p)) == null ? ` ${esc(BE.t('reading.notItsMap', 'Este mapa y esta fecha no son del capítulo.'))}` : ''}</p><h3 class="be-card__eyebrow">${esc(BE.t('Sobre el libro de {libro}', { libro: lib.nombre }))}</h3>${BE.hechosLibroHtml(lib)}</div></div>`}
    <div class="lectura-controles">
      <label class="interruptor"><input type="checkbox" data-lectura-leido ${leido ? 'checked' : ''}> Leído</label>
      <span class="lectura-lapices">${caps.map((c) => BE.notes?.pencilForChapter(lib, c, caps.length > 1) || '').join('')}</span>
      ${L.notKept ? `<p class="lectura-nota" role="alert">${esc(BE.t('reading.notKept', 'Este navegador no deja guardar lo leído: la casilla se queda vacía.'))}</p>` : ''}
    </div>
    <div class="lectura-foco"><label class="interruptor"><input type="checkbox" data-lectura-foco ${foco ? 'checked' : ''}> Solo lectura y mapa</label></div>
    ${BE.week?.sameYearsHtml(p, ps) ?? ''}
    ${sigCap ? `<button type="button" class="siguiente-cap" data-lectura-cap="${sigCap}" data-lectura-terminar><span class="be-caps">Siguiente capítulo</span><span class="siguiente-cap__tit">${esc(lib.nombre)} ${sigCap}</span>${sigLugares.length ? `<span class="siguiente-cap__lug">${esc(sigLugares.slice(0, 6).join(' · '))}</span>` : ''}</button>` : ''}
    <div class="lectura-extra" tabindex="-1">${caps.map((c) => { const h = BE.videosPasajeHtml(lib, c); return h && fin > cap ? `<div class="be-caps">${esc(lib.nombre)} ${c}</div>${h}` : h; }).join('')}</div>
    <div class="lectura-resto">${whole ? restHtml(lib, caps, ps) : ''}<p><button type="button" class="enlace-texto" data-sel="libro:${esc(lib.slug)}">${esc(BE.t('Ficha de {libro}', { libro: lib.nombre }))}</button></p></div>
    </div>`;
  L.ps = ps;
  L.notKept = false;
  if (ps.length) showPassage(L.pas, reset);
  else marcasMapa([]);
  if (top) v.querySelector('.lectura-cuerpo').scrollTop = top;
  if (L.choosing) { if (chapterPosition) v.querySelector('.capitulos').scrollTop = chapterPosition; else showChapter(); }
  if (conFoco) {
    const same = v.querySelector(`${conFoco}:not([disabled])`), target = same?.checkVisibility() ? same : v.querySelector('.lectura-titulo');
    target.focus({ preventScroll: !reset });
  }
}

/** Lo demás del atlas que cita lo que se lee, al final. De varios capítulos, cada uno con su nombre. */
function restHtml(lib, caps, ps) {
  return caps.map((c) => {
    const html = BE.restoHtml(lib, c, ps.filter((p) => citaEnCap(p.ref, lib, c)).map((p) => p.sel)).trim();
    return html && caps.length > 1 ? `<div class="be-caps">${esc(lib.nombre)} ${c}</div>${html}` : html;
  }).join('');
}

function abrirPasaje(i, { encuadrar } = {}) {
  const ps = L.ps || [];
  const x = ps[i];
  if (!x) return;
  showPassage(i);
  const sel = BE.parseSel(x.sel);
  // Un área que la fuente no sitúa no mueve el mapa si su parada vecina, junto a la que se dibuja, ya se ve; si no, el
  // mapa va a la vecina, nunca a la época.
  const vecina = x.vecina && BE.puntoLugar(BE.L[x.vecina]), gl = BE.mapa.gl;
  const quieto = x.sel.startsWith('parada:') && !x.lugares.length && !!vecina && !!gl?.getBounds().contains(vecina.c);
  if (sel) selectOwn(sel, encuadrar ?? !quieto);
  BE.guardarHash();
}
function selectOwn(sel, encuadrar, mover = true) { L.own = BE.selTexto(sel); BE.seleccionar(sel, { mover, encuadrar }); }
/** La salida de «Solo lectura y mapa», arriba y siempre a la vista: la casilla queda al final de la lectura. */
function leaveFocus() { setFocus(false); pintar(); BE.guardarHash(); BE.escribirHash(); focusTitle(); }
function focusTitle() { $('#vista-lectura .lectura-titulo')?.focus({ preventScroll: true }); }
/** `id`: un capítulo («eze-7») o varios seguidos («eze-7-8»). Con `mover: false` el cursor se queda en su fecha. `back`: se
    vuelve a esta lectura, no empieza. */
function abrir(id, { pas = -1, desdeHash = false, sel = null, mover = true, back = false } = {}) {
  const p = tramoDeId(id);
  if (!p) return;
  // On a phone a reading starts with the time line folded; from chapter to chapter of the same book it goes on as it is.
  if (!desdeHash && !back && !(abierta() && BE.pasajeDeId(L.id).libro.num === p.libro.num)) BE.foldLine();
  // Un capítulo elegido bajo el grafo o una conexión no es una ficha a la que volver: «Cerrar» lo abriría otra vez.
  if (!abierta()) L.before = !desdeHash && !sel && E.sel && E.sel.tipo !== 'pasaje' ? { sel: E.sel, t: E.t } : null;
  BE.estudio.abrirSolo('lectura');
  L.id = BE.idPasaje(p.libro, p.cap);
  L.fin = p.fin;
  L.pas = pas;
  L.choosing = false; L.ask = null;
  BE.cargarVideosPasajes?.();
  pintar(true);
  BE.estudio.relleno?.();
  if (!desdeHash) {
    if (!$('#vista-lectura').contains(document.activeElement)) focusTitle();
    if (L.pas < 0) selectOwn(sel || selTramo(p), true, mover);
    BE.guardarHash();
  } else {
    // Desde un enlace sin fecha ni selección: el cursor y el mapa van al capítulo, como al abrirlo a mano.
    BE.estudio.trasEnlace?.(() => {
      if (!abierta() || BE.E.sel) return;
      if (L.pas >= 0 && L.ps?.[L.pas]) abrirPasaje(L.pas);
      else selectOwn(selTramo(p), true);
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
  return de(L.id) || de(ultimaLectura()) || 1;
}
function ultimaLectura() {
  try { return new URLSearchParams(String(JSON.parse(localStorage.getItem('biblical-atlas:ultima') || 'null')?.hash || '').replace(/^#/, '')).get('leer'); } catch { return null; }   // sin almacenamiento
}
/** Un libro o un capítulo elegidos en la búsqueda abren «El capítulo en el mapa», con el mapa al lado. Un libro queda elegido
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
  if (!abierta() && !L.ask) return;
  // «Cerrar» vuelve a la ficha de antes, con su fecha, si desde entonces solo ha elegido la propia lectura.
  const back = !silencioso && abierta() && E.sel && BE.selTexto(E.sel) === L.own ? L.before : null;
  L.before = L.own = null;
  L.id = null; L.fin = 0; L.pas = -1; L.choosing = false; L.ask = null;
  pintar();
  BE.estudio.relleno?.();
  if (back) { BE.seleccionar(back.sel, { mover: false }); BE.setT(back.t); BE.asegurarVisible(back.t, false); }
  else if (!silencioso && E.sel?.tipo === 'pasaje') BE.seleccionar(null, { mover: false, encuadrar: false });   // un capítulo elegido es un capítulo que se lee
  if (!silencioso) {
    BE.guardarHash();
    const card = $('#panel-cuerpo');
    (card.checkVisibility() ? card : $('#estudio-boton'))?.focus({ preventScroll: true });
  }
}
/** Lo que lleva la barra de lo que sigues (follow.js): los pasajes de la lectura abierta o, con `id`, los de una de la que se
    abrió una ficha. Los pasajes que pasan con la barra siguen en la misma entrada del historial. */
function followed(id = idTramo()) {
  const x = tramoDeId(id);
  if (!x) return null;
  const mine = abierta() && id === idTramo(), ps = mine ? L.ps || [] : pasajesTramo(x);
  return { kind: 'reading', id, sel: selTramo(x), name: nombreTramo(x), at: mine ? L.pas : -1, total: ps.length, people: ps.flatMap((p) => p.personas),
    items: ps.map((p, k) => ({ n: k + 1, name: p.titulo, meta: p.ref, t: BE.momentoDe(BE.parseSel(p.sel)) })),
    go(k) {
      if (id !== idTramo()) { abrir(id, { back: true }); abrirPasaje(k); } else BE.historia.seguir(() => abrirPasaje(k));
    } };
}

function marcarTramo(si) { const x = tramoDeId(idTramo()); return capitulosDe(x).every((c) => marcarLeido(x.libro, c, si)); }

// Reveal the selected card in this history entry so Back restores the passage.
function revealCard() {
  if (!abierta() || !E.sel || !(foco || matchMedia('(max-width: 900px)').matches)) return;
  if (E.hojaPlegada) $('#hoja-asa').click();
  cerrar();
}

function iniciar() {
  const v = $('#vista-lectura');
  v.addEventListener('click', (e) => {
    const t = e.target;
    if (t.closest('[data-lectura-cerrar]')) { cerrar(); return; }
    if (t.closest('[data-lectura-volver]')) { leaveFocus(); return; }
    const cap = t.closest('[data-lectura-cap]');
    if (cap) {
      if (cap.hasAttribute('data-lectura-terminar')) marcarTramo(true);
      abrir(BE.idPasaje(L.ask || BE.pasajeDeId(L.id).libro, +cap.dataset.lecturaCap));
      return;
    }
    const pa = t.closest('[data-lectura-pasaje]');
    if (pa) { const i = +pa.dataset.lecturaPasaje; if (i === L.pas) { showPassage(-1); BE.guardarHash(); } else abrirPasaje(i); return; }
    if (t.closest('[data-lectura-elegir]')) { choose(!L.choosing); return; }
    if (t.closest('[data-lectura-videos]')) { const box = v.querySelector('.lectura-extra'); box.scrollIntoView({ block: 'start' }); box.focus({ preventScroll: true }); }
  });
  v.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-lectura-foco]')) { setFocus(t.checked); pintar(); BE.guardarHash(); BE.escribirHash(); return; }
    if (t.matches('[data-lectura-leido]')) { L.notKept = !marcarTramo(t.checked); pintar(); if (BE.E.sel?.tipo === 'libro') BE.pintarPanel(true); return; }
    if (t.matches('[data-lectura-libro]')) { const l = BE.libroPorSlug(t.value); if (l && L.ask) { L.ask = l; pintar(); } else if (l) { abrir(BE.idPasaje(l, 1)); if (l.capitulos > 1) { choose(true); v.querySelector('[data-lectura-libro]').focus(); } } }
  });
  // La caja de los capítulos se cierra al pulsar fuera de ella, como un menú.
  document.addEventListener('pointerdown', (e) => { if (L.choosing && !e.target.closest('.lectura-elegir, [data-lectura-elegir]')) choose(false); });
  // «El capítulo en el mapa» desde cualquier ficha (pasaje, libro) o desde un número de capítulo.
  document.addEventListener('click', (e) => {
    if (e.target.closest('#vista-lectura [data-sel], #mapa .maplibregl-marker[data-sel]')) revealCard();
    const b = e.target.closest('[data-leer]');
    if (b && !b.closest('#vista-lectura')) { e.preventDefault(); abrir(b.dataset.leer); }
  });
  // El mapa llega después que la lectura abierta desde la portada o desde un enlace: se ponen las marcas cuando esté.
  BE.mapa.conMapa((map) => {
    if (abierta()) marcasMapa(L.ps || []);
    // The map resolves overlapping targets first. A “?” stops propagation, so listen on that marker itself.
    map.getContainer().addEventListener('click', (e) => {
      if (abierta() && !e.defaultPrevented) e.target.closest('.cand')?.addEventListener('click', revealCard, { once: true });
    }, true);
  });
}
BE.inicios.push(iniciar);
BE.estudio = BE.estudio || { vistas: {} };
BE.estudio.vistas.lectura = { abierta: () => abierta() || !!L.ask, cerrar };

BE.parametros.push(
  { nombre: 'leer', historia: true, escribir: idTramo,
    leer(v) { if (tramoDeId(v)) { if (v !== idTramo()) abrir(v, { desdeHash: true }); } else if (abierta() || L.ask) cerrar(true); } },
  { nombre: 'foco', escribir: () => (abierta() && foco ? '1' : null),
    leer(v) { foco = !BE.presenting() && (v == null ? keptFocus() : v === '1'); if (abierta()) pintar(); else aplicarFoco(); } },
  { nombre: 'pas', escribir: () => (abierta() && L.pas >= 0 ? String(L.pas + 1) : null),
    leer(v) { if (abierta()) { const n = (+v || 0) - 1; if (n !== L.pas && L.ps.length) { showPassage(Math.max(-1, Math.min(n, L.ps.length - 1))); } } } },
);

BE.lectura = { get choosing() { return L.choosing; }, closeChooser(inside) { choose(false); if (inside) $('#vista-lectura [data-lectura-elegir]').focus(); }, focusTitle, leaveOnlyReading, passageDate, abrir, ask, abrirTramo, tramoDeId, nombreTramo, cerrar, followed, pasajes, leerSel,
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
  /** Dónde va la lectura: los capítulos, el pasaje y cuántos hay. */
  get place() { return abierta() ? `${idTramo()}/${L.pas}/${L.ps?.length}` : ''; },
  /** Lo que se está leyendo: el pasaje abierto o, si ninguno lo está, el capítulo. */
  get current() { const x = L.ps?.[L.pas]; return x ? BE.parseSel(x.sel) : selTramo(tramoDeId(idTramo())); },
  /** ¿Se está leyendo este capítulo («hch-16»)? */
  reads: (id) => { const x = tramoDeId(idTramo()), p = BE.pasajeDeId(id); return !!x && !!p && x.libro.num === p.libro.num && p.cap >= x.cap && p.cap <= x.fin; },
  repintar: () => { if (abierta()) pintar(); }, get abierta() { return abierta(); } };
Object.assign(BE, { leidos, marcarLeido });
})();
