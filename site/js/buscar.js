/* biblical-atlas · búsqueda y enlaces: la caja de arriba y su lista de resultados. Cada tipo registrado aporta sus
   resultados con buscar(q, nq, puntuar); aquí se añaden los años («607 a.e.c.», B-03), las preguntas de forma fija
   («Babilonia en 30», «Loida y Pablo», B-04), la vista previa del resultado activo (B-01), las fechas de cada
   resultado (B-06) y las sugerencias cuando no hay nada. También viven aquí atrás y adelante de verdad (B-15),
   «Citar» (B-11) y el anuncio para lectores de pantalla (D-08). Dueño durante el reparto: app-estudio. */
'use strict';
(() => {
const BE = window.BE;
const { E, norm, esc, $, seleccionar, fechaCorta, fmtAnio, fmtCursor } = BE;

// Orden de los grupos en la lista. Un grupo que no está aquí va al final.
const GRUPO_OTROS = 'También lo nombran';
const ORDEN_GRUPOS = ['Preguntas', 'Fechas', 'Meses hebreos', 'Pasajes', 'Personas', 'Lugares', 'Libros', 'Cartas', 'Viajes', 'Sucesos', 'Periodos', 'Hallazgos', 'Recorridos'];
const ordenGrupo = (g) => { const i = ORDEN_GRUPOS.indexOf(g); return i < 0 ? ORDEN_GRUPOS.length : i; };
// El texto de ayuda de una caja de búsqueda: el más largo que quepa entero de los que se le dan, y si ninguno cabe,
// ninguno. Cortado se leía «Buscar pe» en el móvil y «Buscar persona, lugar» en la tableta.
// BE.ajustarAyuda(input, ...cortos) lo usa también la portada.
const lienzoAyuda = document.createElement('canvas').getContext('2d');
BE.ajustarAyuda = (input, ...cortos) => {
  if (!input || !lienzoAyuda) return;
  const textos = [input.placeholder, ...cortos];
  const poner = () => {
    lienzoAyuda.font = getComputedStyle(input).font;
    input.placeholder = textos.find((t) => lienzoAyuda.measureText(t).width <= input.clientWidth - 4) || '';
  };
  if (window.ResizeObserver) new ResizeObserver(poner).observe(input);
  BE.conLetra(poner);
};
const TIPO_TEXTO = { persona: 'persona', lugar: 'lugar', carta: 'carta', viaje: 'viaje', evento: 'suceso', periodo: 'periodo', pasaje: 'capítulo', libro: 'libro', hallazgo: 'hallazgo', recorrido: 'recorrido', parada: 'parada' };

// Only index candidate strings. Queries stay out of the cache, and translated
// names added by the detail chunk use their own text as the key.
const candidates = new Map(), numbered = [];
function normalizedCandidate(text) {
  let match = candidates.get(text);
  if (!match) {
    const name = norm(text);
    match = { name, words: name.split(/[\s-]+/), i: numbered.length };
    numbered.push(match);
    candidates.set(text, match);
  }
  return match;
}

// ---------------------------------------------------------------------------
// Con las palabras de cada uno: «templo de Jerusalén 587», «cruzan el mar». Lo escrito casi nunca es un trozo del título,
// así que, si no lo es, valen sus palabras en cualquier orden y con otra terminación. Las otras maneras de llamar a algo
// («la salida de Egipto») no están aquí: son datos, los `other_names` de su ficha.
// ---------------------------------------------------------------------------
const VACIAS = new Set(('a al ante como con cual cuales cuando cuanto cuantos de del desde donde el en entre era es esta estaba fue ha hasta hay la las le les lo los '
  + 'mas me mi no o para pero por porque que quien quienes se si sin sobre son su sus tu u un una unas uno unos y ya').split(' '));
/** Una palabra sin su terminación: «cruzan», «cruza» y «cruzó» son «cruz»; «leones» y «león», «leon». */
function raiz(w) {
  if (w.length < 4 || /\d/.test(w)) return w;
  if (/^(?:murio|murieron|morir)$/.test(w)) return 'muer';   // «¿dónde murió Moisés?» es «Muere Moisés en el monte Nebo»
  const r = w.replace(/(?:ieron|aron|iendo|ando|io|es|s)$|(?<=[a-z]{3}[ae])n$/, '');
  return r.length > 3 ? r.replace(/[aeo]$/, '') : r.length === 3 ? r : w;
}
const limpia = (w) => w.replace(/[^a-z0-9]+/g, '');
// Cada palabra del atlas, una vez, con los números de los nombres que la llevan: { w, r, en }. Así lo escrito se compara
// con cada palabra una vez, y no con todas las de cada ficha en cada tecla.
const palabras = new Map();
let indexados = 0;
/** Qué letras tiene una palabra, un bit por letra. Dos palabras a `d` letras de distancia difieren como mucho en 2·d bits:
    con eso casi ninguna de las miles del atlas llega a compararse letra a letra. */
const letrasDe = (w) => { let m = 0; for (let i = 0; i < w.length; i++) { const c = w.charCodeAt(i) - 97; if (c >= 0 && c < 26) m |= 1 << c; } return m; };
const lejos = (a, b, d) => bits(a ^ b) > 2 * d;
function indexar() {
  for (; indexados < numbered.length; indexados++) {
    for (const x of numbered[indexados].words) {
      const w = limpia(x);
      if (!w) continue;
      let p = palabras.get(w);
      if (!p) palabras.set(w, p = { w, r: raiz(w), letras: letrasDe(w), en: [] });
      p.en.push(indexados);
    }
  }
}
/** Las palabras con contenido de lo escrito, ya normalizado; si no queda ninguna («los»), nada. */
const palabrasDe = (nq) => nq.split(/[\s-]+/).map(limpia).filter((w) => w && !VACIAS.has(w)).slice(0, 12).map((w) => ({ w, r: raiz(w) }));
/** ¿Es la palabra escrita `q` esta `p`? Su principio, o la misma raíz con otra terminación. */
const mismaPalabra = (q, p) => p.w.startsWith(q.w) || p.r === q.r || (q.r.length > 3 && p.r.startsWith(q.r))
  || (p.r.length > 3 && q.r.length - p.r.length <= 2 && q.r.startsWith(p.r));
/** Qué palabras de lo escrito lleva cada nombre, un bit por palabra: marcas[número del nombre]. */
function marcasDe(qs) {
  indexar();
  const marcas = new Uint16Array(numbered.length);
  for (const p of palabras.values()) for (let i = 0; i < qs.length; i++) if (mismaPalabra(qs[i], p)) for (const k of p.en) marcas[k] |= 1 << i;
  return marcas;
}
/** Las de un nombre leído después de contar, que solo pasa en la primera búsqueda. */
const marcaNueva = (qs, c) => qs.reduce((m, q, i) => (c.words.some((x) => { const w = limpia(x); return w && mismaPalabra(q, { w, r: raiz(w) }); }) ? m | 1 << i : m), 0);

const NINGUNA = new Uint16Array(0);
const bits = (n) => { let k = 0; for (; n; n &= n - 1) k++; return k; };
/** Cuánto se parece lo escrito a los nombres de una ficha (`textos`): 100 si es uno, 80 o 60 si uno, o una palabra suya,
    empieza así, 30 si es un trozo. Si no, y son varias palabras, de 10 a 28 si las tiene todas: más cuanto menos nombre
    sobra. `extra()` completa lo que le falte al nombre: el año de un suceso, de quién es un viaje; Con
    `amplia` vale también `quien()`, quién es una persona, aunque el nombre no diga nada («madre de Timoteo», 5 puntos), y
    puede faltar una palabra de tres o más (menos de 1 punto). */
function puntuador(nq, { amplia = false } = {}) {
  const qs = amplia || /\s/.test(nq) ? palabrasDe(nq) : [], todas = (1 << qs.length) - 1;
  const marcas = todas ? marcasDe(qs) : NINGUNA, marca = (c) => (c.i < marcas.length ? marcas[c.i] : marcaNueva(qs, c));
  return (textos, extra, quien) => {
    let mejor = 0, hay = 0, largo = 0;
    for (const t of textos) {
      const c = normalizedCandidate(t), n = c.name;
      if (!n) continue;
      if (n === nq) mejor = Math.max(mejor, 100);
      else if (n.startsWith(nq)) mejor = Math.max(mejor, 80);
      else if (c.words.some((p) => p.startsWith(nq))) mejor = Math.max(mejor, 60);
      else if (nq.length >= 3 && n.includes(nq)) mejor = Math.max(mejor, 30);
      if (todas === 0) continue;
      const m = marca(c);
      if (m !== 0) { hay |= m; if (largo === 0 || c.words.length < largo) largo = c.words.length; }
    }
    if (mejor || todas === 0) return mejor;
    const enNombre = bits(hay);
    if (hay !== 0 && hay !== todas && extra) for (const t of extra()) hay |= marca(normalizedCandidate(t));
    if (amplia && hay !== todas && quien) for (const t of quien()) hay |= marca(normalizedCandidate(t));
    if (hay === 0) return 0;
    const puntos = largo ? 10 + 18 * Math.min(1, qs.length / largo) * enNombre / qs.length : 5, falta = todas & ~hay;
    if (falta === 0) return puntos;
    return amplia && largo && qs.length > 2 && !(falta & (falta - 1)) ? puntos / 100 : 0;
  };
}
// Las palabras populares de una ficha van en `search`, detrás de la barra («| las diez plagas de Egipto las 10 plagas»), sueltas
// o en expresiones. Estas, solas, no llevan a ninguna ficha.
const POPULAR_STOP_WORDS = new Set(['de', 'del', 'el', 'en', 'la', 'las', 'los', 'no', 'que', 'se', 'sus', 'y']);
const popularText = (normalized) => normalized.split('|')[1] || '';
const significant = (text) => text.split(/\s+/).filter((w) => w && !POPULAR_STOP_WORDS.has(w));
/** ¿Es lo escrito una expresión popular de este texto? Dos palabras seguidas o más, sin contar artículos («la tumba vacía»), o
    todas las que tiene («el pesebre»). Una suelta entre varias no basta: «estrella en 33» es solo la fecha. */
function isPopularPhrase(normalized, asked) {
  const words = significant(popularText(normalized));
  return asked.length > 0 && (asked.length > 1 || words.length === 1) && ` ${words.join(' ')} `.includes(` ${asked.join(' ')} `);
}
/** Puntuación estricta para las preguntas de forma fija: el nombre entero (100), o el nombre al principio y hasta el
    final de una palabra, o una expresión popular entera (90). «Judá» no es «Judas Barsabás»; «Pablo» sí es «Pablo de Tarso». */
function puntuadorEstricto(nq) {
  const asked = significant(nq);
  return (textos) => {
    let mejor = 0;
    for (const t of textos) {
      const n = normalizedCandidate(t).name;
      if (!n) continue;
      if (n === nq) return 100;
      if (n.startsWith(nq) && /^[\s,(-]/.test(n.slice(nq.length))) mejor = 90;
      else if (mejor === 0 && n.includes('|') && isPopularPhrase(n, asked)) mejor = 90;
    }
    return mejor;
  };
}
/** Resultados de todos los tipos registrados, sin repetir una misma selección. Una parte de un lugar («Puerta de las
    Ovejas», `parte`) abre la ficha del lugar y es una fila aparte de él y de sus otras partes; dos pasajes del mismo
    capítulo (`tramo`), también. */
function resultadosTipos(q, fabrica = puntuador) {
  const nq = norm(q).trim();
  if (!nq) return [];
  const puntuar = fabrica(nq);
  const porSel = new Map();
  for (const def of BE.tipos.values()) {
    if (!def.buscar) continue;
    for (const r of def.buscar(q, nq, puntuar) || []) {
      const k = r.parte || r.tramo ? `${BE.selTexto(r.sel)}|${r.parte || r.titulo}` : BE.selTexto(r.sel);
      if (!porSel.has(k) || porSel.get(k).puntos < r.puntos) porSel.set(k, r);
    }
  }
  return [...porSel.values()];
}

// ---------------------------------------------------------------------------
// Años (B-03) y preguntas de forma fija (B-04)
// ---------------------------------------------------------------------------
// Las maneras de decir la era, en español y como la dicen un libro o una página en inglés (BC, BCE, AD, CE).
const ANTES_DE_CRISTO = 'a\\.?\\s*(?:e\\.?\\s*c|(?:de\\s+)?c)\\.?|antes\\s+de\\s+(?:cristo|nuestra\\s+era|la\\s+era\\s+comun)|b\\.?\\s*c\\.?(?:\\s*e\\.?)?';
const DESPUES_DE_CRISTO = 'e\\.?\\s*c\\.?|d\\.?\\s*(?:de\\s+)?c\\.?|(?:despues\\s+de\\s+cristo|de\\s+nuestra\\s+era)|a\\.?\\s*d\\.?|c\\.?\\s*e\\.?';
const ANIO = new RegExp(`^(?:c\\.?\\s*|hacia\\s+|el\\s+|en\\s+|ano\\s+|a\\.?d\\.?\\s+)*(\\d{1,9})\\s*(?:(${ANTES_DE_CRISTO})|(${DESPUES_DE_CRISTO}))?$`);
/** «607 a.e.c.», «c. 51 e.c.», «51», «4026 aec», «1.513 a. de C.», «33 AD» → año astronómico (537 a.e.c. = −536), o null. */
function leerAnio(s) {
  const m = norm(s).trim().replace(/[¿?]/g, '').replace(/(\d)\.(\d{3})(?!\d)/g, '$1$2').match(ANIO);
  const n = m ? +m[1] : 0;
  return n < 1 ? null : m[2] ? 1 - n : n;   // no hubo año 0
}
const enRango = (y) => y >= BE.T_MIN && y <= BE.T_MAX;
/** El libro y el capítulo de «hechos 29» o «Eze 47-49» cuando el libro no llega a ese capítulo: { lib, cap }, o null. */
function capituloDeMas(q) {
  const m = norm(q).trim().match(/^(.+?)\.?\s+(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?(\s*[:.,]\s*\d.*)?$/), lib = m && BE.libro(m[1]);
  if (!lib) return null;
  // En un libro de un solo capítulo un número suelto es un versículo: «Flm 23» y «Jud 3-5» son pasajes, y «Flm 26» no.
  // «Jud 1:26» dice su capítulo, y tampoco tiene ese versículo.
  if (lib.capitulos === 1 && (!(m[4] || '').includes(':') || (+m[2] === 1 && !m[3]))) return BE.tramosDe(q).length ? null : { lib, cap: 1, verso: true };
  const cap = +m[2] && +(m[3] ?? 1) && Math.max(+m[2], +(m[3] || 0));   // «Eze 47-49»: el último del tramo; ninguno es el 0
  return cap > lib.capitulos || cap === 0 ? { lib, cap } : null;
}
const ANIO_CERO = new RegExp(`^(?:(?:el|en|ano)\\s+)*0+\\s*(?:${ANTES_DE_CRISTO}|${DESPUES_DE_CRISTO})?$`);
const esAnioCero = (q) => ANIO_CERO.test(norm(q).trim());
/** Por qué no sale lo escrito, si se sabe: un capítulo que el libro no tiene, el año 0 o un año que la línea no cubre
    («4027», «Babilonia en 150 e.c.»); si no, ''. */
function avisoTramo(q) {
  const x = capituloDeMas(q);
  if (x?.verso) return BE.t('{libro} tiene 1 capítulo de {n} versículos.', { libro: x.lib.nombre, n: x.lib.versiculos[0] });
  if (x) return x.lib.capitulos === 1 ? BE.t('{libro} tiene 1 capítulo.', { libro: x.lib.nombre }) : BE.t('{libro} tiene {n} capítulos.', { libro: x.lib.nombre, n: x.lib.capitulos });
  if (esAnioCero(q)) return BE.t('No hay año 0: después de 1 a.e.c. viene 1 e.c.');
  const nq = norm(q).trim().replace(/(\d)\.(\d{3})(?!\d)/g, '$1$2');
  const m = nq.match(/(?:^|\s)((?:a\.?\s?d\.?\s*)?\d{1,9}\s*[a-z.\s]*)$/), y = m && anioPregunta(m[1]);
  return y == null || enRango(y) ? '' : BE.t('La línea de tiempo va de {desde} a {hasta}.', { desde: fmtAnio(BE.T_MIN), hasta: fmtAnio(BE.T_MAX) }).replace(/\.\.$/, '.');
}
/** El año de una pregunta. Sin «a.e.c.» ni «e.c.», un número que no cabe después de Cristo y sí antes es de antes:
    «607» es 607 a.e.c., solo y en «Jerusalén en 607» o «Jerusalén 607». La portada lo usa también antes de los datos. */
function anioPregunta(s) {
  const y = leerAnio(s);
  if (y == null) return null;
  const conEra = /\d\s*[a-z]|(?:^|\s)a\.?\s?d\.?\s*\d/.test(norm(s).trim());   // «33 AD» y «AD 33»
  return !conEra && !enRango(y) && enRango(1 - y) ? 1 - y : y;
}
/** Una entidad por su nombre, exacto o por el principio hasta el final de una palabra: persona, lugar, periodo o suceso.
    Una parte de un lugar no es una entidad: «Puerta de las Ovejas en 33» no abre Jerusalén. Con un año, entre las personas
    que se llaman así va la que vivía entonces: «José en 1749 a.e.c.» es el hijo de Jacob, y no Bernabé, que también era José. */
function entidad(texto, tipos = ['persona', 'lugar', 'periodo', 'evento', 'libro'], year = null) {
  const rs = resultadosTipos(texto, puntuadorEstricto).filter((r) => !r.parte && tipos.includes(r.sel.tipo) && r.puntos >= 90);
  rs.sort((a, b) => b.puntos - a.puntos || tipos.indexOf(a.sel.tipo) - tipos.indexOf(b.sel.tipo));
  return (year != null && namesakeInYear(rs, norm(texto).trim(), year)) || rs[0] || null;
}
/** De las personas que comparten un nombre, la que vivía ese año. Entre varias, o si no consta de ninguna, el orden de la
    lista de resultados: quien se llama así, luego quien casa mejor y luego quien tiene más hechos. null si lo primero es
    otra cosa, salvo un sitio que se llama de otra manera cuando alguien de ese nombre vivía: Israel también es «José». */
function namesakeInYear(rs, nq, year) {
  const people = rs.filter((r) => r.sel.tipo === 'persona');
  if (!people.length || (rs[0].sel.tipo !== 'persona' && esExacta(rs[0], nq))) return null;
  const alive = new Map(people.map((r) => { const span = tramoEntidad(r.sel); return [r, !!span && span[0] < year + 1 && span[1] > year]; })), weight = pesador();
  const [first] = people.sort((a, b) => alive.get(b) - alive.get(a) || esExacta(b, nq) - esExacta(a, nq) || b.puntos - a.puntos || weight(b) - weight(a) || a.titulo.localeCompare(b.titulo, 'es'));
  return rs[0].sel.tipo === 'persona' || (alive.get(first) && esExacta(first, nq)) ? first : null;
}
/** Is the open card of another time than this year? Its dates are the ones it shows; a card without dates (a place, a
    guided story, most people) is of every time, and an open end («hasta 632 a.e.c.») has no limit. An approximate date
    reaches ten years more on each side: a card of c. 844 a.e.c. is also of 843. The graph and «¿Cómo se relacionan dos?»
    are drawn from what is chosen: while one of them is open, it stays. */
function isOfAnotherTime(sel, year) {
  if (!sel || BE.estudio?.vistas.grafo?.abierta() || BE.estudio?.vistas.conexion?.abierta()) return false;
  const f = dateOf(sel), about = f?.aprox ? 10 : 0;
  return !!f && (f.desde ?? f.hasta) != null && (year < (f.desde ?? -Infinity) - about || year > (f.hasta ?? Infinity) + about);
}
/** Año central de lo que vivió o duró una entidad («en tiempos de Jesús»). */
function tramoEntidad(sel) {
  const o = objetoSel(sel);
  const f = o?.fecha || o?.abarca;
  if (f && (f.desde != null || f.hasta != null)) return [f.desde ?? f.hasta, (f.hasta ?? f.desde) + 1];
  // Sin fecha propia: lo que abarcan sus conexiones con fecha. BE.aristas lee las relaciones del detalle y guarda lo
  // que calcula: sin el detalle, la pregunta usa el momento de la persona.
  if (sel.tipo === 'persona' && BE.chunks.ready()) {
    const trs = BE.aristas(sel.id).map((a) => a.tr).filter((tr) => tr && Number.isFinite(tr[0]) && Number.isFinite(tr[1]));
    if (trs.length) return [Math.min(...trs.map((x) => x[0])), Math.max(...trs.map((x) => x[1]))];
  }
  const t = BE.momentoDe(sel);
  return t != null ? [t, t + 1] : null;
}
function saltarA(t, sel) {
  BE.historia.marcar();
  if (sel) seleccionar(sel, { mover: false });
  else if (isOfAnotherTime(E.sel, Math.floor(t))) seleccionar(null, { mover: false, encuadrar: false });
  BE.setT(t);
  BE.asegurarVisible(BE.E.t, true);
}
// ---------------------------------------------------------------------------
// Meses hebreos (be-64b.8): «Adar», «Veadar», «nisán 33», «14 nisán 33». Llevan al mes en la línea de tiempo o a su
// explicación en la página del calendario.
// ---------------------------------------------------------------------------
/** Todos los nombres de cada mes (el de siempre, los de otras épocas y los otros), normalizados. */
function nombresMes(m) {
  return [...new Set([m.nombre, ...(m.otros_nombres || []), ...(m.nombres || []).map((n) => n.nombre)].filter(Boolean).map((x) => norm(x)))];
}
/** Meses cuyo nombre es `palabra` (exacto) o empieza por ella (con tres letras o más). */
function mesesPorNombre(palabra) {
  const meses = BE.calendario?.().meses || [];
  const exactos = meses.filter((m) => nombresMes(m).includes(palabra));
  if (exactos.length || palabra.length < 3) return { meses: exactos, exacto: true };
  return { meses: meses.filter((m) => nombresMes(m).some((n) => n.startsWith(palabra))), exacto: false };
}
/** Los días de un mes calculado: 29 o 30. */
const largoMes = (M) => Math.round((M.b - M.a) / BE.DIA);
/** El mes `m` del año hebreo que contiene t, o del más cercano que lo tenga (Veadar, que solo tienen algunos años) con
    tantos días como `dia`: un mes tiene 29 o 30, según el año. */
function mesCercano(m, t, dia = 1) {
  const d = BE.diaHebreo(t);
  if (!d) return null;
  let mejor = null;
  for (let k = -3; k <= 3; k++) {
    const A = BE.anioHebreo(d.anio + k);
    const M = A.meses[m.orden - 1];
    if (!M || M.mes.id !== m.id || largoMes(M) < dia) continue;
    const dist = t >= M.a && t < M.b ? 0 : Math.min(Math.abs(M.a - t), Math.abs(M.b - t));
    if (!mejor || dist < mejor.dist) mejor = { t: M.a, anio: A.anio, M, dist };
  }
  return mejor;
}
/** El día `dia` del mes `m` en el año `y` de nuestro calendario: { t, dias } (t, su mediodía; dias, los que tuvo el mes).
    El año hebreo empieza en primavera, así que un mes de invierno puede caer en dos de los nuestros: el 25 de tebet de
    1 a.e.c. es del tebet que empezó en diciembre de 2 a.e.c. Si ese día no cae en ese año (cayó en los primeros días
    del siguiente), el más cercano. Sin ese día (el 30 de un mes de 29), t es null. null si ese año hebreo no tuvo el mes. */
function diaDelMes(m, y, dia) {
  let dias = null, cerca = null;
  for (const a of m.orden >= 11 ? [y - 1, y] : [y, y - 1]) {
    const M = BE.anioHebreo(a).meses[m.orden - 1];
    if (!M || M.mes.id !== m.id) continue;
    const t = M.a + (dia - 0.5) * BE.DIA;
    if (dia <= largoMes(M)) { if (Math.floor(t) === y) return { t, dias: largoMes(M) }; cerca ??= t; }
    else if (Math.floor(M.a + 0.5 * BE.DIA) === y) dias = largoMes(M);
  }
  return dias ? { t: null, dias } : cerca != null ? { t: cerca, dias } : null;
}
/** Nombre del mes en la época del año hebreo que empieza en y (Abib antes del exilio, Nisán después). */
const nombreMesEn = (m, y) => BE.nombreMes?.(m, y)?.nombre || m.nombre;
function irAMes(t, escala) {
  BE.historia.marcar();
  BE.irA ? BE.irA(t, escala) : BE.setT(t);
  BE.asegurarVisible(BE.E.t, true);
}
function enlaceMes(m) {
  const vista = BE.textoHash ? BE.textoHash() : location.hash.slice(1);
  // Desde el mapa, volver=atras, como los enlaces de linea.js (js/volver.js); desde la portada, no.
  const portada = vista.split('&').includes('portada=1');
  BE.escribirHash();   // la entrada del mapa se queda con su vista: «Volver al mapa» vuelve a ella
  BE.historia.dejar();
  location.href = `calendario.html${location.search}#desde=${encodeURIComponent(vista)}&mes=${encodeURIComponent(m.id)}${portada ? '' : '&volver=atras'}`;
}
function preguntasMes(nq) {
  // «segundo Adar» es lo que quiere decir Veadar; «de adar» es como lo dice quien lo oyó y no lo leyó.
  const q = nq.replace(/\b(?:segundo\s+adar|adar\s+segundo|adar\s+ii)\b/, 'veadar');
  const r = q.replace(/^(?:el\s+)?(?:mes\s+)?(?:de\s+)?/, '').match(/^(?:(\d{1,2})\s+(?:de\s+)?)?([a-z]+)(?:\s+(?:de\s+|del\s+(?:ano\s+)?|en\s+)?(.+))?$/);
  if (!r) return [];
  const dia = r[1] ? +r[1] : null, anio = r[3] != null ? anioPregunta(r[3]) : null;
  if (r[3] != null && (anio == null || !enRango(anio))) return [];
  if (dia != null && (dia < 1 || dia > 30)) return [];
  const { meses, exacto } = mesesPorNombre(r[2]);
  if (!meses.length || (!exacto && (dia != null || anio != null))) return [];
  const out = [];
  // «Ab» suelto, sin día ni año, es también el principio de Abrahán o Abdías: cuenta como un nombre a medio escribir.
  const corto = exacto && r[2].length < 3 && dia == null && anio == null;
  for (const m of meses.slice(0, 3)) {
    const puntos = exacto && !corto ? 920 : 500;
    // Un nombre a medio escribir («tam») va detrás de las personas y los lugares que también empiezan así.
    const alFinal = !exacto || corto;
    const equivale = m.equivale ? `más o menos ${m.equivale}` : '';
    if (anio != null) {
      // Con año: el mes (o el día) de ese año, calculado al elegirlo; inicioMes avisa si ese año no tuvo Veadar.
      // Un día que ese mes no tuvo (el 30 de un mes de 29) no se ofrece: se ofrece el mes, y se dice por qué.
      const d = dia != null ? diaDelMes(m, anio, dia) : null, conDia = dia != null && !(d && d.t == null);
      const nombre = nombreMesEn(m, anio), fecha = fmtAnio(d?.t != null ? Math.floor(d.t) : anio);
      const titulo = conDia ? BE.t('Ir al {dia} de {mes} de {anio}', { dia, mes: nombre, anio: fecha }) : BE.t('Ir a {mes} de {anio}', { mes: nombre, anio: fecha });
      const corto29 = dia != null && !conDia ? ` · ${BE.t('ese año tuvo {dias} días', { dias: d.dias })}` : '';
      out.push({ grupo: 'Meses hebreos', alFinal, titulo, meta: `mes hebreo${corto29}${equivale ? ` · ${equivale}` : ''} · fecha aproximada, de lunas medias`, puntos: puntos + 30, accion: () => {
        if (d?.t != null) { irAMes(d.t, 0.12); return; }
        const a = BE.inicioMes(anio, m.id);
        if (a != null) irAMes(a + ((conDia ? dia : 1) - 0.5) * BE.DIA, conDia ? 0.12 : 1.5);
      } });
    } else {
      const c = mesCercano(m, BE.E.t, dia ?? 1);
      if (c) {
        const t = dia != null ? c.M.a + (dia - 0.5) * BE.DIA : c.M.a + 0.5 * BE.DIA;
        const nombre = nombreMesEn(m, c.anio);
        out.push({ grupo: 'Meses hebreos', alFinal, titulo: dia != null ? `Ir al ${dia} de ${nombre} de ${fmtAnio(Math.floor(t))}` : `Ir a ${nombre} de ${fmtAnio(Math.floor(t))}`,
          meta: `el ${m.id === 'veadar' ? 'Veadar' : 'mes'} más cercano a la fecha del cursor${equivale ? ` · ${equivale}` : ''}`, puntos: puntos + 20, accion: () => irAMes(t, dia != null ? 0.12 : 1.5) });
      }
    }
    const nota = m.id === 'veadar' ? 'el mes que se añadía algunos años; qué es y cuándo' : `qué mes era${m.fiestas?.length ? ', sus fiestas' : ''} y sus nombres`;
    out.push({ grupo: 'Meses hebreos', alFinal, titulo: `${m.nombre} en «El calendario de la Biblia»`, meta: `${nota} · abre la página del calendario`, puntos, fuera: true, accion: () => enlaceMes(m) });
  }
  return out;
}

function preguntas(q) {
  const out = [];
  const nq = norm(q).trim().replace(/[¿?]/g, '').replace(/\s+/g, ' ');
  out.push(...preguntasMes(nq));
  if (out.length && out.some((r) => r.puntos >= 900)) return out;
  // Un año suelto: «607» es 607 a.e.c. (anioPregunta).
  const y = anioPregunta(q);
  if (y != null) {
    // Un año que la línea no cubre no se ofrece; lo dice avisoTramo.
    if (enRango(y)) out.push({ grupo: 'Fechas', titulo: `Ir a ${fmtAnio(y)}`, meta: 'mueve el cursor de tiempo y enseña quién había', puntos: 900, accion: () => saltarA(y + 0.5) });
    return out;
  }
  // «X y Y», «X ↔ Y», «de X a Y»: conexión entre dos (G-05)
  let m = nq.match(/^(?:como se relaciona\s+)?(.+?)\s+(?:y|con|<->|↔|-)\s+(.+)$/);
  if (m) {
    const a = entidad(m[1], ['persona', 'lugar']), b = entidad(m[2], ['persona', 'lugar']);
    if (a && b && BE.selTexto(a.sel) !== BE.selTexto(b.sel)) {
      out.push({ grupo: 'Preguntas', titulo: `¿Cómo se relaciona ${a.titulo} con ${b.titulo}?`, meta: 'caminos con cada paso, su fecha y su referencia', puntos: 950, sel: a.sel, fechaTexto: '', accion: () => BE.conexion.abrir(BE.selTexto(a.sel), BE.selTexto(b.sel)) });
    }
  }
  // «qué pasaba en X en tiempos de Y», «quién había en X en la época de Y»
  m = nq.match(/^(?:que pasaba en |quien habia en |quienes habia en |quien estaba en |donde estaba )?(.+?) en (?:tiempos|tiempo|la epoca|epoca|vida) de (.+)$/);
  if (m) {
    const a = entidad(m[1]), b = entidad(m[2], ['persona', 'periodo', 'evento']);
    const tr = b && tramoEntidad(b.sel);
    if (a && tr) {
      const t = Math.max(tr[0], Math.min(tr[1] - 0.01, (tr[0] + tr[1]) / 2));
      out.push({ grupo: 'Preguntas', titulo: `${a.titulo} en tiempos de ${b.titulo}`, meta: `abre ${a.titulo} en ${fmtAnio(Math.floor(t))}, dentro de ${fechaCorta({ desde: Math.floor(tr[0]), hasta: Math.ceil(tr[1]) - 1 })}`, puntos: 950, sel: a.sel, accion: () => saltarA(t, a.sel) });
    }
    return out;
  }
  // «Babilonia en 30», «quién había en Judá en 520 a.e.c.», «dónde estaba Pablo en 51»
  m = nq.match(/^(?:que pasaba en |quien habia en |quienes habia en |quien estaba en |donde estaba )?(.+?) en (?:el (?:ano )?)?(.+)$/);
  if (m) {
    const y2 = anioPregunta(m[2]), a = entidad(m[1], undefined, y2);
    if (a && y2 != null && enRango(y2)) out.push({ grupo: 'Preguntas', titulo: `${a.titulo} en ${fmtAnio(y2)}`, meta: `abre la ficha con el cursor en ${fmtAnio(y2)}`, puntos: 950, sel: a.sel, accion: () => saltarA(y2 + 0.5, a.sel) });
    // Sin ese nombre en los datos no se adivina otro parecido: se ofrece la fecha, que ya enseña quién había.
    else if (y2 != null && enRango(y2)) out.push({ grupo: 'Fechas', titulo: `Ir a ${fmtAnio(y2)}`, meta: 'ese nombre no está en los datos como lugar ni persona; la fecha enseña quién había', puntos: 900, accion: () => saltarA(y2 + 0.5) });
  }
  // «Jerusalén 33», «Babilonia 539 a.e.c.», «Pablo 51»: lo mismo sin «en», solo con un lugar o una persona. Si lo
  // primero es un libro, es un capítulo («Juan 3», «1 Corintios 13») y lo contesta el tipo pasaje.
  if (!out.some((r) => r.grupo === 'Preguntas')) {
    m = nq.match(/^(.+?)\s+((?:c\.?\s*)?\d{1,4}(?:\s*[a-z][a-z.\s]*)?)$/);
    const y3 = m ? anioPregunta(m[2]) : null;
    if (y3 != null && enRango(y3) && !BE.libro(m[1])) {
      const a = entidad(m[1], ['lugar', 'persona'], y3);
      if (a) out.push({ grupo: 'Preguntas', titulo: `${a.titulo} en ${fmtAnio(y3)}`, meta: `abre la ficha con el cursor en ${fmtAnio(y3)}`, puntos: 950, sel: a.sel, accion: () => saltarA(y3 + 0.5, a.sel) });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Datos de una selección: para la fecha de cada resultado (B-06) y para «Citar» (B-11)
// ---------------------------------------------------------------------------
function objetoSel(sel) {
  if (!sel) return null;
  const D = BE.D, id = sel.id;
  switch (sel.tipo) {
    case 'lugar': return BE.L[id];
    case 'persona': return BE.PERS[id];
    case 'evento': return (D.eventos || []).find((x) => x.id === id);
    case 'periodo': return (D.periodos || []).find((x) => x.id === id);
    case 'carta': return (D.cartas || []).find((x) => x.id === id);
    case 'viaje': return (D.viajes || []).find((x) => x.id === id);
    case 'hallazgo': return (D.hallazgos || []).find((x) => x.id === id);
    case 'recorrido': return (D.recorridos || []).find((x) => x.id === id);
    case 'libro': return BE.libroPorSlug?.(id);
    case 'parada': return BE.buscaParada(id)?.p;   // BE.P has Paul's only
    default: return null;
  }
}
const dateOf = (sel) => { const o = objetoSel(sel); return sel.tipo === 'libro' ? BE.fechaLibro?.(o) : o?.fecha || o?.fecha_objeto; };
function fechaSel(sel) {
  const o = objetoSel(sel), f = dateOf(sel);
  // Con un solo extremo, sus palabras: «hasta 632 a.e.c.», no «632 a.e.c.», que diría que duró un año.
  if (f && (f.desde != null) !== (f.hasta != null)) return f.texto || BE.t(f.hasta != null ? 'hasta {fecha}' : 'desde {fecha}', { fecha: fechaCorta(f) });
  if (f && f.desde != null) return fechaCorta(f);
  if (sel.tipo === 'recorrido' && o?.paradas?.length) { const ts = o.paradas.map((p) => Math.floor(p.t)); return fechaCorta({ desde: Math.min(...ts), hasta: Math.max(...ts) }); }
  return '';
}

/** Un resultado se llama exactamente como lo escrito: su título, o su título hasta la primera coma («Juan, el apóstol»). */
const esExacta = (r, nq) => !!r.sel && (norm(r.titulo) === nq || norm(r.titulo.split(',')[0]).trim() === nq);
/** ¿Lo escrito son palabras populares de esa ficha, enteras? Van en `search`, detrás de la barra («| magos estrella oriente
    reyes»), y alguien las puso allí para que lleven a ella. */
function esPalabraPopular(r, nq) {
  const palabras = r.sel ? popularText(norm(objetoSel(r.sel)?.buscar || '')).split(/\s+/) : [];
  return nq.length > 1 && !POPULAR_STOP_WORDS.has(nq) && nq.split(/\s+/).every((w) => palabras.includes(w));
}
/** Cuántos hechos implica una selección, para desempatar entre los que se llaman igual. Se calcula solo al desempatar. */
function pesador() {
  const hechos = new Map();
  return (r) => {
    if (!r.sel) return 0;
    const k = BE.selTexto(r.sel);
    if (!hechos.has(k)) hechos.set(k, BE.existe(r.sel.tipo, r.sel.id) ? BE.implicados(r.sel).claves.size : 0);
    return hechos.get(k);
  };
}
/** «recorridos», «recorrido guiado», «guiados»: todos los recorridos, delante de lo demás. «repaso» y «preguntas»: los que
    llevan preguntas de repaso. */
function recorridosGuiados(q) {
  const nq = norm(q).trim().replace(/\s+/g, ' ');
  const empieza = (xs) => nq.length >= 5 && xs.some((x) => x.startsWith(nq)), repaso = empieza(['repaso', 'preguntas de repaso']);
  if (!repaso && !empieza(['recorridos guiados', 'recorrido guiado', 'guiados', 'guiado'])) return [];
  return (BE.D.recorridos || []).filter((r) => r.paradas?.length && (!repaso || r.paradas.some((p) => p.pregunta))).map((r) => ({ grupo: 'Recorridos', primero: true, sel: { tipo: 'recorrido', id: r.id },
    titulo: r.titulo, meta: BE.t('{n} paradas', { n: r.paradas.length }), puntos: 940 }));
}
/** Las palabras de lo escrito, y cada una que el atlas no conoce, cambiada por la más parecida: «salida de ejipto» →
    «salida», «egipto». */
function corregida(qs) {
  indexar();
  const todas = [...palabras.values()];
  return qs.map((q) => {
    if (q.w.length < 4 || /\d/.test(q.w) || todas.some((p) => p.w.startsWith(q.w) || p.r === q.r)) return q.w;
    let d = q.w.length < 6 ? 2 : 3, mejor = q.w, hallada = null;
    const letras = letrasDe(q.w), sobra = (p) => Math.abs(p.w.length - q.w.length);
    for (const p of todas) {
      if (p.w.length < 3 || sobra(p) > d || lejos(letras, p.letras, d)) continue;
      const x = distancia(q.w, p.w);
      // Entre dos a la misma distancia, la de tantas letras como lo escrito («lidai» es Lidia, no Lida) y, si no, la que
      // lleva más nombres («timteo» es Timoteo, no Timeo).
      if (x < d || (x === d && hallada && (sobra(p) - sobra(hallada) || hallada.en.length - p.en.length) < 0)) { d = x; mejor = p.w; hallada = p; }
    }
    return mejor;
  });
}
/** Cuando nada se llama como lo escrito, una segunda vuelta más ancha: con las erratas corregidas, también por lo que se
    dice de cada persona y, si aún no hay nada, con todas las palabras menos una (de tres o más). */
function resultadosParecidos(q) {
  const qs = palabrasDe(norm(q).trim());
  if (!qs.length) return [];
  const mejor = corregida(qs).join(' ');
  // Una sola palabra: si tiene una errata puede ser un nombre, y lo pregunta «¿Querías decir…?» en vez de decidirlo.
  if (qs.length === 1 && (mejor === qs[0].w || sugerencias(q).length)) return [];
  const rs = resultadosTipos(mejor, (nq) => puntuador(nq, { amplia: true })), enteros = rs.filter((r) => r.puntos >= 1);
  return enteros.length ? enteros : rs;
}
/** Quien se llama justo como una de las palabras escritas («donde murió Moisés»: Moisés), detrás de lo que contesta a
    todas. Con el índice de nombres, una palabra que no es ninguno no cuesta nada. */
let nombresSueltos = null;
function llamadosComo(q) {
  if (nombresSueltos?.de !== BE.D) {
    nombresSueltos = { de: BE.D, todos: new Set([...Object.values(BE.PERS), ...Object.values(BE.L)].map((o) => norm(o.nombre.split(',')[0]).trim())) };
  }
  const qs = palabrasDe(norm(q).trim()).filter((x) => x.w.length > 2 && nombresSueltos.todos.has(x.w)), out = [];
  if (palabrasDe(norm(q).trim()).length < 2) return out;
  for (const { w } of qs) for (const tipo of ['persona', 'lugar']) {
    for (const r of BE.tipos.get(tipo).buscar(w, w, puntuadorEstricto(w)) || []) if (!r.parte && esExacta(r, w)) out.push({ ...r, puntos: 0.1 });
  }
  return out;
}
/** Cuando ni así sale nada: la pregunta con las erratas corregidas («timteo y lidai») y las filas de cada palabra que sí
    es un nombre o empieza uno. Solo con varias palabras: una sola la pregunta «¿Querías decir…?». */
function resultadosPorPalabra(q) {
  const qs = palabrasDe(norm(q).trim());
  if (qs.length < 2) return [];
  const mejores = corregida(qs), escrita = norm(q).trim().split(/\s+/).map((w) => { const i = qs.findIndex((x) => x.w === limpia(w)); return i < 0 ? w : mejores[i]; }).join(' ');
  const out = new Map();
  for (const w of new Set(mejores.filter((x) => x.length > 2 && !/^\d+$/.test(x)))) {
    for (const r of resultadosTipos(w)) {
      if (r.puntos < 60) continue;
      const k = `${BE.selTexto(r.sel)}|${r.parte || r.tramo || ''}`, antes = out.get(k);
      out.set(k, { ...r, puntos: (antes?.puntos || 0) + r.puntos / 1000 });
    }
  }
  return [...(escrita === norm(q).trim() ? [] : preguntas(escrita)), ...out.values()];
}
// ---------------------------------------------------------------------------
// Nombres en inglés: quien leyó «Paul» o «Acts 16» encuentra la ficha en español, con una palabra que lo dice
// ---------------------------------------------------------------------------
/** Los 66 libros en inglés, en su orden; se admite el principio, desde tres letras («Gen 3», «Matt 5»). */
const LIBROS_EN = ('genesis,exodus,leviticus,numbers,deuteronomy,joshua,judges,ruth,1 samuel,2 samuel,1 kings,2 kings,1 chronicles,2 chronicles,ezra,nehemiah,esther,job,'
  + 'psalms,proverbs,ecclesiastes,song of solomon,isaiah,jeremiah,lamentations,ezekiel,daniel,hosea,joel,amos,obadiah,jonah,micah,nahum,habakkuk,zephaniah,haggai,zechariah,'
  + 'malachi,matthew,mark,luke,john,acts,romans,1 corinthians,2 corinthians,galatians,ephesians,philippians,colossians,1 thessalonians,2 thessalonians,1 timothy,2 timothy,'
  + 'titus,philemon,hebrews,james,1 peter,2 peter,1 john,2 john,3 john,jude,revelation').split(',');
/** Las personas y los lugares más buscados que se escriben de otra manera en inglés, con su nombre en español. */
const NOMBRES_EN = new Map(('paul=pablo,peter=pedro,john=juan,james=santiago,matthew=mateo,mark=marcos,luke=lucas,andrew=andres,philip=felipe,bartholomew=bartolome,thomas=tomas,'
  + 'stephen=esteban,barnabas=bernabe,timothy=timoteo,titus=tito,priscilla=priscila,lydia=lidia,lois=loida,mary=maria,joseph=jose,joshua=josue,moses=moises,'
  + 'abraham=abrahan,sarah=sara,rebekah=rebeca,rebecca=rebeca,rachel=raquel,leah=lea,noah=noe,adam=adan,eve=eva,enoch=enoc,samson=sanson,gideon=gedeon,'
  + 'deborah=debora,ruth=rut,naomi=noemi,hannah=ana,jonathan=jonatan,solomon=salomon,nathan=natan,absalom=absalon,elijah=elias,elisha=eliseo,'
  + 'jezebel=jezabel,ahab=acab,isaiah=isaias,jeremiah=jeremias,ezekiel=ezequiel,hosea=oseas,jonah=jonas,micah=miqueas,habakkuk=habacuc,zephaniah=sofonias,'
  + 'haggai=ageo,zechariah=zacarias,malachi=malaquias,ezra=esdras,nehemiah=nehemias,esther=ester,mordecai=mardoqueo,hezekiah=ezequias,josiah=josias,'
  + 'zedekiah=sedequias,nebuchadnezzar=nabucodonosor,belshazzar=belsasar,cyrus=ciro,darius=dario,herod=herodes,nicodemus=nicodemo,lazarus=lazaro,'
  + 'martha=marta,zacchaeus=zaqueo,cornelius=cornelio,philemon=filemon,jerusalem=jerusalen,bethlehem=belen,nazareth=nazaret,galilee=galilea,jericho=jerico,'
  + 'bethany=betania,egypt=egipto,babylon=babilonia,assyria=asiria,nineveh=ninive,damascus=damasco,ephesus=efeso,philippi=filipos,corinth=corinto,'
  + 'athens=atenas,rome=roma,thessalonica=tesalonica,colossae=colosas,crete=creta,cyprus=chipre,shiloh=silo,sodom=sodoma,tyre=tiro,joppa=jope,'
  + 'caesarea=cesarea,bathsheba=bat-seba,pilate=poncio pilato,pontius pilate=poncio pilato,mary magdalene=maria magdalena,sea of galilee=mar de galilea,'
  + 'dead sea=mar salado,red sea=mar rojo,antioch=antioquia,mount sinai=monte sinai,mount of olives=monte de los olivos,'
  + 'garden of eden=eden').split(',').map((x) => x.split('=')));
/** Lo escrito en inglés, en español: { q, dicho, libro }, o null si no lo es. */
function enEspanol(q) {
  const nq = norm(q).trim().replace(/\s+/g, ' ');
  if (NOMBRES_EN.has(nq)) return { q: NOMBRES_EN.get(nq), dicho: nq };
  const m = nq.match(/^((?:[1-3] )?[a-z][a-z ]{2,}?)\.?( \d.*)?$/);
  if (!m || BE.libro(m[1])) return null;
  const i = LIBROS_EN.indexOf(m[1]), k = i >= 0 ? i : LIBROS_EN.findIndex((x) => m[2] && x.startsWith(m[1]));
  const lib = k >= 0 && (BE.LIBROS || []).find((l) => l.num === k + 1);
  return lib ? { q: `${lib.nombre}${m[2] || ''}`, dicho: m[1], libro: true } : null;
}
/** Las filas de lo escrito en inglés, delante de las demás. */
function resultadosEnIngles(q) {
  const x = enEspanol(q);
  if (!x) return [];
  const dicho = x.dicho.replace(/(^|\s)[a-z]/g, (c) => c.toUpperCase());
  const rs = resultadosTipos(x.q), suyas = x.libro ? rs.filter((r) => ['libro', 'pasaje'].includes(r.sel.tipo)) : rs.filter((r) => esExacta(r, x.q));
  return (suyas.length ? suyas : rs.filter((r) => r.puntos >= 80)).map((r) => ({ ...r, primero: true, exacta: true, etiqueta: BE.t('en inglés, «{nombre}»', { nombre: dicho }) }));
}
function buscar(q) {
  // Un capítulo que el libro no tiene: el libro, y avisoTramo dice cuántos tiene.
  if (esAnioCero(q)) return [];
  const deMas = capituloDeMas(q);
  if (deMas) return conFecha(resultadosTipos(deMas.lib.nombre).filter((r) => r.sel.tipo === 'libro' && r.sel.id === deMas.lib.slug));
  const guiados = [...recorridosGuiados(q), ...resultadosEnIngles(q)], ya = new Set(guiados.map((r) => BE.selTexto(r.sel)));
  let hallados = resultadosTipos(q);
  const fijas = [...guiados, ...preguntas(q)];
  if (!fijas.length && !hallados.length) hallados = resultadosParecidos(q);
  if (!fijas.length && !hallados.length) hallados = resultadosPorPalabra(q);
  const out = [...fijas, ...hallados.filter((r) => !r.sel || !ya.has(BE.selTexto(r.sel)))];
  if (!fijas.length && hallados.length && !hallados.some((r) => r.puntos >= 29)) {
    const estan = new Set(out.map((r) => r.sel && BE.selTexto(r.sel)));
    out.push(...llamadosComo(q).filter((r) => !estan.has(BE.selTexto(r.sel)) && estan.add(BE.selTexto(r.sel))));
  }
  apartarOtrosNombres(out, norm(q).trim());
  // Un grupo que solo tiene palabras sueltas de lo escrito va detrás de los que lo tienen entero, y antes cuanto más tenga.
  const mejorDe = {};
  for (const r of out) mejorDe[r.grupo] = Math.max(mejorDe[r.grupo] || 0, r.puntos);
  const orden = (r) => (r.primero ? -1 : (r.alFinal ? ORDEN_GRUPOS.length + 1 : ordenGrupo(r.grupo)) + (mejorDe[r.grupo] >= 29 ? 0 : 100 * (30 - mejorDe[r.grupo])));
  // Lo que se llama exactamente como lo escrito va primero: «Jerusalén» es la ciudad, no «Ananías de Jerusalén»,
  // aunque las personas vayan antes que los lugares; con el grafo abierto, Intro lo pone en el centro (be-u66.1).
  // Entre los que se llaman así, primero el que más hechos tiene: «Juan» es el apóstol, no el gobernante de Hch 4:6. Las
  // personas y los lugares se comparan juntos: «Edén» es el jardín, no el levita que se nombra una vez. Un periodo no entra,
  // porque cuenta todo lo que pasó en él, y tampoco una parte de un lugar, que cuenta lo del lugar entero.
  const nq = norm(q).trim(), grado = new Map(out.map((r) => [r, r.exacta || esExacta(r, nq) ? 0 : 1])), exacta = (r) => grado.get(r), peso = pesador();
  const juntos = (r) => (!exacta(r) && !r.primero && !r.parte && ['persona', 'lugar'].includes(r.sel?.tipo) ? ordenGrupo('Personas') : orden(r));
  out.sort((a, b) => exacta(a) - exacta(b) || juntos(a) - juntos(b) || b.puntos - a.puntos
    || (exacta(a) ? 0 : peso(b) - peso(a)) || orden(a) - orden(b) || porFecha(a, b) || a.titulo.localeCompare(b.titulo, 'es'));
  // Cada grupo sale una vez, donde está su primera fila: con «jonas» los que se llaman así iban delante, y «Personas»
  // volvía a salir más abajo con quien solo lo lleva en otro nombre.
  // Only a name shared by a person and a place needs one of the two groups twice: with «Judá», the region, then the son of
  // Jacob, and below them «Desierto de Judá», which is not called that and must not stand above him.
  const shared = [...new Set(out.filter((r) => !exacta(r) && ['persona', 'lugar'].includes(r.sel?.tipo)).map((r) => r.grupo))];
  const block = (r) => (shared.length > 1 && exacta(r) && r.grupo === shared[0] ? `${r.grupo}+` : r.grupo);
  const puesto = new Map();
  for (const r of out) if (!puesto.has(block(r))) puesto.set(block(r), puesto.size);
  out.sort((a, b) => puesto.get(block(a)) - puesto.get(block(b)));
  // Máximo 6 por grupo. Detrás van también las fichas a las que lleva esa palabra popular: con «reyes», los astrólogos eran
  // la séptima, y la lista no tiene cómo ver el resto.
  const cuenta = {};
  return conFecha(out.filter((r) => (cuenta[r.grupo] = (cuenta[r.grupo] || 0) + 1) <= 6 || esPalabraPopular(r, nq)));
}
/** Quien no lleva lo escrito en su nombre de siempre, sino dentro de otro («Barjonás», «Belén de Judá»), sale en un grupo
    al final y con ese otro nombre: con «jonas», el viaje de Jonás va antes que Pedro. Solo si algo sí lo lleva en el
    título: «Cefas» es Pedro, y quien se llama así del todo tampoco se aparta. */
function apartarOtrosNombres(rs, nq) {
  const enTitulo = (r) => norm(r.titulo).includes(nq);
  if (nq.length < 3 || !rs.some((r) => r.sel && enTitulo(r))) return;
  for (const r of rs) {
    if (!['persona', 'lugar'].includes(r.sel?.tipo) || r.parte || r.primero || r.accion || r.puntos < 29 || r.puntos >= 100 || enTitulo(r)) continue;
    const o = objetoSel(r.sel);
    const otro = [...(o.nombres || []), ...(BE.candidatosDe?.(o) || o.candidatos || [])].map((n) => n.nombre).find((n) => n && norm(n).includes(nq));
    r.grupo = GRUPO_OTROS;
    if (otro) r.meta = [`«${otro}»`, r.meta].filter(Boolean).join(' · ');
  }
}
/** Los periodos que casan igual van por su orden en el tiempo: la primera potencia mundial, antes que la segunda. Dos
    sucesos que la gente llama igual («la caída de Jerusalén», en 607 y en 70), en el orden en que pasaron. */
function porFecha(a, b) {
  if (a.sel?.tipo !== b.sel?.tipo) return 0;
  if (a.sel?.tipo === 'evento') return a.puntos === 100 ? (BE.momentoDe(a.sel) ?? 1e9) - (BE.momentoDe(b.sel) ?? 1e9) : 0;
  if (a.sel?.tipo !== 'periodo') return 0;
  const fin = (r) => { const f = objetoSel(r.sel)?.fecha; return f?.hasta ?? f?.desde ?? 1e9; };
  return fin(a) - fin(b);
}
function conFecha(rs) {
  for (const r of rs) if (r.sel && r.fechaTexto == null) r.fechaTexto = fechaSel(r.sel);
  return rs;
}

// Sugerencias cuando no sale nada: los nombres más parecidos, a una o dos letras de distancia.
function distancia(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  let dos = null, fila = Array.from({ length: b.length + 1 }, (_, j) => j);   // dos: la fila de dos letras antes
  for (let i = 1; i <= a.length; i++) {
    const nueva = [i];
    let menor = i;
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(fila[j] + 1, nueva[j - 1] + 1, fila[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      // Dos letras cambiadas de sitio son una errata: «jeremais» es Jeremías.
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, dos[j - 2] + 1);
      nueva[j] = d;
      if (d < menor) menor = d;
    }
    if (menor > 2) return 9;   // ya no puede bajar: nadie pregunta por más de dos letras
    dos = fila; fila = nueva;
  }
  return fila[b.length];
}
/** Los nombres que se pueden proponer, juntados una vez y otra si llega el detalle o cambia el idioma. */
let nombresPropuestos = null;
function proponibles() {
  const language = BE.idioma?.current, detail = BE.chunks.loaded.length;
  if (nombresPropuestos?.source === BE.D && nombresPropuestos.language === language && nombresPropuestos.detail === detail) return nombresPropuestos.lista;
  const nombres = new Map();
  const poner = (n, tipo, id) => {
    const k = n && norm(n);
    if (!k) return;
    if (!nombres.has(k)) nombres.set(k, { k, n, tipo, sels: [], letras: letrasDe(k) });
    nombres.get(k).sels.push({ tipo, id });
  };
  Object.values(BE.PERS).forEach((p) => poner(p.nombre, 'persona', p.id));
  Object.values(BE.L).forEach((l) => poner(l.nombre, 'lugar', l.id));
  (BE.LIBROS || []).forEach((l) => poner(l.nombre, 'libro', l.slug));
  (BE.D.cartas || []).forEach((c) => poner(c.libro, 'carta', c.id));
  nombresPropuestos = { source: BE.D, language, detail, lista: [...nombres.values()] };
  return nombresPropuestos.lista;
}
let ultimas = null;   // las de la última pregunta: la búsqueda y la lista vacía piden las mismas
/** Los nombres más parecidos a lo escrito, tres como mucho: { n, tipo, d, sel }. A igual distancia, antes el que más
    hechos tiene. `sel` es su ficha si solo una se llama así: la pregunta la abre; con varias, `sel` es null y se buscan. */
function sugerencias(q) {
  const nq = norm(q).trim();
  if (nq.length < 3) return [];
  const lista = proponibles();
  if (ultimas?.nq === nq && ultimas.lista === lista) return ultimas.sug;
  const max = nq.length <= 5 ? 1 : 2, letras = letrasDe(nq), sug = [];
  for (const { k, n, tipo, sels, letras: suyas } of lista) {
    if (Math.abs(k.length - nq.length) > max || lejos(letras, suyas, max)) continue;
    const d = distancia(nq, k);
    if (d <= max) sug.push({ n, tipo, d, sel: sels.length === 1 ? sels[0] : null, veces: sels.reduce((v, s) => v + BE.implicados(s).claves.size, 0) });
  }
  ultimas = { nq, lista, sug: sug.sort((a, b) => a.d - b.d || b.veces - a.veces).slice(0, 3) };
  return ultimas.sug;
}

// ---------------------------------------------------------------------------
// Lista de resultados
// ---------------------------------------------------------------------------
/** La forma de cada tipo en las listas de resultados (el símbolo #f-<forma> de index.html): la forma y la palabra
    dicen el tipo; el color solo acompaña. */
const FORMA_TIPO = { persona: 'persona', lugar: 'lugar', evento: 'suceso', periodo: 'periodo', pasaje: 'texto', libro: 'texto', carta: 'texto',
  viaje: 'ruta', recorrido: 'ruta', parada: 'ruta', hallazgo: 'hallazgo' };
const TIPO_GRUPO = { Fechas: 'fecha', 'Meses hebreos': 'mes hebreo', Preguntas: 'pregunta' };
/** Un trozo de línea que no es más que una fecha: «36 e.c.», «c. 49-50 e.c.», «entre 1514 y 1513 a.e.c.». */
function esFecha(x) {
  const t = String(x || '').trim();
  return /\d/.test(t) && /e\.c\.$/.test(t) && /^(?:(?:c\.|entre|hacia|y|[-–]|\d+(?:[-–]\d+)?|a\.e\.c\.|e\.c\.)\s*)+$/.test(t);
}
// ---------------------------------------------------------------------------
// Homónimos en la lista: la línea que los distingue
// ---------------------------------------------------------------------------
// Un trozo que empieza por el parentesco: «hijo de Jonatán», «Hijo menor de Moisés», «la nuera de Judá».
const PARIENTE = '(?:hij[oa]|padre|madre|espos[oa]|herman[oa]|niet[oa]|bisniet[oa]|nuera|suegr[oa]|yerno|tío|tía|sobrin[oa]|prim[oa]|cuñad[oa]|abuel[oa]|descendiente|antepasad[oa]|primogénit[oa]|viuda|marido|concubina)';
const PARENTESCO = new RegExp(`^(?:(?:el|la|su|medi[oa]|segund[oa]|primer[oa]?|tercer[oa]?|cuart[oa]|últim[oa])\\s+)?${PARIENTE}\\b`, 'i');
/** El primer trozo de un texto de la ficha que puede distinguirla: su primera frase sin paréntesis y sin el nombre
    delante (dicho también de dos formas, «Paltí o Paltiel hijo de Lais», o con artículo, «El Matat padre de Helí»),
    hasta la primera coma (el punto de «c. 6 e.c.» o de «núm. 4» no acaba la frase), saltando la cita de la fuente
    que la abre («núm. 4 de Perspicacia: descendiente de David») y los trozos que solo la citan («entrada núm. 2 de
    Perspicacia») y sin la conjunción que la coma deja colgando («El padre de Zabud y, según Perspicacia…»). En una
    persona, si ese trozo es corto (tres palabras como mucho) y no dice el parentesco, y el siguiente empieza por él, va
    el siguiente: «Acán de Judá, hijo de Carmí» da «hijo de Carmí», y «Apóstol, hijo de
    Alfeo», «hijo de Alfeo». Solo el siguiente, y no tras un trozo largo ni con «su»: entonces suele hablar de otra
    persona de la frase («Sumo sacerdote casado con Jehoseba, hija del rey Jehoram», «Guerrero valiente y leal a David,
    su tío»), como en un lugar («Pueblo de Harúz, abuelo materno del rey Amón»). Una frase que solo dice quién no es
    («No es el Jabín…») no distingue nada. */
function distinguishingClause(text, names, persona) {
  const sinNombre = (s) => {
    const r = s.replace(/^(?:el|la)\s+/i, '');
    for (const n of names) if (n && norm(r).startsWith(norm(n)) && /^[\s,]/.test(r.slice(n.length))) return r.slice(n.length).replace(/^[\s,]+/, '');
    return null;
  };
  let t = String(text || '').replace(/\s*\([^)]*\)/g, '').split(/;|(?<!(?:^|\s)(?:c|núm))\.\s+(?=[A-ZÁÉÍÓÚÑ¿«\d])/)[0].replace(/\.$/, '').trim()
    .replace(/\be\.c$/, 'e.c.');
  const resto = sinNombre(t);
  if (resto != null) t = (/^[ou]\s/.test(resto) ? sinNombre(resto.slice(2)) : null) ?? resto;
  t = t.replace(/^[^:]*(?:Perspicacia|\bnúm\.)[^:]*:\s*/, '');
  if (/^no\b/i.test(t)) return '';
  const parts = t.split(/,\s+/).filter((x) => x && !/Perspicacia|\bnúm\./.test(x));
  const i = persona && parts.length > 1 && parts[0].split(' ').length <= 3 && !PARENTESCO.test(parts[0]) && PARENTESCO.test(parts[1]) && !/^su\s/i.test(parts[1]) ? 1 : 0;
  // Tras «padre de X» o «madre de X», una aposición con artículo dice quién es X y completa el trozo: «padre de José, el
  // esposo de María» no es el patriarca Jacob, también padre de un José. Tras otro trozo («hijo de Bicrí, el benjaminita
  // que se sublevó…»), la aposición habla de la persona de la ficha, y pegada parecería del padre: no se añade.
  const conAposicion = /^(?:el\s+|la\s+)?(?:padre|madre)\s+de\b/i.test(parts[i] || '') && /^(?:el|la|los|las)\s/.test(parts[i + 1] || '');
  const part = conAposicion ? `${parts[i]}, ${parts[i + 1]}` : (parts[i] || '');
  return part.replace(/\s+(?:y|e|o|u|ni)$/, '');
}
/** La línea que distingue una ficha de otra que se llama igual (docs/ideas/homonimos.md), sacada de la propia ficha: el
    primer trozo de `desambiguacion` o de `resumen` que dice el parentesco («hijo de Jonatán» y «hijo de Saúl y
    Rizpá»); si ninguno lo dice, el de `desambiguacion`, que dice la época, el lugar o el oficio («El rey de Guerar en
    tiempos de Abrahán»), y si no hay, el de `resumen` («Ciudad de Benjamín»). Los dos textos llegan con el detalle;
    antes no hay línea. Que ningún grupo de homónimos de data/ repita la línea lo comprueba
    tests/site/search-namesakes.test.mjs con scripts/homonyms.py. */
/** Antes de que llegue el detalle: dónde vivió la persona, o hacia qué lado de Jerusalén está el lugar. La distancia la
    dice luego su ficha, con la cifra de la fuente: la calculada aquí daba otra. */
function sinDetalle(sel, o) {
  if (!o || BE.chunks?.loaded.length) return '';
  if (sel.tipo === 'persona') {
    const l = BE.L[(o.relaciones || []).find((r) => r.lugar && r.tipo === 'vivio_en')?.lugar];
    return l ? BE.t('vivió en {lugar}', { lugar: l.nombre }) : '';
  }
  const j = BE.L.jerusalen;
  if (sel.tipo !== 'lugar' || !j || o === j || o.lat == null || o.precision !== 'punto') return '';
  const dy = (o.lat - j.lat) * 111.2, dx = (o.lon - j.lon) * 111.2 * Math.cos(j.lat * Math.PI / 180);
  const rumbo = ['norte', 'nordeste', 'este', 'sudeste', 'sur', 'sudoeste', 'oeste', 'noroeste'][Math.round(((Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360) / 45) % 8];
  return BE.t('al {rumbo} de Jerusalén', { rumbo: BE.t(rumbo) });
}
function distinguishingLine(sel) {
  const o = objetoSel(sel), names = [o?.nombre || o?.titulo, ...(o?.nombres || []).map((n) => n.nombre)];
  const persona = sel?.tipo === 'persona';
  const trozos = [distinguishingClause(o?.desambiguacion, names, persona), distinguishingClause(o?.resumen, names, persona)];
  return trozos.find((x) => PARENTESCO.test(x)) || trozos.find(Boolean) || sinDetalle(sel, o);
}
/** La línea de una fila sin las palabras del principio que comparte con la de otra fila homónima de la misma lista, para
    que el teléfono no corte justo lo que las distingue: «rey amalequita de tiempos de Balaam» y «rey amalequita que
    venció Saúl…» quedan en «…de tiempos de Balaam» y «…que venció Saúl…». Solo desde dos palabras compartidas, y sin
    llevarse la preposición o el artículo que abre lo que queda: «el padre de Ehúd» y «el padre de Simeí» quedan en «…de
    Ehúd» y «…de Simeí», y «hijo de Jonatán» y «hijo de Saúl» no cambian. */
function sinComienzoComun(line, otras) {
  const w = line.split(/\s+/);
  let k = 0;
  for (const o of otras) {
    const v = String(o || '').split(/\s+/);
    let j = 0;
    while (j < w.length - 1 && j < v.length && norm(w[j]) === norm(v[j])) j++;
    k = Math.max(k, j);
  }
  while (k > 0 && /^(?:de|del|a|al|en|el|la|los|las|y|e|o|u)$/i.test(w[k - 1])) k--;
  return k >= 2 ? `…${w.slice(k).join(' ')}` : line;
}
/** Lo que enseña una fila de resultados, para la lista de arriba y la de la portada: la forma, la palabra del tipo, el
    título, la etiqueta, la línea que lo distingue de otra fila de `list` que se llama igual, el resto de la línea y la
    fecha. La fecha va una sola vez, en su píldora: se quita de la línea lo que es la fecha del resultado, dicha como
    sea, y si la línea la decía tal cual la dan los datos («36 e.c.», «entre 1514 y 1513 a.e.c.»), esa es la de la
    píldora, más exacta que la corta. */
function filaResultado(r, list = []) {
  const deTipo = !!(r.sel && !r.accion);
  let forma;
  if (r.accion && !r.sel) forma = r.grupo === 'Preguntas' ? 'conexion' : 'anio';
  else if (r.accion && r.grupo === 'Preguntas' && /^¿Cómo se relaciona/.test(r.titulo)) forma = 'conexion';
  else forma = FORMA_TIPO[r.sel?.tipo] || 'texto';
  const tipo = deTipo ? BE.t(TIPO_TEXTO[r.sel.tipo] || '') : BE.t(TIPO_GRUPO[r.grupo] || '');
  let fecha = r.fechaTexto || '', meta = r.meta || '';
  if (fecha) {
    const o = objetoSel(r.sel), f = o?.fecha || o?.fecha_objeto;
    const suya = [f?.texto, fecha].filter(Boolean).map((x) => norm(x));
    const trozos = meta.split(' · ');
    const propia = trozos.find((x) => esFecha(x) && suya.includes(norm(x.trim())));
    meta = trozos.filter((x) => !esFecha(x) && !suya.includes(norm(x.trim()))).join(' · ');
    if (propia) fecha = propia.trim();
  }
  // Si otra fila de la lista es del mismo tipo y se llama igual, la línea que la distingue va primero; el texto de la
  // ficha del que sale no se repite detrás. «Juan · persona» y «Juan · libro» ya se distinguen por el tipo.
  const iguales = r.sel ? list.filter((x) => x !== r && x.sel?.tipo === r.sel.tipo && x.titulo === r.titulo) : [];
  const distinguisher = iguales.length ? sinComienzoComun(distinguishingLine(r.sel), iguales.map((x) => distinguishingLine(x.sel))) : '';
  if (distinguisher && r.meta) { const o = objetoSel(r.sel); if (r.meta === o?.desambiguacion || r.meta === o?.resumen) meta = ''; }
  return { forma, tipo, deTipo, titulo: r.titulo, etiqueta: r.etiqueta || '', distinguisher, meta, fecha };
}
let resultados = [], activo = 0, previa = false;
// Lo que oye quien no ve la lista, con las palabras de la portada: cuántas sugerencias hay o que no hay ninguna.
const estadoBusqueda = document.createElement('p');
estadoBusqueda.id = 'busqueda-estado';
estadoBusqueda.className = 'sr-only';
estadoBusqueda.setAttribute('aria-live', 'polite');
$('#caja-busqueda').after(estadoBusqueda);
/** Solo se escribe si cambia: bajar por la lista con las flechas la repinta, y no hay que repetirlo. */
function decirResultados(texto) { if (texto !== estadoBusqueda.textContent) estadoBusqueda.textContent = texto; }
let propuestas = [];   // los nombres de «¿Querías decir…?» que hay a la vista
/** «¿Querías decir Jeremías?» abre a Jeremías si solo hay uno; con varios de ese nombre, enseña sus filas. */
function elegirPropuesta(x) {
  if (!x) return;
  const q = $('#q');
  if (!x.sel) { q.value = x.n; q.focus(); buscarYPintar(q.value); return; }
  resultados = [{ sel: x.sel, titulo: x.n }];
  elegir(0);
}
/** En el teléfono, una fecha larga dejaba al título una columna de cuatro o cinco renglones cortos: si con ella al lado no
    cabe en dos, la fecha pasa debajo. Se mide todo antes de cambiar nada. */
function bajarFechas() {
  if (!matchMedia('(max-width: 760px)').matches) return;
  const largas = [...$('#resultados').querySelectorAll('.be-result')].filter((x) => {
    const tit = x.querySelector('.res-fecha') && x.querySelector('.be-result__title');
    return tit && tit.offsetHeight > 2.5 * parseFloat(getComputedStyle(tit).lineHeight);
  });
  for (const x of largas) x.classList.add('be-result--fecha-abajo');
}
function pintarResultados() {
  const caja = $('#resultados'), q = $('#q');
  if (!q.value.trim()) { cerrarResultados(); return; }
  const tramo = avisoTramo(q.value);
  if (!resultados.length) {
    const sug = propuestas = sugerencias(q.value);
    activo = Math.max(0, Math.min(activo, sug.length - 1));
    caja.innerHTML = `<div class="sin-resultados">${esc(BE.t('No encontramos «{texto}».', { texto: q.value.trim() }))}${tramo ? ` ${esc(tramo)}` : ''}${sug.length ? ` ¿Querías decir ${sug.map((s, i) => `<button type="button" role="option" id="res-${i}" aria-selected="${i === activo}" class="enlace-texto"${i === activo && sug.length > 1 ? ' style="outline:2px solid currentColor;outline-offset:2px;border-radius:4px"' : ''} data-propuesta="${i}">${esc(s.n)}</button>`).join(', ')}?` : ''}
      <span class="sin-resultados__pista">${esc(BE.t('Prueba con una persona («Pedro»), un lugar («Filipos»), un suceso («el Diluvio»), un periodo («los jueces»), un capítulo («Hch 16»), un año («607 a.e.c.») o dos nombres («Loida y Pablo»).'))}
      <button type="button" class="enlace-texto" data-sugerencia="recorridos guiados">${esc(BE.t('Ver los recorridos guiados'))}</button></span></div>`;
  } else {
    propuestas = [];
    let grupo = '';
    caja.innerHTML = (tramo ? `<div class="sin-resultados" role="presentation">${esc(tramo)}</div>` : '') + resultados.map((r, i) => {
      const cab = r.grupo !== grupo ? `<div class="be-results__group be-caps" role="presentation">${esc(BE.t(r.grupo))}</div>` : '';
      grupo = r.grupo;
      const tipoNodo = r.sel ? (BE.tipo(r.sel.tipo)?.nodo || 'evento') : 'evento';
      const inicial = r.accion && !r.sel ? (r.grupo === 'Fechas' || r.grupo === 'Meses hebreos' ? '◷' : '?') : r.titulo[0];
      const f = filaResultado(r, resultados);
      // Una fila homónima lleva su etiqueta («2 con este nombre») en la línea, detrás de lo que la distingue, como en la
      // portada: en el título, con la fecha larga de un rey, partía el título en dos renglones en el teléfono.
      const enLinea = f.distinguisher && f.etiqueta;
      const linea = [f.deTipo && f.tipo ? esc(f.tipo) : '', f.distinguisher ? `<span class="be-distinguisher">${esc(f.distinguisher)}</span>` : '',
        enLinea ? esc(f.etiqueta) : '', esc(f.meta)].filter(Boolean).join(' · ');
      return `${cab}<div class="be-result${i === activo ? ' be-result--active' : ''}" role="option" id="res-${i}" aria-selected="${i === activo}" data-i="${i}">
        <span class="be-node be-node--${tipoNodo} be-node--sm" aria-hidden="true">${esc(inicial)}</span>
        <span class="res-texto"><span class="be-result__title">${marcar(f.titulo, q.value)}${f.etiqueta && !enLinea ? ` <span class="res-etiqueta">${esc(f.etiqueta)}</span>` : ''}</span><span class="be-row__meta">${linea}</span></span>
        ${f.fecha ? `<span class="res-fecha">${esc(f.fecha)}</span>` : ''}</div>`;
    }).join('');
  }
  const n = resultados.length;
  decirResultados([!n ? BE.t('No encontramos «{texto}».', { texto: q.value.trim() }) : '', tramo, !n && propuestas.length ? BE.t('¿Querías decir {nombre}?', { nombre: propuestas[activo].n }) : '', !n ? '' : n === 1 ? BE.t('1 sugerencia') : BE.t('{n} sugerencias', { n })].filter(Boolean).join(' '));
  caja.hidden = false;
  bajarFechas();
  q.setAttribute('aria-expanded', 'true');
  q.setAttribute('aria-activedescendant', resultados.length || propuestas.length ? `res-${activo}` : '');
  $('#caja-busqueda').classList.add('be-search--focus');
  vistaPrevia();
}
/** El título con lo escrito subrayado (<mark>), para las dos listas. */
function marcar(titulo, q) {
  const nq = norm(q).trim();
  const n = norm(titulo);
  const i = nq ? n.indexOf(nq) : -1;
  if (i < 0) return esc(titulo);
  return `${esc(titulo.slice(0, i))}<mark>${esc(titulo.slice(i, i + nq.length))}</mark>${esc(titulo.slice(i + nq.length))}`;
}
/** El resultado activo se ve ya en el mapa mientras se elige (pantalla 11), sin tener que pulsar Intro. */
function vistaPrevia() {
  const r = resultados[activo];
  if (!r?.sel || !BE.existe(r.sel.tipo, r.sel.id)) { if (previa) { previa = false; BE.mapa.resaltar(null); } return; }
  const ls = [...BE.implicados(r.sel).lugares];
  previa = true;
  BE.mapa.resaltar(ls.length ? ls : null);
}
function cerrarResultados() {
  const caja = $('#resultados');
  caja.hidden = true;
  decirResultados('');
  $('#q').setAttribute('aria-expanded', 'false');
  $('#q').removeAttribute('aria-activedescendant');
  $('#caja-busqueda').classList.remove('be-search--focus');
  if (previa) { previa = false; BE.mapa.resaltar(null); }
}
let ponerEnCaja = (texto) => { $('#q').value = texto; };
let dichoDe = null;   // la ficha abierta cuando se escribió en la caja lo elegido
// Lo escrito vale mientras siga abierto lo que se eligió con ello: al pasar a otra ficha la caja se vacía.
BE.pintores.push(() => {
  const q = $('#q');
  if (dichoDe !== null && q.value && document.activeElement !== q && BE.selTexto(E.sel) !== dichoDe) { ponerEnCaja(''); dichoDe = null; }
});
function elegir(i) {
  const r = resultados[i];
  if (!r) return;
  ponerEnCaja(r.titulo);
  cerrarResultados();
  elegirResultado(r);
  dichoDe = BE.selTexto(E.sel);
  if (!enfocarElegido(r)) $('#q').blur();
}
/** Tras elegir en cualquiera de las dos cajas, el foco pasa a la ficha que se abre, si se ve; si no, devuelve false y lo
    pone quien llama (la caja de arriba lo suelta: en el móvil, así se cierra el teclado). Un resultado que hace otra cosa
    («¿Cómo se relaciona…?» abre la conexión) no abre ficha: el foco no va a la anterior. Con la lectura recién
    abierto, el foco va a su título: en el teléfono la lectura tapa la ficha. */
function enfocarElegido(r) {
  if (r.sel?.tipo === 'recorrido') { document.activeElement.blur(); BE.recorridos.focusNext(); return true; }   // las flechas pasan de parada
  const ficha = $('#panel-cuerpo'), lectura = BE.lectura?.abierta && $('#vista-lectura .lectura-titulo');
  const el = lectura && ['libro', 'pasaje'].includes(r.sel?.tipo) ? lectura : !r.accion && E.sel && ficha.checkVisibility() ? ficha : null;
  el?.focus({ preventScroll: true });
  return !!el;
}
/** Lo que hace un resultado elegido, en cualquiera de las dos cajas. */
function elegirResultado(r) {
  const vistas = BE.estudio?.vistas || {};
  // Lo que no se lee cierra la lectura: en el teléfono taparía la respuesta. Con `fuera` se sale de la página, y la
  // vista de ahora se queda como está para volver a ella.
  if (!r.fuera && (r.accion || !['libro', 'pasaje'].includes(r.sel?.tipo))) BE.lectura?.cerrar(true);
  if (r.accion) {
    r.accion();
    // The chapter whose reading has just closed is not chosen any more: it has no card, and Forward opened its reading again.
    if (E.sel?.tipo === 'pasaje' && !BE.lectura?.abierta && !vistas.grafo?.abierta() && !vistas.conexion?.abierta()) seleccionar(null, { mover: false, encuadrar: false });
  }
  // Un libro o un capítulo abren la lectura, salvo con el grafo o la conexión abiertos, que siguen a lo elegido.
  else if (!vistas.grafo?.abierta() && !vistas.conexion?.abierta() && BE.lectura?.leerSel(r.sel, r.tramo)) return;
  else {
    // Con «¿Cómo se relaciona?» abierto, lo buscado entra en la pregunta; con el grafo abierto, pasa al centro al
    // seleccionarse (grafo.js sigue la selección).
    BE.conexion?.rellenar?.(BE.selTexto(r.sel));
    seleccionar(r.sel);
  }
}
/** Busca y abre la lista. La búsqueda contesta con el núcleo; el detalle (js/data-chunks.js) solo añade la línea que
    distingue a dos fichas del mismo nombre. Si aún no ha llegado, lo pide y busca otra vez al llegar, si la caja
    sigue con algo escrito y con el foco. */
function buscarYPintar(texto) {
  BE.chunks.ready(rebuscar);
  resultados = buscar(texto); activo = 0; pintarResultados();
}
/** Lo que identifica un resultado al repetir la misma búsqueda. */
const claveResultado = (r) => (r ? `${r.grupo}|${r.sel ? BE.selTexto(r.sel) : ''}|${r.titulo}` : null);
/** Repite la búsqueda sin mover el resultado activo: quien ya había bajado con las flechas no lo pierde. */
function rebuscar() {
  const q = $('#q');
  if (!q.value.trim() || document.activeElement !== q || $('#resultados').hidden) return;   // la lista que se cerró sigue cerrada
  const k = claveResultado(resultados[activo]);
  buscarYPintar(q.value);
  const i = resultados.findIndex((r) => claveResultado(r) === k);
  if (i > 0) { activo = i; pintarResultados(); }
}
function iniciarBusqueda() {
  const q = $('#q');
  // La misma ayuda en todos los tamaños: con una distinta en cada uno, en el teléfono no se sabía que también hay
  // sucesos. Donde no cabe (la caja del teléfono hasta que se toca, y entonces crece), «Buscar», y la frase entera se
  // oye igual. Aquí ya han llegado los textos del idioma.
  const ayuda = BE.t('Nombre, lugar, suceso o año');
  q.placeholder = ayuda;
  q.setAttribute('aria-description', ayuda);
  BE.ajustarAyuda(q, BE.t('Buscar'));
  // La ×, que vacía la caja. Es un botón de verdad: el que pone el navegador en una caja de búsqueda no tiene nombre ni
  // sitio para el dedo.
  const vaciar = document.createElement('button');
  vaciar.type = 'button'; vaciar.id = 'q-vaciar'; vaciar.className = 'be-btn be-btn--icon be-btn--sm be-btn--ghost';
  vaciar.setAttribute('aria-label', BE.t('Vaciar la búsqueda')); vaciar.title = BE.t('Vaciar la búsqueda');
  vaciar.innerHTML = '<span aria-hidden="true">×</span>';
  q.after(vaciar);
  const conTexto = () => { vaciar.style.display = q.value ? '' : 'none'; };   // .be-btn pone su display y gana a hidden
  ponerEnCaja = (texto) => { q.value = texto; conTexto(); };
  conTexto();
  vaciar.addEventListener('mousedown', (e) => e.preventDefault());
  vaciar.addEventListener('click', (e) => { e.preventDefault(); ponerEnCaja(''); cerrarResultados(); q.focus(); });
  q.addEventListener('input', () => { conTexto(); buscarYPintar(q.value); });
  // Al entrar en la caja lo que hay queda elegido: escribir encima lo cambia, sin borrarlo antes. Con el ratón o el dedo
  // el navegador pone el cursor al soltar, así que se elige entonces.
  let recien = false;
  q.addEventListener('focus', () => { recien = true; q.select(); });
  q.addEventListener('click', () => { if (recien && q.selectionStart === q.selectionEnd) q.select(); recien = false; });
  q.addEventListener('keydown', () => { recien = false; });
  q.addEventListener('focus', () => { if (q.value.trim()) { BE.chunks.ready(rebuscar); resultados = buscar(q.value); pintarResultados(); } });
  q.addEventListener('keydown', (e) => {
    // Con la lista cerrada, las flechas e Intro la vuelven a abrir: no eligen lo que no se ve.
    if (['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key) && $('#resultados').hidden) { e.preventDefault(); if (q.value.trim()) buscarYPintar(q.value); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); activo = Math.min(activo + 1, (resultados.length || propuestas.length) - 1); pintarResultados(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); activo = Math.max(activo - 1, 0); pintarResultados(); }
    // Sin resultados, las flechas van por lo que propone «¿Querías decir…?» e Intro lo abre.
    else if (e.key === 'Enter') { e.preventDefault(); if (resultados.length) elegir(activo); else elegirPropuesta(propuestas[activo]); }
    // Esc cierra la lista (base.js, OPEN); sin lista, sale de la caja. La ficha abierta se queda.
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); q.blur(); }
  });
  // La lista se cierra un momento después de salir de la caja, para que la pulsación en un resultado llegue antes. Si
  // para entonces se ha vuelto a la caja (otra búsqueda escrita enseguida), la lista nueva se queda.
  // Con el tabulador se pasa a la × y a los botones de la propia lista, que sigue abierta mientras el foco esté en ellos.
  const lista = $('#resultados'), dentro = () => { const el = document.activeElement; return el === q || el === vaciar || lista.contains(el); };
  const alSalir = () => setTimeout(() => { if (!dentro()) cerrarResultados(); }, 150);
  for (const el of [q, vaciar, lista]) el.addEventListener('focusout', alSalir);
  // Se elige con el clic, no al bajar el dedo: la lista se cierra al elegir, y el clic que sigue al toque caía en el mapa
  // o en el botón de debajo. El mousedown no se lleva el foco de la caja, que cerraría la lista antes del clic.
  $('#resultados').addEventListener('mousedown', (e) => e.preventDefault());
  $('#resultados').addEventListener('click', (e) => {
    const p = e.target.closest('[data-propuesta]');
    if (p) { elegirPropuesta(propuestas[+p.dataset.propuesta]); return; }
    const s = e.target.closest('[data-sugerencia]');
    if (s) { q.value = s.dataset.sugerencia; q.focus(); buscarYPintar(q.value); return; }
    const o = e.target.closest('[data-i]');
    if (o) elegir(+o.dataset.i);
  });
}
/** Escribe en la caja y abre la lista, como si lo hubiera tecleado el usuario (portada, ejemplos). */
function buscarTexto(texto) {
  const q = $('#q');
  ponerEnCaja(texto);
  q.focus();
  buscarYPintar(texto);
}

// ---------------------------------------------------------------------------
// Atrás y adelante de verdad (B-15). base.js escribe la dirección con replaceState; justo antes de que lo haga,
// guardamos una copia de la entrada actual con pushState. Así la escritura siguiente sustituye la copia y la
// entrada anterior queda en el historial con la vista de antes.
// Nada depende del reloj: lo que tarde en pintarse la vista (el mapa cargando, un teléfono lento) no crea entradas.
// Los botones «Atrás» y «Adelante» (docs/ideas/atras-adelante.md, opción E) llaman a history.back() y history.forward().
// Para saber si hay adónde ir y cómo se llama, cada entrada lleva en history.state su número y el nombre de su vista, y
// la pestaña guarda los nombres de cada visita en sessionStorage. Las reglas puras están en visit-history.js.
// ---------------------------------------------------------------------------
const historia = (() => {
  const H = BE.visitHistory;
  const CLAVE_VISITAS = 'biblical-atlas:visitas';
  const TITULO = document.title;   // el de la portada
  // La entrada en la que estamos: { visit, step, name }.
  let actual = null;
  // La lista también vive en memoria: con el almacenamiento bloqueado o lleno, o con un valor ilegible o de otra visita,
  // los botones siguen sabiendo adónde van mientras la página está abierta.
  let memoria = [];
  const leerVisitas = () => {
    try {
      const v = JSON.parse(sessionStorage.getItem(CLAVE_VISITAS) || 'null');
      if (Array.isArray(v) && (!actual || v.some((x) => Array.isArray(x) && x[0] === actual.visit))) return v;
    } catch { /* sin almacenamiento, o ilegible */ }
    return memoria;
  };
  const guardarVisitas = (v) => { memoria = v; try { sessionStorage.setItem(CLAVE_VISITAS, JSON.stringify(v)); } catch { /* sin almacenamiento */ } };
  const nuevaVisita = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const enPortada = () => !location.hash || location.hash === '#' || /[#&]portada=1(&|$)/.test(location.hash);
  const ponerTitulo = (nombre, portada = enPortada()) => { document.title = H.pageTitle(nombre, { landing: portada, base: TITULO }); };
  // Dónde está la entrada en la lista del navegador (Navigation API, donde la hay).
  const indice = () => { const i = window.navigation?.currentEntry?.index; return Number.isInteger(i) && i >= 0 ? i : null; };
  const deEstaPagina = (en) => {
    try { const u = new URL(en.url); return u.origin === location.origin && u.pathname === location.pathname && u.search === location.search; } catch { return false; }
  };
  let ultimoIndice = null;

  // Al cargar la página: la nuestra si recargamos o volvemos desde otra página; si no, empieza una visita. Antes de los
  // datos solo se sabe nombrar la portada; lo demás lo nombra sello() al llegar.
  {
    const r = H.begin(history.state, leerVisitas(), nuevaVisita(), enPortada() ? 'la portada' : null);
    actual = r.state;
    guardarVisitas(r.visits);
    history.replaceState(actual, '', location.href);
    ultimoIndice = indice();
  }

  /** Lo que enseña la vista de ahora, para ponerle nombre (BE.visitHistory.viewName). */
  function vista() {
    // La fecha de la barra se pinta en el fotograma, y la dirección puede escribirse antes (un salto de fecha en un
    // equipo ocupado): se pinta ya, para no nombrar la vista con la fecha de antes.
    if (BE.sucio.cursor) { BE.sucio.cursor = false; BE.pintarCursor(); }
    const p = new URLSearchParams(BE.textoHash());
    const nombre = (s) => { const sel = BE.parseSel(s); return sel ? BE.nombreSel(sel) : null; };
    const v = { date: $('#fecha-valor')?.textContent.trim() || fmtCursor(E.t) };
    if (p.get('portada') === '1') v.landing = true;
    if (p.has('leer')) v.reading = { id: p.get('leer'), chapter: BE.lectura.nombreTramo(BE.lectura.tramoDeId(p.get('leer'))), passage: +p.get('pas') || null };
    if (p.has('paso') && E.sel?.tipo === 'recorrido') v.tour = { id: E.sel.id, name: BE.nombreSel(E.sel), stop: +p.get('paso') || null };
    if (p.has('conexion')) v.connection = p.get('conexion').split('~').map((x) => nombre(x));
    if (p.has('grafo')) { const c = BE.grafo?.ruta.at(-1); v.graph = (c && nombre(c)) || ''; }
    if (p.has('sinc')) v.sync = BE.L[p.get('sinc').split('~')[0]]?.nombre || '';
    if (p.get('ahora') === '1') v.now = true;
    if (E.sel) v.selection = BE.nombreSel(E.sel);
    if (['viaje', 'parada'].includes(E.sel?.tipo)) { const f = BE.followedJourney(); v.journey = { id: f.id, stop: f.at + 1 || null }; }
    // Un enlace a un pasaje sin selección (su aviso, passage-link.js) se nombra por el pasaje.
    else if (p.has('p')) v.passage = BE.pasajeEnlace?.active?.readable || p.get('p');
    return v;
  }
  /** Lo que hay detrás y delante, como lo enseñan los botones. Navigation API, donde la hay, confirma lo que dicen los
      números: con más de 50 entradas el navegador olvida las primeras, y la entrada vecina tiene que ser de esta página.
      Una dirección escrita a mano o un marcador a otra página del sitio, sin pasar por un enlace, deja delante esa página
      con los nombres de antes en la lista: se cortan, como hace dejar(). */
  function alrededor() {
    const a = H.around(actual, leerVisitas());
    const nav = window.navigation;
    if (!nav || typeof nav.canGoBack !== 'boolean') return a;
    a.back.can = a.back.can && nav.canGoBack;
    a.forward.can = a.forward.can && nav.canGoForward;
    const i = indice(), es = i === null ? null : nav.entries?.();
    if (es) {
      if (a.back.can && !(es[i - 1] && deEstaPagina(es[i - 1]))) a.back.can = false;
      if (a.forward.can && !(es[i + 1] && deEstaPagina(es[i + 1]))) { a.forward.can = false; dejar(); }
    }
    return a;
  }
  /** Enciende, apaga y rotula todas las parejas de botones: la de la barra, la de la hoja y la de la lectura. */
  function pintarBotones() {
    const a = alrededor();
    const foco = document.activeElement?.closest?.('[data-historia]');
    for (const [dir, cual] of [['back', 'atras'], ['forward', 'adelante']]) {
      const texto = H.buttonLabel(dir, a[dir]);
      for (const b of document.querySelectorAll(`[data-historia="${cual}"]`)) {
        b.disabled = !a[dir].can;
        if (b.title !== texto) { b.title = texto; b.setAttribute('aria-label', texto); }
      }
    }
    // Un botón que se apaga pierde el foco: pasa al otro de su pareja, que ahora tiene adónde ir. Después de pintar los
    // cuatro: antes, el otro aún estaría apagado.
    if (foco?.disabled) foco.parentElement.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
  }
  /** La pareja de la lectura (lectura.js la pone junto a «Cerrar»): en el teléfono la lectura tapa la fila de la hoja.
      Es una copia de la de la hoja, ya pintada, sin sus id. */
  function pareja() {
    const g = document.querySelector('.atras-adelante--hoja')?.cloneNode(true);
    if (!g) return '';
    g.classList.replace('atras-adelante--hoja', 'atras-adelante--lectura');
    for (const x of g.querySelectorAll('[id]')) x.removeAttribute('id');
    return g.outerHTML;
  }
  // La fila de la ficha en la que está quien la usa: se apunta en cada pulsación, antes de que la ficha cambie, y se
  // guarda en la entrada que se deja. Atrás vuelve a ella (llegar()).
  let fila = null, filaPendiente = null, ultimaVista = null;
  const filasIguales = (sel) => [...document.querySelectorAll('#panel-cuerpo [data-sel]')].filter((x) => x.dataset.sel === sel);
  function apuntarFila(e) {
    const cuerpo = $('#panel-cuerpo');
    if (!cuerpo) return;
    const b = e.target?.closest?.('#panel-cuerpo [data-sel]');
    fila = { top: cuerpo.scrollTop, ...(b ? { sel: b.dataset.sel, n: filasIguales(b.dataset.sel).indexOf(b), y: b.getBoundingClientRect().top - cuerpo.getBoundingClientRect().top } : {}) };
  }
  for (const x of ['pointerdown', 'keydown', 'click']) window.addEventListener(x, (e) => { filaPendiente = null; apuntarFila(e); }, true);
  /** La entrada que se deja guarda su fila. */
  function dejarFila() {
    if (!fila) return;
    actual = H.withRow(actual, fila);
    fila = null;
    try { history.replaceState(actual, '', location.href); } catch { /* escritura rechazada: Atrás vuelve arriba */ }
  }
  /** La ficha ya está pintada entera: se pone en la fila apuntada. Se repite un fotograma después, porque otros pintores
      le añaden cosas encima (los botones, la lista de un pasaje). */
  function volverALaFila() {
    const cuerpo = $('#panel-cuerpo'), f = filaPendiente;
    if (!f || !E.sel || !cuerpo || cuerpo.hasAttribute('aria-busy')) return;
    const b = f.sel ? filasIguales(f.sel)[f.n] : null;
    for (let d = b?.closest('details:not([open])'); d; d = d.parentElement.closest('details:not([open])')) d.open = true;
    if (b?.getClientRects().length) cuerpo.scrollTop += b.getBoundingClientRect().top - cuerpo.getBoundingClientRect().top - f.y;
    else cuerpo.scrollTop = f.top;
    f.veces = (f.veces || 0) + 1;
    if (f.veces > 1) filaPendiente = null; else BE.programar();
  }
  function empujar() {
    BE.follow?.stop();   // lo que pasa solo no hace entradas (seguir): una nueva es de quien lee, y lo para
    dejarFila();
    const r = H.push(actual, leerVisitas(), undefined, H.fromView(ultimaVista, actual));
    actual = r.state;
    guardarVisitas(r.visits);
    history.pushState(actual, '', location.href);
    ultimoIndice = indice();
    pintarBotones();
  }
  /** base.js, al escribir la dirección: el nombre de la vista de ahora pasa a la entrada y al título de la pestaña, y
      la marca de la línea pulsada la última vez, a la entrada. Devuelve el estado que hay que escribir, o null si no ha
      cambiado. */
  function sello() {
    if (!BE.D) return null;
    revisar(false);   // una vista que cambió sin pintarse todavía («Ahora mismo») tiene su entrada antes de escribirse
    const marco = marcoPendiente;
    if (marco) { marcoPendiente = null; actual = H.withFrame(actual, marco); }
    const v = ultimaVista = vista();
    // Un nombre igual al de la entrada de detrás (un año buscado con la lectura abierta) lleva la fecha.
    const nombre = H.distinctName(H.viewName(v), H.around(actual, leerVisitas()).back.name, v.date);
    // La portada se decide por la vista, no por la dirección: aún es la de la vista de antes.
    ponerTitulo(nombre, !!v.landing);
    const marca = BE.marcaPulsada?.() ?? null, carril = marca ? BE.carrilPulsado?.() ?? null : null;
    const igual = !marco && nombre === actual.name && marca === (actual.mark ?? null) && carril === (actual.lane ?? null)
      && history.state?.visit === actual.visit && history.state?.step === actual.step;
    if (!igual) { const r = H.rename(actual, leerVisitas(), nombre); actual = H.withMark(r.state, marca, carril); guardarVisitas(r.visits); }
    pintarBotones();
    return igual ? null : actual;
  }
  /** mapa.js, cuando el mapa se para: la entrada de ahora guarda su encuadre, sin crear otra ni tocar la dirección.
      Si la vista cambió y aún no tiene la suya, el encuadre espera a que la tenga, en el fotograma o al escribir la
      dirección. No se crea aquí: abrir o cerrar la lectura cambia el margen del mapa, que se para en el acto, en medio
      de lo que hace una búsqueda (cerrarla y saltar de fecha, abrir el capítulo y luego el pasaje), y un solo gesto
      dejaba dos entradas. */
  function encuadre(marco) {
    if (!BE.D || !actual) return;
    if (!quieto && clave !== null && (absorber || claveActual() !== clave)) { marcoPendiente = marco; BE.programar(); return; }
    marcoPendiente = null;
    // Un cambio de tamaño también acaba aquí, con el mismo centro y el mismo zoom: no se escribe nada. Safari no deja
    // más de 100 escrituras en el historial cada 10 s, y una ventana arrastrada por su borde las gastaba.
    const nuevo = H.withFrame(actual, marco), a = actual.frame, b = nuevo.frame;
    if (a && b && a.lon === b.lon && a.lat === b.lat && a.zoom === b.zoom
      && history.state?.visit === actual.visit && history.state?.step === actual.step) return;
    actual = nuevo;
    try { history.replaceState(actual, '', location.href); } catch { /* escritura rechazada: la entrada sigue en memoria */ }
  }
  /** Al llegar a una entrada (Atrás, Adelante, una recarga, la vuelta desde otra página), la línea recupera la marca
      que se pulsó en ella, y el carril de la persona donde se pulsó: el primer clic en esa marca la suelta, como antes
      de irse. Y la ficha vuelve a la fila en la que se dejó. */
  function llegar() {
    BE.ponerMarcaPulsada?.(actual?.mark ?? null, actual?.lane ?? null);
    ultimaVista = vista();
    filaPendiente = actual?.row ? { ...actual.row } : null;
    if (filaPendiente) BE.programar();
  }
  /** Salir de la página por un enlace: el navegador tira las entradas de delante, y aquí también. */
  function dejar() { guardarVisitas(H.cutForward(actual, leerVisitas())); }

  // clave: la vista que ya tiene su entrada. quieto: al cargar la página, tras entrar desde la portada o tras Atrás y
  // Adelante, cada cambio de vista que sigue es parte del mismo paso (un recorrido pone su parada un fotograma después),
  // hasta que la persona vuelve a pulsar o a teclear después de verlo pintado. Al cargar, lo que se ve es lo que trajo
  // la dirección: la primera pulsación ya despierta (no siempre hay un fotograma antes). absorber: marcar() ya guardó la
  // entrada; el siguiente fotograma solo apunta la clave nueva.
  // marcoPendiente: el encuadre de una vista que aún no tiene su entrada (encuadre()).
  let clave = null, quieto = true, pintado = true, absorber = false, marcoPendiente = null;
  const claveActual = () => [BE.selTexto(E.sel), ...BE.parametros.filter((x) => x.historia).map((x) => x.escribir() ?? '')].join('|');
  function quedarse() { quieto = true; pintado = false; absorber = false; marcoPendiente = null; }
  /** Si la vista cambió, guarda la de antes en su entrada. Lo llaman cada fotograma (pintor = true) y sello(), antes
      de escribir la dirección: así ningún cambio llega a la dirección sin su entrada, se pinte o no antes. Solo un
      fotograma pintado cuenta como visto: si no, una pulsación entre la escritura de la dirección y el primer fotograma
      despertaría la vista y lo que el destino pone después crearía otra entrada. Devuelve si hay una entrada nueva
      cuya dirección falta escribir. */
  function revisar(pintor) {
    const k = claveActual();
    if (clave === null) { clave = k; if (pintor) pintado = true; return false; }   // arranque: la primera vista no crea entrada
    if (absorber) { clave = k; absorber = false; if (pintor) pintado = true; return true; }
    if (quieto) { clave = k; if (pintor) pintado = true; return false; }
    if (k === clave) return false;
    clave = k;
    empujar();
    return true;
  }
  // La entrada nueva se queda con su dirección en el mismo fotograma, no 250 ms después: una segunda vista en ese
  // tiempo, o Atrás, la dejaban con la dirección de la anterior. La escritura de siempre sigue después.
  BE.pintores.push(() => {
    if (revisar(true)) { BE.escribirHash(); BE.guardarHash(); }
    if (marcoPendiente) encuadre(marcoPendiente);   // la vista volvió a ser la de su entrada: el encuadre es suyo
    volverALaFila();
  });
  const despertar = () => { if (quieto && pintado) quieto = false; };
  window.addEventListener('pointerdown', despertar, true);
  window.addEventListener('keydown', despertar, true);
  // Atrás o Adelante, del sitio o del navegador. Una entrada sin estado es nueva si está justo después de la nuestra: un
  // enlace con «#» o una dirección escrita a mano. Si se llegó a ella yendo atrás o adelante (una pestaña de antes de
  // los botones), empieza ahí una visita. Antes de los datos no hay vista que poner: el arranque lee la dirección
  // cuando llegan.
  window.addEventListener('popstate', () => {
    BE.follow?.stop();
    const i = indice();
    const recorrido = i !== null && ultimoIndice !== null && i !== ultimoIndice + 1;
    const r = H.arrive(actual, history.state, leerVisitas(), nuevaVisita(), null, recorrido);
    actual = r.state;
    guardarVisitas(r.visits);
    if (r.fresh) history.replaceState(actual, '', location.href);
    ultimoIndice = i;
    if (destino !== null && (actual.step === destino || r.fresh)) { destino = null; clearTimeout(destinoTimer); }
    const foco = document.activeElement?.closest?.('#vista-lectura [data-historia]')?.dataset.historia;
    ponerTitulo(actual.name);
    pintarBotones();
    quedarse();
    if (BE.D) {
      const address = location.hash;
      BE.aplicarHash(false);
      if (r.fresh && !recorrido) BE.foldLineFor(address);   // typed or pasted, not Back or Forward; also with «linea=grande»
      llegar();
      // Una entrada que llega sin nombre (un enlace compartido, una pestaña de antes) lo recibe ya, y el título de la
      // pestaña con él.
      if (!actual.name) BE.escribirHash();
    }
    // La lectura se vuelve a pintar entera: el foco vuelve a su botón.
    if (foco && !document.activeElement?.closest?.('[data-historia]')) {
      const b = document.querySelector(`#vista-lectura [data-historia="${foco}"]`);
      (b && !b.disabled ? b : b?.parentElement.querySelector('button:not(:disabled)'))?.focus({ preventScroll: true });
    }
  });
  // De vuelta desde la caché del navegador: la lista pudo cambiar mientras tanto (se salió por un enlace).
  window.addEventListener('pageshow', (e) => { if (e.persisted) pintarBotones(); });
  // Las pulsaciones seguidas: destino es el número al que van las que aún no han llegado. Cada una cuenta desde ahí,
  // así diez pulsaciones de golpe nunca pasan de la primera vista ni de la última. Si un viaje no llega, se olvida.
  let destino = null, destinoTimer = 0;
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-historia]');
    if (!b || b.disabled) return;
    const atras = b.dataset.historia !== 'adelante';
    // La vista de ahora se queda con su entrada y su dirección antes de irse: si cambió hace un instante, Atrás saltaba
    // una vista y Adelante volvía a una copia de esta.
    if (destino === null && BE.D) { BE.escribirHash(); dejarFila(); }
    const desde = destino ?? actual.step;
    const a = H.around({ ...actual, step: desde }, leerVisitas());
    if (atras ? !a.back.can : !a.forward.can) return;
    destino = desde + (atras ? -1 : 1);
    clearTimeout(destinoTimer);
    destinoTimer = setTimeout(() => { destino = null; }, 1000);
    if (atras) history.back(); else history.forward();
  });
  // Un enlace a otra página en esta pestaña (Acerca de, el calendario). Solo cuenta lo que de verdad cierra esta página:
  // un clic sencillo, sin Ctrl, ⌘, Mayúsculas ni Alt, en un enlace http(s) que se abre aquí. Un mailto:, un tel:, una
  // pestaña nueva (las citas y las fuentes de jw.org) o una descarga dejan la página abierta y lo de delante sigue ahí.
  window.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest?.('a[href]');
    if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
    let u;
    try { u = new URL(a.getAttribute('href'), document.baseURI); } catch { return; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
    if (u.origin === location.origin && u.pathname === location.pathname && u.search === location.search) return;   // un «#»: llega por popstate
    // La entrada se queda con la vista de ahora, no con la de hace un cuarto de segundo: «Volver al mapa» (y el Atrás
    // del navegador) vuelven a ella.
    if (BE.D) BE.escribirHash();
    dejar();
  });
  pintarBotones();
  return {
    /** Un salto de fecha que merece su entrada (un año buscado, una parada): se guarda la vista de antes. */
    marcar() { if (clave !== null && !quieto) { empujar(); absorber = true; BE.programar(); } },
    /** Entrar desde la portada: una sola entrada nueva, sea cual sea el destino y tarde lo que tarde. Se guarda la de
        la portada; fn pone el destino, y lo que cambie después sin que la persona toque nada es parte de él. */
    // La dirección se escribe aquí mismo: si lo siguiente se elegía antes de los 250 ms, o más en un teléfono lento, esta
    // entrada se quedaba con la dirección de la portada y Atrás volvía a ella.
    entrar(fn) { empujar(); quedarse(); fn(); BE.escribirHash(); BE.guardarHash(); BE.programar(); },
    /** Lo que cambia sin que la persona elija nada nuevo (los pasajes que pasan solos o con «›»): sigue en la misma entrada. */
    seguir(fn) { if (BE.D && clave !== null && revisar(false)) BE.escribirHash(); fn(); if (!absorber) clave = claveActual(); },
    /** De qué recorrido, lectura o viaje se abrió la ficha de esta entrada, o null: { kind, id, stop, back } (visit-history.js). */
    get from() { return actual?.from ?? null; },
    /** Vuelve `n` entradas atrás, a lo que se seguía (follow.js). */
    back(n) { BE.escribirHash(); dejarFila(); history.go(-n); },
    /** El encuadre que guarda la entrada de ahora, o null: base.js y mapa.js lo ponen al llegar a ella. */
    marco: () => actual?.frame ?? null,
    empujar, sello, dejar, pareja, encuadre, llegar,
  };
})();

// ---------------------------------------------------------------------------
// La fila de acciones de cualquier ficha, con su cita (B-11) en «Compartir o imprimir», y el anuncio para lectores de pantalla (D-08)
// ---------------------------------------------------------------------------
function textoCita(sel) {
  const o = objetoSel(sel) || {};
  const nombre = BE.nombreSel(sel);
  const refs = o.referencia || (o.pasajes || []).join('; ') || (sel.tipo === 'pasaje' ? nombre : '');
  const fuentes = (o.fuentes || []).map((id) => BE.D.fuentes?.[id]).filter(Boolean).slice(0, 2).map((f) => `${f.titulo} (${f.url})`);
  let wol = '';
  const c = BE.citas(refs)[0] || (sel.tipo === 'pasaje' ? { libro: BE.pasajeDeId(sel.id).libro, cap: BE.pasajeDeId(sel.id).cap } : null);
  if (c) wol = c.texto ? BE.urlCita(c) : BE.urlCapitulo(c.libro, c.cap);
  const pasaje = BE.pasajeEnlace?.linkFor(sel);   // #p=Hch16:1, el enlace que abre el pasaje (passage-link.js)
  return [`${nombre}${o.resumen ? `: ${o.resumen}` : ''}`, refs && `Referencias: ${refs}.`, wol && `Leer en jw.org: ${wol}`, fuentes.length && `Fuentes: ${fuentes.join('; ')}.`, `Vista en biblical-atlas: ${BE.direccionPublica()}`,
    pasaje && `Pasaje en biblical-atlas: ${pasaje.url}`].filter(Boolean).join('\n');
}
function accionesFicha() {
  const cuerpo = $('#panel-cuerpo');
  // Los enlaces buscan pasajes: con el resto de la ficha, no con su cabecera.
  if (!E.sel || !cuerpo || cuerpo.hasAttribute('aria-busy') || cuerpo.querySelector('.acciones-estudio')) return;
  const primera = cuerpo.querySelector('.be-card');
  if (!primera) return;
  const s = BE.selTexto(E.sel);
  const boton = (atributos, texto) => `<button type="button" class="be-btn be-btn--sm be-btn--ghost" ${atributos}>${esc(texto)}</button>`;
  // La misma fila en todas las fichas, con un solo botón de compartir; el de un recorrido trae además su hoja y la presentación (recorridos.js), y una relación solo se pregunta entre personas, lugares y cartas.
  const relacionar = ['persona', 'lugar', 'carta'].includes(E.sel.tipo) ? boton(`data-relacionar="${esc(s)}"`, BE.t('Relacionar con…')) : '';
  const share = E.sel.tipo === 'recorrido' ? BE.shareButton() : boton(`data-compartir-ficha="${esc(s)}" aria-haspopup="menu" aria-expanded="false"`, BE.t('Compartir'));
  primera.insertAdjacentHTML('afterend', `<div class="acciones-estudio" style="flex-wrap:wrap">${relacionar}${share}</div>`);
}
BE.pintores.push(accionesFicha);
/** «Copiar enlace»: una sola dirección, la de esta ficha en la vista de ahora o, si la abrió un enlace a un pasaje, ese
    enlace. El aviso dice qué abre. */
async function copiarEnlaceFicha(sel) {
  BE.escribirHash();
  const url = BE.pasajeEnlace?.openedBy(sel) || BE.direccionPublica();
  try { await navigator.clipboard.writeText(url); BE.avisar(BE.t('Enlace copiado: abre {nombre}.', { nombre: BE.nombreSel(sel) })); }
  catch { window.prompt(BE.t('Copia el enlace:'), url); }
}
async function copiarCita(sel) {
  BE.escribirHash();   // la cita lleva la dirección de la vista de ahora
  const texto = textoCita(sel);
  try { await navigator.clipboard.writeText(texto); BE.avisar('Cita copiada: resumen, referencias, fuente y enlace.'); }
  catch { window.prompt('Copia la cita:', texto); }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-compartir-ficha]'), sel = b && BE.parseSel(b.dataset.compartirFicha);
  if (!sel) return;
  BE.shareMenu(b, { link: () => copiarEnlaceFicha(sel), quote: () => copiarCita(sel) });
});

let anuncioTimer = 0, ultimoAnuncio = '';
/** «Parada 3 de 8: Decreto de Ciro»: la del recorrido abierto. */
function paradaEnCurso() {
  const ps = objetoSel(E.sel)?.paradas || [], n = +new URLSearchParams(BE.textoHash()).get('paso');
  const que = ps[n - 1] && BE.parseSel(ps[n - 1].sel);
  return que ? BE.t('Parada {n} de {total}: {nombre}', { n, total: ps.length, nombre: BE.nombreSel(que) }) : '';
}
function anunciar() {
  clearTimeout(anuncioTimer);
  anuncioTimer = setTimeout(() => {
    // La portada tapa el mapa: lo que cambie debajo no se dice.
    if (E.play || document.documentElement.classList.contains('be-con-portada')) return;
    const partes = [`${fmtCursor(E.t)}.`.replace(/\.\.$/, '.')];
    const grafo = BE.grafo?.resumen, parada = E.sel?.tipo === 'recorrido' ? paradaEnCurso() : '';
    if (grafo) partes.unshift(`${grafo}.`);
    else if (E.sel) partes.push(`${BE.nombreSel(E.sel)}.`);
    if (parada) partes.unshift(`${parada}.`);
    const w = BE.PERS.pablo && BE.lugarActual?.('pablo', E.t);
    if (w) partes.push(`${w.passBy ? BE.t('stop.personPasses', '{person} pasa junto a {place}', { person: BE.PERS.pablo.nombre, place: BE.L[w.id].nombre }) : `${BE.PERS.pablo.nombre} ${w.parada ? 'en' : 'de camino desde'} ${BE.L[w.id].nombre}`}.`);
    const txt = partes.join(' ');
    if (txt === ultimoAnuncio) return;
    ultimoAnuncio = txt;
    let r = document.getElementById('anuncio-estudio');
    if (!r) { r = document.createElement('div'); r.id = 'anuncio-estudio'; r.className = 'sr-only'; r.setAttribute('aria-live', 'polite'); r.setAttribute('role', 'status'); document.body.appendChild(r); }
    r.textContent = txt;
  }, 900);
}
BE.pintores.push((c) => { if (c.cursor || c.panel) anunciar(); });
BE.anunciarVista = anunciar;   // el grafo lo pide al abrirse y al cambiar de centro: puede no cambiar nada más

Object.assign(BE, { buscar, ponerEnCaja: (texto) => ponerEnCaja(texto), cerrarResultados, iniciarBusqueda, buscarTexto, leerAnio, anioPregunta, objetoSel, fechaSel, historia, textoCita,
  filaResultado, distinguishingLine, marcar, elegirResultado, enfocarElegido, claveResultado, avisoTramo, anioEnRango: enRango, sugerencias, esExacta, pesador, popularStopWords: POPULAR_STOP_WORDS });
})();
