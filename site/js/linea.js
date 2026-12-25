/* biblical-atlas · línea de tiempo: de Adán (4026 a.e.c.) al año 100 en seis escalas, carriles que salen de los datos
   (eras, imperios, reyes, personas, cartas, sucesos, meses hebreos, fechas seculares), regla, bucle,
   marcadores, pausa en los sucesos, escribir la fecha y gestos (rueda, arrastre, pinza). Cada carril crece en filas para
   que todo nombre se lea entero (linea-filas.js); cada marca es un botón. Pulsar una marca la elige y el cursor entra en
   ella por el punto señalado: ni la escala ni la vista se mueven.
   Dueño durante el reparto: app-tiempo. */
'use strict';
(() => {
const BE = window.BE;
const { E, sucio, programar, esc, $, clamp, tramo, fechaCorta, fmtAnio, citas, span, setT, EXTERNO, reproducir, saltar, MESES, norm } = BE;
const tr = (s, v) => (BE.t ? BE.t(s, v) : s);
const fsAxis = () => parseFloat(getComputedStyle($('#pista') || document.documentElement).getPropertyValue('--fs-axis')) || 10.5;

// Rango del cursor: de la creación de Adán (4026 a.e.c. = −4025) al año 100. base.js lo lee siempre a través de BE.
BE.T_MIN = -4025; BE.T_MAX = 100;
const SPAN_MIN = 0.03;                          // unos once días
const spanMax = () => BE.T_MAX - BE.T_MIN;
const ZOOMS = [
  { n: 'Milenios', c: 'Mil', s: 4125 }, { n: 'Siglos', c: 'Sig', s: 400 }, { n: 'Décadas', c: 'Déc', s: 40 },
  { n: 'Años', c: 'Año', s: 8 }, { n: 'Meses', c: 'Mes', s: 1.5 }, { n: 'Días', c: 'Día', s: 0.12 },
];
const EJE = 26, CARRIL = 30;
const FIL = BE.filas;

// Estado propio de la línea. Lo que se comparte va en la dirección (BE.parametros).
const L = {
  fijados: [],            // carriles fijados arriba, en orden (T-06, T-08): ids de carril o de persona
  solo: false,            // «Solo lo fijado»: no se ve ninguna otra fila
  secular: true,          // fechas seculares como nota (C-02)
  pausa: true,            // pausa en los sucesos al reproducir (T-11); solo la quita un enlace de antes, con pausa=0
  regla: null,            // [a, b] medidos con la regla (T-15)
  bucle: null,            // [a, b] que la reproducción repite (T-12)
  grande: false,          // línea alta (tecla T); en la pantalla ancha y alta es como abre
  pedida: false,          // alta pedida con la T, el botón o el menú: gana también al grafo abierto
  modoRegla: false,
  meses: null,            // «ambos», «nuestros» o «hebreos»; null: lo de siempre, ambos
  ritmo: 0,               // escalones más deprisa (o más despacio) que la velocidad de la escala
  vel: null,              // la velocidad que pide un enlace, hasta que la escala está puesta: índice de VELOCIDADES
};

const ICONOS = {
  persona: '<svg class="be-i be-i--sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.6" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M5 20c1-4 4-6 7-6s6 2 7 6" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  carta: '<svg class="be-i be-i--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h8l4 4v14H6Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9 11h6M9 15h6" stroke="currentColor" stroke-width="1.6"/></svg>',
  reloj: '<svg class="be-i be-i--sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 7v5l3 2" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  corona: '<svg class="be-i be-i--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="m4 17-1-9 5 4 4-6 4 6 5-4-1 9Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  reloj2: '<svg class="be-i be-i--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>',
  templo: '<svg class="be-i be-i--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9 12 4l9 5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>',
  calendario: '<svg class="be-i be-i--sm" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M4 10h16M9 3v4M15 3v4" stroke="currentColor" stroke-width="1.7"/></svg>',
  secular: '<svg class="be-i be-i--sm" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="6" width="16" height="12" rx="3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-dasharray="3 2.4"/></svg>',
  alfiler: '<svg class="be-i be-i--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6l-1 6 3 3H7l3-3Zm3 9v9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  info: '<svg class="be-i be-i--sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 11v5.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="7.8" r="1.2" fill="currentColor"/></svg>',
  desplegar: '<svg class="be-i be-i--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  menu: '<svg class="be-i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.8" fill="currentColor"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/><circle cx="19" cy="12" r="1.8" fill="currentColor"/></svg>',
};
function colorPotencia(p) {
  const n = norm(`${p.id} ${p.nombre}`);
  if (/egipt/.test(n)) return 'var(--emp-egipto)';
  if (/asiri/.test(n)) return 'var(--emp-asiria)';
  if (/babilon|caldea/.test(n)) return 'var(--emp-babilonia)';
  if (/medo|persa|persia/.test(n)) return 'var(--emp-persia)';
  if (/grec|macedon|seleuc|tolom/.test(n)) return 'var(--emp-grecia)';
  if (/roma/.test(n)) return 'var(--emp-roma)';
  if (/israel|juda/.test(n)) return 'var(--emp-israel)';
  return 'var(--node-periodo)';
}

// ---------------------------------------------------------------------------
// Contraste (be-64b.1): el color de cada barra se resuelve, y el texto de encima va en blanco o en tinta oscura, lo que
// lea mejor. Una barra que casi no se distingue del fondo de la línea lleva borde. Se recalcula al cambiar el tema.
// ---------------------------------------------------------------------------
const colores = new Map();
let raizColores = null;
function rgbDe(color) {
  const raiz = document.documentElement.className;
  if (raiz !== raizColores) { raizColores = raiz; colores.clear(); }
  if (colores.has(color)) return colores.get(color);
  const v = /^var\((--[\w-]+)\)$/.exec(color);
  const c = v ? getComputedStyle(document.documentElement).getPropertyValue(v[1]).trim() : color;
  let rgb = null;
  const h = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(c);
  if (h) { const s = h[1].length === 3 ? [...h[1]].map((x) => x + x).join('') : h[1]; const n = parseInt(s, 16); rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  else { const m = /rgba?\(([^)]+)\)/.exec(c); if (m) rgb = m[1].split(/[\s,/]+/).slice(0, 3).map(Number); }
  colores.set(color, rgb);
  return rgb;
}
const luz = (rgb) => { const [r, g, b] = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contraste = (a, b) => { const x = luz(a), y = luz(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const BLANCO = [255, 255, 255], TINTA = [24, 34, 28];
/** Clases del texto y de la forma de una barra de ese color: «sobre-claro» si la tinta oscura lee mejor que el blanco;
    «con-borde» si la barra y el fondo de la línea no llegan a 3:1 en alguno de los dos fondos de los carriles. */
function tonos(color) {
  const c = rgbDe(color);
  if (!c) return { texto: '', forma: '' };
  const fondos = [rgbDe('var(--surface)') || BLANCO, rgbDe('var(--surface-2)') || BLANCO];
  return { texto: contraste(c, BLANCO) >= contraste(c, TINTA) ? '' : ' sobre-claro', forma: fondos.some((f) => contraste(c, f) < 3) ? ' con-borde' : '' };
}
/** El color mezclado con negro en la fracción f: el segundo tono de las eras, para que dos vecinas no se fundan. */
function oscurecer(color, f) {
  const c = rgbDe(color);
  return c ? `rgb(${c.map((v) => Math.round(v * (1 - f))).join(', ')})` : color;
}
/** Color de la barra de un periodo según su carril. */
function colorPeriodo(c, p) {
  if (c.clase === 'potencia') return colorPotencia(p);
  if (c.clase === 'era') return c.ps.indexOf(p) % 2 ? oscurecer('var(--node-periodo)', 0.22) : 'var(--node-periodo)';
  const k = c.id.replace(/-.*/, '');
  return { reyes: 'var(--emp-persia)', sacerdotes: 'var(--tier1)', gobernadores: 'var(--node-periodo)' }[k] || 'var(--emp-roma)';
}

let anchoLinea = 800, altoFilas = 0, cabAlto = EJE;
const xDe = (t) => ((t - E.vista[0]) / span()) * anchoLinea;
const tDe = (x) => E.vista[0] + (x / anchoLinea) * span();
const anchoTexto = (s, px = 10.5) => s.length * px * 0.6 + 4;
const visible = (tr) => tr && tr[1] > E.vista[0] && tr[0] < E.vista[1];
function nivelFuentes(ids) { return Math.min(...(ids || []).map((id) => BE.D.fuentes[id]?.nivel || 2)); }
function dim(clave) {
  const r = E.resaltado;
  if (!r) return '';
  return r.claves.has(clave) ? ' resaltado' : ' atenuado';
}

/** Una marca unida se resalta si algo suyo tiene que ver con lo elegido. */
const dimUnida = (it) => (!E.resaltado ? '' : it.members.some((m) => E.resaltado.claves.has(m.sel)) ? ' resaltado' : ' atenuado');

// ---------------------------------------------------------------------------
// Marcas: lo que dibuja cada carril, sacado de los datos una vez por carga. Cada una es un momento (un punto con la
// línea de las fechas entre las que pudo ser) o un tramo (una barra). linea-filas.js las reparte en filas.
// ---------------------------------------------------------------------------
const periodosDe = (tipo) => (BE.D.periodos || []).filter((p) => p.tipo === tipo);
const TIPO_PERIODO = { era: 'Era', potencia: 'Potencia mundial', rey: 'Rey', emperador: 'Emperador', gobernador: 'Gobernador', 'sumo-sacerdote': 'Sumo sacerdote' };
/** Un momento: un punto en medio de la ventana en que lo sitúa el sitio, con la línea de las fechas entre las que pudo
    ser (esa ventana y lo que dice su fecha). */
function momentoMarca(o, win, dicho) {
  const w0 = Math.min(win[0], dicho ? dicho[0] : win[0]), w1 = Math.max(win[1], dicho ? dicho[1] : win[1]);
  return { group: 0, ...o, shape: 'moment', start: win[0], end: win[1], anchor: (win[0] + win[1]) / 2, w0, w1 };
}
/** Un tramo: una barra de su principio a su fin, de un día como mínimo. */
function tramoMarca(o, tr) {
  return { group: 0, ...o, shape: 'span', start: tr[0], end: Math.max(tr[1], tr[0] + BE.DIA) };
}
/** Extremo sin fecha: «end» o «start». Ese lado se difumina en vez de acabar en seco. */
function extremoAbierto(f, tr) {
  if (tr?.abierto === 'd') return 'end';
  if (tr?.abierto === 'i') return 'start';
  if (f && f.desde != null && f.hasta == null) return 'end';
  if (f && f.hasta != null && f.desde == null) return 'start';
  return null;
}
const textoFechaDe = (f) => (f ? f.texto || fechaCorta(f) : '');
function marcasSucesos() {
  const out = [];
  for (const e of BE.D.eventos || []) {
    const win = BE.ventanaEvento(e);
    if (!win) continue;
    out.push(momentoMarca({ id: `evento:${e.id}`, sel: `evento:${e.id}`, name: e.titulo, cert: FIL.certainty(e.fecha), tipo: 'Suceso', fechaTipo: e.fecha?.tipo,
      fecha: textoFechaDe(e.fecha), color: 'var(--gold)', passages: e.pasajes || [] }, win, BE.ventanaFecha(e.fecha) || tramo(e.fecha)));
  }
  FIL.storyOrder(out);   // los del mismo día, en el orden del relato
  return out;
}
function marcasCartas() {
  return BE.cartasOrdenadas().map((c) => {
    const win = BE.ventanaCarta(c);
    return win && momentoMarca({ id: `carta:${c.id}`, sel: `carta:${c.id}`, name: c.libro, cert: FIL.certainty(c.fecha), tipo: 'Carta', fechaTipo: c.fecha?.tipo,
      fecha: textoFechaDe(c.fecha), color: 'var(--tier2)' }, win, BE.ventanaFecha(c.fecha) || tramo(c.fecha));
  }).filter(Boolean);
}
/** Una parada de un viaje o una estancia de una persona: tramo si dura, momento si no. La que sale del orden del relato
    es un cálculo, salvo que ya sea dudosa. */
function marcaEstancia(s, color, group, tipo) {
  const f = s.fecha || s.p?.fecha || null;
  let cert = FIL.certainty(f || {});
  if (s.narrativa && cert !== 'uncertain') cert = 'computed';
  const o = { id: `${s.sel}#${s.key}`, sel: s.sel, name: s.lugar.nombre, titulo: s.titulo && s.titulo !== s.lugar.nombre ? s.titulo : '',
    place: s.lugar.id || s.lugar.nombre, within: group === 1 ? s.viaje?.id : '',
    cert, tipo, fecha: f ? textoFechaDe(f) : '', fechaTipo: f?.tipo === 'derivada' ? 'derivada' : s.narrativa ? 'narrativa' : f?.tipo, color, group };
  return s.b > s.a ? tramoMarca(o, [s.a, s.b]) : momentoMarca(o, [s.a, s.b]);
}
/** Los viajes de una persona (T-06): un tramo por viaje y, en filas propias debajo, sus paradas. P son sus paradas en
    orden. Pablo lleva un color por viaje y cualquier otro viajero el suyo, el mismo que en el mapa. Un viaje que se
    repetía cada año (`repeats: yearly`) lo dice tras su nombre. */
function marcasViajes(P, colorDe) {
  const out = [];
  for (const v of BE.D.viajes) {
    const ps = P.filter((x) => x.viaje === v);
    if (!ps.length) continue;
    const color = colorDe(v);
    out.push(tramoMarca({ id: `viaje:${v.id}`, sel: `viaje:${v.id}`, name: v.nombre, cert: FIL.certainty(v.fecha), tipo: 'Viaje',
      fecha: textoFechaDe(v.fecha), color, repite: v.repeats === 'yearly' }, [Math.min(...ps.map((s) => s.a)), Math.max(...ps.map((s) => s.b))]));
    for (const s of ps) out.push(marcaEstancia(s, color, 1, s.p?.pass_by ? BE.t('timeline.passBy', 'De paso en un viaje') : 'Parada de un viaje'));
  }
  return out;
}
/** «Viajes de Pablo»: solo los suyos. Los de los demás van en el carril de cada persona, con la misma forma. */
const marcasPablo = () => marcasViajes(BE.P, (v) => BE.colorViaje(v.id));
/** Un cambio de potencia con día conocido (la caída de Babilonia, el 16 de tisri) acaba una barra y empieza la otra ese
    día, no en enero o en diciembre: es el suceso de un día, de ese año, que está en los `sucesos` de las dos. */
function tramoConDia(p, tr) {
  if (p.tipo !== 'potencia') return tr;
  const dia = (anio, vecina) => {
    if (anio == null || !vecina) return null;
    const e = BE.D.eventos.find((x) => x.fecha?.precision === 'día' && x.fecha.desde === anio && (p.sucesos || []).includes(x.id) && (vecina.sucesos || []).includes(x.id));
    return e ? BE.momentoEvento(e) : null;
  };
  const otra = (si) => BE.D.periodos.find((x) => x !== p && x.tipo === 'potencia' && si(x.fecha || {}));
  const a = dia(p.fecha?.desde, otra((f) => f.hasta === p.fecha?.desde)), b = dia(p.fecha?.hasta, otra((f) => f.desde === p.fecha?.hasta));
  return a == null && b == null ? tr : Object.assign([a ?? tr[0], b ?? tr[1]], { abierto: tr.abierto });
}
function marcasPeriodos(c) {
  return c.ps.map((p) => {
    const base = BE.tramoPeriodo(p), tr = base && tramoConDia(p, base);
    if (!tr) return null;
    return tramoMarca({ id: `periodo:${p.id}`, sel: `periodo:${p.id}`, name: p.nombre, cert: FIL.certainty(p.fecha, tr.abierto),
      openEnd: extremoAbierto(p.fecha, tr), tipo: TIPO_PERIODO[p.tipo] || 'Periodo', fechaTipo: p.fecha?.tipo, fecha: textoFechaDe(p.fecha), color: () => colorPeriodo(c, p) }, tr);
  }).filter(Boolean);
}
/** Fechas seculares como nota (C-02, C-04): contorno de trazos; no mueven el cursor. */
function marcasSecular(c) {
  const out = [];
  for (const o of c.conAlt) (o.alternativas || []).forEach((alt, i) => {
    const tr = tramo(alt.fecha);
    if (!tr) return;
    const tipo = BE.D.eventos.includes(o) ? 'evento' : (BE.D.periodos.includes(o) ? 'periodo' : 'persona');
    out.push(tramoMarca({ id: `${tipo}:${o.id}#secular${i}`, sel: `${tipo}:${o.id}`, name: o.titulo || o.nombre, cert: 'exact',
      tipo: 'Fecha secular, solo como nota', fecha: textoFechaDe(alt.fecha), color: 'var(--secular)', secular: true, sinCursor: true }, tr));
  });
  return out;
}

// ---------------------------------------------------------------------------
// Carriles: cuáles hay y en qué orden
// ---------------------------------------------------------------------------
let cacheCat = null;
/** Catálogo de carriles posibles con estos datos. Se calcula una vez por carga de datos. El orden de arriba abajo es el
    de `orden`: los que más crecen (Pablo, Cartas, Sucesos) van los últimos, así su crecimiento no empuja a nadie. */
function catalogo() {
  if (cacheCat && cacheCat.D === BE.D) return cacheCat.lista;
  const D = BE.D;
  const lista = [];
  const lanePeriodos = (id, nombre, icono, ps, orden, extra = {}) => {
    if (!ps.length) return;
    const c = { id, nombre, icono, tipo: 'periodos', ps, orden, n2: ps.every((p) => nivelFuentes(p.fuentes) > 1), ...extra };
    c.marcas = () => marcasPeriodos(c);
    lista.push(c);
  };
  if (D.calendario?.meses?.length) lista.push({ id: 'meses', nombre: 'Meses', icono: 'calendario', tipo: 'meses', filas: 1, orden: 0, hay: () => span() < 2.5,
    medir: medirMeses, ayuda: 'Nuestros meses y los meses hebreos, alineados. Las equivalencias son aproximadas.' });
  lanePeriodos('eras', 'Eras', 'reloj2', periodosDe('era'), 1, { clase: 'era' });
  lanePeriodos('imperios', 'Imperio (Dn\u00a02)', 'corona', periodosDe('potencia'), 2, { clase: 'potencia' });
  lista.push({ id: 'pablo', nombre: 'Viajes de Pablo', icono: 'persona', tipo: 'pablo', orden: 20, clases: ['carril-viajes'], marcas: marcasPablo });
  if (D.cartas.length) lista.push({ id: 'cartas', nombre: 'Cartas', icono: 'carta', tipo: 'cartas', orden: 21, marcas: marcasCartas });
  lista.push({ id: 'sucesos', nombre: 'Sucesos', icono: 'reloj', tipo: 'sucesos', orden: 22, marcas: marcasSucesos });
  lanePeriodos('emperadores', 'Emperadores', 'corona', periodosDe('emperador'), 3);
  for (const { k, nombre, ps } of reinos()) lanePeriodos(k ? `reyes-${k}` : 'reyes', nombre, 'corona', ps, 4);
  lanePeriodos('gobernadores', 'Gobernadores', 'corona', periodosDe('gobernador'), 5);
  lanePeriodos('sacerdotes', 'Sumos sacerdotes', 'templo', periodosDe('sumo-sacerdote'), 6);
  const conAlt = [...(D.eventos || []), ...(D.periodos || []), ...Object.values(D.personas || {})].filter((o) => o.alternativas?.length);
  if (conAlt.length) {
    const c = { id: 'secular', nombre: 'Secular · nota', icono: 'secular', tipo: 'secular', orden: 7, conAlt,
      ayuda: 'Fechas de la cronología secular cuando difiere. Solo como nota: no mueven el cursor.' };
    c.marcas = () => marcasSecular(c);
    lista.push(c);
  }
  cacheCat = { D, lista };
  return lista;
}
/** Reyes por reino. Los datos no dicen el reino, pero sí las capitales: dos reinados que comparten un lugar son del
    mismo reino (Omrí une Tirsá y Samaria; David, Hebrón y Jerusalén). Un grupo de un solo reinado se une al que empieza
    cuando él acaba (Saúl, en Guibeá, con David). El carril se nombra por su lugar más repetido y, si otro se repite
    tres veces o más, por los dos: «Reyes · Samaria y Tirsá». */
function reinos() {
  const reyes = periodosDe('rey');
  const padre = reyes.map((_, i) => i);
  const raiz = (i) => (padre[i] === i ? i : (padre[i] = raiz(padre[i])));
  const porLugar = new Map();
  reyes.forEach((p, i) => (p.lugares || []).forEach((l) => { if (porLugar.has(l)) padre[raiz(i)] = raiz(porLugar.get(l)); else porLugar.set(l, i); }));
  const grupos = new Map();
  reyes.forEach((p, i) => { const r = raiz(i); if (!grupos.has(r)) grupos.set(r, []); grupos.get(r).push(p); });
  const lista = [...grupos.values()];
  for (const g of lista.filter((x) => x.length === 1)) {
    const tr = tramo(g[0].fecha);
    const otro = tr && lista.find((x) => x !== g && x.length > 1 && x.some((p) => { const t2 = tramo(p.fecha); return t2 && Math.abs(t2[0] - (tr[1] - 1)) <= 1; }));
    if (otro) { otro.push(g[0]); g.length = 0; }
  }
  return lista.filter((g) => g.length).map((ps) => {
    // El nombre es el lugar que más reyes comparten; a igualdad, el que va antes en sus lugares (el primero es la sede):
    // Agripa I y II comparten Iturea, Traconítide y Abilene, y su carril es el de Iturea, no el de Abilene por el alfabeto.
    const cuenta = new Map(), puesto = new Map();
    for (const p of ps) [...new Set(p.lugares || [])].forEach((l, i) => { cuenta.set(l, (cuenta.get(l) || 0) + 1); puesto.set(l, (puesto.get(l) || 0) + i); });
    const medio = (l) => puesto.get(l) / cuenta.get(l);
    const orden = [...cuenta.entries()].filter(([l]) => BE.L[l]).sort((a, b) => b[1] - a[1] || medio(a[0]) - medio(b[0]) || a[0].localeCompare(b[0]));
    const k = orden[0]?.[0] || '';
    const nombres = orden.slice(0, 2).filter(([, n], i) => i === 0 || n >= 3).map(([l]) => BE.L[l].nombre);
    // Y de quién son: Judá o Israel, si casi todos reinaron ahí («Reinado de Asá en Judá»); en Jerusalén reinaron también
    // David y Agripa I. Sin ningún lugar (Tibní), su nombre.
    const de = (r) => ps.filter((p) => p.nombre.endsWith(` en ${r}`)).length * 2 > ps.length;
    const reino = ['Judá', 'Israel'].find(de), solo = ps.length === 1 && ps[0].nombre.match(/^Reinado de (.+?) (?:en|sobre) /)?.[1];
    const que = nombres.length ? ` · ${nombres.join(' y ')}` : solo ? ` · ${solo}` : '';
    return { k, nombre: `Reyes${que}${reino ? ` (${reino})` : ''}`, ps };
  });
}
const cachePersona = new Map();
/** Carril de una persona (T-06): sus estancias con lugar, nombradas por el lugar. Si viaja, primero sus viajes como en
    «Viajes de Pablo» (un tramo por viaje y sus paradas debajo) y después, en filas propias, los sucesos y los sitios
    donde vivió. Su actividad y los caminos entre estancias van de adorno en una franja fina arriba del carril, nunca en
    las filas. */
function carrilPersona(id) {
  if (id === 'pablo') return catalogo().find((c) => c.id === 'pablo');
  const p = BE.PERS[id];
  if (!p) return null;
  const guardado = cachePersona.get(id);
  if (guardado && guardado.D === BE.D) return guardado.c;
  const est = BE.estancias(id);
  const act = p.fecha ? tramo(p.fecha) : null;
  const enViaje = est.filter((s) => s.origen === 'viaje');
  const marcas = () => {
    const color = BE.colorPersona(id), resto = est.filter((s) => s.origen !== 'viaje');
    return [...marcasViajes(enViaje, () => color), ...resto.map((s) => marcaEstancia(s, color, enViaje.length ? 2 : 0, BE.passesBy(s) ? BE.t('timeline.passBy', 'De paso en un viaje') : 'Estancia'))];
  };
  const c = !est.length && !act ? null : { id, nombre: p.nombre, icono: 'persona', tipo: 'persona', persona: id, orden: 19, est, act, marcas };
  cachePersona.set(id, { D: BE.D, c });
  return c;
}
const carrilPorId = (id) => catalogo().find((c) => c.id === id) || carrilPersona(id);
/** Personas que pueden tener carril: con estancias o con fecha de actividad. */
function personasConCarril() {
  const ids = new Set(BE.personasConEstancias());
  for (const p of Object.values(BE.PERS)) if (p.fecha && tramo(p.fecha)) ids.add(p.id);
  return [...ids].map((id) => BE.PERS[id]).filter(Boolean).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}
/** Lo que distingue a una persona de otra con su mismo nombre («Hijo del sacerdote Hilquías»), o vacío si es la única. Sale
    de la ficha, que llega con el detalle: si falta, se pide y `alLlegar` lo pinta otra vez. */
let homonimos = null;
function cualEs(p, alLlegar) {
  if (homonimos?.D !== BE.D) {
    const n = new Map();
    for (const x of Object.values(BE.PERS)) n.set(x.nombre, (n.get(x.nombre) || 0) + 1);
    homonimos = { D: BE.D, n };
  }
  if (homonimos.n.get(p.nombre) < 2 || !BE.chunks.ready(alLlegar)) return '';
  return mayus(BE.distinguishingLine({ tipo: 'persona', id: p.id })) || p.fecha?.texto || '';
}
/** «Añadir persona»: por nombre y, entre los que se llaman igual, primero quien más sucesos tiene. */
function opcionesPersona(personas) {
  const n = new Map(personas.map((p) => [p.id, BE.eventsForPerson(p.id).length]));
  const alLlegar = () => { if (menuAbierto()) abrirMenu(menuAbierto()); };
  return [...personas].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es') || n.get(b.id) - n.get(a.id))
    .map((p) => { const cual = cualEs(p, alLlegar); return `<option value="${esc(p.id)}">${esc(p.nombre)}${cual ? ` · ${esc(cual)}` : ''}</option>`; }).join('');
}
/** ¿Se ven solo las filas fijadas? Lo decide elegirCarriles: si no hay ninguna que enseñar, se ven todas. */
let soloFijadas = false;
/** Carriles de la línea, en su orden: los fijados arriba en el orden en que se fijaron; después los meses (solo a
    escala de meses y días) y el resto del catálogo. La persona elegida tiene su carril justo antes de «Viajes de
    Pablo». Sin tope ni prioridades: cada carril con algo en la vista enseña todas sus filas, y uno sin nada no ocupa
    sitio. */
let carrilesVista = [];
/** De quién es el carril que trajo la selección. Elegir a una persona lo trae; elegir después una marca de ese mismo
    carril (un viaje, una parada, un suceso) no lo quita, así que la marca pulsada no desaparece bajo el dedo. */
let personaSel = null;
function personaDelCarril() {
  if (E.sel?.tipo === 'persona') personaSel = E.sel.id;
  else if (personaSel) {
    const selT = BE.selTexto(E.sel), c = carrilPersona(personaSel);
    if (!selT || !c || !marcasDe(c).items.some((it) => it.sel === selT)) personaSel = null;
  }
  return personaSel;
}
function elegirCarriles() {
  const fijos = L.fijados.map(carrilPorId).filter((c) => c && (c.tipo !== 'secular' || L.secular));
  const ids = new Set(fijos.map((c) => c.id));
  const resto = [];
  const quien = personaDelCarril();
  soloFijadas = L.solo && !!fijos.length;
  if (quien && !ids.has(quien) && !soloFijadas) {
    const c = carrilPersona(quien);
    if (c && c.id !== 'pablo') {
      // Si es profeta o rey bíblico, su carril va junto a los dos de reyes para ver los tres a la vez cuando caben.
      c.orden = E.sel?.tipo === 'persona' && E.sel.id === quien && esProfetaOReyBiblico(E.sel) ? 4.5 : 19;
      resto.push(c);
    }
  }
  for (const c of soloFijadas ? [] : catalogo()) {
    if (ids.has(c.id) || (c.tipo === 'meses' && !c.hay()) || (c.tipo === 'secular' && !L.secular)) continue;
    resto.push(c);
  }
  resto.sort((a, b) => a.orden - b.orden);
  carrilesVista = [...fijos, ...resto];
  for (const c of carrilesVista) c.medir?.();
  return carrilesVista;
}
/** Las marcas de un carril, hechas una vez: { id, items, packKey, medida }. */
function marcasDe(c) {
  if (!c.lane) c.lane = { id: c.id, items: c.marcas ? c.marcas() : [], packKey: null, medida: null, join: c.tipo === 'persona' };
  return c.lane;
}
function rotuloHtml(c) {
  const fijo = L.fijados.includes(c.id);
  const n2 = c.n2 ? BE.marcaNivel(2) : '';
  const pin = `<button type="button" class="carril-pin${fijo ? ' on' : ''}" data-fijar="${esc(c.id)}" aria-pressed="${fijo}" aria-label="${fijo ? 'Soltar' : 'Fijar'} la fila ${esc(c.nombre)}" title="${fijo ? 'Soltar esta fila' : 'Fijar esta fila arriba'}">${ICONOS.alfiler}</button>`;
  const nombres = c.nombres || [c.nombre];
  const cual = c.persona ? cualEs(BE.PERS[c.persona], () => { claveEtiquetas = ''; sucio.linea = true; programar(); }) : '';
  return nombres.map((nm, i) => {
    const ayuda = c.ayudas?.[i] || c.ayuda;
    const icono = c.iconos ? (ICONOS[c.iconos[i]] || '') : (ICONOS[c.icono] || '');
    const clase = c.clases?.[i] ? ` ${c.clases[i]}` : '';
    const mas = c.tipo === 'meses' && i === Math.max(0, (c.tiposFila || []).indexOf('hebreos')) ? enlaceCalendario('carril-ayuda', '?', '¿Qué meses son estos?') : '';
    const texto = c.cortos?.[i] ? `<span class="nombre-largo">${esc(nm)}</span><span class="nombre-corto" aria-hidden="true">${esc(c.cortos[i])}</span>` : esc(nm);
    const una = /\s/.test(nm.trim()) ? '' : ' una-palabra';   // solo un nombre de una palabra se parte con guion (linea.css)
    return `<div class="be-lane-label${c.persona ? ' carril-persona' : ''}${clase}${una}"${ayuda ? ` title="${esc(ayuda)}"` : ''}>${icono}${c.persona ? `<button type="button" class="carril-nombre enlace-titulo" data-sel="persona:${esc(c.persona)}">${esc(nm)}${cual ? `<small>${esc(cual)}</small>` : ''}</button><span class="edad" data-edad="${esc(c.persona)}"></span>` : `<span>${texto}</span>`}${mas}${i === 0 ? `${n2}${pin}` : ''}</div>`;
  }).join('');
}
/** Un elemento por carril: su nombre a la izquierda y su franja, donde van las marcas. Se conservan entre pintados, así
    que una marca que tiene el foco del teclado lo sigue teniendo. */
const carrilEls = new Map();
let claveEtiquetas = '';
function pintarCarriles() {
  const clave = `${soloFijadas}|` + carrilesVista.map((c) => `${c.id}:${L.fijados.includes(c.id)}:${(c.nombres || []).join('/')}`).join('|');
  if (clave === claveEtiquetas) return;
  claveEtiquetas = clave;
  claveNombres = '';   // también con los mismos carriles: el nombre de una persona gana su segunda línea cuando llega el detalle
  const filas = $('#linea-filas');
  // «Filas» abre el menú de los carriles, que quien usa el sitio ve como filas: se dibuja como un botón, con su flecha,
  // para que se vea que se pulsa.
  if (!$('#carriles .carriles-boton')) $('#carriles').insertAdjacentHTML('afterbegin', `<button type="button" class="carriles-boton" data-linea="carriles" aria-haspopup="dialog" aria-expanded="false" aria-label="Filas: fijar arriba" title="Fijar filas arriba, también las de una persona"><span></span>${ICONOS.desplegar}</button>`);
  const boton = $('#carriles .carriles-boton');
  boton.classList.toggle('solo', soloFijadas);
  boton.firstElementChild.textContent = soloFijadas ? tr('Fijadas') : 'Filas';
  boton.setAttribute('aria-label', soloFijadas ? tr('Fijadas: solo se ven las filas fijadas. Cambiar las filas') : 'Filas: fijar arriba');
  $('#linea-todas').hidden = !soloFijadas;
  // El foco no se pierde al volver a pintar los nombres o al cambiar de sitio una fila: un alfiler pulsado con el teclado
  // se puede volver a pulsar sin moverse.
  const foco = filas.contains(document.activeElement) ? document.activeElement : null;
  const mismo = foco && ['data-fijar', 'data-sel'].map((a) => (foco.closest('.carril-rotulo') && foco.hasAttribute(a) ? `.carril-rotulo [${a}="${CSS.escape(foco.getAttribute(a))}"]` : '')).find(Boolean);
  const conTeclado = !!foco?.matches(':focus-visible');
  const vivos = new Set();
  for (const c of carrilesVista) {
    let x = carrilEls.get(c.id);
    if (x && x.c !== c) { x.el.remove(); carrilEls.delete(c.id); x = null; }   // otra carga de datos: marcas nuevas
    if (!x) {
      const el = document.createElement('div');
      el.className = `carril carril--${c.tipo}`;
      el.dataset.carril = c.id;
      el.innerHTML = `<div class="carril-rotulo"></div><div class="carril-pista">${c.tipo === 'meses' ? '<svg class="meses-svg" role="group" aria-label="Meses y fiestas"></svg>' : ''}</div>`;
      x = { c, el, rotulo: el.firstElementChild, pista: el.lastElementChild, shown: new Set() };
      carrilEls.set(c.id, x);
    }
    x.rotulo.innerHTML = rotuloHtml(c);
    filas.insertBefore(x.el, $('#linea-medida'));   // en su orden, antes de la medida de la letra
    vivos.add(c.id);
  }
  for (const [id, x] of carrilEls) if (!vivos.has(id)) x.el.remove();
  if (foco && document.activeElement !== foco) {
    const otra = foco.isConnected ? foco : mismo && filas.querySelector(mismo);
    otra?.focus({ preventScroll: true });
    if (otra?.dataset.fijar && conTeclado) filaConFoco = otra.dataset.fijar;   // y su fila se ve (pintarFilas)
  }
}
let filaConFoco = null;

// ---------------------------------------------------------------------------
// Dibujo de la línea: la regla arriba (fija al bajar por los carriles), los carriles con sus marcas y, detrás de ellas,
// un fondo con la línea del cursor, las noches, la regla, el bucle y las bandas «juntos».
// ---------------------------------------------------------------------------
/** Geometría de las marcas. La fila crece con la letra («Letra grande»); con el dedo, filas y dianas de 44 px. */
const G = { row: 22, dotR: 5, pad: 6, fade: 14, fadeOpen: 36, gap: 10, maxLabel: 0, coarse: false };
let claveLetra = '', medida = null, lienzo = null, esperaLetra = null;
const tactil = () => matchMedia('(pointer: coarse)').matches;
/** Lee la letra de verdad de los nombres (la de .m-nombre, con los --fs-* del tema) y prepara cómo medirlos. Solo cambia
    con la letra, el modo táctil o la carga de las fuentes: entonces los nombres se vuelven a medir y las filas a repartir. */
function prepararLetra() {
  const probe = $('#linea-medida');
  const cs = getComputedStyle(probe), ci = getComputedStyle(probe.firstElementChild);
  const fuente = (s) => `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
  const fName = fuente(cs), fTag = fuente(ci), coarse = tactil();
  // Solo cuenta la letra de las marcas: que cargue otra (la de la ficha) no puede repartir de nuevo las filas.
  const lista = !document.fonts || (document.fonts.check(fName) && document.fonts.check(fTag));
  if (!lista && !esperaLetra) {
    esperaLetra = Promise.all([document.fonts.load(fName), document.fonts.load(fTag)]).catch(() => null)
      .then(() => { esperaLetra = null; sucio.linea = true; programar(); });
  }
  // Con el dedo, un nombre de varias líneas no pasa de la mitad de la pista menos su punto: así cabe entero a un lado
  // del punto, esté donde esté, y nunca lo tapa.
  const maxLabel = coarse ? Math.max(100, Math.floor((anchoLinea - 24) / 2) - 8) : 0;
  const clave = `${fName}|${fTag}|${coarse}|${lista}|${maxLabel}`;
  if (clave === claveLetra) return;
  claveLetra = clave;
  const fs = parseFloat(cs.fontSize) || 12.5;
  // Con el dedo un nombre va en tres líneas como mucho (interlínea 1,12 en linea.css): la fila las cabe con cualquier letra.
  Object.assign(G, { coarse, row: coarse ? Math.max(44, Math.ceil(3 * 1.12 * fs) + 2) : Math.max(22, Math.ceil(fs * 1.75)), dotR: coarse ? 6 : 5, maxLabel });
  lienzo = lienzo || document.createElement('canvas').getContext('2d');
  lienzo.font = fName;
  const space = lienzo.measureText(' ').width;
  medida = {
    space,
    name: (s) => { lienzo.font = fName; return lienzo.measureText(s).width; },
    tag: (s) => { lienzo.font = fTag; return lienzo.measureText(s).width; },
  };
  for (const c of carrilesVista) if (c.lane) c.lane.medida = null;
}
const altoRotulo = () => (G.coarse ? 44 : 26);
const decorDe = (c) => (c.tipo === 'persona' ? 8 : 2);   // la franja de adorno de una persona, arriba de sus filas

/** Mientras se arrastra la franja, las filas se congelan: ninguna marca cambia de fila y ningún carril encoge. */
let hold = null;
/** El ancho de la ventana, guardado en cada «resize»: leer innerWidth al pintar obliga al navegador a recolocar la página,
    y al reproducir se pinta en cada fotograma. */
let anchoVentana = innerWidth;
addEventListener('resize', () => { anchoVentana = innerWidth; });
let tDescanso = 0;       // la fecha de esa parada
let enParada = false;   // parada en un suceso que sigue sola (vigilarReproduccion): las filas siguen congeladas
let carrilesAntes = [];   // cada carril que se veía en el último reparto, con su arriba y su alto (pintarFilas)
let pintadoSpan = 0;   // la escala del último reparto de filas (pintarFilas)
// Segundos de reproducción desde la última parada (o desde que se pulsó reproducir), y los sucesos que el cursor pasó
// sin parar a escala gruesa: siguen marcados en la línea hasta que pasa el siguiente tras una parada (FIL.playStop).
let desdeParada = 0, deDiana = false;
const pasados = new Set();
let desdeFranja = false, ultimaSel = '', lastClicked = null, carrilPorVer = null;   // la marca pulsada la última vez (FIL.nextSel)
// Lo elegido, o la parada de un recorrido, hasta que se midan los nombres de las filas de encima y llegue la vista
// (filaHasta): mientras, su fila se vuelve a traer. Quien recorre las filas a mano manda.
let filaPorVer = '', filaHasta = 0;
const LLEGADA_MS = 1000;
/** La persona de un carril: el de los viajes de Pablo no lleva `persona`, solo su id. */
const personaDeCarril = (c) => c.persona || (c.tipo === 'pablo' ? 'pablo' : null);
// Each SVG layer owns its children. Keep the cursor, ticks and grid alive
// when only their origin moves, even if the density or an overlay changes.
function updateLayer(layer, html) {
  if (layer._html === html) return;
  layer.innerHTML = html;
  layer._html = html;
}

function pintarLineaFija() {
  const svg = $('#linea-svg');
  const pista = $('#pista'), cuerpo = $('#linea-cuerpo'), plegado = plegada();
  // El ancho del botón de la fecha sale de los años a la vista, no de la fecha: al arrastrar, los puntos no se mueven.
  if (plegado) for (const b of document.querySelectorAll('.linea-fecha')) b.classList.toggle('linea-fecha--ancha', span() < 4 || E.vista[0] < 1);
  anchoLinea = pista.clientWidth || 800;
  cabAlto = pista.offsetHeight || EJE;
  // Todo lo que el pintado necesita medir del panel se lee aquí, antes de escribir nada: leerlo después de poner los
  // altos de los carriles obligaría al navegador a recolocar la página otra vez.
  const med = plegado ? null : medidasPanel(cuerpo);
  const focoAntes = document.activeElement?.closest?.('#linea-filas .m') || null;
  const s = span(), pxAnio = anchoLinea / s;
  svg.setAttribute('width', anchoLinea); svg.setAttribute('height', cabAlto);
  svg.setAttribute('viewBox', `0 0 ${anchoLinea} ${cabAlto}`);
  if (!plegado) {
    prepararLetra();
    elegirCarriles();
    pintarCarriles();
  }
  const V = BE.viajeActual(BE.dondeEsta(E.t));
  rejilla = [];
  if (!svg.firstElementChild) svg.innerHTML = defsRegla() + '<g class="eje"></g><g class="overlays"></g><g id="linea-cursor"></g>';
  const ticks = svg.querySelector('.eje');
  updateLayer(ticks, marcasEje(pxAnio));
  ticks.setAttribute('transform', axisTransform);
  // Plegada no hay filas que repartir ni que pintar: la regla y, con el cursor, sus puntos (pintarPuntos).
  if (plegado) {
    updateLayer(svg.querySelector('.overlays'), '');
    esconderAniosCortados(ticks);
    sucio.cursor = true;
    pintarVelocidad();
    pintarLineaFija.claveV = V?.id;
    return;
  }
  const bottom = Math.max(EJE, cabAlto);
  updateLayer(svg.querySelector('.overlays'), `<line x1="0" x2="${anchoLinea}" y1="${bottom}" y2="${bottom}" class="linea-eje"/>` +
    selEnRegla() + reglaEnRegla() + bucleEnRegla() + pintarMarcadores());
  pintarFilas(V, med);
  // La marca con el foco cuyo carril se quitó o se escondió (una persona soltada con Esc): el foco no cae a la página,
  // pasa a la parada del tabulador de la franja.
  if (focoAntes && (!focoAntes.isConnected || focoAntes.closest('[hidden]'))) $('#linea-filas .m[tabindex="0"]')?.focus({ preventScroll: true });
  sucio.cursor = true;
  pintarVelocidad();
  // Entre dos escalas, la más cercana: siempre hay una marcada.
  const zon = String(ZOOMS.reduce((a, z) => (Math.abs(Math.log(s / z.s)) < Math.abs(Math.log(s / a.s)) ? z : a)).s);
  document.querySelectorAll('[data-zoom]').forEach((b) => {
    const on = b.dataset.zoom === zon;
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
  });
  const zsel = $('#zoom-select');
  if (zsel && zsel.value !== zon) zsel.value = zon;
  pintarSelectorMeses();
  ajustarBarra();
  pintarLineaFija.claveV = V?.id;
}
/** Un año que el borde de la línea plegada corta por la mitad no se escribe. El ancho se calcula, sin medir la página: esto
    corre en cada fotograma al reproducir. */
function esconderAniosCortados(ticks) {
  const x0 = parseFloat(axisTransform.slice(10)) || 0, fs = fsAxis();
  for (const e of ticks.querySelectorAll('.tick-texto')) {
    const x = x0 + +e.getAttribute('x');
    e.style.visibility = x < 0 || x + e.textContent.length * fs * 0.56 > anchoLinea ? 'hidden' : '';
  }
}
function defsRegla() {
  return '<defs><pattern id="p-rayas" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(135)"><rect width="3" height="8" fill="rgba(122,92,142,.13)"/></pattern></defs>';
}
const DEFS_MESES = '<defs><pattern id="p-hebreo" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="1.4" height="6" fill="rgba(74,65,54,.16)"/></pattern></defs>';

/** Todas las filas: reparte cada carril (linea-filas.js), da a cada uno su alto, pinta el fondo y pone en la página las
    marcas cercanas a lo que se ve. Un carril sin nada en la vista no ocupa sitio y se nombra en la línea del final. */
/** Lo que se mide del panel para colocar las marcas y el botón de la marca elegida. */
function medidasPanel(cuerpo = $('#linea-cuerpo')) {
  return { vh: cuerpo.clientHeight, top: cuerpo.scrollTop, cab: cuerpo.offsetTop, wCar: $('#carriles').offsetWidth, hLinea: $('#linea').clientHeight };
}
/** Alto del nombre de cada carril, que puede ir en varias líneas: el carril mide al menos eso, así que ningún nombre
    se sale por abajo. Se lee del DOM solo cuando se escriben los nombres (pintarCarriles), llega la letra (BE.conLetra: su
    clave es la misma con la letra del sistema) o cambia el ancho, y antes de escribir nada. Un
    carril escondido no se puede medir: se mide en el pintado siguiente, que se pide. */
let claveNombres = '';
const altosNombre = new Map();
function medirNombres() {
  const clave = `${claveLetra}|${anchoVentana}`;
  if (clave !== claveNombres) { claveNombres = clave; altosNombre.clear(); }
  let faltan = false;
  for (const c of carrilesVista) {
    if (altosNombre.has(c.id) || c.nombres) continue;
    const x = carrilEls.get(c.id);
    if (!x || x.el.hidden) { faltan = true; continue; }
    altosNombre.set(c.id, x.rotulo.firstElementChild?.offsetHeight || 0);
  }
  return faltan;
}
/** Los meses, fijos bajo la regla: a esa escala son lo que dice en qué mes se está, y al bajar por los carriles se iban.
    Solo si son el primer carril y quedan 100 px o más para lo demás. `mesesFijos`: cuánto tapan, en px. */
let mesesFijos = 0;
function fijarMeses(vh) {
  const c = carrilesVista.find((k) => k.tipo === 'meses'), x = c && carrilEls.get(c.id);
  mesesFijos = x && c === carrilesVista.find((k) => k.alto) && vh - cabAlto - c.alto >= 100 ? c.alto : 0;
  if (x) {
    x.el.classList.toggle('meses-fijos', !!mesesFijos);
    x.el.style.top = mesesFijos ? `${cabAlto}px` : '';
    // La línea del cursor del fondo queda detrás de ellos: aquí va la suya (pintarCursor la mueve).
    if (!x.cursor) { x.cursor = document.createElement('span'); x.cursor.className = 'cursor-meses'; }
    if (!x.cursor.isConnected) x.pista.appendChild(x.cursor);
  }
  const top = mesesFijos ? `${cabAlto + mesesFijos + 1}px` : '';
  for (const k of carrilesVista) {
    if (k.tipo === 'meses' || !k.alto) continue;
    const r = carrilEls.get(k.id)?.rotulo.firstElementChild;
    if (r && r.style.top !== top) r.style.top = top;
  }
}
function pintarFilas(V, med) {
  congelarAlReproducir();   // antes de repartir: el primer fotograma que se reproduce ya va con las filas congeladas
  const view = { v0: E.vista[0], span: span() };
  const geom = { w: anchoLinea, t0: BE.T_MIN, G, key: `${claveLetra}|${G.row}` };
  const vacios = [];
  let top = 0, shownN = 0;
  const faltan = medirNombres();
  let otraVez = false;
  const selT = BE.selTexto(E.sel);
  // Al cambiar de escala, el carril que se lee arriba del panel se queda donde estaba aunque cambie lo de encima: al pasar
  // a «Meses» las filas de los meses aparecen arriba y empujaban hacia abajo lo que se leía. Arriba del todo no se ancla:
  // lo nuevo se ve. Sin cambio de escala (un clic que trae la vista, la reproducción) los carriles no se mueven, salvo que
  // sigan donde los dejó el sitio (pararEn) y un nombre de más arriba, medido más tarde, haya partido la fila de abajo.
  const otraEscala = pintadoSpan && Math.abs(view.span / pintadoSpan - 1) > 1e-6;
  const puestas = !otraEscala && !hold && med?.top === puestaEn;
  const anclas = (otraEscala || puestas) && med?.top > 0 ? carrilesAntes.filter((a) => a.top + a.alto > med.top) : [];
  for (const c of carrilesVista) {
    const x = carrilEls.get(c.id);
    c.top = top;
    if (c.tipo === 'meses') {
      c.alto = Math.max(1, c.filas || 1) * CARRIL;
      const partes = [DEFS_MESES];
      pintarMeses(partes, { y: 0, tiposFila: c.tiposFila });
      x.pista.firstElementChild.setAttribute('width', anchoLinea);
      x.pista.firstElementChild.setAttribute('height', c.alto);
      updateLayer(x.pista.firstElementChild, partes.join(''));
    } else {
      const lane = marcasDe(c);
      const claveMedida = `${claveLetra}${view.span < 4 ? '|fina' : ''}`;
      if (lane.medida !== claveMedida) { certezaPorEscala(lane.items, view.span); FIL.measure(lane.items, medida, G); lane.medida = claveMedida; lane.packKey = null; lane.meas = medida; lane.joins = null; }
      c.decor = decorDe(c);
      c.out = FIL.layoutLane(lane, view, geom, hold);
      c.alto = c.out.nRows ? Math.max(c.out.nRows * G.row + c.decor + 3, altoRotulo(), altosNombre.get(c.id) || 0) : 0;
      if (c.alto && faltan && !altosNombre.has(c.id)) otraVez = true;   // recién aparecido: se mide en el pintado siguiente
      if (!c.alto) vacios.push(c.nombre);
      for (const it of c.out.visible) it._clase = it.members ? dimUnida(it) : dim(it.sel);
    }
    x.el.hidden = !c.alto;
    x.el.classList.toggle('par', !!c.alto && shownN++ % 2 === 1);   // el fondo alterno cuenta solo los carriles que se ven
    x.el.style.height = `${c.alto}px`;
    top += c.alto;
  }
  altoFilas = top;
  pintadoSpan = view.span;
  carrilesAntes = carrilesVista.filter((c) => c.alto).map((c) => ({ id: c.id, top: c.top, alto: c.alto }));
  // El primero de los que se leían que sigue en la línea (uno sin nada a la nueva escala se esconde).
  let ancla = null, anclado = null;
  for (const a of anclas) { anclado = carrilesVista.find((c) => c.id === a.id && c.alto); if (anclado) { ancla = a; break; } }
  if (anclado && anclado.top !== ancla.top && (otraEscala || filaPartida(med.top + med.vh - cabAlto) > 0)) {
    const cuerpo = $('#linea-cuerpo');
    cuerpo.scrollTop = Math.max(0, med.top + anclado.top - ancla.top);
    med = { ...med, top: cuerpo.scrollTop };
    if (puestas) puestaEn = med.top;
  }
  fijarMeses(med?.vh ?? $('#linea-cuerpo').clientHeight);
  if (otraVez) { sucio.linea = true; programar(); }
  const filas = $('#linea-filas');
  filas.style.setProperty('--fila', `${G.row}px`);
  filas.classList.toggle('arrastrando', !!hold && !hold.juego);
  const vac = $('#linea-vacios');
  vac.textContent = vacios.length ? `Sin nada en esta vista: ${vacios.join(', ')}.` : '';
  vac.hidden = !vacios.length;
  pintarFondo();
  ventanaMarcas(true, V, selT, med);
  if (marcaPorVer) {
    const m = marcasVisibles().find(({ it }) => FIL.members(it).includes(marcaPorVer))?.it;
    marcaPorVer = null;
    if (m) { verFila(m); med = null; }
  }
  if (filaConFoco) { const c = carrilesVista.find((x) => x.id === filaConFoco && x.alto); filaConFoco = null; if (c) { verCarril(c); med = null; } }
  // Una selección que llega de fuera de la franja (la búsqueda, una ficha, el grafo, la dirección) baja los carriles
  // hasta su marca, una vez. Un clic en una marca nunca los mueve.
  if (selT !== ultimaSel) {
    if (!marcaPulsada()) lastClicked = null;   // Back may already have restored this selection's mark.
    carrilPorVer = null; filaPorVer = '';
    if (selT && !desdeFranja) {
      const it = marcasDeSel(selT)[0];
      const c = E.sel?.tipo === 'persona' ? carrilesVista.find((x) => personaDeCarril(x) === E.sel.id && x.alto) : null;
      if (c) {
        if (!(esProfetaOReyBiblico(E.sel) && verCarrilesReyes(c))) verCarril(c);
        med = null;
      } else if (esProfetaOReyBiblico(E.sel) && verCarrilesReyes(null)) {
        med = null;
      } else {
        filaPorVer = selT; filaHasta = performance.now() + LLEGADA_MS;
        if (it) { verFila(it); med = null; } else if (verLoSuyo()) med = null;
      }
      // Un carril recién aparecido mide su nombre en el pintado siguiente y puede crecer el de encima: hasta entonces se
      // vuelve a bajar hasta el de la persona.
      carrilPorVer = c && otraVez ? E.sel.id : null;
    }
    ultimaSel = selT;
  } else if (otraEscala && mesesFijos && med && !hold) {
    // Lo elegido que se veía no se queda debajo de los meses que acaban de aparecer.
    const it = marcasDeSel(selT)[0], y = it && topDe(it);
    if (it && y >= med.top - G.row && y < med.top + mesesFijos) { verFila(it); med = null; }
  } else if (carrilPorVer) {
    const c = E.sel?.tipo === 'persona' && E.sel.id === carrilPorVer ? carrilesVista.find((x) => personaDeCarril(x) === carrilPorVer && x.alto) : null;
    if (c) {
      if (!(esProfetaOReyBiblico(E.sel) && verCarrilesReyes(c))) verCarril(c);
      med = null;
    }
    if (!c || !otraVez) carrilPorVer = null;
  } else if (filaPorVer) {
    const it = marcasDeSel(filaPorVer)[0];
    if (it) { verFila(it); med = null; } else if (verLoSuyo()) med = null;
    if (!otraVez && performance.now() > filaHasta) filaPorVer = '';
  }
  if (med === null) ventanaMarcas(false, V, selT);
  desdeFranja = false;
  pintarIrSel(med);
  // A moving ruler leaves the vertical extent unchanged. Scroll and resize
  // handlers still measure directly, as does a selection that scrolled a lane.
  const extent = med && [med.top, med.vh, altoFilas, vac.textContent, anchoLinea, claveLetra].join('|');
  if (!extent || extent !== lastExtent) {
    lastExtent = extent;
    pintarMasAbajo();
  }
}

/** El fondo, detrás de las marcas y del alto de todos los carriles. */
let rejilla = [];
function pintarFondo() {
  const f = $('#linea-fondo');
  const h = Math.max(1, altoFilas);
  f.setAttribute('width', anchoLinea); f.setAttribute('height', h);
  f.setAttribute('viewBox', `0 0 ${anchoLinea} ${h}`);
  f.style.height = `${h}px`;
  if (!f.firstElementChild) f.innerHTML = defsRegla() + '<g class="nights"></g><g class="rejilla-lineas"></g><g class="overlays"></g><g id="fondo-cursor"></g>';
  updateLayer(f.querySelector('.nights'), noches(h));
  const grid = f.querySelector('.rejilla-lineas');
  updateLayer(grid, rejilla.map(x => `<line x1="${x}" x2="${x}" y1="0" y2="${h}" class="rejilla"/>`).join(''));
  grid.setAttribute('transform', axisTransform);
  updateLayer(f.querySelector('.overlays'), adornosPersonas() + pintarJuntos() + reglaEnFondo(h) + bucleEnFondo(h));
}

// ---------------------------------------------------------------------------
// Marcas: un botón por marca, con su dibujo y su nombre
// ---------------------------------------------------------------------------
const colorDe = (it) => (typeof it.color === 'function' ? it.color() : it.color);
const CERT_ARIA = { exact: 'fecha de la fuente', approx: 'fecha aproximada', computed: 'fecha calculada', uncertain: 'fecha dudosa' };
/** Lo que la marca dice: su nombre con «aprox.» o «¿?», y su nombre accesible. */
function rotular(it) {
  // Lo calculado lo dice el nombre accesible con palabras: «situada por el orden del relato» si sale de él.
  const cert = it.soloAnio ? 'fecha aproximada: sabemos el año, no el día' : it.cert === 'computed' && /narrativa/.test(it.fechaTipo || '') ? 'situada por el orden del relato' : CERT_ARIA[it.cert];
  it._aria = it.members ? `${it.name.replace(/ · \d+$/, '')}, ${it.members.length} estancias, ${CERT_ARIA[it.cert]}. De ${fmtAnio(Math.floor(it.start))} a ${fmtAnio(Math.floor(it.end - 1e-6))}` : `${it.titulo ? `${it.titulo}, ` : ''}${it.name}. ${it.tipo}, ${it.shape === 'moment' ? 'momento' : 'tramo'}, ${cert}${it.fecha ? `. ${it.fecha}` : ''}${it.repite ? '. Se repetía cada año' : ''}`;
  it.el?.setAttribute('aria-label', it._aria);
  it._sigue = undefined;   // pintarSigue le vuelve a poner lo suyo
  const txt = it.txtEl;
  txt.textContent = it.name;
  const tag = FIL.TAG[it.cert];
  if (tag) { const i = document.createElement('i'); i.textContent = tag; txt.append(' ', i); }
  if (it.repite) { const i = document.createElement('i'); i.className = 'm-repite'; i.textContent = FIL.REPEAT; txt.append(' ', i); }
}
/** Una barra de la que solo sabemos el año es exacta a la escala de años, pero a la de meses o de días no: ahí lleva
    «aprox.» y sus extremos se difuminan a lo largo de ese año (FIL.yearOnly). */
function certezaPorEscala(items, s) {
  for (const it of items) {
    if (it.cert !== 'exact' && !it.soloAnio) continue;
    const solo = FIL.yearOnly(it, s).includes(true);
    if (solo === !!it.soloAnio) continue;
    it.soloAnio = solo; it.cert = solo ? 'approx' : 'exact';
    if (it.el) rotular(it);
  }
}
function crearMarca(it) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `m${it.secular ? ' m--secular' : ''}${FIL.hollow(it) ? ' m--hueca' : ''}`;
  b.dataset.sel = it.sel;
  b.dataset.id = it.id;
  b.tabIndex = -1;
  it.el = b;
  b._it = it;
  it.txtEl = document.createElement('span');
  it.txtEl.className = 't';
  rotular(it);
  b.setAttribute('aria-pressed', 'false');
  if (it.shape === 'span') {
    it.barEl = document.createElement('span');
    if (it.segs) {   // una marca unida: un tramo por estancia, con el hueco entre una y otra
      Object.assign(it.barEl.style, { top: '0', height: '100%' });
      it.segEls = it.segs.map((s) => { const e = document.createElement('span'); e.className = 'm-barra'; e.style.position = 'absolute'; it.barEl.appendChild(e); return e; });
    } else it.barEl.className = 'm-barra';
    b.appendChild(it.barEl);
  } else {
    it.winEl = document.createElement('span');
    it.winEl.className = `m-ventana${it.cert === 'exact' ? ' topes' : ''}`;
    it.dotEl = document.createElement('span');
    it.dotEl.className = 'm-punto';
    b.append(it.winEl, it.dotEl);
  }
  const lab = document.createElement('span');
  lab.className = 'm-nombre';
  lab.appendChild(it.txtEl);
  b.appendChild(lab);
  it.labEl = lab;
  return b;
}
/** Colores de la marca, que dependen del tema: se vuelven a poner al cambiarlo. */
function colorear(it) {
  const tema = document.documentElement.className;
  if (it._tema === tema) return;
  it._tema = tema;
  const c = colorDe(it), hueca = FIL.hollow(it);
  const forma = it.barEl || it.dotEl;
  if (it.segs) it.segs.forEach((s, i) => { const e = it.segEls[i]; e.style.border = s.hollow ? `1.5px solid ${c}` : '0'; e.style.background = s.hollow ? 'var(--surface)' : c; });
  else { forma.style.borderColor = hueca ? c : ''; forma.style.background = hueca ? 'var(--surface)' : c; }
  // Atenuada, la marca se pinta con su color lavado hacia el fondo (linea.css): lo toma de --c.
  it.el.style.setProperty('--c', c);
  if (it.winEl) it.winEl.style.color = c;
  // Una fecha secular se pinta clara con contorno de trazos (linea.css): su nombre va en el color secular, no según c.
  const tn = it.secular ? { texto: '', forma: '' } : tonos(c);
  it.labEl.classList.toggle('sobre-claro', !!tn.texto);
  // Una forma llena que casi no se distingue del fondo de la línea lleva borde (be-64b.1).
  if (it.segs) it.segs.forEach((s, i) => it.segEls[i].classList.toggle('con-borde', !s.hollow && !!tn.forma));
  else forma.classList.toggle('con-borde', !hueca && !!tn.forma);
}
/** Difumina los extremos de una barra o de la línea de un momento: l y r px que se desvanecen (fecha aproximada o
    dudosa). cl y cr: a cuántos px de su extremo está el borde de la franja que la corta, o null; de ese lado se aclara
    hasta el borde, sin desaparecer, donde va la flecha de «sigue». `anio`: [x0, px, x1, px, ancho] de una barra de la que
    solo sabemos el año, que se difumina a lo largo de él aunque parte quede fuera de la vista; si queda fuera entero, el
    extremo es uno cortado como los demás. */
const TENUE = 'rgba(0,0,0,.35)';
function mascara(el, l, r, cl = null, cr = null, anio = null) {
  const E0 = FIL.EDGE;
  const [x0, a0, x1, a1, w] = anio || [0, 0, 0, 0, 0];
  const izq = a0 && (cl == null || x0 + a0 > cl) ? `transparent ${x0}px, #000 ${x0 + a0}px` : cl != null ? `${TENUE} 0, ${TENUE} ${cl}px, #000 ${cl + E0}px` : l ? `transparent 0, #000 ${l}px` : '';
  const der = a1 && (cr == null || x1 - a1 < w - cr) ? `#000 ${x1 - a1}px, transparent ${x1}px` : cr != null ? `#000 calc(100% - ${cr + E0}px), ${TENUE} calc(100% - ${cr}px), ${TENUE} 100%` : r ? `#000 calc(100% - ${r}px), transparent 100%` : '';
  const v = izq || der ? `linear-gradient(90deg, ${izq || '#000 0'}, ${der || '#000 100%'})` : '';
  if (el._mascara === v) return;
  el._mascara = v;
  el.style.maskImage = v; el.style.webkitMaskImage = v;
}
/** Lo que sigue fuera de la vista lo dice en el borde que lo corta: una flecha, y el texto emergente y el nombre
    accesible de la marca. Sin ello, lo cortado por el borde parecía empezar o acabar allí. */
function textoSigue(it, [c0, c1]) {
  if (!c0 && !c1) return '';
  const t = it.shape === 'moment'
    ? (c0 && c1 ? 'Pudo ser antes o después de lo que se ve' : c0 ? 'Pudo ser antes de lo que se ve' : 'Pudo ser después de lo que se ve')
    : (c0 && c1 ? 'Empieza antes y sigue después de lo que se ve' : c0 ? 'Empieza antes de lo que se ve' : 'Sigue después de lo que se ve');
  return it.fecha ? `${t}: ${it.fecha}` : t;
}
/** Una estancia se llama como su lugar: qué pasó allí lo dice al pasar por encima y al tocarla. */
const textoSuceso = (it) => (it.titulo ? `${it.titulo}${it.fecha ? ` · ${it.fecha}` : ''}` : '');
function pintarSigue(it, h0) {
  const cut = it._cut || [false, false];
  if (!it.sigueEl && (cut[0] || cut[1])) {
    it.sigueEl = ['izq', 'der'].map((lado) => { const e = document.createElement('span'); e.className = `m-sigue ${lado}`; e.hidden = true; it.el.insertBefore(e, it.labEl); return e; });
  }
  if (it.sigueEl) {
    const [fl, fr] = FIL.arrows(it, anchoLinea);
    it.sigueEl[0].hidden = !fl; it.sigueEl[1].hidden = !fr;
    if (fl) it.sigueEl[0].style.left = `${2 - h0}px`;
    if (fr) it.sigueEl[1].style.left = `${anchoLinea - 2 - 7 - h0}px`;
  }
  const texto = textoSigue(it, cut);
  if (it._sigue === texto) return;
  it._sigue = texto;
  const titulo = [it.members ? '' : textoSuceso(it), texto].filter(Boolean).join('. ');
  if (titulo) it.el.title = titulo; else it.el.removeAttribute('title');
  it.el.setAttribute('aria-label', texto ? `${it._aria}. ${texto}` : it._aria);
}
/** Pone una marca en su sitio: caja, dibujo, nombre y estado (elegida, resaltada, atenuada). */
function pintarMarca(it, top, selT, V) {
  const el = it.el || crearMarca(it);
  colorear(it);
  // La caja del botón se queda dentro de la pista, a 2 px del borde: así el anillo del foco se ve entero. El dibujo y el
  // nombre van en su sitio de siempre, y lo que sale de la pista lo recorta la pista.
  let h0 = Math.max(it._hit[0], 2), h1 = Math.min(it._hit[1], anchoLinea - 2);
  if (h1 - h0 < 4) [h0, h1] = it._hit;
  el.style.left = `${h0}px`; el.style.width = `${h1 - h0}px`;
  el.style.top = `${top}px`; el.style.height = `${G.row}px`;
  const [cut0, cut1] = it._cut || [false, false];
  if (it.barEl) {
    let [bx, bw, fl, fr] = it._bar;
    if (it.segs) {   // entera, también lo que sale de la vista: sus tramos van por su sitio dentro de ella
      bx = it._x0; bw = Math.max((it.end - it.start) * it._ppy, 3);
      if (it._segPpy !== it._ppy) {
        it._segPpy = it._ppy;
        it.segs.forEach((s, i) => { const w = Math.max((s.end - s.start) * it._ppy, 3); it.segEls[i].style.left = `${Math.min((s.start - it.start) * it._ppy, bw - w)}px`; it.segEls[i].style.width = `${w}px`; });
      }
    }
    it.barEl.style.left = `${bx - h0}px`; it.barEl.style.width = `${bw}px`;
    mascara(it.barEl, fl, fr, cut0 ? -bx : null, cut1 ? bx + bw - anchoLinea : null, it._soft && [it._soft[0] - bx, it._soft[1], it._soft[2] - bx, it._soft[3], bw]);
  }
  if (it.winEl) {
    if (it._win) {
      const [wx, ww, fl, fr] = it._win;
      it.winEl.hidden = false;
      it.winEl.style.left = `${wx - h0}px`; it.winEl.style.width = `${ww}px`;
      mascara(it.winEl, fl, fr, cut0 ? -wx : null, cut1 ? wx + ww - anchoLinea : null);
    } else it.winEl.hidden = true;
    it.dotEl.style.left = `${it._dot - G.dotR - h0}px`;
  }
  pintarSigue(it, h0);
  it.labEl.style.left = `${it._lx - h0}px`;
  const varias = it.lines > 1 && !it._in;
  it.labEl.classList.toggle('varias', varias);
  it.labEl.style.width = varias ? `${it.labelW}px` : '';
  it.labEl.classList.toggle('en-barra', it._labOnFill);
  it.labEl.classList.toggle('fuera', !it._labOnFill);
  const elegida = !!selT && !it.secular && FIL.hasSel(it, selT);   // la nota secular acompaña: lo elegido es la fecha del atlas
  el.setAttribute('aria-pressed', String(elegida));
  // El marco de lo elegido rodea el tiempo que dura, no su nombre: alrededor de las dos cosas parecía durar más.
  if (elegida && it._bar) {
    const w = h1 - h0, a = it.segs ? it._x0 : it._bar[0], b = it.segs ? it._x0 + Math.max((it.end - it.start) * it._ppy, 3) : a + it._bar[1];
    el.style.setProperty('--marco-izq', `${clamp(a - h0 - 3, -3, w)}px`);
    el.style.setProperty('--marco-der', `${clamp(h1 - b - 3, -3, w)}px`);
  }
  const clase = `m${it.secular ? ' m--secular' : ''}${FIL.hollow(it) ? ' m--hueca' : ''}${it._clase || ''}${V && it.sel === `viaje:${V.id}` ? ' activo' : ''}${FIL.members(it).some((m) => pasados.has(m.sel)) ? ' de-paso' : ''}`;
  if (el.className !== clase) el.className = clase;
}
/** Solo van en la página las marcas de las filas cercanas a lo que se ve (una altura del panel por arriba y otra por
    abajo): a escala de milenios los carriles miden miles de píxeles y todas sus marcas a la vez harían lento el
    arrastre. Las filas y los altos son los de verdad, así que al bajar cada nombre está donde debe. */
function ventanaMarcas(repintar, V = BE.viajeActual(BE.dondeEsta(E.t)), selT = BE.selTexto(E.sel), med = medidasPanel()) {
  const vh = med.vh || 300;
  const y0 = med.top - vh, y1 = med.top + 2 * vh;
  const conFoco = document.activeElement;
  let perdioFoco = false;
  for (const c of carrilesVista) {
    const x = carrilEls.get(c.id);
    if (!x || c.tipo === 'meses') continue;
    const keep = new Set();
    if (c.alto) {
      for (const it of c.out.visible) {
        const top = c.decor + it._drow * G.row;
        const y = c.top + top;
        // La marca con el foco se queda en la página aunque la rueda la saque de la ventana: el foco no salta a otra.
        if ((y + G.row < y0 || y > y1) && !(it.el && it.el === conFoco)) continue;
        keep.add(it);
        const nueva = !it.el || it.el.parentNode !== x.pista;
        if (nueva || repintar) pintarMarca(it, top, selT, V);
        if (nueva) x.pista.appendChild(it.el);
      }
    }
    for (const it of x.shown) if (!keep.has(it) && it.el) { perdioFoco ||= it.el === document.activeElement; it.el.remove(); }
    x.shown = keep;
  }
  tabuladores();
  // Una marca con el foco que sale de la ventana se quita como las demás (si no, quedaría pintada donde ya no está);
  // el foco pasa a la marca que ahora es la parada del tabulador, sin mover nada.
  if (perdioFoco) $('#linea-filas .m[tabindex="0"]')?.focus({ preventScroll: true });
}
/** Señala en la página los sucesos que la reproducción pasó sin parar (vigilarReproduccion), sin repintar la franja. */
function marcarPasados() {
  for (const x of carrilEls.values()) for (const it of x.shown || []) it.el?.classList.toggle('de-paso', FIL.members(it).some((m) => pasados.has(m.sel)));
}
const marcasVisibles = () => carrilesVista.flatMap((c) => (c.alto && c.out ? c.out.visible.map((it) => ({ it, c })) : []));
const marcasDeSel = (selT) => marcasVisibles().filter(({ it }) => !it.secular && FIL.hasSel(it, selT)).map(({ it }) => it);
const carrilDe = (it) => carrilesVista.find((c) => c.out && c.out.visible.includes(it));
const topDe = (it, c = carrilDe(it)) => c.top + c.decor + it._drow * G.row;
/** El principio de fila más cercano a `y` (px de los carriles; con Math.ceil, el siguiente): la lista se para en filas
    enteras, sin una partida bajo la regla. */
function filaEntera(y, redondeo = Math.round) {
  const c = carrilesVista.find((x) => x.alto && y < x.top + x.alto);
  if (!c || y <= 0) return Math.max(0, y);
  const meses = c.tipo === 'meses', cima = meses ? 0 : c.decor, fila = meses ? CARRIL : G.row;
  const n = redondeo((y - c.top - cima) / fila);
  if (n <= 0) return c.top;
  return Math.min(c.top + cima + n * fila, c.top + c.alto);
}
/** Los px que se ven de una fila partida por el borde de abajo si ese borde cae en `y`; 0 si solo parte su margen. */
function filaPartida(y) {
  const c = carrilesVista.find((x) => x.alto && y < x.top + x.alto);
  if (!c || c.tipo === 'meses') return 0;
  const d = y - c.top - c.decor, r = d % G.row;
  return d <= 0 || d >= c.out.nRows * G.row || r <= 3 || r >= G.row - 3 ? 0 : r;
}
let puestaEn = null;   // dónde dejó pararEn los carriles
/** Para los carriles en un principio de fila entre `min` y `max`: el más cercano que no deja otra partida abajo o, si no
    lo hay, el que menos deja ver de ella. */
function pararEn(min, max) {
  const cuerpo = $('#linea-cuerpo'), alto = cuerpo.clientHeight - cabAlto - mesesFijos, ahora = cuerpo.scrollTop + mesesFijos;
  const sitios = [max];
  for (const c of carrilesVista) {
    if (!c.alto || c.tipo === 'meses') continue;
    if (c.top >= min && c.top < max) sitios.push(c.top);
    for (let n = 1; n < c.out.nRows; n++) { const y = c.top + c.decor + n * G.row; if (y >= max) break; if (y >= min) sitios.push(y); }
  }
  const orden = sitios.map((y) => [filaPartida(y + alto), Math.abs(y - ahora), y]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  cuerpo.scrollTop = Math.max(0, orden[0][2] - mesesFijos);
  puestaEn = cuerpo.scrollTop;
}
/** Los carriles siguen donde los dejó pararEn, pero las filas de encima han crecido al medir sus nombres y ahora una
    queda partida abajo: hay que volver a pararlos. */
function descuadrada() {
  const cuerpo = $('#linea-cuerpo');
  return cuerpo.scrollTop === puestaEn && filaPartida(cuerpo.scrollTop + cuerpo.clientHeight - cabAlto) > 0;
}
/** Baja o sube los carriles lo justo para que se vea la fila de la marca. */
function verFila(it) {
  const cuerpo = $('#linea-cuerpo');
  const y = topDe(it), alto = cuerpo.clientHeight - cabAlto, m = 4;
  // Ya está en su tope, justo debajo de la regla: no hay que mover nada.
  const tope = it._drow ? y : carrilDe(it).top;
  if (cuerpo.scrollTop + mesesFijos === tope) return;
  if (descuadrada() || y - m < cuerpo.scrollTop + mesesFijos || y + G.row + m > cuerpo.scrollTop + alto) pararEn(y + G.row + m - alto + mesesFijos, tope);
}
/** Lo elegido no tiene marca propia (un lugar): si no se ve ninguna estancia en él (o, si no hay, nada de lo suyo) y la
    hay más arriba o más abajo, lleva a la más cercana. Devuelve si movió los carriles. */
function verLoSuyo() {
  if (E.sel?.tipo !== 'lugar') return false;
  const cuerpo = $('#linea-cuerpo'), top = cuerpo.scrollTop + mesesFijos, fin = cuerpo.scrollTop + cuerpo.clientHeight - cabAlto;
  const lejos = ({ it, c }) => { const y = topDe(it, c); return y < top ? top - y : y + G.row > fin ? y + G.row - fin : 0; };
  const todas = marcasVisibles().filter(({ it }) => it._clase === ' resaltado' && it._hit[1] > 0 && it._hit[0] < anchoLinea);
  const enEl = todas.filter(({ it }) => FIL.members(it).some((m) => m.place === E.sel.id));
  const suyas = (enEl.length ? enEl : todas).sort((a, b) => lejos(a) - lejos(b));
  if (!suyas.length || (!lejos(suyas[0]) && !descuadrada())) return false;
  verFila(suyas[0].it);
  return true;
}
/** En un recorrido guiado, lo elegido es el recorrido y su parada cambia sin elegir otra cosa: el suceso de la parada se
    trae a la vista cada vez. */
let paradaVista = '';
function seguirParada() {
  const rc = E.sel?.tipo === 'recorrido' && BE.recorridos?.pasoDe && BE.D.recorridos?.find((x) => x.id === E.sel.id);
  const p = rc ? Math.min(rc.paradas.length - 1, BE.recorridos.pasoDe(rc.id)) : -1, clave = rc ? `${rc.id}/${p}` : '';
  if (clave === paradaVista || sucio.linea) return;
  const it = rc && marcasDeSel(rc.paradas[p].sel)[0];
  if (rc && !it) return;   // la vista aún no ha llegado a esa fecha
  paradaVista = clave;
  if (it) { filaPorVer = rc.paradas[p].sel; filaHasta = performance.now() + LLEGADA_MS; verFila(it); ventanaMarcas(false); pintarIrSel(); }
}

/** Baja o sube los carriles lo justo para que se vea el principio de un carril y todo lo que quepa de él.
    Sin margen negativo por arriba: asomar 4 px del carril anterior hacía que anclas se agarrara a él al cambiar de letra. */
function verCarril(c) {
  const cuerpo = $('#linea-cuerpo');
  const alto = cuerpo.clientHeight - cabAlto, h = Math.min(c.alto, alto - mesesFijos);
  if (c.top < cuerpo.scrollTop + mesesFijos) cuerpo.scrollTop = Math.max(0, c.top - mesesFijos);
  else if (descuadrada() || c.top + h > cuerpo.scrollTop + alto) pararEn(c.top + h - alto + mesesFijos, c.top);
}
const esCarrilReyesBiblicos = (c) => c.id.startsWith('reyes-') && /(jerusalen|juda|samaria|tirza|israel)/i.test(c.id);
function esProfetaOReyBiblico(sel) {
  if (!sel) return false;
  if (sel.tipo === 'periodo') return carrilesVista.some((c) => esCarrilReyesBiblicos(c) && c.ps?.some((p) => p.id === sel.id));
  if (sel.tipo === 'persona') {
    const p = BE.PERS[sel.id];
    if (!p) return false;
    if ((p.offices || []).some((o) => o.office === 'prophet' || o.office === 'king')) return true;
    if (/\b(profet|rey|reino de (jud[aá]|israel))\b/i.test(p.resumen || '')) return true;
  }
  return false;
}
/** Cuando se elige un profeta o un rey de Judá o Israel, muestra juntos los dos carriles de reyes solo si caben sin
    ocultar el propio carril de la persona elegida (`propio`). */
function verCarrilesReyes(propio) {
  const reyes = carrilesVista.filter((c) => c.alto > 0 && esCarrilReyesBiblicos(c));
  if (reyes.length < 2) return false;
  const cuerpo = $('#linea-cuerpo');
  const alto = cuerpo.clientHeight - cabAlto;
  const grupo = propio ? [...reyes, propio] : reyes;
  const top = Math.min(...grupo.map((c) => c.top));
  const bottom = Math.max(...grupo.map((c) => c.top + Math.min(c.alto, G.row + 12)));
  if (propio && bottom - top > alto) return false;   // manda el propio carril de la persona
  if (bottom - top <= alto) {
    if (top < cuerpo.scrollTop) cuerpo.scrollTop = Math.max(0, top);
    else if (bottom > cuerpo.scrollTop + alto) pararEn(bottom - alto + mesesFijos, top);
  } else {
    cuerpo.scrollTop = Math.max(0, top);
  }
  return true;
}
const movimiento = () => (BE.reducido() ? 'auto' : 'smooth');
let lastExtent;
/** Aviso visible cuando siguen carriles debajo de la zona a la vista. */
function pintarMasAbajo() {
  const b = $('#linea-mas-abajo'), cuerpo = $('#linea-cuerpo'), linea = $('#linea');
  if (!b || !cuerpo) return;
  const hayMas = cuerpo.scrollHeight > cuerpo.clientHeight + 4 && cuerpo.scrollTop + cuerpo.clientHeight < cuerpo.scrollHeight - 4;
  b.hidden = !hayMas;
  if (linea) linea.dataset.masAbajo = hayMas ? '1' : '0';
}

// ---------------------------------------------------------------------------
// Teclado: la franja es una sola parada del tabulador; las flechas van de marca en marca sin mover el cursor
// ---------------------------------------------------------------------------
let focoId = null;
/** Filas de marcas de arriba abajo, carril por carril; cada una de izquierda a derecha, solo lo que cae en la franja. */
function filasTeclado() {
  const out = [];
  for (const c of carrilesVista) {
    if (!c.alto || !c.out) continue;
    const porFila = new Map();
    for (const it of c.out.visible) if (it._hit[1] > 0 && it._hit[0] < anchoLinea) { if (!porFila.has(it._drow)) porFila.set(it._drow, []); porFila.get(it._drow).push(it); }
    for (const r of [...porFila.keys()].sort((a, b) => a - b)) out.push(porFila.get(r).sort((a, b) => a._hit[0] - b._hit[0]));
  }
  return out;
}
/** Solo una marca lleva tabindex 0: la que tuvo el foco, la elegida o la primera. */
function tabuladores() {
  const todas = marcasVisibles().filter(({ it }) => it.el?.isConnected).map(({ it }) => it);
  const selT = BE.selTexto(E.sel);
  const objetivo = todas.find((it) => it.id === focoId) || todas.find((it) => FIL.hasSel(it, selT)) || filasTeclado().flat().find((it) => it.el?.isConnected);
  for (const it of todas) it.el.tabIndex = it === objetivo ? 0 : -1;
}
function enfocar(it) {
  focoId = it.id;
  verFila(it);
  ventanaMarcas(false);
  it.el?.focus({ preventScroll: true });
}
function teclaMarca(e) {
  const b = e.target.closest('.m');
  if (!b || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;
  const k = e.key;
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(k)) return;
  e.preventDefault(); e.stopPropagation();   // las flechas de una marca no mueven el cursor (base.js)
  const rows = filasTeclado();
  const ri = rows.findIndex((r) => r.some((it) => it.id === b.dataset.id));
  if (ri < 0) return;
  const row = rows[ri], i = row.findIndex((it) => it.id === b.dataset.id), it = row[i];
  if (k === 'ArrowRight' || k === 'ArrowLeft') { const n = row[i + (k === 'ArrowRight' ? 1 : -1)]; if (n) enfocar(n); }
  else if (k === 'Home' || k === 'End') enfocar(row[k === 'Home' ? 0 : row.length - 1]);
  else {
    const next = rows[ri + (k === 'ArrowDown' ? 1 : -1)];
    if (!next) return;
    const cx = (it._hit[0] + it._hit[1]) / 2;
    let best = next[0];
    for (const c of next) if (Math.abs((c._hit[0] + c._hit[1]) / 2 - cx) < Math.abs((best._hit[0] + best._hit[1]) / 2 - cx)) best = c;
    enfocar(best);
  }
}
const vivo = (texto) => { const v = $('#linea-vivo'); if (v) v.textContent = texto; };

/** Elegir una marca: el cursor entra en ella por el punto señalado (con el teclado, por el más cercano) y la marca se
    elige y abre su ficha. Ni la escala, ni la vista, ni los carriles se mueven. Si no se ve ninguna fecha de la marca
    (solo su nombre en el borde), la vista y su fila van hasta ella como con el botón «← nombre» y el cursor no se mueve. Una
    fecha secular no mueve el cursor.
    Pulsar otra vez la misma marca suelta lo elegido, como un segundo clic en el mapa, y el cursor no se mueve. Otra
    marca de lo elegido (otra estancia de la persona) lleva el cursor a ella y no suelta nada. */
function elegirMarca(it, tSeñalado, conDedo = false) {
  // En una marca unida se elige la estancia señalada; con el teclado, la más cercana al cursor.
  it = FIL.memberAt(it, tSeñalado ?? E.t, (4 / anchoLinea) * span());
  if (FIL.nextSel(it.sel, it.id, BE.selTexto(E.sel), marcaPulsada()) == null) { BE.limpiarSeleccion(); vivo('Nada elegido.'); return; }
  lastClicked = { id: it.id, sel: it.sel };
  const t = it.sinCursor ? null : FIL.clickTarget(it, tSeñalado, E.t, { v0: E.vista[0], span: span() }, BE.DIA);
  if (t != null) { setT(t); puesta = { sel: it.sel, t: E.t }; }
  else if (!it.sinCursor) traerMarca(it, (it.shape === 'moment' ? it.w0 : it.start) >= E.vista[1] ? 'der' : 'izq');
  desdeFranja = true;
  const sel = BE.parseSel(it.sel);
  if (sel && BE.selTexto(E.sel) !== it.sel) BE.seleccionar(sel, { mover: false });
  else { sucio.linea = true; programar(); }
  if (conDedo && it.titulo) BE.avisar(`${it.name}: ${textoSuceso(it)}`);
  else vivo(`${tr('Elegido')}: ${it.titulo ? `${it.titulo}, ` : ''}${it.name}.${it.fecha ? ` ${it.fecha}.` : ''}`);
}

// ---------------------------------------------------------------------------
// La marca elegida fuera de la vista: un botón la trae sin cambiar la escala ni el cursor
// ---------------------------------------------------------------------------
/** Un lugar del que no se ve nada en estas fechas lo dice, y lleva a lo suyo más cercano al cursor. */
function nadaALaVista(b, m) {
  const suyas = carrilesVista.flatMap((c) => (c.lane && !c.lane.items[0]?.secular ? c.lane.items.filter((it) => E.resaltado?.claves.has(it.sel)) : []));
  const lo = (it) => (it.shape === 'moment' ? it.w0 : it.start), hi = (it) => (it.shape === 'moment' ? it.w1 : it.end);
  if (!suyas.length || suyas.some((it) => hi(it) > E.vista[0] && lo(it) < E.vista[1])) return;
  const lejos = (it) => (lo(it) > E.t ? lo(it) - E.t : E.t - hi(it));
  const enEl = suyas.filter((it) => it.place === E.sel.id);   // antes una estancia en él que un suceso que solo lo toca
  const it = (enEl.length ? enEl : suyas).reduce((a, x) => (lejos(x) < lejos(a) ? x : a)), lado = hi(it) <= E.vista[0] ? 'izq' : 'der';
  const texto = tr('Nada de {lugar} a la vista', { lugar: BE.nombreSel(E.sel) });
  // En el teléfono no cabe la frase y se cortaba el nombre: ahí va solo el nombre, en las líneas que pida (linea.css).
  const visible = estrecha() ? BE.nombreSel(E.sel) : texto;
  b.classList.toggle('entero', estrecha());
  b.hidden = false;
  b.dataset.lado = lado;
  b.innerHTML = lado === 'izq' ? `<span>← </span><span class="boton-nombre">${esc(visible)}</span>` : `<span class="boton-nombre">${esc(visible)}</span><span> →</span>`;
  b.setAttribute('aria-label', `${texto}. ${tr('Ir a lo más cercano')}: ${it.name}${it.fecha ? `, ${it.fecha}` : ''}`);
  b.style.left = b.style.right = b.style.top = b.style.bottom = '';
  b.dataset.cab = m.cab; b.dataset.car = m.wCar;
  ponerIrSelDeLado(b);
  b._it = it;
}
function pintarIrSel(med) {
  paintDimming(med || medidasPanel());
  const b = $('#linea-ir-sel');
  if (!b) return;
  const selT = BE.selTexto(E.sel);
  let it = null, c = null;
  if (selT) {
    const todas = carrilesVista.flatMap((x) => (x.lane && x.alto !== undefined ? x.lane.items.filter((y) => y.sel === selT && !y.secular).map((y) => [y, x]) : []));
    if (todas.length === 1) [it, c] = todas[0];
  }
  b.hidden = true;
  b.classList.remove('entero');
  if (E.sel?.tipo === 'lugar') { nadaALaVista(b, med || medidasPanel()); return; }
  if (!it) return;
  const lo = it.shape === 'moment' ? it.w0 : it.start, hi = it.shape === 'moment' ? it.w1 : it.end;
  const dibujada = c.out?.visible.find((x) => FIL.members(x).includes(it));
  const m = med || medidasPanel();
  const cab = m.cab;
  let lado = null;
  if (hi <= E.vista[0]) lado = 'izq';
  else if (lo >= E.vista[1]) lado = 'der';
  else if (dibujada) {
    const y = topDe(dibujada, c);
    if (y + G.row <= m.top + mesesFijos) lado = 'arriba';
    else if (y >= m.top + m.vh - cabAlto) lado = 'abajo';
  }
  if (!lado) return;
  b.hidden = false;
  b.dataset.lado = lado;
  // La flecha va aparte del nombre: si no cabe, se corta el nombre y la flecha se queda.
  const nombre = `<span class="boton-nombre">${esc(it.name)}</span>`;
  b.innerHTML = { izq: `<span>← </span>${nombre}`, der: `${nombre}<span> →</span>`, arriba: `<span>↑ </span>${nombre}`, abajo: `<span>↓ </span>${nombre}` }[lado];
  b.setAttribute('aria-label', `Llevar la vista a ${it.name}`);
  b.style.left = b.style.right = b.style.top = b.style.bottom = '';
  if (lado === 'izq' || lado === 'der') { b.dataset.cab = cab; b.dataset.car = m.wCar; ponerIrSelDeLado(b); }
  // Arriba y abajo, en la columna de los nombres de carril: ahí no tapa ninguna marca.
  else if (lado === 'arriba') { b.style.left = '4px'; b.style.top = `${cab + cabAlto + mesesFijos + 4}px`; }
  else { b.style.left = '4px'; b.style.bottom = `${m.hLinea - cab - m.vh + 6}px`; }
  if (lado === 'arriba' || lado === 'abajo') b.classList.add('en-rotulos');
  b._it = lado === 'arriba' || lado === 'abajo' ? dibujada : it;
}
/** Atenuar solo tiene sentido mientras se ve lo elegido (FIL.dimOthers). Si su marca sale entera de la vista, de lado o
    por arriba o por abajo del panel alto, las demás recuperan su color y la selección se queda; al volver, se atenúan
    otra vez. Su nota secular también cuenta: quien la pulsa la está viendo. Lo elegido sin marca propia (Edén en 1473 a.e.c.) atenúa mientras se ve algo que tiene que ver con él. Va
    aquí porque el botón de traer la marca se decide con las mismas medidas: al pintar, al desplazar y al cambiar el alto. */
function paintDimming(m) {
  const selT = BE.selTexto(E.sel);
  const v = { w: anchoLinea, top: m.top + mesesFijos, h: m.vh - cabAlto - mesesFijos, row: G.row };
  const s = { own: false, ownInView: false, relatedInView: false };
  let othersInView = false;
  for (const c of carrilesVista) {
    if (!c.lane || !c.out) continue;
    if (selT && !s.own) s.own = c.lane.items.some((it) => it.sel === selT && !it.secular);
    for (const it of c.out.visible) {
      if (it._clase === ' atenuado') othersInView = true;
      else if (it._clase === ' resaltado' && it._hit[1] > 0 && it._hit[0] < anchoLinea) s.relatedInView = true;
      if (!s.ownInView && FIL.hasSel(it, selT)) s.ownInView = FIL.inView(it._hit, topDe(it, c), v);
    }
  }
  $('#linea-filas').classList.toggle('sin-foco', othersInView && !FIL.dimOthers(s));
}
/** La barra superior cede sitio a la búsqueda en el orden de data-cede (base.css) hasta que todo cabe. Se mide solo cuando
    cambia algo de lo que ocupa. Mientras se reproduce solo cede más: si no, «9 de nisán» y «10 de nisán» harían
    aparecer y desaparecer los nombres. En el teléfono la barra es otra y no cede nada. */
let claveBarraAlta = '';
function ajustarBarraAlta() {
  const barra = $('.be-topbar'), caja = $('#buscador');
  const clave = [anchoVentana, document.documentElement.className, $('#fecha').textContent.length, E.play].join('|');
  if (clave === claveBarraAlta) return;
  claveBarraAlta = clave;
  const cabe = (n) => {
    const fin = barra.getBoundingClientRect().right;
    if ([...barra.children].some((x) => x.getBoundingClientRect().right > fin)) return false;
    return !caja.checkVisibility() || caja.offsetWidth >= (n < 3 ? 215 : 140);
  };
  let n = E.play && !estrecha() ? +barra.dataset.cede || 0 : 0;
  for (barra.dataset.cede = n; !estrecha() && n < 4 && !cabe(n);) barra.dataset.cede = ++n;
}
/** «← nombre» y «nombre →» van en la regla, en su lado. Si ahí tapan la bandera del cursor (en el teléfono casi no queda
    regla libre), van a la columna de los nombres. Se decide otra vez cuando la bandera se mueve (pintarCursor), sin medir la
    página en cada fotograma: solo se recoloca si la bandera empieza o deja de tapar su hueco en la regla (b._hueco). */
let bandera = { x: 0, w: 0 };   // el sitio de la bandera del cursor en la regla (pintarCursor)
const tapaHueco = ([a, z]) => a < bandera.x + bandera.w + 4 && z > bandera.x - 4;
function ponerIrSelDeLado(b) {
  const alMover = !b;
  b = b || $('#linea-ir-sel');
  const lado = b?.dataset.lado;
  if (!b || b.hidden || (lado !== 'izq' && lado !== 'der')) return;
  if (alMover && b._hueco && tapaHueco(b._hueco) === b._tapado) return;
  const cab = +b.dataset.cab;
  b.classList.remove('en-rotulos', 'tight');
  b.style.left = lado === 'izq' ? `${+b.dataset.car + 4}px` : ''; b.style.right = lado === 'der' ? '6px' : ''; b.style.top = `${cab + 2}px`;
  const f = $('#linea-cursor .cursor-bandera')?.getBoundingClientRect(), r = b.getBoundingClientRect();
  b._hueco = f && [r.left - f.left + bandera.x, r.right - f.left + bandera.x];
  b._tapado = !!f && tapaHueco(b._hueco);
  if (!b._tapado) return;
  b.classList.add('en-rotulos');
  b.style.left = '4px'; b.style.right = '';
  // Debajo del nombre del primer carril a la vista que tenga sitio; si no lo tiene ninguno, sobre la pista del primero,
  // debajo de la regla: encima del nombre lo tapaba.
  const y = cab + cabAlto + 4;
  const linea = $('#linea').getBoundingClientRect(), height = () => b.getBoundingClientRect().height;   // aquí es más estrecho: un nombre largo pide más líneas
  for (const el of document.querySelectorAll('#linea-filas .carril:not([hidden])')) {
    const c = el.getBoundingClientRect();
    if (c.bottom <= linea.top + y) continue;
    const n = el.querySelector('.be-lane-label > :is(.carril-nombre, span)')?.getBoundingClientRect();
    if (!n) continue;
    const fits = () => n.bottom + 2 + height() <= Math.min(c.bottom, linea.bottom);
    // One line more, with the letters of another system, and the button went over the names of the events: closer lines first.
    b.classList.remove('tight');
    if (!fits()) b.classList.add('tight');
    if (fits()) { b.style.top = `${Math.max(y, n.bottom + 2 - linea.top)}px`; return; }
  }
  b.classList.remove('en-rotulos', 'tight');
  b.style.left = lado === 'izq' ? `${+b.dataset.car + 4}px` : ''; b.style.right = lado === 'der' ? '6px' : '';
  b.style.top = `${y}px`;
}
function irASel(b) {
  const it = b._it;
  if (!it) return;
  const lado = b.dataset.lado;
  if (lado === 'arriba' || lado === 'abajo') { verFila(it); ventanaMarcas(false); pintarIrSel(); return; }
  traerMarca(it, lado);
  filaPorVer = BE.selTexto(E.sel); filaHasta = performance.now() + LLEGADA_MS;
}
let marcaPorVer = null;   // al llegar la vista, también su fila (pintarFilas)
/** Mueve la vista lo justo para que se vea la marca entera, o su comienzo si no cabe; la escala no cambia. Lo usan el
    botón «← nombre» y el clic en una marca sin ninguna fecha en la vista (elegirMarca). */
function traerMarca(it, lado) {
  const s = span(), m = s * 0.05;
  const lo = it.shape === 'moment' ? it.w0 : it.start, hi = it.shape === 'moment' ? it.w1 : it.end;
  let v0 = lado === 'izq' ? lo - m : hi + m - s;
  if (hi - lo > s - 2 * m) v0 = lo - m;
  v0 = clamp(v0, BE.T_MIN, BE.T_MAX - s);
  E.vista = [v0, v0 + s];
  marcaPorVer = it;   // con otras fechas a la vista las filas cambian, y la suya puede quedar muy abajo
  sucio.linea = true; programar();
}

/** Lo que dibuja la línea, para las pruebas (tests/site/timeline-marks.test.mjs): cada marca de los carriles que hay,
    con su sitio si se ve. Solo lectura. */
BE.lineaMarcas = () => {
  const out = [];
  for (const c of carrilesVista) {
    if (!c.lane) continue;
    const vis = new Set(c.alto && c.out ? c.out.visible : []);
    for (const it of c.lane.drawn || c.lane.items) {
      const v = vis.has(it);
      out.push({ id: it.id, sel: it.sel, lane: c.id, name: it.name, label: FIL.labelText(it), cert: it.cert, shape: it.shape, hollow: FIL.hollow(it), group: it.group || 0, rowWorld: it.row ?? null, repite: !!it.repite,
        t0: it.shape === 'moment' ? it.w0 : it.start, t1: it.shape === 'moment' ? it.w1 : it.end, anchor: it.anchor ?? null,
        visible: v, row: v ? it._drow : null, x: v ? it._hit[0] : null, w: v ? it._hit[1] - it._hit[0] : null, top: v ? topDe(it, c) : null,
        labelX: v ? it._lx : null, labelW: v ? FIL.lwOf(it) : null, secular: !!it.secular, estancias: it.members?.length || 1, sigue: v && it._cut ? [...it._cut] : null });
    }
  }
  return out;
};
BE.lineaCarriles = () => carrilesVista.map((c) => ({ id: c.id, nombre: c.nombre, tipo: c.tipo, alto: c.alto || 0, top: c.top || 0, filas: c.out?.nRows ?? null }));

/** Donde dos carriles de persona vecinos coinciden en el mismo lugar a la vez, una banda los une (T-06). */
function pintarJuntos() {
  const ps = carrilesVista.filter((c) => c.alto && (c.tipo === 'persona' || c.tipo === 'pablo'));
  const out = [];
  for (let i = 0; i + 1 < ps.length; i++) {
    const A = ps[i], B = ps[i + 1];
    if (Math.abs(B.top - (A.top + A.alto)) > 0.5) continue;   // solo si van seguidos
    const ea = BE.estancias(A.id === 'pablo' ? 'pablo' : A.persona), eb = BE.estancias(B.id === 'pablo' ? 'pablo' : B.persona);
    for (const a of ea) for (const b of eb) {
      if (!a.lugar.id || a.lugar.id !== b.lugar.id) continue;   // dos áreas desconocidas no son el mismo sitio
      const t0 = Math.max(a.a, b.a), t1 = Math.min(a.b, b.b);
      if (t1 <= t0 || t1 < E.vista[0] || t0 > E.vista[1]) continue;
      const x0 = xDe(t0), x1 = Math.max(xDe(t1), x0 + 3);
      out.push(`<rect x="${x0}" y="${A.top}" width="${x1 - x0}" height="${A.alto + B.alto}" class="banda-juntos"><title>${esc(BE.passesBy(a) || BE.passesBy(b) ? BE.t('timeline.togetherPassing', 'Juntos, de paso junto a {place}', { place: a.lugar.nombre }) : `Juntos en ${a.lugar.nombre}`)}</title></rect>`);
    }
  }
  return out.join('');
}
/** Adorno de un carril de persona, en su franja fina de arriba: su actividad y el camino (sin fecha) entre dos
    estancias cercanas. No son marcas: no se pulsan y no ocupan filas. */
function adornosPersonas() {
  const out = [];
  for (const c of carrilesVista) {
    if (c.tipo !== 'persona' || !c.alto) continue;
    const color = BE.colorPersona(c.persona);
    if (c.act && visible(c.act)) {
      const x0 = xDe(c.act[0]), x1 = Math.max(xDe(c.act[1]), x0 + 3);
      out.push(`<rect x="${x0}" y="${c.top + 2}" width="${x1 - x0}" height="3" rx="1.5" class="barra-actividad" style="fill:${color}"/>`);
    }
    const est = c.est.filter((s) => s.b > E.vista[0] - span() && s.a < E.vista[1] + span());
    for (let i = 0; i + 1 < est.length; i++) {
      const a = est[i], b = est[i + 1];
      if (b.a <= a.b || b.a - a.b > 0.25 || a.lugar.id === b.lugar.id) continue;
      out.push(`<line x1="${xDe(a.b)}" x2="${xDe(b.a)}" y1="${c.top + 6}" y2="${c.top + 6}" class="camino" style="stroke:${color}"/>`);
    }
  }
  return out.join('');
}
/** Recorta un texto a lo que cabe en px (los meses: tres letras o la inicial si no cabe más). */
function recortar(texto, px) {
  if (!(px >= 24)) return px === Infinity ? texto : '';
  const max = Math.floor(px / 6.3);
  return texto.length <= max ? texto : `${texto.slice(0, Math.max(1, max - 1))}…`;
}

// ---------------------------------------------------------------------------
// Meses: nuestros meses y los hebreos, alineados (T-19)
// ---------------------------------------------------------------------------
/** Nuestros meses: el calendario gregoriano aplicado hacia atrás, solo para orientar. Sin días bisiestos: el cuarto de
    día que sobra cada año se lo queda el 31 de diciembre. Días de medianoche a medianoche, como hoy. */
const DIAS_ANTES = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334, 365];
const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const inicioNuestro = (y, m) => (m >= 12 ? y + 1 : y + DIAS_ANTES[m] * BE.DIA);
/** Como fmtCursor de base.js, con los meses de verdad: «abr. 33 e.c.» o, sin `fino`, «33 e.c.». */
const fmtMes = (t, fino) => (fino ? `${MESES[mesNuestro(t).m]} ${fmtAnio(Math.floor(t))}` : fmtAnio(Math.floor(t)));
function mesNuestro(t) {
  const y = Math.floor(t), d = (t - y) / BE.DIA;
  let m = 0;
  while (m < 11 && d >= DIAS_ANTES[m + 1]) m++;
  return { anio: y, m, dia: Math.min(DIAS_ANTES[m + 1] - DIAS_ANTES[m], Math.floor(d - DIAS_ANTES[m]) + 1) };
}
const MODOS_MESES = [['ambos', 'Ambos'], ['nuestros', 'Nuestros'], ['hebreos', 'Hebreos']];
const modoMeses = () => L.meses || 'ambos';   // los dos calendarios, también en el móvil: caben, y es lo que pedimos
const AYUDA_NUESTROS = 'Nuestros meses: el calendario gregoriano es de 1582. Aquí se aplica hacia atrás solo para orientar.';
const AYUDA_HEBREOS = 'Meses hebreos: lunares y aproximados, de luna nueva a luna nueva. Los nombres cambian con la época: en cursiva, un nombre de después del exilio que la Biblia de antes no usa. El día hebreo empezaba al ponerse el sol: la franja sombreada ya es el día siguiente.';
const ANACRONICO = 'Va en cursiva porque la Biblia de esa época no le da este nombre.';
const mayus = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const AYUDA_FIESTAS = 'Fiestas del calendario hebreo (tabla B15 de la Biblia de estudio), en su día aproximado.';
/** Enlace a la página del calendario. Lleva la vista actual para que su «Volver al mapa» vuelva aquí. */
function enlaceCalendario(clase, texto, titulo) {
  return `<a class="${clase}" href="calendario.html" data-calendario="1" title="${esc(titulo)}" aria-label="${esc(titulo)}">${esc(texto)}</a>`;
}
/** Fiestas que caen en [a, b]: { nombre, corto, a, b, mes } en el año hebreo de cada una. */
function fiestasEn(a, b) {
  const out = [];
  const cal = BE.calendario();
  for (let y = Math.floor(a - cal.inicio) - 1; y <= Math.ceil(b); y++) {
    for (const M of BE.anioHebreo(y).meses) {
      for (const f of M.mes.fiestas || []) {
        const fa = M.a + (f.desde - 1) * BE.DIA, fb = M.a + (f.hasta ?? f.desde) * BE.DIA;
        if (f.instituida != null && fa < f.instituida) continue;   // antes de instituirse no hay fiesta que pintar
        if (fb > a && fa < b) out.push({ ...f, a: fa, b: fb, mes: M.mes, anio: y, corto: nombreCortoFiesta(f.nombre) });
      }
    }
  }
  return out;
}
/** «Fiesta de las Semanas (Pentecostés)» → «Pentecostés»; «Fiesta de los Panes Sin Levadura» → «Panes Sin Levadura». */
function nombreCortoFiesta(n) {
  const par = n.match(/\(([^)]+)\)/);
  if (par) return par[1];
  const c = n.replace(/^(fiesta|ofrenda|toque|d[ií]a) de (la |las |los |el )?/i, '');
  return c.charAt(0).toUpperCase() + c.slice(1);
}
function medirMeses() {
  const modo = modoMeses();
  const tipos = modo === 'ambos' ? ['nuestros', 'hebreos'] : [modo];
  if (span() < 0.35 && fiestasEn(E.vista[0], E.vista[1]).length) tipos.push('fiestas');
  this.tiposFila = tipos;
  this.filas = tipos.length;
  this.nombres = tipos.map((k) => ({ nuestros: 'Nuestros meses', hebreos: 'Meses hebreos', fiestas: 'Fiestas' })[k]);
  this.cortos = tipos.map((k) => ({ nuestros: 'Nuestros', hebreos: 'Hebreos', fiestas: 'Fiestas' })[k]);
  this.ayudas = tipos.map((k) => ({ nuestros: AYUDA_NUESTROS, hebreos: AYUDA_HEBREOS, fiestas: AYUDA_FIESTAS })[k]);
  this.clases = tipos.map((k) => `carril-mes carril-mes--${k}`);
}
/** Sombra de las horas entre la puesta de sol y nuestra medianoche, a escala de días: el día hebreo iba de una puesta
    de sol a la siguiente (Perspicacia «Día»), así que esas horas ya son el día hebreo siguiente y todavía nuestra fecha
    anterior. La puesta se pone a las 18:00: las horas de luz iban más o menos de seis a seis (el mismo artículo). */
function noches(h) {
  if (!(span() < 0.35) || !BE.calendario().meses.length || modoMeses() === 'nuestros') return '';
  const pxDia = (anchoLinea / span()) * BE.DIA;
  if (pxDia < 4) return '';
  const out = [];
  for (let y = Math.floor(E.vista[0]); y <= Math.floor(E.vista[1]); y++) {
    const k0 = Math.max(0, Math.floor((E.vista[0] - y) / BE.DIA) - 1), k1 = Math.min(365, Math.ceil((E.vista[1] - y) / BE.DIA) + 1);
    for (let k = k0; k <= k1; k++) {
      const a = y + (k + 0.75) * BE.DIA, b = Math.min(y + (k + 1) * BE.DIA, y + 1);
      if (b < E.vista[0] || a > E.vista[1] || b <= a) continue;
      out.push(`<rect x="${xDe(a)}" y="0" width="${Math.max(1, xDe(b) - xDe(a))}" height="${h}"/>`);
    }
  }
  return `<g class="noche-hebrea" aria-hidden="true">${out.join('')}</g>`;
}
/** Los meses (T-19): una fila por calendario, alineadas, y a escala de días una fila de fiestas. Los meses hebreos llevan
    el nombre de su época (Abib antes del exilio, Nisán después); si la Biblia de esa época no les da nombre, el de
    siempre va en cursiva. Nuestros meses van en contorno y los hebreos rellenos y rayados: se distinguen sin color. */
function pintarMeses(partes, c) {
  // Fijado a escala de siglos o milenios serían miles de meses de menos de un píxel: se avisa en su lugar.
  if (anchoLinea / span() / 12 < 3) { partes.push(`<text x="8" y="${c.y + 19}" class="texto-fuera">Acerca la línea para ver los meses</text>`); return; }
  const tipos = c.tiposFila || ['hebreos'];
  const dias = span() < 0.35, pxDia = (anchoLinea / span()) * BE.DIA;
  tipos.forEach((tipo, fila) => {
    const y = c.y + fila * CARRIL;
    if (tipo === 'fiestas') { pintarFiestas(partes, y); return; }
    const cajas = [];
    if (tipo === 'nuestros') {
      for (let anio = Math.floor(E.vista[0]); anio <= Math.floor(E.vista[1]); anio++) {
        for (let m = 0; m < 12; m++) {
          const a = inicioNuestro(anio, m), b = inicioNuestro(anio, m + 1);
          if (b < E.vista[0] || a > E.vista[1]) continue;
          cajas.push({ a, b, k: m, nombre: MESES_LARGOS[m], anio, titulo: `${MESES_LARGOS[m]} de ${fmtAnio(anio)} (nuestro calendario, aplicado hacia atrás)`,
            aviso: `${mayus(MESES_LARGOS[m])} de ${fmtAnio(anio)}, en nuestro calendario, aplicado hacia atrás solo para orientar.` });
        }
      }
    } else {
      const cal = BE.calendario();
      for (let anio = Math.floor(E.vista[0] - cal.inicio) - 1; anio <= Math.ceil(E.vista[1]); anio++) {
        BE.anioHebreo(anio).meses.forEach((M, k) => {
          if (M.b < E.vista[0] || M.a > E.vista[1]) return;
          const nm = BE.nombreMes(M.mes, anio);
          const eq = typeof M.mes.equivale === 'string' ? `, más o menos ${M.mes.equivale}` : '';
          const extra = M.mes.id === 'veadar' ? '\nEl mes que se añadía algunos años.' : '';
          cajas.push({ a: M.a, b: M.b, k, nombre: nm.nombre, anacronico: nm.anacronico, anadido: M.mes.id === 'veadar', anio,
            titulo: `${nm.nombre}: mes hebreo${eq}${nm.anacronico ? ' (nombre de después del exilio)' : ''}${extra}${nm.nota ? `\n${nm.nota}` : ''}`,
            aviso: `${nm.nombre}: mes hebreo${eq}.${extra.replace('\n', ' ')}${nm.anacronico ? ` ${ANACRONICO}${nm.nota ? ` ${nm.nota}` : ''}` : ''}` });
        });
      }
    }
    for (const cj of cajas) {
      const x0 = xDe(cj.a), x1 = xDe(cj.b), w = x1 - x0;
      const libre = Math.min(x1, anchoLinea) - Math.max(x0, 0) - 12;
      const conAnio = `${cj.nombre} de ${fmtAnio(tipo === 'nuestros' ? cj.anio : Math.floor(Math.max(cj.a, E.vista[0])))}`;
      const texto = anchoTexto(conAnio) + 10 <= libre && dias ? conAnio : recortar(cj.nombre, libre);
      const cls = `mes mes--${tipo} mes-${cj.k % 2}${cj.anacronico ? ' anacronico' : ''}${cj.anadido ? ' anadido' : ''}`;
      const tx = Math.max(x0, 0) + 7;
      let numeros = '';
      if (dias) {
        // Días del mes: una marca en cada cambio de día y el número si cabe, sin pisar el nombre.
        const finNombre = texto ? tx + anchoTexto(texto) + 4 : -Infinity;
        const n = Math.round((cj.b - cj.a) / BE.DIA);
        for (let d = 1; d <= n; d++) {
          const ta = cj.a + (d - 1) * BE.DIA, xa = xDe(ta), xm = xDe(ta + BE.DIA / 2);
          if (xa > anchoLinea + 2 || xDe(ta + BE.DIA) < -2) continue;
          if (d > 1 && pxDia >= 5) numeros += `<line x1="${xa}" x2="${xa}" y1="${y + 18}" y2="${y + 24}" class="mes-dia"/>`;
          if (pxDia >= 15 && xm - 6 > finNombre && (pxDia >= 22 || d % 2 === 1)) numeros += `<text x="${xm}" y="${y + 19}" text-anchor="middle" class="mes-num">${d}</text>`;
        }
      }
      // Sin sitio para el nombre (meses en el móvil), tres letras o la inicial, centradas; el nombre entero va en el título.
      let corto = '';
      if (!texto && !dias) {
        const vis = libre + 12, tres = cj.nombre.slice(0, 3);
        corto = vis - 6 >= tres.length * 6.3 ? tres : vis >= 11 ? cj.nombre.charAt(0).toUpperCase() : '';
      }
      const rotulo = texto ? `<text x="${tx}" y="${y + 19}" class="mes-texto">${esc(texto)}</text>`
        : corto ? `<text x="${((Math.max(x0, 0) + Math.min(x1, anchoLinea)) / 2).toFixed(1)}" y="${y + 19}" text-anchor="middle" class="mes-texto mes-texto--corto">${esc(corto)}</text>` : '';
      // Al tocarla, la caja cuyo nombre no se lee entero (o va en cursiva) lo dice en un aviso: en el móvil no hay título.
      const avisar = !texto || texto !== cj.nombre && texto !== conAnio || cj.anacronico;
      partes.push(`<g class="${cls}"${avisar ? ` data-aviso="${esc(cj.aviso)}"` : ''}><title>${esc(cj.titulo)}</title><rect x="${x0}" y="${y + 6}" width="${Math.max(1, w - 1)}" height="18" rx="4" class="mes-caja"/>${cj.anadido || tipo === 'hebreos' ? `<rect x="${x0}" y="${y + 6}" width="${Math.max(1, w - 1)}" height="18" rx="4" fill="url(#p-hebreo)" pointer-events="none"/>` : ''}${numeros}${rotulo}</g>`);
    }
  });
}
/** Fiestas (B15) a escala de días: un tramo por fiesta, del día en que empieza al día en que acaba. Una fiesta dentro
    de otra (la ofrenda de las primicias, el 16 de nisán, dentro de los Panes Sin Levadura) va encima. El rótulo va
    dentro si cabe, si no a un lado, y si no queda sitio se lee al pasar por encima. */
function pintarFiestas(partes, y) {
  const fs = fiestasEn(E.vista[0], E.vista[1]).map((f) => ({ ...f, x0: xDe(f.a), x1: xDe(f.b) }))
    .sort((p, q) => (q.x1 - q.x0) - (p.x1 - p.x0) || p.x0 - q.x0);
  const puestos = [];
  for (const f of fs) {
    const w = f.x1 - f.x0;
    const dentro = fs.filter((o) => o !== f && o.x0 >= f.x0 && o.x1 <= f.x1);
    const titulo = `${f.nombre} · ${f.desde === (f.hasta ?? f.desde) ? `${f.desde}` : `del ${f.desde} al ${f.hasta}`} de ${BE.nombreMes(f.mes, f.anio).nombre.toLowerCase()} (fecha aproximada)`;
    partes.push(`<g class="fiesta"><title>${esc(titulo)}</title><rect x="${f.x0}" y="${y + 6}" width="${Math.max(3, w - 1)}" height="18" rx="5" class="fiesta-caja"/></g>`);
    f.titulo = titulo; f.dentro = dentro;
  }
  // Rótulos: primero las fiestas largas, en el hueco libre de su tramo (sin las que lleva dentro); después las cortas.
  const rot = [];
  const libre = (a, ancho) => !puestos.some(([c, d]) => a < d + 4 && a + ancho > c - 4);
  for (const f of fs) {
    const huecos = [];
    let x = Math.max(f.x0, 0) + 6;
    for (const o of [...f.dentro].sort((p, q) => p.x0 - q.x0)) { if (o.x0 > x) huecos.push([x, o.x0 - 4]); x = Math.max(x, o.x1 + 4); }
    huecos.push([x, Math.min(f.x1, anchoLinea) - 4]);
    // Fuera de su tramo no puede pisar otra fiesta, salvo la que la contiene.
    const fuera = (a, ancho) => a >= 0 && a + ancho <= anchoLinea && libre(a, ancho)
      && !fs.some((o) => o !== f && !f.dentro.includes(o) && !(o.x0 <= f.x0 && o.x1 >= f.x1) && a < o.x1 && a + ancho > o.x0);
    const opciones = [];
    for (const t of [f.nombre, f.corto]) for (const [a, b] of huecos) opciones.push([t, a, b - a >= anchoTexto(t), '']);
    for (const t of [f.nombre, f.corto]) for (const a of [f.x1 + 4, f.x0 - 4 - anchoTexto(t)]) opciones.push([t, a, true, ' fiesta-texto--fuera', true]);
    const op = opciones.find(([t, a, cabe, , esFuera]) => cabe && (esFuera ? fuera(a, anchoTexto(t)) : libre(a, anchoTexto(t))));
    if (!op) continue;
    const [t, a, , clase] = op;
    puestos.push([a, a + anchoTexto(t)]);
    rot.push(`<text x="${a}" y="${y + 19}" class="fiesta-texto${clase}">${esc(t)}</text>`);
  }
  partes.push(`<g class="fiesta-rotulos" aria-hidden="true">${rot.join('')}</g>`);
}

// ---------------------------------------------------------------------------
// Eje: años sin año cero (C-12), meses y días hebreos
// ---------------------------------------------------------------------------
const PASOS_ANIO = [1000, 500, 200, 100, 50, 20, 10, 5, 2, 1];
/** Posiciones t de los múltiplos de `paso` en años de calendario: los a.e.c. se cuentan hacia atrás (600 a.e.c. = −599),
    así las marcas caen en años redondos a los dos lados del cero y no aparece un «año 0». */
function multiplos(paso, a, b) {
  const out = [];
  if (b >= 1) for (let L = Math.max(1, Math.ceil(Math.max(a, 1) / paso)) * paso; L <= b; L += paso) out.push(L);
  if (a <= 0) {
    const Lmin = 1 - Math.min(b, 0), Lmax = 1 - a;
    for (let L = Math.ceil(Lmin / paso) * paso; L <= Lmax; L += paso) out.push(1 - L);
  }
  return out.sort((x, y) => x - y);
}
let axisTransform;
function marcasEje(pxAnio) {
  axisTransform = '';
  const out = [];
  const [a, b] = E.vista;
  const fs = fsAxis();
  const ejeH = Math.max(EJE, cabAlto);
  // Las marcas cortas ocupan los 9 px inferiores de ejeH: los años van siempre por encima, sin tocarlas.
  const ty = Math.round(Math.min(ejeH - 9 - Math.ceil(fs * 0.25), Math.max(fs + 1, (ejeH - 9) / 2 + fs * 0.25)));
  // Un rótulo que pisaría al anterior («ene. 1513 a.e.c.» antes de «feb.») se queda sin texto; la marca sí se dibuja.
  // Esa marca se queda corta, debajo del rótulo: entera, lo cruzaba.
  let finRotulo = -Infinity;
  const anchoRotulo = (n) => n * fs * 0.56;
  // El paso se elige para que quepa el rótulo más largo («4000 a.e.c.») con la letra que haya: con la letra grande cabía
  // uno sí y otro no, y al avanzar la vista cambiaba cuál.
  const hueco = Math.max(70, Math.round(anchoRotulo(11)) + 6);
  const mayorTick = (x, texto) => {
    const cabe = x + 5 >= finRotulo + 6;
    if (cabe) finRotulo = x + 5 + anchoRotulo(texto.length);
    rejilla.push(x);
    out.push(`<line x1="${x}" x2="${x}" y1="${cabe ? 0 : ejeH - 9}" y2="${ejeH}" class="tick-mayor"/>${cabe ? `<text x="${x + 5}" y="${ty}" class="tick-texto">${esc(texto)}</text>` : ''}`);
  };
  const menorTick = (x) => out.push(`<line x1="${x}" x2="${x}" y1="${ejeH - 6}" y2="${ejeH}" class="tick-menor"/>`);
  if (span() < 0.35 && BE.calendario().meses.length) {
    // Días: marca mayor el 1, 8, 15 y 22 de cada mes; menor, cada día. Los días del calendario que va primero: los
    // hebreos empiezan al ponerse el sol, los nuestros a medianoche.
    const marcar = (t, d, nombre) => {
      if (t < a - BE.DIA || t > b + BE.DIA) return;
      if ((d - 1) % 7 === 0 && d < 29) mayorTick(xDe(t), `${d} ${nombre}`);
      else if (pxAnio * BE.DIA >= 5) menorTick(xDe(t));
    };
    if (modoMeses() === 'nuestros') {
      for (let anio = Math.floor(a); anio <= Math.floor(b); anio++) {
        for (let m = 0; m < 12; m++) for (let d = 1; d <= DIAS_ANTES[m + 1] - DIAS_ANTES[m]; d++) marcar(inicioNuestro(anio, m) + (d - 1) * BE.DIA, d, MESES[m]);
      }
    } else {
      const cal = BE.calendario();
      for (let anio = Math.floor(a - cal.inicio) - 1; anio <= Math.ceil(b); anio++) {
        for (const M of BE.anioHebreo(anio).meses) {
          const nombre = BE.nombreMes(M.mes, anio).nombre.toLowerCase();
          for (let d = 1; M.a + (d - 1) * BE.DIA < M.b - BE.DIA / 2; d++) marcar(M.a + (d - 1) * BE.DIA, d, nombre);
        }
      }
    }
  } else if (pxAnio * 1 < hueco) {
    // Años: la marca mayor es el paso más fino que deja sitio a cada etiqueta (70 px con la letra normal).
    const mayor = [...PASOS_ANIO].reverse().find((p) => p * pxAnio >= hueco) || 1000;
    const menor = [mayor / 10, mayor / 5, mayor / 2].find((p) => p >= 1 && Number.isInteger(p) && p * pxAnio >= 6);
    const mayores = multiplos(mayor, a - mayor, b + mayor);
    // Year ticks share one translation until the next tick enters the view.
    const origin = mayores[0] ?? Math.floor(a);
    const offset = t => (t - origin) * pxAnio;
    axisTransform = `translate(${xDe(origin)} 0)`;
    if (menor) {
      const set = new Set(mayores);
      for (const t of multiplos(menor, a - menor, b + menor)) if (!set.has(t)) menorTick(offset(t));
    }
    for (const t of mayores) mayorTick(offset(t), fmtAnio(t));
    // El paso de a.e.c. a e.c. se marca con «1 e.c.» si hay sitio.
    if (mayor >= 10 && a < 1 && b > 1 && mayores.every((t) => Math.abs(xDe(t) - xDe(1)) > hueco - 7)) { finRotulo = -Infinity; mayorTick(offset(1), '1 e.c.'); }
  } else {
    // Años con meses (v0): de 5 en 5 años hasta mes a mes.
    const pasos = [5, 2, 1, 0.5, 0.25, 1 / 12];
    let mayor = pasos.find((p, i) => (p * pxAnio < hueco ? false : (i === pasos.length - 1 || pasos[i + 1] * pxAnio < hueco))) || 1 / 12;
    if (mayor * pxAnio < hueco) mayor = pasos.find((p) => p * pxAnio >= hueco) || 5;
    const menor = mayor >= 5 ? 1 : mayor >= 1 ? (pxAnio > 140 ? 1 / 12 : 0.25) : 1 / 12;
    const inicio = Math.floor(a / menor) * menor;
    for (let t = inicio; t <= b + menor; t += menor) {
      const tt = Math.round(t * 12) / 12;
      const yy = Math.floor(tt + 1e-9);
      const x = xDe(inicioNuestro(yy, Math.round((tt - yy) * 12)));   // el mes empieza donde empieza en la fila «Nuestros meses»
      const esMayor = Math.abs(tt / mayor - Math.round(tt / mayor)) < 1e-6;
      if (esMayor) {
        const y = Math.floor(tt + 1e-9), mes = Math.round((tt - y) * 12);
        mayorTick(x, mayor >= 1 ? fmtAnio(y) : (mes === 0 ? `${MESES[0]} ${fmtAnio(y)}` : MESES[mes]));
      } else menorTick(x);
    }
  }
  return out.join('');
}

// ---------------------------------------------------------------------------
// Regla (T-15), bucle (T-12) y marcadores (T-14)
// ---------------------------------------------------------------------------
/** Duración legible de d años, en la unidad que tenga sentido. La resta en años astronómicos ya no cuenta el año cero. */
function duracion(d) {
  d = Math.abs(d);
  const dias = Math.round(d / BE.DIA);
  if (dias < 1) return 'menos de un día';
  if (dias < 60) return `${dias} ${dias === 1 ? 'día' : 'días'}`;
  const meses = Math.round(d * 12);
  if (meses < 24) return `${meses} meses`;
  const anios = Math.round(d);
  return `${Math.abs(d - anios) < 0.05 ? '' : 'unos '}${anios} años`;
}
/** El año, el mes o el día en que cae una fecha, según la escala, por su mitad: un extremo de la regla es de todo él. */
function ajustar(t) {
  const s = span(), y = Math.floor(t);
  if (s > 20) return y + 0.5;
  if (s > 1.5) { const { m } = mesNuestro(t); return (inicioNuestro(y, m) + inicioNuestro(y, m + 1)) / 2; }
  return Math.min(y + (Math.floor((t - y) / BE.DIA) + 0.5) * BE.DIA, y + 1 - 1e-6);
}
/** Un año entero sigue siéndolo al acercar la línea: no gana un mes que nadie señaló. */
const textoFecha = (t) => {
  const s = span();
  if (s > 20 || esAnioEntero(t)) return fmtAnio(Math.floor(t + 1e-6));
  return s > 1.5 ? fmtMes(t + 1e-6, true) : `${mesNuestro(t + 1e-6).dia} ${fmtMes(t + 1e-6, true)}`;
};
/** Lo que mide la regla. Entre dos años enteros, la resta de los dos: los años astronómicos ya no cuentan un año cero. */
function textoRegla([a, b]) {
  const anios = span() > 20 || (esAnioEntero(a) && esAnioEntero(b)), n = Math.floor(b + 1e-6) - Math.floor(a + 1e-6);
  return `${textoFecha(a)} → ${textoFecha(b)}: ${!anios ? duracion(b - a) : n ? `${n} ${n === 1 ? 'año' : 'años'}` : 'el mismo año'}`;
}
/** Lo medido con la regla, si cae en la vista: [a, b]. */
function reglaVista() {
  if (!L.regla) return null;
  const [a, b] = [Math.min(...L.regla), Math.max(...L.regla)];
  return b < E.vista[0] || a > E.vista[1] ? null : [a, b];
}
/** La banda de lo medido, detrás de las marcas y de arriba abajo de los carriles. */
function reglaEnFondo(h) {
  const r = reglaVista();
  if (!r) return '';
  const x0 = xDe(r[0]), x1 = xDe(r[1]);
  return `<g class="regla"><rect x="${x0}" y="0" width="${Math.max(1, x1 - x0)}" height="${h}" class="regla-banda"/>
    <line x1="${x0}" x2="${x0}" y1="0" y2="${h}" class="regla-borde"/><line x1="${x1}" x2="${x1}" y1="0" y2="${h}" class="regla-borde"/></g>`;
}
/** Lo que mide, en la regla de arriba, con su botón para quitarla. */
function reglaEnRegla() {
  const r = reglaVista();
  if (!r) return '';
  const x0 = xDe(r[0]), x1 = xDe(r[1]);
  const texto = textoRegla(r);
  const w = anchoTexto(texto) + 30;
  const lx = clamp((x0 + x1) / 2 - w / 2, 2, anchoLinea - w - 2);
  return `<g class="regla"><rect x="${lx}" y="3" width="${w}" height="20" rx="10" class="regla-etiqueta"/><text x="${lx + 10}" y="17" class="regla-texto">${esc(texto)}</text>
    <g class="regla-quitar" data-linea="quitar-regla" role="button" tabindex="0" aria-label="Quitar la regla"><title>Quitar la regla</title><circle cx="${lx + w - 11}" cy="13" r="7"/><path d="M${lx + w - 14} 10l6 6m0-6-6 6"/></g></g>`;
}
const bordesBucle = () => (L.bucle ? [[L.bucle[0], 1], [L.bucle[1], -1]].filter(([t]) => t >= E.vista[0] && t <= E.vista[1]) : []);
function bucleEnRegla() {
  return bordesBucle().map(([t, lado]) => { const x = xDe(t); return `<path d="M${x + lado * 6} ${EJE - 8}h${-lado * 6}v8" class="bucle-marca"><title>Bucle de ${esc(textoFecha(L.bucle[0]))} a ${esc(textoFecha(L.bucle[1]))}</title></path>`; }).join('');
}
function bucleEnFondo(h) {
  return bordesBucle().map(([t]) => { const x = xDe(t); return `<line x1="${x}" x2="${x}" y1="0" y2="${h}" class="bucle-marca"/>`; }).join('');
}
/** El tramo de lo elegido, como una raya al pie de la regla: se ve aunque su carril quede más abajo. */
function selEnRegla() {
  const selT = BE.selTexto(E.sel);
  if (!selT) return '';
  const out = [];
  for (const c of carrilesVista) {
    if (c.tipo === 'meses') continue;
    for (const it of marcasDe(c).items) {
      if (it.sel !== selT || it.secular) continue;
      const a = xDe(it.shape === 'moment' ? it.w0 : it.start), b = xDe(it.shape === 'moment' ? it.w1 : it.end);
      const x0 = clamp(a, -4, anchoLinea + 4), x1 = clamp(Math.max(b, a + 3), -4, anchoLinea + 4);
      if (x1 > 0 && x0 < anchoLinea) out.push(`<rect x="${x0}" y="${EJE - 4}" width="${Math.max(3, x1 - x0)}" height="4" rx="2" class="sel-regla"/>`);
    }
  }
  return out.join('');
}
const CLAVE_MARCAS = 'biblical-atlas:marcadores';
function marcadores() { try { return JSON.parse(localStorage.getItem(CLAVE_MARCAS) || '[]'); } catch { return []; } }
function guardarMarcadores(ms) { try { localStorage.setItem(CLAVE_MARCAS, JSON.stringify(ms)); } catch { BE.avisar('Este navegador no deja guardar marcadores.'); } }
function nuevoMarcador() {
  const ms = marcadores();
  const f = fechaVisible(E.t, { fina: true });
  const nombre = `${f.c}${f.primera}${E.sel ? ` · ${BE.nombreSel(E.sel)}` : ''}`;
  ms.push({ t: +E.t.toFixed(4), sel: E.sel ? BE.selTexto(E.sel) : null, nombre });
  guardarMarcadores(ms);
  BE.avisar(`Marcador guardado: ${nombre}`);
  sucio.linea = true; programar();
}
function irAMarcador(i) {
  const m = marcadores()[i];
  if (!m) return;
  const sel = m.sel ? BE.parseSel(m.sel) : null;
  if (sel && BE.selTexto(sel) !== BE.selTexto(E.sel)) BE.seleccionar(sel, { mover: false });
  setT(m.t); BE.asegurarVisible(m.t, true);
}
function pintarMarcadores() {
  return marcadores().map((m, i) => {
    if (m.t < E.vista[0] || m.t > E.vista[1]) return '';
    const x = xDe(m.t);
    return `<path d="M${x - 5} 0h10l-5 7z" class="marcador" data-marcador="${i}" role="button" tabindex="0" aria-label="Marcador: ${esc(m.nombre)}"><title>Marcador: ${esc(m.nombre)}</title></path>`;
  }).join('');
}

// ---------------------------------------------------------------------------
// Cursor
// ---------------------------------------------------------------------------
const telefono = matchMedia('(max-width: 760px)');
const estrecha = () => telefono.matches;
const CURSIVA_CHIP = 'En cursiva: nombre de después del exilio; la Biblia de esa época no llama así a ese mes.';
/** Un año entero: el sitio lo pone siempre a mitad («Ir a 1 a.e.c.», un suceso con solo el año). Ese medio año no es una
    fecha: ni el mes ni el día en que cae se dicen. */
const esAnioEntero = (t) => Math.abs(t - Math.floor(t) - 0.5) < 1e-6;
/** La fecha de lo elegido mientras el cursor sigue donde lo puso elegirlo: { desde, hasta, aprox, detalle }, o null si no
    hay nada elegido, no tiene fecha o alguien movió el cursor. Un viaje y un periodo dan solo si es aproximada: el cursor
    va a su comienzo. */
let cacheElegida = null, puesta = null;   // puesta: { sel, t }, dónde dejó el cursor un clic en una marca
function fechaElegida(t = E.t) {
  const selT = BE.selTexto(E.sel);
  if (!selT || E.sinFecha) return null;
  if (cacheElegida?.selT !== selT || cacheElegida.D !== BE.D) {
    const { tipo, id } = E.sel;
    let f = null, m = null;
    if (tipo === 'evento') { const e = BE.D.eventos.find((x) => x.id === id); f = e?.fecha; m = e && BE.momentoEvento(e); }
    else if (tipo === 'carta') { const c = BE.D.cartas.find((x) => x.id === id); f = c?.fecha; m = c && BE.momentoCarta(c); }
    else if (tipo === 'parada') { const p = BE.buscaParada(id); f = p && (p.fecha || p.p?.fecha || { aprox: true }); m = p && BE.momentoDe(E.sel); }
    else if (tipo === 'viaje') { const v = BE.D.viajes.find((x) => x.id === id); f = v && { aprox: v.fecha?.aprox }; m = v && BE.momentoDe(E.sel); }
    else if (tipo === 'periodo') { const p = BE.D.periodos.find((x) => x.id === id), a = p && BE.inicioPeriodo(p); f = p && { aprox: p.fecha?.aprox }; m = a == null ? null : a + 0.01; }
    cacheElegida = { selT, D: BE.D, f, t: m };
  }
  const c = cacheElegida;
  // La dirección guarda t con cuatro decimales: al volver a ella el cursor sigue en su sitio.
  const suya = (c.t != null && Math.abs(t - c.t) < 6e-5) || (puesta?.sel === selT && Math.abs(t - puesta.t) < 6e-5);
  return c.f && suya ? c.f : null;
}
/** Los años de una fecha: «740 a.e.c.» o, si son varios, «740-732 a.e.c.». */
function textoAnios(f, t) {
  const a = f.desde ?? f.hasta ?? Math.floor(t), b = f.hasta ?? a;
  if (a === b) return fmtAnio(a);
  if (a > 0) return `${a}-${b} e.c.`;
  return b <= 0 ? `${1 - a}-${1 - b} a.e.c.` : `${fmtAnio(a)} - ${fmtAnio(b)}`;
}
/** La fecha de arriba, la única que leen la barra, la bandera del cursor, el panel de la fecha y los marcadores. Dice lo
    que se sabe y nada más: con algo elegido, su fecha, con mes o día solo si la fuente los da y con «c.» solo si es
    aproximada; con el cursor movido a mano, el año o, de cerca, el mes y el día del calendario, que es aproximado («c.»).
    `precision`: «year», «month» o «day». `primera` es la que manda (con su año); `segunda`, la del otro calendario, sin
    año: en hebreo la equivalencia de la tabla B15 («marzo-abril»), en nuestro calendario el día o el mes hebreo.
    `anacronico`: el nombre hebreo no es de esa época. `fina`: con toda la precisión que tenga, a cualquier escala. */
function fechaVisible(t = E.t, { corto = false, fina = false } = {}) {
  const f = fechaElegida(t), s = span(), d = f?.detalle;
  const LEVELS = ['year', 'month', 'day'];
  const porEscala = !BE.calendario().meses.length ? 0 : s < 0.35 ? 2 : s < 4 ? 1 : 0;
  const porFecha = f ? (d?.mes ? (d.dia ? 2 : 1) : 0) : esAnioEntero(t) ? 0 : 2;
  const nivel = fina && f ? porFecha : Math.min(porEscala, porFecha);
  const out = { precision: LEVELS[nivel], elegida: !!f, segunda: '', anacronico: false };
  if (!nivel) return { ...out, c: f?.aprox ? 'c. ' : '', primera: f ? textoAnios(f, t) : fmtAnio(Math.floor(t)) };
  const dias = nivel === 2, y = Math.floor(t), nuestros = modoMeses() === 'nuestros';
  out.c = f && !f.aprox && !nuestros ? '' : 'c. ';
  const h = BE.diaHebreo(t), n = mesNuestro(t);
  const mesH = nombresDelMes(h, corto).toLowerCase();   // sin abreviar: «abi.» o «kis.» no los reconoce nadie, y el más largo tiene seis letras
  const mesN = corto ? MESES[n.m] : MESES_LARGOS[n.m];
  const de = corto ? ' ' : ' de ';
  const nuestro = dias ? `${n.dia}${de}${mesN}` : mesN;
  if (nuestros) return { ...out, primera: `${nuestro}${de}${fmtAnio(y)}`, segunda: dias ? `${h.dia} de ${mesH}` : mesH, anacronicoSegunda: h.anacronico };
  const eq = typeof h.mes.equivale === 'string' ? h.mes.equivale : nuestro;
  return { ...out, primera: `${dias ? `${h.dia}${de}` : ''}${mesH}${de}${fmtAnio(y)}`, segunda: eq, anacronico: h.anacronico };
}
/** «Tisri (etanim)»: el nombre de siempre, que es el que usan los sucesos, y entre paréntesis el que la Biblia le da en esa
    época, si es otro. En corto, solo el de siempre. */
function nombresDelMes(h, corto = false) {
  const siempre = h.mes.nombre || h.nombre;
  return corto || !h.nombre || norm(h.nombre) === norm(siempre) ? siempre : `${siempre} (${h.nombre.toLowerCase()})`;
}
BE.nombresDelMes = nombresDelMes;
/** Los momentos de los puntos de la línea plegada: a los que llevan «anterior» y «siguiente». De lo que sigues, sus pasos; de
    un suceso, los demás sucesos (sucesoVecino); de lo demás, BE.hitos. Los que caen a menos de 7 px del anterior no se
    dibujan, y se deciden por su fecha, no por su sitio: al deslizarse la vista son siempre los mismos. */
let puntos = { de: [], ts: [] };
function momentosDePuntos() {
  const f = BE.follow.now, de = [BE.D, BE.chunks.loaded.length, f ? f.items : BE.selTexto(E.sel), E.resaltado, span(), anchoLinea];
  if (de.some((x, i) => x !== puntos.de[i])) {
    const ts = (f ? f.items.map((x) => x.t) : E.sel?.tipo === 'evento' ? BE.D.eventos.map(BE.momentoEvento) : BE.hitos()).filter((t) => t != null).sort((a, b) => a - b);
    const hueco = (7 / anchoLinea) * span();
    let fin = -Infinity;
    puntos = { de, ts: ts.filter((t) => t - fin >= hueco && ((fin = t), true)) };
  }
  return puntos.ts;
}
function pintarPuntos(g, x, rotulo) {
  const y = cabAlto - 13;
  let html = '';
  for (const t of momentosDePuntos()) {
    const px = xDe(t);
    if (px >= 4 && px <= anchoLinea - 4) html += `<circle cx="${px.toFixed(1)}" cy="${y}" r="3.2" class="punto${t <= E.t + 1e-3 ? ' punto--ya' : ''}"/>`;
  }
  g.innerHTML = `${html}<line x1="${x}" x2="${x}" y1="${y - 7}" y2="${cabAlto}" class="cursor-linea"/><circle cx="${x}" cy="${y}" r="6.5" class="punto--aqui"/>`;
  const b = $('#linea-fecha');
  if (b.firstElementChild.textContent === rotulo) return;
  b.firstElementChild.textContent = $('#linea-fecha-fija').textContent = rotulo;
  b.setAttribute('aria-label', BE.t('line.openDate', '{date}: abrir la línea de tiempo', { date: rotulo }));
}
function pintarCursor() {
  const g = $('#linea-cursor');
  if (!g) return;
  const x = xDe(E.t);
  const quien = E.sel?.tipo === 'persona' && BE.PERS[E.sel.id] ? E.sel.id : 'pablo';
  const w = BE.donde(quien, E.t);
  const fc = fechaVisible(E.t, { corto: estrecha() });
  const fs = fsAxis();
  // Solo la fecha: quién está dónde lo dicen la ficha y «Ahora mismo», y aquí tapaba los años de al lado.
  const entera = `${fc.c}${fc.primera}`, rotulo = entera.replace(/ \([^)]*\)/, '');
  const anchoB = Math.min(anchoLinea - 4, anchoTexto(rotulo, fs) + 14);
  const bx = clamp(x - anchoB / 2, 0, Math.max(0, anchoLinea - anchoB));
  bandera = { x: bx, w: anchoB };
  if (plegada()) pintarPuntos(g, x, rotulo);
  else {
    const altoB = Math.max(20, Math.min(cabAlto - 2, Math.ceil(fs * 1.55)));
    const by = Math.max(1, Math.round((cabAlto - altoB) / 2));
    const ty = Math.round(by + altoB / 2 + fs * 0.36);
    let banda = '';
    if (w?.estimada && w.banda) {
      const b0 = xDe(w.banda[0]), b1 = xDe(w.banda[1]);
      banda = `<rect x="${b0}" y="0" width="${Math.max(0, b1 - b0)}" height="${Math.max(1, altoFilas)}" fill="url(#p-rayas)" class="banda-incierta"><title>Orden cierto, fecha aproximada</title></rect>`;
    }
    // En el fondo, la línea del cursor de arriba abajo de los carriles (detrás de las marcas); en la regla, su bandera.
    const gf = $('#fondo-cursor');
    if (gf) gf.innerHTML = `${banda}<line x1="${x}" x2="${x}" y1="0" y2="${Math.max(1, altoFilas)}" class="cursor-linea"/>`;
    g.innerHTML = `<line x1="${x}" x2="${x}" y1="0" y2="${cabAlto}" class="cursor-linea"/>
      <rect x="${bx}" y="${by}" width="${anchoB}" height="${altoB}" rx="5" class="cursor-bandera"/><text x="${bx + anchoB / 2}" y="${ty}" text-anchor="middle" class="cursor-texto${tonos('var(--gold)').texto}">${esc(rotulo)}</text>`;
  }
  for (const k of carrilesVista) { const s = k.tipo === 'meses' && carrilEls.get(k.id)?.cursor; if (s) { s.style.left = `${x}px`; s.hidden = x < 0 || x > anchoLinea; } }
  const pista = $('#pista');
  pista.setAttribute('aria-valuenow', E.t.toFixed(2));
  // Un lector de pantalla sí oye quién está dónde: ahí no tapa nada. «Juan, el apóstol en Patmos» se lee mal: la aclaración
  // va entre paréntesis. Con algo sin fecha elegido (E.sinFecha) el lugar sería de otro suceso.
  const nombre = (BE.PERS[quien]?.nombre || 'Pablo').replace(/^([^,]+), (.+)$/, '$1 ($2)');
  const lugar = w && !E.sinFecha ? ` · ${w.passBy ? BE.t('stop.personPasses', '{person} pasa junto a {place}', { person: nombre, place: w.en.lugar.nombre }) : `${nombre} ${w.parada ? 'en' : 'hacia'} ${(w.parada ? w.en : w.sig).lugar.nombre}`}` : '';
  pista.setAttribute('aria-valuetext', entera + lugar);
  const pw = BE.dondeEsta(E.t);
  const valor = `${fc.c}${fc.anacronico ? `<i>${esc(fc.primera)}</i>` : esc(fc.primera)}`;
  if ($('#fecha-valor').innerHTML !== valor) $('#fecha-valor').innerHTML = valor;
  const otra = $('#fecha-otra');
  if (otra) {
    const txt = fc.segunda || '';
    if (otra.textContent !== txt) otra.textContent = txt;
    otra.hidden = !txt;
    otra.classList.toggle('anacronico', !!fc.anacronicoSegunda);
    otra.title = !txt ? '' : modoMeses() === 'nuestros' ? `Fecha hebrea aproximada.${fc.anacronicoSegunda ? ` ${CURSIVA_CHIP}` : ''}` : 'Nuestros meses, aproximados: el calendario gregoriano es de 1582 y aquí solo orienta';
  }
  // La cronología va en el texto emergente de la fecha, no en una pista visible: es jerga para quien lee.
  const ayuda = `${!(fc.elegida && !fc.c) && (pw?.estimada || BE.relatoEn?.(E.t)) ? 'Fecha estimada: sabemos el orden del relato, no el día. ' : ''}${fc.anacronico ? `${CURSIVA_CHIP} ` : ''}Fechas según la cronología de la Traducción del Nuevo Mundo. Pulsa para ir a otra fecha.`;
  if ($('#fecha-valor').title !== ayuda) $('#fecha-valor').title = ayuda;
  // Edad en la fecha, solo con base (T-18).
  document.querySelectorAll('#linea-filas [data-edad]').forEach((el) => {
    const e = BE.edad(el.dataset.edad, E.t);
    const txt = e ? ` · ${e.texto}` : '';
    if (el.textContent !== txt) { el.textContent = txt; el.title = e ? `Según su nacimiento: ${e.nacimiento}` : ''; }
  });
  ponerIrSelDeLado();
}

// ---------------------------------------------------------------------------
// Ir a una fecha (el panel de la fecha, datepicker.js, llama a BE.irA)
// ---------------------------------------------------------------------------
/** Lleva el cursor a t y, si la escala es muy lejana, acerca a décadas (o a días si la fecha es de un día). */
function irA(t, escala) {
  setT(t);
  const s = escala || (span() > 60 ? 40 : span());
  const v0 = clamp(t - s * 0.4, BE.T_MIN, BE.T_MAX - s);
  E.vista = [v0, v0 + s];
  sucio.linea = true; programar();
}

// ---------------------------------------------------------------------------
// Zoom, menú de la línea y carriles
// ---------------------------------------------------------------------------
function zoomEn(factor, tAncla) {
  const s = clamp(span() * factor, SPAN_MIN, spanMax());
  const f = (tAncla - E.vista[0]) / span();
  let v0 = tAncla - f * s;
  v0 = clamp(v0, BE.T_MIN, BE.T_MAX - s);
  E.vista = [v0, v0 + s];
  sucio.linea = true; programar();
}
/** Encuadra [a, b] con un margen: el tramo ocupa la fracción `ocupa` de la vista, centrado. */
function encuadrarTiempo(a, b, ocupa = 1 / 1.08) {
  const s = clamp((b - a) / ocupa, SPAN_MIN, spanMax());
  const v0 = clamp((a + b) / 2 - s / 2, BE.T_MIN, BE.T_MAX - s);
  E.vista = [v0, v0 + s];
  sucio.linea = true; programar();
}
/** La línea abre alta en la pantalla ancha de 1000 px de alto o más; en una más baja abre normal. A 1440 × 900 la línea
    alta dejaba al mapa 282 px, casi todos bajo la leyenda y «Mientras tanto»: un recorrido abierto desde la portada no
    enseñaba mapa. En una tableta de pie, tampoco: el mapa y la ficha ya se reparten el alto. */
const altaDeInicio = () => (telefono.matches ? abierta : innerHeight >= 1000 && innerWidth > innerHeight);
/** En el teléfono la línea no tiene un alto normal y otro grande: está plegada, en una raya al pie, o abierta (L.grande), y se
    abre y se pliega a mano. El teléfono lo recuerda en `abierta`; un enlace con linea=grande la abre sin cambiarlo. La clase
    be-linea-plegada la pone antes de pintar pref-init.js, y solo cuenta en la pantalla estrecha (linea.css). */
const CLAVE_ABIERTA = 'biblical-atlas:pref:linea-abierta';
let abierta = false;
try { abierta = localStorage.getItem(CLAVE_ABIERTA) === '1'; } catch { /* sin almacenamiento */ }
const plegada = () => telefono.matches && document.documentElement.classList.contains('be-linea-plegada');
const lineaAbierta = () => telefono.matches && L.grande;
/** Lo que «Ahora mismo» o la presentación devolverán al cerrarse mientras tienen la línea plegada (prestarLinea): si estaba
    abierta. Si no, null. */
let prestada = null;
/** Quién había en un lugar (la sincronía) ocupa la línea: mientras se ve, no está plegada, y lo que tapa no toma el foco.
    «Ahora mismo» la pliega con ella. Plegada, las filas se olvidan: al abrirla se reparten y enseñan la de lo elegido, como si
    se acabara de elegir (pintarFilas). */
function plegarLinea() {
  const sinc = prestada == null && $('#app').classList.contains('con-sincronia');
  document.documentElement.classList.toggle('be-linea-plegada', !L.grande && !sinc);
  for (const tapado of ['#linea-cuerpo', '#linea-ir-sel']) $(tapado).inert = sinc;
  if (plegada()) { carrilesVista = []; ultimaSel = paradaVista = ''; }
}
/** El botón de alto: en la pantalla ancha sube y baja la línea; en el teléfono, donde solo se ve con ella abierta, la pliega. */
let altoDeSiempre = null;
function nombrarAlto() {
  const b = $('#linea-alto');
  altoDeSiempre ??= { 'aria-label': b.getAttribute('aria-label'), title: b.title };
  const cerrar = BE.t('line.close', 'Plegar la línea de tiempo');
  for (const [k, v] of Object.entries(altoDeSiempre)) b.setAttribute(k, telefono.matches ? cerrar : v);
  if (telefono.matches) b.setAttribute('aria-expanded', 'true'); else b.removeAttribute('aria-expanded');
}
/** Con el grafo o la conexión encima del mapa, la línea alta de inicio les deja su sitio (linea.css); pedida con la T,
    el botón o el menú, se ve alta también con ellos. */
const grafoEncima = () => !!document.querySelector('.mapa > :is(.vista-grafo, .vista-conexion):not([hidden])');
const grandeVista = () => L.grande && (telefono.matches || L.pedida || !grafoEncima());
function ponerGrande(on, pedida = false, presta = null) {
  const foco = document.activeElement, cambia = on !== L.grande || prestada !== presta;
  prestada = presta;
  if (telefono.matches && pedida) {
    abierta = on;
    try { localStorage.setItem(CLAVE_ABIERTA, on ? '1' : '0'); } catch { /* sin almacenamiento */ }
  }
  if (telefono.matches && !on) { cerrarMenu(); if (L.modoRegla) salirDeRegla(); }
  const poner = () => {
    L.grande = on;
    L.pedida = on && pedida;
    $('#app').classList.toggle('linea-grande', on);
    $('#app').classList.toggle('linea-pedida', L.pedida);
    plegarLinea();
  };
  if (telefono.matches && cambia) {
    BE.mapa.sinPerderElCentro(poner);
    if (on) { hold = null; BE.asegurarVisible(E.t, false); }
    sucio.linea = sucio.etiquetas = true; programar();
    // El botón que se ha pulsado ya no se ve: el foco pasa al que hace lo contrario.
    if (foco !== document.body && $('#linea').contains(foco) && !foco.checkVisibility()) $(on ? '#linea-alto' : '#linea-fecha').focus({ preventScroll: true });
  } else poner();
  const b = $('[data-linea="grande"]');
  if (b) b.setAttribute('aria-pressed', String(grandeVista()));
  BE.guardarHash();
}
const presenting = () => document.documentElement.classList.contains('be-presentando');
/** «Ahora mismo» y la presentación pliegan la línea del teléfono, también con la sincronía encima, y al cerrarse la última
    la devuelve como estaba, salvo que entretanto otra cosa la haya abierto o plegado: quien lee, o el teléfono al girar (ponerGrande lo
    olvida). */
function prestarLinea(on) {
  // A presentation borrows it folded too: whatever would open it meanwhile is only noted.
  if (on) { if (telefono.matches && (presenting() || !plegada())) ponerGrande(false, false, prestada ?? L.grande); }
  else if (prestada != null && !presenting()) ponerGrande(prestada);
}
/** On a phone, a guided story, a chapter and the landing page start with the time line folded: open, it leaves the card 49 px,
    and neither the text nor the quiz of a story can be read. It stays folded for the rest of the visit until somebody opens it.
    The choice the phone keeps (CLAVE_ABIERTA) is not touched, so a reload opens as before. «Ahora mismo» gives back what is
    left here. */
function foldLine() {
  if (!telefono.matches) return;
  abierta = false;
  if (prestada != null) prestada = false; else if (L.grande) ponerGrande(false);
}
/** The same for an address just arrived at, when it leads to a story or to a chapter. Messengers write the colon «%3A»;
    nothing is decoded, so a broken «%» cannot throw. */
const foldLineFor = (href) => { if (/[#&](?:sel=recorrido(?::|%3a)|leer=)/i.test(href)) foldLine(); };
/** La tecla T, el botón de alto y el menú cambian lo que se ve: alta si se ve normal, normal si se ve alta. */
const alternarGrande = () => { if (!presenting()) ponerGrande(!grandeVista(), true); };
function fijar(id) {
  const i = L.fijados.indexOf(id);
  if (i >= 0) L.fijados.splice(i, 1); else L.fijados.push(id);
  if (!L.fijados.length) L.solo = false;
  sucio.linea = true; programar(); BE.guardarHash();
  if (menuAbierto()) abrirMenu(menuAbierto());
}
function ponerSolo(on) {
  L.solo = on;
  sucio.linea = true; programar(); BE.guardarHash();
}
/** Sube o baja una fila fijada un puesto entre las fijadas. */
function moverFija(id, d) {
  const i = L.fijados.indexOf(id), j = i + d;
  if (i < 0 || j < 0 || j >= L.fijados.length) return;
  [L.fijados[i], L.fijados[j]] = [L.fijados[j], L.fijados[i]];
  sucio.linea = true; programar(); BE.guardarHash();
  abrirMenu('carriles');
}
function rangoSeleccion() {
  if (!E.sel) return null;
  const r = BE.implicados(E.sel);
  const ts = [];
  for (const k of r.claves) {
    const i = k.indexOf(':'), tipo = k.slice(0, i), id = k.slice(i + 1);
    if (tipo === 'parada') { const s = BE.P.find((x) => x.key === id); if (s) ts.push(s.a, s.b); }
    else if (tipo === 'evento') { const e = BE.D.eventos.find((x) => x.id === id); const v = e && BE.ventanaEvento(e); if (v) ts.push(...v); }
    else if (tipo === 'carta') { const c = BE.D.cartas.find((x) => x.id === id); const v = c && BE.ventanaCarta(c); if (v) ts.push(...v); }
    else if (tipo === 'periodo') { const p = BE.D.periodos.find((x) => x.id === id); const v = p && BE.tramoPeriodo(p); if (v) ts.push(...v); }
  }
  return ts.length ? [Math.min(...ts), Math.max(...ts)] : null;
}
function ponerBucle() {
  if (L.bucle) { L.bucle = null; BE.avisar('Bucle quitado.'); }
  else {
    const r = L.regla ? [Math.min(...L.regla), Math.max(...L.regla)] : (rangoSeleccion() || [...E.vista]);
    L.bucle = r;
    if (E.t < r[0] || E.t > r[1]) setT(r[0]);
    BE.avisar(`Bucle de ${textoFecha(r[0])} a ${textoFecha(r[1])}. Pulsa reproducir.`);
  }
  sucio.linea = true; programar(); BE.guardarHash();
}
let menuEl = null, marcasMenu = null;
const menuAbierto = () => (menuEl && !menuEl.hidden ? menuEl.dataset.seccion || 'todo' : null);
let menuOrigen = null;   // botón que abrió el menú: al cerrar, el foco vuelve a él si estaba dentro del menú
function cerrarMenu() {
  if (!menuEl || menuEl.hidden) return;
  const dentro = menuEl.contains(document.activeElement);
  menuEl.hidden = true;
  $('#linea-menu-boton')?.setAttribute('aria-expanded', 'false');
  $('.carriles-boton')?.setAttribute('aria-expanded', 'false');
  if (dentro) menuOrigen?.focus();
}
BE.closeLineMenu = cerrarMenu;
/** Entre la barra de arriba y el botón; si ahí no cabe (la línea a su mayor alto), debajo del botón. Su borde de arriba no
    se mueve mientras el botón siga en su sitio: una fila que cambia de palabras o se va no corre las demás bajo el dedo. */
const sitioMenu = {};
function colocarMenu(b, seccion) {
  const r = b.getBoundingClientRect(), w = Math.min(320, innerWidth - 16), techo = $('.be-topbar').getBoundingClientRect().bottom + 8;
  const encima = r.top - 8 - techo, debajo = innerHeight - 8 - (r.bottom + 8), sube = encima >= Math.min(260, debajo);
  Object.assign(menuEl.style, { width: `${w}px`, left: `${clamp(seccion === 'carriles' ? r.left : r.right - w, 8, innerWidth - w - 8)}px`, bottom: 'auto', maxHeight: `${Math.max(120, sube ? encima : debajo)}px` });
  const clave = [Math.round(r.top), innerWidth, innerHeight].join('|'), alto = menuEl.offsetHeight, antes = sitioMenu[seccion];
  if (antes?.clave !== clave || (sube && antes.top + alto > r.top - 7)) sitioMenu[seccion] = { clave, top: sube ? r.top - 8 - alto : r.bottom + 8 };
  menuEl.style.top = `${sitioMenu[seccion].top}px`;
}
function abrirMenu(seccion = 'todo') {
  const yaAbierto = !!menuEl && !menuEl.hidden && menuEl.dataset.seccion === seccion;
  const foco = yaAbierto && menuEl.contains(document.activeElement) ? document.activeElement : null;
  const claveFoco = foco && ['data-fijar', 'data-mover', 'data-linea', 'data-ir-marcador', 'data-meses', 'data-vel'].map((a) => foco.hasAttribute(a) ? `[${a}="${CSS.escape(foco.getAttribute(a))}"]` : '').find(Boolean);
  if (!menuEl) {
    menuEl = document.createElement('div');
    menuEl.className = 'linea-menu be-card';
    menuEl.id = 'linea-menu';
    menuEl.setAttribute('role', 'dialog');
    menuEl.setAttribute('aria-label', 'Opciones de la línea de tiempo');
    document.body.appendChild(menuEl);
    menuEl.addEventListener('click', clicMenu);
  }
  menuEl.dataset.seccion = seccion;
  // Los marcadores de este menú, con los que se borran en él: su fila se queda con «Deshacer» hasta que se cierra.
  if (!yaAbierto || !marcasMenu) marcasMenu = marcadores();
  let vivas = 0;
  const filaMarcador = (m, k) => (m.borrado
    ? `<div class="menu-marcador"><s>${esc(m.nombre)}</s><button type="button" class="enlace-titulo" data-deshacer="${k}" aria-label="${esc(tr('Deshacer: recuperar el marcador {nombre}', { nombre: m.nombre }))}">${esc(tr('Deshacer'))}</button></div>`
    : `<div class="menu-marcador"><button type="button" class="enlace-titulo" data-ir-marcador="${vivas++}">${esc(m.nombre)}</button><button type="button" class="menu-x" data-borrar-marcador="${k}" aria-label="Borrar el marcador ${esc(m.nombre)}">×</button></div>`);
  const sinc = BE.sincronia?.abierta?.();
  const casilla = (id, on, texto) => `<label class="menu-fila"><input type="checkbox" data-linea="${id}"${on ? ' checked' : ''}> ${texto}</label>`;
  const boton = (id, texto, extra = '') => `<button type="button" class="menu-fila menu-boton" data-linea="${id}"${extra}>${texto}</button>`;
  const lanes = catalogo().filter((c) => c.tipo !== 'pablo' || BE.P.length);
  const personas = personasConCarril().filter((p) => !L.fijados.includes(p.id) && p.id !== 'pablo');
  const nombreFija = (id) => { const p = id !== 'pablo' && BE.PERS[id]; return p ? `${p.nombre}${cualEs(p) ? ` · ${cualEs(p)}` : ''}` : lanes.find((c) => c.id === id)?.nombre; };
  const fijas = L.fijados.map((id) => ({ id, nombre: nombreFija(id) })).filter((x) => x.nombre);
  menuEl.setAttribute('aria-label', seccion === 'todo' ? 'Opciones de la línea de tiempo' : 'Filas de la línea de tiempo');
  // Dos menús cortos y distintos: «Filas» es lo que se ve (filas y personas); «…», lo que se hace con el tiempo. Antes el
  // de «…» llevaba dentro el otro entero.
  menuEl.innerHTML = seccion === 'todo' ? `<div class="be-card__eyebrow">Línea de tiempo</div>
    ${boton('regla', L.regla ? 'Quitar la medida' : 'Medir entre dos fechas')}
    ${boton('bucle', L.bucle ? 'Quitar el bucle' : `Repetir en bucle ${L.regla ? 'lo medido' : (E.sel ? 'lo seleccionado' : 'el tramo a la vista')}`)}
    ${boton('marcar', 'Guardar esta fecha como marcador')}
    ${boton('grande', `${grandeVista() ? 'Reducir' : 'Ampliar'} la línea <kbd class="be-kbd">T</kbd>`)}
    ${BE.sincronia ? boton('sincronia', sinc ? 'Cerrar «¿Quién había en un lugar?»' : '¿Quién había en un lugar?') : ''}
    <div class="be-card__eyebrow">Velocidad al reproducir</div>
    <div class="velocidad menu-velocidad${L.ritmo ? ' manual' : ''}" role="group" aria-label="Velocidad de reproducción">${botonesVelocidad()}</div>
    ${BE.calendario().meses.length ? `<div class="be-card__eyebrow">Meses</div>
    <div class="menu-meses"><div class="be-seg meses-seg" role="radiogroup" aria-label="Meses">${MODOS_MESES.map(([k, t]) => `<button type="button" class="be-seg__opt${modoMeses() === k ? ' be-seg__opt--on' : ''}" role="radio" aria-checked="${modoMeses() === k}" data-meses="${k}">${t}</button>`).join('')}</div>${enlaceCalendario('meses-que', '¿Qué meses son estos?', 'Qué meses son estos: el calendario de la Biblia, explicado')}</div>` : ''}
    ${marcasMenu.length ? `<div class="be-card__eyebrow">Marcadores</div>${marcasMenu.map(filaMarcador).join('')}` : ''}`
    : `<div class="be-card__eyebrow">Filas</div>
    <p class="menu-ayuda">Las fijadas van arriba y no se van al cambiar de escala. Las demás salen cuando tienen algo a la vista.</p>
    ${fijas.length ? `${casilla('solo', L.solo, tr('Solo lo fijado'))}<div class="menu-sub">Fijadas arriba, en este orden</div>${fijas.map(({ id, nombre }, i) => `<div class="menu-fija">
      <button type="button" class="menu-fila menu-carril on" data-fijar="${esc(id)}" aria-pressed="true" title="Soltar esta fila">${ICONOS.alfiler}<span>${esc(nombre)}</span></button>
      <button type="button" class="menu-x" data-mover="-1:${esc(id)}" aria-label="Subir ${esc(nombre)}" title="Subir"${i ? '' : ' disabled'}>↑</button><button type="button" class="menu-x" data-mover="1:${esc(id)}" aria-label="Bajar ${esc(nombre)}" title="Bajar"${i < fijas.length - 1 ? '' : ' disabled'}>↓</button></div>`).join('')}<div class="menu-sub">Sin fijar</div>` : ''}
    ${lanes.filter((c) => !L.fijados.includes(c.id)).map((c) => `<button type="button" class="menu-fila menu-carril" data-fijar="${esc(c.id)}" aria-pressed="false" title="Fijar esta fila arriba">${ICONOS.alfiler}<span>${esc(c.nombre)}</span>${carrilesVista.includes(c) && c.alto ? '<small>a la vista</small>' : ''}</button>`).join('')}
    ${personas.length ? `<label class="menu-fila menu-persona"><span>Añadir persona</span><select data-linea="persona"><option value="">Elige…</option>${opcionesPersona(personas)}</select></label>` : ''}
    ${casilla('secular', L.secular, 'Fechas seculares como nota')}`;
  menuEl.hidden = false;
  const b = (seccion === 'carriles' ? $('.carriles-boton') : $('#linea-menu-boton')) || $('#linea-menu-boton');
  colocarMenu(b, seccion);
  $('#linea-menu-boton')?.setAttribute('aria-expanded', String(seccion === 'todo'));
  $('.carriles-boton')?.setAttribute('aria-expanded', String(seccion === 'carriles'));
  // Es un diálogo: al abrirlo, el foco entra en su primer control (al repintarlo abierto no se mueve).
  if (!yaAbierto) { menuOrigen = b; menuEl.querySelector('button, input, select')?.focus(); }
  // La fila que llega arriba o abajo del todo ya no se mueve más hacia ahí: el foco pasa a su otra flecha.
  else if (foco && !menuEl.contains(document.activeElement)) (menuEl.querySelector(`${claveFoco || 'button, input, select'}:not(:disabled)`) || (foco.dataset.mover && menuEl.querySelector(`[data-mover="${CSS.escape(foco.dataset.mover.replace(/^(-?)1/, (_, m) => (m ? '1' : '-1')))}"]`)) || menuEl.querySelector('button, input, select'))?.focus();
}
function clicMenu(e) {
  const f = e.target.closest('[data-fijar]');
  if (f) { fijar(f.dataset.fijar); return; }
  const mov = e.target.closest('[data-mover]');
  if (mov) { const [, d, id] = mov.dataset.mover.match(/^(-?1):(.+)$/); moverFija(id, +d); return; }
  const mm = e.target.closest('[data-meses]');
  if (mm) { ponerMeses(mm.dataset.meses); abrirMenu(menuAbierto()); return; }
  const v = e.target.closest('[data-vel]');
  if (v) { cambiarVelocidad(+v.dataset.vel); abrirMenu(menuAbierto()); return; }
  const ir = e.target.closest('[data-ir-marcador]');
  if (ir) { cerrarMenu(); irAMarcador(+ir.dataset.irMarcador); return; }
  const borrar = e.target.closest('[data-borrar-marcador]');
  const deshacer = e.target.closest('[data-deshacer]');
  if (borrar || deshacer) {
    const k = +(borrar?.dataset.borrarMarcador ?? deshacer.dataset.deshacer), { borrado, ...m } = marcasMenu[k];
    marcasMenu[k] = borrar ? { ...m, borrado: true } : m;
    guardarMarcadores(marcasMenu.filter((x) => !x.borrado));
    BE.avisar(`${borrar ? 'Marcador borrado' : 'Marcador recuperado'}: ${m.nombre}`);
    sucio.linea = true; programar(); abrirMenu(menuAbierto());
    menuEl.querySelector(borrar ? `[data-deshacer="${k}"]` : `[data-borrar-marcador="${k}"]`)?.focus();
    return;
  }
  const b = e.target.closest('[data-linea]');
  if (!b || b.tagName === 'SELECT') return;
  const que = b.dataset.linea;
  if (que === 'secular') { ponerSecular(b.checked); return; }
  if (que === 'solo') { ponerSolo(b.checked); return; }
  cerrarMenu();
  if (que === 'grande') alternarGrande();
  else if (que === 'sincronia') BE.sincronia.alternar();
  else if (que === 'regla') { if (L.regla) salirDeRegla(); else { L.modoRegla = true; $('#pista').classList.add('modo-regla'); vigilarVistas(); $('#pista').focus({ preventScroll: true }); BE.avisar(RULER_HINT, 9000); } }
  else if (que === 'bucle') ponerBucle();
  else if (que === 'marcar') nuevoMarcador();
}
function ponerSecular(on) {
  L.secular = on; cacheCat = null;
  sucio.linea = sucio.panel = true; BE.pintarPanel(true); programar(); BE.guardarHash();
}

// ---------------------------------------------------------------------------
// «Sobre las fechas» (be-64b.6): de dónde salen las fechas y qué quiere decir cada marca, con una muestra de cada una.
// ---------------------------------------------------------------------------
let ayudaFechas = null, origenAyuda = null;
const muestra = (cuerpo) => `<svg class="fa-muestra" viewBox="0 0 34 14" width="34" height="14" aria-hidden="true">${cuerpo}</svg>`;
/** The list of what is still to be verified, on the published pages: the same link as in «Acerca de». */
const PENDING_PAGE = 'https://biblical-atlas.geiser.cloud/docs/investigacion/registro/pendientes/';
const palabras = (filas) => filas.map(([a, b, url]) => `<div><dt>${url ? `<a href="${url}" ${EXTERNO}>${esc(tr(a))}</a>` : esc(tr(a))}</dt><dd>${esc(tr(b))}</dd></div>`).join('');
/** La abre el panel de la fecha (datepicker.js) y sale debajo de la fecha de arriba. `help`: la misma tarjeta desde el menú
    «Estudio», con el nombre de su fila («Ayuda: signos, fechas y teclas») y dónde están los signos del mapa. `back`: lo que
    tenía el foco al pulsar «?», que lo recupera al cerrarla. */
function abrirAyudaFechas(origen = $('#fecha'), help = false, back = null) {
  if (!ayudaFechas) {
    ayudaFechas = document.createElement('div');
    ayudaFechas.id = 'fechas-ayuda';
    ayudaFechas.hidden = true;   // until it is filled: whoever watches for a window sees it open
    ayudaFechas.className = 'fechas-ayuda be-card';
    ayudaFechas.setAttribute('role', 'dialog');
    ayudaFechas.setAttribute('aria-labelledby', 'fechas-ayuda-titulo');
    document.body.appendChild(ayudaFechas);
    ayudaFechas.addEventListener('click', (e) => { if (e.target.closest('[data-fa="cerrar"]')) cerrarAyudaFechas(); });
    ayudaFechas.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {   // el foco se queda dentro mientras está abierta
        const fs = [...ayudaFechas.querySelectorAll('a, button, input')], i = fs.indexOf(document.activeElement);
        e.preventDefault(); fs[(i + (e.shiftKey ? -1 : 1) + fs.length) % fs.length].focus();
      }
      if (e.key !== 'Tab') e.stopPropagation();   // las flechas y el espacio no mueven el cursor detrás
    });
  }
  ayudaFechas.innerHTML = `<div class="fa-cabecera"><h2 class="be-card__eyebrow" id="fechas-ayuda-titulo">${esc(help ? BE.t('menu.help', 'Ayuda: signos, fechas y teclas') : tr('Sobre las fechas'))}</h2><button type="button" class="menu-x" data-fa="cerrar" aria-label="${esc(tr('Cerrar'))}">×</button></div>
    ${help ? `<p class="fa-texto">${esc(BE.t('help.mapSigns', 'Los signos del mapa están en su «Leyenda». Estos son los de la línea de tiempo.'))}</p>` : ''}
    <p class="fa-texto">${esc(tr('Las fechas siguen la cronología de la Traducción del Nuevo Mundo.'))}</p>
    <dl class="fa-palabras">${palabras([
    ['a.e.c.', 'Antes de la era común. Los años se cuentan hacia atrás: 607 a.e.c. es antes que 537 a.e.c.'],
    ['e.c.', 'Era común: del año 1 en adelante. No hubo año cero.'],
    ['Fecha exacta', 'La fuente da ese año, ese mes o ese día, sin decir «hacia».'],
    ['Pendiente de verificar', 'Todavía nadie lo ha comprobado en la fuente.', PENDING_PAGE],
  ])}</dl>
    <ul class="fa-lista">
      <li><span class="fa-c">c.</span><span>${esc(tr('Junto a la fecha de arriba: fecha aproximada. La fuente da el año más o menos, la sacamos del orden del relato, o es un mes o un día de un calendario que solo podemos aproximar.'))}</span></li>
      <li>${muestra('<rect x="3" y="6" width="28" height="2" fill="var(--gold)" opacity=".75"/><rect x="2" y="3" width="2" height="8" fill="var(--gold)"/><rect x="30" y="3" width="2" height="8" fill="var(--gold)"/><circle cx="17" cy="7" r="4.5" fill="var(--gold)"/>')}<span>${esc(tr('Un punto es algo que pasó en un momento. La línea fina de debajo marca entre qué fechas pudo ser.'))}</span></li>
      <li>${muestra('<rect x="1" y="2" width="32" height="10" rx="3" fill="var(--emp-persia)"/>')}<span>${esc(tr('Una barra es algo que duró, de su principio a su fin.'))}</span></li>
      <li>${muestra('<defs><linearGradient id="fa-dif"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".3" stop-color="#fff"/><stop offset=".7" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><mask id="fa-m"><rect width="34" height="14" fill="url(#fa-dif)"/></mask></defs><rect x="1" y="2" width="32" height="10" rx="3" fill="var(--emp-persia)" mask="url(#fa-m)"/>')}<span>${esc(tr('Con los extremos que se desvanecen y la palabra «aprox.»: fecha aproximada.'))}</span></li>
      <li>${muestra('<rect x="1.75" y="2.75" width="30.5" height="8.5" rx="3" fill="var(--surface)" stroke="var(--emp-persia)" stroke-width="1.5"/>')}<span>${esc(tr('Hueca: la fecha la calculamos nosotros o sale del orden del relato. La ficha explica la cuenta.'))}</span></li>
      <li>${muestra('<defs><linearGradient id="fa-dud"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><mask id="fa-md"><rect width="34" height="14" fill="url(#fa-dud)"/></mask></defs><rect x="1" y="2" width="32" height="10" rx="3" fill="var(--emp-persia)" mask="url(#fa-md)"/>')}<span>${esc(tr('Desvanecida y con «¿?»: fecha dudosa, o de la que no sabemos cuándo empezó o acabó.'))}</span></li>
      <li>${muestra('<defs><linearGradient id="fa-sig"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset=".55" stop-color="#fff"/></linearGradient><mask id="fa-ms"><rect width="34" height="14" fill="url(#fa-sig)"/></mask></defs><rect x="0" y="2" width="33" height="10" rx="3" fill="var(--emp-persia)" mask="url(#fa-ms)"/><path d="M7 3 3 7l4 4" fill="none" stroke="var(--ink-2)" stroke-width="2"/>')}<span>${esc(tr('Con una flecha en el borde de la línea: sigue fuera de lo que se ve, no empieza ni acaba ahí. Arrastra la línea o aléjala para ver el resto.'))}</span></li>
      <li>${muestra('<rect x="1.5" y="2.5" width="31" height="9" rx="3" fill="var(--secular-soft)" stroke="var(--secular)" stroke-width="1.2" stroke-dasharray="4 3"/>')}<span>${esc(tr('Borde de trazos gris azulado: fecha de la historia secular cuando difiere. Va solo como nota y no mueve el cursor.'))}</span></li>
    </ul>
    <h3 class="fa-titulo">${esc(tr('Teclas y gestos'))}</h3>
    <dl class="fa-palabras">${palabras([
    ['Espacio', 'Reproducir o pausar.'],
    ['← →', 'Mover la fecha.'],
    ['Mayús + ← →', 'Suceso anterior o siguiente.'],
    ['T', 'Ampliar la línea o volver.'],
    ['/', 'Buscar.'],
    ['?', BE.t('help.openKey', 'Abrir esta ayuda.')],
    ['Esc', 'Quitar lo elegido o cerrar lo que esté abierto.'],
    ['Alt + arrastrar', 'Medir entre dos fechas en la línea.'],
    ['Rueda', 'Sobre las filas, recorrerlas.'],
    ['Ctrl o ⌘ + rueda', 'Cambiar la escala. También la rueda sobre los años y pellizcar con dos dedos.'],
    ['Flechas, + y −', 'Con el foco en el mapa, moverlo, acercarlo y alejarlo.'],
  ])}</dl>
    <a class="fa-mas" href="acerca.html#datos">${esc(tr('Cómo tratamos las fuentes y las fechas'))}</a>`;
  ayudaFechas.hidden = false;
  const r = origen.getBoundingClientRect(), w = Math.min(360, innerWidth - 16), top = r.bottom + 8;
  Object.assign(ayudaFechas.style, { width: `${w}px`, left: `${clamp(r.left + r.width / 2 - w / 2, 8, innerWidth - w - 8)}px`, top: `${top}px`, bottom: 'auto', maxHeight: `${Math.max(160, innerHeight - top - 8)}px` });
  origenAyuda = back || (help ? $('#estudio-boton') : origen);   // la ayuda se pidió en el menú, que ya está cerrado
  ayudaFechas.scrollTop = 0;
  ayudaFechas.querySelector('[data-fa="cerrar"]').focus();
}
BE.sobreLasFechas = () => abrirAyudaFechas();
BE.openHelp = (back) => abrirAyudaFechas(undefined, true, back);
BE.closeHelp = cerrarAyudaFechas;
function cerrarAyudaFechas() {
  if (!ayudaFechas || ayudaFechas.hidden) return;
  const dentro = ayudaFechas.contains(document.activeElement);
  ayudaFechas.hidden = true;
  if (dentro) origenAyuda?.focus();
}

// Velocidad (be-64b.2): cuánto tiempo pasa en cada segundo de reproducción, dicho con palabras. Sigue siempre a
// la escala (la línea entera en unos 160 s, redondeado al escalón más cercano); − y + la dejan unos escalones por debajo o
// por encima. Fija, los «6 meses por segundo» elegidos en décadas pasaban en días como un rayo.
const DIA1 = 1 / 365.2425, HORA1 = DIA1 / 24;
const VELOCIDADES = [
  [HORA1, '1 hora'], [3 * HORA1, '3 horas'], [6 * HORA1, '6 horas'], [12 * HORA1, '12 horas'],
  [DIA1, '1 día'], [2 * DIA1, '2 días'], [3 * DIA1, '3 días'], [7 * DIA1, '1 semana'], [14 * DIA1, '2 semanas'],
  [1 / 12, '1 mes'], [2 / 12, '2 meses'], [3 / 12, '3 meses'], [6 / 12, '6 meses'],
  [1, '1 año'], [2, '2 años'], [5, '5 años'], [10, '10 años'], [25, '25 años'], [50, '50 años'], [100, '100 años'], [250, '250 años'],
];
const velocidadAuto = () => { const v = span() / 160; return VELOCIDADES.reduce((m, x) => (Math.abs(Math.log(x[0] / v)) < Math.abs(Math.log(m[0] / v)) ? x : m)); };
const velocidadActual = () => VELOCIDADES[L.vel ?? clamp(VELOCIDADES.indexOf(velocidadAuto()) + L.ritmo, 0, VELOCIDADES.length - 1)];
BE.velocidad = () => velocidadActual()[0];
BE.textoVelocidad = () => {
  const [n, unit] = velocidadActual()[1].split(' ');
  const say = { hora: () => BE.t('speed.hour', '{n} hora por segundo', { n }), horas: () => BE.t('speed.hours', '{n} horas por segundo', { n }),
    día: () => BE.t('speed.day', '{n} día por segundo', { n }), días: () => BE.t('speed.days', '{n} días por segundo', { n }),
    semana: () => BE.t('speed.week', '{n} semana por segundo', { n }), semanas: () => BE.t('speed.weeks', '{n} semanas por segundo', { n }),
    mes: () => BE.t('speed.month', '{n} mes por segundo', { n }), meses: () => BE.t('speed.months', '{n} meses por segundo', { n }),
    año: () => BE.t('speed.year', '{n} año por segundo', { n }), años: () => BE.t('speed.years', '{n} años por segundo', { n }) };
  return say[unit]();
};
const claveVel = (x) => norm(x[1].replace('ñ', 'ni')).replace(' ', '-');   // «vel=3-meses», «vel=1-anio», «vel=2-dias»: sin tildes en la dirección
function cambiarVelocidad(d) {
  L.ritmo = clamp(VELOCIDADES.indexOf(velocidadActual()) + d, 0, VELOCIDADES.length - 1) - VELOCIDADES.indexOf(velocidadAuto());
  pintarVelocidad(); BE.guardarHash();
}
function pintarVelocidad() {
  if (L.vel != null) { L.ritmo = L.vel - VELOCIDADES.indexOf(velocidadAuto()); L.vel = null; }
  const i = VELOCIDADES.indexOf(velocidadActual()), texto = BE.textoVelocidad();
  const ayuda = L.ritmo > 0 ? BE.t('speed.faster', 'Velocidad al reproducir: {speed}. Más deprisa de lo normal en esta escala.', { speed: texto })
    : L.ritmo < 0 ? BE.t('speed.slower', 'Velocidad al reproducir: {speed}. Más despacio de lo normal en esta escala.', { speed: texto })
      : BE.t('speed.normal', 'Velocidad al reproducir: {speed}. Sigue a la escala de la línea.', { speed: texto });
  for (const el of document.querySelectorAll('[data-vel-texto]')) { if (el.textContent !== texto) el.textContent = texto; el.title = ayuda; }
  for (const b of document.querySelectorAll('[data-vel]')) b.disabled = +b.dataset.vel < 0 ? i <= 0 : i >= VELOCIDADES.length - 1;
  document.querySelectorAll('.velocidad').forEach((g) => g.classList.toggle('manual', !!L.ritmo));
}
const botonesVelocidad = () => `<button type="button" class="vel-boton" data-vel="-1" aria-label="Más despacio" title="Más despacio">−</button><span class="be-speed" data-vel-texto aria-live="polite">${esc(BE.textoVelocidad())}</span><button type="button" class="vel-boton" data-vel="1" aria-label="Más deprisa" title="Más deprisa">+</button>`;

let tAnterior = null, reanudar = 0, paradoEnFin = null, tParada = 0;   // tParada: dónde se pulsó reproducir o se paró por última vez
/** Mientras se reproduce, las filas se congelan como al arrastrar (hold): ninguna marca cambia de fila y ningún carril
    encoge; lo que aparece toma una fila nueva sin mover lo demás. También en la parada de un suceso, que sigue sola. Al
    parar de verdad (a mano, al final, en el fin de un periodo) se vuelven a repartir. Antes, cada salto de la vista las
    repartía de nuevo: las marcas cambiaban de fila y los carriles crecían y encogían bajo quien leía. */
function congelarAlReproducir() {
  // Otra escala (la rueda mientras se reproduce) reparte las filas de nuevo: las congeladas eran las de la escala de antes.
  if (E.play || enParada) {
    if (hold && !(hold.juego && Math.abs(hold.span / span() - 1) > 1e-6)) return;
    // Se congelan las filas que se ven ahora, no las del primer fotograma: ese ya movió la vista un poco y repartía de nuevo.
    const mismaEscala = !hold && Math.abs(span() / (pintadoSpan || span()) - 1) < 1e-6;
    hold = { rows: new Map(), edge: new Map(), juego: true, span: span() };
    // Con las marcas que ya estaban en una fila del borde (su nombre no cabía en la suya), que se quedan en ella.
    if (mismaEscala) {
      for (const c of carrilesVista) {
        if (!c.out?.rowMap) continue;
        hold.rows.set(c.id, new Map(c.out.rowMap));
        for (const it of c.out.visible) if (it._key !== it.row) hold.edge.set(it.id, it._key);
      }
    }
    return;
  }
  if (hold?.juego) { hold = null; sucio.linea = true; programar(); }
}
/** Décadas, siglos y milenios: de la mitad (geométrica) entre «Años» y «Décadas» para arriba. */
const escalaGruesa = () => span() > Math.sqrt(8 * 40);
let playbackEvents;
function momentosFoco() {
  // Con un viaje elegido la línea no se reproduce: su barra va de parada en parada (follow.js).
  const foco = E.resaltado?.claves;
  if (!foco && span() > 60) return [];
  if (playbackEvents?.data === BE.D && playbackEvents.focus === foco) return playbackEvents.events;
  const out = [], dia = (e) => (e.fecha?.precision === 'día' ? BE.ventanaFecha(e.fecha) : null);
  if (foco) {
    for (const k of foco) {
      const i = k.indexOf(':'), tipo = k.slice(0, i), id = k.slice(i + 1);
      if (tipo === 'evento') { const e = BE.D.eventos.find((x) => x.id === id); const m = e && BE.momentoEvento(e); if (m != null) out.push({ t: m, dia: dia(e), sel: k, texto: `${e.titulo} · ${e.fecha?.texto || ''}` }); }
      else if (tipo === 'parada') { const s = BE.P.find((x) => x.key === id); if (s) out.push({ t: s.a, sel: k, texto: `${s.lugar.nombre} · ${s.p.referencia}` }); }
    }
  } else if (span() <= 60) {
    for (const e of BE.D.eventos || []) { const m = BE.momentoEvento(e); if (m != null) out.push({ t: m, dia: dia(e), sel: `evento:${e.id}`, texto: `${e.titulo} · ${e.fecha?.texto || ''}` }); }
  }
  playbackEvents = { data: BE.D, focus: foco, events: out };
  return out;
}
/** « (2 de 7 en 844 a.e.c.)»: cuál es, cuando un mismo año tiene varios y la reproducción descansa en cada uno. A la
    escala de meses o de días manda el día, y no se cuenta. */
function cuentaDelAnio(ms) {
  const anio = Math.floor(ms[0].t), deEse = momentosFoco().filter((m) => m.sel.startsWith('evento:') && Math.floor(m.t) === anio).sort((a, b) => a.t - b.t);
  const n = ms.map((m) => deEse.findIndex((x) => x.sel === m.sel) + 1).filter(Boolean);
  if (span() < 4 || deEse.length < 2 || !n.length) return '';
  const a = Math.min(...n), b = Math.max(...n);
  return ` (${a === b ? a : `${a}–${b}`} de ${deEse.length} en ${BE.fmtAnio(anio)})`;
}
/** Lo que pasa sin parar se dice abajo cada 2,5 s de reproducción, hasta tres sucesos a la vez: uno por fotograma no había
    quien lo leyera. Un lector de pantalla no lo lee: oye los descansos. */
const DE_PASO_S = 2.5;
let porDecir = [], callado = Infinity;
function decirDePaso(ms, segundos) {
  callado += Math.max(0, segundos);
  porDecir.push(...ms.map((m) => m.texto));
  if (!porDecir.length || callado < DE_PASO_S) return;
  callado = 0;
  const a = $('#aviso');
  a.setAttribute('aria-live', 'off');
  BE.avisar(porDecir.splice(0, 3).join(' / '));
  setTimeout(() => a.removeAttribute('aria-live'), 150);
}
function vigilarReproduccion() {
  // Quien mueve la fecha ya no espera a que siga; quien pulsa el botón o la barra ya ha puesto E.rest en false (base.js).
  if (enParada && (!E.rest || Math.abs(E.t - tDescanso) > 1e-9)) acabarDescanso();
  congelarAlReproducir();
  if (!E.play) { tAnterior = null; desdeParada = 0; porDecir = []; callado = Infinity; return; }
  if (tAnterior == null) tParada = E.t;
  if (L.bucle && (E.t >= L.bucle[1] || E.t < L.bucle[0] - 1e-6)) {
    tAnterior = null; setT(L.bucle[0]); BE.asegurarVisible(L.bucle[0], false); return;
  }
  // Con un periodo elegido, la reproducción se para donde acaba (be-64b.7): no sigue siglos después sin que se vea nada.
  // Se para una vez: si se vuelve a pulsar reproducir, sigue.
  const p = E.sel?.tipo === 'periodo' && BE.D.periodos.find((x) => x.id === E.sel.id), tr = p && BE.tramoPeriodo(p);
  // El primer fotograma de base.js puede retroceder un pelo (su dt sale negativo): la vuelta atrás que rearma la parada
  // tiene que ser mayor que eso.
  if (paradoEnFin && (!tr || paradoEnFin !== p.id || E.t < tr[1] - Math.max(0.01, BE.velocidad() * 0.25))) paradoEnFin = null;
  if (tAnterior != null && tr && !paradoEnFin && tAnterior < tr[1] && E.t >= tr[1]) {
    reproducir(false);
    clearTimeout(reanudar); enParada = false; pintarReproducir();
    setT(tr[1] - 1e-4);
    paradoEnFin = p.id;
    BE.avisar(`${tr.abierto === 'd' ? `Aquí acaba lo que dibujamos de ${p.nombre}: no sabemos cuándo dejó de serlo.` : `Fin de ${p.nombre} (${p.fecha.texto || fechaCorta(p.fecha)}).`} Pulsa reproducir para seguir.`, 5000);
    tAnterior = null;
    return;
  }
  if (tAnterior != null && L.pausa && E.t > tAnterior) {
    const hits = momentosFoco().filter((m) => m.t > tAnterior && m.t <= E.t).sort((a, b) => a.t - b.t);
    const gruesa = escalaGruesa();
    // Los sucesos de un día van en su orden, a unas horas uno de otro: parar en cada uno del 14 de nisán era ir a tirones.
    // Los del día en que ya se paró, o en que se pulsó reproducir, no paran, por despacio que vaya: avisan y siguen
    // marcados. Un fotograma puede pasar los últimos de un día y el primero del siguiente: se cuentan todos.
    const mismoDia = [], deOtroDia = [];
    for (const m of hits) (m.dia && tParada >= m.dia[0] && tParada < m.dia[1] ? mismoDia : deOtroDia).push(m);
    const r = FIL.playStop(desdeParada, (E.t - tAnterior) / BE.velocidad(), deOtroDia, gruesa);
    desdeParada = r.since;
    // Los que pasan a la vez que el que para (dos sucesos del mismo momento) tampoco se callan.
    const dePaso = [...mismoDia, ...(r.stop ? deOtroDia.slice(1) : r.passed)];
    // Si a la vez otro para, su aviso de abajo los nombra a todos: dos seguidos se pisaban.
    if (!r.stop) decirDePaso(dePaso, (E.t - tAnterior) / BE.velocidad());
    if (dePaso.length) {
      // De paso: el aviso de abajo va diciendo cada suceso y su marca se queda señalada, sin parar.
      if (deDiana) { pasados.clear(); deDiana = false; }
      for (const m of dePaso) pasados.add(m.sel);
      marcarPasados();
    }
    if (r.stop) {
      reproducir(false, true);
      const juntos = [...mismoDia, ...deOtroDia], aviso = FIL.stopNotice(juntos.map((m) => m.texto), r.stop.texto);
      porDecir = [];
      callado = Infinity;
      BE.avisar(aviso + cuentaDelAnio(juntos));
      if (gruesa) { pasados.add(r.stop.sel); deDiana = true; marcarPasados(); } else if (pasados.size && !dePaso.length) { pasados.clear(); marcarPasados(); }
      clearTimeout(reanudar);
      tDescanso = E.t;
      enParada = true;
      pintarReproducir();
      reanudar = setTimeout(() => { if (E.rest && Math.abs(E.t - tDescanso) < 1e-9) { enParada = false; reproducir(true); pintarReproducir(); } else acabarDescanso(); }, gruesa ? FIL.STOP_MS.coarse : FIL.STOP_MS.fine);
      tAnterior = null;
      return;
    }
  }
  tAnterior = E.t;
}

// ---------------------------------------------------------------------------
// Arranque y gestos
// ---------------------------------------------------------------------------
function montarBarra() {
  const zoom = $('.zoom');
  zoom.innerHTML = ZOOMS.map((z) => `<button type="button" data-zoom="${z.s}" title="${z.n}"><span class="z-largo">${z.n}</span><span class="z-corto" aria-hidden="true">${z.c}</span></button>`).join('');
  // En el móvil las seis escalas no caben con dianas de 44 px: la misma elección va en un desplegable (be-f1w).
  const zsel = document.createElement('select');
  zsel.className = 'zoom-select'; zsel.id = 'zoom-select';
  zsel.setAttribute('aria-label', 'Escala de la línea de tiempo');
  zsel.innerHTML = `<option value="" disabled hidden>Escala</option>${ZOOMS.map((z) => `<option value="${z.s}">${z.n}</option>`).join('')}`;
  zoom.after(zsel);
  zsel.addEventListener('change', () => { if (zsel.value) ponerEscala(+zsel.value); });
  // La velocidad se elige en el menú «…»: en la barra se llevaba el sitio de la escala y casi nadie la cambia.
  $('#velocidad')?.remove();
  const botones = document.createElement('span');
  botones.className = 'linea-botones'; botones.id = 'linea-botones';
  botones.innerHTML = `<button type="button" class="be-btn be-btn--icon be-btn--ghost linea-boton" id="linea-menu-boton" aria-haspopup="dialog" aria-expanded="false" aria-label="Opciones de la línea de tiempo" title="Opciones: medir, bucle, marcadores, velocidad y meses">${ICONOS.menu}</button>`;
  $('#linea-alto').after(botones);
  // Selector «Meses»: qué filas de meses enseña la regla y qué fecha va primero. Sale a escala de meses y de días.
  const meses = document.createElement('div');
  meses.className = 'meses-control';
  meses.id = 'meses-control';
  meses.hidden = true;
  meses.innerHTML = `<span class="meses-etiqueta" id="meses-etiqueta">Meses</span><div class="be-seg meses-seg" role="radiogroup" aria-labelledby="meses-etiqueta">${MODOS_MESES.map(([k, t]) => `<button type="button" class="be-seg__opt" role="radio" data-meses="${k}" title="${esc({ ambos: 'Nuestros meses y los hebreos, alineados', nuestros: 'Solo nuestros meses. ' + AYUDA_NUESTROS.replace(/^Nuestros meses: (.)/, (_, c) => c.toUpperCase()), hebreos: 'Solo los meses hebreos, lunares y aproximados' }[k])}">${t}</button>`).join('')}</div>${enlaceCalendario('meses-que', '¿Qué meses son estos?', 'Qué meses son estos: el calendario de la Biblia, explicado')}`;
  zoom.after(meses);
  meses.addEventListener('click', (e) => { const b = e.target.closest('[data-meses]'); if (b) ponerMeses(b.dataset.meses); });
  meses.addEventListener('keydown', (e) => {
    const i = MODOS_MESES.findIndex(([k]) => k === modoMeses()), d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (d == null || e.altKey || e.metaKey || e.ctrlKey || !e.target.closest('[data-meses]')) return;   // con Alt, ⌘ o Ctrl, del navegador
    e.preventDefault(); e.stopPropagation();
    ponerMeses(MODOS_MESES[(i + d + 3) % 3][0]);
    meses.querySelector(`[data-meses="${modoMeses()}"]`)?.focus();
  });
  // La fecha en el otro calendario, junto a la de la barra superior.
  const otra = document.createElement('span');
  otra.className = 'fecha-otra'; otra.id = 'fecha-otra'; otra.hidden = true;
  $('#fecha-valor').after(otra);
  // Los enlaces a las páginas del calendario y de «Acerca de» llevan la vista: su «Volver al mapa» vuelve a esta fecha y
  // esta selección. El calendario la recibe en #desde=…; «Acerca de» en ?desde=…, porque su # es la sección («#gracias»).
  // Desde el mapa llevan también volver=atras: allí «Volver al mapa» vuelve con Atrás a esta misma entrada
  // (js/volver.js). Desde la portada no, porque Atrás llevaría a la portada.
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[data-calendario]');
    const b = e.target.closest?.('a[href^="acerca.html"]');
    if (!a && !b) return;
    // La vista se lee ahora, no de location.hash, que se escribe con un cuarto de segundo de retraso. Sin la portada:
    // su botón dice «Volver al mapa» y lleva al mapa de detrás; Atrás sigue volviendo a la portada.
    const partes = BE.textoHash().split('&'), portada = partes.includes('portada=1');
    const vista = partes.filter((x) => x !== 'portada=1').join('&');
    if (a) a.href = `calendario.html${location.search}#desde=${encodeURIComponent(vista)}${portada ? '' : '&volver=atras'}`;
    if (b) {
      b.dataset.ancla ??= b.getAttribute('href').split('#')[1] || '';
      const q = new URLSearchParams(location.search);
      q.set('desde', vista);
      if (!portada) q.set('volver', 'atras');
      b.href = `acerca.html${String(q) ? `?${q}` : ''}${b.dataset.ancla ? `#${b.dataset.ancla}` : ''}`;
    }
  }, true);
  $('#linea-menu-boton').addEventListener('click', (e) => { e.stopPropagation(); if (menuAbierto() === 'todo') cerrarMenu(); else abrirMenu('todo'); });
  // La fecha abre el panel de la fecha (datepicker.js): qué quiere decir y cómo ir a otra, sin nada que escribir.
  $('#fecha').addEventListener('click', () => BE.datePicker?.open());
  $('#fecha').setAttribute('title', 'Pulsa para ir a otra fecha o ver qué quiere decir esta');
  $('#fecha').addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target === $('#fecha')) { e.preventDefault(); BE.datePicker?.open(); }
  });
  document.addEventListener('pointerdown', (e) => {
    if (menuAbierto() && !e.target.closest('#linea-menu, #linea-menu-boton, .carriles-boton')) cerrarMenu();
    if (ayudaFechas && !ayudaFechas.hidden && !e.target.closest('#fechas-ayuda')) cerrarAyudaFechas();
  });
  $('#linea-cuerpo').addEventListener('click', (e) => {
    const f = e.target.closest('[data-fijar]');
    if (f) { e.stopPropagation(); fijar(f.dataset.fijar); return; }
    if (e.target.closest('.carriles-boton')) { e.stopPropagation(); if (menuAbierto() === 'carriles') cerrarMenu(); else abrirMenu('carriles'); return; }
    // Las filas de meses se explican al tocar su nombre: en el móvil no hay título emergente.
    const fila = !e.target.closest('a, button') && e.target.closest('.carril-mes[title]');
    if (fila) BE.avisar(fila.title, 8000);
  });
  document.addEventListener('change', (e) => {
    if (e.target.matches?.('#linea-menu select[data-linea="persona"]') && e.target.value) { fijar(e.target.value); }
  });
  document.addEventListener('keydown', (e) => {
    if (BE.portada?.abierta || e.target.matches?.('input, textarea, select') || e.metaKey || e.ctrlKey) return;
    if (e.key === 't' || e.key === 'T') { e.preventDefault(); alternarGrande(); }
  });
  // Esc cierra la regla y no suelta además lo elegido (base.js, que cierra también el menú). Un diálogo o un campo tienen
  // su propio Esc.
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || BE.portada?.abierta || menuAbierto()) return;
    if (!escapeForRuler()) return;
    if (e.target.closest?.('input, textarea, select, dialog, [role="dialog"]')) return;
    e.preventDefault(); e.stopPropagation();
    salirDeRegla(); vivo('Regla cerrada.');
  }, true);
}
function ponerMeses(modo) {
  if (!MODOS_MESES.some(([k]) => k === modo)) return;
  L.meses = modo;
  sucio.linea = sucio.cursor = true; programar(); BE.guardarHash();
}
/** El selector «Meses» sigue a la escala y al modo. */
function pintarSelectorMeses() {
  const el = $('#meses-control');
  if (!el) return;
  el.hidden = !(span() < 4) || !BE.calendario().meses.length;
  const modo = modoMeses();
  el.querySelectorAll('[data-meses]').forEach((b) => {
    const on = b.dataset.meses === modo;
    b.classList.toggle('be-seg__opt--on', on); b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1;
  });
}
/** La barra de la línea tiene un alto fijo: si lo que lleva no cabe a lo ancho, se compacta por pasos hasta que cabe, en
    vez de dejar el menú (…) fuera de la pantalla. 1: el selector «Meses» sin su rótulo ni su enlace (el «?» va al carril);
    2: las escalas abreviadas («Mil», «Sig»…); 3: el reloj sin sus palabras. */
let claveBarra = '';
/** El reloj de «Ahora mismo» (lo pone ahora.js) dice lo que es: solo, nadie sabía qué abría. */
function relojConPalabras(b, on) {
  if (!b) return;
  const t = b.querySelector('.reloj-texto');
  if (on === !!t) return;
  if (t) t.remove(); else b.insertAdjacentHTML('beforeend', `<span class="reloj-texto" style="font: 600 var(--fs-xs) var(--font-sans); white-space: nowrap">${esc(tr('Ahora mismo'))}</span>`);
  Object.assign(b.style, on ? { width: 'auto', padding: '0 10px', gap: '6px' } : { width: '', padding: '', gap: '' });
}
function ajustarBarra() {
  const barra = $('.linea-barra');
  if (!barra) return;
  // Al reproducir la línea se pinta en cada fotograma y su ancho no cambia: leerlo obligaba al navegador a recolocar la
  // página una vez más por fotograma. Mientras tanto basta con el ancho de la ventana (anchoVentana).
  const meses = $('#meses-control')?.hidden;
  if (hold?.juego && claveBarra.endsWith(`|${meses}|${anchoVentana}`)) return;
  const reloj = $('#ahora-boton');
  const clave = `${barra.clientWidth}|${!!reloj}${document.documentElement.className}|${$('#app').classList.contains('following')}|${meses}|${anchoVentana}`;
  if (clave === claveBarra) return;
  claveBarra = clave;
  let n = 0;
  barra.dataset.compacta = '0';
  relojConPalabras(reloj, !estrecha());
  while (barra.scrollWidth > barra.clientWidth + 1 && n < 3) { barra.dataset.compacta = String(++n); if (n === 3) relojConPalabras(reloj, false); }
}

/** Escala de la línea (años que abarca), con el cursor a un 40 % del borde izquierdo. */
function ponerEscala(s) {
  const v0 = clamp(E.t - s * 0.4, BE.T_MIN, BE.T_MAX - s);
  E.vista = [v0, v0 + s]; sucio.linea = true; programar();
}
/** El botón verde para lo que está en marcha: también la reproducción que descansa en un suceso, que sigue sola. Un
    descanso no es el final. */
let enMarcha = '';
function pintarReproducir() {
  const que = enParada ? 'descanso' : '';
  if (que === enMarcha && !(que && !$('#reproducir').classList.contains('en-marcha'))) return;
  enMarcha = que;
  const b = $('#reproducir');
  b.classList.toggle('en-marcha', !!que || E.play);
  b.setAttribute('aria-label', que || E.play ? 'Pausar (barra espaciadora)' : 'Reproducir (barra espaciadora)');
}
function acabarDescanso() {
  clearTimeout(reanudar);
  enParada = false;
  if (E.rest) reproducir(false);
  pintarReproducir(); congelarAlReproducir();
}
/** La medida en curso: el arrastre ({ a, el }) o, con el teclado, el primer extremo, puesto con Intro. */
let regla = null, reglaTecla = null;
const RULER_HINT = 'Arrastra sobre la línea entre las dos fechas. Con el teclado: ve a cada fecha con las flechas y pulsa Intro. Esc, salir.';
/** Is Escape for the ruler? While measuring, and after the second Enter too: the measure stays and so does the focus. */
const escapeForRuler = () => L.modoRegla || !!L.regla && document.activeElement === $('#pista');
BE.escapeForRuler = escapeForRuler;   // base.js
/** Sale de la regla y no deja nada de ella: sin esto, la medida siguiente empezaba en la fecha de la anterior. */
function salirDeRegla(medida = null) {
  regla = reglaTecla = null;
  L.regla = medida; L.modoRegla = false; $('#pista').classList.remove('modo-regla');
  alAbrirVista.disconnect();
  BE.dismissNotice(RULER_HINT);   // it stayed over whatever was opened next
  sucio.linea = true; programar(); BE.guardarHash();
}
/** Mientras se mide, abrir un recorrido, la lectura, un menú, un diálogo u otra vista acaba la regla: el Esc siguiente es
    de lo que se acaba de abrir, no de una regla que ya no se mira. Cada vista se abre quitándose `hidden`, y un diálogo, con
    `open`. El menú de la línea no la acaba: lleva «Quitar la medida». */
const WINDOWS = '.vista, #estudio-menu, #be-share-menu, #fechas-ayuda, #resultados, #lectura-elegir, #grafo-tarjeta, #follow-list, dialog[open]';
const alAbrirVista = new MutationObserver((cambios) => { if (cambios.some((c) => (c.target.id === 'app' ? c.target.dataset.card === 'recorrido' : c.target.matches(WINDOWS) && !c.target.hidden))) salirDeRegla(); });
function vigilarVistas() {
  alAbrirVista.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['hidden', 'open'] });   // some are made when first opened
  alAbrirVista.observe($('#app'), { attributes: true, attributeFilter: ['data-card'] });   // un recorrido es una ficha
}
function iniciarLinea() {
  montarBarra();
  const pista = $('#pista'), cuerpo = $('#linea-cuerpo'), filas = $('#linea-filas');
  pista.setAttribute('aria-valuemin', String(BE.T_MIN));
  pista.setAttribute('aria-valuemax', String(BE.T_MAX));
  const moverVista = (v0) => { v0 = clamp(v0, BE.T_MIN, BE.T_MAX - span()); E.vista = [v0, v0 + span()]; sucio.linea = true; programar(); };
  // Rueda sobre los carriles: los recorre de arriba abajo si hay más de los que se ven (lo hace el navegador), como en
  // cualquier lista. Sobre la regla, o con Ctrl o ⌘ (y la pinza del trackpad), cambia la escala en el puntero; también
  // sobre los carriles cuando caben todos. De lado o con Mayúsculas mueve la vista.
  cuerpo.addEventListener('wheel', (e) => {
    const conTecla = e.ctrlKey || e.metaKey || e.shiftKey;
    if (!conTecla && e.target.closest('.carril-rotulo, #carriles')) return;
    if (!conTecla && Math.abs(e.deltaX) <= Math.abs(e.deltaY) && !e.target.closest('.linea-cabeza') && cuerpo.scrollHeight > cuerpo.clientHeight + 1) return;
    e.preventDefault();
    const x = clamp(e.clientX - pista.getBoundingClientRect().left, 0, anchoLinea);
    if (!e.ctrlKey && !e.metaKey && (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) {
      moverVista(E.vista[0] + ((e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) / anchoLinea) * span());
    } else {
      zoomEn(Math.exp((e.deltaY || e.deltaX) * (e.ctrlKey ? 0.01 : 0.0015)), tDe(x));
    }
  }, { passive: false });
  // Quien recorre los carriles con la rueda, el dedo o la barra se para en una fila entera; lo que mueve el sitio ya va
  // a una.
  let aMano = false;
  for (const tipo of ['wheel', 'touchmove']) cuerpo.addEventListener(tipo, () => { aMano = true; filaPorVer = ''; }, { passive: true });
  cuerpo.addEventListener('pointerdown', () => { filaPorVer = ''; });
  cuerpo.addEventListener('pointerdown', (e) => { if (e.target === cuerpo) aMano = true; });   // la barra; un clic en una marca no mueve nada
  const cuadrarFila = () => {
    if (!aMano || arrastre || punteros.size) return;
    aMano = false;
    if (cuerpo.scrollTop + cuerpo.clientHeight >= cuerpo.scrollHeight - 1) return;   // al final manda la última fila
    const y = filaEntera(cuerpo.scrollTop + mesesFijos) - mesesFijos;
    if (Math.abs(y - cuerpo.scrollTop) > 0.5) cuerpo.scrollTo({ top: y, behavior: movimiento() });
  };
  cuerpo.addEventListener('scrollend', cuadrarFila);
  let scrollPendiente = false;
  cuerpo.addEventListener('scroll', () => {
    if (scrollPendiente) return;
    scrollPendiente = true;
    requestAnimationFrame(() => { scrollPendiente = false; ventanaMarcas(false); pintarIrSel(); pintarMasAbajo(); });
  });

  // La regla: pulsar o arrastrar mueve el cursor; la vista no se mueve. Con Alt (o el modo regla), mide.
  let enRegla = null;
  const empezarRegla = (e, el) => {
    const t = ajustar(tDe(e.clientX - pista.getBoundingClientRect().left));
    regla = { a: t, el }; reglaTecla = null;
    L.regla = [t, t];
    try { el.setPointerCapture(e.pointerId); } catch { /* puntero sintético */ }
    sucio.linea = true; programar();
  };
  const moverRegla = (e) => { L.regla = [regla.a, ajustar(tDe(e.clientX - pista.getBoundingClientRect().left))]; sucio.linea = true; programar(); };
  const acabarRegla = () => salirDeRegla(Math.abs(L.regla[1] - L.regla[0]) < 1e-6 ? null : L.regla);
  pista.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || e.target.closest('[data-marcador], [data-linea]')) return;
    if (e.altKey || L.modoRegla) { empezarRegla(e, pista); return; }
    enRegla = e.pointerId;
    try { pista.setPointerCapture(e.pointerId); } catch { /* puntero sintético */ }
    setT(tDe(e.clientX - pista.getBoundingClientRect().left));
  });
  let scrubTimer;
  const settle = () => {
    clearTimeout(scrubTimer);
    if (E.scrubbing) { E.scrubbing = false; sucio.etiquetas = true; programar(); }
  };
  pista.addEventListener('pointermove', (e) => {
    if (regla?.el === pista) moverRegla(e);
    else if (enRegla === e.pointerId) {
      E.scrubbing = true;
      clearTimeout(scrubTimer);
      scrubTimer = setTimeout(settle, 150);
      setT(tDe(e.clientX - pista.getBoundingClientRect().left));
    }
  });
  const soltarRegla = () => {
    enRegla = null;
    settle();
    if (regla?.el === pista) acabarRegla();
  };
  pista.addEventListener('lostpointercapture', soltarRegla);
  pista.addEventListener('pointerup', soltarRegla);
  pista.addEventListener('pointercancel', soltarRegla);
  pista.addEventListener('click', (e) => {
    if (e.target.closest('[data-linea="quitar-regla"]')) { salirDeRegla(); return; }
    const m = e.target.closest('[data-marcador]');
    if (m) irAMarcador(+m.dataset.marcador);
  });
  // La regla con el teclado: las flechas mueven el cursor (base.js), Intro pone cada extremo y Esc sale sin medir (arriba).
  pista.addEventListener('keydown', (e) => {
    if (!L.modoRegla || e.target !== pista) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      const t = ajustar(E.t);
      if (reglaTecla == null) {
        reglaTecla = t; L.regla = [t, t]; sucio.linea = true; programar();
        vivo(`Desde ${textoFecha(t)}. Ve a la otra fecha con las flechas y pulsa Intro.`);
      } else {
        L.regla = [reglaTecla, t];
        const texto = textoRegla([Math.min(reglaTecla, t), Math.max(reglaTecla, t)]);
        acabarRegla(); vivo(texto);
      }
    } else if (reglaTecla != null && /^(Arrow|Home$|End$|Page)/.test(e.key)) {
      setTimeout(() => { if (reglaTecla != null) { L.regla = [reglaTecla, ajustar(E.t)]; sucio.linea = true; programar(); } });
    }
  });
  // Las teclas de un deslizador: Inicio y Fin, los extremos; Av Pág y Re Pág, un cuarto de lo que se ve (una flecha es un
  // cuarentavo, base.js). El tabulador pasa de la regla a la marca elegida, que en la página va detrás de todas las filas.
  pista.addEventListener('keydown', (e) => {
    if (e.altKey || e.metaKey || e.ctrlKey) return;
    const t = { Home: BE.T_MIN, End: BE.T_MAX, PageUp: E.t + span() / 4, PageDown: E.t - span() / 4 }[e.key];
    if (t != null) { e.preventDefault(); setT(t); BE.asegurarVisible(E.t, false); return; }
    if (e.key !== 'Tab' || e.shiftKey || e.target !== ([...pista.querySelectorAll('[tabindex="0"]')].at(-1) || pista)) return;
    const it = E.sel && marcasDeSel(BE.selTexto(E.sel))[0];
    if (it) { e.preventDefault(); enfocar(it); }
  });
  pista.addEventListener('keydown', (e) => {
    const g = e.target.closest?.('[data-marcador], [data-linea]');
    if (g && e.key === 'Enter') { e.preventDefault(); g.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
  });

  // Los carriles: arrastrar mueve el tiempo; un clic en una marca la elige; un clic en un hueco suelta la selección o,
  // sin selección, pone el cursor ahí. Con el dedo: arriba y abajo baja por los carriles, de lado mueve el tiempo, dos
  // dedos cambian la escala, y un toque a menos de 12 px de una marca de esa fila la elige.
  const punteros = new Map();
  let arrastre = null, pinza = null, tragarClic = false;
  filas.addEventListener('pointerdown', (e) => {
    const pistaC = e.target.closest('.carril-pista');
    if (!pistaC || e.button > 0) return;
    // La regla no cuenta como dedo: si se contara, el siguiente arrastre de un dedo sería una pinza.
    if (!punteros.size && (e.altKey || L.modoRegla)) { empezarRegla(e, filas); return; }
    punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
    tragarClic = false;
    if (punteros.size === 2) {
      const [p, q] = [...punteros.values()];
      const x = (p.x + q.x) / 2 - pista.getBoundingClientRect().left;
      pinza = { d0: Math.hypot(p.x - q.x, p.y - q.y), s0: span(), t: tDe(x), x };
      arrastre = null; tragarClic = true;
      // Un arrastre que se vuelve pinza suelta las filas congeladas: si no, nadie las soltaría.
      if (hold) { hold = null; sucio.linea = true; programar(); }
      return;
    }
    arrastre = { id: e.pointerId, x0: e.clientX, y0: e.clientY, v0: E.vista[0], movido: false, pista: pistaC, marca: e.target.closest('.m'), raton: e.pointerType === 'mouse' };
  });
  window.addEventListener('pointermove', (e) => {
    if (regla?.el === filas) { moverRegla(e); return; }
    if (!punteros.has(e.pointerId)) return;
    punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinza && punteros.size >= 2) {
      const [p, q] = [...punteros.values()];
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      if (d > 10) {
        const s = clamp(pinza.s0 * pinza.d0 / d, SPAN_MIN, spanMax());
        const v0 = clamp(pinza.t - (pinza.x / anchoLinea) * s, BE.T_MIN, BE.T_MAX - s);
        E.vista = [v0, v0 + s]; sucio.linea = true; programar();
      }
      return;
    }
    if (!arrastre || arrastre.id !== e.pointerId) return;
    const dx = e.clientX - arrastre.x0, dy = e.clientY - arrastre.y0;
    // Con el ratón, arrastrar en vertical recorre los carriles: la rueda sobre ellos cambia la escala. Con el dedo lo hace
    // el navegador (touch-action: pan-y).
    if (arrastre.raton && arrastre.top == null && !arrastre.movido && Math.abs(dy) > 6 && Math.abs(dy) > Math.abs(dx)) {
      arrastre.top = cuerpo.scrollTop; tragarClic = true;
    }
    if (arrastre.top != null) { cuerpo.scrollTop = arrastre.top - dy; return; }
    if (!arrastre.movido && Math.abs(dx) > (arrastre.raton ? 6 : 10) && Math.abs(dx) > Math.abs(dy)) {
      arrastre.movido = true; tragarClic = true;
      hold = { rows: new Map(), edge: new Map() };
      try { filas.setPointerCapture(e.pointerId); } catch { /* puntero sintético */ }
    }
    if (arrastre.movido) moverVista(arrastre.v0 - (dx / anchoLinea) * span());
  });
  const tocarCerca = (e, pistaC) => {
    const c = carrilesVista.find((x) => carrilEls.get(x.id)?.pista === pistaC);
    if (!c || !c.out) return null;
    const r = pistaC.getBoundingClientRect();
    const x = e.clientX - r.left, fila = Math.floor((e.clientY - r.top - c.decor) / G.row);
    let mejor = null, d = 13;
    for (const it of c.out.visible) {
      if (it._drow !== fila) continue;
      const dd = x < it._hit[0] ? it._hit[0] - x : x > it._hit[1] ? x - it._hit[1] : 0;
      if (dd < d) { d = dd; mejor = it; }
    }
    return mejor && { it: mejor, t: tDe(clamp(x, mejor._hit[0], mejor._hit[1])) };
  };
  const fin = (e) => {
    if (regla?.el === filas) { punteros.delete(e.pointerId); acabarRegla(); return; }
    if (!punteros.has(e.pointerId)) return;
    punteros.delete(e.pointerId);
    if (pinza) { if (!punteros.size) pinza = null; return; }
    const a = arrastre;
    if (!a || a.id !== e.pointerId) return;
    arrastre = null;
    if (a.movido) { hold = null; sucio.linea = true; programar(); return; }
    if (a.top != null) { aMano = true; cuadrarFila(); return; }
    if (e.type !== 'pointerup' || a.cancelado) return;
    // Con el dedo decide esta línea, no el navegador, que ajusta el toque a su manera y a veces a la marca de al lado: la
    // marca bajo el dedo o, si no hay, la de esa fila a menos de 12 px. El clic que da después el navegador no cuenta.
    if (!a.raton) {
      const it = a.marca && marcasVisibles().find(({ it: x }) => x.id === a.marca.dataset.id)?.it;
      const cerca = it ? { it, t: tDe(e.clientX - pista.getBoundingClientRect().left) } : tocarCerca(e, a.pista);
      if (cerca) { tragarClic = true; elegirMarca(cerca.it, cerca.t, true); return; }
    }
    if (a.marca) return;   // con el ratón, una marca la elige su clic
    // Un mes con el nombre cortado lo nombra entero.
    const mes = e.target.closest?.('g.mes[data-aviso]');
    if (mes && !E.sel) { BE.avisar(mes.dataset.aviso, 6000); return; }
    if (E.sel) { BE.limpiarSeleccion(); vivo('Nada elegido.'); }
    else setT(tDe(e.clientX - pista.getBoundingClientRect().left));
  };
  window.addEventListener('pointerup', fin);
  window.addEventListener('pointercancel', (e) => { if (arrastre?.id === e.pointerId) arrastre.cancelado = true; fin(e); });
  filas.addEventListener('click', (e) => {
    const b = e.target.closest('.m');
    if (!b) return;
    if (tragarClic) { tragarClic = false; e.preventDefault(); e.stopPropagation(); return; }
    const it = marcasVisibles().find(({ it: x }) => x.id === b.dataset.id)?.it;
    if (it) elegirMarca(it, e.detail === 0 ? null : tDe(e.clientX - pista.getBoundingClientRect().left));
  });
  // Una marca unida («Babilonia · 15») dice la estancia que hay debajo del puntero.
  // Pasa con cada movimiento del ratón: no busca la marca ni mide la página más que al entrar en ella.
  let bajoRaton = null, izqPista = 0;
  filas.addEventListener('mousemove', (e) => {
    const b = arrastre ? null : e.target.closest('.m'), it = b?._it;
    if (!it?.members) { bajoRaton = null; return; }
    if (b !== bajoRaton) { bajoRaton = b; izqPista = pista.getBoundingClientRect().left; }
    const m = FIL.memberAt(it, tDe(e.clientX - izqPista), (4 / anchoLinea) * span());
    const texto = textoSuceso(m) || `${m.name}${m.fecha ? ` · ${m.fecha}` : ''}`;
    if (b.title !== texto) { b.title = texto; it._sigue = undefined; }
  });
  filas.addEventListener('dblclick', (e) => { if (e.target.closest('.carril-pista')) e.preventDefault(); });
  filas.addEventListener('keydown', teclaMarca);
  filas.addEventListener('keydown', (e) => { if (e.key === 'Escape' && E.sel && e.target.closest('.m')) vivo('Nada elegido.'); });
  filas.addEventListener('focusin', (e) => { const b = e.target.closest('.m'); if (b) focoId = b.dataset.id; });
  $('#linea-ir-sel').addEventListener('click', (e) => irASel(e.currentTarget));
  // Al pie de las filas fijadas, la vuelta a todas: quien recibe el enlace no sabe que hay un menú.
  const todas = document.createElement('button');
  todas.type = 'button'; todas.id = 'linea-todas'; todas.className = 'be-btn be-btn--sm linea-todas'; todas.hidden = true;
  todas.textContent = tr('Ver todas las filas');
  filas.after(todas);
  todas.addEventListener('click', () => { ponerSolo(false); $('.carriles-boton').focus({ preventScroll: true }); });
  const masAbajo = document.createElement('button');
  masAbajo.type = 'button'; masAbajo.id = 'linea-mas-abajo'; masAbajo.className = 'linea-mas-abajo'; masAbajo.hidden = true;
  // En la fila de la regla, junto al botón de las filas: al pie de la columna tapaba el nombre y el alfiler del último
  // carril.
  masAbajo.innerHTML = '<span aria-hidden="true">↓</span>';
  masAbajo.title = tr('Ver más filas abajo');
  masAbajo.setAttribute('aria-label', tr('Ver más filas abajo'));
  $('#carriles').appendChild(masAbajo);
  masAbajo.addEventListener('click', () => {
    const paso = Math.max(48, Math.round((cuerpo.clientHeight - cabAlto) * 0.7));
    cuerpo.scrollTo({ top: filaEntera(cuerpo.scrollTop + mesesFijos + paso) - mesesFijos, behavior: movimiento() });
  });
  // En pantallas estrechas, toda la fila superior de la hoja (.sobre-hoja) permite arrastrar su altura, no solo la barra gris.
  const sobreHoja = $('.sobre-hoja');
  if (sobreHoja) {
    let arr = null;
    sobreHoja.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !estrecha()) return;
      arr = { y: e.clientY, h: $('#panel').offsetHeight, movido: false };
    });
    sobreHoja.addEventListener('pointermove', (e) => {
      if (!arr) return;
      const dy = e.clientY - arr.y;
      if (!arr.movido && Math.abs(dy) < 6) return;
      if (!arr.movido) {
        arr.movido = true;
        document.documentElement.classList.add('marco-arrastrando');
        try { sobreHoja.setPointerCapture(e.pointerId); } catch { /* puntero sintético */ }
        if (E.hojaPlegada && dy < 0) $('#hoja-asa')?.click();
        if (dy < 0) arr.h += BE.cederLinea();
      }
      e.preventDefault();
      const maxH = Math.max(96, innerHeight - 56 - ($('#linea').offsetHeight || 184) - 40);
      const nh = Math.round(clamp(arr.h - dy, 96, maxH));
      $('#app').style.setProperty('--hoja-h', `${nh}px`);
      try { sessionStorage.setItem('biblical-atlas:marco:hoja', String(nh)); } catch { /* sin almacenamiento */ }
      sucio.linea = sucio.etiquetas = true; programar();
    });
    const soltarHoja = () => {
      if (!arr) return;
      if (arr.movido) { sobreHoja.dataset.arrastrado = '1'; setTimeout(() => { delete sobreHoja.dataset.arrastrado; }, 0); }
      arr = null;
      document.documentElement.classList.remove('marco-arrastrando');
    };
    // En la ventana: antes de los 6 px la fila no tiene el puntero capturado, y soltado fuera de ella no se enteraba.
    addEventListener('pointerup', soltarHoja);
    addEventListener('pointercancel', soltarHoja);
    sobreHoja.addEventListener('click', (e) => { if (sobreHoja.dataset.arrastrado) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  }

  document.querySelectorAll('[data-zoom]').forEach((b) => b.addEventListener('click', () => ponerEscala(+b.dataset.zoom)));
  $('#linea-fecha').addEventListener('click', () => ponerGrande(true, true));
  // base.js is about to open the address: a shared link starts folded, at whatever stop it says. A reload, and Back or
  // Forward from another page, leave it as the reader had it, unless they left the landing page before the data were there.
  if (document.documentElement.classList.contains('be-con-portada') || performance.getEntriesByType?.('navigation')[0]?.type === 'navigate') { L.arrival = location.hash; foldLineFor(L.arrival); }
  // En el teléfono, tirar hacia arriba de la línea plegada la abre, y tirar hacia abajo de la barra de la abierta la pliega.
  // Cuenta solo el dedo que empezó: otro que se pose o se levante no cambia nada.
  let tiron = null;
  $('#linea').addEventListener('pointerdown', (e) => {
    if (tiron && tiron.id !== e.pointerId) return;
    const deRaya = plegada();
    tiron = !estrecha() || presenting() || e.button > 0 || e.target.closest('#follow, #vista-sincronia') || !(deRaya || e.target.closest('.linea-barra')) ? null
      : { id: e.pointerId, x: e.clientX, y: e.clientY, deRaya, t: e.target.closest('#pista') ? E.t : null };
  }, true);
  window.addEventListener('pointermove', (e) => {
    if (tiron?.id !== e.pointerId) return;
    const dx = Math.abs(e.clientX - tiron.x), dy = (e.clientY - tiron.y) * (tiron.deRaya ? -1 : 1);
    if (dx > 10 && dx > Math.abs(dy)) { tiron = null; return; }   // de lado: es la fecha lo que se mueve
    if (dy < 24) return;
    const { deRaya, t } = tiron;
    tiron = null;
    e.stopImmediatePropagation();
    if (t != null) {   // el dedo había movido la fecha al posarse: vuelve a la que era
      enRegla = null;
      settle();
      setT(t);
    }
    ponerGrande(deRaya, true);
  }, true);
  for (const tipo of ['pointerup', 'pointercancel']) window.addEventListener(tipo, (e) => { if (tiron?.id === e.pointerId) tiron = null; }, true);
  nombrarAlto();
  // Al girar el teléfono o cambiar el ancho de la ventana, cada forma de la página abre como siempre.
  telefono.addEventListener('change', () => { tiron = null; nombrarAlto(); if (telefono.matches && presenting()) ponerGrande(false, false, abierta); else ponerGrande(altaDeInicio()); });
  $('#reproducir').addEventListener('click', () => BE.alternarReproduccion());
  $('#anterior').addEventListener('click', () => saltar(-1));
  $('#siguiente').addEventListener('click', () => saltar(1));
  new ResizeObserver(() => { sucio.linea = true; programar(); }).observe(pista);
  new ResizeObserver(() => { ventanaMarcas(false); pintarIrSel(); pintarMasAbajo(); }).observe(cuerpo);
  new MutationObserver(() => {
    if (E.sel?.tipo === 'persona') carrilPorVer = E.sel.id;
    sucio.linea = sucio.cursor = true; programar();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  // Con la letra ya cargada, los anchos cambian: la barra se vuelve a ajustar y los nombres se vuelven a medir.
  BE.conLetra(() => {
    claveBarra = claveBarraAlta = claveLetra = claveNombres = ''; ajustarBarra();
    if (E.sel?.tipo === 'persona') carrilPorVer = E.sel.id; else filaPorVer = BE.selTexto(E.sel);
    sucio.linea = sucio.etiquetas = true; programar();
  });
  BE.pintores.push(ajustarBarraAlta);
  BE.pintores.push(() => vigilarReproduccion());
  BE.pintores.push(pintarReproducir, seguirParada);
}

/** Momentos a los que saltan «anterior» y «siguiente» (T-13): con algo seleccionado, lo suyo; sin selección, las paradas,
    las cartas, los sucesos y el comienzo de cada periodo. */
/** Los sucesos de la persona abierta, uno a uno y en el orden de su ficha. Los cambios de estancia no: no enseñaban nada.
    Dos del mismo momento quedan a unas horas uno de otro, un poco más de lo que `saltar` (base.js) toma por el mismo. */
function hitosDePersona(id) {
  const ms = BE.eventsForPerson(id).map((e) => ({ t: BE.momentoEvento(e), n: e.orden_relato?.orden ?? 0 })).filter((m) => m.t != null).sort((a, b) => a.t - b.t || a.n - b.n);
  let antes = -Infinity;
  return ms.map(({ t }) => (antes = Math.max(t, antes + 0.0012)));
}
BE.hitos = () => {
  if (E.sel?.tipo === 'persona') { const suyos = hitosDePersona(E.sel.id); if (suyos.length) return suyos; }
  let ts = [];
  const r = E.resaltado;
  if (r) {
    for (const m of momentosFoco()) ts.push(m.t);
    for (const k of r.claves) {
      if (k.startsWith('carta:')) { const c = BE.D.cartas.find((x) => `carta:${x.id}` === k); const m = c && BE.momentoCarta(c); if (m != null) ts.push(m); }
      if (k.startsWith('periodo:')) { const p = BE.D.periodos.find((x) => `periodo:${x.id}` === k); const tr = p && BE.tramoPeriodo(p); if (tr) ts.push(BE.inicioPeriodo(p) + 0.01, tr[1] - 0.01); }
    }
  }
  if (!ts.length) {
    ts = BE.P.map((s) => (s.a + s.b) / 2).concat(BE.D.cartas.map(BE.momentoCarta).filter((x) => x != null));
    for (const e of BE.D.eventos || []) { const m = BE.momentoEvento(e); if (m != null) ts.push(m); }
    for (const p of BE.D.periodos || []) { const tr = tramo(p.fecha); if (tr && p.tipo !== 'era') ts.push(tr[0] + 0.01); }
  }
  return [...new Set(ts.map((x) => Math.round(x * 1000) / 1000))].sort((a, b) => a - b);
};

// Parámetros de la dirección: carriles fijados, fechas seculares, pausa, regla, bucle y línea ampliada.
const rango = (r) => (r ? `${Math.min(...r).toFixed(3)}~${Math.max(...r).toFixed(3)}` : null);
const leerRango = (v) => { const m = String(v || '').match(/^(-?[\d.]+)~(-?[\d.]+)$/); return m ? [+m[1], +m[2]] : null; };
BE.parametros.push(
  { nombre: 'carriles', escribir: () => (L.fijados.length ? L.fijados.join(',') : null), leer: (v) => { L.fijados = v ? v.split(',').filter((id) => carrilPorId(id)) : []; claveEtiquetas = ''; } },
  { nombre: 'solo', escribir: () => (L.solo ? 'fijadas' : null), leer: (v) => { L.solo = v === 'fijadas' && !!L.fijados.length; } },
  { nombre: 'secular', escribir: () => (L.secular ? null : '0'), leer: (v) => { L.secular = v !== '0'; } },
  { nombre: 'pausa', escribir: () => (L.pausa ? null : '0'), leer: (v) => { L.pausa = v !== '0'; } },
  // Velocidad elegida a mano, con palabras: «vel=3-meses» (por segundo).
  { nombre: 'vel', escribir: () => (L.vel != null || L.ritmo ? claveVel(velocidadActual()) : null), leer: (v) => { L.ritmo = 0; const i = VELOCIDADES.findIndex((x) => claveVel(x) === v); L.vel = i >= 0 ? i : null; } },
  { nombre: 'regla', escribir: () => rango(L.regla), leer: (v) => { L.regla = leerRango(v); } },
  { nombre: 'bucle', escribir: () => rango(L.bucle), leer: (v) => { L.bucle = leerRango(v); } },
  // La línea alta es como abre en la pantalla ancha y alta: la dirección solo lo dice cuando no es lo de siempre
  // («linea=normal» en esa pantalla, «linea=grande» en el móvil o en una pantalla baja). El móvil no escribe «normal»: su
  // línea plegada no dice nada de cómo ha de verla en una pantalla ancha quien abra el enlace. Mientras «Ahora mismo» o la
  // presentación la tienen plegada, la dirección dice y pone lo que devolverá al cerrarse.
  { nombre: 'linea', escribir: () => { const on = prestada ?? L.grande; return on === altaDeInicio() || (estrecha() && !on) ? null : on ? 'grande' : 'normal'; },
    leer: (v) => { const on = v === 'grande' ? true : v === 'normal' && !estrecha() ? false : altaDeInicio(); if (prestada != null) { prestada = on; return; } if (on !== $('#app').classList.contains('linea-grande')) ponerGrande(on); else { L.grande = on; plegarLinea(); } } },
  // Sin «meses» en la dirección vale lo de siempre: ambos, también en el móvil.
  { nombre: 'meses', escribir: () => L.meses, leer: (v) => { L.meses = MODOS_MESES.some(([k]) => k === v) ? v : null; } },
);

// La marca pulsada la última vez, para la entrada del historial (buscar.js): al volver a una entrada con Atrás o
// Adelante la línea la recupera, y un primer clic en ella la suelta, como antes de irse. Si se pulsó en el carril de
// una persona, la entrada guarda también de quién es: ese carril solo está mientras su persona o una de sus marcas
// está elegida, y sin él la marca volvería sin sitio donde verse.
const marcaPulsada = () => lastClicked?.sel === BE.selTexto(E.sel) ? lastClicked.id : null;
const carrilPulsado = () => (lastClicked ? personaSel : null);
function ponerMarcaPulsada(id, persona = null) {
  lastClicked = id ? { id, sel: BE.selTexto(E.sel) } : null;
  if (lastClicked && persona) personaSel = persona;
}

Object.assign(BE, {
  pintarLineaFija, pintarCursor, fechaVisible, iniciarLinea, irA, encuadrarTiempo, duracion, ponerGrande, prestarLinea, presenting, foldLine, foldLineFor, alternarGrande, lineaAbierta, plegarLinea, colorPotencia, fmtMes,
  marcaPulsada, carrilPulsado, ponerMarcaPulsada, lineaEstado: L, SPAN_MIN,
});
})();
