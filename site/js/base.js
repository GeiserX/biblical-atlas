/* biblical-atlas · base: utilidades, estado, carga, registro de tipos, selección, cursor, reproducción, dirección,
   bucle de pintado, teclado y arranque. Todos los ficheros de site/js/ comparten un solo objeto, window.BE.
   Scripts clásicos con defer, sin módulos ES: así el sitio abre también desde file://.
   Congelado durante el reparto: ver la tabla de dueños en site/README.md. */
'use strict';
(() => {
const BE = window.BE = {};

// ---------------------------------------------------------------------------
// Constantes
// ---------------------------------------------------------------------------
BE.T_MIN = 0; BE.T_MAX = 100;       // rango del cursor; se leen siempre a través de BE
const VISTA_INICIAL = [30, 70];
const T_INICIAL = 50.3;
const ES_FILE = location.protocol === 'file:';
const MESES = ['ene.', 'feb.', 'mar.', 'abr.', 'may.', 'jun.', 'jul.', 'ago.', 'sep.', 'oct.', 'nov.', 'dic.'];

// Libros de este corte: número en wol.jw.org, nombre, abreviatura TNM y formas que aceptamos al buscar.
let LIBRO_POR_FORMA = new Map();
function ponerLibros(lista) {
  BE.LIBROS = lista;
  LIBRO_POR_FORMA = new Map();
  for (const l of lista) for (const f of [...l.formas, norm(l.abr), norm(l.nombre)]) LIBRO_POR_FORMA.set(f.replace(/\s+/g, ''), l);
}
ponerLibros([
  [44, 'Hechos', 'Hch', ['hch', 'hech', 'hechos', 'he']],
  [45, 'Romanos', 'Ro', ['ro', 'rom', 'romanos']],
  [46, '1 Corintios', '1Co', ['1co', '1cor', '1corintios']],
  [47, '2 Corintios', '2Co', ['2co', '2cor', '2corintios']],
  [48, 'Gálatas', 'Gál', ['gal', 'ga', 'galatas']],
  [49, 'Efesios', 'Ef', ['ef', 'efe', 'efesios']],
  [50, 'Filipenses', 'Flp', ['flp', 'fil', 'filip', 'filipenses']],
  [51, 'Colosenses', 'Col', ['col', 'colosenses']],
  [52, '1 Tesalonicenses', '1Te', ['1te', '1tes', '1ts', '1tesalonicenses']],
  [53, '2 Tesalonicenses', '2Te', ['2te', '2tes', '2ts', '2tesalonicenses']],
  [54, '1 Timoteo', '1Ti', ['1ti', '1tim', '1timoteo']],
  [55, '2 Timoteo', '2Ti', ['2ti', '2tim', '2timoteo']],
  [56, 'Tito', 'Tit', ['tit', 'tito']],
  [57, 'Filemón', 'Flm', ['flm', 'filem', 'filemon']],
  [58, 'Hebreos', 'Heb', ['heb', 'hebreos']],
].map(([num, nombre, abr, formas]) => ({ num, nombre, abr, formas })));

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------
function norm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
const $ = (sel, raiz = document) => raiz.querySelector(sel);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmtAnio = (y) => (y > 0 ? `${y} e.c.` : `${1 - y} a.e.c.`);
function fmtCursor(t, fino) {
  const y = Math.floor(t);
  if (fino) return `${MESES[clamp(Math.floor((t - y) * 12), 0, 11)]} ${fmtAnio(y)}`;
  return fmtAnio(y);
}
function fmtDia(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${+m[3]} ${MESES[+m[2] - 1]} ${m[1]}` : (iso || 'sin fecha');
}
/** Tramo [inicio, fin) en años decimales de un objeto FECHA. */
function tramo(f) {
  if (!f) return null;
  const a = f.desde ?? f.hasta, b = f.hasta ?? f.desde;
  return a == null ? null : [a, b + 1];
}
function fechaCorta(f) {
  if (!f) return '';
  const a = f.desde ?? f.hasta, b = f.hasta ?? f.desde;
  const c = f.aprox ? 'c. ' : '';
  return a === b ? `${c}${fmtAnio(a)}` : `${c}${a > 0 && b > 0 ? `${a}-${b} e.c.` : `${fmtAnio(a)} - ${fmtAnio(b)}`}`;
}
function libro(s) { return LIBRO_POR_FORMA.get(norm(s).replace(/[\s.]+/g, '')) || null; }
/** "Hch 15:1-3; Gál 2:1-10" → [{ libro, cap, capFin, verso, versoFin, texto }]. verso es el primero (null si la cita
    es de capítulos enteros) y versoFin el último, que es del capítulo capFin: «Hch 21:40–22:21» da verso 40, versoFin 21.
    Una lista en el mismo capítulo llega hasta su último versículo: «Mt 26:30, 36-56» da verso 30, versoFin 56.
    Un libro de un solo capítulo se cita por versículo: «Flm 23» es el capítulo 1, versículo 23. Un trozo sin libro es
    del libro del trozo anterior, como escribe la TNM: «1Sa 4:10, 11; 5:1–7:2» da también 1Sa 5:1–7:2. */
function citas(s) {
  const out = [];
  let previo = null;
  for (const parte of String(s || '').split(/\s*;\s*/)) {
    let m = parte.match(/^\s*([123]?\s?[A-Za-zÁÉÍÓÚáéíóúÑñ]+)\.?\s+(\d+)(?::(\d+))?(?:\s*[-–]\s*(\d+)(?::(\d+))?)?/);
    let lib = m && libro(m[1]), texto = parte.trim();
    if (!m && previo) {
      m = parte.match(/^\s*()(\d+)(?::(\d+))?(?:\s*[-–]\s*(\d+)(?::(\d+))?)?/);
      if (m) { lib = previo; texto = `${lib.abr} ${texto}`; }
    }
    if (!m || !lib) continue;
    previo = lib;
    let cap = +m[2];
    let capFin = cap;
    if (m[5]) capFin = +m[4]; else if (!m[3] && m[4]) capFin = +m[4];
    let verso = m[3] ? +m[3] : null;
    let versoFin = !verso ? null : m[5] ? +m[5] : m[4] ? +m[4] : verso;
    if (!m[3] && lib.capitulos === 1) { verso = cap; versoFin = capFin; cap = 1; capFin = 1; }
    const lista = verso && capFin === cap && parte.slice(m[0].length).match(/^(?:\s*,\s*\d+(?:\s*[-–]\s*\d+)?)+/);
    if (lista) versoFin = Math.max(versoFin, ...lista[0].match(/\d+/g).map(Number));
    out.push({ libro: lib, cap, capFin, verso, versoFin, texto });
  }
  return out;
}
const EXTERNO = 'target="_blank" rel="noopener"';

// Proyección de Mercator para interpolar sobre la línea tal como la dibuja el mapa.
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const latDeY = (y) => (Math.atan(Math.exp(y)) * 360) / Math.PI - 90;
function interpolar(a, b, f) {
  return [a.lon + (b.lon - a.lon) * f, latDeY(mercY(a.lat) + (mercY(b.lat) - mercY(a.lat)) * f)];
}

// ---------------------------------------------------------------------------
// Estado
// ---------------------------------------------------------------------------
// BE.D (datos), BE.L (lugares por id), BE.PERS (personas por id), BE.VIDEOS y BE.P (paradas de Pablo) se ponen al
// arrancar: léelos siempre como BE.D, nunca los copies en una variable al cargar el fichero.
const E = {
  t: T_INICIAL, vista: [...VISTA_INICIAL], sel: null, resaltado: null, mapa: 'antiguo',
  play: false, scrubbing: false, cortinaX: 0.5, hojaPlegada: false,
  // Lo seleccionado no tiene fecha propia (un capítulo que no cuenta ningún suceso, un lugar sin hechos fechados): la
  // fecha de la barra es la que había, no la suya. Vale hasta que alguien mueve la fecha. mapa.js la lee para no enseñar
  // al lado un suceso ajeno.
  sinFecha: false,
};

// ---------------------------------------------------------------------------
// Datos
// ---------------------------------------------------------------------------
// El núcleo, el detalle, ?datos= y file:// los lleva js/data-chunks.js (BE.chunks).
async function cargarVideos() {
  const r = await fetch('videos.json', { cache: 'no-cache' });
  if (r.status === 404) return {};   // un sitio sin esa lista: no se dice nada
  if (!r.ok) throw new Error(`videos.json respondió ${r.status}`);
  return r.json();
}
/** La lista de vídeos la leen la ficha de un lugar y la de una parada: se pide con la primera, no al arrancar, y la
    ficha a la vista los pone en su hueco, sin volver a pintarse: quien lee no pierde ni su sitio ni el foco. */
let videosPedidos = false, videosFallo = null;   // qué ficha se veía cuando falló, y cuándo
function lugarDeLaFicha() {
  if (E.sel?.tipo === 'lugar') return E.sel.id;
  const parada = E.sel?.tipo === 'parada' ? BE.buscaParada(E.sel.id) : E.sel ? null : BE.dondeEsta(E.t)?.en;
  return parada?.lugar?.id || null;
}
const fichaDeVideos = () => (E.sel ? selTexto(E.sel) : lugarDeLaFicha());
function pedirVideos() {
  if (ES_FILE || BE.portada?.abierta || !lugarDeLaFicha()) return;   // desde file:// no hay fetch: BE.VIDEOS se queda en null y la ficha lo explica
  // Tras un fallo, la ficha lo dice con su botón; otra ficha, pasados unos segundos, lo intenta sola.
  if (videosFallo && fichaDeVideos() !== videosFallo.ficha && Date.now() - videosFallo.t >= 5000) otraVezVideos();
  if (videosPedidos) return;
  videosPedidos = true;
  cargarVideos().then((v) => v || {}, () => { videosFallo = { ficha: fichaDeVideos(), t: Date.now() }; return false; }).then((v) => {
    BE.VIDEOS = v;
    const slot = $('#panel-cuerpo [data-place-videos]');
    if (slot) slot.outerHTML = BE.videosHtml(slot.dataset.placeVideos);
  });
}
function otraVezVideos() { videosFallo = null; videosPedidos = false; BE.VIDEOS = undefined; }

// ---------------------------------------------------------------------------
// Registro de tipos
// ---------------------------------------------------------------------------
/** BE.tipo('lugar', { existe, nombre, implicados, momento, momentoImplicado, ficha, buscar, nodo }) registra un tipo.
    BE.tipo('lugar') devuelve su definición. Cada tipo vive en su propio fichero de js/tipos/. */
const TIPOS = new Map();
function tipo(nombre, def) {
  if (def === undefined) return TIPOS.get(nombre);
  if (TIPOS.has(nombre)) throw new Error(`El tipo «${nombre}» ya está registrado.`);
  TIPOS.set(nombre, def);
  return def;
}

// ---------------------------------------------------------------------------
// Selección y resaltado
// ---------------------------------------------------------------------------
function parseSel(s) {
  if (!s) return null;
  const i = s.indexOf(':');
  if (i < 0) return null;
  const tipo = s.slice(0, i), id = s.slice(i + 1);
  if (!existe(tipo, id)) return null;
  return { tipo, id };
}
function existe(tipo, id) { return !(id in Object.prototype) && !!TIPOS.get(tipo)?.existe(id); }   // «constructor» está en todos los objetos
const selTexto = (sel) => (sel ? `${sel.tipo}:${sel.id}` : '');

/** Todo lo que implica una selección: claves de la línea de tiempo y lugares del mapa. */
function implicados(sel) {
  const r = { claves: new Set(), lugares: new Set() };
  TIPOS.get(sel.tipo)?.implicados?.(sel.id, r);
  return r;
}
/** Fecha a la que salta el cursor al elegir algo: la del propio tipo si la tiene; si no, la primera de lo que implica. */
function momentoDe(sel, related) {
  const def = TIPOS.get(sel.tipo);
  if (def?.momento) return def.momento(sel.id, related);
  const ts = [];
  for (const k of (related || implicados(sel)).claves) {
    const i = k.indexOf(':');
    const d = TIPOS.get(k.slice(0, i));
    if (d?.momentoImplicado) ts.push(d.momentoImplicado(k.slice(i + 1)));
  }
  const validos = ts.filter((x) => x != null);
  return validos.length ? Math.min(...validos) : null;
}
/** ¿Tiene fechas lo elegido? `momentoDe` da null si no las tiene, y también si el cursor ya está dentro de ellas y no hay
    adónde saltar (un lugar, un periodo): se pregunta otra vez con el cursor antes de todo. */
function tieneFecha(sel) {
  const t = E.t;
  E.t = -Infinity;
  try { return momentoDe(sel) != null; } finally { E.t = t; }
}
function nombreSel(sel) {
  const def = TIPOS.get(sel.tipo);
  return def ? def.nombre(sel.id) : sel.id;
}

function seleccionar(sel, { mover = true, encuadrar = true, fromHash = false } = {}) {
  const vistas = BE.estudio?.vistas || {};
  // Un capítulo no tiene ficha: elegirlo es leerlo. La lectura lo elige al abrirse. Un grafo o una conexión que ya están a la
  // vista se quedan; al cerrarlos se abre (grafo.js).
  if (sel?.tipo === 'pasaje' && !BE.lectura.reads(sel.id) && !vistas.grafo?.abierta() && !vistas.conexion?.abierta()) {
    BE.lectura.abrir(sel.id, { desdeHash: fromHash });
    if (!fromHash) return;
  }
  const cerrada = E.sel && !sel;
  E.sel = sel;
  E.resaltado = sel ? implicados(sel) : null;
  if ($('#panel').inert !== fichaFuera()) { aplicarMarco('panel'); BE.mapa.gl?.resize(); }
  // Lo elegido abre la ficha plegada, salvo sobre el grafo o la conexión, que la pliegan para tener sitio; la ficha que se
  // cierra en el teléfono o la tableta deja su sitio al mapa.
  const { grafo, conexion } = vistas;
  if (sel ? E.hojaPlegada && !grafo?.abierta() && !conexion?.abierta() && !(fromHash && BE.nowOpen()) : cerrada && !fromHash && BE.D && conPliegue()) plegarFicha(!sel);
  // Elegir algo desde fuera de la línea (la búsqueda, una ficha, el grafo, un recorrido) lleva el cursor a su momento,
  // pero la escala no cambia y la vista solo se mueve si ese momento queda fuera. Una marca de la línea no pasa por
  // aquí con `mover`: linea.js pone el cursor donde se pulsó.
  const t = sel ? momentoDe(sel, E.resaltado) : null;
  if (mover && t != null) {
    const antes = fechaAntes ?? E.t;
    setT(t); asegurarVisible(t, false);
    if (!fromHash && !E.fromStart && !E.play && Math.abs(E.t - antes) > 1) { fechaAntes = antes; pintarFechaAntes(); }
  }
  E.sinFecha = !!sel && t == null && !tieneFecha(sel);
  // A navigation or study mode already has its own framing and focus sequence.
  const preview = encuadrar && !fromHash && !E.play && !BE.estudio?.vistas.grafo?.abierta() && !BE.lectura?.abierta;
  pintarPanel(true, preview);
  if (sel && encuadrar && !pendingCard) BE.mapa.encuadrar([...E.resaltado.lugares]);   // después de la ficha: en móvil su alto cuenta
  // The cursor and the selection can both dirty the lanes in the same turn.
  sucio.linea = sucio.mapa = sucio.etiquetas = true;
  programar();
  guardarHash();
}
function limpiarSeleccion() {
  BE.ponerEnCaja('');
  BE.cerrarResultados();
  if (E.sel) seleccionar(null, { mover: false, encuadrar: false });
}

// ---------------------------------------------------------------------------
// Cursor de tiempo, reproducción y dirección
// ---------------------------------------------------------------------------
const sucio = { mapa: true, etiquetas: true, panel: true, linea: true, cursor: true };
let rafPendiente = false;
function programar() {
  if (rafPendiente) return;
  rafPendiente = true;
  requestAnimationFrame(() => { rafPendiente = false; pintar(); });
}
/** «Antes: 520 a.e.c.», bajo la fecha: la que había cuando algo que se abrió la movió más de un año. Pulsarla vuelve a ella y
    deja la ficha. Se quita con el siguiente cambio de fecha propio (setT) y al ir a otra dirección. */
let fechaAntes = null, beforePlace = '';
/** De qué depende el sitio de «Antes», leído sin medir nada: pintar() la llama en cada fotograma, y medir ahí obliga al navegador
    a colocar toda la página otra vez. */
const beforeKey = () => {
  const root = document.documentElement, app = $('#app'), buttons = $('#mapa .maplibregl-ctrl-top-right');
  return [fechaAntes, innerWidth, innerHeight, root.lang, root.className, app.className, app.style.cssText, $('.be-topbar').dataset.cede, $('#fecha').textContent,
    buttons?.childElementCount, ...[...document.querySelectorAll('.vista')].map((v) => `${v.className}${v.hidden}${v.childElementCount}`)].join('|');
};
function pintarFechaAntes() {
  let b = $('#fecha-antes');
  if (fechaAntes == null) { b?.remove(); beforePlace = ''; return; }
  const key = beforeKey();
  if (b && key === beforePlace) return;
  beforePlace = key;
  const caja = $('#fecha');
  if (!b) {
    caja.insertAdjacentHTML('afterend', '<button type="button" class="be-btn be-btn--sm" id="fecha-antes" style="position:absolute;z-index:4;white-space:nowrap"></button>');
    b = $('#fecha-antes');
    b.addEventListener('click', () => { const t = fechaAntes; setT(t); asegurarVisible(t, false); $('#fecha').focus({ preventScroll: true }); });
  }
  b.textContent = BE.t('date.before', 'Antes: {date}', { date: BE.fmtMes(fechaAntes) });
  // Con el mapa base fuera de la barra (pantalla estrecha), va debajo de él: bajo la fecha lo tapaban los botones del mapa.
  const barra = caja.parentElement.getBoundingClientRect(), modos = $('.modos').getBoundingClientRect();
  const estrecha = modos.top >= barra.bottom;
  b.style.display = estrecha && [...document.querySelectorAll('.vista')].some((v) => v.childElementCount && v.checkVisibility()) ? 'none' : '';   // ahí va la tarjeta de «Ahora mismo» o del recorrido
  b.style.top = estrecha ? `${modos.bottom - barra.top + 8}px` : 'calc(100% + 8px)';
  // En lo ancho, bajo la fecha, o a la izquierda de los botones del mapa si caía sobre ellos.
  const botones = $('#mapa .maplibregl-ctrl-top-right')?.getBoundingClientRect(), x = barra.left + caja.offsetLeft;
  const tope = botones?.width && x < botones.right && x + b.offsetWidth > botones.left ? botones.left - barra.left : caja.parentElement.clientWidth;
  b.style.left = `${estrecha ? modos.left - barra.left : Math.max(8, Math.min(caja.offsetLeft, tope - b.offsetWidth - 8))}px`;
}
function setT(t, { propio = true } = {}) {
  if (propio && fechaAntes != null) { fechaAntes = null; pintarFechaAntes(); }
  E.t = clamp(t, BE.T_MIN, BE.T_MAX);
  E.sinFecha = false;
  sucio.mapa = sucio.cursor = sucio.panel = true;
  programar();
  guardarHash();
}
const span = () => E.vista[1] - E.vista[0];
BE.velocidad = () => span() / 160;   // años por segundo: 1 año cada 4 s a escala de décadas
BE.textoVelocidad = () => {
  const cada4 = span() / 40;
  if (cada4 >= 0.95) { const n = Math.round(cada4); return `${n} ${n === 1 ? 'año' : 'años'} cada 4 s`; }
  const meses = cada4 * 12;
  if (meses >= 0.95) { const n = Math.round(meses); return `${n} ${n === 1 ? 'mes' : 'meses'} cada 4 s`; }
  const dias = Math.max(1, Math.round(meses * 30));
  return `${dias} ${dias === 1 ? 'día' : 'días'} cada 4 s`;
};
function asegurarVisible(t, centrar) {
  const s = span();
  if (centrar || t < E.vista[0] || t > E.vista[1]) {
    let v0 = centrar ? t - s * 0.4 : (t > E.vista[1] ? t - s * 0.3 : t - s * 0.7);
    v0 = clamp(v0, BE.T_MIN, BE.T_MAX - s);
    E.vista = [v0, v0 + s];
    sucio.linea = true; programar();
  }
}
let ultimoFrame = 0;
/** Lo que hace pulsar el botón o la barra espaciadora: en una parada, parar. Mientras sigues un viaje, un capítulo o un
    recorrido, avanza y para lo que sigues (follow.js), sin que la línea eche a andar. */
const alternarReproduccion = () => { if (!BE.follow.toggle()) reproducir(!(E.play || E.rest)); };
/** rest: se para un momento en un suceso y seguirá solo (linea.js). El botón sigue diciendo «Pausar», y pulsarlo ahí para
    de verdad: E.rest queda en false y nadie reanuda. */
function reproducir(on, rest = false) {
  E.play = on;
  E.rest = !on && rest;
  const enMarcha = on || E.rest;
  $('#reproducir').classList.toggle('en-marcha', enMarcha);
  $('#reproducir').setAttribute('aria-label', enMarcha ? 'Pausar (barra espaciadora)' : 'Reproducir (barra espaciadora)');
  if (on) { ultimoFrame = performance.now(); requestAnimationFrame(paso); }
  if (!enMarcha) sucio.etiquetas = true;   // el rótulo de una carta espera a la pausa para cambiar de sitio (mapa.js)
  sucio.panel = true; programar();
}
function paso(ahora) {
  if (!E.play) return;
  const dt = clamp((ahora - ultimoFrame) / 1000, 0, 0.1);
  ultimoFrame = ahora;
  const t0 = E.t, t = E.t + dt * BE.velocidad();
  if (t >= BE.T_MAX) { setT(BE.T_MAX); reproducir(false); return; }
  setT(t);
  seguirCursor(t0, t, dt);
  requestAnimationFrame(paso);
}
/** Al reproducir, la franja se desliza bajo el cursor en vez de saltar: antes, al llegar al borde derecho, la vista
    saltaba casi una pantalla de golpe y quien leía se perdía. El cursor que pasa de un tercio desde la izquierda arrastra
    la vista con él, y si está más a la derecha (al 40 % tras elegir una escala) se acerca a ese tercio poco a poco, en
    unos 2 s. Un cursor fuera de la vista la trae de un salto, como antes. Parado, asegurarVisible no cambia. */
const ANCLA_JUEGO = 1 / 3, ACERCAR_S = 2;
function seguirCursor(t0, t, dt) {
  const s = span();
  if (t < E.vista[0] || t > E.vista[1]) { asegurarVisible(t, false); return; }
  const ancla = E.vista[0] + s * ANCLA_JUEGO;
  if (t <= ancla) return;
  const d = Math.min(t - ancla, Math.max(0, t - t0) + (t - ancla) * Math.min(1, dt / ACERCAR_S));
  const v0 = clamp(E.vista[0] + d, BE.T_MIN, BE.T_MAX - s);
  if (v0 === E.vista[0]) return;
  E.vista = [v0, v0 + s];
  sucio.linea = true; programar();
}
/** Momentos a los que saltan «anterior» y «siguiente»: paradas y cartas. */
BE.hitos = () => {
  const ts = BE.P.map((s) => (s.a + s.b) / 2).concat(BE.D.cartas.map(BE.momentoCarta).filter((x) => x != null));
  return [...new Set(ts.map((x) => Math.round(x * 1000) / 1000))].sort((a, b) => a - b);
};
/** Con la ficha de un suceso abierta, abre la del suceso anterior o la del siguiente: ese suceso solo tiene su momento, y
    entre lo suyo no hay adónde ir. Con otra cosa o sin nada, mueve el cursor. */
function saltar(dir) {
  if (E.sel?.tipo === 'evento') {
    const id = BE.sucesoVecino(E.sel.id, dir);
    if (id) seleccionar({ tipo: 'evento', id }, { encuadrar: true });
    return;
  }
  const hs = BE.hitos();
  const t = dir > 0 ? hs.find((h) => h > E.t + 1e-3) : [...hs].reverse().find((h) => h < E.t - 1e-3);
  if (t != null) { setT(t); asegurarVisible(t, false); BE.seguirPablo(); }
}

/** Parámetros extra de la dirección: { nombre, escribir() → texto o null, leer(texto o null, inicial) }. */
const parametros = [];
let hashTimer = 0, ultimoHash = '', spanHash = null;
/** La dirección de la vista de ahora, sin el «#». t con cuatro decimales (una diezmilésima de año, menos de una hora:
    a escala de días vuelve al mismo día) y v, lo que abarca la línea, en años con cuatro cifras significativas. */
function textoHash() {
  const p = new URLSearchParams();
  p.set('t', E.t.toFixed(4));
  p.set('v', String(+span().toPrecision(4)));
  if (E.sel) p.set('sel', selTexto(E.sel));
  p.set('mapa', E.mapa);
  for (const x of parametros) { const v = x.escribir(); if (v != null && v !== '') p.set(x.nombre, v); }
  return p.toString().replace(/%3A/g, ':').replace(/%2F/g, '/').replace(/%2C/g, ',').replace(/%7E/g, '~');
}
function guardarHash() {
  clearTimeout(hashTimer);
  hashTimer = setTimeout(escribirHash, 250);
}
/** Llama a `f` con la letra que haya y otra vez cuando llega la del sitio (js/fonts.js): lo que se midió cambia de ancho. */
BE.conLetra = (f) => { document.fonts?.ready.then(f); window.atlasFonts?.ready.then(f); };
/** Escribe ya la dirección que guardarHash dejó para dentro de 250 ms. BE.historia la escribe al crear una entrada y
    antes de Atrás y Adelante: así cada entrada se queda con su vista aunque la siguiente llegue antes de tiempo. */
function escribirHash() {
  clearTimeout(hashTimer);
  spanHash = span();
  ultimoHash = '#' + textoHash();
  // Cada entrada lleva su número y el nombre de su vista (BE.historia, buscar.js): se escriben con la dirección y
  // nunca se pierden, porque de ellos salen atrás y adelante.
  const estado = BE.historia?.sello();
  if (location.hash !== ultimoHash || estado) history.replaceState(estado || history.state, '', ultimoHash);
}
function leerHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  const r = { p };
  const t = parseFloat(p.get('t'));
  if (Number.isFinite(t)) r.t = clamp(t, BE.T_MIN, BE.T_MAX);
  // Sin v (los enlaces de antes) la vista conserva lo que abarcaba.
  const v = parseFloat(p.get('v'));
  if (Number.isFinite(v) && v > 0) r.v = clamp(v, BE.SPAN_MIN ?? 0.03, BE.T_MAX - BE.T_MIN);
  if (p.has('sel')) r.sel = parseSel(p.get('sel'));
  const m = p.get('mapa');
  if (['antiguo', 'actual', 'cortina'].includes(m)) r.mapa = m;
  return r;
}
/** Lo que nombra una dirección y el atlas no tiene: un enlace mal copiado, o de algo que cambió de nombre. */
function desconocidos(p) {
  const sels = [p.get('sel'), ...(p.get('grafo') || '').split('.').map((x) => (x && !x.includes(':') ? `persona:${x}` : x)), ...(p.get('conexion') || '').split('~')];
  const leer = p.get('leer'), t = p.get('t');
  return [...new Set([...(t && !Number.isFinite(parseFloat(t)) ? [t] : []), ...sels.filter((s) => s && !parseSel(s)), ...(leer && !BE.lectura?.tramoDeId(leer) ? [leer] : [])])];
}
/** La dirección que se comparte: la de ahora o, desde la copia local (file://), la pública con el mismo «#…». La local solo
    sirve en este equipo y enseña sus carpetas. El idioma («?lang=en») va con ella. */
function direccionPublica() {
  if (location.protocol !== 'file:') return location.href;
  const u = new URL(document.querySelector('link[rel="canonical"]').href), lang = new URLSearchParams(location.search).get('lang');
  if (lang) u.searchParams.set('lang', lang);
  return u.href + location.hash;
}
/** Copia el enlace de la vista de ahora y lo dice. Sin acceso al portapapeles (una página sin https, un permiso negado),
    dice de dónde copiarlo. */
async function copiarEnlace(copiado) {
  escribirHash();   // ya, sin esperar: lo que se copia es la vista de ahora
  try { await navigator.clipboard.writeText(direccionPublica()); avisar(copiado); }
  catch { avisar(BE.t('Copia la dirección de la barra del navegador: guarda la fecha, la selección y el mapa.')); }
}
function aplicarHash(inicial) {
  if (!inicial) closePopups();
  BE.week?.thisWeeksAddress();   // #leer=semana, abierta con el atlas ya puesto: los capítulos de esta semana
  const h = leerHash();
  const tAntes = E.t;
  // Lo que dicen los demás parámetros antes de leerlos: si cambian (el filtro «Solo fuentes principales») y la selección
  // no, la ficha se pinta otra vez.
  const extras = () => parametros.map((x) => x.escribir() ?? '').join('|');
  const extrasAntes = inicial ? '' : extras();
  // Una entrada a la que se vuelve con Atrás o Adelante guarda el encuadre en que se dejó el mapa (BE.historia): se
  // pone ese, no el de la selección. Se lee antes de nada: lo que mueva el mapa en esta vuelta lo reescribiría. Al
  // arrancar lo pone encuadreDeInicio.
  const encuadreGuardado = inicial ? null : BE.historia?.marco();
  fechaAntes = null; pintarFechaAntes();
  if (h.t != null) E.t = h.t;
  // Un enlace de los de antes, sin v, con un suceso y una fecha fuera de donde la línea pone hoy ese suceso (los de antes
  // de que el relato se atara con sus plazos, be-64b.15): el cursor va al suceso, para que su marca se vea. Con v, la fecha
  // es la que eligió quien compartió la vista, aunque sea otra que la del suceso.
  const ev = inicial && h.t != null && h.v == null && h.sel?.tipo === 'evento' ? BE.D.eventos.find((e) => e.id === h.sel.id) : null;
  const wv = ev && BE.ventanaEvento(ev);
  if (wv && !(wv[0] <= E.t && E.t < wv[1])) E.t = BE.momentoEvento(ev);
  if (h.mapa) BE.ponerMapa(h.mapa, false);
  for (const x of parametros) x.leer(h.p.get(x.nombre), inicial);
  // Un enlace a un pasaje sin selección (#p=Hch16:1, passage-link.js) abre lo primero que lo cita.
  const s = h.sel ?? BE.selDePasaje?.() ?? null;
  const otraSel = inicial || selTexto(s) !== selTexto(E.sel) || (s?.tipo === 'pasaje' && !BE.lectura.reads(s.id));
  // Al arrancar, la selección la encuadra encuadreDeInicio, con el mapa ya a su tamaño: si no, un enlace compartido la
  // dejaba en el borde de abajo del mapa en vez de donde la pone un clic en la línea.
  if (otraSel) seleccionar(s, { fromHash: true, mover: h.t == null, encuadrar: !inicial && !encuadreGuardado });
  else if (E.t !== tAntes && !encuadreGuardado) BE.seguirPablo();   // al arrancar lo hace mostrarPablo; con otra selección, su encuadre
  if (!otraSel) {
    // The rest of a card still to be painted also frames the map: with a saved frame, the card is painted whole and the
    // saved frame stays.
    if (pendingCard && encuadreGuardado) { pendingCard = null; clavePanel = ''; }
    if (E.t !== tAntes) E.sinFecha = false;
    if (extras() !== extrasAntes) clavePanel = '';   // el fotograma la repinta sin mover su desplazamiento
  }
  if (encuadreGuardado) BE.mapa.ponerMarco(encuadreGuardado);
  const faltan = desconocidos(h.p);
  if (faltan.length) avisar(BE.t('link.unknown', 'El atlas no tiene {what}.', { what: faltan.map((x) => `«${x}»`).join(', ') }), 8000);
  if (h.v != null) {
    const v0 = clamp(E.t - h.v * 0.4, BE.T_MIN, BE.T_MAX - h.v);
    E.vista = [v0, v0 + h.v];
    spanHash = h.v;
  } else asegurarVisible(E.t, inicial && h.t != null);
  sucio.mapa = sucio.cursor = sucio.panel = sucio.linea = true;
  programar();
}

// ---------------------------------------------------------------------------
// Ficha: sin selección la pinta ahora.js; con selección, el tipo registrado
// ---------------------------------------------------------------------------
let clavePanel = '', fichaDe = '', pendingCard = null;
// Dónde se leía la ficha al salir de la página (al calendario, a «Acerca de», una recarga): va en la entrada del historial, y al volver se pone.
// Se lee al cargar: buscar.js numera después la entrada y la escribe entera.
let alVolver = window.history?.state?.cardTop ?? null;
let alturaFicha = null;   // la que toca poner cuando los pintores acaben con la ficha
const repintarPanel = () => { sucio.panel = true; programar(); };
function pintarPanel(forzar, preview = false) {
  // Una ficha lee los textos del detalle (js/data-chunks.js): mientras llega, un aviso; al llegar, la ficha. «Ahora
  // mismo» no espera: se pinta con el núcleo y otra vez al llegar el detalle, con los textos de la parada en curso.
  pedirVideos();
  const listo = E.sel ? BE.chunks.readyCard(selTexto(E.sel), repintarPanel) : BE.chunks.whenReady(repintarPanel);
  const clave = `${listo ? '' : BE.chunks.failed ? 'fallo|' : 'cargando|'}${E.sel ? selTexto(E.sel) : BE.claveAhora()}`;
  if (!forzar && clave === clavePanel) return;
  clavePanel = clave;
  $('#app').dataset.card = E.sel?.tipo || '';   // en el móvil, el alto de la hoja depende de qué se lee (base.css)
  const type = E.sel && TIPOS.get(E.sel.tipo);
  pendingCard = preview && listo && type?.details ? { details: type.details, id: E.sel.id } : null;
  const html = E.sel ? (listo ? type.ficha(E.sel.id, !!pendingCard) : BE.chunks.waitingHtml()) : BE.fichaAhora();
  const cuerpo = $('#panel-cuerpo');
  if (pendingCard) cuerpo.setAttribute('aria-busy', 'true');
  else cuerpo.removeAttribute('aria-busy');
  // Si el foco estaba en la ficha (se pulsó una relación, un lugar, una parada), se queda en la ficha nueva: en el mismo
  // control si sigue ahí (el lápiz de una nota), si no en la ficha. Sin esto caía al principio de la página, y el
  // tabulador volvía a recorrer la barra y los puntos del mapa. Un control cuyos datos cambian al pulsarlo («Parada
  // siguiente» pasa de data-recorrido-ir="1" a "2") lleva data-foco: con sus datos daría con otro botón.
  const antes = document.activeElement;
  const conFoco = cuerpo.contains(antes);
  const datos = conFoco && antes !== cuerpo ? [...antes.attributes].filter((a) => a.name.startsWith('data-')) : [];
  const mismo = antes?.dataset?.foco && conFoco ? `[data-foco="${CSS.escape(antes.dataset.foco)}"]:not([disabled])`
    : datos.length ? antes.localName + datos.map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join('') : '';
  const altura = cuerpo.scrollTop;
  cuerpo.innerHTML = html;
  // El nombre de lo elegido, en la fila de «Cerrar ficha»: solo se ve con la línea del teléfono abierta (css/linea.css) y ahí
  // se corta si no cabe. Quien usa un lector de pantalla ya lo tiene entero en el título de la ficha: aquí lo oiría dos veces.
  const lowName = E.sel && cuerpo.querySelector('.be-card__title')?.textContent.trim();
  if (lowName) cuerpo.querySelector(':scope > .be-crumbs')?.insertAdjacentHTML('beforeend', `<span class="low-name" aria-hidden="true">${esc(lowName)}</span>`);
  if (conFoco && !cuerpo.contains(document.activeElement)) ((mismo && cuerpo.querySelector(mismo)) || cuerpo).focus({ preventScroll: true });
  // La misma ficha pintada otra vez (una capa, los nombres) se queda donde se leía; otra ficha, u otra parada de un recorrido, empieza arriba.
  const de = E.sel ? `${selTexto(E.sel)}|${E.sel.tipo === 'recorrido' ? BE.recorridos?.pasoDe(E.sel.id) : ''}` : '';
  if (de && de === fichaDe) alturaFicha = altura;
  else if (forzar) cuerpo.scrollTop = alturaFicha = 0;
  fichaDe = de;
  if (alVolver && listo) { if (alVolver.de === de) alturaFicha = alVolver.top; alVolver = null; }
  programar();   // los pintores ponen la fila de acciones en la ficha nueva, la pinte quien la pinte
}

// ---------------------------------------------------------------------------
// Pintado por fotogramas
// ---------------------------------------------------------------------------
/** BE.pintores: funciones que el bucle llama en cada fotograma, después de las propias, con una copia de las marcas
    de lo que cambió ({ mapa, etiquetas, panel, linea, cursor }). Cada vista comprueba si le toca repintar. */
const pintores = [];
/** The rest of a card whose header is already painted, and the frame of its places on the map. */
function finishCard() {
  const card = pendingCard;
  if (!card) return;
  pendingCard = null;
  const body = $('#panel-cuerpo');
  body.insertAdjacentHTML('beforeend', card.details(card.id));
  body.removeAttribute('aria-busy');
  BE.mapa.encuadrar([...E.resaltado.lugares]);
}
function pintar() {
  if (pendingCard) {
    // Commit history in the selection frame. Append below the same header after
    // the browser has painted it. Another selection replaces the pending job.
    if (!pendingCard.shown) {
      pendingCard.shown = true;
      programar();
      for (const f of pintores) f({ panel: true });
      return;
    }
    finishCard();
  }
  const cambios = { ...sucio };
  if (fechaAntes != null) pintarFechaAntes();
  // Un zoom sin mover el cursor también cambia la dirección: v guarda lo que abarca la línea.
  if (sucio.linea && (spanHash == null || Math.abs(span() - spanHash) > spanHash * 1e-4)) { spanHash = span(); guardarHash(); }
  if (sucio.linea || (BE.pintarLineaFija.claveV !== BE.viajeActual(BE.dondeEsta(E.t))?.id)) { sucio.linea = false; BE.pintarLineaFija(); }
  if (sucio.cursor) { sucio.cursor = false; BE.pintarCursor(); }
  if (sucio.mapa) { sucio.mapa = false; BE.pintarMapa(); }
  // Keep the date and map live. Lay out the unselected summary at a pause or release.
  if (E.scrubbing && !E.sel) cambios.panel = false;
  if (cambios.panel) { sucio.panel = false; pintarPanel(false); }
  if (sucio.etiquetas) {
    if (E.play || E.scrubbing) pintarEtiquetasDiferido();
    else {
      clearTimeout(etiquetasTimer);
      etiquetasTimer = 0;
      sucio.etiquetas = false;
      BE.pintarEtiquetas();
    }
  }
  for (const f of pintores) f(cambios);
  if (alturaFicha != null && !pendingCard) { $('#panel-cuerpo').scrollTop = alturaFicha; alturaFicha = null; }
}
let etiquetasTimer = 0;
function pintarEtiquetasDiferido() {
  if (etiquetasTimer) return;
  etiquetasTimer = setTimeout(() => { etiquetasTimer = 0; sucio.etiquetas = false; BE.pintarEtiquetas(); }, 150);
}

let avisoTimer = 0;
/** `corner`: in the bottom corner of the map, over what lies at its foot: the card or the reading on a phone, else the scale. */
function avisar(texto, ms = 3500, corner = false) {
  const a = $('#aviso');
  a.classList.toggle('aviso--corner', corner);
  if (corner) {
    const foot = a.parentElement.getBoundingClientRect().bottom, over = document.querySelectorAll(estrechaMarco() ? '#panel, #vista-lectura' : '.maplibregl-ctrl-bottom-right');
    a.style.setProperty('--foot', `${Math.max(0, ...[...over].filter((e) => e.offsetHeight).map((e) => foot - e.getBoundingClientRect().top))}px`);
  }
  a.textContent = texto; a.hidden = false;
  clearTimeout(avisoTimer);
  avisoTimer = setTimeout(() => { a.hidden = true; }, ms);
}
/** Takes a notice away before its time, when what it tells to do is over; not another one shown after it. */
function dismissNotice(text) {
  const a = $('#aviso');
  if (a.textContent === text) { clearTimeout(avisoTimer); a.hidden = true; }
}

// ---------------------------------------------------------------------------
// Teclado y eventos generales
// ---------------------------------------------------------------------------
/** Lo que se abre encima de la ficha, de lo más alto a lo más bajo. De aquí leen Escape, Atrás, las teclas del mapa y la
    presentación; añadir algo aquí basta para los cuatro. `q`: qué es; `open`: si está abierto, cuando no basta con que se vea;
    `close(inside)`: lo cierra y, con el foco dentro, lo devuelve a quien lo abrió; `popup`: un menú o una tarjeta de paso, que
    va antes que cualquier vista y que Atrás también cierra; `beside`: deja ver el mapa a su lado, y solo se queda con las
    teclas mientras el foco está dentro. Los `<dialog>` tienen el Escape del navegador. */
const OPEN = [
  { q: '#be-share-menu', popup: true, close: (inside) => BE.shareMenu.close(inside) },
  { q: '#resultados', popup: true, close(inside) { if (inside) $('#q').focus(); BE.cerrarResultados(); } },
  { q: '#estudio-menu', popup: true, close(inside) { const b = $('#estudio-boton'); b.click(); if (inside) b.focus(); } },
  { q: '#follow-list', popup: true, close: (inside) => BE.follow.closeList(inside) },
  { q: '#fechas-ayuda', popup: true, close: () => BE.closeHelp() },
  { q: '#linea-menu', popup: true, close: () => BE.closeLineMenu() },
  { q: '#grafo-tarjeta', popup: true, close: () => BE.grafo.cerrarTarjeta() },
  { q: '#lectura-elegir', popup: true, open: () => BE.lectura.choosing, close: (inside) => BE.lectura.closeChooser(inside) },
  { q: '#leyenda', get popup() { return estrechaMarco(); }, beside: true, open: () => BE.legend?.open, close: (inside) => BE.legend.close(inside) },
  { q: '#vista-lectura', beside: true, close: () => BE.lectura.cerrar() },
  { q: '#vista-conexion', close: (inside) => BE.conexion.leave(inside) },
  { q: '#vista-grafo', close: (inside) => BE.grafo.leave(inside) },
  { q: '#vista-sincronia', close: () => BE.sincronia.alternar(false) },
  { q: '#vista-ahora', beside: true, close: () => BE.cerrarAhora() },
  { q: '#linea', beside: true, open: () => BE.lineaAbierta() && !BE.lineaEstado.modoRegla && !BE.sincronia.abierta(), close: () => BE.ponerGrande(false, true) },   // en el teléfono; con la regla puesta, Escape es suyo, y la sincronía la tapa
];
const openNow = () => OPEN.filter((x) => $(x.q)?.checkVisibility() && (!x.open || x.open()));
const hasFocus = (x) => $(x.q).contains(document.activeElement);
/** El menú o la tarjeta de paso que está abierta, o null. */
const openPopup = () => { const x = openNow().find((y) => y.popup); return x ? $(x.q) : null; };
/** ¿Son para el mapa las teclas pulsadas en `t`? No desde un diálogo, un menú o una vista abiertos. */
const teclasDelMapa = (t) => !document.querySelector('dialog[open]') && !openNow().some((x) => !x.beside || $(x.q).contains(t));
/** Escape cierra una sola cosa: el menú de encima o, sin menús, la vista que tiene el foco o la de encima. Sin nada abierto, la
    ficha (abajo). En la presentación solo los menús: salir de ella es de recorridos.js. */
function closeTop(e) {
  if (e.key !== 'Escape' || BE.portada?.abierta || document.querySelector('dialog[open]')) return;
  const open = openNow(), showing = document.documentElement.classList.contains('be-presentando');
  if (BE.escapeForRuler() && !open.some((x) => x.popup)) return;   // measuring: Escape leaves the ruler first (linea.js), not a view that was open before it
  const top = open.find((x) => x.popup) || (showing ? null : open.find(hasFocus) || open[0]);
  if (!top) return;
  e.preventDefault(); e.stopImmediatePropagation();
  top.close(hasFocus(top));
}
/** Atrás, Adelante u otra dirección: los menús eran de la vista que se va. El foco vuelve a su botón o, si el botón se va
    con la ficha o con la vista, a la ficha nueva. */
function closePopups() {
  const popups = openNow().filter((x) => x.popup), focused = document.activeElement !== document.body;
  for (const x of popups) x.close(hasFocus(x));
  if (!popups.length || !focused) return;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (document.activeElement !== document.body) return;
    const card = $('#panel-cuerpo');
    (card.checkVisibility() ? card : $('#estudio-boton'))?.focus({ preventScroll: true });
  }));
}
function iniciarEventos() {
  window.addEventListener('keydown', closeTop, true);
  BE.conLetra(() => { beforePlace = ''; programar(); });   // con otra letra, la fecha y los botones miden otra cosa
  window.addEventListener('pagehide', () => {
    try { history.replaceState({ ...history.state, cardTop: { de: fichaDe, top: $('#panel-cuerpo').scrollTop } }, ''); } catch { /* sin historial */ }
  });
  document.addEventListener('click', (e) => {
    const cerrar = e.target.closest('[data-accion="cerrar"]');
    if (cerrar) { limpiarSeleccion(); return; }
    const s = e.target.closest('[data-sel]');
    // Las marcas de la línea de tiempo las elige linea.js: el cursor entra por donde se pulsó y un segundo clic suelta.
    // Se reconocen por su clase y su data-id, no por estar dentro de la línea: soltar una persona quita su carril, y la
    // marca pulsada ya no está en la página cuando el clic llega aquí.
    if (s && !s.closest('#resultados') && !s.matches('.m[data-id]')) {
      const sel = parseSel(s.dataset.sel);
      if (sel) {
        e.preventDefault();
        if (E.sel && E.sel.tipo === sel.tipo && E.sel.id === sel.id) { seleccionar(null, { mover: false, encuadrar: false }); return; }   // segundo clic: se deselecciona
        // Un lugar pulsado en el mapa no mueve el cursor ni el mapa, salvo que nada suyo caiga en la vista de la línea
        // (Edén pulsado en 1473 a.e.c.): entonces el cursor va a su primer hecho.
        const enMapa = sel.tipo === 'lugar' && s.closest('.maplibregl-marker');
        seleccionar(sel, enMapa ? { mover: !!BE.lugarFueraDeVista?.(sel.id), encuadrar: false } : {});
      }
    }
  });
  document.addEventListener('keydown', (e) => {
    if (BE.portada?.abierta) return;   // con la portada puesta, el sitio de detrás no recibe teclas
    const t = e.target;
    const enCampo = t.matches?.('input, textarea, select');
    if (e.key === 'Escape') { if (!$('#pista.modo-regla')) limpiarSeleccion(); return; }
    if (enCampo) return;
    if (e.key === '/' ) { e.preventDefault(); $('#q').focus(); return; }
    if (e.key === '?' && !e.altKey && !e.metaKey && !e.ctrlKey) {
      if (openPopup() || $('dialog[open]')) return;   // the keys are for that menu or that dialog
      e.preventDefault(); BE.openHelp(t === document.body ? null : t); return;
    }
    if (t.closest?.('.maplibregl-map') && !t.closest('.maplibregl-marker')) return;   // el mapa usa sus flechas
    // También desde la ficha: el foco está en ella después de elegir algo.
    if ((e.key === '+' || e.key === '-') && !e.altKey && !e.metaKey && !e.ctrlKey && !t.closest?.('.maplibregl-map') && BE.mapa.gl && teclasDelMapa(t)) {
      e.preventDefault(); BE.mapa.gl[e.key === '+' ? 'zoomIn' : 'zoomOut'](); return;
    }
    if (e.key === ' ' || e.code === 'Space') {
      // En la ficha (y en cualquier otra parte con texto) baja la página, como en todas; el tiempo echa a andar desde la línea o sin foco.
      if (t.matches?.('button, a, [role="button"]') || (t !== document.body && !t.closest?.('#linea'))) return;
      e.preventDefault(); alternarReproduccion(); return;
    }
    // Con Alt, ⌘ o Ctrl las flechas son del navegador (Alt + ← y ⌘ + ←, atrás): no mueven el cursor.
    if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !e.altKey && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      const dir = e.key === 'ArrowRight' ? 1 : -1;
      if (e.shiftKey) saltar(dir);
      else { setT(E.t + dir * span() / 40); asegurarVisible(E.t, false); }
    }
  });
  document.querySelectorAll('.modos [data-mapa]').forEach((b) => b.addEventListener('click', () => BE.ponerMapa(b.dataset.mapa)));
  document.querySelectorAll('[data-salto]').forEach((b) => b.addEventListener('click', () => {
    const destino = $(b.dataset.salto);
    if ($('#panel').inert && E.sel?.tipo === 'pasaje' && $('#panel').contains(destino)) { BE.lectura.focusTitle(); return; }   // lo que se lee es el capítulo
    // En el teléfono, con la hoja plegada, la ficha no se ve y no toma el foco: primero se despliega, como con el asa.
    if (destino && E.hojaPlegada && $('#panel').contains(destino)) plegarFicha(false);
    destino?.focus();
  }));
  $('#inicio').addEventListener('click', (e) => { e.preventDefault(); limpiarSeleccion(); plegarFicha(false); setT(T_INICIAL); E.vista = [...VISTA_INICIAL]; sucio.linea = true; BE.mapa.volverAlInicio(); });
  $('#leyenda-boton').addEventListener('click', () => {
    const abierta = $('#leyenda').classList.toggle('abierta');
    $('#leyenda-boton').setAttribute('aria-expanded', String(abierta));
  });
  // Tres alturas: plegada, media y alta. Un toque despliega la plegada y pasa de media a alta y de alta a media.
  $('#hoja-asa').addEventListener('click', () => {
    if (E.hojaPlegada) plegarFicha(false);
    else if (!cederLinea()) ponerMarco('hoja', hojaAlta() ? null : MARCOS.hoja.max());
  });
  $('#hoja-asa').addEventListener('keydown', (e) => {
    if (E.hojaPlegada && e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); plegarFicha(false); }
    else if (e.key === 'ArrowUp' && cederLinea()) { e.preventDefault(); e.stopPropagation(); }
    else if (!E.hojaPlegada && e.key === 'ArrowDown' && (leerMarco('hoja') ?? Infinity) <= MARCOS.hoja.min()) { e.preventDefault(); e.stopPropagation(); plegarFicha(true); }
    else if (!E.hojaPlegada) teclaMarco(e, 'hoja', false);
  });
  window.addEventListener('beforeprint', finishCard);   // the paper does not wait for the next frame
  window.addEventListener('hashchange', () => { if (location.hash !== ultimoHash) aplicarHash(false); });
}

// ---------------------------------------------------------------------------
// Marcos: la ficha y la línea de tiempo cambian de tamaño; el modo reunión tiene su botón
// ---------------------------------------------------------------------------
/** Cada tamaño es una variable de CSS en #app que se guarda en la sesión y se recorta a lo que cabe en la ventana.
    La línea ampliada y la sincronía (clases de #app, de linea.js y ahora.js) y la presentación ponen su propio tamaño:
    al activarlas manda el suyo; si después se arrastra, manda el arrastre; al quitarlas vuelve el guardado.
    En el móvil no hay ficha al lado: el asa de la hoja cambia su alto. */
const estrechaMarco = () => matchMedia('(max-width: 760px)').matches;
const altoLinea = () => $('#linea').offsetHeight || 250;
const ventanaBaja = () => innerHeight <= 500;
const MARCOS = {
  panel: { var: '--panel-w', sep: '#sep-panel', medir: () => $('#panel').offsetWidth, min: () => 300,
    // El mapa conserva al menos 480 px de ancho en escritorio (360 en la tableta), para que se lea lo que flota encima.
    max: () => Math.max(300, Math.min(760, innerWidth - (innerWidth > 900 ? 480 : 360))), texto: (v) => `Ficha de ${v} píxeles de ancho`,
    propio: () => document.documentElement.classList.contains('be-presentando') },
  linea: { var: '--timeline-h', sep: '#sep-linea', medir: altoLinea, min: () => 132 + (estrechaMarco() && $('#follow').checkVisibility() ? $('#follow').offsetHeight : 0),
    max: () => Math.max(132, innerHeight - (estrechaMarco() ? 56 + 150 : 60 + 280)), texto: (v) => `Línea de tiempo de ${v} píxeles de alto`,
    propio: () => /\b(linea-grande|con-sincronia)\b/.test($('#app').className) },
  hoja: { var: '--hoja-h', medir: () => $('#panel').offsetHeight, min: () => 96,
    // En una ventana baja la barra mide menos y el mapa cede más (css/base.css, --hoja-max).
    max: () => Math.max(96, innerHeight - altoLinea() - (ventanaBaja() ? 48 + 16 : 56 + 40)), propio: () => false },
};
/** En el teléfono, con la línea abierta la ficha enseña solo su nombre: subirla pliega la línea y le devuelve su sitio.
    Devuelve los píxeles que deja libres, o 0 si no estaba abierta. */
function cederLinea() {
  if (!BE.lineaAbierta()) return 0;
  const antes = altoLinea();
  BE.ponerGrande(false, true);
  return antes - altoLinea();
}
const CLAVE_MARCO = 'biblical-atlas:marco:';
// Con la línea y la ficha muy grandes, el mapa se queda sin sitio para la tarjeta del suceso y la leyenda a la vez: ni
// una encima de la otra (unos 400 px de alto) ni una al lado de la otra (unos 720 de ancho). Entonces la tarjeta se quita
// (mapa.css, .mapa-bajo): lo que cuenta ya está en la línea y en la ficha, y la leyenda hace falta para leer el mapa.
const vigilarTapas = () => {
  const m = $('#mapa').getBoundingClientRect();
  $('#app').classList.toggle('mapa-bajo', m.height < 400 && m.width < 720);
};
const tapasObs = new ResizeObserver(vigilarTapas);
tapasObs.observe($('#mapa'));
// arranque: al cargar la página, un tamaño arrastrado en esta sesión gana a la clase (la línea abre alta en la pantalla
// ancha, y recargar no debe tirar lo que se arrastró). Después, poner o quitar la clase vuelve a mandar, como siempre.
const marco = Object.fromEntries(Object.keys(MARCOS).map((k) => [k, { propio: false, manda: 'nuestro', arranque: true }]));
function leerMarco(k) { try { const v = parseFloat(sessionStorage.getItem(CLAVE_MARCO + k)); return Number.isFinite(v) ? v : null; } catch { return null; } }
function guardarMarco(k, v) { try { if (v == null) sessionStorage.removeItem(CLAVE_MARCO + k); else sessionStorage.setItem(CLAVE_MARCO + k, String(Math.round(v))); } catch { /* sin almacenamiento */ } }
/** Pone en #app el tamaño guardado, salvo que mande el de una clase, y actualiza el separador. */
function aplicarMarco(k) {
  const m = MARCOS[k], app = $('#app'), st = marco[k];
  const propio = m.propio();
  if (propio !== st.propio) { st.propio = propio; st.manda = propio && !(st.arranque && leerMarco(k) != null) ? 'clase' : 'nuestro'; }
  const v = leerMarco(k);
  if (v == null || st.manda === 'clase') app.style.removeProperty(m.var);
  else app.style.setProperty(m.var, `${Math.round(clamp(v, m.min(), m.max()))}px`);
  if (k === 'hoja') nombrarAsa();
  if (k === 'panel') {
    const fuera = fichaFuera();
    if (fuera) app.style.setProperty(m.var, '0px');
    $('#panel').inert = fuera;
  }
  const sep = m.sep && $(m.sep);
  if (sep) {
    const ahora = Math.round(m.medir());
    sep.setAttribute('aria-valuemin', String(Math.round(m.min())));
    sep.setAttribute('aria-valuemax', String(Math.round(m.max())));
    sep.setAttribute('aria-valuenow', String(ahora));
    sep.setAttribute('aria-valuetext', m.texto(ahora));
  }
}
/** La ficha se pliega en el teléfono (queda su asa) y en la tableta en vertical (el mapa toma su ancho). */
const conPliegue = () => matchMedia('(max-width: 900px)').matches;
const fichaPlegada = () => E.hojaPlegada && conPliegue();
/** ¿Está la ficha fuera de la pantalla, con su ancho para el mapa? Plegada en la tableta, o en lo ancho cuando se lee un
    capítulo y todavía no se ha pulsado nada de él: no hay ficha que enseñar. */
const fichaFuera = () => (conPliegue() ? E.hojaPlegada && !estrechaMarco() : E.sel?.tipo === 'pasaje');
const hojaAlta = () => (leerMarco('hoja') ?? 0) > (innerHeight * (ventanaBaja() ? 0.46 : 0.36) + MARCOS.hoja.max()) / 2;
function plegarFicha(on) {
  E.hojaPlegada = on;
  // Arrastrada hasta casi nada antes de plegarla, vuelve a su altura de siempre: con el nombre a la vista.
  if (!on && (leerMarco('hoja') ?? Infinity) < 160) guardarMarco('hoja', null);
  $('#panel').classList.toggle('plegada', on);
  for (const k of ['panel', 'hoja']) aplicarMarco(k);
  sucio.linea = sucio.etiquetas = sucio.panel = true; programar();
}
/** Lo que hará pulsar el asa. */
function nombrarAsa() {
  $('#hoja-asa').setAttribute('aria-expanded', String(!E.hojaPlegada));
  $('#hoja-asa').setAttribute('aria-label', E.hojaPlegada ? BE.t('sheet.open', 'Desplegar la ficha') : hojaAlta() && !BE.lineaAbierta() ? BE.t('sheet.half', 'Bajar la ficha a media altura') : BE.t('sheet.high', 'Subir la ficha'));
}
/** Tamaño elegido a mano (arrastre o teclado); null vuelve al de siempre. */
function ponerMarco(k, v) {
  const m = MARCOS[k];
  guardarMarco(k, v == null ? null : clamp(v, m.min(), m.max()));
  marco[k].manda = 'nuestro';
  aplicarMarco(k);
  sucio.linea = sucio.etiquetas = true; programar();
}
/** Arrastre con ratón, lápiz o dedo. Un arrastre de verdad no cuenta además como clic (el asa de la hoja pliega con un clic). */
function arrastrarMarco(asa, k) {
  const m = MARCOS[k];
  let inicio = null;
  asa.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || (asa.id === 'linea-alto' && estrechaMarco())) return;   // en el teléfono solo abre y pliega (linea.js)
    inicio = { x: e.clientX, y: e.clientY, v: m.medir(), movido: false };
    try { asa.setPointerCapture(e.pointerId); } catch { /* puntero sintético */ }
  });
  asa.addEventListener('pointermove', (e) => {
    if (!inicio) return;
    const dx = e.clientX - inicio.x, dy = e.clientY - inicio.y;
    if (!inicio.movido && Math.hypot(dx, dy) < 4) return;
    if (!inicio.movido) { inicio.movido = true; asa.classList.add('arrastrando'); document.documentElement.classList.add('marco-arrastrando'); if (k === 'hoja' && dy < 0) inicio.v += cederLinea(); }
    e.preventDefault();
    const v = inicio.v - (k === 'panel' ? dx : dy);   // hacia la izquierda, ficha más ancha; hacia arriba, más alto
    // Se despliega al tirar de ella, y la hoja se pliega al bajarla del todo.
    const plegada = k === 'linea' ? E.hojaPlegada : k === 'hoja' ? v < m.min() - 10 : false;
    if (plegada !== E.hojaPlegada) plegarFicha(plegada);
    if (!plegada || k === 'linea') ponerMarco(k, v);
  });
  const soltar = () => {
    if (!inicio) return;
    if (inicio.movido) { asa.dataset.arrastrado = '1'; setTimeout(() => { delete asa.dataset.arrastrado; }, 0); }
    inicio = null;
    asa.classList.remove('arrastrando'); document.documentElement.classList.remove('marco-arrastrando');
  };
  asa.addEventListener('pointerup', soltar);
  asa.addEventListener('pointercancel', soltar);
  asa.addEventListener('click', (e) => { if (asa.dataset.arrastrado) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
}
/** Flechas: 20 px (80 con Mayúsculas); Inicio y Fin, el mínimo y el máximo; Intro, el de siempre (en un botón, Intro
    lo pulsa). */
function teclaMarco(e, k, conIntro) {
  if (e.altKey || e.metaKey || e.ctrlKey) return;   // Alt + ← y ⌘ + ←: atrás del navegador
  const m = MARCOS[k];
  const flechas = k === 'panel' ? { ArrowLeft: 1, ArrowRight: -1 } : { ArrowUp: 1, ArrowDown: -1 };
  let v;
  if (e.key in flechas) v = m.medir() + flechas[e.key] * (e.shiftKey ? 80 : 20);
  else if (e.key === 'Home') v = m.min();
  else if (e.key === 'End') v = m.max();
  else if (e.key === 'Enter' && conIntro) v = null;
  else return;
  e.preventDefault(); e.stopPropagation();
  ponerMarco(k, v);
}
function iniciarMarcos() {
  for (const k of ['panel', 'linea']) {
    const m = MARCOS[k], sep = $(m.sep);
    arrastrarMarco(sep, k);
    sep.addEventListener('dblclick', () => { ponerMarco(k, null); avisar(k === 'panel' ? 'La ficha vuelve a su ancho de siempre.' : 'La línea de tiempo vuelve a su alto de siempre.', 2000); });
    sep.addEventListener('keydown', (e) => teclaMarco(e, k, true));
  }
  arrastrarMarco($('#hoja-asa'), 'hoja');
  // Con el dedo, la raya de 10 px entre el mapa y la línea no es una diana: en su lugar, un botón de 44 px en la barra
  // de la línea (css/tactil.css) que se arrastra igual y que, pulsado, amplía la línea o la devuelve (be-f1w).
  const alto = $('#linea-alto');
  if (alto) {
    arrastrarMarco(alto, 'linea');
    alto.addEventListener('click', () => BE.alternarGrande?.());
    alto.addEventListener('keydown', (e) => { if (!estrechaMarco()) teclaMarco(e, 'linea', false); });
  }
  const recalcular = () => { for (const k of Object.keys(MARCOS)) aplicarMarco(k); };
  recalcular();
  new MutationObserver(recalcular).observe($('#app'), { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(recalcular).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  window.addEventListener('resize', recalcular);
  iniciarReunion();
}
/** Una preferencia de lectura (be-reunion, be-letra-grande): la clase en <html> y su clave en este navegador. Es la única
    que las escribe: la luna de la barra, el menú «Estudio» y la portada pasan por aquí. Sin datos todavía (la portada
    puede cambiarlas antes), no hay nada que repintar. */
function ponerPreferencia(nombre, on) {
  document.documentElement.classList.toggle(`be-${nombre}`, on);
  try { localStorage.setItem(`biblical-atlas:pref:${nombre}`, on ? '1' : '0'); } catch { /* sin almacenamiento */ }
  if (BE.D) { sucio.etiquetas = sucio.panel = sucio.linea = sucio.mapa = true; programar(); }
}
/** Modo reunión (D-02): solo el botón de la barra lo pone y lo quita (be-68c.2). recorridos.js lee la preferencia al arrancar. */
function iniciarReunion() {
  const b = $('#reunion-boton'), raiz = document.documentElement;
  const pintarBoton = () => {
    const on = raiz.classList.contains('be-reunion');
    b.setAttribute('aria-pressed', String(on));
    b.title = on ? 'Salir del modo reunión: vuelve el fondo claro' : 'Modo reunión: fondo oscuro, brillo bajo y sin animaciones';
  };
  b.addEventListener('click', () => {
    const on = !raiz.classList.contains('be-reunion');
    ponerPreferencia('reunion', on);
    avisar(on ? 'Modo reunión: fondo oscuro y sin animaciones.' : 'Fondo claro de nuevo.', 2000);
  });
  new MutationObserver(pintarBoton).observe(raiz, { attributes: true, attributeFilter: ['class'] });
  pintarBoton();
  // De vuelta con Atrás, el navegador puede dar el mapa tal como se dejó, y en el calendario o en «Acerca de» se cambió la
  // elección (js/tema.js hace lo mismo allí). Lo que no está guardado se queda como está.
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    for (const nombre of ['letra-grande', 'reunion']) {
      let v = null;
      try { v = localStorage.getItem(`biblical-atlas:pref:${nombre}`); } catch { /* sin almacenamiento */ }
      if (v !== null && (v === '1') !== document.documentElement.classList.contains(`be-${nombre}`)) ponerPreferencia(nombre, v === '1');
    }
  });
}

// ---------------------------------------------------------------------------
// Arranque
// ---------------------------------------------------------------------------
/** BE.inicios: funciones que se llaman una vez, con los datos ya cargados, antes de leer la dirección. */
const inicios = [];
/** BE.arrancado: se cumple cuando el sitio ya contesta, o cuando los datos no llegaron. Lo espera offline.js. */
let yaArranco;
BE.arrancado = new Promise((ok) => { yaArranco = ok; });
async function iniciar() {
  const box = window.atlasTyped?.(), typed = () => box?.dispatchEvent(new Event('input', { bubbles: true }));
  typed();
  try { await arrancar(); } finally { yaArranco(); window.atlasFonts?.add(); }
  if (box?.id === 'q') typed();   // la caja de arriba contesta desde que hay datos
}
async function arrancar() {
  // La clase de ficha que pide el enlace, ya: de ella sale el alto de la hoja en el teléfono, y no cambia al llegar los datos.
  $('#app').dataset.card = /[#&]sel=([a-z]+):/.exec(location.hash)?.[1] || '';
  iniciarMarcos();
  try {
    const datos = await BE.chunks.start();
    await BE.idioma?.apply(datos);   // language.js: los textos del idioma de quien lee, encima de los datos
    // BE.D dice a los demás que ya se puede contestar: de aquí a las primeras pinturas no se espera a nada más.
    BE.D = datos;
    BE.VIDEOS = ES_FILE ? null : undefined;   // la lista llega con la primera ficha que la lee (pedirVideos)
  } catch (err) {
    // Las mismas palabras y el mismo botón que la portada (fresh.js). Solo quien lo abre desde su ordenador lee cómo hacerlo.
    const local = ES_FILE ? `<p class="be-card__body">${esc(err.message)} Mira site/README.md para abrir el sitio en local.</p>` : '';
    $('#panel-cuerpo').innerHTML = `<section class="be-card"><div class="be-card__pad"><p role="alert">${BE.t('start.failed', 'No se ha podido abrir el mapa.')}</p>${local}<button type="button" class="be-btn" data-atlas-reload>${BE.t('start.retry', 'Volver a intentarlo')}</button></div></section>`;
    // La portada, si está puesta, lo dice en su sitio y ofrece volver a intentarlo (portada.js).
    BE.fallo = err;
    BE.alFallar?.(err);
    return;
  }
  const D = BE.D;
  BE.L = D.lugares || {}; BE.PERS = D.personas || {};
  D.eventos = D.eventos || []; D.periodos = D.periodos || [];
  BE.P = BE.prepararParadas();
  iniciarEventos();
  BE.iniciarBusqueda();
  BE.iniciarLinea();
  BE.mapa.iniciar();
  for (const f of inicios) f();
  if (matchMedia('(max-width: 760px)').matches) E.vista = [E.t - 5, E.t + 7];
  aplicarHash(true);
  if (BE.lineaEstado.arrival) BE.foldLineFor(BE.lineaEstado.arrival);   // «linea=grande» in a shared link opened it again
  BE.historia?.llegar();   // una recarga o la vuelta desde otra página: la marca pulsada de esta entrada
  if (!BE.portada?.abierta) BE.mapa.montar();   // con la portada puesta, el mapa espera a que se quite (portada.js)
  setTimeout(() => { for (const st of Object.values(marco)) st.arranque = false; }, 0);
  window.__be = {
    E, P: BE.P, D, BE, dondeEsta: BE.dondeEsta, donde: BE.donde, ventana: BE.ventana, ventanaCarta: BE.ventanaCarta, ventanaEvento: BE.ventanaEvento,
    setT, seleccionar, ponerMapa: BE.ponerMapa, get map() { return BE.mapa.gl; },
  };
}

// ---------------------------------------------------------------------------
// Viajes: quién los hace y quién acompaña
// ---------------------------------------------------------------------------
// Quién hace cada viaje. Un viaje sin `persona` es de Pablo, como dice el esquema de los datos. Un viaje
// de grupo (`persona: null` y `grupo`, como el Arca por Filistea) es su propio dueño, `grupo:<id del viaje>`: sus
// paradas se calculan como las de una persona, pero no tiene ficha, marcador ni carril. Viven aquí, y no en
// trayectorias.js, porque el mapa y las fichas las usan y base.js se carga antes que todos.
const duenoViaje = (v) => v.persona || (v.grupo ? `grupo:${v.id}` : 'pablo');
const esGrupo = (dueno) => String(dueno).startsWith('grupo:');
/** Nombre de quien hace el viaje: la persona, el texto del grupo («el Arca del pacto») o Pablo. Con `mayuscula`, el
    del grupo empieza en mayúscula, para un rótulo. */
function nombreDueno(v, mayuscula = false) {
  if (v.persona) return BE.PERS[v.persona]?.nombre || v.persona;
  if (v.grupo) return mayuscula ? v.grupo[0].toUpperCase() + v.grupo.slice(1) : v.grupo;
  return 'Pablo';
}
/** Nombre de un dueño de viajes (una persona o `grupo:<id>`), para la leyenda del mapa. */
function nombreDeDueno(dueno) {
  if (!esGrupo(dueno)) return BE.PERS[dueno]?.nombre || dueno;
  const v = (BE.D.viajes || []).find((x) => x.id === dueno.slice(6));
  return v ? nombreDueno(v, true) : dueno;
}
/** Acompañantes de un viaje: los ids de `companeros`. Quien tiene tramos en `tramos_companeros` ({ persona, desde,
    hasta }) va solo de la parada desde a la parada hasta; los demás, en todo el viaje. Con `orden`, solo los que van
    en esa parada. Ids sin repetir, en el orden de los datos. */
function acompanantes(v, orden = null) {
  const tramos = v?.tramos_companeros || [];
  return [...new Set(v?.companeros || [])].filter((id) => {
    if (orden == null) return true;
    const ts = tramos.filter((c) => c.persona === id);
    return !ts.length || ts.some((c) => enTramo(v, c, orden));
  });
}
/** Destinos en paralelo (`branches_from`, README de la investigación, «Viajes»): Map(orden → orden de la parada de la
    que se llega a ella, o null en la primera). Una parada con `branches_from` sale de la que nombra; las demás siguen a
    la anterior que no lo lleva. Sin la clave, cada parada sigue a la anterior, como siempre. */
const conRamas = (v) => (v?.paradas || []).some((p) => p.branches_from != null);
function anterioresParada(v) {
  const out = new Map();
  let tronco = null;
  for (const p of [...(v?.paradas || [])].sort((a, b) => a.orden - b.orden)) {
    if (p.branches_from == null) { out.set(p.orden, tronco); tronco = p.orden; } else out.set(p.orden, p.branches_from);
  }
  return out;
}
/** ¿Va en la parada `orden` quien tiene el tramo {desde, hasta}? Sin destinos en paralelo, las paradas de desde a hasta;
    con ellos, las de la ruta de desde a hasta, que sigue una sola rama (validate.py, validar_viaje). */
function enTramo(v, c, orden) {
  if (!conRamas(v)) return c.desde <= orden && orden <= c.hasta;
  const ant = anterioresParada(v), vistas = new Set();
  for (let x = c.hasta; x != null && !vistas.has(x); x = ant.get(x)) {
    vistas.add(x);
    if (x === c.desde) return vistas.has(orden);
  }
  return false;
}
/** Los destinos en paralelo de un viaje, agrupados por la parada de la que salen: [{ desde, destinos }], con las paradas
    de los datos en su orden. Vacío en un viaje sin `branches_from`. */
function destinosParalelos(v) {
  const por = new Map();
  for (const p of [...(v?.paradas || [])].sort((a, b) => a.orden - b.orden)) {
    if (p.branches_from == null) continue;
    if (!por.has(p.branches_from)) por.set(p.branches_from, []);
    por.get(p.branches_from).push(p);
  }
  return [...por].map(([o, destinos]) => ({ desde: (v.paradas || []).find((p) => p.orden === o), destinos }));
}
/** «Desde Samaria se llega a la vez a Halá, Habor y Media», una frase por cada parada de la que salen destinos en
    paralelo. Lo dicen la ficha del viaje y la de cada uno de esos destinos. */
function frasesParalelos(v) {
  const nombre = (p) => BE.L?.[p?.lugar]?.nombre || p?.lugar || '';
  const lista = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}` : xs[0] || '');
  return destinosParalelos(v).map(({ desde, destinos }) => ({ desde, destinos,
    texto: `Desde ${nombre(desde)} se llega a la vez a ${lista(destinos.map(nombre))}: el grupo se reparte y el texto no da orden entre esos destinos.` }));
}

/** Less movement: the system asks for it, or the dark background of a meeting is on. */
const reducido = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('be-reunion');
Object.assign(BE, {
  // utilidades
  reducido,
  MESES, ES_FILE, T_INICIAL, VISTA_INICIAL, EXTERNO, ponerLibros, norm, esc, $, clamp, fmtAnio, fmtCursor, fmtDia, tramo, fechaCorta,
  libro, citas, mercY, latDeY, interpolar, duenoViaje, esGrupo, nombreDueno, nombreDeDueno, acompanantes,
  conRamas, anterioresParada, destinosParalelos, frasesParalelos,
  // estado, registro y selección
  E, tipo, tipos: TIPOS, existe, parseSel, selTexto, implicados, momentoDe, nombreSel, seleccionar, limpiarSeleccion, plegarFicha, fichaPlegada, cederLinea,
  // cursor, reproducción, dirección y pintado
  openPopup, sucio, programar, setT, span, asegurarVisible, reproducir, alternarReproduccion, saltar, guardarHash, escribirHash, copiarEnlace, direccionPublica, textoHash, aplicarHash, parametros,
  pintarPanel, otraVezVideos, pintores, inicios, avisar, dismissNotice, ponerPreferencia,
});
// Con defer, DOMContentLoaded llega cuando ya se han ejecutado todos los scripts de site/js/: todos los tipos están registrados.
document.addEventListener('DOMContentLoaded', iniciar);
})();
