/* biblical-atlas · mapa: MapLibre, relieve antiguo y actual en cuatro extensiones (mundo, Mediterráneo, Israel,
   Jerusalén), cortina, rutas de todos los viajes, arcos de cartas con un color por escritor, los sitios propuestos de un lugar
   desconocido con un «?», hallazgos, marcas de lugar con nombre por época, filtradas por fecha y agrupadas, marcador de Pablo,
   etiquetas sin solapes, capas y filtros guardados en la dirección, nombres del encuadre, leyenda y
   tarjeta «Mientras tanto».
   Dueño durante el reparto: app-mapa. Interfaz fija para los demás: BE.mapa.resaltar(ids) y BE.mapa.encuadrar(ids). */
'use strict';
(() => {
const BE = window.BE;
const { E, sucio, programar, esc, $, clamp, tramo, fechaCorta, mercY, latDeY, ES_FILE, seleccionar, setT, asegurarVisible, guardarHash, avisar } = BE;

// ---------------------------------------------------------------------------
// Mapas base: cuatro extensiones del kit reproyectadas a Web Mercator (ver site/README.md). De menos a más detalle:
// el mundo bíblico siempre; el Mediterráneo, la tierra de Israel y Jerusalén aparecen al acercarse, encima del anterior.
// El mundo cubre todos los lugares y candidatos con margen, y el mapa no deja salir de él (maxBounds). Llega hasta
// 40° S para que en el móvil, con la hoja abierta, los candidatos de Ofir quepan por encima de ella sin ver el borde.
// ---------------------------------------------------------------------------
const BASES = [
  { id: 'mundo', ext: { oeste: -20, este: 100, sur: -40, norte: 58 }, zoom: null },
  { id: 'mediterraneo', ext: { oeste: 10, este: 44, sur: 28, norte: 44 }, zoom: [4.3, 5] },
  { id: 'israel', ext: { oeste: 33.9, este: 36.9, sur: 29.4, norte: 33.7 }, zoom: [6.7, 7.4] },
  { id: 'jerusalen', ext: { oeste: 35.10, este: 35.36, sur: 31.68, norte: 31.86 }, zoom: [10, 10.8] },
];
const esquinas = (e) => [[e.oeste, e.norte], [e.este, e.norte], [e.este, e.sur], [e.oeste, e.sur]];
const urlBase = (b, estilo) => `maps/${b.id}-${estilo}.webp`;
const opacidadGL = (b) => (b.zoom ? ['interpolate', ['linear'], ['zoom'], b.zoom[0], 0, b.zoom[1], 1] : 1);
const opacidadEn = (b, z) => (b.zoom ? clamp((z - b.zoom[0]) / (b.zoom[1] - b.zoom[0]), 0, 1) : 1);
const MUNDO = BASES[0].ext;
const ZOOM_MAX = 14;                  // alrededor de Jerusalén el relieve propio aguanta hasta aquí
const ESTILO_ACTUAL = 'https://tiles.openfreemap.org/styles/positron';
// Lo que las licencias piden ver en el mapa. La lista completa, con cada licencia, está en acerca.html#gracias.
// OpenFreeMap, OpenMapTiles y OpenStreetMap los añade MapLibre por su cuenta cuando se ve el mapa actual.
const ATRIBUCION = 'Coordenadas: <a href="https://www.openbible.info/geo/" target="_blank" rel="noopener">OpenBible.info</a> (<a href="https://creativecommons.org/licenses/by/4.0/deed.es" target="_blank" rel="noopener">CC BY 4.0</a>) · Relieve: Natural Earth, USGS, NOAA, Copernicus, Mapzen · <a href="acerca.html#gracias">Créditos</a>';
const MAYORES = new Set(['roma', 'jerusalen', 'antioquia-de-siria', 'efeso', 'corinto', 'atenas', 'filipos', 'tesalonica', 'babilonia']);
const REGION = new Set(['region', 'provincia', 'pais', 'reino', 'desierto', 'llanura', 'valle']);
const AGUA = new Set(['mar', 'lago', 'rio', 'manantial', 'pozo']);
const estrecha = () => matchMedia('(max-width: 760px)').matches;
let map = null, mapaListo = false, capasBase = [], estiloReserva = false;

// De Cerdeña a Mesopotamia y de Egipto al mar Negro: al abrir se ve la región entera, no solo el Egeo (con
// [[19.2, 34], [37.2, 42.2]] el mapa abría tan cerca que no se sabía dónde quedaba lo que se miraba). A 1440 × 900 abre
// en el zoom 4,2, antes de que el relieve del Mediterráneo empiece a fundirse (4,3): la primera vista pide una sola
// imagen, la del mundo (fondos.test.mjs). En el teléfono, mostrarPablo no pasa de ZOOM_MOVIL por lo mismo.
const ENCUADRE_INICIAL = [[10, 28], [46, 45.5]];
const ZOOM_MOVIL = 4.2;
/** Al encuadrar una persona, un periodo o una época, la caja se ensancha hasta AIRE veces alrededor de su centro (unos
    0,85 niveles de zoom): se ve la región que la rodea y no solo sus lugares pegados a los bordes. Una caja grande ya
    enseña su región: el aire baja con su diagonal y desaparece a los AIRE_KM km (Ofir y la India en tiempos de
    Salomón). En el teléfono, el mapa que queda sobre la hoja es pequeño y con todo el aire se iba al zoom mínimo: allí
    es AIRE_MOVIL. */
const AIRE = 1.8, AIRE_MOVIL = 1.4, AIRE_KM = 3000;
/** La caja [[oeste, sur], [este, norte]] ensanchada alrededor de su centro, en Mercator (como la ve el mapa). */
function conAire(caja) {
  const [[o, s], [e, n]] = caja;
  const f = 1 + ((estrecha() ? AIRE_MOVIL : AIRE) - 1) * clamp(1 - diagonalKm(caja) / AIRE_KM, 0, 1);
  const cx = (o + e) / 2, dx = ((e - o) / 2) * f;
  const ys = mercY(s), yn = mercY(n), cy = (ys + yn) / 2, dy = ((yn - ys) / 2) * f;
  return [[Math.max(MUNDO.oeste, cx - dx), Math.max(MUNDO.sur, latDeY(cy - dy))], [Math.min(MUNDO.este, cx + dx), Math.min(MUNDO.norte, latDeY(cy + dy))]];
}
let resaltadoMapa = null;           // Set de ids que pide BE.mapa.resaltar; null: manda la selección
let vecinosMapa = null;             // Set: los lugares de la parada de antes y la de después de un recorrido (resaltar)
let conFoco = true;                 // false: el reparto de fuera de una ruta también en ella, para compararlo (BE.mapa.conFoco)

/** Visibilidad y tramo de zoom de una capa base de OpenFreeMap según el modo del mapa: en «antiguo» todo va oculto;
    en «actual» salen los países a su zoom natural y algunas ciudades y pueblos al acercar; en «cortina» los países
    quedan fuera para no chocar con las regiones antiguas. */
function capaEnModo(id, modo, minzoom = 0, maxzoom = 24) {
  const min = minzoom ?? 0, max = maxzoom ?? 24;
  if (modo === 'antiguo') return { visible: false, min, max };
  if (/^(highway|road_|airport|label_other|label_village|label_state|poi|housenumber|aeroway|building)/.test(id)) return { visible: false, min, max };
  if (/^label_country/.test(id)) return modo === 'actual' ? { visible: true, min, max } : { visible: false, min, max };
  if (id === 'label_city_capital') return { visible: true, min: Math.max(6, min), max };
  if (id === 'label_city') return { visible: true, min: Math.max(8, min), max };
  if (id === 'label_town') return { visible: true, min: Math.max(10, min), max };
  return { visible: true, min, max };
}
const marcasLugar = new Map();       // id → { marker, el, l, clase, hoy }
const marcasCarta = new Map();       // clave de arco → { marker, el }
const marcasCand = new Map();        // 'lugar|i' → { marker, el, pos }: los «?»
const marcasHallazgo = new Map();    // lugar → { marker, el }
const marcasViajero = new Map();     // persona → { marker, el }
const marcasGrupo = [];              // burbujas de agrupación
let marcaPablo = null;
let imgsDom = [];                    // desde file://: [{ img, base }]
let cortina = null;                  // [{ base, canvas, ctx, img, fuente }]

// ---------------------------------------------------------------------------
// Capas y filtros (M-20, M-03, C-03, C-09): se guardan en la dirección
// ---------------------------------------------------------------------------
const CAPAS = [
  ['viajes', 'Viajes'], ['cartas', 'Cartas'], ['hallazgos', 'Hallazgos'],
  ['pendientes', 'Pendiente de verificar'],
];
const NOMBRES = [['ambos', 'Los dos donde ayuda'], ['antiguos', 'Solo antiguos'], ['actuales', 'Solo actuales']];
const F = BE.filtros = { capas: Object.fromEntries(CAPAS.map(([k]) => [k, true])), nombres: 'ambos', nivel1: false, todasCartas: false };
BE.parametros.push(
  { nombre: 'ocultas', escribir: () => CAPAS.filter(([k]) => !F.capas[k]).map(([k]) => k).join(','), leer: (v) => { const off = new Set(String(v || '').split(',')); for (const [k] of CAPAS) F.capas[k] = !off.has(k); filtrosCambiados(false); } },
  { nombre: 'nombres', escribir: () => (F.nombres === 'ambos' ? null : F.nombres), leer: (v) => { F.nombres = NOMBRES.some(([k]) => k === v) ? v : 'ambos'; filtrosCambiados(false); } },
  { nombre: 'nivel', escribir: () => (F.nivel1 ? '1' : null), leer: (v) => { F.nivel1 = v === '1'; filtrosCambiados(false); } },
  // La pregunta de la portada «¿Desde dónde escribió Pablo cada carta?» las enseña todas. También los enlaces de antes con
  // «hasta» o «personas», para que no les falte ninguna. Apagar y encender «Cartas» vuelve a las cercanas a la fecha.
  { nombre: 'cartas', escribir: () => (F.todasCartas ? 'todas' : null), leer: (v) => { F.todasCartas = /^(todas|hasta|personas)$/.test(v || ''); filtrosCambiados(false); } },
);
/** Tras cambiar un filtro: repinta el mapa, la ficha y el menú, y lo guarda en la dirección. */
function filtrosCambiados(guardar = true) {
  pintarMapa.claveCartas = null; claveDesconocidos = ''; pintarLeyenda.clave = null; pintarHallazgos.clave = null;
  sucio.mapa = sucio.etiquetas = true;
  if (mapaListo) aplicarRelieve();
  pintarMenuCapas();
  if (guardar) { BE.pintarPanel(true); guardarHash(); }
  programar();
}

// ---------------------------------------------------------------------------
// Colores calculados (D-09): viajes por persona y orden, cartas por escritor. Tonos con claridad distinta y
// nunca solos: lo incierto va discontinuo, lo pendiente con borde de trazos. Las listas viven en
// site/kit/tokens.css (--viajes, --cartas) y se leen una vez al cargar; la de aquí es la misma, por si falta el CSS.
// ---------------------------------------------------------------------------
const cssVar = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const leerLista = (v, def) => { const s = cssVar(v); return s ? s.split(/\s*,\s*/) : def; };
const PALETA = leerLista('--viajes', ['#b34962', '#357589', '#805da8', '#6b445c', '#a75733', '#2f5085', '#756f19', '#654b2f', '#803b37', '#91615b']);
const PALETA_ESCRITOR = leerLista('--cartas', ['#1f3b30', '#b34962', '#a75733', '#805da8', '#6b445c', '#756f19', '#2f5085']);
const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const claveFecha = (f) => [f?.desde ?? 1e6, f?.hasta ?? 1e6];
let coloresViaje = null, coloresEscritor = null;
/** Pablo lleva un color por viaje, en orden. Cualquier otra persona, un solo color para todos sus viajes, distinto del
    de las personas (y de los viajes de Pablo) cuyos viajes se dibujan a la vez que alguno de los suyos: así, con Saúl,
    David y Samuel en el mapa, cada color es una persona. Se reparte por orden de su primer viaje; si las diez tintas
    están cogidas, repite la suya de siempre. */
function calcularColores() {
  coloresViaje = new Map();
  const porPersona = new Map();
  for (const v of BE.D.viajes) { const p = BE.duenoViaje(v); if (!porPersona.has(p)) porPersona.set(p, []); porPersona.get(p).push(v); }
  const orden = (a, b) => claveFecha(a.fecha)[0] - claveFecha(b.fecha)[0] || claveFecha(a.fecha)[1] - claveFecha(b.fecha)[1] || a.id.localeCompare(b.id);
  // Toda la fecha de cada viaje, con un año de margen: contiene la ventana en que la capa «Viajes» lo dibuja (viajeEnEpoca).
  const tramoDibujo = (v) => { const tr = tramo(v.fecha); return tr ? [tr[0], tr[1] + 1] : null; };
  const ocupados = [];   // [tramo, índice de la tinta]
  (porPersona.get('pablo') || []).sort(orden).forEach((v, i) => {
    coloresViaje.set(v.id, PALETA[i % PALETA.length]);
    const tr = tramoDibujo(v);
    if (tr) ocupados.push([tr, i % PALETA.length]);
  });
  const otras = [...porPersona.entries()].filter(([p]) => p !== 'pablo').map(([p, vs]) => [p, vs.sort(orden)])
    .sort((a, b) => orden(a[1][0], b[1][0]) || a[0].localeCompare(b[0]));
  for (const [p, vs] of otras) {
    const trs = vs.map(tramoDibujo).filter(Boolean);
    const cogidas = new Set(ocupados.filter(([t]) => trs.some((x) => x[0] < t[1] && t[0] < x[1])).map(([, k]) => k));
    const propia = 3 + (hash(p) % (PALETA.length - 3));
    let k = propia;
    for (let d = 0; d < PALETA.length; d++) { const c = (propia + d) % PALETA.length; if (!cogidas.has(c)) { k = c; break; } }
    vs.forEach((v) => coloresViaje.set(v.id, PALETA[k]));
    trs.forEach((tr) => ocupados.push([tr, k]));
  }
  // Escritores por la fecha de su primera carta; Pablo, el primero, lleva el color del tiempo (--gold), como el cursor.
  coloresEscritor = new Map();
  const primera = new Map();
  for (const c of BE.D.cartas) { const e = c.escritor || 'pablo'; const d = claveFecha(c.fecha)[0]; if (!primera.has(e) || d < primera.get(e)) primera.set(e, d); }
  [...primera.entries()].sort((a, b) => (a[0] === 'pablo' ? -1 : b[0] === 'pablo' ? 1 : a[1] - b[1] || a[0].localeCompare(b[0])))
    .forEach(([e], i) => coloresEscritor.set(e, PALETA_ESCRITOR[i % PALETA_ESCRITOR.length]));
}
const colorViaje = (id) => { if (!coloresViaje) calcularColores(); return coloresViaje.get(id) || PALETA[0]; };
// Pablo (el primer escritor) lleva el color del tiempo: se lee de --gold cada vez que cambian las clases de la raíz,
// así en el modo reunión sus cartas vuelven al oro como el cursor.
let oroClase = null, oroValor = null;
const oro = () => { const k = document.documentElement.className; if (k !== oroClase) { oroClase = k; oroValor = cssVar('--gold') || PALETA_ESCRITOR[0]; } return oroValor; };
const colorEscritor = (id) => { if (!coloresEscritor) calcularColores(); const c = coloresEscritor.get(id || 'pablo'); return !c || c === PALETA_ESCRITOR[0] ? oro() : c; };
const colorPersona = (id) => { const v = BE.D.viajes.find((x) => BE.duenoViaje(x) === id); return v ? colorViaje(v.id) : PALETA[hash(id) % PALETA.length]; };
/** Mezcla un color con el gris del papel: el rastro de un viaje ya hecho (M-09). */
function apagar(hex, f = 0.5) {
  const n = parseInt(hex.slice(1), 16), g = [0x9a, 0x90, 0x83];
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x, i) => Math.round(x * (1 - f) + g[i] * f));
  return `#${c.map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

// ---------------------------------------------------------------------------
// Lugares cuyo sitio no se conoce: los estados de sus candidatos (M-10, M-11, C-07) y cuáles son
// ---------------------------------------------------------------------------
const CAND = {
  seguro: { color: cssVar('--tier1') || '#2f5d50', rotulo: 'Seguro', corto: 'seguro' },
  favorecido_nivel_1: { color: '#7a5c8e', rotulo: 'Favorecido por la fuente principal', corto: 'favorecido' },
  tradicion: { color: '#86601c', rotulo: 'Tradición que cita la fuente principal', corto: 'tradición' },
  alternativa: { color: '#8a8295', rotulo: 'Otra propuesta que cita la fuente principal', corto: 'otra propuesta' },
  solo_nivel_2: { color: '#86601c', rotulo: 'Solo lo propone otra fuente', corto: 'solo otra fuente' },
  descartado_nivel_1: { color: '#7b6f60', rotulo: 'Descartado por la fuente principal', corto: 'descartado' },
};
const candidatosDe = (l) => (Array.isArray(l?.candidatos) ? l.candidatos : null);
/** Candidatos que se ven con los filtros actuales, con su índice original. */
const candidatosVisibles = (l) => (candidatosDe(l) || []).map((c, i) => ({ c, i })).filter(({ c }) => !(F.nivel1 && c.estado === 'solo_nivel_2'));
/** Una región conocida sin punto (Judá, Neftalí, Perea): la fuente la sitúa en una sola zona y nadie propone otra. No es
    un lugar desconocido: lleva su nombre, como Galilea, y nunca un «?». */
const regionConocida = (l) => !!candidatosDe(l)?.length && REGION.has(l.tipo) && l.precision === 'zona'
  && l.candidatos.every((c) => ['seguro', 'favorecido_nivel_1', 'descartado_nivel_1'].includes(c.estado) && c.geometria?.tipo === 'zona');
/** ¿Se desconoce el sitio de este lugar? Los que no tienen un punto propio: solo candidatos, o ni eso. No se dibujan, salvo
    con un «?» cuando están abiertos (sitiosAbiertos). El que tiene un punto que la fuente propone sin asegurarlo
    (precision incierto: Ecrón, Ziclag) sí se dibuja, con un punto hueco a trazos (claseLugar). */
const sinSitio = (l) => !!candidatosDe(l) && !regionConocida(l);
let candFoco = null;                 // { lugar, i }

// ---------------------------------------------------------------------------
// Creación del mapa
// ---------------------------------------------------------------------------
let conEstiloActual = false, estiloActualCargado = false, reintentadoEstilo = false, teselasFalladas = false, estiloTimer = 0;
/** Aviso sobre el mapa cuando «Actual» o «Cortina» no pueden bajar el estilo o las teselas. */
function pintarAvisoActual() {
  const ver = !!map && E.mapa !== 'antiguo' && (estiloReserva || teselasFalladas);
  let el = $('#aviso-actual');
  if (!ver) {
    if (el) {
      const teniaFoco = el.contains(document.activeElement);
      el.hidden = true;
      if (E.mapa === 'cortina') pintarCortina();
      if (teniaFoco) map?.getCanvas?.()?.focus?.();
    }
    pintarAvisoRelieve();
    return;
  }
  const texto = navigator.onLine === false
    ? BE.t('map.modernOffline', 'Sin conexión: falta este mapa.')
    : BE.t('map.modernFailed', 'No se pudo cargar el mapa actual.');
  if (!el) {
    $('#mapa').insertAdjacentHTML('beforeend', `<p class="sin-mapa" id="aviso-actual" role="status" tabindex="-1"><span class="aviso-actual-txt"></span> <button type="button" class="be-btn be-btn--sm" data-reintentar-actual>${BE.t('map.retry', 'Volver a intentarlo')}</button></p>`);
    el = $('#aviso-actual');
    el.querySelector('[data-reintentar-actual]').addEventListener('click', () => reintentarEstiloActual(false));
  }
  el.querySelector('.aviso-actual-txt').textContent = texto;
  el.hidden = false;
  if (!estrecha()) {
    const z = zonaLibre();
    el.style.left = `${Math.round((z.x0 + z.x1) / 2)}px`;
    el.style.maxWidth = `${Math.max(200, Math.round(z.x1 - z.x0 - 24))}px`;
  } else {
    el.style.left = '';
    el.style.maxWidth = '';
  }
  if (E.mapa === 'cortina') pintarCortina();
  pintarAvisoRelieve();
}
function pintarAvisoRelieve() {
  let rel = $('#aviso-relieve');
  const c = map && E.mapa === 'antiguo' ? map.getCenter() : null;
  const borroso = !!c && map.getZoom() > topeRelieve(c.lng, c.lat) + 0.5;
  if (!borroso) { if (rel) rel.hidden = true; return; }
  if (!rel) {
    $('#mapa').insertAdjacentHTML('beforeend', `<p class="sin-mapa" id="aviso-relieve" role="status">${BE.t('map.reliefLimit', 'El mapa antiguo no tiene más detalle aquí; usa «Actual» para acercarte más.')}</p>`);
    rel = $('#aviso-relieve');
  }
  rel.hidden = false;
}
/** Vuelve a pedir el estilo actual al recuperar la conexión o al pulsar «Volver a intentarlo». */
function reintentarEstiloActual(porConexion = true) {
  clearTimeout(estiloTimer);
  estiloTimer = 0;
  if (!map) return;
  if (E.mapa === 'antiguo') {
    if (estiloReserva || teselasFalladas) { conEstiloActual = false; estiloReserva = false; estiloActualCargado = false; reintentadoEstilo = false; teselasFalladas = false; }
    pintarAvisoActual();
    return;
  }
  if (!estiloReserva && estiloActualCargado && !teselasFalladas) return;
  if (porConexion) avisar(BE.t('map.backOnline', 'Ha vuelto la conexión'));
  estiloReserva = false;
  estiloActualCargado = false;
  reintentadoEstilo = false;
  teselasFalladas = false;
  conEstiloActual = true;
  mapaListo = false;
  pintarAvisoActual();
  map.setStyle(ESTILO_ACTUAL, { diff: false });
}
/** El estilo del mapa actual, la primera vez que se elige: montarCapas vuelve a poner encima lo nuestro. */
function pedirEstiloActual() {
  if (!map || conEstiloActual) return;
  clearTimeout(estiloTimer);
  estiloTimer = 0;
  conEstiloActual = true;
  estiloActualCargado = false;
  reintentadoEstilo = false;
  teselasFalladas = false;
  mapaListo = false;
  map.setStyle(ESTILO_ACTUAL, { diff: false });
}
// The browser's own print (Ctrl+P): the canvas of the map keeps nothing once a frame is on screen, so the paper got the
// flat colour under it. The map is drawn once more and copied at once to a plain canvas over it. No image: one from an
// address is not decoded yet when the paper is made. preserveDrawingBuffer would do it too, at a cost on every frame.
let printCopy = null;
function dropPrintCopy() { printCopy?.remove(); printCopy = null; }
function copyForPrint() {
  dropPrintCopy();
  if (!map || $('.print-ready')) return;   // a sheet of ours prints alone, without the map
  try {
    map.redraw();
    const from = map.getCanvas();
    printCopy = document.createElement('canvas');
    printCopy.width = from.width; printCopy.height = from.height;
    printCopy.className = from.className;
    printCopy.style.cssText = from.style.cssText;
    printCopy.setAttribute('aria-hidden', 'true');
    printCopy.getContext('2d').drawImage(from, 0, 0);
    from.after(printCopy);
  } catch (e) { dropPrintCopy(); console.warn('Mapa:', e.message); }   // the paper then has the flat map, as before
}
function crearMapa() {
  conEstiloActual = E.mapa !== 'antiguo';
  const opciones = {
    container: 'mapa-gl',
    // El mapa antiguo es nuestro relieve: no espera al estilo de OpenFreeMap, que solo hace falta en el actual y en la
    // cortina (pedirEstiloActual).
    style: conEstiloActual ? ESTILO_ACTUAL : estiloSinTeselas(),
    bounds: ENCUADRE_INICIAL,
    maxBounds: [[MUNDO.oeste, MUNDO.sur], [MUNDO.este, MUNDO.norte]],
    minZoom: 2.5, maxZoom: ZOOM_MAX,
    dragRotate: false, pitchWithRotate: false, touchPitch: false,
    renderWorldCopies: false, fadeDuration: 0,
    attributionControl: false,   // se añade abajo, con su sitio según el ancho
    // Lo que MapLibre dice a un lector de pantalla, en español: sin esto el lienzo era «Map» y los botones, «Zoom in».
    locale: {
      'Map.Title': 'Mapa: las flechas lo mueven; + y −, acercar y alejar',
      'NavigationControl.ZoomIn': 'Acercar', 'NavigationControl.ZoomOut': 'Alejar',
      'AttributionControl.ToggleAttribution': 'Créditos del mapa', 'Marker.Title': 'Marcador', 'Popup.Close': 'Cerrar',
    },
  };
  // Sin WebGL (desactivado, o sin gráfica que lo dé) MapLibre lanza un error aquí. map se queda en null, como si la
  // biblioteca no hubiera cargado, y el resto de la página arranca.
  try { map = new maplibregl.Map(opciones); } catch (e) { console.warn('Mapa:', e.message); return; }
  map.touchZoomRotate.disableRotation();
  window.addEventListener('beforeprint', copyForPrint);
  window.addEventListener('afterprint', dropPrintCopy);
  map.once('load', () => {
    map.getContainer().querySelector('.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show');
    const attrib = map.getContainer().querySelector('.maplibregl-ctrl-attrib');
    if (attrib) new ResizeObserver(subirLeyenda).observe(attrib);
    // En el teléfono la hoja tapa más o menos mapa según lo que trae la ficha, que puede llegar o fallar después. Sin
    // volver a mirar, la leyenda seguía contando los signos de la hoja de antes.
    const covers = new ResizeObserver(() => { if (estrecha()) { sucio.etiquetas = true; programar(); } });
    for (const x of [$('#panel'), $('#vista-lectura')]) if (x) covers.observe(x);
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  // En pantallas estrechas la atribución se pliega en un botón «Créditos» y va arriba, bajo los botones del mapa: abajo la
  // taparía la hoja de la ficha, y las licencias piden que se vea.
  map.addControl(new maplibregl.AttributionControl({ compact: estrecha(), customAttribution: ATRIBUCION }), estrecha() ? 'top-right' : 'bottom-right');
  const btnCred = map.getContainer().querySelector('.maplibregl-ctrl-attrib-button');
  if (btnCred) btnCred.dataset.creditos = BE.t('map.credits', 'Créditos');
  map.getContainer().querySelector('.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show');
  map.addControl(new maplibregl.ScaleControl({ maxWidth: 110, unit: 'metric' }), 'bottom-right');
  map.on('error', (e) => {
    const url = String(e?.error?.url || '');
    const sinRed = navigator.onLine === false || !(e?.error?.status > 0);
    if (conEstiloActual && !estiloActualCargado && !estiloReserva && (!url || url.includes('/styles/') || url.includes('openfreemap'))) {
      if (!reintentadoEstilo) {
        reintentadoEstilo = true;
        clearTimeout(estiloTimer);
        estiloTimer = setTimeout(() => {
          estiloTimer = 0;
          if (conEstiloActual && !estiloActualCargado && !estiloReserva) map.setStyle(ESTILO_ACTUAL, { diff: false });
        }, 1000);
        return;
      }
      console.warn('El estilo de OpenFreeMap no respondió; el mapa actual usa nuestro relieve.', e?.error?.message);
      estiloReserva = true;
      map.setStyle(estiloSinTeselas(), { diff: false });
      pintarAvisoActual();
      return;
    }
    const status = Number(e?.error?.status || 0);
    if (conEstiloActual && estiloActualCargado && (url.includes('openfreemap') || navigator.onLine === false) && (sinRed || status >= 500 || status === 429)) {
      teselasFalladas = true;
      pintarAvisoActual();
    }
    if (e?.error?.message) console.warn('Mapa:', e.error.message, url);
  });
  map.on('style.load', () => {
    clearTimeout(estiloTimer);
    estiloTimer = 0;
    estiloActualCargado = conEstiloActual && !estiloReserva;
    if (estiloActualCargado) teselasFalladas = false;
    montarCapas();
    pintarAvisoActual();
  });
  window.addEventListener('online', reintentarEstiloActual);
  // Un movimiento que pide el sitio (easeTo, flyTo, fitBounds) va marcado como vuelo. Los gestos que MapLibre anima con
  // easeTo (teclado, doble clic, inercia) llevan su evento y no se marcan; la rueda, el arrastre y los botones + y −
  // no pasan por aquí. No vale mirar originalEvent en movestart: la rueda lo empieza sin él.
  for (const [m, n] of [['easeTo', 1], ['flyTo', 1], ['fitBounds', 2]]) {
    const f = map[m].bind(map);
    map[m] = (...a) => { if (!a[n]?.originalEvent) a[n] = { ...a[n], vuelo: true }; return f(...a); };
  }
  // Al acercar o alejar con los botones + y − (o con el teclado), el centro del zoom está dentro de zonaLibre(), no en
  // el centro del lienzo entero (que en el móvil queda bajo la hoja). Al acercar con un lugar elegido visible, gira sobre él.
  for (const m of ['zoomIn', 'zoomOut']) {
    const f = map[m].bind(map);
    map[m] = (opts, ev) => {
      const z = zonaLibre();
      let around = opts?.around;
      if (!around && m === 'zoomIn' && E.sel?.tipo === 'lugar') {
        const pt = BE.puntoLugar(BE.L[E.sel.id])?.c;
        if (pt) {
          const q = map.project(pt);
          if (q.x >= z.x0 && q.x <= z.x1 && q.y >= z.y0 && q.y <= z.y1) around = pt;
        }
      }
      if (!around) {
        around = map.unproject([(z.x0 + z.x1) / 2, (z.y0 + z.y1) / 2]);
      }
      return f({ ...opts, around }, ev?.originalEvent ? ev : { ...(ev || {}), originalEvent: true });
    };
  }
  map.on('movestart', (e) => { enVuelo = !!e.vuelo; });
  map.once('idle', () => { precarga = true; cargarFondos(); });
  map.on('idle', () => { if (E.mapa === 'actual' && mapaListo) { sucio.etiquetas = true; programar(); } });
  map.on('moveend', () => {
    enVuelo = false; cargarFondos();
    sucio.etiquetas = true; programar(); if (E.mapa === 'cortina') pintarCortina(); pintarNombresEncuadre(); pintarAvisoActual(); if (pintarLeyenda.args) pintarLeyenda(...pintarLeyenda.args);
    // La entrada del historial guarda dónde se paró el mapa: Atrás, Adelante y una recarga lo devuelven así.
    const c = map.getCenter();
    BE.historia?.encuadre({ lon: c.lng, lat: c.lat, zoom: map.getZoom() });
  });
  let zoomAnunciado = Math.round(map.getZoom() * 10), zoomManual = false;
  const contMapa = map.getContainer();
  contMapa.addEventListener('click', (e) => {
    if (e.target.closest?.('.maplibregl-ctrl-zoom-in, .maplibregl-ctrl-zoom-out')) zoomManual = true;
  }, true);
  contMapa.addEventListener('wheel', () => { zoomManual = true; }, { passive: true });
  contMapa.addEventListener('dblclick', () => { zoomManual = true; });
  contMapa.addEventListener('touchstart', (e) => { if (e.touches.length >= 2) zoomManual = true; }, { passive: true });
  contMapa.addEventListener('keydown', (e) => { if ('+=-_'.includes(e.key)) zoomManual = true; });
  map.on('zoomend', () => {
    const z = Math.round(map.getZoom() * 10);
    if (z !== zoomAnunciado && zoomManual) {
      zoomManual = false;
      const sc = contMapa.querySelector('.maplibregl-ctrl-scale')?.textContent?.trim();
      if (sc) avisar(sc, 3500, true);
    }
    zoomAnunciado = z;
  });
  map.on('move', () => { cargarFondos(); vigilarZona(); if (imgsDom.length) colocarImgsDom(); if (E.mapa === 'cortina') pintarCortina(); });
  map.on('resize', () => { if (imgsDom.length) colocarImgsDom(); });
  // Un clic en una marca HTML también llega a MapLibre: esa marca ya lo gestiona su propio manejador.
  const enMarca = (e) => !!e.originalEvent?.target?.closest?.('.maplibregl-marker');
  // La zona de una marca (24 px, 44 con el dedo) pisa la de sus vecinas cuando el zoom las junta: el clic va a lo que se
  // dibuja ahí o al punto más cercano, no a la zona que quedó encima. El teclado (detail 0) pulsa el botón que tiene el foco.
  map.getContainer().addEventListener('click', (e) => {
    const el = e.target.closest?.(MARCA);
    if (!el || e.detail === 0) return;
    if (e.pointerType === 'touch' && acercarMonton(e.clientX, e.clientY)) { e.stopPropagation(); e.preventDefault(); return; }
    const mejor = marcaCercana(e.clientX, e.clientY);
    if (mejor && mejor !== el) { e.stopPropagation(); e.preventDefault(); mejor.click(); }
  }, true);
  // El ratón saca el nombre escondido de un lugar o de un candidato solo sobre lo que se dibuja (su punto, su nombre), no
  // sobre su zona: un :hover de CSS saltaría en la zona que tapa el punto de una vecina. La clase al-raton hace de :hover.
  let encima = null, raton = null;
  const ponerEncima = (el) => { if (el === encima) return; encima?.classList.remove('al-raton'); encima = el; el?.classList.add('al-raton'); };
  map.getContainer().addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const pendiente = raton;
    raton = [e.clientX, e.clientY];
    if (!pendiente) requestAnimationFrame(() => { const [x, y] = raton; raton = null; ponerEncima(dibujadoEn(x, y)?.closest('.marca-lugar, .cand') || null); });
  });
  map.getContainer().addEventListener('pointerleave', () => ponerEncima(null));
  const puntero = (capa) => { map.on('mouseenter', capa, () => { map.getCanvas().style.cursor = 'pointer'; }); map.on('mouseleave', capa, () => { map.getCanvas().style.cursor = ''; }); };
  map.on('click', 'be-cartas-toque', (e) => { if (enMarca(e)) return; const id = e.features?.[0]?.properties?.id; if (id) alternar({ tipo: 'carta', id }); });
  puntero('be-cartas-toque');
  // La línea de un viaje: el primer clic lo selecciona y el segundo lo deselecciona, igual que en la línea de tiempo.
  for (const capa of ['be-hecho', 'be-falta', 'be-rastro-toque']) {
    map.on('click', capa, (e) => { if (enMarca(e) || e.defaultPrevented) return; e.preventDefault(); const id = e.features?.[0]?.properties?.viaje; if (id) alternar({ tipo: 'viaje', id }, { mover: false }); });
    puntero(capa);
  }
}
/** Selecciona, o deselecciona si ya estaba seleccionado. */
function alternar(sel, opciones = {}) {
  if (E.sel && E.sel.tipo === sel.tipo && E.sel.id === sel.id) { seleccionar(null, { mover: false, encuadrar: false }); return; }
  seleccionar(sel, opciones);
}
function estiloSinTeselas() {
  return { version: 8, sources: {}, layers: [{ id: 'fondo', type: 'background', paint: { 'background-color': '#dfe8ec' } }] };
}
let estilosActualBase = new Map();
function aplicarTemaActual() {
  if (!mapaListo || !map) return;
  const oscuro = document.documentElement.classList.contains('be-reunion') && E.mapa === 'actual';
  for (const [id, orig] of estilosActualBase) {
    if (!map.getLayer(id)) continue;
    for (const [prop, val] of Object.entries(oscuro ? orig.oscuro : orig.claro)) {
      if (val !== undefined) map.setPaintProperty(id, prop, val);
    }
  }
}
const MICROESTADOS = ['Ciudad del Vaticano', 'San Marino', 'Mónaco', 'Andorra', 'Liechtenstein', 'Territorios Palestinos', 'Palestina', 'Palestinian Territories'];
// Desplazamientos fijos (en em) para que los países de la zona no caigan bajo las rutas o ciudades bíblicas más densas.
const OFFSET_PAIS = [
  'Italia', ['literal', [0, -1.6]],
  'Grecia', ['literal', [0, -2.2]],
  'Chipre', ['literal', [-2.0, -1.2]],
  'Líbano', ['literal', [0, -1.4]],
  'Israel', ['literal', [-1.2, 0.8]],
  'Jordania', ['literal', [1.4, 0.6]],
  'Malta', ['literal', [0, -1.4]],
];
function montarCapas() {
  capasBase = map.getStyle().layers.map((l) => ({ id: l.id, min: l.minzoom ?? 0, max: l.maxzoom ?? 24 }));
  estilosActualBase = new Map();
  const guardarPintura = (id, oscuro) => {
    const claro = {};
    for (const prop of Object.keys(oscuro)) claro[prop] = map.getPaintProperty(id, prop);
    estilosActualBase.set(id, { claro, oscuro });
  };
  const exprOffsetPais = ['match', ['coalesce', ['get', 'name:es'], ['get', 'name']], ...OFFSET_PAIS, ['literal', [0, 0]]];
  for (const l of map.getStyle().layers) {
    if (l.type === 'symbol' && /^(label_country|label_city|label_town|water_name)/.test(l.id)) {
      map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:es'], ['get', 'name:latin'], ['get', 'name']]);
      guardarPintura(l.id, { 'text-color': '#e5dfd2', 'text-halo-color': '#141816', 'text-halo-width': 1.8 });
      if (/^label_country/.test(l.id)) {
        const orig = map.getFilter(l.id) || null;
        const sinMicro = ['case', ['<', ['zoom'], 8], ['!', ['in', ['coalesce', ['get', 'name:es'], ['get', 'name']], ['literal', MICROESTADOS]]], true];
        map.setFilter(l.id, orig ? ['all', orig, sinMicro] : sinMicro);
        map.setLayoutProperty(l.id, 'text-offset', exprOffsetPais);
      }
    } else if (l.type === 'background') {
      guardarPintura(l.id, { 'background-color': '#262b28' });
    } else if (l.type === 'fill') {
      const col = l.id === 'water' ? '#172129' : /wood|park|grass|wetland/.test(l.id) ? '#232c26' : /sand|ice/.test(l.id) ? '#2c2f2b' : '#292e2b';
      guardarPintura(l.id, { 'fill-color': col });
    } else if (l.type === 'line' && /^(boundary|waterway|highway|road|tunnel|bridge)/.test(l.id)) {
      const col = /^waterway/.test(l.id) ? '#1f303d' : /^boundary/.test(l.id) ? '#55605a' : '#383e3b';
      guardarPintura(l.id, { 'line-color': col });
    }
  }
  // Los fondos (be-antiguo-*, y be-actual-* con el estilo de reserva) los pone cargarFondos cuando se ven.
  if (ES_FILE && !imgsDom.length) {
    // Desde file:// MapLibre no puede leer las imágenes (CORS). Van como <img> bajo el lienzo, alineadas a mano.
    for (const b of [...BASES].reverse()) {
      const img = document.createElement('img');
      img.className = 'antiguo-dom'; img.alt = ''; img.src = urlBase(b, 'antiguo');
      map.getContainer().prepend(img);
      imgsDom.push({ img, base: b });
    }
    colocarImgsDom();
  }
  const vacio = { type: 'FeatureCollection', features: [] };
  for (const id of ['be-rastro', 'be-hecho', 'be-falta', 'be-cartas', 'be-cartas-o', 'be-halo', 'be-formas', 'be-persona']) map.addSource(id, { type: 'geojson', data: vacio });
  datosPuestos.clear();
  const lineas = { 'line-cap': 'round', 'line-join': 'round' };
  for (const v of BE.D.viajes) map.addImage(`be-flecha-${v.id}`, imagenFlecha(colorViaje(v.id)));
  const color = ['get', 'color'];
  const flecha = (placement, opacity, spacing) => ({ type: 'symbol', layout: { 'symbol-placement': placement, 'symbol-spacing': spacing, 'icon-image': ['concat', 'be-flecha-', ['get', 'viaje']], 'icon-size': 0.5, 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true }, paint: { 'icon-opacity': opacity } });
  // La forma de una zona con punto (Canaán, Galilea, el Arabá): solo la del lugar elegido, tenue, debajo de todo y
  // sin clic, para que una región grande no tape los lugares que tiene dentro. Su nombre sigue siendo lo que se pulsa.
  map.addLayer({ id: 'be-formas-relleno', type: 'fill', source: 'be-formas', paint: { 'fill-color': color, 'fill-opacity': 0.06 } });
  map.addLayer({ id: 'be-formas-borde', type: 'line', source: 'be-formas', layout: lineas, paint: { 'line-color': color, 'line-width': 1.5, 'line-dasharray': [2, 1.5], 'line-opacity': 0.6 } });
  // Viajes
  const pinturaRastro = { 'line-color': color, 'line-width': ['case', ['==', ['get', 'estado'], 'actual'], 3, 2.2], 'line-opacity': ['match', ['get', 'estado'], 'actual', 0.9, 0.6] };
  const sinDeducir = ['!=', ['get', 'deducido'], true], deducidos = ['==', ['get', 'deducido'], true];
  map.addLayer({ id: 'be-rastro', type: 'line', source: 'be-rastro', filter: ['all', ['!=', ['get', 'incierto'], true], sinDeducir], layout: lineas, paint: pinturaRastro });
  // El tramo que llega a un lugar incierto va a trazos hasta su «?» (verticeRuta).
  map.addLayer({ id: 'be-rastro-incierto', type: 'line', source: 'be-rastro', filter: ['all', ['==', ['get', 'incierto'], true], sinDeducir], layout: { 'line-join': 'round' }, paint: { ...pinturaRastro, 'line-dasharray': [3, 2] } });
  // El que llega a una parada deducida o sale de ella, de puntos (deducida).
  map.addLayer({ id: 'be-rastro-deducido', type: 'line', source: 'be-rastro', filter: deducidos, layout: lineas, paint: { ...pinturaRastro, 'line-dasharray': [0.1, 1.8] } });
  map.addLayer({ id: 'be-rastro-flechas', source: 'be-rastro', ...flecha('line', ['match', ['get', 'estado'], 'actual', 0.9, 0.5], 90) });
  // Cartas: un color por escritor; pendientes punteadas, escritas discontinuas, la seleccionada gruesa.
  map.addLayer({ id: 'be-cartas-o', type: 'line', source: 'be-cartas-o', layout: lineas, paint: { 'line-color': color, 'line-width': 1.4, 'line-dasharray': [0.4, 2.2], 'line-opacity': 0.9 } });
  map.addLayer({ id: 'be-cartas-pendiente', type: 'line', source: 'be-cartas', filter: ['==', ['get', 'estado'], 'pendiente'], layout: lineas, paint: { 'line-color': color, 'line-width': 1.6, 'line-dasharray': [0.5, 2.5], 'line-opacity': 0.8 } });
  map.addLayer({ id: 'be-cartas-escrita', type: 'line', source: 'be-cartas', filter: ['==', ['get', 'estado'], 'escrita'], layout: { 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': 1.8, 'line-dasharray': [3, 2.5], 'line-opacity': 0.85 } });
  map.addLayer({ id: 'be-cartas-sel-casing', type: 'line', source: 'be-cartas', filter: ['==', ['get', 'estado'], 'sel'], layout: lineas, paint: { 'line-color': '#fffdf8', 'line-width': 7, 'line-opacity': 0.85 } });
  map.addLayer({ id: 'be-cartas-sel', type: 'line', source: 'be-cartas', filter: ['==', ['get', 'estado'], 'sel'], layout: { 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': 4, 'line-dasharray': [2.2, 1] } });
  map.addLayer({ id: 'be-halo', type: 'circle', source: 'be-halo', paint: { 'circle-radius': 16, 'circle-color': color, 'circle-opacity': 0.12, 'circle-stroke-color': color, 'circle-stroke-width': 1.5 } });
  map.addLayer({ id: 'be-falta', type: 'line', source: 'be-falta', layout: lineas, paint: { 'line-color': color, 'line-width': 2.5, 'line-dasharray': [0.3, 2.6], 'line-opacity': 0.75 } });
  map.addLayer({ id: 'be-hecho-casing', type: 'line', source: 'be-hecho', layout: lineas, paint: { 'line-color': '#fffcf4', 'line-width': 7, 'line-opacity': 0.8 } });
  map.addLayer({ id: 'be-hecho', type: 'line', source: 'be-hecho', filter: ['all', ['!', ['get', 'incierto']], sinDeducir], layout: lineas, paint: { 'line-color': color, 'line-width': 3.5 } });
  map.addLayer({ id: 'be-hecho-incierto', type: 'line', source: 'be-hecho', filter: ['all', ['get', 'incierto'], sinDeducir], layout: { 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': 3, 'line-dasharray': [3, 2], 'line-opacity': 0.9 } });
  map.addLayer({ id: 'be-hecho-deducido', type: 'line', source: 'be-hecho', filter: deducidos, layout: lineas, paint: { 'line-color': color, 'line-width': 3.5, 'line-dasharray': [0.1, 1.6] } });
  map.addLayer({ id: 'be-falta-flechas', source: 'be-falta', ...flecha('line-center', 0.6, 80) });
  map.addLayer({ id: 'be-hecho-flechas', source: 'be-hecho', ...flecha('line-center', 1, 80) });
  // El recorrido de la persona elegida que viaja con Pablo (pintarRecorridoElegida): encima de la ruta de Pablo, que en
  // los tramos que hacen juntos pasa por debajo.
  const dePersona = (estado, tipo) => ['all', ['==', ['geometry-type'], tipo], ['==', ['get', 'estado'], estado]];
  map.addLayer({ id: 'be-persona-falta', type: 'line', source: 'be-persona', filter: dePersona('falta', 'LineString'), layout: lineas, paint: { 'line-color': color, 'line-width': 2.5, 'line-dasharray': [0.3, 2.2], 'line-opacity': 0.8 } });
  map.addLayer({ id: 'be-persona-casing', type: 'line', source: 'be-persona', filter: dePersona('hecho', 'LineString'), layout: lineas, paint: { 'line-color': '#fffcf4', 'line-width': 6.5, 'line-opacity': 0.75 } });
  map.addLayer({ id: 'be-persona-hecho', type: 'line', source: 'be-persona', filter: dePersona('hecho', 'LineString'), layout: lineas, paint: { 'line-color': color, 'line-width': 3 } });
  map.addLayer({ id: 'be-persona-paradas', type: 'circle', source: 'be-persona', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 4.5, 'circle-color': color, 'circle-opacity': ['match', ['get', 'estado'], 'hecho', 1, 0.55], 'circle-stroke-color': '#fffcf4', 'circle-stroke-width': 1.5 } });
  pintarRecorridoElegida.clave = null;
  map.addLayer({ id: 'be-rastro-toque', type: 'line', source: 'be-rastro', layout: lineas, paint: { 'line-color': '#000', 'line-width': 12, 'line-opacity': 0 } });
  map.addLayer({ id: 'be-cartas-toque', type: 'line', source: 'be-cartas', layout: lineas, paint: { 'line-color': '#000', 'line-width': 16, 'line-opacity': 0 } });
  mapaListo = true;
  cortina = null;
  aplicarModoMapa();
  aplicarTemaActual();
  aplicarRelieve();
  claveDesconocidos = ''; claveFormas = ''; pintarMapa.claveCartas = null;
  sucio.mapa = sucio.etiquetas = true;
  programar();
}
function colocarImgsDom() {
  const z = map.getZoom();
  for (const { img, base } of imgsDom) {
    const a = map.project([base.ext.oeste, base.ext.norte]), b = map.project([base.ext.este, base.ext.sur]);
    Object.assign(img.style, { left: `${a.x}px`, top: `${a.y}px`, width: `${b.x - a.x}px`, height: `${b.y - a.y}px`, opacity: String(opacidadEn(base, z)) });
  }
}
let nombresEnAntiguo = false;
function ponerMapa(modo, guardar = true) {
  if (modo === 'cortina' && ES_FILE) { avisar('La cortina necesita abrir el sitio con un servidor local (ver README).'); modo = 'antiguo'; }
  const anterior = E.mapa;
  E.mapa = modo;
  if (modo === 'antiguo' && anterior !== 'antiguo' && !nombresEnAntiguo && F.nombres !== 'ambos') {
    F.nombres = 'ambos';
    pintarMenuCapas();
  }
  document.querySelectorAll('.modos [data-mapa]').forEach((b) => {
    const on = b.dataset.mapa === modo;
    b.classList.toggle('be-seg__opt--on', on); b.setAttribute('aria-checked', String(on));
  });
  $('#app').dataset.mapa = modo;
  $('#cortina').hidden = modo !== 'cortina' || !map;   // sin mapa no hay nada que repartir
  if (modo !== 'antiguo') pedirEstiloActual();
  if (mapaListo) aplicarModoMapa();
  pintarAvisoActual();
  sucio.etiquetas = true; programar();
  pintarNombresEncuadre();
  if (guardar) guardarHash();
}
function aplicarModoMapa() {
  for (const capa of capasBase) {
    if (!map.getLayer(capa.id)) continue;
    const c = capaEnModo(capa.id, E.mapa, capa.min, capa.max);
    map.setLayoutProperty(capa.id, 'visibility', c.visible ? 'visible' : 'none');
    if (c.visible) map.setLayerZoomRange(capa.id, c.min, c.max);
  }
  aplicarRelieve();
  aplicarTemaActual();
  if (E.mapa === 'cortina') montarCortina();
  else if (cortina) for (const c of cortina) if (map.getLayer(`be-cortina-${c.base.id}`)) map.setLayoutProperty(`be-cortina-${c.base.id}`, 'visibility', 'none');
}
/** El relieve antiguo se ve en el mapa antiguo; el actual tiene el suyo. */
function aplicarRelieve() {
  if (!mapaListo) return;
  cargarFondos();
  const ver = E.mapa === 'antiguo';
  for (const b of BASES) if (map.getLayer(`be-antiguo-${b.id}`)) map.setLayoutProperty(`be-antiguo-${b.id}`, 'visibility', ver ? 'visible' : 'none');
  for (const { img } of imgsDom) img.hidden = !ver;
}

// ---------------------------------------------------------------------------
// Fondos a demanda: cada imagen de BASES se pide la primera vez que se dibuja, y no antes. Pesan más que los datos, y
// al abrir solo hace falta una: el Mediterráneo en el escritorio, el mundo en el móvil. Una imagen pedida se queda.
// ---------------------------------------------------------------------------
const MARGEN_BORDE = 0.06;     // fracción de la extensión que ocupa, de sobra, su borde fundido a transparente
// Si el mapa vuela a otro encuadre porque lo pide el sitio (un enlace, una selección), no por un gesto: entonces no se
// pide nada, porque lo de en medio solo se ve un instante, y lo del destino se pide al pararse.
let enVuelo = false;
// Desde que el mapa queda quieto por primera vez, también se piden las imágenes más gruesas que la más fina a la vista:
// al alejarse o al salir de su extensión hacen falta opacas y de golpe, y sin ellas el mapa queda en papel liso.
let precarga = false;
/** Si la extensión `e` contiene la caja `v` ([oeste, sur, este, norte]) con un margen de `f` de su tamaño. */
function contiene(e, v, f = 0) {
  const dx = (e.este - e.oeste) * f, dy = (e.norte - e.sur) * f;
  return v[0] >= e.oeste + dx && v[2] <= e.este - dx && v[1] >= e.sur + dy && v[3] <= e.norte - dy;
}
/** Si la imagen de `b` se dibuja en el encuadre de ahora: su zoom ya llega (con opacidad mayor que cero), su extensión
    toca lo que se ve y ninguna imagen más fina, ya opaca a este zoom, lo tapa entero. Al acercarse, la imagen nueva
    empieza transparente, así que llega mientras se funde. */
function fondoALaVista(b) {
  const z = map.getZoom(), c = map.getBounds(), v = [c.getWest(), c.getSouth(), c.getEast(), c.getNorth()], e = b.ext;
  if (b.zoom && z <= b.zoom[0]) return false;
  if (v[0] > e.este || v[2] < e.oeste || v[1] > e.norte || v[3] < e.sur) return false;
  return !BASES.slice(BASES.indexOf(b) + 1).some((o) => z >= o.zoom[1] && contiene(o.ext, v, MARGEN_BORDE));
}
/** Pone las imágenes que el modo y el encuadre de ahora enseñan y aún no están, y tras el primer reposo las más gruesas
    que ellas: las antiguas en el mapa antiguo, las actuales solo con el estilo de reserva (sin
    OpenFreeMap) en el actual y en la cortina. Cada capa va en su sitio: las actuales debajo de las antiguas, cada
    extensión encima de la anterior y todas debajo de la cortina y de los datos. Desde file:// las pone colocarImgsDom. */
function cargarFondos() {
  if (!mapaListo || ES_FILE || enVuelo) return;
  const estilos = [];
  if (estiloReserva && E.mapa !== 'antiguo') estilos.push('actual');
  if (E.mapa === 'antiguo') estilos.push('antiguo');
  const orden = [...['actual', 'antiguo'].flatMap((s) => BASES.map((b) => `be-${s}-${b.id}`)), ...BASES.map((b) => `be-cortina-${b.id}`), 'be-formas-relleno'];
  const vistas = BASES.map(fondoALaVista), fina = precarga ? vistas.lastIndexOf(true) : -1;
  for (const estilo of estilos) {
    for (const [i, b] of BASES.entries()) {
      const id = `be-${estilo}-${b.id}`;
      if (map.getSource(id) || !(vistas[i] || i < fina)) continue;
      map.addSource(id, { type: 'image', url: urlBase(b, estilo), coordinates: esquinas(b.ext) });
      const antes = orden.slice(orden.indexOf(id) + 1).find((l) => map.getLayer(l));
      map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-fade-duration': 0, 'raster-opacity': opacidadGL(b) } }, antes);
      if (estilo === 'actual') capasBase.push({ id, min: 0, max: 24 });
    }
  }
}

// ---------------------------------------------------------------------------
// Cortina: el relieve antiguo se pinta en un lienzo por extensión, solo a un lado del asa. En Mercator la longitud es
// lineal en x y la latitud de Mercator en y, así que el recorte es exacto. En pantallas estrechas la cortina es
// horizontal: arriba el mapa antiguo, abajo el actual.
// ---------------------------------------------------------------------------
async function montarCortina() {
  if (!cortina) {
    const piezas = [];
    for (const b of BASES) {
      const img = new Image();
      img.src = urlBase(b, 'antiguo');
      try { await img.decode(); } catch { return; }
      piezas.push({ base: b, img });
    }
    if (cortina || !mapaListo) return;
    cortina = piezas.map(({ base, img }) => {
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(2048, img.naturalWidth); canvas.height = Math.round(canvas.width * img.naturalHeight / img.naturalWidth);
      const id = `be-cortina-${base.id}`;
      map.addSource(id, { type: 'canvas', canvas, coordinates: esquinas(base.ext), animate: false });
      map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-fade-duration': 0, 'raster-opacity': opacidadGL(base) } }, 'be-formas-relleno');
      return { base, img, canvas, ctx: canvas.getContext('2d') };
    });
  }
  if (E.mapa !== 'cortina') return;
  pintarCortina();
}
let cortinaPausa = 0;
function pintarCortina() {
  const el = $('#cortina');
  const cont = map.getContainer();
  const h = estrecha();
  el.classList.toggle('cortina--h', h);
  // En horizontal la cortina reparte la parte del mapa que no tapa la hoja inferior; los rótulos y el asa evitan tarjetas y cajas (F-078).
  const z = zonaLibre();
  const cajas = loQueTapa().map((n) => n.getBoundingClientRect());
  const cr = cont.getBoundingClientRect();
  let pos = E.cortinaX * (h ? Math.max(120, cont.clientHeight - altoHoja()) : cont.clientWidth);
  if (h) {
    const aviso = $('#aviso-actual');
    if (aviso && !aviso.hidden) {
      const ab = aviso.getBoundingClientRect().bottom - cr.top;
      if (pos - 34 < ab + 6) pos = Math.min(Math.max(120, z.y1 - 44), ab + 40);
    }
  }
  el.style.setProperty(h ? '--y' : '--x', `${pos}px`);
  let top = Math.max(14, z.y0 + 10);
  if (!h) {
    const obs = [...cajas, ...[document.querySelector('#reunion-boton'), $('#aviso-actual')].filter((n) => n && !n.hidden && n.offsetParent).map((n) => n.getBoundingClientRect())];
    for (let pass = 0; pass < 6; pass++) {
      let moved = false;
      for (const r of obs) {
        const y0 = r.top - cr.top, y1 = r.bottom - cr.top, x0 = r.left - cr.left, x1 = r.right - cr.left;
        if (y0 < top + 34 && y1 > top && x0 < pos + 130 && x1 > pos - 130) {
          const next = Math.min(z.y1 - 80, y1 + 10);
          if (next > top) { top = next; moved = true; }
        }
      }
      if (!moved) break;
    }
  }
  el.style.setProperty('--cortina-top', `${Math.round(top)}px`);
  el.style.setProperty('--cortina-mid-y', `${Math.round(clamp((z.y0 + z.y1) / 2, top + 44, Math.max(top + 44, z.y1 - 36)))}px`);
  el.style.setProperty('--cortina-mid-x', `${Math.round((z.x0 + z.x1) / 2)}px`);
  if (!cortina) return;
  for (const c of cortina) {
    const { canvas, ctx, img, base } = c;
    const id = `be-cortina-${base.id}`;
    const ver = fondoALaVista(base);
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', ver ? 'visible' : 'none');
    if (!ver) continue;
    const e = base.ext;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (h) {
      const lat = map.unproject([cont.clientWidth / 2, pos]).lat;
      const f = clamp((mercY(e.norte) - mercY(lat)) / (mercY(e.norte) - mercY(e.sur)), 0, 1);
      const ch = Math.floor(f * canvas.height);
      if (ch > 0) ctx.drawImage(img, 0, 0, img.naturalWidth, (ch / canvas.height) * img.naturalHeight, 0, 0, canvas.width, ch);
    } else {
      const lon = map.unproject([pos, cont.clientHeight / 2]).lng;
      const f = clamp((lon - e.oeste) / (e.este - e.oeste), 0, 1);
      const cw = Math.floor(f * canvas.width);
      if (cw > 0) ctx.drawImage(img, 0, 0, (cw / canvas.width) * img.naturalWidth, img.naturalHeight, 0, 0, cw, canvas.height);
    }
    const fuente = map.getSource(id);
    fuente?.play();                     // sube el lienzo a la GPU en los próximos fotogramas
  }
  clearTimeout(cortinaPausa);
  cortinaPausa = setTimeout(() => { for (const c of cortina || []) map.getSource(`be-cortina-${c.base.id}`)?.pause(); }, 120);
}
function iniciarCortina() {
  const el = $('#cortina'), asa = $('#cortina-asa');
  let arrastre = false;
  const mover = (e) => {
    const r = map.getContainer().getBoundingClientRect();
    E.cortinaX = estrecha() ? clamp((e.clientY - r.top) / Math.max(120, r.height - altoHoja()), 0.05, 0.95) : clamp((e.clientX - r.left) / r.width, 0.03, 0.97);
    pintarCortina();
  };
  asa.addEventListener('pointerdown', (e) => { arrastre = true; asa.setPointerCapture(e.pointerId); e.preventDefault(); });
  asa.addEventListener('pointermove', (e) => { if (arrastre) mover(e); });
  asa.addEventListener('pointerup', () => { arrastre = false; });
  asa.addEventListener('dblclick', () => { E.cortinaX = 0.5; pintarCortina(); });
  asa.addEventListener('keydown', (e) => {
    if (e.altKey || e.metaKey || e.ctrlKey) return;   // Alt + ← y ⌘ + ←: atrás del navegador
    const menos = e.key === 'ArrowLeft' || e.key === 'ArrowUp', mas = e.key === 'ArrowRight' || e.key === 'ArrowDown';
    if (menos || mas) {
      e.preventDefault(); e.stopPropagation();
      E.cortinaX = clamp(E.cortinaX + (menos ? -0.04 : 0.04), 0.03, 0.97);
      pintarCortina();
    }
  });
  // Los rótulos de cada lado ponen todo el mapa en ese estilo.
  el.querySelector('.cortina-tag--izq')?.addEventListener('click', () => ponerMapa('antiguo'));
  el.querySelector('.cortina-tag--der')?.addEventListener('click', () => ponerMapa('actual'));
  for (const t of el.querySelectorAll('.cortina-tag')) { t.setAttribute('role', 'button'); t.tabIndex = 0; t.title = 'Poner todo el mapa en este estilo'; t.addEventListener('keydown', (e) => { if (e.key === 'Enter') t.click(); }); }
  el.hidden = E.mapa !== 'cortina';
}

// ---------------------------------------------------------------------------
// Geometría
// ---------------------------------------------------------------------------
/** Cambia las clases propias de una marca sin quitar las de MapLibre (maplibregl-marker…), que la posicionan. */
const conMarcador = (el, clases) => [clases, ...[...el.classList].filter((c) => c.startsWith('maplibregl-') || c === 'al-raton')].join(' ');
const coord = (l) => [l.lon, l.lat];
const linea = (coordinates, properties) => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates } });
const conPunto = (l) => !!l && l.lat != null && l.lon != null && !candidatosDe(l);
/** Arco curvo entre dos puntos [lon, lat] (curva cuadrática en el plano de Mercator). */
function arcoPts(a, b, curva = 0.18) {
  const ax = a[0], ay = mercY(a[1]) * 57.2958, bx = b[0], by = mercY(b[1]) * 57.2958;
  const mx = (ax + bx) / 2, my = (ay + by) / 2, dx = bx - ax, dy = by - ay;
  const cx = mx - dy * curva, cy = my + dx * curva;
  const pts = [];
  for (let i = 0; i <= 32; i++) {
    const t = i / 32, u = 1 - t;
    pts.push([u * u * ax + 2 * u * t * cx + t * t * bx, latDeY((u * u * ay + 2 * u * t * cy + t * t * by) / 57.2958)]);
  }
  return pts;
}
const arco = (a, b) => arcoPts(coord(a), coord(b));
/** Punta de flecha (apunta a la derecha; MapLibre la gira según la línea) con borde claro. */
function imagenFlecha(color) {
  const s = 28, c = document.createElement('canvas');
  c.width = s; c.height = s;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.beginPath(); g.moveTo(6, 5); g.lineTo(23, 14); g.lineTo(6, 23); g.lineTo(11, 14); g.closePath();
  g.lineJoin = 'round'; g.strokeStyle = 'rgba(255,252,244,0.95)'; g.lineWidth = 3; g.stroke();
  g.fillStyle = color; g.fill();
  return g.getImageData(0, 0, s, s);
}

// ---------------------------------------------------------------------------
// Viajes (M-09): cada viaje es su propia ruta. De Pablo se dibuja solo el que recorre en esta fecha, partido en hecho
// y falta; sus otros viajes no se dibujan. Los de otra persona se ven como rastro en la fecha del propio viaje: en
// color mientras ocurre y gris claro el año siguiente. Un viaje seleccionado se ve entero y en su color. Elegir a una
// persona no añade rutas: el mapa dice dónde está ahora, con la misma regla que sin nada elegido, y la línea de tiempo
// enseña todos sus viajes. Un viaje que se repetía cada año lleva la marca «↻ cada año» sobre su ruta.
// ---------------------------------------------------------------------------
/** Ventana [a, b] en que un viaje de otra persona o de un grupo está en curso: de su primera parada a su última, en el
    momento en que las coloca la línea de tiempo (BE.paradasDe, que sale de BE.estancias), no toda la fecha del viaje.
    Con la fecha entera, los dieciséis viajes de 2 Samuel 10 en adelante, que comparten de 1070 a c. 1040, se dibujaban
    a la vez durante treinta años. La ventana nunca sale de la fecha del viaje: la línea alarga la última parada hasta
    la siguiente estancia de la persona (Moisés sigue en Madián cuarenta años), y eso no es el viaje. Un viaje sin
    paradas en la línea, o cuyas paradas caen fuera de su fecha, usa su fecha. Un origen o un destino que la
    fuente no sitúa sí la alarga. */
let ventanasViaje = null;
function ventanaViaje(v) {
  if (!ventanasViaje || ventanasViaje.D !== BE.D) ventanasViaje = { D: BE.D, m: new Map() };
  if (!ventanasViaje.m.has(v)) {
    const todas = BE.paradasDe?.(v) || [], f = tramo(v.fecha), ps = todas.filter((s) => !s.lugar.area);
    let w = ps.length ? [Math.min(...ps.map((s) => s.a)), Math.max(...ps.map((s) => s.b))] : f;
    if (ps.length && f) { const a = Math.max(w[0], f[0]), b = Math.min(w[1], f[1]); w = b > a ? [a, b] : f; }
    // Un área desconocida va pegada a su vecina aunque quede fuera de la fecha (los astrólogos ya están en Jerusalén al
    // empezar la suya): sin ella, elegir su parada dejaría el viaje sin dibujar.
    for (const s of todas) if (s.lugar.area && w) w = [Math.min(w[0], s.a), Math.max(w[1], s.b)];
    ventanasViaje.m.set(v, w);
  }
  return ventanasViaje.m.get(v);
}
/** ¿Dibuja la capa «Viajes» este viaje de otra persona en t? Solo mientras duran sus paradas (ventanaViaje) y un año
    más, en gris, porque con Moisés o Pedro todos sus viajes a la vez llenarían el mapa. Los de Pablo no pasan por aquí:
    sus viajes van uno detrás de otro, de 34 a 65, y en cada fecha se ve solo el que recorre (BE.viajeActual). */
const viajeEnEpoca = (v, t) => { const w = ventanaViaje(v); return !!w && t >= w[0] && t < w[1] + 1; };
/** Vértice de una parada en la ruta de un viaje: el punto de su lugar o, si el lugar es incierto, su candidato
    preferido o el centro de su zona. Lo dice BE.puntoLugar (trayectorias.js), que es también donde BE.donde pone a la
    persona. { c: [lon, lat], incierto } o null si no hay ninguno. Sin esto, Perea, Efraín o Sodoma dejaban su viaje
    sin línea. */
function verticeRuta(l) {
  return BE.puntoLugar(l);
}
/** Una parada pendiente de verificar (`estado: pendiente`) es casi siempre una deducción (README de la investigación,
    «Viajes»), y alguna vez un lugar del texto con la fecha por confirmar: el tramo que llega a ella o sale de ella se
    dibuja de puntos, para no dibujarla con la misma línea que el texto. La leyenda dice «pendiente», no «deducida». */
const deducida = (p) => p?.estado === 'pendiente';
function geoRutas(w) {
  const V = BE.viajeActual(w);
  const hecho = [], falta = [], rastro = [];
  const dibujados = new Map();         // viaje → color: los que se dibujan, también el que no tiene dos paradas con sitio
  if (V) {
    dibujados.set(V, colorViaje(V.id));
    const ps = BE.P.filter((s) => s.viaje === V);
    const corte = w.parada ? w.en.i : (w.en.viaje === V ? w.en.i : -1);
    const color = colorViaje(V.id);
    // Los vértices son los de verticeRuta, como en los demás viajes; una parada sin dónde dibujarse se salta.
    const vs = ps.map((s) => ({ s, v: verticeRuta(s.lugar) })).filter((x) => x.v);
    const vistos = new Set();
    const parKey = (a, b) => `${a.s.lugar.id}->${b.s.lugar.id}`;
    for (let k = 0; k < vs.length - 1; k++) {
      const A = vs[k], B = vs[k + 1];
      const vuelta = vistos.has(parKey(B, A));
      vistos.add(parKey(A, B));
      const seg = vuelta ? arcoPts(A.v.c, B.v.c, 0.09) : [A.v.c, B.v.c];
      const props = { viaje: V.id, incierto: A.v.incierto || B.v.incierto, deducido: deducida(A.s.p) || deducida(B.s.p), color };
      if (B.s.i <= corte) hecho.push(linea(seg, props));
      else if (A.s.i <= corte && !w.parada && w.pos) {
        hecho.push(linea([A.v.c, w.pos], props));
        falta.push(linea([w.pos, B.v.c], props));
      } else falta.push(linea(seg, props));
    }
    const de = verticeRuta(w.en.lugar), a = w.sig && verticeRuta(w.sig.lugar);
    if (!w.parada && w.en.viaje !== V && w.pos && de && a) {             // tramo de enlace entre dos viajes
      hecho.push(linea([de.c, w.pos], { viaje: V.id, incierto: false, deducido: false, color }));
      falta.push(linea([w.pos, a.c], { viaje: V.id, incierto: false, deducido: false, color }));
    }
  }
  for (const v of BE.D.viajes) {
    if (v === V) continue;
    const quien = BE.duenoViaje(v);
    const elegido = E.sel?.tipo === 'viaje' && E.sel.id === v.id;
    const ver = elegido || (F.capas.viajes && quien !== 'pablo' && viajeEnEpoca(v, E.t));
    if (!ver) continue;
    // Los destinos en paralelo (`branches_from`) no van en la línea: cada uno lleva su trazo desde su parada de salida.
    const ordenadas = [...(v.paradas || [])].sort((a, b) => a.orden - b.orden);
    const ramas = ordenadas.filter((p) => p.branches_from != null);
    const pts = ordenadas.filter((p) => p.branches_from == null).map((p) => { const x = verticeRuta(BE.L[p.lugar]); return x && { ...x, deducida: deducida(p), orden: p.orden }; }).filter(Boolean);
    // Sin elegirlo, un viaje solo se ve mientras duran sus paradas y un año más (viajeEnEpoca, ventanaViaje): en curso o
    // ya pasado, nunca por venir. El viaje elegido va entero y en su color aunque esté fuera de su fecha.
    const estado = elegido || E.t < ventanaViaje(v)[1] ? 'actual' : 'pasado';
    const c = estado === 'pasado' ? apagar(colorViaje(v.id), 0.45) : colorViaje(v.id);
    const props = { viaje: v.id, estado, color: c };
    dibujados.set(v, c);
    // Un trazo por cada tramo seguido del mismo tipo: firme entre lugares con punto, a trazos si toca un lugar incierto
    // y de puntos si llega a una parada deducida o sale de ella.
    if (pts.length >= 2) {
      let tramoRuta = [pts[0].c], incierto = null, deducido = null;
      for (let k = 1; k < pts.length; k++) {
        const inc = pts[k - 1].incierto || pts[k].incierto, ded = pts[k - 1].deducida || pts[k].deducida;
        if (incierto !== null && (inc !== incierto || ded !== deducido)) { rastro.push(linea(tramoRuta, { ...props, incierto, deducido })); tramoRuta = [pts[k - 1].c]; }
        incierto = inc; deducido = ded;
        tramoRuta.push(pts[k].c);
      }
      rastro.push(linea(tramoRuta, { ...props, incierto, deducido }));
    }
    // Un trazo por destino en paralelo, desde su parada de salida o, si esa no tiene dónde dibujarse, desde la última
    // de la línea antes de ella. Con las mismas reglas: a trazos hacia un lugar incierto, de puntos si toca una parada
    // pendiente. Un destino sin dónde dibujarse no lleva trazo.
    for (const p of ramas) {
      const b = verticeRuta(BE.L[p.lugar]);
      const a = [...pts].reverse().find((x) => x.orden <= p.branches_from);
      if (!a || !b) continue;
      rastro.push(linea([a.c, b.c], { ...props, incierto: a.incierto || b.incierto, deducido: a.deducida || deducida(p), rama: a.orden }));
    }
  }
  return { hecho, falta, rastro, V, dibujados };
}

/** Viajes dibujados que se repetían cada año (`repeats: yearly`), en el orden de los datos. */
const viajesRepetidos = (g) => {
  const ids = new Set([...g.hecho, ...g.falta, ...g.rastro].map((f) => f.properties.viaje));
  return BE.D.viajes.filter((v) => v.repeats === 'yearly' && ids.has(v.id));
};
/** La marca «↻ cada año» de cada viaje dibujado que se repite: en medio de su tramo más largo, lejos de los nombres de
    sus lugares, y del color de su ruta. */
const marcasRepite = new Map();       // id de viaje → marker
function pintarRepite(g) {
  const vs = viajesRepetidos(g), vivos = new Set(vs.map((v) => v.id));
  for (const [id, m] of marcasRepite) if (!vivos.has(id)) { m.remove(); marcasRepite.delete(id); }
  for (const v of vs) {
    const fs = [...g.hecho, ...g.falta, ...g.rastro].filter((x) => x.properties.viaje === v.id);
    let a = null, b = null, f = fs[0];
    for (const x of fs) {
      const cs = x.geometry.coordinates;
      for (let i = 1; i < cs.length; i++) {
        if (!a || Math.hypot(cs[i][0] - cs[i - 1][0], cs[i][1] - cs[i - 1][1]) > Math.hypot(b[0] - a[0], b[1] - a[1])) { [a, b] = [cs[i - 1], cs[i]]; f = x; }
      }
    }
    let m = marcasRepite.get(v.id);
    if (!m) {
      const el = document.createElement('span');
      el.className = 'marca-repite';
      el.dataset.viaje = v.id;
      el.textContent = '↻ cada año';
      el.title = `${v.nombre}: se repetía cada año`;
      m = new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, -6] }).setLngLat([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]).addTo(map);
      marcasRepite.set(v.id, m);
    }
    m.setLngLat([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    m.getElement().style.setProperty('--viajero', f.properties.color);
  }
}

// ---------------------------------------------------------------------------
// Origen o destino que nadie sitúa: la línea del viaje se desvanece
// ---------------------------------------------------------------------------
const RUMBO_GRADOS = { north: 0, northeast: 45, east: 90, southeast: 135, south: 180, southwest: 225, west: 270, northwest: 315 };
const marcasFundido = new Map();      // clave de la parada → marker
/** Los extremos de un viaje sin dónde dibujarse: { s, k, llega }, con s la parada sin sitio, k su vecina con sitio y
    llega si el viaje viene de allí. Una parada sin sitio en medio del viaje no cuenta: la línea sigue de una vecina a la
    otra. */
function extremosSinSitio(v) {
  const ps = BE.paradasDe(v), conSitio = ps.filter((s) => verticeRuta(s.lugar));
  if (!conSitio.length) return [];
  const primera = conSitio[0], ultima = conSitio[conSitio.length - 1];
  return ps.filter((s) => !verticeRuta(s.lugar) && (s.i < primera.i || s.i > ultima.i))
    .map((s) => ({ s, k: s.i < primera.i ? primera : ultima, llega: s.i < primera.i }));
}
/** Un trazo corto que se desvanece junto a la última parada conocida (o a la primera, si el viaje viene de allí). Va hacia
    el rumbo que da la fuente o hacia la zona que conjetura una publicación; sin ninguno de los dos no se dibuja, porque
    señalaría un lado que nadie dice. No marca un sitio ni una distancia: la ficha del viaje dice que no se sabe dónde. */
function pintarFundidos(dibujados) {
  const vivos = new Set();
  for (const [v, color] of dibujados) {
    for (const { s, k } of extremosSinSitio(v)) {
      const de = verticeRuta(k.lugar).c, a = s.lugar.area?.zonas?.[0]?.centro, rumbo = RUMBO_GRADOS[s.lugar.area?.rumbo];
      const grados = rumbo ?? (a ? (Math.atan2(a[0] - de[0], ((mercY(a[1]) - mercY(de[1])) * 180) / Math.PI) * 180) / Math.PI : null);
      if (grados == null) continue;
      vivos.add(s.key);
      let m = marcasFundido.get(s.key);
      if (!m) {
        const el = document.createElement('span');
        el.className = 'viaje-fundido';
        el.dataset.parada = s.key;
        el.setAttribute('aria-hidden', 'true');
        el.innerHTML = '<span></span>';
        m = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(de).addTo(map);
        marcasFundido.set(s.key, m);
      }
      m.setLngLat(de);
      m.getElement().style.setProperty('--viajero', color);
      m.getElement().style.setProperty('--giro', `${grados - 90}deg`);
    }
  }
  for (const [k, m] of marcasFundido) if (!vivos.has(k)) { m.remove(); marcasFundido.delete(k); }
}
/** Cómo nombra el sitio la fuente de una conjetura: «Perspicacia «Estrella»», un capítulo («Jueces 21») o la obra. */
const fuenteCorta = (id) => {
  const f = BE.D.fuentes?.[id];
  if (!f) return '';
  if (/^Perspicacia/.test(f.obra || '')) return `Perspicacia «${f.titulo}»`;
  if (/Traducción del Nuevo Mundo/.test(f.obra || '')) return f.titulo;
  return `«${f.obra || f.titulo}»`;
};
/** «zona probable: región de Babilonia, según Perspicacia «Estrella»»: lo que dice la ficha de una parada sin sitio.
    Según quién lo dice `according_to` de la zona, la fuente que la propone. */
const textoZona = BE.textoZona = (z) => `zona ${z.fuerza === 'possible' ? 'posible' : 'probable'}: ${z.nombre}${z.segun ? `, según ${fuenteCorta(z.segun)}` : ''}`;

// ---------------------------------------------------------------------------
// Cartas
// ---------------------------------------------------------------------------
/** ¿Se dibuja esta carta? Con la capa encendida, las cercanas a la fecha o todas. La selección siempre se ve. */
function cartaEnMapa(c, t) {
  if (E.sel?.tipo === 'carta' && E.sel.id === c.id) return true;
  if (!F.capas.cartas) return false;
  return F.todasCartas || cartaVisible(c, t);
}
/** Semántica de v0 («cerca de esta fecha»), que usan también otras vistas. */
function cartaVisible(c, t) {
  if (E.sel?.tipo === 'carta' && E.sel.id === c.id) return true;
  const tr = tramo(c.fecha);
  return !!tr && t >= tr[0] - 1 && t < tr[1] + 1;
}
const ventanaDeCarta = (c) => ((c.escritor || 'pablo') === 'pablo' ? BE.ventanaCarta(c) : (BE.ventana(c.escritor, c.fecha, c.escrita_en) || BE.ventanaFecha(c.fecha)));
function estadoCarta(c, t) {
  if (E.sel?.tipo === 'carta' && E.sel.id === c.id) return 'sel';
  const v = ventanaDeCarta(c);
  return v && t >= v[0] ? 'escrita' : 'pendiente';
}
const nombrePersona = (id) => BE.PERS[id]?.nombre || id;
function geoCartas(letters) {
  const arcos = [], halos = [], oes = [], grupos = new Map();
  for (const { c, estado } of letters) {
    const color = colorEscritor(c.escritor);
    const os = BE.origenesCarta(c).filter((id) => conPunto(BE.L[id])), ds = BE.destinosCarta(c).filter((id) => conPunto(BE.L[id]));
    // Varios lugares de escritura posibles (M-11): un arco fino y punteado los une.
    for (let i = 1; i < os.length; i++) oes.push(linea(arcoPts(coord(BE.L[os[0]]), coord(BE.L[os[i]]), 0.25), { color, id: c.id }));
    for (const o of os) {
      if (!ds.length) {
        halos.push({ type: 'Feature', properties: { id: c.id, color }, geometry: { type: 'Point', coordinates: coord(BE.L[o]) } });
        const k = `${o}|`;
        if (!grupos.has(k)) grupos.set(k, { cartas: [], pos: coord(BE.L[o]), sinDestino: true });
        grupos.get(k).cartas.push({ c, estado });
        continue;
      }
      for (const d of ds) {
        const pts = arco(BE.L[o], BE.L[d]);
        arcos.push(linea(pts, { id: c.id, estado, color }));
        const k = `${o}|${d}`;
        if (!grupos.has(k)) grupos.set(k, { cartas: [], pos: pts[16], pts });
        grupos.get(k).cartas.push({ c, estado });
      }
    }
  }
  // Cuando una carta tiene varios destinos, solo el primero lleva etiqueta.
  const vistos = new Set();
  for (const [k, g] of grupos) {
    g.cartas = g.cartas.filter(({ c }) => { const kk = `${c.id}@${k.split('|')[0]}`; if (vistos.has(kk)) return false; vistos.add(kk); return true; });
    if (!g.cartas.length) grupos.delete(k);
  }
  return { arcos, halos, oes, grupos };
}
function pintarEtiquetasCartas(grupos) {
  for (const [k, m] of marcasCarta) if (!grupos.has(k)) { m.marker.remove(); marcasCarta.delete(k); }
  for (const [k, g] of grupos) {
    let m = marcasCarta.get(k);
    if (!m) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'pildora-carta';
      const marker = new maplibregl.Marker({ element: el, anchor: g.sinDestino ? 'top' : 'center', offset: g.sinDestino ? [0, 14] : [0, 0] }).setLngLat(g.pos).addTo(map);
      m = { marker, el, spot: null, shown: false, view: '' };
      marcasCarta.set(k, m);
    }
    m.pts = g.pts;
    const sel = g.cartas.find((x) => x.estado === 'sel');
    const principal = sel?.c || g.cartas[0].c;
    const texto = g.cartas.map(({ c }) => BE.abrCarta(c)).join(' · ');
    const fecha = fechaCorta(principal.fecha).replace(' e.c.', '');
    // Portadores (G-10): la flecha lleva su nombre cuando el texto dice quién llevó la carta.
    const lleva = (sel || g.cartas.length === 1) && principal.portadores?.length ? ` · la lleva${principal.portadores.length > 1 ? 'n' : ''} ${principal.portadores.map(nombrePersona).join(' y ')}` : '';
    m.el.dataset.sel = `carta:${principal.id}`;
    m.el.className = conMarcador(m.el, `pildora-carta${sel ? ' pildora-carta--sel' : ''}${g.cartas.every((x) => x.estado === 'pendiente') ? ' pildora-carta--pendiente' : ''}`);
    m.el.style.setProperty('--carta', colorEscritor(principal.escritor));
    // El oro de Pablo se aclara en el modo reunión: su letra va con --on-ink; los demás tonos, oscuros en los dos temas, en blanco.
    m.el.style.setProperty('--carta-letra', colorEscritor(principal.escritor) === oro() ? 'var(--on-ink)' : '#fff');
    m.el.innerHTML = `${esc(sel ? principal.libro : texto)} · ${esc(fecha)}${esc(lleva)}${g.sinDestino ? ' · destino no indicado' : ''}`;
    m.el.setAttribute('aria-label', `Carta: ${g.cartas.map(({ c }) => c.libro).join(', ')}${lleva}`);
  }
}

// ---------------------------------------------------------------------------
// Lugares desconocidos (M-10, M-11, C-07, C-09): un «?» pequeño y hueco, y solo cuando están abiertos. El resto del tiempo no
// se dibujan: con zonas, franjas y abanicos el mapa no dejaba leer lo que sí se sabe. Sus candidatos, con su estado y su
// fuente, están en la ficha.
// ---------------------------------------------------------------------------
/** Lo que se abre como una sola cosa: sus lugares desconocidos llevan su «?». Una persona o un periodo no: tienen decenas. */
const ABREN = new Set(['viaje', 'parada', 'pasaje', 'evento', 'carta']);
/** Lugares desconocidos que enseñan su «?»: el elegido; los de la parada del recorrido o la fila señalada, y los del viaje, el
    pasaje, el suceso o la carta que se ha abierto. Un viaje que solo se dibuja porque toca en esa fecha no abre nada. */
function sitiosAbiertos() {
  const s = E.sel, ids = new Set();
  if (s?.tipo === 'lugar') ids.add(s.id);
  for (const id of resaltadoMapa ?? (s && ABREN.has(s.tipo) ? E.resaltado.lugares : [])) ids.add(id);
  return [...ids].filter((id) => sinSitio(BE.L[id]));
}
let claveDesconocidos = '';
function centroCandidato(c) { const g = c.geometria; return g.tipo === 'franja' ? [(g.lon + g.hasta.lon) / 2, (g.lat + g.hasta.lat) / 2] : [g.lon, g.lat]; }
/** El «?» de cada lugar abierto, en el candidato que prefiere la fuente (BE.puntoLugar); los demás candidatos, solo con el
    propio lugar elegido. Sin candidatos no hay dónde: no se dibuja nada y la ficha lo dice. */
function pintarDesconocidos() {
  const selL = E.sel?.tipo === 'lugar' ? E.sel.id : null;
  const ids = sitiosAbiertos();
  const clave = `${ids}|${selL}|${F.nivel1}|${candFoco?.lugar}:${candFoco?.i}|${ids.map((id) => nombreEn(BE.L[id], E.t))}`;
  if (clave === claveDesconocidos) return;
  claveDesconocidos = clave;
  const vivas = new Set();
  for (const id of ids) {
    const l = BE.L[id], pref = BE.puntoLugar(l);
    const usados = [];
    for (const { c, i } of candidatosVisibles(l)) {
      const preferido = c === pref?.candidato;
      if (!preferido && id !== selL) continue;
      let pos = centroCandidato(c);
      const desplazado = !preferido && usados.some(([x, y]) => Math.hypot(x - pos[0], y - pos[1]) < 0.05);
      if (desplazado) {
        const dLat = Math.min(0.65, Math.max(0.25, ((c.geometria.radio_km || 60) / 111) * 0.55));
        pos = [pos[0], pos[1] - dLat];
      }
      usados.push(pos);
      vivas.add(`${id}|${i}`);
      marcaDesconocido(`${id}|${i}`, l, c, pos, preferido, i, desplazado);
    }
  }
  for (const [k, m] of marcasCand) if (!vivas.has(k)) { m.marker.remove(); marcasCand.delete(k); }
  sucio.etiquetas = true;
}
function marcaDesconocido(k, l, c, pos, preferido, i, desplazado = false) {
  let m = marcasCand.get(k);
  if (!m) {
    const el = document.createElement('button');
    el.type = 'button';
    el.innerHTML = '<span class="cand-punto" aria-hidden="true">?</span><span class="cand-rotulo"></span>';
    el.addEventListener('click', (e) => { e.stopPropagation(); elegirCandidato(l.id, i); });
    m = { el, marker: new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(pos).addTo(map) };
    marcasCand.set(k, m);
  }
  Object.assign(m, { lugar: l.id, preferido });
  const nombre = nombreEn(l, E.t), corto = BE.t((CAND[c.estado] || CAND.alternativa).corto);
  const notaDesp = desplazado ? BE.t('map.candOffset', 'Marca desplazada para poder leerla; comparte coordenadas con otra propuesta.') : '';
  m.el.className = conMarcador(m.el, `cand${preferido ? ' cand--preferido' : ''}${candFoco?.lugar === l.id && candFoco.i === i ? ' cand--foco' : ''}`);
  m.el.title = notaDesp;
  m.el.setAttribute('aria-label', (!preferido ? BE.t('{lugar}, otro sitio propuesto: {candidato} ({estado})', { lugar: nombre, candidato: c.nombre, estado: corto })
    : BE.t('{lugar}: no se sabe con seguridad dónde estaba; ver por qué', { lugar: nombre })) + (notaDesp ? ` ${notaDesp}` : ''));
  m.el.querySelector('.cand-rotulo').innerHTML = preferido ? `<b>${esc(nombre)}</b>` : `<b>${esc(c.nombre)}</b><small>${esc(corto)}</small>`;
}
let claveFormas = '';
/** El contorno de la región elegida, si los datos lo traen (Canaán, Galilea, Benjamín). Un lugar desconocido nunca se
    dibuja como zona (F-068): solo lleva sus «?». El color sale de --tier1, que cambia con el modo reunión. */
function pintarFormas() {
  const l = E.sel?.tipo === 'lugar' ? BE.L[E.sel.id] : null, ring = formaDe(l)?.ring;
  const color = (cssVar('--tier1') || '#2a5d78');
  const clave = ring ? `${l.id}|${color}` : '';
  if (clave === claveFormas) return;
  claveFormas = clave;
  const features = ring ? [{ type: 'Feature', properties: { lugar: l.id, color }, geometry: { type: 'Polygon', coordinates: [ring] } }] : [];
  pintarFormas.rings = features.map((f) => f.geometry.coordinates[0]);
  map.getSource('be-formas').setData({ type: 'FeatureCollection', features });
}
/** La forma de una región: la suya o la de la única zona en que la sitúa la fuente. Un lugar desconocido no tiene. */
const formaDe = (l) => (conPunto(l) ? l.shape : regionConocida(l) ? l.candidatos.find((c) => c.shape)?.shape : null) || null;
/** Pulsar un «?»: abre la ficha del lugar y señala el candidato en ella y en el mapa. */
function elegirCandidato(lugar, i) {
  // Como un lugar pulsado en el mapa (base.js): el cursor solo se mueve si nada del lugar cae en la vista de la línea.
  if (!(E.sel?.tipo === 'lugar' && E.sel.id === lugar)) seleccionar({ tipo: 'lugar', id: lugar }, { mover: !!BE.lugarFueraDeVista?.(lugar), encuadrar: false });
  enfocarCandidato(lugar, i, false);
}
/** Marca un candidato (desde su fila en la ficha o desde el mapa). Con volar, el mapa va hasta él. */
function enfocarCandidato(lugar, i, volar = true) {
  candFoco = { lugar, i: +i };
  const c = candidatosDe(BE.L[lugar])?.[+i];
  if (c && volar && map) {
    // La zona de la que habla la fuente cabe en el encuadre, aunque no se dibuje: Partia no se mira como Getsemaní.
    const caja = c.shape?.bbox || cajaDe([centroCandidato(c)], Math.max(c.geometria.radio_km || 0, 15));
    repintarParaEncuadrar();
    map.fitBounds(caja, { padding: rellenoEncuadre(caja), maxZoom: 9, duration: 700 });
  }
  document.querySelectorAll('#panel-cuerpo [data-cand]').forEach((el) => {
    const on = el.dataset.cand === `${lugar}|${i}`;
    el.classList.toggle('candidato--foco', on);
  });
  sucio.mapa = true; programar();
}

// ---------------------------------------------------------------------------
// Hallazgos (F-07): una marca por lugar de hallazgo, con cuántos hay
// ---------------------------------------------------------------------------
/** ¿Hay un viaje, una parada, un recorrido guiado o un capítulo abierto? En ese modo, lo ajeno se atenúa y cede sus rótulos (I-09). */
function focoEnCurso() {
  return E.sel?.tipo === 'viaje' || E.sel?.tipo === 'parada' || E.sel?.tipo === 'recorrido'
    || (document.getElementById('vista-lectura') && !document.getElementById('vista-lectura').hidden);
}
function paradaRecorridoActual() {
  if (E.sel?.tipo !== 'recorrido') return null;
  const rc = (BE.D.recorridos || []).find((r) => r.id === E.sel.id);
  const p = rc?.paradas?.[BE.recorridos?.pasoDe?.(rc.id) ?? 0];
  return p ? BE.parseSel(p.sel) : null;
}
function personasDelFoco() {
  const s = new Set();
  const vid = E.sel?.tipo === 'viaje' ? E.sel.id : E.sel?.tipo === 'parada' ? E.sel.id.split('/')[0] : null;
  if (vid) {
    const v = BE.D.viajes?.find((x) => x.id === vid);
    if (v) { s.add(BE.duenoViaje(v)); for (const c of BE.acompanantes(v)) s.add(c); }
  }
  const selP = paradaRecorridoActual();
  if (selP) {
    if (selP.tipo === 'persona') s.add(selP.id);
    else if (selP.tipo === 'evento') {
      const ev = (BE.D.eventos || []).find((x) => x.id === selP.id);
      for (const id of ev?.personas || []) s.add(id);
    } else if (selP.tipo === 'viaje' || selP.tipo === 'parada') {
      const svid = selP.tipo === 'viaje' ? selP.id : selP.id.split('/')[0];
      const sv = (BE.D.viajes || []).find((x) => x.id === svid);
      if (sv) { s.add(BE.duenoViaje(sv)); for (const c of BE.acompanantes(sv)) s.add(c); }
    } else if (selP.tipo === 'carta') {
      const ct = (BE.D.cartas || []).find((x) => x.id === selP.id);
      if (ct?.escritor) s.add(ct.escritor);
    }
    if (BE.PERS?.[E.sel.id]) s.add(E.sel.id);
  }
  const lec = document.getElementById('vista-lectura');
  if (lec && !lec.hidden && BE.lectura?.personas) {
    for (const id of BE.lectura.personas()) s.add(id);
  }
  return s;
}
function pintarHallazgos() {
  const selH = E.sel?.tipo === 'hallazgo' ? E.sel.id : null;
  const selL = E.sel?.tipo === 'lugar' ? E.sel.id : null;
  const ventana = ventanaRelevante();
  const foco = focoEnCurso();
  // Como los lugares: el hallazgo se ve si su fecha cae en el tramo a la vista, o si es de lo seleccionado.
  const hs = (BE.D.hallazgos || []).filter((h) => conPunto(BE.L[h.lugar_hallazgo]) && (F.capas.pendientes || h.estado !== 'pendiente')
    && (h.id === selH || h.lugar_hallazgo === selL || E.resaltado?.claves?.has(`hallazgo:${h.id}`) || cruza(tramo(h.fecha_objeto), ventana)));
  const ver = F.capas.hallazgos || selH;
  const clave = `${hs.map((h) => h.id)}|${selH}|${F.capas.hallazgos}|${F.capas.pendientes}|${foco}|${E.sel?.id || ''}`;
  if (clave === pintarHallazgos.clave) return;
  pintarHallazgos.clave = clave;
  const porLugar = new Map();
  if (ver) for (const h of hs) { if (!F.capas.hallazgos && h.id !== selH) continue; if (!porLugar.has(h.lugar_hallazgo)) porLugar.set(h.lugar_hallazgo, []); porLugar.get(h.lugar_hallazgo).push(h); }
  for (const [k, m] of marcasHallazgo) if (!porLugar.has(k)) { m.marker.remove(); marcasHallazgo.delete(k); }
  for (const [lid, lista] of porLugar) {
    let m = marcasHallazgo.get(lid);
    if (!m) {
      const el = document.createElement('button');
      el.type = 'button';
      // El cuadrado queda 5 px a la derecha y 5 arriba del lugar; el borde transparente de 7 px (mapa.css) se descuenta.
      m = { el, marker: new maplibregl.Marker({ element: el, anchor: 'bottom-left', offset: [-2, 2] }).setLngLat(coord(BE.L[lid])).addTo(map) };
      marcasHallazgo.set(lid, m);
    }
    const ajeno = foco && !E.resaltado?.lugares?.has(lid) && !lista.some((h) => h.id === selH);
    m.el.className = conMarcador(m.el, `marca-hallazgo${lista.some((h) => h.id === selH) ? ' marca-hallazgo--sel' : ''}${ajeno ? ' atenuado' : ''}`);
    m.el.dataset.sel = lista.length === 1 ? `hallazgo:${lista[0].id}` : `lugar:${lid}`;
    m.el.innerHTML = `<span class="hallazgo-dibujo" aria-hidden="true"><span></span>${lista.length > 1 ? `<b>${lista.length}</b>` : ''}</span>`;
    m.el.setAttribute('aria-label', lista.length === 1 ? `Hallazgo: ${lista[0].nombre}` : `${lista.length} hallazgos en ${BE.L[lid].nombre}`);
    m.el.title = lista.map((h) => h.nombre).join(' · ');
  }
}

// ---------------------------------------------------------------------------
// Marcas de lugar
// ---------------------------------------------------------------------------
function claseLugar(l) {
  if (REGION.has(l.tipo)) return 'region';
  if (AGUA.has(l.tipo)) return 'agua';
  if (l.precision === 'incierto') return 'incierto';
  if (l.tipo === 'monte') return 'monte';
  return 'punto';
}
/** Apunta qué lugares pueden llevar marca. Su elemento se crea y se pone en la página la primera vez que cae en el encuadre
    (ponerMarca, pintarEtiquetas): MapLibre recoloca cada marca puesta en cada fotograma de un arrastre, y son más de
    setecientas. */
function crearMarcas() {
  for (const l of Object.values(BE.L)) {
    const pos = !sinSitio(l) && BE.puntoLugar(l)?.c;
    if (!pos) continue;
    const clase = claseLugar(l);
    marcasLugar.set(l.id, { marker: null, el: null, puesta: false, l, pos, clase, region: clase === 'region', hoy: nombreHoy(l) });
  }
  const p = document.createElement('div');
  p.className = 'pablo';
  p.innerHTML = `<span class="pablo-halo"></span><span class="pablo-punto"></span><span class="pablo-rotulo">Pablo<small>${esc(BE.t('map.estimatedPosShort', 'posición estimada'))}</small></span>`;
  marcaPablo = new maplibregl.Marker({ element: p, anchor: 'center' }).setLngLat([0, 0]);
}
function ponerMarca(m) {
  if (!m.el) {
    const { l, clase } = m, el = document.createElement('button');
    el.type = 'button';
    el.dataset.sel = `lugar:${l.id}`;
    el.className = clase === 'region' ? 'marca-region' : clase === 'agua' ? 'marca-agua' : `marca-lugar${clase === 'punto' ? '' : ` marca-lugar--${clase}`}`;
    el.setAttribute('aria-label', clase === 'incierto' ? BE.t('{lugar}, ubicación incierta: abrir ficha', { lugar: l.nombre }) : `${l.nombre}: abrir ficha`);
    el.innerHTML = clase === 'region' ? `<span class="region-texto">${esc(l.nombre)}</span>` : clase === 'agua' ? `<span class="etiqueta agua-texto"><span class="nombre-a">${esc(l.nombre)}</span></span>` : `<span class="punto"></span><span class="etiqueta"><span class="nombre-a">${esc(l.nombre)}</span></span>`;
    m.el = el;
    m.marker = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(m.pos);
  }
  if (!m.puesta) { m.marker.addTo(map); m.puesta = true; }
}
const quitarMarca = (m) => { if (m.puesta) { m.marker.remove(); m.puesta = false; } };
/** La zona del mapa cuyas marcas están puestas: el encuadre y medio más a cada lado. Al salir de ella, o al alejar el zoom,
    se vuelven a repartir sin esperar a que el mapa pare. */
let zonaPuesta = null;                // [oeste, sur, este, norte]
function encuadreConMargen() {
  const b = map.getBounds(), dx = (b.getEast() - b.getWest()) / 2, dy = (b.getNorth() - b.getSouth()) / 2;
  return [b.getWest() - dx, b.getSouth() - dy, b.getEast() + dx, b.getNorth() + dy];
}
const enZona = ([x, y], z) => x >= z[0] && x <= z[2] && y >= z[1] && y <= z[3];
function vigilarZona() {
  const b = map.getBounds();
  if (zonaPuesta && enZona([b.getWest(), b.getSouth()], zonaPuesta) && enZona([b.getEast(), b.getNorth()], zonaPuesta)) return;
  sucio.etiquetas = true; programar();
}
/** Las marcas con zona de 24 px alrededor de un punto (lugares, hallazgos, viajeros y candidatos); las que la tienen
    alrededor de un nombre (regiones, mares y ríos); lo que se ve de cada una, y el punto desde el que se mide la distancia. */
const ZONA = '.marca-lugar, .marca-hallazgo, .viajero, .cand';
const MARCA = `${ZONA}, .marca-region, .marca-agua`;
const DIBUJO = '.marca-lugar .punto, .marca-lugar .etiqueta, .marca-lugar .etiqueta *, .hallazgo-dibujo, .hallazgo-dibujo *, .viajero-punto, .viajero-rotulo, .cand-punto, .cand-rotulo, .cand-rotulo *, .region-texto, .region-texto *, .marca-agua .etiqueta, .marca-agua .etiqueta *';
const CENTRO = '.punto, .hallazgo-dibujo > span, .viajero-punto, .cand-punto';
/** Lo que se ve en (x, y) entre las marcas del mapa. Primero lo macizo: un punto, un cuadrado de hallazgo o una marca
    sin zona (una burbuja, un número). Después, un nombre: su caja es casi toda aire entre letras, así que no tapa el punto
    que queda debajo (el de Atalía bajo «PANFILIA»). El borde transparente de una zona no cuenta, ni un nombre escondido. */
const MACIZO = '.marca-lugar > .punto, .hallazgo-dibujo > span, .viajero-punto, .cand-punto';
// Con el dedo, el toque deja un :hover que enseña el nombre escondido de la zona tocada antes del clic (mapa.css): ese
// nombre no estaba a la vista al tocar, así que no cuenta como dibujado. Con el ratón lo enseña al-raton, y sí cuenta.
const ESCONDIDO = '.marca-lugar.sin-etiqueta:not(.al-raton) .etiqueta';
const dibujadoEn = (x, y) => {
  const pila = document.elementsFromPoint(x, y);
  // Un viajero sobre un lugar (p. ej. Epafras) se abre antes que el punto del lugar debajo (F-073).
  return pila.find((n) => n.matches('.viajero-punto, .viajero-rotulo'))
    || pila.find((n) => n.matches(MACIZO) || (n.closest('.maplibregl-marker') && !n.closest(MARCA)))
    || pila.find((n) => n.matches(DIBUJO) && !n.closest(ESCONDIDO)) || null;
};
/** El dedo tapa tres marcas o más apiñadas en un punto: cuál quería no se sabe, así que el mapa se acerca a ellas y el
    siguiente toque ya acierta. No, si tocó un viajero, una marca resaltada, un nombre a la vista o una burbuja (F-073). */
const MONTON = 3, SEPARADAS = 44;     // marcas bajo el dedo, y píxeles que las separan
function acercarMonton(x, y) {
  const dibujado = dibujadoEn(x, y);
  if (dibujado && (!dibujado.matches(MACIZO) || dibujado.matches('.viajero-punto, .marca-lugar.es-actual > .punto, .marca-lugar.resaltado > .punto'))) return false;
  const marcas = [...new Set(document.elementsFromPoint(x, y).map((n) => n.closest(ZONA)).filter(Boolean))];
  if (marcas.length < MONTON) return false;
  const c = map.getContainer().getBoundingClientRect();
  const pts = marcas.map((el) => { const r = el.querySelector(CENTRO).getBoundingClientRect(); return [(r.left + r.right) / 2 - c.left, (r.top + r.bottom) / 2 - c.top]; });
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const lado = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const z = map.getZoom(), destino = Math.min(map.getMaxZoom(), z + Math.log2((SEPARADAS * marcas.length) / Math.max(1, lado)));
  if (lado < 2 || destino - z < 0.5) return false;
  const centro = map.unproject([(Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...ys) + Math.min(...ys)) / 2]);
  map.easeTo({ center: centro, zoom: destino, duration: 500 });
  return true;
}
/** La marca que recibe un clic en (x, y): la de lo que se ve ahí; si solo hay zonas, la del punto más cercano. */
function marcaCercana(x, y) {
  const dibujado = dibujadoEn(x, y);
  if (dibujado) return dibujado.closest('.maplibregl-marker');
  const pila = document.elementsFromPoint(x, y);
  let mejor = null, d0 = Infinity;
  for (const el of new Set(pila.map((n) => n.closest(ZONA)).filter(Boolean))) {
    const r = el.querySelector(CENTRO).getBoundingClientRect();
    const d = Math.hypot((r.left + r.right) / 2 - x, (r.top + r.bottom) / 2 - y);
    if (d < d0) { d0 = d; mejor = el; }
  }
  return mejor;
}
function nombreHoy(l) {
  // El nombre de hoy lo marcan los datos (`modern: true` en el YAML, `actual` en data.json), nunca la nota.
  const n = (l?.nombres || []).find((x) => x.actual === true);
  return n ? n.nombre : null;
}
/** Nombre del lugar en la fecha t (G-11): el de `nombres` cuya época la cubre; si ninguno, el nombre principal. */
/** Nombre del lugar en la fecha t. Un nombre con fechas dice que se usaba entonces, no que sustituyera al principal
    («Ciudad de David» desde 1070 a.e.c. no deja de ser Jerusalén). Solo se cambia de nombre cuando los datos fechan
    también el principal y t cae fuera de su época (Afec antes de Antípatris). */
const enEpoca = (x, t) => (x.desde == null || t >= x.desde) && (x.hasta == null || t < x.hasta + 1);
function nombreEn(l, t) {
  const fechados = (l?.nombres || []).filter((x) => x.desde != null || x.hasta != null);
  const propio = fechados.filter((x) => x.nombre === l.nombre);
  if (!propio.length || propio.some((x) => enEpoca(x, t))) return l.nombre;
  const n = fechados.find((x) => x.nombre !== l.nombre && enEpoca(x, t));
  return n ? n.nombre : l.nombre;
}
let periodNames;
function lugaresConEpoca() {
  if (periodNames?.source !== BE.L) {
    const places = Object.values(BE.L).filter(l => l.nombres?.some(n => n.desde != null || n.hasta != null));
    periodNames = { source: BE.L, places };
  }
  return periodNames.places;
}

// setLngLat schedules a MapLibre marker update even at a stationary stop.
function moveMarker(marker, position) {
  const current = marker.getLngLat();
  if (!current || current.lng !== position[0] || current.lat !== position[1]) marker.setLngLat(position);
}

/** Escribe una fuente del mapa solo si cambió: cada escritura la vuelve a trocear entera, y al mover el cursor o reproducir
    casi todos los fotogramas dejan las rutas igual. */
const datosPuestos = new Map();       // fuente → texto de lo último que se escribió
function ponerDatos(fuente, features) {
  const texto = JSON.stringify(features);
  if (datosPuestos.get(fuente) === texto) return;
  datosPuestos.set(fuente, texto);
  map.getSource(fuente).setData({ type: 'FeatureCollection', features });
}
let clavePablo = '', claveEpocas = '', claveTiempo = '', timeWindow;
function pintarMapa() {
  if (!mapaListo || !marcaPablo) return;
  const t = E.t;
  const w = BE.dondeEsta(t);
  const g = geoRutas(w);
  const V = g.V;
  const soloViaje = E.sel?.tipo === 'viaje' ? E.sel.id : null;     // un viaje seleccionado oculta los demás
  const verViajes = F.capas.viajes || soloViaje;
  const filtra = (fs) => (!verViajes ? [] : soloViaje ? fs.filter((f) => f.properties.viaje === soloViaje) : fs);
  g.hecho = filtra(g.hecho); g.falta = filtra(g.falta); g.rastro = filtra(g.rastro);
  for (const v of [...g.dibujados.keys()]) if (!verViajes || (soloViaje && v.id !== soloViaje)) g.dibujados.delete(v);
  g.rastroVisible = [...new Set(g.rastro.map((f) => f.properties.viaje))].map((id) => BE.D.viajes.find((v) => v.id === id)).filter(Boolean);
  ponerDatos('be-hecho', g.hecho);
  ponerDatos('be-falta', g.falta);
  ponerDatos('be-rastro', g.rastro);
  // Arc coordinates and labels are fixed until a letter, its state or the palette changes.
  const letters = BE.cartasOrdenadas().filter(c => cartaEnMapa(c, t)).map(c => ({ c, estado: estadoCarta(c, t) }));
  const claveCartas = letters.map(({ c, estado }) => `${c.id}:${estado}`).join('|') + document.documentElement.className;
  if (claveCartas !== pintarMapa.claveCartas) {
    pintarMapa.claveCartas = claveCartas;
    const { arcos, halos, oes, grupos } = geoCartas(letters);
    map.getSource('be-cartas').setData({ type: 'FeatureCollection', features: arcos });
    map.getSource('be-cartas-o').setData({ type: 'FeatureCollection', features: oes });
    map.getSource('be-halo').setData({ type: 'FeatureCollection', features: halos });
    pintarEtiquetasCartas(grupos);
    sucio.etiquetas = true;
  }
  pintarDesconocidos();
  pintarFormas();
  pintarHallazgos();
  pintarRepite(g);
  pintarFundidos(g.dibujados);
  // Pablo, solo con su nombre: quién va con él lo dice la ficha, y tantos nombres taparían el mapa.
  if (w?.pos && verViajes && (!soloViaje || soloViaje === V?.id)) {
    moveMarker(marcaPablo, w.pos);
    if (!marcaPablo.puesta) { marcaPablo.addTo(map); marcaPablo.puesta = true; }
    // Misma regla de «estimada» en una parada venga de donde venga (F-085).
    const stopEst = w.parada ? !!(w.en?.p?.fecha?.aprox || w.en?.p?.estado === 'pendiente' || w.incierto) : !!(w.estimada || w.incierto);
    marcaPablo.getElement().classList.toggle('estimada', stopEst);
  } else {
    if (marcaPablo.puesta) { marcaPablo.remove(); marcaPablo.puesta = false; }
  }
  const posElegida = pintarViajeros(verViajes, w);
  g.recorridoElegida = pintarRecorridoElegida(verViajes, posElegida);
  const clave = `${V?.id}|${w?.en.key}|${w?.parada}`;
  if (clave !== clavePablo) { clavePablo = clave; sucio.etiquetas = true; }
  // El nombre de un lugar cambia con la fecha (G-11): si cambia alguno, se reescriben las etiquetas.
  const ep = lugaresConEpoca().map((l) => nombreEn(l, t)).join('|');
  if (ep !== claveEpocas) { claveEpocas = ep; sucio.etiquetas = true; }
  // Los lugares que se ven dependen de la fecha y del tramo de la línea de tiempo.
  const ventana = ventanaRelevante();
  if (!timeWindow || timeWindow[0] !== ventana[0] || timeWindow[1] !== ventana[1]) {
    timeWindow = ventana;
    const kt = [...marcasLugar.keys()].filter((id) => enTiempo(id, ventana)).join(',');
    if (kt !== claveTiempo) { claveTiempo = kt; sucio.etiquetas = true; }
  }
  pintarLeyenda(V, w, g);
  pintarMientras(t);
  // Reproduciendo, el mapa sigue a la persona elegida si es de las que viajan (sigueAElegida), y si no, a Pablo.
  const foco = sigueAElegida(personaElegida()) ? posElegida : w?.pos;
  if (E.play && foco) seguir(foco);
  vigilarSalto();
}
/** Quien va con Pablo en t según los acompañantes de sus viajes: en la parada, o en las dos del tramo que recorre, aunque
    el tramo una dos viajes (Bernabé acaba el primero en Antioquía y sale de allí con él hacia Jerusalén). */
function conPablo(t) {
  const w = BE.dondeEsta(t);
  if (!w?.en.viaje) return new Set();
  const en = BE.acompanantes(w.en.viaje, w.en.p.orden);
  if (w.parada) return new Set(en);
  if (!w.sig?.viaje) return new Set();
  const sig = new Set(BE.acompanantes(w.sig.viaje, w.sig.p.orden));
  return new Set(en.filter((x) => sig.has(x)));
}
/** La persona elegida, si no es Pablo: es a quien se mira en el mapa y a quien sigue la reproducción. */
const personaElegida = () => (E.sel?.tipo === 'persona' && E.sel.id !== 'pablo' && BE.PERS?.[E.sel.id] ? E.sel.id : null);
let companerosCache = null;
/** ¿Va con Pablo en alguna parada de sus viajes (`companions`)? Timoteo, Silas, Bernabé… Una vez por carga de datos. */
function companeroDePablo(p) {
  if (!companerosCache || companerosCache.D !== BE.D) {
    companerosCache = { D: BE.D, s: new Set(BE.D.viajes.filter((v) => BE.duenoViaje(v) === 'pablo').flatMap((v) => BE.acompanantes(v))) };
  }
  return companerosCache.s.has(p);
}
/** Dónde dibujar a la persona elegida en t. Mientras va con Pablo (conPablo), donde está él: su marcador va con el de
    Pablo, no por delante, y la reproducción la sigue a ella. Si no, donde la ponen sus datos (BE.donde). */
function dondeElegida(p, t, wPablo) {
  if (marcaPablo.puesta && wPablo?.pos && conPablo(t).has(p)) return { ...wPablo, conPablo: true };
  return BE.donde(p, t);
}
/** Marcadores de otras personas con viajes (Pedro, Jesús…) cuando BE.donde sabe dónde están, y el de la persona elegida
    aunque no tenga viajes propios. Devuelve la posición de la persona elegida, o null. */
function pintarViajeros(ver, wPablo) {
  // Un grupo (el Arca) no lleva marcador: solo su ruta.
  const duenos = new Set(BE.D.viajes.map(BE.duenoViaje).filter((p) => !BE.esGrupo(p)));
  duenos.delete('pablo');
  const elegida = personaElegida();
  // También las que ya tienen marcador: la que deja de estar elegida y no tiene viajes propios lo quita.
  const personas = new Set([...duenos, ...marcasViajero.keys(), ...(elegida ? [elegida] : [])]);
  // Quien viaja con Pablo no lleva marcador propio mientras va con él: el de Pablo marca dónde están, y la ficha de la
  // parada lo nombra («Con Pablo en esta parada», tipos/parada.js). Con uno propio, situado por sus sucesos y no por las
  // paradas de Pablo, se adelantaba a él en cada tramo y se metía debajo en cada parada: al reproducir, aparecía y
  // desaparecía.
  // La persona elegida conserva su marcador aunque vaya con Pablo: es a quien se mira. Va encima del de Pablo, con su
  // nombre siempre a la vista y «con Pablo» debajo mientras viaja con él (dondeElegida).
  const conEl = marcaPablo.puesta ? conPablo(E.t) : new Set();
  const foco = focoEnCurso(), delFoco = foco ? personasDelFoco() : null;
  const atenuarOtros = foco && delFoco.size > 0;
  let posElegida = null;
  for (const p of personas) {
    const esElegida = p === elegida;
    const w = !ver ? null : esElegida ? dondeElegida(p, E.t, wPablo) : duenos.has(p) && !conEl.has(p) ? BE.donde(p, E.t) : null;
    let m = marcasViajero.get(p);
    if (!w?.pos) { if (m?.puesta) { m.marker.remove(); m.puesta = false; } continue; }
    if (!m) {
      const el = document.createElement('button');
      el.type = 'button'; el.className = 'viajero'; el.dataset.sel = `persona:${p}`;
      // Su nombre se esconde cuando choca con otro (sin-etiqueta): el botón lo lleva siempre, como los lugares.
      el.setAttribute('aria-label', `${nombrePersona(p)}: abrir ficha`);
      el.innerHTML = `<span class="viajero-punto"></span><span class="viajero-rotulo">${esc(nombrePersona(p))}</span>`;
      el.style.setProperty('--accent', colorPersona(p));
      m = { el, marker: new maplibregl.Marker({ element: el, anchor: 'center' }), puesta: false };
      marcasViajero.set(p, m);
    }
    moveMarker(m.marker, w.pos);
    // Fecha estimada o lugar incierto (un candidato o el punto de una región): el mismo aspecto de posición estimada.
    m.el.classList.toggle('estimada', !!(w.estimada || w.incierto));
    m.el.classList.toggle('viajero--elegido', esElegida);
    const conPabloAhora = esElegida && !!w.conPablo && marcaPablo?.puesta;
    m.el.classList.toggle('con-pablo', conPabloAhora);
    const rot = m.el.querySelector('.viajero-rotulo');
    const rotHtml = `${esc(nombrePersona(p))}${conPabloAhora ? '<small>con Pablo</small>' : ''}`;
    if (rot && rot.dataset.html !== rotHtml) { rot.innerHTML = rotHtml; rot.dataset.html = rotHtml; }
    m.el.classList.toggle('atenuado', atenuarOtros && !esElegida && !delFoco.has(p));
    if (!m.puesta) { m.marker.addTo(map); m.puesta = true; }
    if (esElegida) posElegida = w.pos;
  }
  return posElegida;
}
/** ¿Sigue la reproducción a la persona elegida en vez de a Pablo? Si viaja con él o los datos la sitúan en algún sitio
    (BE.estancias): entonces, mientras no se sabe dónde está, el mapa se queda quieto en vez de irse con Pablo. */
const sigueAElegida = (p) => !!p && (companeroDePablo(p) || BE.estancias(p).length > 0);
let recorridoCache = null;
/** Recorrido de quien viaja con Pablo, para dibujarlo cuando se la elige: los lugares por los que pasa su marcador, en
    orden. Se recorre su vida de dos en dos días (o en 4000 pasos si es más larga) con la misma regla que el marcador
    (dondeElegida: con Pablo, sus paradas; si no, BE.donde), y se apunta cada lugar en el que se para, sin repetirlo
    seguido. Ordenar sus estancias por fecha no basta: una larga (Corinto de 50 a 52, «vivió en Éfeso» de 61 a 66)
    empieza antes de las cortas que contiene y la línea iba y volvía. [{ c, lugar, t }], t el primer momento en que
    llega; una vez por persona y carga de datos. */
function recorridoDe(p) {
  if (recorridoCache?.D === BE.D && recorridoCache.p === p) return recorridoCache.pts;
  const tramos = [...BE.estancias(p), ...BE.P.filter((s) => s.viaje && BE.acompanantes(s.viaje, s.p.orden).includes(p))];
  const pts = [];
  if (tramos.length) {
    const a = Math.min(...tramos.map((s) => s.a)), b = Math.max(...tramos.map((s) => s.b));
    const paso = Math.max(2 / 365.2425, (b - a) / 4000);
    for (let t = a; t <= b + paso / 2; t += paso) {
      const wp = BE.dondeEsta(t);
      const w = wp?.pos && conPablo(t).has(p) ? wp : BE.donde(p, t);
      if (!w?.pos || !w.parada || !w.en?.lugar?.id) continue;
      const lugar = w.en.lugar;
      if (pts.at(-1)?.lugar.id === lugar.id) continue;
      const v = verticeRuta(lugar);
      if (v) pts.push({ c: v.c, lugar, t });
    }
  }
  recorridoCache = { D: BE.D, p, pts };
  return pts;
}
/** El recorrido de la persona elegida, si viaja con Pablo (companeroDePablo): hasta la fecha del cursor, firme en su
    color; lo que le queda, de puntos; y un punto en cada lugar. Con Pablo seguía siendo invisible: su marcador iba bajo el
    de Pablo y solo se veía la ruta de él. Devuelve si se dibuja. */
function pintarRecorridoElegida(ver, pos) {
  const p = personaElegida();
  const pts = ver && p && companeroDePablo(p) ? recorridoDe(p) : [];
  const fs = [];
  let k = -1;
  if (pts.length >= 2) {
    const color = colorPersona(p), t = E.t;
    k = pts.findLastIndex((x) => x.t <= t);
    const hecho = pts.slice(0, k + 1).map((x) => x.c), falta = pts.slice(k + 1).map((x) => x.c);
    if (pos) { hecho.push(pos); falta.unshift(pos); } else if (hecho.length) falta.unshift(hecho.at(-1));
    if (hecho.length >= 2) fs.push(linea(hecho, { color, estado: 'hecho' }));
    if (falta.length >= 2) fs.push(linea(falta, { color, estado: 'falta' }));
    pts.forEach((x, i) => fs.push({ type: 'Feature', properties: { color, estado: i <= k ? 'hecho' : 'falta', lugar: x.lugar.id }, geometry: { type: 'Point', coordinates: x.c } }));
  }
  // k va en la clave: sin posición (pos null), pasar de k = -1 a 0 no cambia el largo de las líneas, y el primer lugar
  // pasaba a «hecho» sin que la fuente se enterase.
  const clave = fs.length ? `${p}|${k}|${JSON.stringify(fs.filter((f) => f.geometry.type === 'LineString').map((f) => f.geometry.coordinates.length))}|${pos}` : '';
  if (clave !== pintarRecorridoElegida.clave) {
    pintarRecorridoElegida.clave = clave;
    map.getSource('be-persona')?.setData({ type: 'FeatureCollection', features: fs });
  }
  pintarRecorridoElegida.features = fs;
  return fs.length > 0;
}
/** Alto que tapa la hoja inferior en pantallas estrechas. La fila del suceso y la leyenda va dentro de la hoja, así que
    cuenta también plegada; 12 px de aire. */
function altoHoja() {
  if (!estrecha()) return 0;
  // La hoja de lectura (46vh) tapa más que la de la ficha cuando está abierta.
  const lec = document.getElementById('vista-lectura');
  return Math.max($('#panel').offsetHeight, lec && !lec.hidden ? lec.offsetHeight : 0) + 12;
}
/** Parte del mapa que se ve de verdad, en píxeles del contenedor: sin el relleno propio del mapa (grafo, conexión y
    lectura tapan la izquierda en escritorio, estudio.relleno de grafo.js) ni la hoja inferior del móvil. */
function zonaLibre() {
  const c = map.getContainer(), pad = map.getPadding();
  return { x0: pad.left, x1: c.clientWidth - pad.right, y0: pad.top, y1: c.clientHeight - Math.max(pad.bottom, altoHoja()) };
}
/** Hace `cambio` (abrir o plegar la línea en el teléfono), que da o quita alto al mapa y a la hoja, y deja en medio de la
    parte libre lo que ya estaba en medio. */
function sinPerderElCentro(cambio) {
  if (!map) { cambio(); return; }
  const medio = () => { const z = zonaLibre(); return [(z.x0 + z.x1) / 2, (z.y0 + z.y1) / 2]; };
  const centro = map.unproject(medio());
  cambio();
  map.resize();
  const c = map.getContainer(), [x, y] = medio();
  map.easeTo({ center: centro, offset: [x - c.clientWidth / 2, y - c.clientHeight / 2], duration: BE.reducido() ? 0 : 300 });
}
/** Si Pablo se acerca al borde (12 %) de la parte libre (zonaLibre), el mapa lo recentra en ella. */
function seguir(pos, forzar = false) {
  if (!mapaListo || (!forzar && map.isMoving())) return;
  const hoja = altoHoja();
  const z = zonaLibre(), p = map.project(pos);
  const mx = (z.x1 - z.x0) * 0.12, my = (z.y1 - z.y0) * 0.12;
  if (p.x < z.x0 + mx || p.x > z.x1 - mx || p.y < z.y0 + my || p.y > z.y1 - my) {
    map.easeTo({ center: pos, offset: [0, -hoja / 2], duration: 900 });
  }
}
/** Tras un salto en el tiempo, Pablo no puede quedar fuera. Si los datos no lo sitúan en esa fecha y no hay selección,
    el mapa enseña la época (encuadrarEpoca), si no se ve ya. Una estancia en un lugar sin dónde dibujarlo cuenta como
    sin situar. */
function seguirPablo() {
  tSalto = E.t;
  const w = BE.dondeEsta(E.t);
  // Con una persona elegida que viaja, se sigue a ella, como al reproducir.
  const p = personaElegida();
  if (sigueAElegida(p)) {
    if (mapaListo && marcaPablo) pintarMapa();
    const m = marcasViajero.get(p);
    if (m?.puesta) seguir(m.marker.getLngLat().toArray(), true);
    return;
  }
  if (w?.pos) seguir(w.pos, true);
  else if (!E.sel) encuadrarEpoca(E.t, { siVisible: true });
}
/** Un salto grande en el tiempo sin selección (una fecha escrita, un año buscado, un clic lejano en la pista a escala de
    milenios) reencuadra como seguirPablo, un momento después de que el cursor se pare. Reproducir y arrastrar poco a poco
    no reencuadran: se compara cada fotograma con el anterior, y cada uno avanza menos que SALTO por muchos años que sumen.
    Un paso pequeño justo después de un salto cancela el reencuadre pendiente: ya se está arrastrando. */
const SALTO = 20;
let tSalto = null, saltoTimer = 0;
function vigilarSalto() {
  const d = tSalto == null ? 0 : Math.abs(E.t - tSalto);
  tSalto = E.t;
  if (E.sel || E.play) { clearTimeout(saltoTimer); return; }
  if (d === 0) return;
  clearTimeout(saltoTimer);
  if (d < SALTO) return;
  saltoTimer = setTimeout(() => { if (!E.sel && !E.play && mapaListo) seguirPablo(); }, 300);
}

// ---------------------------------------------------------------------------
// Relevancia en el tiempo: el mapa solo dibuja los lugares que tienen algo (suceso, periodo, parada, carta, hallazgo,
// persona que vivió allí) en el tramo que enseña la línea de tiempo, como mucho 250 años a cada lado del cursor y
// nunca menos de medio año. Lo que implica la selección, el viaje en curso y las cartas dibujadas se ven siempre.
// ---------------------------------------------------------------------------
const MEDIO_TRAMO = 250;
let tramosCache = null;
/** Tramos [a, b] de los hechos fechados de un lugar (BE.hechosDe de tipos/lugar.js), una vez por carga de datos. */
function tramosDe(id) {
  if (!tramosCache || tramosCache.D !== BE.D) tramosCache = { D: BE.D, m: new Map() };
  let v = tramosCache.m.get(id);
  if (!v) { v = (BE.hechosDe?.(id) || []).map((h) => h.tr).filter(Boolean); tramosCache.m.set(id, v); }
  return v;
}
function ventanaRelevante() {
  const t = E.t, [v0, v1] = E.vista;
  return [Math.min(t - 0.5, Math.max(v0, t - MEDIO_TRAMO)), Math.max(t + 0.5, Math.min(v1, t + MEDIO_TRAMO))];
}
const cruza = (tr, w) => !!tr && tr[0] <= w[1] && tr[1] >= w[0];
const enTiempo = (id, w = ventanaRelevante()) => tramosDe(id).some((tr) => cruza(tr, w));

// ---------------------------------------------------------------------------
// Etiquetas: estados, nombres por época y de hoy (M-03, G-11), reparto sin solapes por importancia (M-14) y
// agrupación de puntos cercanos (M-15). Las dos cosas son fijas para cada zoom y monótonas: al acercarse, un grupo
// solo se parte y un rótulo que ya se veía no se esconde. Para eso cada rótulo tiene un tramo de zoom [desde, hasta)
// calculado de una vez, no en cada fotograma: dos rótulos se tocan en pantalla por debajo de cierto zoom, porque la
// distancia en píxeles entre sus anclas crece con 2^zoom y su tamaño no cambia.
// ---------------------------------------------------------------------------
function etiquetaHtml(m) {
  const l = m.l;
  const antiguo = nombreEn(l, E.t), hoy = m.hoy;
  let a = antiguo, b = '', sinActual = false;
  if (F.nombres === 'actuales') { a = hoy || antiguo; sinActual = !hoy; }
  else if (F.nombres === 'ambos' && hoy) {
    if (E.mapa === 'actual') { a = hoy; b = antiguo; } else b = `hoy ${hoy}`;
  }
  return `<span class="nombre-a${sinActual ? ' nombre-a--sin-actual' : ''}">${esc(a)}</span>${b ? `<small class="nombre-b">${esc(b)}</small>` : ''}`;
}
/** Posición en píxeles del mundo a zoom 0 (teselas de 512 px). A zoom z, la distancia en pantalla es esta por 2^z. */
function mundo0(pos) { const c = maplibregl.MercatorCoordinate.fromLngLat(pos); return { x: c.x * 512, y: c.y * 512 }; }
const NIVEL_MIN = 2, NIVEL_MAX = 14, RADIO_GRUPO = 16;
/** Agrupación anidada, como supercluster: se empieza con cada punto suelto al zoom 14 y, bajando de nivel en nivel,
    se juntan los grupos que quedan a menos de 16 px. Un grupo de un nivel es la unión de grupos del nivel de encima, así
    que al acercarse un grupo solo se parte. Devuelve, para cada punto, el zoom desde el que va suelto, y las burbujas
    ({ ids, pos, desde, hasta }) de los grupos de tres o más. */
let cacheGrupos = { clave: null };
function agrupamiento(puntos) {
  const clave = puntos.map((p) => p.id).join(',');
  if (cacheGrupos.clave === clave) return cacheGrupos;
  const w = puntos.map((p) => mundo0(p.pos));
  let grupos = puntos.map((_, i) => ({ ids: [i], x: w[i].x, y: w[i].y }));
  const libre = new Map(puntos.map((p) => [p.id, -Infinity]));
  const burbujas = new Map();         // clave de miembros → burbuja
  for (let n = NIVEL_MAX; n >= NIVEL_MIN; n--) {
    const s = 2 ** n, usado = new Set(), nuevos = [];
    for (let i = 0; i < grupos.length; i++) {
      if (usado.has(i)) continue;
      const g = grupos[i], junta = [g];
      for (let j = i + 1; j < grupos.length; j++) {
        if (!usado.has(j) && Math.hypot((grupos[j].x - g.x) * s, (grupos[j].y - g.y) * s) < RADIO_GRUPO) { usado.add(j); junta.push(grupos[j]); }
      }
      const ids = junta.flatMap((x) => x.ids).sort((a, b) => a - b);
      nuevos.push({ ids, x: ids.reduce((t, k) => t + w[k].x, 0) / ids.length, y: ids.reduce((t, k) => t + w[k].y, 0) / ids.length });
    }
    grupos = nuevos;
    for (const g of grupos) {
      if (g.ids.length < 3) continue;
      for (const k of g.ids) libre.set(puntos[k].id, Math.max(libre.get(puntos[k].id), n + 1));
      const k = g.ids.join(',');
      const b = burbujas.get(k);
      if (b) b.desde = n;
      else {
        const ms = g.ids.map((i) => puntos[i]);
        burbujas.set(k, { ids: ms.map((p) => p.id), pos: [ms.reduce((t, p) => t + p.pos[0], 0) / ms.length, ms.reduce((t, p) => t + p.pos[1], 0) / ms.length], desde: n, hasta: n + 1 });
      }
    }
  }
  const lista = [...burbujas.values()];
  for (const b of lista) if (b.desde === NIVEL_MIN) b.desde = -Infinity;
  cacheGrupos = { clave, libre, burbujas: lista };
  return cacheGrupos;
}
/** Tramo de zoom (zlo, zhi) en que se tocan dos cajas { x0, x1, y0, y1 } (px, relativas a su ancla) con anclas a y b
    en píxeles de zoom 0; null si nunca se tocan. */
function choqueZoom(A, B) {
  const tramoEje = (d, lo, hi) => {
    if (Math.abs(d) < 1e-9) return lo < 0 && hi > 0 ? [0, Infinity] : null;
    return d > 0 ? [Math.max(0, lo / d), hi / d] : [Math.max(0, hi / d), lo / d];
  };
  const ex = tramoEje(B.w.x - A.w.x, A.caja.x0 - 3 - B.caja.x1, A.caja.x1 + 3 - B.caja.x0);
  const ey = tramoEje(B.w.y - A.w.y, A.caja.y0 - 1 - B.caja.y1, A.caja.y1 + 1 - B.caja.y0);
  if (!ex || !ey) return null;
  const s0 = Math.max(ex[0], ey[0]), s1 = Math.min(ex[1], ey[1]);
  if (!(s1 > s0)) return null;
  return [s0 > 0 ? Math.log2(s0) : -Infinity, Math.log2(s1)];
}
/** Reparto fijo: recorre los rótulos en orden (primero los que se ven siempre, luego por el zoom en que aparecen, por
    importancia y, a igual importancia, el lugar de sitio seguro y el que tiene más hechos) y recorta el tramo [desde, hasta) de cada uno para que
    no pise a los anteriores. Uno que aparece al acercarse empieza después de su último choque; uno con fin (regiones,
    agua) acaba antes de su primer choque. Siguiendo una ruta, una parada en foco solo aparta a lo que no es de la ruta
    si choca con ello a este zoom y se dibuja en él: una que perdió contra la parada actual no deja sin nombre a otros
    (Listra y Derbe junto a Iconio, en el primer viaje a zoom 4,8). Si luego se dibuja, el reintento les quita el sitio. */
function repartir(items, burbujas, zoom) {
  const orden = [...items].sort((a, b) => (b.prio >= 90) - (a.prio >= 90) || (a.prio >= 90 ? b.prio - a.prio : 0)
    || (a.hasta < Infinity) - (b.hasta < Infinity) || a.desde - b.desde || b.prio - a.prio || !!a.incierto - !!b.incierto || (b.peso || 0) - (a.peso || 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const puestos = [];
  const recortar = (x, otro) => {
    const c = choqueZoom(otro, x);
    // Un choque que solo pasaría por encima del zoom máximo no cuenta: los números de un recorrido van anclados a unos
    // píxeles de su lugar y, a zoom 20, acababan pisando su nombre y escondían Jerusalén y Betania a cualquier zoom.
    if (!c || c[0] >= ZOOM_MAX) return;
    const bs = Math.max(otro.d, c[0]), be = Math.min(otro.h, c[1]);
    if (!(be > bs) || be <= x.d || bs >= x.h) return;
    if (otro.foco && !x.foco && !(bs <= zoom && zoom < be)) return;
    if (x.hasta === Infinity || bs <= x.d) x.d = Math.max(x.d, be); else x.h = Math.min(x.h, bs);
  };
  for (const x of items) { x.d = x.desde; x.h = x.hasta; }
  const obstaculos = items.filter((x) => x.obstaculo);
  for (const x of orden) {
    if (x.obstaculo) { puestos.push(x); continue; }   // un punto que se dibuja siempre no cede su sitio
    // Las burbujas solo apartan a lo secundario (< 50); lo del viaje o de la selección se dibuja encima de ellas.
    if (x.prio < 50) for (const b of burbujas) recortar(x, b);
    // Los puntos de candidatos y hallazgos apartan a todos los rótulos de candidatos y zonas, vayan antes o después en
    // el orden (el nombre «ʽAmwas» no pasa por encima del punto de El-Qubeiba). A un nombre de lugar solo lo apartan los
    // puntos del lugar elegido o de la parada; los demás quedan debajo de él (z-index 1), como Betfagué junto al monte
    // de los Olivos.
    if (x.cand) for (const p of obstaculos) { if (x.d >= x.h) break; if (p.el !== x.el) recortar(x, p); }
    for (const p of puestos) { if (x.d >= x.h) break; if (!p.obstaculo || p.exento) recortar(x, p); }
    if (x.d < x.h) puestos.push(x);
  }
}
/** Where else the name of a person or of an unknown place («?») can go when it lies on the dot of a place: the dot is drawn
    over it and takes a letter. The first that is free is taken (keepOffDots). A person of the open story or chapter whose
    name found no room (Jesús in Mateo 4, some pixels under «Leyenda») is given the first free side too. */
const NAME_SIDES = ['name-two', 'name-left', 'name-right'];
function keepOffDots(marks, dots, names, free) {
  const over = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
  for (const { el, label, named } of marks) {
    const hidden = el.classList.contains('sin-etiqueta');
    if (hidden ? !named : !dots.some((d) => over(label.getBoundingClientRect(), d))) continue;
    const others = names.filter((n) => n.el !== el && !n.el?.classList.contains('sin-etiqueta')).map((n) => n.medir.getBoundingClientRect());
    const side = NAME_SIDES.find((c) => {
      el.classList.add(c);
      const r = label.getBoundingClientRect();
      if (free(r) && ![...dots, ...others].some((o) => over(r, o))) return true;
      el.classList.remove(c);
      return false;
    });
    if (side) { el.classList.remove('sin-etiqueta'); names.push({ el, medir: label }); }
  }
}
/** The label of a letter sits in the middle of its arc. Where a dot, a find, a name or a card covers it there, it takes the
    nearest free place: first along the arc, then beside it. The place (`spot`: a point of the arc and a side) is chosen once
    per settled view and kept while it is free, so the label does not jump while the map moves or the date plays. The marker
    stands on that point of the arc, so MapLibre keeps it there in every frame of a zoom. A label that lost its turn to a
    stronger name (not `drawn`) stays hidden; a card hides one only when it covers its place and no other is free. */
const ARC_MIDDLE = 16, ARC_REACH = 11;     // of the 33 points of the arc; its ends belong to the two places
const LETTER_SPOTS = [0, -1, 1].flatMap((side) => Array.from({ length: 2 * ARC_REACH + 1 }, (_, i) => [ARC_MIDDLE + (i % 2 ? 1 : -1) * Math.ceil(i / 2), side]));
function placeLetterLabels(letters, names, frame, free, touch) {
  if (!letters.length) return;
  const { lng, lat } = map.getCenter(), view = [lng, lat, map.getZoom(), frame.width, frame.height].join();
  const moving = map.isMoving(), playing = E.play || E.rest || E.scrubbing, placed = [];
  let busy = null;
  for (const { m, caja, drawn } of letters) {
    m.el.classList.toggle('sin-etiqueta', !drawn);
    if (!drawn) { m.shown = false; continue; }
    const w = caja.x1, h = caja.y1;
    const line = [];   // los puntos del arco en pantalla, según se piden
    const at = ([i, side]) => { const p = line[i] ??= map.project(m.pts[i]); return [p.x + side * (w + 5), p.y]; };
    const box = ([x, y], air = 0) => ({ left: frame.left + x - w - air, right: frame.left + x + w + air, top: frame.top + y - h - air, bottom: frame.top + y + h + air });
    let show;
    if (m.shown && (moving || (playing && m.view === view))) show = free(box(at(m.spot)));
    else {
      busy ??= [...map.getContainer().querySelectorAll('.hallazgo-dibujo, .marca-lugar:not(.agrupado) > .punto, .viajero-punto, .pablo-punto'), ...names.map((x) => x.medir)]
        .map((e) => e.getBoundingClientRect()).filter((r) => r.width);
      const ok = (spot) => { const p = at(spot), wide = box(p, 2), hit = (o) => touch(wide, o); return !busy.some(hit) && !placed.some(hit) && free(box(p)); };
      const spot = m.spot && ok(m.spot) ? m.spot : LETTER_SPOTS.find(ok);
      m.spot = spot || m.spot || LETTER_SPOTS[0];
      m.view = view;
      m.shown = show = !!spot || free(box(at(m.spot)));
      m.marker.setLngLat(m.pts[m.spot[0]]).setOffset([m.spot[1] * (w + 5), 0]);
    }
    if (show) placed.push(box(at(m.spot)));
    m.el.classList.toggle('sin-etiqueta', !show);
  }
}
const firma = (el) => [...el.classList].filter((c) => c !== 'sin-etiqueta' && c !== 'agrupado' && c !== 'rotulo-izq' && !NAME_SIDES.includes(c) && !c.startsWith('maplibregl-')).join('.');
function pintarEtiquetas() {
  if (!mapaListo) return;
  const w = BE.dondeEsta(E.t);
  const V = BE.viajeActual(w);
  const psV = V ? BE.P.filter((s) => s.viaje === V) : [];
  const corte = w ? w.en.i : -1;
  const visitados = new Set(), futuros = new Set();
  if (F.capas.viajes) psV.forEach((s) => { (w && w.en.viaje === V && s.i <= corte ? visitados : futuros).add(s.lugar.id); });
  visitados.forEach((id) => futuros.delete(id));
  const actual = w && w.parada && F.capas.viajes ? w.en.lugar.id : null;
  const deCartas = new Set();
  for (const c of BE.D.cartas) if (cartaEnMapa(c, E.t)) { BE.origenesCarta(c).forEach((x) => deCartas.add(x)); BE.destinosCarta(c).forEach((x) => deCartas.add(x)); }
  const res = resaltadoMapa ?? E.resaltado?.lugares;
  const selL = E.sel?.tipo === 'lugar' ? E.sel.id : null;
  const zoom = map.getZoom();
  const ventana = ventanaRelevante();
  const vecinos = conFoco ? vecinosEnFoco(w) : null;
  // Sin selección, los lugares que enseñan la época (los que encuadra encuadrarEpoca) se nombran como una ciudad mayor:
  // en 2001 a.e.c. el mapa se va a Ur, y Ur tiene que llevar su nombre a ese zoom.
  const deEpoca = E.sel ? null : lugaresEpocaEn(E.t), asked = nearNow();
  const items = [], puntos = [], marcas = [];
  const conFocoTeclado = document.activeElement?.dataset?.sel;
  zonaPuesta = encuadreConMargen();
  for (const [id, m] of marcasLugar) {
    const enRes = res ? res.has(id) : false;
    const esSel = selL === id;
    const vecino = !!vecinos?.has(id);
    const oculto = !F.capas.pendientes && m.l.estado === 'pendiente' && !enRes && !esSel && !vecino;
    const fijo = esSel || enRes || vecino || id === actual || visitados.has(id) || futuros.has(id) || deCartas.has(id) || !!deEpoca?.has(id);
    const otraEpoca = !oculto && !fijo && m.clase !== 'agua' && !enTiempo(id, ventana);
    // Lo que se va a dibujar y cae en la zona, lo elegido y lo que tiene el foco del teclado están en la página; lo demás, no.
    const suyo = conFocoTeclado === `lugar:${id}`;
    const puesta = suyo || (!oculto && !otraEpoca && (esSel || enZona(m.pos, zonaPuesta)));
    if (puesta) ponerMarca(m); else quitarMarca(m);
    const suave = enRes && !resaltadoMapa && !!E.resaltado?.principales && !E.resaltado.principales.has(id);
    const principal = MAYORES.has(id) || !!deEpoca?.has(id) || visitados.has(id) || futuros.has(id) || deCartas.has(id) || (enRes && !suave);
    if (!puesta) {
      // La agrupación no depende del encuadre: una burbuja no cambia de número al mover el mapa.
      if (!oculto && !otraEpoca && !fijo && !MAYORES.has(id) && !m.region && m.clase !== 'agua') puntos.push({ id, pos: m.pos, desde: 6.3 });
      continue;
    }
    const cls = m.el.classList;
    cls.toggle('oculto', oculto);
    cls.toggle('otra-epoca', otraEpoca);
    cls.toggle('pendiente', m.l.estado === 'pendiente');
    cls.toggle('es-actual', id === actual);
    cls.toggle('visitado', visitados.has(id));
    cls.toggle('futuro', futuros.has(id));
    cls.toggle('de-carta', deCartas.has(id));
    cls.toggle('resaltado', enRes && !suave);
    cls.toggle('resaltado-suave', suave);
    cls.toggle('atenuado', !!res && !enRes);
    cls.toggle('menor', !principal);
    if (oculto || otraEpoca) continue;
    if (!m.region) {
      const html = etiquetaHtml(m);
      const et = m.el.querySelector('.etiqueta');
      if (et.dataset.html !== html) { et.innerHTML = html; et.dataset.html = html; }
    } else {
      const n = nombreEn(m.l, E.t);
      const rt = m.el.querySelector('.region-texto');
      if (rt.textContent !== n) rt.textContent = n;
    }
    // Importancia y tramo de zoom en que puede verse el rótulo (I-09): primero el lugar pedido, luego paradas, luego la persona.
    let prio, desde = -Infinity, hasta = Infinity;
    if (esSel) prio = 102;
    else if (id === actual && !(vecinos && vecinosMapa)) prio = 100;
    else if (E.sel?.tipo === 'evento' && enRes && !suave) prio = 94;
    else if (resaltadoMapa?.has(id)) prio = 92;             // la parada del recorrido o la fila elegida en «Nombres»
    else if (vecino) prio = 90;                              // la parada de antes y la de después (vecinosEnFoco)
    else if (asked?.includes(id)) prio = 89;                  // la pregunta es sobre ese lugar (#cerca): su nombre no falta, y el de quien está allí tampoco
    else if (enRes && !suave) prio = 80;
    else if (visitados.has(id) || futuros.has(id)) prio = 60;
    else if (deCartas.has(id)) prio = 50;
    // Un lugar secundario de la persona elegida espera a que haya sitio; su punto se ve siempre.
    else if (suave) { prio = 55; desde = 5.5; }
    else if (MAYORES.has(id) || deEpoca?.has(id)) { prio = 40; desde = 4.3; }
    else { prio = 20; desde = m.clase === 'incierto' ? 6.8 : 6.3; }   // primero se nombran los seguros
    if (MAYORES.has(id) && prio < 90) prio += 5;          // Jerusalén gana a Betania cuando las dos son de la selección
    // Una región o un mar de la selección se nombra siempre; en un suceso gana a los viajeros (I-09), en viajes cede a paradas.
    const prioRegEnRes = E.sel?.tipo === 'evento' ? 94 : 75;
    if (m.region) { if (esSel) prio = 98; else if (enRes) prio = suave ? 55 : prioRegEnRes; else { prio = 10; desde = 3.6; hasta = 8; } }
    if (m.clase === 'agua') { if (esSel) prio = 98; else if (enRes) prio = suave ? 55 : prioRegEnRes; else { prio = 12; desde = m.l.tipo === 'mar' ? 4 : 6.5; } }
    // Los nombres de lugar van por encima de los puntos de candidatos y hallazgos que los rodean; los resaltados, también
    // por encima de los «?» (z-index 2): en la entrada en Jerusalén, Betfagué y el monte
    // de los Olivos van juntos y el nombre del monte se lee por encima del punto.
    m.el.style.zIndex = !enRes && id !== actual ? '1' : '3';
    const deLugar = !m.region && m.clase !== 'agua';
    // Fuera de una ruta, nada es de la ruta. Una región o un mar de la ruta tampoco: se nombra con su prioridad de
    // siempre y no aparta a nadie (Cilicia, la parada que sigue a Antioquía de Siria, escondía el nombre de Pablo).
    const it = { id, el: m.el, medir: m.el.querySelector(m.region ? '.region-texto' : '.etiqueta'), prio, desde, hasta, pos: m.pos, esSel, peso: tramosDe(id).length, deLugar, incierto: m.l.precision === 'incierto',
      foco: deLugar && (vecinos ? vecino || !!resaltadoMapa?.has(id) : !!asked?.includes(id)) };
    items.push(it);
    marcas.push({ m, it });
    if (prio === 20 && m.clase !== 'region' && m.clase !== 'agua') puntos.push(it);   // los menores se agrupan
  }
  // Agrupación (M-15): los puntos menores que se tocan en pantalla se juntan en una burbuja con su número.
  const grupos = agrupamiento(puntos);
  const agrupables = new Set(puntos);
  for (const p of puntos) p.desde = Math.max(p.desde, grupos.libre.get(p.id));
  const extra = (el, sel, prio, pos, desde = -Infinity, esSel = false) => items.push({ id: `~${items.length}`, el, medir: sel ? el.querySelector(sel) : el, prio, desde, hasta: Infinity, pos, esSel });
  // Siguiendo una ruta, el nombre de Pablo cede ante la parada actual, la de antes y la de después, como el de cualquier
  // otro viajero: en el recorrido de Pedro tapaba Jope, la parada de ese paso. Entre ellos y los números de las otras
  // paradas (89) se guarda el orden de fuera de una ruta: Pablo empata con un número y un viajero va detrás de los dos.
  if (marcaPablo?.puesta) {
    const pEl = marcaPablo.getElement();
    const pPos = marcaPablo.getLngLat().toArray();
    pEl.classList.toggle('pablo--der', map.project(pPos).x < 80);   // junto al borde izquierdo, el nombre va a su derecha
    extra(pEl, '.pablo-rotulo', vecinos ? 89 : 99, pPos);
  }
  // El nombre de la persona elegida no cede ante nadie, tampoco ante el de Pablo cuando va con él.
  // Con un viaje, recorrido o capítulo abierto, los viajeros ajenos (atenuado) pierden su rótulo para dejar sitio a las paradas (I-09).
  const delFocoViaj = personasDelFoco();
  const hayNums = !!map.getContainer().querySelector('.marca-num');
  for (const m of marcasViajero.values()) {
    if (!m.puesta) continue;
    if (m.el.classList.contains('atenuado')) { m.el.classList.add('sin-etiqueta'); m.el.classList.remove('viajero--abajo'); m.named = false; continue; }
    const pid = m.el.dataset.sel?.slice(8);
    const suya = m.el.classList.contains('viajero--elegido');
    const esDuenoViaje = E.sel?.tipo === 'viaje' && BE.duenoViaje(BE.D.viajes?.find((x) => x.id === E.sel.id) || {}) === pid;
    const esProtaRec = E.sel?.tipo === 'recorrido' && E.sel.id === pid;
    const enFoco = suya || esDuenoViaje || esProtaRec || delFocoViaj.has(pid) || (!marcaPablo?.puesta && !E.sel);
    m.el.classList.toggle('viajero--abajo', hayNums && enFoco && !suya);
    m.named = esDuenoViaje || esProtaRec || delFocoViaj.has(pid);   // of the open journey, story or chapter: keepOffDots looks for another side
    extra(m.el, '.viajero-rotulo', suya ? 101 : esDuenoViaje ? 97 : esProtaRec ? 94.5 : 88, m.marker.getLngLat().toArray(), -Infinity, suya);
  }
  // Un «?» es siempre de lo que se ha abierto (sitiosAbiertos).
  for (const m of marcasCand.values()) {
    const suyo = selL === m.lugar;
    const prio = m.el.classList.contains('cand--foco') ? 97 : suyo && m.preferido ? 96 : suyo ? 85 : resaltadoMapa?.has(m.lugar) ? 92 : 60;
    extra(m.el, '.cand-rotulo', prio, m.marker.getLngLat().toArray(), -Infinity, suyo && m.preferido);
    Object.assign(items.at(-1), { cand: true });
  }
  // El rótulo de una carta con destino se reparte en el medio de su arco; dónde se dibuja, y si cabe, lo dice placeLetterLabels.
  for (const m of marcasCarta.values()) {
    extra(m.el, null, m.el.classList.contains('pildora-carta--sel') ? 98 : 45, m.pts ? m.pts[ARC_MIDDLE] : m.marker.getLngLat().toArray());
    if (m.pts) items.at(-1).letter = m;
  }
  // Los «?» y los hallazgos se dibujan siempre: son obstáculos fijos para los rótulos que se reparten después de ellos. El
  // «?» va antes que los nombres y los aparta (a Betfagué, parada de la entrada en Jerusalén, no se le pone encima «Monte
  // de los Olivos»); los nombres de lugar van antes que un hallazgo y se dibujan encima (z-index 1).
  for (const m of marcasCand.values()) { extra(m.el, '.cand-punto', 91, m.marker.getLngLat().toArray()); Object.assign(items.at(-1), { ajeno: true, obstaculo: true, exento: true }); }
  for (const m of marcasHallazgo.values()) if (m.marker._map) { extra(m.el, '.hallazgo-dibujo', 19, m.marker.getLngLat().toArray(), 6.31); Object.assign(items.at(-1), { ajeno: true, obstaculo: true }); }
  // Los números de un recorrido guiado (recorridos.js) van anclados abajo, 14 px sobre su lugar: se reparten como uno más.
  for (const el of map.getContainer().querySelectorAll('.marca-num')) {
    const r = el.getBoundingClientRect(), c = map.getContainer().getBoundingClientRect();
    // La parada activa gana; un número que pisa a otro espera a que el zoom los separe (el 3 de Capernaúm y el 2·4 del
    // mar de Galilea a zoom 7,5).
    // Anclado en su lugar exacto (data-lugar), como el nombre de ese lugar: así los dos no se tocan a ningún zoom.
    const l = BE.L[el.dataset.lugar];
    const pos = l?.lon != null ? [l.lon, l.lat] : map.unproject([r.left + r.width / 2 - c.left, r.bottom + 14 - c.top]).toArray();
    const activa = el.classList.contains('marca-num--activa');   // la parada de ahora se ve aunque roce una tarjeta
    // El número de otra parada cede ante el nombre de la parada de antes o de después; el de estas, no.
    const lejano = !!vecinos && !vecinos.has(el.dataset.lugar) && !resaltadoMapa?.has(el.dataset.lugar);
    if (r.width) { extra(el, null, activa ? 100 : lejano ? 89 : 99, pos, -Infinity, activa); Object.assign(items.at(-1), { ajeno: true, num: true }); }
  }
  // Cajas: se miden una vez por aspecto (clases, texto y tamaño de letra), relativas al ancla, para que no bailen entre zooms.
  for (const { m } of marcas) m.el.classList.remove('agrupado');
  for (const m of [...marcasCand.values(), ...marcasViajero.values()]) m.el.classList.remove(...NAME_SIDES);
  const escala = getComputedStyle(document.documentElement).getPropertyValue('--map-label-scale').trim();
  const marco = map.getContainer().getBoundingClientRect();
  const validos = items.filter((x) => x.medir);
  for (const x of validos) {
    const f = `${escala}|${firma(x.el)}|${x.medir.className}|${x.medir.innerHTML}`;
    const k = x.medir === x.el ? '_caja' : `_caja_${x.medir.className.split(' ')[0]}`;   // un elemento puede dar dos cajas
    if (x.el[k] && x.el[k].f === f) { x.caja = x.el[k].c; continue; }
    const r = x.medir.getBoundingClientRect();
    if (!r.width) { x.caja = null; continue; }
    if (x.letter) { const a = Math.ceil(r.width / 2), b = Math.ceil(r.height / 2); x.el[k] = { f, c: x.caja = { x0: -a, x1: a, y0: -b, y1: b } }; continue; }
    const p = map.project(x.pos);
    const ax = marco.left + p.x, ay = marco.top + p.y;
    x.caja = { x0: Math.floor(r.left - ax), x1: Math.ceil(r.right - ax), y0: Math.floor(r.top - ay), y1: Math.ceil(r.bottom - ay) };
    // El reparto cuenta siempre el nombre a la derecha de su punto: uno que ahora va a la izquierda se mide al revés.
    if (x.deLugar && x.el.classList.contains('rotulo-izq')) x.caja = { ...x.caja, x0: -x.caja.x1, x1: -x.caja.x0 };
    // El número de un recorrido es una píldora redonda sobre su lugar: sin su borde de abajo deja sitio al nombre del lugar.
    if (x.ajeno && !x.obstaculo) x.caja.y1 -= 4;
    x.el[k] = { f, c: x.caja };
  }
  const conCaja = validos.filter((x) => x.caja);
  for (const x of conCaja) x.w = mundo0(x.pos);
  const burbujas = grupos.burbujas.map((b) => {
    const r = 12 + 3.5 * (String(b.ids.length).length - 1);
    return { ...b, w: mundo0(b.pos), d: b.desde, h: b.hasta, caja: { x0: -r, x1: r, y0: -12, y1: 12 } };
  });
  // Lo menudo no tapa a los lugares con nombre: una burbuja no sale mientras pise una ciudad mayor, lo elegido o lo
  // resaltado (a zoom 7, la de Betania, Olivos y Moria tapaba Jerusalén). Es un zoom desde, así que al acercarse solo
  // aparecen.
  const caja7 = (c) => ({ x0: Math.min(c.x0, -7), x1: Math.max(c.x1, 7), y0: Math.min(c.y0, -7), y1: Math.max(c.y1, 7) });
  const lugaresCon = conCaja.filter((x) => x.deLugar && (MAYORES.has(x.id) || x.esSel || x.prio >= 75)).map((x) => ({ w: x.w, caja: caja7(x.caja), d: x.desde }));
  for (const b of burbujas) b.d = lugaresCon.reduce((z, a) => { const c = choqueZoom(a, b); return c && c[1] > a.d ? Math.max(z, c[1]) : z; }, b.d);
  repartir(conCaja, burbujas, zoom);
  // En pantalla: el tramo de zoom manda; además, lo que no es el lugar seleccionado no puede salirse del mapa ni quedar
  // bajo las tarjetas y los controles. Esconderlo no deja el sitio a otro, así que el reparto no cambia al moverse.
  const caja = (el) => el.getBoundingClientRect();
  const covers = loQueTapa(), tapas = covers.map(caja).filter((r) => r.width > 0);
  // En «Actual», los países de hoy (p. ej. Macedonia del Norte) no comparten sitio con nuestra región antigua (MACEDONIA).
  const paisesActual = E.mapa === 'actual'
    ? (() => {
      const ls = capasBase.map((c) => c.id).filter((id) => /^label_country/.test(id) && map.getLayer(id));
      if (!ls.length) return [];
      const seen = new Set(), out = [];
      for (const f of map.queryRenderedFeatures({ layers: ls })) {
        if (f.geometry?.type !== 'Point') continue;
        const k = f.properties?.['name:es'] || f.properties?.name || '';
        if (seen.has(k)) continue;
        seen.add(k);
        const p = map.project(f.geometry.coordinates);
        out.push({ left: marco.left + p.x - 68, right: marco.left + p.x + 68, top: marco.top + p.y - 24, bottom: marco.top + p.y + 24 });
      }
      return out;
    })()
    : [];
  const choca = (r, c) => !(r.right < c.left || r.left > c.right || r.bottom < c.top || r.top > c.bottom);
  const dentro = (r) => r.left >= marco.left && r.right <= marco.right && r.top >= marco.top && r.bottom <= marco.bottom;
  const libre = (r) => dentro(r) && !tapas.some((c) => choca(r, c));
  // Un nombre de lugar va a la derecha de su punto. El que ahí se saldría del mapa o caería bajo una tarjeta se pone a
  // la izquierda, si allí cabe sin tocar nada de lo que ya se dibuja: el punto de una parada junto al borde derecho
  // conserva su nombre (docs/ideas/rotulos-movil.md). Se decide siempre desde la derecha, así que no baila.
  // El centro es el del punto dibujado: en reposo MapLibre lo lleva a un píxel entero, y con el de map.project un nombre
  // puesto a la izquierda se medía hasta 1 px fuera de su sitio y salía y se iba cada vez que se pintaba.
  const centro = (x) => { const r = x.el.getBoundingClientRect(); return (r.left + r.right) / 2; };
  const espejo = (r, cx) => ({ left: 2 * cx - r.right, right: 2 * cx - r.left, top: r.top, bottom: r.bottom });
  const enArco = (x) => { const p = map.project(x.pos), c = x.caja; return { left: marco.left + p.x + c.x0, right: marco.left + p.x + c.x1, top: marco.top + p.y + c.y0, bottom: marco.top + p.y + c.y1 }; };
  const rects = items.map((x) => (x.caja && x.d <= zoom && zoom < x.h ? (x.letter ? enArco(x) : x.medir.getBoundingClientRect()) : null));
  const izq = new Set(), probar = [], aunDerecha = new Set();
  const ver = items.map((x, i) => {
    // Un nombre de la ruta (la parada actual, la de antes o la de después) que perdió el reparto por zoom contra otro de
    // ellos, contra un número de esas paradas o contra algo que a este zoom no se dibuja, se prueba contra lo que se
    // dibuja de verdad: primero a la derecha y luego a la izquierda (Listra, junto a Iconio a zoom 4,8 en el móvil).
    if (!rects[i] && x.foco && x.caja && x.desde <= zoom && zoom < x.hasta) {
      rects[i] = x.medir.getBoundingClientRect();
      if (x.el.classList.contains('rotulo-izq')) rects[i] = espejo(rects[i], centro(x));
      aunDerecha.add(i);
      probar.push(i);
      return false;
    }
    if (!rects[i]) return false;
    if (x.letter) return true;   // si lo tapa una tarjeta busca otro sitio (placeLetterLabels)
    if (x.el.classList.contains('marca-region') && !x.esSel && paisesActual.some((c) => choca(rects[i], c))) return false;
    if (x.deLugar && x.el.classList.contains('rotulo-izq')) rects[i] = espejo(rects[i], centro(x));
    if (libre(rects[i])) return true;
    if (x.deLugar) probar.push(i);
    return !!x.esSel;
  });
  if (probar.length) {
    // Lo que ya se dibuja: los nombres, números y puntos que se ven, con el aire del reparto (3 px a los lados, 1 arriba
    // y abajo), los puntos de los lugares y las burbujas. Un punto de candidato o de hallazgo se dibuja siempre, aunque
    // quede a medias bajo una tarjeta o fuera de su tramo de zoom: cuenta igual.
    // Siguiendo una ruta, un número de recorrido cuenta sin su borde de abajo, como en el reparto: así no aparta el nombre
    // de su propio lugar. Fuera de una ruta, como antes.
    const caja4 = (r, i) => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom - (vecinos && items[i].num ? 4 : 0), i });
    const dibujado = (x) => { const r = x.medir.getBoundingClientRect(); return r?.width ? r : null; };
    const ocupado = items.map((x, i) => {
      const r = x.obstaculo ? dibujado(x) : ver[i] && !probar.includes(i) ? rects[i] : null;
      return r && caja4(r, i);
    }).filter(Boolean);
    // Siguiendo una ruta, un punto que va dentro de una burbuja no cuenta (la clase «agrupado» se pone al final, así que
    // se mira aquí). Fuera de una ruta cuenta, como antes: la clase ya se ha quitado y el punto estorba a la izquierda.
    const enBurbuja = (it) => !!vecinos && agrupables.has(it) && zoom < grupos.libre.get(it.id);
    for (const { m, it } of marcas) {
      if (m.region || m.clase === 'agua' || enBurbuja(it)) continue;
      const p = map.project(m.pos), r = m.el.classList.contains('es-actual') ? 7 : 5;
      ocupado.push({ left: marco.left + p.x - r, right: marco.left + p.x + r, top: marco.top + p.y - r, bottom: marco.top + p.y + r, punto: m.el });
    }
    for (const b of burbujas) {
      if (!(b.d <= zoom && zoom < b.h)) continue;
      const p = map.project(b.pos);
      ocupado.push({ left: marco.left + p.x + b.caja.x0, right: marco.left + p.x + b.caja.x1, top: marco.top + p.y - 12, bottom: marco.top + p.y + 12 });
    }
    const toca = (r, o) => !(r.right + 3 <= o.left || r.left - 3 >= o.right || r.bottom + 1 <= o.top || r.top - 1 >= o.bottom);
    probar.sort((a, b) => items[b].prio - items[a].prio || !!items[a].incierto - !!items[b].incierto || (items[b].peso || 0) - (items[a].peso || 0));
    // Ante un nombre de la ruta cede lo que no es de la ruta: el nombre de otro lugar, el número de otra parada, el nombre
    // de un viajero. No ceden lo elegido, los puntos, las burbujas ni lo que va por delante de la ruta (prio 95 o más).
    // Fuera de una ruta no cede nadie: el nombre de quien está en el lugar de la pregunta también es la respuesta.
    const cede = (o) => !!vecinos && o.i != null && !items[o.i].foco && !items[o.i].obstaculo && !items[o.i].esSel && items[o.i].prio < 95;
    // A la derecha, como en el reparto, un nombre puede pasar sobre un punto o una burbuja; solo lo apartan los rótulos y
    // los puntos de candidatos que van antes que los nombres (los de la parada).
    const estorbaDerecha = (o) => o.i != null && (!items[o.i].obstaculo || items[o.i].exento);
    for (const i of probar) {
      const x = items[i];
      const lados = aunDerecha.has(i) ? [caja4(rects[i], i), espejo(rects[i], centro(x))] : [espejo(rects[i], centro(x))];
      const puesto = lados.find((r, k) => {
        const derecha = aunDerecha.has(i) && k === 0;
        const toques = libre(r) ? ocupado.filter((o) => o.punto !== x.el && toca(r, o) && (!derecha || estorbaDerecha(o))) : null;
        if (!toques || toques.some((o) => !x.foco || !cede(o))) return false;
        for (const o of toques) { ver[o.i] = false; izq.delete(items[o.i]); ocupado.splice(ocupado.indexOf(o), 1); }
        if (!derecha) izq.add(x);
        ver[i] = true;
        ocupado.push({ ...r, i });
        return true;
      });
      if (!puesto && x.esSel) ocupado.push(caja4(rects[i], i));
    }
  }
  items.forEach((x, i) => { if (!x.letter && (!x.ajeno || x.num)) x.el.classList.toggle('sin-etiqueta', !ver[i]); if (x.deLugar) x.el.classList.toggle('rotulo-izq', izq.has(x)); });
  for (const { m, it } of marcas) m.el.classList.toggle('agrupado', agrupables.has(it) && zoom < grupos.libre.get(it.id));
  placeLetterLabels(items.flatMap((x, i) => (x.letter && x.caja ? { m: x.letter, caja: x.caja, drawn: ver[i] } : [])), items.filter((x, i) => ver[i] && !x.letter), marco, libre, choca);
  // El nombre de una región se aparta si pisa un punto de lugar visible (p. ej. VALLE DE ELÁ sobre un aro, F-067).
  const ptsVis = marcas.filter(({ m }) => !m.region && m.clase !== 'agua' && !m.el.classList.contains('agrupado')).map(({ m }) => {
    const p = map.project(m.pos), r = m.el.classList.contains('es-actual') ? 9 : 7;
    return { left: marco.left + p.x - r, right: marco.left + p.x + r, top: marco.top + p.y - r, bottom: marco.top + p.y + r };
  });
  // People first: their short name moves out of the way of the long one of a place. Last, those whose name found no room.
  const people = [...marcasViajero.values()].filter((m) => m.puesta).map((m) => ({ el: m.el, label: m.el.querySelector('.viajero-rotulo'), named: m.named }));
  const nameless = (x) => x.el.classList.contains('sin-etiqueta');
  keepOffDots([...people.filter((x) => !nameless(x)), ...[...marcasCand.values()].map((m) => ({ el: m.el, label: m.el.querySelector('.cand-rotulo') })), ...people.filter(nameless)],
  marcas.filter(({ m }) => !m.region && m.clase !== 'agua' && !m.el.classList.contains('agrupado')).map(({ m }) => m.el.querySelector('.punto')?.getBoundingClientRect()).filter((r) => r?.width),
  items.filter((x, i) => ver[i] || x.obstaculo), libre);
  for (const { m } of marcas) {
    if (!m.region) continue;
    const rt = m.el.querySelector('.region-texto');
    if (!rt) continue;
    rt.style.marginTop = '';
    if (m.el.classList.contains('sin-etiqueta')) continue;
    const rr = rt.getBoundingClientRect();
    if (rr.width && ptsVis.some((p) => choca(rr, p))) {
      const up = { left: rr.left, right: rr.right, top: rr.top - 18, bottom: rr.bottom - 18 };
      rt.style.marginTop = !ptsVis.some((p) => choca(up, p)) && libre(up) ? '-18px' : '18px';
    }
  }
  pintarBurbujas(burbujas.filter((b) => b.d <= zoom && zoom < b.h && enZona(b.pos, zonaPuesta)));
  // Solo entran en el orden de Tab las marcas visibles dentro de zonaLibre() (F-170b).
  for (const { m } of marcas) {
    const vis = enZonaLibre(m.pos) && !m.el.classList.contains('agrupado') && (!(m.region || m.clase === 'agua') || !m.el.classList.contains('sin-etiqueta'));
    m.el.tabIndex = vis ? 0 : -1;
  }
  for (const m of marcasViajero.values()) if (m.puesta) m.el.tabIndex = enZonaLibre(m.marker.getLngLat()) ? 0 : -1;
  for (const m of marcasHallazgo.values()) if (m.marker._map) m.el.tabIndex = enZonaLibre(m.marker.getLngLat()) ? 0 : -1;
  for (const m of marcasCand.values()) m.el.tabIndex = enZonaLibre(m.marker.getLngLat()) ? 0 : -1;
  for (const m of marcasCarta.values()) m.el.tabIndex = enZonaLibre(m.marker.getLngLat()) && !m.el.classList.contains('sin-etiqueta') ? 0 : -1;
  for (const g of marcasGrupo) g.marker.getElement().tabIndex = enZonaLibre(g.marker.getLngLat()) ? 0 : -1;
  // La leyenda explica solo los signos dibujados dentro de zonaLibre() (la parte del mapa no tapada por la hoja).
  hayInciertos = marcas.some(({ m }) => m.clase === 'incierto' && enZonaLibre(m.pos) && !m.el.classList.contains('agrupado'));
  hayParadaFutura = marcas.some(({ m }) => !m.region && m.clase !== 'agua' && m.el.classList.contains('futuro') && enZonaLibre(m.pos) && !m.el.classList.contains('agrupado'));
  hayParadaVisitada = marcas.some(({ m }) => !m.region && m.clase !== 'agua' && m.el.classList.contains('visitado') && enZonaLibre(m.pos) && !m.el.classList.contains('agrupado'));
  hayLugar = marcas.some(({ m }) => !m.region && m.clase !== 'agua' && m.clase !== 'incierto' && m.clase !== 'monte' && !m.el.classList.contains('visitado') && !m.el.classList.contains('futuro') && !m.el.classList.contains('agrupado') && enZonaLibre(m.pos));
  hayGrupos = marcasGrupo.some((g) => enZonaLibre(g.marker.getLngLat()));
  // A disc that only the legend covers keeps its row: without it the legend shrinks, the disc is drawn, the row comes back
  // and covers it, and so on in every frame.
  const beside = covers.filter((el) => el.id !== 'leyenda').map(caja).filter((r) => r.width > 0);
  const underLegend = (r) => !!r && dentro(r) && !libre(r) && !beside.some((c) => choca(r, c));
  hayPasajes = !!BE.lectura?.abierta && items.some((x, i) => x.num && (ver[i] || underLegend(rects[i])) && inFreeZone(x.el));
  if (pintarLeyenda.args) { pintarLeyenda(...pintarLeyenda.args); if (sucio.etiquetas) programar(); }   // la leyenda ocupa otro sitio
}
/** ¿Se ve esta marca, medida en la pantalla, en la parte libre del mapa (zonaLibre)? */
function inFreeZone(el) {
  const r = el.getBoundingClientRect(), c = map.getContainer().getBoundingClientRect(), z = zonaLibre(), x = r.left + r.width / 2 - c.left, y = r.top + r.height / 2 - c.top;
  return r.width > 0 && x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1;
}
let hayPasajes = false, hayInciertos = false, hayParadaFutura = false, hayParadaVisitada = false, hayLugar = false, hayGrupos = false;
/** Siguiendo una ruta, los lugares de la parada de antes y la de después: en un recorrido guiado, los que da
    recorridos.js; con un viaje de Pablo elegido (o una de sus paradas), el de la parada en la que está en la fecha del
    cursor y los de la de antes y la de después, o los dos extremos del tramo que recorre. Se nombran detrás de la
    parada actual y por delante de todo lo demás, también de los números de las otras paradas: a zoom bajo, en el móvil,
    los nombres de una ruta entera se pisan y antes ganaba el que tenía más tramos (docs/ideas/rotulos-movil.md). null
    fuera de una ruta: nada cambia. */
function vecinosEnFoco(w) {
  if (vecinosMapa) return vecinosMapa;
  const s = E.sel;
  const vid = s?.tipo === 'viaje' ? s.id : s?.tipo === 'parada' ? s.id.split('/')[0] : null;
  if (!vid || !w || !F.capas.viajes || w.en.viaje?.id !== vid) return null;
  const ps = BE.P.filter((x) => x.viaje === w.en.viaje), k = ps.indexOf(w.en);
  if (k < 0) return null;
  if (!w.parada) return new Set([w.en.lugar.id, w.sig?.viaje === w.en.viaje ? w.sig.lugar.id : null].filter(Boolean));
  // La parada de antes y la de después son las más cercanas en otro lugar: dos estancias seguidas en Corinto son una.
  const aqui = w.en.lugar.id, out = new Set([aqui]);
  for (const paso of [-1, 1]) for (let j = k + paso; j >= 0 && j < ps.length; j += paso) if (ps[j].lugar.id !== aqui) { out.add(ps[j].lugar.id); break; }
  return out;
}
function pintarBurbujas(lista) {
  while (marcasGrupo.length > lista.length) marcasGrupo.pop().marker.remove();
  lista.forEach((b, i) => {
    let g = marcasGrupo[i];
    if (!g) {
      const el = document.createElement('button');
      el.type = 'button'; el.className = 'grupo-lugares';
      el.addEventListener('click', (e) => { e.stopPropagation(); const ids = JSON.parse(el.dataset.ids); map.fitBounds(cajaDe(ids.map((id) => coord(BE.L[id]))), { padding: 80, maxZoom: Math.min(NIVEL_MAX, Math.floor(map.getZoom()) + 3), duration: 600 }); });
      g = { el, marker: new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(b.pos).addTo(map) };
      marcasGrupo.push(g);
    }
    const ms = b.ids.map((id) => BE.L[id]);
    moveMarker(g.marker, b.pos);
    g.el.textContent = String(ms.length);
    g.el.dataset.ids = JSON.stringify(b.ids);
    g.el.setAttribute('aria-label', `${ms.length} lugares juntos: ${ms.map((l) => l.nombre).join(', ')}. Pulsa para acercarte.`);
    g.el.title = ms.map((l) => l.nombre).join(' · ');
  });
}

// ---------------------------------------------------------------------------
// Leyenda y «Mientras tanto»
// ---------------------------------------------------------------------------
/** Si una coordenada cae dentro de zonaLibre() (lo que se ve del mapa sin la hoja ni paneles laterales). */
function enZonaLibre(pos) {
  if (!map || !pos) return false;
  const z = zonaLibre(), p = map.project(pos);
  return p.x >= z.x0 && p.x <= z.x1 && p.y >= z.y0 && p.y <= z.y1;
}
/** Si alguna línea GeoJSON cruza zonaLibre(). */
function rutaEnZonaLibre(features) {
  if (!features?.length || !map) return false;
  const z = zonaLibre();
  const toca = (a, b) => Math.max(a.x, b.x) >= z.x0 && Math.min(a.x, b.x) <= z.x1 && Math.max(a.y, b.y) >= z.y0 && Math.min(a.y, b.y) <= z.y1;
  for (const f of features) {
    const cs = f.geometry?.coordinates;
    if (!cs?.length) continue;
    let prev = map.project(cs[0]);
    if (prev.x >= z.x0 && prev.x <= z.x1 && prev.y >= z.y0 && prev.y <= z.y1) return true;
    for (let i = 1; i < cs.length; i++) {
      const cur = map.project(cs[i]);
      if (toca(prev, cur)) return true;
      prev = cur;
    }
  }
  return false;
}
/** Si un polígono (anillo GeoJSON) cruza o contiene zonaLibre(). */
function formaEnZonaLibre(ring) {
  if (!ring?.length || !map) return false;
  const z = zonaLibre();
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const pt of ring) {
    const p = map.project(pt);
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return maxX >= z.x0 && minX <= z.x1 && maxY >= z.y0 && minY <= z.y1;
}
/** La leyenda explica lo que hay en pantalla dentro de zonaLibre(): ningún signo fuera de la vista tiene fila. */
function pintarLeyenda(V, w, g) {
  pintarLeyenda.args = [V, w, g];
  const cartaEnZona = (c) => {
    const os = BE.origenesCarta(c).map((id) => BE.L[id]).filter(conPunto);
    const ds = BE.destinosCarta(c).map((id) => BE.L[id]).filter(conPunto);
    if (os.some((l) => enZonaLibre(coord(l))) || ds.some((l) => enZonaLibre(coord(l)))) return true;
    for (const o of os) for (const d of ds) if (rutaEnZonaLibre([linea(arco(o, d), {})])) return true;
    return false;
  };
  const cartasVis = BE.D.cartas.filter((c) => cartaEnMapa(c, E.t) && cartaEnZona(c));
  const pendiente = cartasVis.some((c) => estadoCarta(c, E.t) === 'pendiente');
  const escritores = [...new Set(cartasVis.map((c) => c.escritor || 'pablo'))];
  const formas = !!(claveFormas && pintarFormas.rings?.some(formaEnZonaLibre));
  const hallazgos = [...marcasHallazgo.values()].some((m) => enZonaLibre(m.marker.getLngLat()));
  const S = E.sel?.tipo === 'viaje' ? BE.D.viajes.find((v) => v.id === E.sel.id) : null;   // viaje seleccionado abajo
  const rastro = g.rastroVisible;
  const dePablo = !!(V && g.hecho.length + g.falta.length) || rastro.some((v) => BE.duenoViaje(v) === 'pablo');
  const hechoVis = rutaEnZonaLibre(g.hecho), faltaVis = rutaEnZonaLibre(g.falta), rastroVis = rutaEnZonaLibre(g.rastro);
  const estimada = (marcaPablo?.puesta && marcaPablo.getElement().classList.contains('estimada') && enZonaLibre(marcaPablo.getLngLat()))
    || [...marcasViajero.values()].some((m) => m.puesta && m.el.classList.contains('estimada') && enZonaLibre(m.marker.getLngLat()));
  const hayViajerosEnFecha = [...marcasViajero.values()].some((m) => m.puesta);
  const viajeros = [...marcasViajero.values()].some((m) => m.puesta && enZonaLibre(m.marker.getLngLat()));
  const apagado = rastroVis && g.rastro.some((f) => f.properties.estado !== 'actual');   // algún rastro en gris
  const repiten = viajesRepetidos(g).filter((v) => {
    const m = marcasRepite.get(v.id);
    if (m && enZonaLibre(m.getLngLat())) return true;
    return rutaEnZonaLibre([...g.hecho, ...g.falta, ...g.rastro].filter((f) => f.properties.viaje === v.id));
  });
  const recElegidaVis = !!(g.recorridoElegida && rutaEnZonaLibre((pintarRecorridoElegida.features || []).filter((f) => f.geometry.type === 'LineString')));
  const deducidos = (hechoVis || faltaVis || rastroVis) && [...g.rastro, ...g.hecho, ...g.falta].some((f) => f.properties.deducido);
  const abanico = rastroVis && g.rastro.some((f) => f.properties.rama != null);
  const desconocidos = [...marcasCand.values()].filter((m) => enZonaLibre(m.marker.getLngLat())), otros = desconocidos.some((m) => !m.preferido);
  const flechas = hechoVis || faltaVis || rastroVis;
  const persona = (marcaPablo?.puesta && enZonaLibre(marcaPablo.getLngLat())) || viajeros;
  const clave = `${desconocidos.length > 0}|${otros}|${hayInciertos}|${hayParadaFutura}|${hayParadaVisitada}|${hayLugar}|${hayGrupos}|${hayPasajes}|${hechoVis}|${faltaVis}|${rastroVis}|${flechas}|${persona}|${repiten.map((v) => v.id)}|${apagado}|${deducidos}|${abanico}|${V?.id}|${estimada}|${E.sel?.tipo}|${E.sel?.id}|${pendiente}|${escritores}|${formas}|${hallazgos}|${F.capas.viajes}|${F.nivel1}|${rastro.map((v) => v.id)}|${dePablo}|${viajeros}|${hayViajerosEnFecha}|${recElegidaVis}`;
  if (clave === pintarLeyenda.clave) return;
  pintarLeyenda.clave = clave;
  const filas = [];
  const titulo = S || (F.capas.viajes && V && dePablo ? V : null);
  let conAprox = false;
  if (V && dePablo && (!S || S === V)) {
    if (hechoVis) filas.push('<div class="be-legend__row"><span class="be-legend__line"></span>Recorrido hasta esta fecha</div>');
    if ((hechoVis || faltaVis) && BE.P.some((s) => s.viaje === V && s.lugar.precision === 'zona')) {
      conAprox = true;
      filas.push('<div class="be-legend__row"><span class="be-legend__line be-legend__line--approx"></span>Ruta aproximada (región)</div>');
    }
    if (faltaVis) filas.push(`<div class="be-legend__row"><span class="be-legend__line be-legend__line--todo"></span>${BE.t('map.legend.remaining', 'Lo que falta')}</div>`);
  }
  if (S && S !== V && rastroVis) {
    filas.push(`<div class="be-legend__row"><span class="be-legend__line"></span>${BE.t('map.legend.onlyJourney', 'Solo este viaje, completo')}</div>`);
  } else if (!S && rastroVis && rastro.length) {
    // Solo si hay algún rastro apagado: un viaje en curso va en su color y esta fila no lo describe.
    if (apagado) filas.push('<div class="be-legend__row"><span class="leyenda-rastro"></span>Otros viajes ya hechos</div>');
    // Con viajes de más de una persona, quién es cada color (Pablo lleva uno por viaje y ya tiene sus filas). El viaje
    // de Pablo en curso cuenta como una persona más, aunque no vaya en el rastro.
    if (!conAprox && g.rastro.some((f) => f.properties.incierto)) filas.push(`<div class="be-legend__row"><span class="be-legend__line be-legend__line--approx"></span>${BE.t('A trazos: tramo hacia un sitio que no es seguro')}</div>`);
    const quienes = new Set(rastro.map(BE.duenoViaje));
    if (V && g.hecho.length + g.falta.length) quienes.add('pablo');
    if (quienes.size > 1) {
      for (const p of [...quienes].filter((x) => x !== 'pablo')) {
        filas.push(`<div class="be-legend__row"><span class="leyenda-viajero" style="--viajero:${colorPersona(p)}"></span>${esc(BE.nombreDeDueno(p))}</div>`);
      }
    }
  }
  if (recElegidaVis) {
    const p = personaElegida();
    filas.push(`<div class="be-legend__row"><span class="leyenda-viajero" style="--viajero:${colorPersona(p)}"></span>Recorrido de ${esc(nombrePersona(p))}</div>`);
  }
  if (flechas) filas.push(`<div class="be-legend__row"><span class="leyenda-flecha" aria-hidden="true"></span>${BE.t('map.legend.arrow', 'Sentido')}</div>`);
  if (flechas && S) filas.push(`<div class="be-legend__row"><span class="leyenda-recta" aria-hidden="true"></span>${BE.t('map.legend.straightLine', 'Línea recta: une dos paradas, no es el camino')}</div>`);
  if (hayParadaVisitada) filas.push(`<div class="be-legend__row"><span class="leyenda-visitado" aria-hidden="true"></span>${BE.t('map.legend.visitedStop', 'Parada visitada')}</div>`);
  if (hayParadaFutura) filas.push(`<div class="be-legend__row"><span class="leyenda-parada" aria-hidden="true"></span>${BE.t('map.legend.upcomingStop', 'Parada futura')}</div>`);
  if (hayPasajes) filas.push(`<div class="be-legend__row"><span class="leyenda-pasaje" aria-hidden="true">1</span>${BE.t('map.legend.passage', 'Pasaje, con su número en la lista')}</div>`);
  if (hayLugar) filas.push(`<div class="be-legend__row"><span class="leyenda-lugar" aria-hidden="true"></span>${BE.t('map.legend.placeDot', 'Lugar')}</div>`);
  if (persona) filas.push(`<div class="be-legend__row"><span class="leyenda-persona" aria-hidden="true"></span>${BE.t('map.legend.personDot', 'Persona')}</div>`);
  if (hayGrupos) filas.push(`<div class="be-legend__row"><span class="leyenda-grupo" aria-hidden="true">3</span>${BE.t('map.legend.cluster', 'Varios lugares')}</div>`);
  if (deducidos) filas.push('<div class="be-legend__row"><span class="be-legend__line be-legend__line--deducida"></span>De puntos: tramo hacia una parada pendiente de verificar</div>');
  if (abanico) filas.push('<div class="be-legend__row"><svg class="leyenda-abanico" viewBox="0 0 22 12" aria-hidden="true"><path d="M2 6 20 1M2 6h18M2 6l18 5"/></svg>En abanico: destinos a los que el grupo llega a la vez, sin orden entre ellos</div>');
  if (repiten.length) filas.push(`<div class="be-legend__row"><span class="leyenda-repite" aria-hidden="true">↻</span>Se repite cada año: ${repiten.map((v) => esc(v.nombre)).join(', ')}</div>`);
  if (escritores.length) {
    filas.push(`<div class="be-legend__row"><span class="be-legend__line be-legend__line--letter" style="--carta:${colorEscritor(escritores[0])}"></span>Carta ${escritores.length > 1 ? `de ${esc(nombrePersona(escritores[0]))}` : 'de esta fecha'}</div>`);
    for (const e of escritores.slice(1)) filas.push(`<div class="be-legend__row"><span class="be-legend__line be-legend__line--letter" style="--carta:${colorEscritor(e)}"></span>Carta de ${esc(nombrePersona(e))}</div>`);
  }
  if (pendiente) filas.push('<div class="be-legend__row"><span class="be-legend__line be-legend__line--pendiente"></span>Carta próxima</div>');
  if (desconocidos.length) filas.push(`<div class="be-legend__row"><span class="leyenda-cand" aria-hidden="true">?</span>${BE.t('Lugar cuyo sitio no es seguro')}</div>`);
  if (otros) filas.push(`<div class="be-legend__row"><span class="leyenda-cand leyenda-cand--otro" aria-hidden="true">?</span>${BE.t('Otro sitio propuesto')}</div>`);
  if (hayInciertos) filas.push(`<div class="be-legend__row"><span class="leyenda-incierto"></span>${BE.t('Punto aproximado: ubicación incierta')}</div>`);
  if (formas) filas.push('<div class="be-legend__row"><span class="leyenda-forma"></span>Lo que abarca una región</div>');
  if (hallazgos) filas.push('<div class="be-legend__row"><span class="leyenda-hallazgo"></span>Hallazgo arqueológico</div>');
  if (estimada) filas.push(`<div class="be-legend__row"><span class="leyenda-estimada"></span>${BE.t('map.legend.estimatedPos', 'Posición estimada (orden cierto, fecha aproximada, o lugar incierto)')}</div>`);
  if (F.capas.viajes && !S && !dePablo && !rastro.length && !hayViajerosEnFecha) filas.push('<div class="be-legend__row be-muted">Ningún viaje cerca de esta fecha</div>');
  if (F.nivel1) filas.push('<div class="be-legend__row"><span class="be-tier be-tier--1" data-n="1">Solo fuentes principales</span></div>');
  const sub = titulo ? `<div class="leyenda-sub">${esc(titulo.nombre)} · ${esc(fechaCorta(titulo.fecha))}</div>` : '';
  ponerLeyenda(BE.t('map.legend.title', 'Leyenda'), filas, sub);
  $('#leyenda').style.setProperty('--accent', titulo ? colorViaje(titulo.id) : '');
  if (marcaPablo) marcaPablo.getElement().style.setProperty('--accent', V ? colorViaje(V.id) : '');
  sucio.etiquetas = true;
}
/** La leyenda se pliega en su cabecera: un botón con el título y una flecha, que la despliega; abajo, otra flecha la
    vuelve a plegar. Ocupaba a veces media altura del mapa. Lo que elige quien la usa se guarda en la pestaña
    (sessionStorage); sin elección, se ve desplegada solo si es corta (FILAS_CORTA filas o menos). En el teléfono la abre
    y la cierra el botón «Leyenda» de la hoja (base.js): abierta va siempre desplegada y sus dos flechas la cierran.
    Las filas se quedan en la página aunque estén plegadas: quien lee el texto de la leyenda lo lee entero. */
const CLAVE_LEYENDA = 'biblical-atlas:leyenda';
const FILAS_CORTA = 3;
const CHEVRON = '<svg class="leyenda-chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4"/></svg>';
function leyendaGuardada() { try { return sessionStorage.getItem(CLAVE_LEYENDA); } catch { return null; } }
function guardarLeyenda(v) { try { sessionStorage.setItem(CLAVE_LEYENDA, v); } catch { /* sin almacenamiento */ } }
let filasLeyenda = 0, tabLeyenda = 'signos';
function ponerTabLeyenda(tab) {
  tabLeyenda = tab;
  const ley = $('#leyenda');
  if (!ley) return;
  for (const b of ley.querySelectorAll('[data-leyenda-tab]')) {
    const on = b.dataset.leyendaTab === tab;
    b.classList.toggle('be-seg__opt--on', on);
    b.setAttribute('aria-selected', String(on));
  }
  const cuerpo = ley.querySelector('.leyenda-cuerpo');
  const capas = $('#capas-menu'), nombres = $('#nombres-encuadre');
  if (cuerpo) cuerpo.hidden = tab !== 'signos';
  if (capas) capas.hidden = tab !== 'capas';
  if (nombres) nombres.hidden = tab !== 'nombres';
  if (tab !== 'nombres' && resaltadoMapa) resaltar(null);
  if (tab === 'nombres') pintarNombresEncuadre();
  sucio.etiquetas = true; programar();   // tapa otra parte del mapa: los nombres se reparten otra vez
}
function montarLeyenda() {
  const ley = $('#leyenda');
  if (ley.querySelector('.leyenda-cabecera')) return ley;
  ley.innerHTML = `<button type="button" class="leyenda-cabecera" aria-controls="leyenda-filas" aria-expanded="false"><span class="be-card__eyebrow">Leyenda</span>${CHEVRON}</button>`
    + `<div class="leyenda-filas" id="leyenda-filas">`
    + `<div class="be-seg leyenda-tabs" role="tablist" aria-label="${esc(BE.t('map.legend.tabsLabel', 'Secciones de la leyenda'))}">`
    + `<button type="button" class="be-seg__opt be-seg__opt--on" role="tab" aria-selected="true" data-leyenda-tab="signos">${BE.t('map.legend.tabSigns', 'Signos')}</button>`
    + `<button type="button" class="be-seg__opt" role="tab" aria-selected="false" data-leyenda-tab="capas">${BE.t('map.legend.tabLayers', 'Capas')}</button>`
    + `<button type="button" class="be-seg__opt" role="tab" aria-selected="false" data-leyenda-tab="nombres">${BE.t('map.legend.tabNames', 'Nombres')}</button>`
    + `</div>`
    + `<div class="leyenda-cuerpo"></div>`
    + `<div class="capas-menu" id="capas-menu" hidden></div>`
    + `<div class="nombres-encuadre" id="nombres-encuadre" hidden></div>`
    + `<button type="button" class="leyenda-plegar" aria-controls="leyenda-filas" aria-label="Plegar la leyenda" title="Plegar la leyenda">${CHEVRON}</button></div>`;
  const cerrarAhora = () => {
    const ahora = $('#vista-ahora');
    if (ahora && !ahora.hidden) ahora.querySelector('[data-ahora="cerrar"]')?.click();
  };
  const alternar = (abrir) => {
    // En el teléfono la leyenda abierta es la que abrió su botón: plegarla es cerrarla con él.
    if (estrecha()) { if (ley.classList.contains('abierta')) $('#leyenda-boton')?.click(); return; }
    if (abrir) cerrarAhora();
    guardarLeyenda(abrir ? 'abierta' : 'plegada');
    aplicarLeyenda();
    if (!abrir) ley.querySelector('.leyenda-cabecera').focus();
  };
  $('#leyenda-boton')?.addEventListener('click', () => { if (ley.classList.contains('abierta')) cerrarAhora(); });
  ley.querySelector('.leyenda-cabecera').addEventListener('click', () => alternar(!leyendaDesplegada()));
  ley.querySelector('.leyenda-plegar').addEventListener('click', () => alternar(false));
  for (const b of ley.querySelectorAll('[data-leyenda-tab]')) b.addEventListener('click', () => ponerTabLeyenda(b.dataset.leyendaTab));
  ley.querySelector('.leyenda-tabs')?.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!dir) return;
    const btns = [...ley.querySelectorAll('[data-leyenda-tab]')];
    const i = btns.findIndex((b) => b.dataset.leyendaTab === tabLeyenda);
    if (i < 0 || !btns.length) return;
    e.preventDefault(); e.stopPropagation();
    const sig = btns[(i + dir + btns.length) % btns.length];
    ponerTabLeyenda(sig.dataset.leyendaTab);
    sig.focus();
  });
  // Para Escape y Atrás (base.js, OPEN). En el ordenador la leyenda acompaña al mapa: solo cuenta como abierta con el foco dentro
  // o con «Capas» o «Nombres» a la vista, y un campo de fuera se queda con su Escape.
  BE.legend = {
    get open() {
      if (estrecha()) return ley.classList.contains('abierta');
      const act = document.activeElement;
      return leyendaDesplegada() && (ley.contains(act) || (tabLeyenda !== 'signos' && !act?.matches('input, textarea, select')));
    },
    close(inside) { alternar(false); if (inside && estrecha()) $('#leyenda-boton')?.focus(); },
  };
  matchMedia('(max-width: 760px)').addEventListener('change', aplicarLeyenda);
  return ley;
}
/** ¿Se ve desplegada? En el teléfono, siempre que esté abierta; en escritorio, lo elegido o cerrada si está vacía o tiene una sola fila (I-13b). */
function leyendaDesplegada() {
  if (estrecha()) return true;
  const ahora = $('#vista-ahora');
  if (ahora && !ahora.hidden) return false;
  const v = leyendaGuardada();
  return v ? v === 'abierta' : filasLeyenda >= 2 && filasLeyenda <= FILAS_CORTA;
}
function aplicarLeyenda() {
  const ley = montarLeyenda(), abierta = leyendaDesplegada();
  ley.classList.toggle('leyenda--plegada', !abierta);
  ley.querySelector('.leyenda-filas').hidden = !abierta;
  const cab = ley.querySelector('.leyenda-cabecera');
  cab.setAttribute('aria-expanded', String(abierta));
  cab.setAttribute('aria-label', `${cab.textContent.trim()}: ${abierta ? 'plegar' : 'desplegar'} la leyenda${abierta ? '' : ` (${filasLeyenda} ${filasLeyenda === 1 ? 'fila' : 'filas'})`}`);
  // La leyenda tapa menos o más del mapa: los rótulos y lo que se encuadre después lo miden de nuevo.
  sucio.etiquetas = true; programar();
}
function ponerLeyenda(cabecera, filas, sub = '') {
  const ley = montarLeyenda();
  ley.querySelector('.leyenda-cabecera .be-card__eyebrow').innerHTML = cabecera;
  ley.querySelector('.leyenda-cuerpo').innerHTML = sub + filas.join('');
  filasLeyenda = filas.length;
  // Nothing to explain: no box, and no button that opens an empty one. With tabs in it (layers, names) the box stays.
  const nothing = !filas.length && !ley.querySelector('[role="tablist"]'), open = $('#leyenda-boton');
  ley.hidden = open.disabled = nothing;
  open.setAttribute('aria-expanded', String(!nothing && ley.classList.contains('abierta')));
  aplicarLeyenda();
}
/** Claves de lo que se está mirando: la selección o, en un recorrido guiado, su parada. Deshacen empates. */
function clavesEnFoco() {
  const s = paradaRecorridoActual();
  if (s) return { sel: s, claves: BE.implicados(s).claves };
  return { sel: E.sel, claves: E.resaltado?.claves || new Set() };
}
/** El suceso más concreto de esta fecha: con cientos de sucesos, el primero de la lista suele ser uno de todo un siglo.
    Uno que dura más de cinco años y más que el tramo a la vista no es de esta fecha sino el fondo. A igual duración gana el
    que está en foco. `filtro` deja fuera sucesos. */
const MAX_MIENTRAS = 5;
function sucesoMientras(t, filtro = () => true, claves = clavesEnFoco().claves) {
  let ev = null, ancho = Infinity;
  for (const e of BE.D.eventos || []) {
    const v = BE.ventanaEvento(e);
    if (!v || t < v[0] || t >= v[1] || !filtro(e)) continue;
    const d = v[1] - v[0];
    if (d < ancho - 1e-9 || (Math.abs(d - ancho) <= 1e-9 && claves.has(`evento:${e.id}`) && !claves.has(`evento:${ev.id}`))) { ev = e; ancho = d; }
  }
  return ev && ancho <= Math.max(MAX_MIENTRAS, BE.span()) ? ev : null;
}
const nombreLugar = (id) => BE.L[id]?.nombre;
/** Qué enseña «Mientras tanto»: { ev, lugar }. Sale de la misma fuente que la etiqueta del cursor en la línea de tiempo
    (BE.donde de la persona seleccionada o, si no, de Pablo), para que las dos digan el mismo sitio. */
function eleccionMientras(t) {
  const { sel, claves } = clavesEnFoco();
  // Ni lo que dura más de cinco años ni lo que los datos fechan con más holgura: «entre 1173 y 1117» no dice que pasara ahora.
  const breve = (e) => [BE.ventanaEvento(e), tramo(e.fecha)].every((v) => !v || v[1] - v[0] <= MAX_MIENTRAS + 1e-6);
  const cubre = (e) => { const v = BE.ventanaEvento(e); return !!v && t >= v[0] && t < v[1] && breve(e); };
  // Un suceso seleccionado (o la parada del recorrido) que cubre esta fecha es lo que pasa ahora, no otro del mismo día.
  if (sel?.tipo === 'evento') {
    const e = (BE.D.eventos || []).find((x) => x.id === sel.id);
    if (e && cubre(e)) return { ev: e, lugar: (e.lugares || []).map(nombreLugar).find(Boolean) };
  }
  const quien = E.sel?.tipo === 'persona' && E.sel.id !== 'pablo' ? E.sel.id : 'pablo';
  const w = quien === 'pablo' ? BE.dondeEsta(t) : BE.donde(quien, t);
  if (w) {
    // El suceso del que sale el lugar de la bandera (BE.sucesoEn). En un hueco entre dos estancias en el mismo sitio
    // no hay ninguno: el suceso anterior ya acabó.
    const propio = BE.sucesoEn(quien, t);
    if (propio && cubre(propio)) return { ev: propio, lugar: w.en.lugar.nombre };
    const suyo = (e) => (e.personas || []).includes(quien);
    if (w.parada) {
      const e = sucesoMientras(t, (x) => breve(x) && suyo(x) && (x.lugares || []).includes(w.en.lugar.id), claves);
      if (e) return { ev: e, lugar: w.en.lugar.nombre };
    }
    // Lo que la persona hace en otro sitio contradiría la etiqueta del cursor: solo sucesos de otros.
    const e = sucesoMientras(t, (x) => breve(x) && !suyo(x), claves);
    return e ? { ev: e, lugar: (e.lugares || []).map(nombreLugar).find(Boolean) } : null;
  }
  const e = sucesoMientras(t, breve, claves);
  return e ? { ev: e, lugar: (e.lugares || []).map(nombreLugar).find(Boolean) } : null;
}
/** La tarjeta se pliega en su título, y lo que se elige se guarda en la pestaña, como la leyenda. Sin elección empieza
    desplegada, salvo con un recorrido o un panel a la izquierda abiertos: entonces el mapa ya tiene poco sitio. */
const CLAVE_MIENTRAS = 'biblical-atlas:mientras';
const PANELES_IZQ = '#vista-ahora, #vista-grafo, #vista-conexion, #vista-lectura';
function mientrasPlegada() {
  let v = null;
  try { v = sessionStorage.getItem(CLAVE_MIENTRAS); } catch { /* sin almacenamiento */ }
  return v ? v === 'plegada' : !!E.sel || [...document.querySelectorAll(PANELES_IZQ)].some((x) => !x.hidden);
}
function plegarMientras(plegar) {
  try { sessionStorage.setItem(CLAVE_MIENTRAS, plegar ? 'plegada' : 'abierta'); } catch { /* sin almacenamiento */ }
  pintarMientras(E.t);
  $('#mientras .mientras-plegar')?.focus();
  programar();
}
function pintarMientras(t) {
  const el = $('#mientras'), tira = $('#tira-suceso');
  // Con algo sin fecha elegido, o cuando ya está abierta la ficha de ese mismo suceso, no se repite sobre el mapa.
  const cand = E.sinFecha ? null : eleccionMientras(t);
  const m = cand && E.sel?.tipo === 'evento' && E.sel.id === cand.ev.id ? null : cand;
  // «Mientras tanto» solo cuando hay alguien situado con quien comparar (la persona elegida o, si no, Pablo) y el suceso
  // es de otro. El suceso elegido, el de esa persona o uno sin nadie situado es «Suceso».
  const quien = E.sel?.tipo === 'persona' && E.sel.id !== 'pablo' ? E.sel.id : 'pablo';
  // Con un lugar elegido, un suceso de otro sitio también es «Mientras tanto»: el mapa enseña Jerusalén y la tarjeta,
  // Ecbátana.
  const otroLugar = E.sel?.tipo === 'lugar' && !!m && !(m.ev.lugares || []).includes(E.sel.id);
  const propio = !!m && !otroLugar && ((m.ev.personas || []).includes(quien) || (E.sel?.tipo === 'evento' && E.sel.id === m.ev.id)
    || !(quien === 'pablo' ? BE.dondeEsta(t) : BE.donde(quien, t)));
  const plegada = mientrasPlegada();
  const clave = m ? `${m.ev.id}|${m.lugar}|${propio}|${plegada}|${!m.ev.resumen}` : '';   // el resumen llega con el detalle
  if (clave === pintarMientras.clave) return;
  pintarMientras.clave = clave;
  sucio.etiquetas = true;
  el.hidden = tira.hidden = !m;
  if (!m) return;
  const { ev, lugar } = m;
  const tipo = lugar ? (propio ? BE.t('Suceso · {lugar}', { lugar }) : BE.t('Mientras tanto · {lugar}', { lugar }))
    : propio ? BE.t('Suceso') : BE.t('Mientras tanto');
  tira.dataset.sel = `evento:${ev.id}`;
  tira.innerHTML = `<span class="tira-suceso__txt">${esc(ev.titulo)}</span>`;
  tira.setAttribute('aria-label', `${tipo}: ${ev.titulo}`);
  el.classList.toggle('mientras--plegada', plegada);
  const accion = esc(plegada ? BE.t('Desplegar la tarjeta del suceso') : BE.t('Plegar la tarjeta del suceso'));
  el.innerHTML = `<div class="mientras-cab"><span class="be-card__eyebrow">${esc(tipo)}</span><button type="button" class="mientras-plegar" aria-expanded="${!plegada}" aria-label="${accion}" title="${accion}">${CHEVRON}</button></div>
    <button type="button" class="mientras-titulo" data-sel="evento:${esc(ev.id)}">${esc(ev.titulo)}</button>
    ${plegada ? '' : `${ev.resumen ? `<p>${esc(ev.resumen)}</p>` : ''}
    <div class="fila-chips">${BE.chipsCitas((ev.pasajes || []).join('; '))}<span class="be-chrono be-chrono--tnm">${esc(ev.fecha?.texto || fechaCorta(ev.fecha))}</span></div>`}`;
}

// ---------------------------------------------------------------------------
// Menú de capas y filtros (M-20) y «Nombres de este encuadre» (pantalla 02),
// ambos integrados como pestañas dentro de #leyenda (I-13b).
// ---------------------------------------------------------------------------
function crearPanelesMapa() {
  montarLeyenda();
  const menu = $('#capas-menu');
  menu.addEventListener('change', (e) => {
    const x = e.target;
    let avisoCapa = null;
    if (x.name === 'capa') {
      F.capas[x.value] = x.checked;
      if (x.value === 'cartas') F.todasCartas = false;
      if (x.checked && (x.value === 'cartas' || x.value === 'hallazgos')) avisoCapa = x.value;
    }
    else if (x.name === 'nombres') { F.nombres = x.value; if (E.mapa === 'antiguo') nombresEnAntiguo = true; }
    else if (x.name === 'nivel1') F.nivel1 = x.checked;
    filtrosCambiados();
    pintarNombresEncuadre();
    // Contamos después del repintado y solo al marcar la casilla (I-09).
    if (avisoCapa) {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!F.capas[avisoCapa]) return;
        const tiene = avisoCapa === 'cartas' ? [...marcasCarta.values()].some((m) => enZonaLibre(m.marker.getLngLat()))
          : [...marcasHallazgo.values()].some((m) => enZonaLibre(m.marker.getLngLat()));
        if (!tiene) avisar(BE.t('map.layerEmpty', 'No hay ninguna a la vista'));
      }));
    }
  });
  $('#mientras').addEventListener('click', (e) => { if (e.target.closest('.mientras-plegar')) plegarMientras(!mientrasPlegada()); });
  // Abrir o cerrar un panel a la izquierda pliega o despliega la tarjeta cuando nadie ha elegido; «Ahora mismo» cierra la leyenda.
  const vigia = new MutationObserver(() => {
    if (!mapaListo) return;
    const ahora = $('#vista-ahora');
    if (ahora && !ahora.hidden) {
      const ley = $('#leyenda');
      if (estrecha() && ley?.classList.contains('abierta')) $('#leyenda-boton')?.click();
      else if (!estrecha() && ley && !ley.classList.contains('leyenda--plegada')) { guardarLeyenda('plegada'); aplicarLeyenda(); }
    }
    pintarMientras(E.t);
    pintarAvisoActual();
    if (E.mapa === 'cortina') pintarCortina();
    sucio.mapa = sucio.etiquetas = true;
    programar();
  });
  for (const v of document.querySelectorAll(PANELES_IZQ)) vigia.observe(v, { attributes: true, attributeFilter: ['hidden'] });
  const nom = $('#nombres-encuadre');
  nom.addEventListener('change', (e) => { if (e.target.name === 'nombres-2') { F.nombres = e.target.value; if (E.mapa === 'antiguo') nombresEnAntiguo = true; filtrosCambiados(); pintarNombresEncuadre(); } });
  nom.addEventListener('click', (e) => {
    const f = e.target.closest('[data-lugar]');
    if (!f) return;
    const id = f.dataset.lugar;
    seleccionar({ tipo: 'lugar', id });
    nom.querySelectorAll('[data-lugar]').forEach((x) => x.classList.toggle('fila--foco', x === f));
  });
  pintarMenuCapas();
}
function pintarMenuCapas() {
  const menu = $('#capas-menu');
  if (!menu) return;
  const act = document.activeElement;
  const foco = act && menu.contains(act) ? { name: act.name, value: act.value } : null;
  const radio = (grupo, [k, t], actual) => `<label class="capa-opcion"><input type="radio" name="${grupo}" value="${k}"${actual === k ? ' checked' : ''}> ${esc(t)}</label>`;
  menu.innerHTML = `<fieldset><legend class="be-card__eyebrow">Capas</legend>${CAPAS.map(([k, t]) => `<label class="capa-opcion"><input type="checkbox" name="capa" value="${k}"${F.capas[k] ? ' checked' : ''}> ${esc(t)}${k === 'pendientes' ? ' <span class="muestra-pendiente" aria-hidden="true"></span>' : ''}</label>`).join('')}</fieldset>
    <fieldset><legend class="be-card__eyebrow">Fuentes</legend><label class="capa-opcion"><input type="checkbox" name="nivel1"${F.nivel1 ? ' checked' : ''}> Solo fuentes principales</label></fieldset>
    <fieldset><legend class="be-card__eyebrow">Nombres en el mapa</legend>${NOMBRES.map((o) => radio('nombres', o, F.nombres)).join('')}</fieldset>`;
  if (foco) (menu.querySelector(`input[name="${CSS.escape(foco.name)}"][value="${CSS.escape(foco.value)}"]`) || menu.querySelector(`input[name="${CSS.escape(foco.name)}"]`))?.focus();
  const conFiltros = CAPAS.some(([k]) => !F.capas[k]) || F.nivel1;
  document.querySelector('#leyenda [data-leyenda-tab="capas"]')?.classList.toggle('con-filtros', conFiltros);
  document.querySelector('#leyenda .leyenda-cabecera')?.classList.toggle('con-filtros', conFiltros);
  document.querySelector('#leyenda-boton')?.classList.toggle('con-filtros', conFiltros);
}
function pintarNombresEncuadre() {
  const el = $('#nombres-encuadre');
  if (!el || el.hidden || !map) return;
  const b = map.getBounds();
  const filas = [];
  for (const l of Object.values(BE.L)) {
    const cs = candidatosDe(l);
    const p = BE.puntoLugar(l)?.c;
    if (!p || !b.contains(p)) continue;
    const hoy = nombreHoy(l);
    if (!hoy && !cs && F.nombres !== 'actuales') continue;
    filas.push({ l, hoy, cs });
  }
  filas.sort((a, b2) => a.l.nombre.localeCompare(b2.l.nombre, 'es'));
  const epoca = (l) => (l.nombres || []).filter((n) => n.desde != null || n.hasta != null).map((n) => `${n.nombre} (${n.desde != null ? BE.fmtAnio(n.desde) : '…'} - ${n.hasta != null ? BE.fmtAnio(n.hasta) : '…'})`).join(' · ');
  el.innerHTML = `<div class="nombres-cab"><h4 class="be-card__eyebrow">Nombres de este encuadre <b class="cuenta">${filas.length}</b></h4>
      <div class="be-seg nombres-seg" role="radiogroup" aria-label="Nombres en el mapa">${NOMBRES.map(([k, t]) => `<label class="be-seg__opt${F.nombres === k ? ' be-seg__opt--on' : ''}"><input class="sr-only" type="radio" name="nombres-2" value="${k}"${F.nombres === k ? ' checked' : ''}>${esc(t.replace('Los dos donde ayuda', 'Los dos'))}</label>`).join('')}</div></div>
    ${filas.length ? `<table class="tabla-nombres"><thead><tr><th scope="col" title="Como lo escribe la Traducción del Nuevo Mundo">En la Biblia</th><th scope="col">Hoy</th></tr></thead><tbody>${filas.map(({ l, hoy, cs }) => `<tr><td colspan="2"><button type="button" class="fila-nombre" data-lugar="${esc(l.id)}"><span><b>${esc(l.nombre)}</b>${epoca(l) ? `<small>${esc(epoca(l))}</small>` : ''}</span><span>${cs ? '<i class="be-muted">sin identificar</i>' : hoy ? esc(hoy) : `<i class="be-muted">${BE.t('map.names.noModern', 'sin nombre actual')}</i>`}</span></button></td></tr>`).join('')}</tbody></table>` : '<p class="be-muted">Ningún lugar de este encuadre tiene nombre de hoy en los datos. Aléjate o muévete.</p>'}
    <p class="nota-nombres">Las provincias antiguas, como Asia (Ap 1:4), no coinciden con los países de hoy: no las traducimos, las superponemos.</p>
    <p class="nota-nombres"><span class="be-tier be-tier--2" data-n="2">OpenBible.info</span> Coordenadas de OpenBible.info (CC BY 4.0): solo tomamos el punto, nunca su identificación.</p>`;
}

// ---------------------------------------------------------------------------
// Encuadre y resaltado
// ---------------------------------------------------------------------------
/** Lugares que representan la época de t, para no dejar el mapa en el Egeo hablando de otra: los de «Ahora mismo»
    (quién está dónde) o, si no hay, los del suceso de «Mientras tanto» si es de unos pocos años, los de la corte de
    quien gobierna, los de la potencia del momento, los del suceso de «Mientras tanto» aunque dure más o, como último
    recurso, los del suceso con lugar más cercano en el tiempo. Solo ids con punto o con candidatos. Un suceso de
    cuarenta años (las naves de Salomón a Ofir) no vale más que la corte de Jerusalén para enseñar 1000 a.e.c. */
function lugaresDeEpoca(t) {
  const conPuntos = (ids) => [...new Set(ids)].filter((id) => BE.L[id] && puntosDe(id).length);
  const r = BE.resumenAhora?.(t);
  const ev = sucesoMientras(t);
  const corto = (() => { const v = ev && BE.ventanaEvento(ev); return !!v && v[1] - v[0] <= MAX_MIENTRAS; })();
  const pasos = [
    () => (r ? r.lugares.map((g) => g.lugar.id) : []),
    () => (corto ? ev.lugares || [] : []),
    () => (r ? r.gobierno.flatMap((p) => p.lugares || []) : []),
    () => (r ? r.potencias.flatMap((p) => p.lugares || []) : []),
    () => ev?.lugares || [],
    () => {
      let mejor = null, dist = Infinity;
      for (const e of BE.D.eventos || []) {
        const v = BE.ventanaEvento(e);
        if (!v || !conPuntos(e.lugares || []).length) continue;
        const d = t < v[0] ? v[0] - t : t > v[1] ? t - v[1] : 0;
        if (d < dist) { dist = d; mejor = e; }
      }
      return mejor ? mejor.lugares : [];
    },
  ];
  for (const paso of pasos) { const ids = conPuntos(paso()); if (ids.length) return ids; }
  return [];
}
let epocaMemo = { clave: null, ids: null };
function lugaresEpocaEn(t) {
  const clave = `${t}|${BE.span()}`;
  if (epocaMemo.clave !== clave) epocaMemo = { clave, ids: new Set(lugaresDeEpoca(t)) };
  return epocaMemo.ids;
}
/** Encuadra la época de t (lugaresDeEpoca). Con siVisible, no mueve el mapa si todo eso ya se ve. */
function encuadrarEpoca(t, { siVisible = false } = {}) {
  if (!map) return;   // sin MapLibre la línea y las fichas siguen: no hay nada que encuadrar
  const pts = lugaresDeEpoca(t).flatMap(puntosDe);
  if (!pts.length) return;
  repintarParaEncuadrar();
  const padding = rellenoEncuadre(cajaDe(pts));
  // «Ya se ve» es dentro de la parte libre del mapa: en el móvil, un punto bajo la hoja inferior no se ve.
  if (siVisible) {
    const z = zonaLibre();
    if (pts.every((q) => { const { x, y } = map.project(q); return x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1; })) return;
  }
  // Con aire alrededor (AIRE) y nunca más cerca que el zoom 6: una época se ve con su región.
  map.fitBounds(conAire(cajaDe(pts)), { padding, maxZoom: pts.length > 1 ? 6 : Math.max(Math.min(map.getZoom(), 6), 5), duration: 700 });
}
/** Al abrir sin selección, si Pablo queda fuera de la vista o bajo la hoja inferior, centra el mapa en él. Si los datos
    no lo sitúan en esta fecha, encuadra la época (encuadrarEpoca). */
function mostrarPablo() {
  if (E.sel || !map || nearNow()) return;   // #cerca= has its own frame, and a style that loads late must not undo it
  const w = BE.dondeEsta(E.t);
  if (!w?.pos) { encuadrarEpoca(E.t, { siVisible: !estrecha() }); return; }   // en el teléfono, siempre: de lejos se ve, pero no se lee
  const hoja = altoHoja();
  const z = zonaLibre(), q = map.project(w.pos), m = 40;
  // En el teléfono, con la línea plegada, Pablo ya se ve en el encuadre de inicio, pero de tan lejos no caben ni los nombres.
  const deLejos = estrecha() && map.getZoom() < ZOOM_MOVIL;
  if (!deLejos && q.x > z.x0 + m && q.x < z.x1 - m && q.y > z.y0 + m && q.y < z.y1 - m) return;
  map.jumpTo({ center: w.pos, zoom: estrecha() ? Math.max(map.getZoom(), ZOOM_MOVIL) : map.getZoom() });
  const cq = map.project(w.pos);
  map.jumpTo({ center: map.unproject([cq.x, cq.y + hoja / 2]) });
}
/** Caja [[oeste, sur], [este, norte]] de unos puntos, ensanchada km a cada lado si se pide. */
function cajaDe(pts, km = 0) {
  const lons = pts.map((p) => p[0]), lats = pts.map((p) => p[1]);
  const dLat = km / 111, dLon = km / (111 * Math.cos((lats[0] * Math.PI) / 180));
  return [[Math.min(...lons) - dLon, Math.min(...lats) - dLat], [Math.max(...lons) + dLon, Math.max(...lats) + dLat]];
}
/** Lo que se pone encima del mapa, visible: las tarjetas (la leyenda, «Mientras tanto», las del recorrido guiado,
    «Ahora mismo») y los controles (los botones de arriba a la derecha, los modos del mapa y, en el
    móvil, la fila del suceso y el botón «Leyenda»). Una sola lista para el encuadre (tapas) y para los rótulos. */
function loQueTapa() {
  const c = map.getContainer();
  const els = [$('#leyenda'), $('#mientras'), $('#vista-ahora'), $('#vista-conexion'), $('#vista-grafo'),
    c.querySelector('.maplibregl-ctrl-top-right'), c.querySelector('.maplibregl-ctrl-scale'), c.querySelector('.maplibregl-ctrl-attrib'), $('.modos'), $('#tira-suceso'), $('#leyenda-boton')];
  return els.filter((el) => el && !el.hidden && el.offsetParent);
}
/** Lo que tapa el mapa (loQueTapa), en píxeles del contenedor, con la esquina en que está. Solo mide: quien encuadra
    pinta antes la leyenda y «Mientras tanto» de lo nuevo (repintarParaEncuadrar). */
/** La leyenda va encima de la atribución del mapa. Lo hace su ResizeObserver, pero ese llega después del primer
    encuadre: un enlace abierto de nuevo medía la leyenda 2 px más abajo que el mismo enlace al que se llegaba buscando,
    y el mapa quedaba en otro sitio. Quien encuadra lo pone antes de medir (tapas). */
function subirLeyenda() {
  const attrib = map?.getContainer().querySelector('.maplibregl-ctrl-attrib'), ley = $('#leyenda');
  if (!attrib || !ley) return;
  const b = `${Math.max(28, attrib.offsetHeight + 10)}px`;
  if (ley.style.bottom === b) return;
  ley.style.bottom = b;
  ley.parentElement.style.setProperty('--legend-b', b);   // «Ahora mismo» ends above it (mapa.css)
}
function tapas() {
  const c = map.getContainer().getBoundingClientRect(), out = [];
  subirLeyenda();
  // La barra de escala cambia de ancho según el zoom anterior y en móvil la atribución ya va dentro de top-right: cuentan para rótulos (loQueTapa), no para encuadrar.
  const cajas = loQueTapa().filter((el) => !el.classList.contains('maplibregl-ctrl-scale') && !el.classList.contains('maplibregl-ctrl-attrib')).map((el) => el.getBoundingClientRect());
  // What lies on the sheet of a phone is covered with it (altoHoja). A tall card lifts its row over the middle of the map,
  // and counted as cards at the top, that row left a strip of 36 px for the places of a person.
  const bottom = estrecha() ? c.bottom - altoHoja() : c.bottom;
  for (const r of cajas) {
    if (r.width < 2 || r.height < 2 || r.right <= c.left || r.left >= c.right || r.bottom <= c.top || r.top >= bottom) continue;
    out.push({ x0: r.left - c.left, x1: r.right - c.left, y0: r.top - c.top, y1: r.bottom - c.top,
      izq: r.left + r.right < c.left + c.right, arriba: r.top + r.bottom < c.top + c.bottom });
  }
  return out;
}
/** Al encuadrar, la leyenda y «Mientras tanto» aún tienen el contenido de antes, y con ellas lo encuadrado acababa debajo:
    se pinta el mapa de la selección y la fecha nuevas antes de medirlas. Solo al encuadrar, nunca en cada fotograma. */
function repintarParaEncuadrar() { pintarMapa(); }
/** Relleno para encuadrar la caja [[oeste, sur], [este, norte]] en la parte del mapa que no tapan las tarjetas (tapas).
    Cada tarjeta se deja libre por su lado o por encima o debajo; de todas las maneras se queda la que deja la caja más
    grande. Con el mapa bajo (la línea de tiempo alta), lo encuadrado va encima de la leyenda o entre ella y «Mientras
    tanto», nunca debajo. En el móvil la hoja inferior tapa el fondo del mapa. */
function rellenoEncuadre(caja = [[0, 0], [0, 0]]) {
  const c = map.getContainer(), W = c.clientWidth, H = c.clientHeight, base = map.getPadding();
  // Los bordes del mapa dejan sitio a la píldora de números de un recorrido («1·5·6·7·8», unos 75 × 26 px), que va
  // centrada 14 px encima de su lugar: media píldora y algo de aire a cada lado, para que no salga cortada. Junto a una
  // tarjeta el margen es menor: con el mapa bajo de 1440 × 900, uno de 48 px dejaba entre la leyenda y «Mientras
  // tanto» una columna de 53 px, y una zona de 20 km se veía con 4 grados de ancho.
  // En el móvil la hoja inferior (la ficha o la de lectura, 46vh) se deja libre entera mientras quede un mapa usable
  // encima; solo si dejaría menos de 80 px, se acepta que tape un poco y el relleno se queda en el 60 % del mapa.
  const lecturaAbierta = !!(document.getElementById('vista-lectura') && !document.getElementById('vista-lectura').hidden);
  const hoja = altoHoja() + (lecturaAbierta ? 46 : 20), arriba = 44;
  const borde = estrecha() ? { top: arriba, bottom: H - arriba - hoja >= 80 ? hoja : Math.min(hoja, H * 0.6), left: 48, right: 50 } : { top: arriba, bottom: lecturaAbierta ? 54 : 24, left: 48, right: 60 };
  const ts = tapas(), LADO = 24, ENCIMA = 40, DEBAJO = 16;
  // La forma de la caja en píxeles al zoom 0; un punto cuenta como una caja diminuta, y gana el hueco más ancho y alto.
  const [[o, s], [e, n]] = caja;
  const bw = Math.max(((e - o) / 360) * 512, 1e-6), bh = Math.max(((mercY(n) - mercY(s)) / (2 * Math.PI)) * 512, 1e-6);
  let mejor = null;
  for (let k = 0; k < 1 << ts.length; k++) {
    const p = { ...borde };
    ts.forEach((t, i) => {
      if (k & (1 << i)) { if (t.izq) p.left = Math.max(p.left, t.x1 + LADO); else p.right = Math.max(p.right, W - t.x0 + LADO); }
      else if (t.arriba) p.top = Math.max(p.top, t.y1 + ENCIMA); else p.bottom = Math.max(p.bottom, H - t.y0 + DEBAJO);
    });
    const w = W - base.left - base.right - p.left - p.right, h = H - base.top - base.bottom - p.top - p.bottom;
    if (w < 20 || h < 20) continue;
    // A igual tamaño de lo encuadrado (un punto cabe igual en muchos huecos), gana el hueco más grande.
    const z = Math.min(w / bw, h / bh);
    if (!mejor || z > mejor.z * 1.001 || (z > mejor.z / 1.001 && w * h > mejor.area)) mejor = { z, p, area: w * h };
  }
  // caber() no encoge lo elegido: devolvería lo encuadrado bajo la leyenda.
  return mejor?.p || caber(borde);
}
/** Que el relleno quepa en lo que deja el relleno propio del mapa: con el grafo abierto, grafo.js lo pone a 768 px a la
    izquierda, y los márgenes más la tarjeta «Mientras tanto» ya no cabían («Map cannot fit within canvas…»). Se encoge
    hasta dejar 160 × 120 px libres. */
function caber(p) {
  const c = map.getContainer(), base = map.getPadding();
  const libreX = Math.max(0, c.clientWidth - base.left - base.right - 160), libreY = Math.max(0, c.clientHeight - base.top - base.bottom - 120);
  const fx = p.left + p.right > libreX ? libreX / (p.left + p.right) : 1;
  const fy = p.top + p.bottom > libreY ? libreY / (p.top + p.bottom) : 1;
  return { top: p.top * fy, bottom: p.bottom * fy, left: p.left * fx, right: p.right * fx };
}
/** Zoom más lejano al que se encuadra la forma de una zona: el de su punto (una región, 5,5). Si la forma no cabe, se
    corta por arriba y por abajo en vez de quedarse diminuta. */
const ZOOM_FORMA = 5.5;
/** Los puntos que se encuadran de un lugar: el suyo o, si se desconoce su sitio, el de su «?»; con el propio lugar
    elegido, los de todos sus candidatos menos los descartados. */
function puntosDe(id) {
  const l = BE.L[id];
  if (!l) return [];
  if (E.sel?.tipo === 'lugar' && E.sel.id === id && sinSitio(l)) {
    const cs = candidatosVisibles(l).filter(({ c }) => c.estado !== 'descartado_nivel_1');
    // El preferido, con aire alrededor (hasta el radio de la zona de la que habla la fuente): su «?» no va al borde.
    const aire = (c) => { const [x, y] = centroCandidato(c), k = Math.min(c.geometria.radio_km || 0, 300); return k ? cajaDe([[x, y]], k) : [[x, y]]; };
    if (cs.length) return cs.flatMap(({ c }) => (c === BE.puntoLugar(l)?.candidato ? aire(c) : [centroCandidato(c)]));
  }
  const p = BE.puntoLugar(l);
  return p ? [p.c] : [];
}
/** De lo que implica la selección, la parte que importa en la fecha del cursor. Un lugar se encuadra solo a sí mismo
    (sus arcos y viajes pueden salir del encuadre). Una persona, los sitios donde la ponen los datos en el tramo que
    enseña la línea de tiempo (como mucho 10 años a cada lado del cursor) o, si no hay, los de su estancia más cercana. Las regiones y
    los países (Egipto, Arabia) solo cuentan si no queda otra cosa, salvo en la trayectoria de una persona: su punto es
    simbólico y estira el encuadre. */
function lugaresEnFoco(ids) {
  let xs = ids.filter((id) => BE.L[id]);
  const s = E.sel, r = E.resaltado?.lugares;
  const deSeleccion = !!r && xs.length === r.size && xs.every((id) => r.has(id));
  if (deSeleccion && s?.tipo === 'lugar' && BE.L[s.id]) xs = [s.id];
  else if (deSeleccion && s?.tipo === 'parada') {
    // Una parada se encuadra junto a la de antes y la de después (I-09), como en un recorrido guiado.
    const parada = BE.buscaParada?.(s.id);
    if (parada?.viaje) {
      const ps = [...(parada.viaje.paradas || [])].sort((a, b) => a.orden - b.orden);
      const k = ps.findIndex((p) => p.orden === parada.p.orden);
      const out = [parada.lugar.id];
      for (const paso of [-1, 1]) for (let j = k + paso; j >= 0 && j < ps.length; j += paso) if (ps[j].lugar && ps[j].lugar !== parada.lugar.id && BE.L[ps[j].lugar]) { out.push(ps[j].lugar); break; }
      return [...new Set(out)];
    }
  }
  else if (deSeleccion && s?.tipo === 'persona') {
    const est = (BE.estancias?.(s.id) || []).filter((e) => e.lugar?.id);
    const t = E.t, a = Math.min(t, Math.max(E.vista[0], t - 10)), b = Math.max(t, Math.min(E.vista[1], t + 10));
    let cerca = est.filter((e) => e.b >= a && e.a <= b);
    if (!cerca.length && est.length) {
      const d = (e) => (t < e.a ? e.a - t : t > e.b ? t - e.b : 0);
      const m = Math.min(...est.map(d));
      cerca = est.filter((e) => d(e) <= m + 1);
    }
    if (cerca.length) return [...new Set(cerca.map((e) => e.lugar.id))];   // aquí una región cuenta: Egipto en 2 a.e.c.
  }
  const sinRegiones = xs.filter((id) => !REGION.has(BE.L[id].tipo) && BE.L[id].precision !== 'zona');
  return sinRegiones.length ? sinRegiones : xs;
}
/** Zoom hasta el que el relieve más fino que cubre (lon, lat) se ve nítido: Jerusalén aguanta el máximo, la tierra de
    Israel 10, el Mediterráneo 8 y el resto del mundo 7,5. */
function topeRelieve(lon, lat) {
  const dentro = (e) => lon >= e.oeste && lon <= e.este && lat >= e.sur && lat <= e.norte;
  const [, med, isr, jer] = BASES;
  return dentro(jer.ext) ? ZOOM_MAX : dentro(isr.ext) ? 10 : dentro(med.ext) ? 8 : 7.5;
}
/** Distancia en km de la diagonal de una caja [[oeste, sur], [este, norte]]. */
const diagonalKm = ([[o, s], [e, n]]) => Math.hypot((e - o) * 111 * Math.cos((((s + n) / 2) * Math.PI) / 180), (n - s) * 111);
function encuadrarLugares(ids, { duracion = 700 } = {}) {
  // Sin el mapa todavía (montar), lo último que se pide encuadrar espera a encuadreDeInicio.
  if (!map) { encuadrePendiente = { ids, sel: BE.selTexto(E.sel) }; return; }
  // Antes de que cargue el mapa no hay leyenda ni «Mientras tanto» que esquivar: al cargar se encuadra otra vez.
  encuadrePendiente = mapaListo && marcaPablo ? null : { ids, sel: BE.selTexto(E.sel) };
  repintarParaEncuadrar();
  const foco = lugaresEnFoco(ids);
  // Un lugar con forma se encuadra entero (Canaán va de Sidón a Gaza, no se queda en su punto de Galilea).
  const forma = (id) => formaDe(BE.L[id])?.bbox;
  const pts = foco.flatMap((id) => forma(id) || puntosDe(id));
  // Una selección sin lugar en el mapa (la muerte de Adán, la Septuaginta) no deja el encuadre de antes: enseña su época.
  if (!pts.length) { if (E.sel) encuadrarEpoca(E.t); return; }
  // Si el encuadre actual es más amplio y ya contiene todos los puntos dentro de zonaLibre() sin quedar bajo tarjetas, se conserva (I-09).
  if (duracion > 0 && E.sel?.tipo === 'viaje' && pts.length > 1) {
    const z = zonaLibre(), ts = tapas(), m = 24;
    const todosLibres = pts.every((pt) => {
      const q = map.project(pt);
      return q.x >= z.x0 + m && q.x <= z.x1 - m && q.y >= z.y0 + m && q.y <= z.y1 - m
        && !ts.some((t) => q.x >= t.x0 && q.x <= t.x1 && q.y >= t.y0 && q.y <= t.y1);
    });
    if (todosLibres) return;
  }
  const conForma = foco.some(forma);
  // Una persona o un periodo se ven con su región alrededor (AIRE); un lugar, un viaje o un recorrido, como antes.
  const amplio = E.sel?.tipo === 'persona' || E.sel?.tipo === 'periodo';
  const padding = rellenoEncuadre(cajaDe(pts));
  if (pts.length === 1) {   // fitBounds no deja el relleno fijado en el mapa, easeTo sí
    const [x, y] = pts[0];
    // Una ciudad se ve con la tierra de Israel ya en relieve fino y sus vecinos con nombre; una región, de más lejos; un
    // sitio pegado a otro lugar (Getsemaní, el Gólgota, junto a Jerusalén), a la escala de la ciudad.
    // Una región o un país con la misma coordenada (Cilicia y Tarso, Samaria y su región) no cuenta como vecino. Nunca
    // más cerca de lo que aguanta el relieve de esa zona (topeRelieve), ni aunque el mapa ya estuviera más cerca.
    const l = foco.length === 1 ? BE.L[foco[0]] : null;
    const pegado = l && !MAYORES.has(l.id) && Object.values(BE.L).some((o) => o !== l && o.lat != null && !REGION.has(o.tipo) && o.precision !== 'zona' && Math.hypot((o.lon - x) * 94, (o.lat - y) * 111) < 3);
    const tope = topeRelieve(x, y);
    const cerca = amplio ? 6 : !l || REGION.has(l.tipo) ? 5.5 : pegado ? Math.min(12.5, tope) : 7.5;
    map.fitBounds([[x - 0.01, y - 0.01], [x + 0.01, y + 0.01]], { padding, maxZoom: amplio ? cerca : Math.max(cerca, Math.min(map.getZoom(), tope)), duration: duracion });
    return;
  }
  // Lo que cabe en unos kilómetros (la última semana en Jerusalén) se acerca hasta que los rótulos se separan.
  // Una persona se ve con su entorno, nunca más cerca que el zoom 9.
  const caja = amplio ? conAire(cajaDe(pts)) : cajaDe(pts), km = diagonalKm(cajaDe(pts));
  const tope = Math.min(amplio ? 8 : km < 5 ? ZOOM_MAX : km < 60 ? 11 : 8,
    Math.max(8, topeRelieve((caja[0][0] + caja[1][0]) / 2, (caja[0][1] + caja[1][1]) / 2)));
  // Si el mapa no puede bajar (o subir) lo bastante para dejar la caja en la parte visible sin salirse del relieve, como
  // Ofir en un móvil con la hoja abierta, se acerca hasta que cabe en vertical: se corta por los lados en vez de enseñar
  // el mar Caspio.
  const cam = map.cameraForBounds(caja, { padding, maxZoom: tope });
  // Only a zone on its own is cut: with other places (Samaria among those of Pedro) all of them have to be seen.
  if (cam && conForma && foco.length === 1 && cam.zoom < ZOOM_FORMA) {
    const centro = [(caja[0][0] + caja[1][0]) / 2, latDeY((mercY(caja[0][1]) + mercY(caja[1][1])) / 2)];
    map.easeTo({ center: centro, zoom: ZOOM_FORMA, offset: [(padding.left - padding.right) / 2, (padding.top - padding.bottom) / 2], duration: duracion });
    return;
  }
  if (cam) {
    const H = map.getContainer().clientHeight, libre = H - padding.top - padding.bottom;
    // En vertical, el centro de la caja; en horizontal, la mediana de los puntos: el lado donde hay más.
    const lons = pts.map((p) => p[0]).sort((a, b) => a - b);
    const lat = latDeY((mercY(caja[0][1]) + mercY(caja[1][1])) / 2), lon = (lons[(lons.length - 1) >> 1] + lons[lons.length >> 1]) / 2;
    const zoomPara = (px, d) => (d > 0 ? Math.log2((px * 2 * Math.PI) / (512 * d)) : Infinity);
    const zS = zoomPara(libre / 2 + padding.bottom, mercY(lat) - mercY(MUNDO.sur));
    const zN = zoomPara(libre / 2 + padding.top, mercY(MUNDO.norte) - mercY(lat));
    const z = Math.min(ZOOM_MAX, Math.max(zS, zN));
    if (z > cam.zoom + 0.05) {
      map.easeTo({ center: [lon, lat], zoom: z, offset: [(padding.left - padding.right) / 2, (padding.top - padding.bottom) / 2], duration: duracion });
      return;
    }
  }
  map.fitBounds(caja, { padding, maxZoom: tope, duration: duracion });
}
/** Resalta en el mapa estos lugares por encima de lo que implique la selección. resaltar(null) vuelve a la selección.
    vecinos: en un recorrido, los lugares de la parada de antes y la de después, que se nombran detrás de estos. */
function resaltar(ids, vecinos = null) {
  const next = ids ? new Set(ids) : null;
  if (!vecinos && !vecinosMapa && (next === resaltadoMapa ||
      (next && next.size === resaltadoMapa?.size && ids.every(id => resaltadoMapa.has(id))))) return;
  resaltadoMapa = next;
  vecinosMapa = vecinos ? new Set(vecinos.filter((id) => !resaltadoMapa?.has(id))) : null;
  sucio.etiquetas = sucio.mapa = true; programar();
}
function volverAlInicio() { map?.fitBounds(ENCUADRE_INICIAL, { duration: 600 }); }
/** Lo que une a una persona con sus lugares (cargos, relaciones) llega con su ficha suelta o con el detalle: lo que se
    eligió antes se calcula otra vez, aquí y en la línea, y se encuadra si hasta ahora no había nada que encuadrar. */
function alLlegarTextos() {
  if (!E.sel) return;
  const nada = !E.resaltado?.lugares.size;
  E.resaltado = BE.implicados(E.sel);
  if (nada && E.resaltado.lugares.size && !marcoDeInicio) encuadrarLugares([...E.resaltado.lugares]);
  BE.pintarLineaFija();
  sucio.mapa = sucio.etiquetas = true; programar();
}
/** Si la descarga falla, espera a la siguiente. */
function alLlegarDetalle() {
  if (!BE.chunks.whenReady(alLlegarDetalle)) return;
  if (mapaListo) pintarMientras(E.t);
  alLlegarTextos();
}
/** El mapa, la primera vez que va a verse: al arrancar con una dirección o al quitar la portada (base.js, portada.js).
    Trae MapLibre y pone las marcas. Sin MapLibre o sin WebGL, la línea y las fichas siguen. */
let montado = null;
const alCrear = [];
/** Llama a `f` con el mapa creado: ya, o cuando se cree. Sin MapLibre no se llama. */
/** #cerca=jerusalen: los lugares sobre los que se abre el mapa en un enlace sin selección, con `~` entre ellos. Una época se
    ve con toda su región, y una pregunta sobre un lugar («¿Quién había en Judá…?») necesita verlo de cerca. La dirección
    lo conserva mientras no se elige nada ni cambia la fecha. */
let near = null;   // { ids, t }
const nearNow = () => (near && !E.sel && Math.abs(E.t - near.t) < 1e-3 ? near.ids : null);
BE.parametros.push({ nombre: 'cerca',
  escribir: () => nearNow()?.join('~') ?? null,
  leer(v) {
    const ids = String(v || '').split('~').filter((id) => BE.L[id]?.lat != null), same = near?.ids.join('~') === ids.join('~');
    near = ids.length ? { ids, t: E.t } : null;
    if (!near || same || BE.historia?.marco()) return;   // a view one comes back to keeps the frame it had
    const mine = near;
    // After this turn: the jump in time of the same address would frame the whole period.
    queueMicrotask(() => conMapa(() => { if (near !== mine || E.sel) return; tSalto = E.t; clearTimeout(saltoTimer); encuadrarLugares(ids); }));
  } });
const conMapa = (f) => { if (map) f(map); else alCrear.push(f); };
const montar = () => {
  if (!montado) {
    const espera = setTimeout(() => {
      if (!map && !$('#mapa .sin-mapa')) {
        $('#mapa').insertAdjacentHTML('beforeend', `<p class="sin-mapa" id="estado-mapa" role="status">${BE.t('map.loading', 'Cargando el mapa…')}</p>`);
      }
    }, 250);
    montado = window.loadMapLibre().then(() => {
      clearTimeout(espera);
      $('#estado-mapa')?.remove();
      crear();
      encuadreDeInicio();
      if (map) for (const f of alCrear.splice(0)) f(map);
    });
  }
  return montado;
};
let intentosMapa = 0, panelesCreados = false;
function crear() {
  if (window.maplibregl) crearMapa();
  if (!map) {
    const falloReintento = intentosMapa > 0;
    intentosMapa++;
    $('#estado-mapa')?.remove();
    $('#mapa .sin-mapa')?.remove();
    const boton = falloReintento
      ? `<button type="button" class="be-btn be-btn--sm" data-recargar-mapa>${BE.t('map.reload', 'Recargar la página')}</button>`
      : `<button type="button" class="be-btn be-btn--sm" data-reintentar-mapa>${BE.t('map.retry', 'Volver a intentarlo')}</button>`;
    $('#mapa').insertAdjacentHTML('beforeend', `<p class="sin-mapa" role="status">${BE.t('map.engineMissing', 'No se pudo cargar el mapa. La línea de tiempo y las fichas funcionan sin él.')} ${boton}</p>`);
    $('#mapa [data-reintentar-mapa]')?.addEventListener('click', () => {
      $('#mapa .sin-mapa')?.remove();
      montado = null;
      montar();
    });
    $('#mapa [data-recargar-mapa]')?.addEventListener('click', () => {
      guardarHash();
      location.reload();
    });
    $('#leyenda-boton').disabled = true;   // sin mapa no hay nada que explicar: abría una caja vacía
  } else {
    intentosMapa = 0;
    if (!panelesCreados) { panelesCreados = true; crearPanelesMapa(); }
    $('#leyenda-boton').disabled = false;
    // Con el encuadre de la entrada ya puesto (una recarga), Pablo no lo cambia.
    // Las marcas van con el estilo, sin esperar a que baje el relieve («load»).
    map.once('style.load', () => { crearMarcas(); encuadrarAlCargar(); sucio.mapa = sucio.etiquetas = true; programar(); requestAnimationFrame(() => requestAnimationFrame(() => { if (!marcoDeInicio) mostrarPablo(); })); });
  }
  $('#cortina').hidden = E.mapa !== 'cortina' || !map;
}
/** Arranque sin el mapa: colores, cortina y modo inicial. */
function iniciar() {
  calcularColores();
  iniciarCortina();
  ponerMapa(E.mapa, false);
  alLlegarDetalle();
  // «Mientras tanto» depende también del tramo a la vista: al cambiar el zoom de la línea se revisa.
  // Los lugares que se ven dependen también de ese tramo: se revisan en el siguiente fotograma.
  BE.pintores.push((c) => { if (c.linea && !c.mapa && mapaListo) { pintarMientras(E.t); sucio.mapa = true; programar(); } });
  // Al cambiar de selección, el candidato marcado deja de valer.
  BE.pintores.push(() => { if (candFoco && !(E.sel?.tipo === 'lugar' && E.sel.id === candFoco.lugar)) { candFoco = null; sucio.mapa = true; } });
  // Al cambiar entre tema claro y modo reunión, se repintan los nombres del mapa actual.
  new MutationObserver(() => aplicarTemaActual()).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  // Las flechas dentro de .modos cambian el modo de mapa sin mover la fecha en base.js (F-171a).
  $('.modos')?.addEventListener('keydown', (e) => {
    const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!dir) return;
    const btns = [...document.querySelectorAll('.modos [data-mapa]')];
    const i = btns.findIndex((b) => b.dataset.mapa === E.mapa);
    if (i < 0 || !btns.length) return;
    e.preventDefault(); e.stopPropagation();
    const sig = btns[(i + dir + btns.length) % btns.length];
    ponerMapa(sig.dataset.mapa);
    sig.focus();
  });
}

/** Primer encuadre, al arrancar, con la dirección ya leída y el alto de la línea ya puesto. Con selección (un enlace
    compartido, una pregunta de la portada), se encuadra como al pulsarla en la línea; sin ella, si Pablo queda fuera, el
    mapa se centra en él antes de pintar nada, en vez de saltar al cargar el estilo (la línea alta deja menos mapa). */
let marcoDeInicio = false;
function encuadreDeInicio() {
  if (!map) return;
  // Una recarga, o la vuelta desde otra página, abre la entrada con el encuadre en que se dejó. Se lee antes de
  // resize(), que también acaba en moveend y lo reescribiría.
  const marco = BE.historia?.marco();
  map.resize();
  BE.estudio?.relleno?.();   // una lectura, un grafo o una conexión ya abiertos tapan parte del mapa: antes de encuadrar
  if (marco) { marcoDeInicio = true; ponerMarco(marco); }
  else if (encuadrePendiente?.sel && encuadrePendiente.sel === BE.selTexto(E.sel)) encuadrarLugares(encuadrePendiente.ids, { duracion: 0 });
  else if (E.sel) encuadrarLugares([...E.resaltado.lugares], { duracion: 0 });   // sin vuelo: por el camino pediría relieves que no hacen falta
  else mostrarPablo();
}
/** Lo último que se pidió encuadrar antes de que cargara el mapa, con la selección de entonces: al cargar, con la leyenda
    y «Mientras tanto» ya pintadas, se encuadra otra vez, sin animar, si la selección sigue siendo esa. El encuadre
    guardado de una entrada (ponerMarco) lo anula. */
let encuadrePendiente = null;
function encuadrarAlCargar() {
  const p = encuadrePendiente;
  encuadrePendiente = null;
  if (p && p.sel === BE.selTexto(E.sel)) encuadrarLugares(p.ids, { duracion: 0 });
}
/** Pone el mapa en el encuadre que guardó una entrada del historial, sin animar, y sin que un salto en el tiempo de la
    misma vuelta lo cambie (vigilarSalto). */
function ponerMarco({ lon, lat, zoom }) {
  if (!map) return;
  encuadrePendiente = null;
  map.jumpTo({ center: [lon, lat], zoom });
  tSalto = E.t;
  clearTimeout(saltoTimer);
}
BE.mapa = { alLlegarTextos, resaltar, ventanaViaje, encuadrar: encuadrarLugares, volverAlInicio, iniciar, montar, conMapa, ponerMarco, sinPerderElCentro, enfocarCandidato, get candidatoFoco() { return candFoco; }, get gl() { return map; },
  get conFoco() { return conFoco; }, set conFoco(v) { conFoco = !!v; sucio.etiquetas = sucio.mapa = true; programar(); } };
Object.assign(BE, {
  ponerMapa, pintarMapa, pintarEtiquetas, seguirPablo, cartaVisible, cartaEnMapa, estadoCarta, colorViaje, colorEscritor, colorPersona,
  nombreHoy, nombreEn, candidatosDe, candidatosVisibles, sinSitio, CANDIDATO: CAND, ventanaDeCarta,
});
})();
