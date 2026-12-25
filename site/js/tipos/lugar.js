/* biblical-atlas · tipo «lugar»: ficha, búsqueda y lo que implica seleccionar un lugar. La ficha cambia con el cursor
   (G-11): qué pasaba aquí en esta fecha, lo de antes y lo de después con su distancia en años, y una tira con toda la
   historia del lugar (F-02). Los lugares desconocidos enseñan sus candidatos con su base (C-07). Dueño: app-mapa. */
'use strict';
(() => {
const BE = window.BE;
const { E, esc, EXTERNO, fechaCorta, fmtAnio, fmtCursor, tramo, clamp } = BE;

const TIPOS = { ciudad: 'Ciudad', region: 'Región', isla: 'Isla', provincia: 'Provincia', puerto: 'Puerto', cabo: 'Cabo', monte: 'Monte', rio: 'Río', mar: 'Mar', lago: 'Lago', desierto: 'Desierto', valle: 'Valle', llanura: 'Llanura', manantial: 'Manantial', pozo: 'Pozo', pais: 'País', reino: 'Reino' };
const VERBO = { vivio_en: 'vivió aquí', nacio_en: 'nació aquí', murio_en: 'murió aquí' };
const REGIONES = new Set(['region', 'provincia', 'pais', 'reino']);
const persona = (id) => BE.PERS[id]?.nombre || id;

/** Todo lo fechado que ocurre en un lugar: sucesos, periodos, paradas, cartas, hallazgos y personas que vivieron,
    nacieron o murieron aquí. Cada hecho: { sel, titulo, tr: [inicio, fin) o null, fecha, fuentes, estado, nivel, tipo }. */
// Se recorren una sola vez, y otra cuando llegan los textos (BE.chunks.stamp): antes, las relaciones no traen sus
// fuentes. Cada hecho va a la lista de sus lugares. Antes cada
// lugar recorría todos los sucesos y todas las personas, y el mapa pregunta por todos los lugares al abrir.
let indiceHechos = null;         // { D, stamp, m: Map(lugar → hechos) }
const SIN_HECHOS = [];
function hechosDe(id) {
  const stamp = BE.chunks?.stamp;
  if (indiceHechos?.D !== BE.D || indiceHechos.stamp !== stamp) indiceHechos = { D: BE.D, stamp, m: indexarHechos() };
  return indiceHechos.m.get(id) || SIN_HECHOS;
}
function indexarHechos() {
  const D = BE.D, m = new Map();
  const add = (id, o) => { if (!m.has(id)) m.set(id, []); m.get(id).push({ ...o, nivel: BE.nivelDe(o.fuentes) }); };
  for (const e of D.eventos || []) {
    if (!e.lugares?.length) continue;
    const o = { sel: `evento:${e.id}`, titulo: e.titulo, tr: BE.ventanaEvento(e), fecha: e.fecha, fuentes: e.fuentes, estado: e.estado, tipo: 'evento', pasajes: e.pasajes };
    for (const id of new Set(e.lugares)) add(id, o);
  }
  for (const p of D.periodos || []) for (const id of new Set(p.lugares || [])) add(id, { sel: `periodo:${p.id}`, titulo: p.nombre, tr: tramo(p.fecha), fecha: p.fecha, fuentes: p.fuentes, estado: p.estado, tipo: 'periodo', pasajes: p.pasajes });
  for (const s of BE.P) add(s.lugar.id, { sel: `parada:${s.key}`, titulo: `Pablo · ${s.viaje.nombre}`, tr: [s.a, Math.max(s.b, s.a + 0.05)], fecha: s.p.fecha, fuentes: s.p.fuentes, estado: s.p.estado, tipo: 'parada', orden: s.p.orden, passBy: s.p.pass_by, pasajes: [s.p.referencia] });
  for (const v of D.viajes) {
    if (BE.duenoViaje(v) === 'pablo') continue;
    const conParada = new Set(BE.paradasDe(v).map((s) => s.key));
    for (const p of v.paradas || []) {
      const key = `${v.id}/${p.orden}`;
      add(p.lugar, { sel: conParada.has(key) ? `parada:${key}` : `viaje:${v.id}`, titulo: `${v.persona ? persona(v.persona) : BE.nombreDueno(v, true)} · ${v.nombre}`, tr: tramo(p.fecha) || tramo(v.fecha), fecha: p.fecha || v.fecha, fuentes: p.fuentes || v.fuentes, estado: p.estado || v.estado, tipo: 'parada', orden: p.orden, passBy: p.pass_by, pasajes: [p.referencia] });
    }
  }
  for (const c of D.cartas) {
    const de = new Set(BE.origenesCarta(c));
    for (const id of new Set([...de, ...BE.destinosCarta(c)])) add(id, { sel: `carta:${c.id}`, titulo: `${c.libro}, ${de.has(id) ? 'escrita aquí' : 'enviada aquí'}`, tr: BE.ventanaDeCarta(c) || tramo(c.fecha), fecha: c.fecha, fuentes: c.fuentes, estado: c.estado, tipo: 'carta', pasajes: [c.referencia] });
  }
  for (const h of D.hallazgos || []) add(h.lugar_hallazgo, { sel: `hallazgo:${h.id}`, titulo: h.nombre, tr: tramo(h.fecha_objeto), fecha: h.fecha_objeto, fuentes: h.fuentes, estado: h.estado, tipo: 'hallazgo', pasajes: h.pasajes });
  for (const p of Object.values(BE.PERS)) {
    for (const r of p.relaciones || []) {
      if (!r.lugar || !VERBO[r.tipo]) continue;
      add(r.lugar, { sel: `persona:${p.id}`, titulo: `${p.nombre} ${VERBO[r.tipo]}`, tr: tramo(r.fecha) || tramo(p.fecha), fecha: r.fecha || p.fecha, fuentes: r.fuentes, estado: r.estado, tipo: 'persona', deducido: r.deducido, pasajes: [r.reference] });
    }
  }
  return m;
}
/** Los hechos que dejan ver los filtros (solo nivel 1, datos sin verificar). */
const visibles = (hs) => hs.filter((h) => !(BE.filtros?.nivel1 && h.nivel === 2) && !(BE.filtros && !BE.filtros.capas.pendientes && h.estado === 'pendiente'));
/** Los hechos de la ficha: los mismos que cuenta la búsqueda («31 hechos»). */
const hechosVisibles = (id) => visibles(hechosDe(id));
/** El pasaje principal de un hecho, o nada. */
const pasajeDe = (h) => (h.pasajes || []).find(Boolean) || '';
const TIPO_HECHO = { evento: 'suceso', periodo: 'periodo', parada: 'parada de un viaje', carta: 'carta', hallazgo: 'hallazgo', persona: 'persona', nombre: 'nombre del lugar' };
/** Qué es, en palabras. Un viaje que sale de aquí y vuelve tiene dos paradas iguales: las distingue su número. */
const tipoTexto = (h) => (h.passBy ? BE.t('place.passBy', 'viaje, de paso, {n}', { n: h.orden }) : h.tipo === 'parada' && h.orden != null ? BE.t('viaje, parada {n}', { n: h.orden }) : BE.t(TIPO_HECHO[h.tipo] || 'hecho'));
const fechaTexto = (h) => (h.fecha?.texto || fechaCorta(h.fecha) || 'sin fecha');
/** «3 años antes», «12 años después»; a partir de un siglo, en siglos redondos («unos 41 siglos después»). */
function distancia(n, antes) {
  const a = Math.abs(n), lado = antes ? 'antes' : 'después';
  if (a < 1) return `menos de un año ${lado}`;
  if (a >= 100) { const s = Math.round(a / 100); return `${s === 1 ? 'un siglo' : `unos ${s} siglos`} ${lado}`; }
  const r = Math.round(a);
  return `${r} ${r === 1 ? 'año' : 'años'} ${lado}`;
}

// ---- Qué pasaba aquí ahora y lo conectado antes y después ----
function claveAhora(id, t) {
  const hs = visibles(hechosDe(id));
  if (!hs.some((h) => h.tr)) return `${id}|sin fecha`;
  const ahora = hs.filter((h) => h.tr && t >= h.tr[0] && t < h.tr[1]).map((h) => h.sel);
  // El año que dice el texto (fmtCursor, fmtAnio): con Math.round, de julio a diciembre la ficha se quedaba en otro año.
  return `${id}|${Math.floor(t)}|${ahora}|${BE.nombreEn(BE.L[id], t)}`;
}
function ahoraHtml(id, t) {
  const l = BE.L[id];
  const hs = visibles(hechosDe(id));
  const fechados = hs.filter((h) => h.tr);
  const ahora = fechados.filter((h) => t >= h.tr[0] && t < h.tr[1]);
  // Sin nada fechado, el año del cursor no dice nada de este lugar: la ficha no lo nombra.
  if (!fechados.length) {
    return `<section class="be-card ficha-sec"><div class="be-card__pad">
      <h3 class="be-card__eyebrow">${BE.t('Qué pasaba aquí')}</h3>
      <p class="titulo-ahora">${esc(BE.t('{lugar}: sin fecha en los datos', { lugar: l.nombre }))}</p>
    </div></section>`;
  }
  const antes = fechados.filter((h) => h.tr[1] <= t && !ahora.includes(h)).sort((a, b) => b.tr[1] - a.tr[1]);
  const despues = fechados.filter((h) => h.tr[0] > t).sort((a, b) => a.tr[0] - b.tr[0]);
  const nombre = BE.nombreEn(l, t);
  const fila = (h, extra = '') => `<li class="hecho"><button type="button" class="enlace-titulo" data-sel="${esc(h.sel)}">${esc(h.titulo)}</button> ${BE.insigniaHtml(h.fuentes)}${h.estado === 'pendiente' ? ' <span class="sin-verificar">sin verificar</span>' : ''}${h.deducido ? ' <span class="be-muted">(deducido)</span>' : ''}<span class="be-row__meta">${esc([fechaTexto(h), tipoTexto(h), pasajeDe(h)].filter(Boolean).join(' · '))}${extra}</span></li>`;
  const bloque = (nivel, lista) => lista.length ? `<div class="bloque-nivel bloque-nivel--${nivel}"><span class="be-tier be-tier--${nivel}" data-n="${nivel}">${BE.t(nivel === 1 ? 'Fuentes principales' : 'Historia y arqueología')}</span>${nivel === 2 ? `<span class="be-muted acompana">${BE.t('acompaña, nunca corrige')}</span>` : ''}<ul class="hechos">${lista.map((h) => fila(h)).join('')}</ul></div>` : '';
  let cuerpo;
  if (ahora.length) {
    const n2 = ahora.filter((h) => h.nivel === 2);
    // Sin nivel 2 el bloque sale igual, vacío y diciéndolo: que no haya historia o arqueología es un dato (pantalla 08).
    cuerpo = bloque(1, ahora.filter((h) => h.nivel !== 2)) + (n2.length ? bloque(2, n2)
      : `<div class="bloque-nivel bloque-nivel--2 bloque-vacio"><span class="be-tier be-tier--2" data-n="2">${BE.t('Historia y arqueología')}</span><span class="be-muted acompana">${BE.t('acompaña, nunca corrige')}</span><p class="be-muted">${BE.t('Sin otra fuente que acompañe para esta fecha.')}</p></div>`);
  } else {
    const a = antes[0], d = despues[0];
    cuerpo = `<p class="be-muted">No tenemos hechos de ${esc(nombre)} en esta fecha.</p>`;
    cuerpo += `<ul class="hechos">${a ? fila(a, ` · lo anterior, ${esc(distancia(t - a.tr[1], true))}`) : ''}${d ? fila(d, ` · lo siguiente, ${esc(distancia(d.tr[0] - t, false))}`) : ''}</ul>`;
  }
  const conectado = (titulo, lista, antesDe) => lista.length ? `<h4 class="be-caps sub-bloque">${titulo}</h4><ul class="hechos">${lista.slice(0, 3).map((h) => fila(h, ` · <b class="distancia">${esc(distancia(antesDe ? t - h.tr[1] : h.tr[0] - t, antesDe))}</b>`)).join('')}</ul>` : '';
  const otroNombre = nombre !== l.nombre ? `<p class="nombre-epoca">En esta fecha se llamaba <b>${esc(nombre)}</b>.</p>` : '';
  return `<section class="be-card ficha-sec"><div class="be-card__pad">
      <h3 class="be-card__eyebrow">${BE.t('Qué pasaba aquí ahora')}</h3>
      <p class="titulo-ahora">${esc(BE.t('{lugar} en {fecha}', { lugar: nombre, fecha: fmtCursor(t) }))}</p>${otroNombre}
      ${cuerpo}
    </div></section>
    ${ahora.length && (antes.length || despues.length) ? `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">Conectado con ${esc(nombre)}, visto desde ${esc(fmtAnio(Math.floor(t)))}</h3>${conectado('Antes', antes, true)}${conectado('Después', despues, false)}</div></section>` : ''}`;
}

// ---- Toda la historia del lugar (F-02): una lista por fechas, legible, con el cursor dentro ----
// Antes era una tira de rombos sin nombres sobre un eje de años de 8 px (be-g9s). Ahora cada hecho es una fila con su
// fecha, su tipo en palabras y su nombre; los tramos largos sin hechos se pliegan en una fila «≈ N años sin hechos», y
// una fila «Estás aquí» marca el cursor. Con muchos hechos (Jerusalén tiene más de 150) se ven los que rodean al
// cursor y un botón enseña todos.
const conPunto = (x) => (x.endsWith('.') ? x : `${x}.`);
const VENTANA_HISTORIA = 10;       // filas a la vista sin desplegar
const HUECO_HISTORIA = 10;         // años sin hechos a partir de los que se pliega el tramo
const historiaAbierta = new Set(); // lugares con la historia desplegada entera
/** Las filas de la historia: hechos fechados y nombres por época, por orden de inicio. */
function filasHistoria(id) {
  const l = BE.L[id];
  // La fecha corta de la columna: el texto de la fuente si ya es corto («997-980 a.e.c.»), si no la fecha compacta.
  const corta = (h) => (h.fecha?.texto && h.fecha.texto.length <= 16 ? h.fecha.texto : fechaCorta(h.fecha)) || fmtAnio(Math.floor(h.tr[0]));
  const filas = visibles(hechosDe(id)).filter((h) => h.tr).map((h) => ({ ...h, corto: corta(h) }));
  for (const n of (l.nombres || []).filter((x) => x.desde != null || x.hasta != null)) {
    // tr sitúa la fila en la lista (50 años cuando falta un extremo); vig dice cuándo el nombre está en uso: un extremo
    // que falta queda abierto, así «desde 1950» sigue vigente hoy.
    const a = n.desde ?? n.hasta - 50, b = n.hasta != null ? n.hasta + 1 : a + 50;
    const vig = [n.desde ?? -Infinity, n.hasta != null ? n.hasta + 1 : Infinity];
    const texto = n.desde != null && n.hasta != null ? `de ${fmtAnio(n.desde)} a ${fmtAnio(n.hasta)}` : n.desde != null ? `desde ${fmtAnio(n.desde)}` : `hasta ${fmtAnio(n.hasta)}`;
    filas.push({ sel: '', tipo: 'nombre', titulo: `Se llama ${n.nombre}`, tr: [a, b], vig, corto: texto, fecha: { texto }, fuentes: n.fuentes, estado: n.estado });
  }
  return filas.sort((x, y) => x.tr[0] - y.tr[0] || x.tr[1] - y.tr[1]);
}
/** Dónde va el cursor: índice de la primera fila que empieza después de t. */
const posicionCursor = (filas, t) => { const i = filas.findIndex((h) => h.tr[0] > t); return i < 0 ? filas.length : i; };
/** Si el hecho (o el nombre) está en curso en t: los nombres con un extremo abierto usan vig, el resto su tramo. */
const enCurso = (h, t) => { const [d, f] = h.vig || h.tr; return t >= d && t < f; };
function claveHistoria(id, t) {
  const filas = filasHistoria(id);
  const ahora = filas.filter((h) => enCurso(h, t)).map((h) => h.sel || h.titulo).join(',');
  return `${id}|${posicionCursor(filas, t)}|${ahora}|${historiaAbierta.has(id) ? 1 : 0}|${Math.floor(t)}`;
}
function historiaHtml(id) {
  const l = BE.L[id];
  const filas = filasHistoria(id);
  const sinAnio = hechosVisibles(id).filter((h) => !h.tr), cuantos = hechosVisibles(id).length;
  if (!filas.length) {
    return sinAnio.length ? `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">Sin año <b class="cuenta">${cuantos}</b></h3><ul class="hechos">${sinAnio.map((h) => `<li class="hecho"><button type="button" class="enlace-titulo" data-sel="${esc(h.sel)}">${esc(h.titulo)}</button></li>`).join('')}</ul></div></section>` : '';
  }
  const t = E.t;
  const pos = posicionCursor(filas, t);
  const todo = historiaAbierta.has(id) || filas.length <= VENTANA_HISTORIA + 2;
  let de = 0, a = filas.length;
  if (!todo) {
    de = Math.max(0, Math.min(pos - 4, filas.length - VENTANA_HISTORIA));
    a = de + VENTANA_HISTORIA;
  }
  const min = filas[0].tr[0], max = Math.max(...filas.map((h) => h.tr[1]));
  const desde = fmtAnio(Math.floor(min)), hasta = fmtAnio(Math.floor(max - 0.001));
  const rango = desde === hasta ? `Todo en ${desde}` : `De ${desde} a ${hasta}`;
  const partes = [];
  const cursor = () => `<li class="historia-cursor" id="historia-cursor"><span class="historia-fecha">${esc(fmtCursor(t))}</span><span class="historia-cursor__txt">Estás aquí</span></li>`;
  if (de > 0) partes.push(`<li class="historia-mas"><button type="button" class="enlace-texto" data-historia-todo="${esc(id)}">${de} ${de === 1 ? 'hecho anterior' : 'hechos anteriores'}</button></li>`);
  let fin = de > 0 ? Math.max(...filas.slice(0, de).map((h) => h.tr[1])) : -Infinity;
  for (let i = de; i < a; i++) {
    const h = filas[i];
    const hueco = h.tr[0] - fin;
    if (i > de && hueco >= HUECO_HISTORIA) partes.push(`<li class="historia-hueco"><span class="historia-fecha" aria-hidden="true">≈</span><span>${esc(distancia(hueco, false).replace(/ después$/, ''))} sin hechos aquí</span></li>`);
    if (i === pos) partes.push(cursor());
    const ahora = enCurso(h, t);
    const largo = fechaTexto(h);
    const medio = ((h.tr[0] + Math.min(h.tr[1], h.tr[0] + 1)) / 2).toFixed(4);
    partes.push(`<li class="historia-fila historia-fila--${h.tipo}${ahora ? ' historia-fila--ahora' : ''}${h.nivel === 2 ? ' historia-fila--n2' : ''}">
      <span class="historia-fecha">${esc(h.corto)}</span><span class="historia-marca" aria-hidden="true"></span>
      <span class="historia-texto"><button type="button" class="enlace-titulo historia-titulo" ${h.sel ? `data-sel="${esc(h.sel)}"` : `data-ir-t="${medio}" title="Llevar el cursor a ${esc(largo)}"`}>${esc(h.titulo)}</button>
      <span class="historia-meta">${ahora ? '<b class="historia-ahora">ahora</b> · ' : ''}${esc([tipoTexto(h), pasajeDe(h), largo !== h.corto ? largo : ''].filter(Boolean).join(' · '))}${h.estado === 'pendiente' ? ' · <span class="sin-verificar">sin verificar</span>' : ''}${h.nivel === 2 ? ' · otra fuente que acompaña' : ''}</span></span></li>`);
    fin = Math.max(fin, h.tr[1]);
  }
  if (pos >= a && (todo || pos === filas.length)) partes.push(cursor());
  if (a < filas.length) partes.push(`<li class="historia-mas"><button type="button" class="enlace-texto" data-historia-todo="${esc(id)}">${filas.length - a} ${filas.length - a === 1 ? 'hecho posterior' : 'hechos posteriores'}</button></li>`);
  const boton = filas.length > VENTANA_HISTORIA + 2 ? `<button type="button" class="be-btn be-btn--sm be-btn--ghost historia-boton" data-historia-todo="${esc(id)}" aria-expanded="${todo}">${todo ? 'Ver solo lo cercano a la fecha' : BE.t('Ver toda la historia')}</button>` : '';
  return `<section class="be-card ficha-sec historia-sec" id="historia-lugar" data-lugar="${esc(id)}" data-clave="${esc(claveHistoria(id, t))}"><div class="be-card__pad">
      <h3 class="be-card__eyebrow">Toda la historia del lugar${cuantos ? ` <b class="cuenta">${cuantos}</b>` : ''}</h3>
      <p class="be-muted nota-tira">${esc(conPunto(rango))} ${BE.t('Pulsa un hecho para abrirlo.')}</p>
      <ol class="historia" aria-label="Historia de ${esc(l.nombre)} por fechas">${partes.join('')}</ol>
      ${boton}
      ${sinAnio.length ? `<div class="sin-anio"><span class="be-caps">Sin año</span> ${sinAnio.map((h) => `<button type="button" class="be-chip" data-sel="${esc(h.sel)}">${esc(h.titulo)}</button>`).join('')}</div>` : ''}
    </div></section>`;
}
/** Con el cursor en otra fecha, solo se repinta la historia, y el foco vuelve a la fila que lo tenía. */
function actualizarHistoria() {
  const el = document.getElementById('historia-lugar');
  if (!el || E.sel?.tipo !== 'lugar' || el.dataset.lugar !== E.sel.id) return;
  if (el.dataset.clave === claveHistoria(E.sel.id, E.t)) return;
  const foco = el.contains(document.activeElement) ? (document.activeElement.dataset.sel || document.activeElement.textContent) : null;
  const esBoton = document.activeElement?.matches?.('.historia-boton, .historia-mas button');
  el.outerHTML = historiaHtml(E.sel.id);
  if (foco == null) return;
  const nuevo = document.getElementById('historia-lugar');
  const destino = esBoton ? nuevo.querySelector('.historia-boton') : [...nuevo.querySelectorAll('.historia-titulo')].find((b) => (b.dataset.sel || b.textContent) === foco);
  destino?.focus({ preventScroll: true });
}
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-historia-todo]');
  if (!b) return;
  const id = b.dataset.historiaTodo;
  if (historiaAbierta.has(id)) historiaAbierta.delete(id); else historiaAbierta.add(id);
  actualizarHistoria();
});

// ---- La forma de una zona (shape): qué es, de dónde sale y que es nuestra ----
const RUMBOS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE'];
const ARTICULO = { circle: 'un', ellipse: 'una', box: 'un', polygon: 'un' };
const km = (x) => Math.round(x).toLocaleString('es-ES');
/** «elipse de unos 80 × 20 km, alargada hacia el N», «rectángulo de unos 40 km de este a oeste y 60 de norte a sur»,
    «contorno de 7 vértices, por Sidón, Dan, Gaza y Jope». */
function textoForma(f) {
  if (f.type === 'circle') return `círculo de unos ${km(f.radius_km)} km de radio`;
  if (f.type === 'ellipse') return `elipse de unos ${km(2 * f.radii_km[0])} × ${km(2 * f.radii_km[1])} km, alargada hacia el ${RUMBOS[Math.round(f.bearing / 22.5) % 8]}`;
  if (f.type === 'box') {
    const [[o, s], [e, n]] = f.bbox;
    return `rectángulo de unos ${km((e - o) * 111.2 * Math.cos(((s + n) / 2) * Math.PI / 180))} km de este a oeste y ${km((n - s) * 111.2)} de norte a sur`;
  }
  const nombres = (f.vertices || []).filter((v) => typeof v === 'string').map((v) => BE.L[v]?.nombre || v);
  return `contorno de ${f.vertices.length} vértices${nombres.length ? `, por ${nombres.join(', ').replace(/, ([^,]*)$/, ' y $1')}` : ''}`;
}
/** Sección de la ficha de un lugar con punto que tiene forma: la forma, su razón, su cuenta y sus fuentes. */
function formaHtml(l) {
  const f = l.shape;
  if (!f) return '';
  return `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">Qué abarca</h3>
    <p class="be-card__body">En el mapa, ${ARTICULO[f.type]} ${esc(textoForma(f))}.</p>
    ${f.reason ? `<p class="be-row__meta">${esc(f.reason)}</p>` : ''}
    ${f.note ? `<p class="be-row__meta"><span class="insignia-calculado">calculado</span> ${esc(f.note)}</p>` : ''}
    ${BE.insigniaHtml(f.sources)}
    <p class="be-note"><span>Es un contorno aproximado y nuestro, sacado de lo que la fuente describe con palabras: no es una frontera trazada.</span></p>
  </div></section>`;
}

// ---- Candidatos de ubicación (M-10, M-11, C-07, C-08, C-09) ----
function candidatosHtml(l) {
  const todos = BE.candidatosDe(l);
  if (!todos) return '';
  const vis = BE.candidatosVisibles(l);
  const ocultos = todos.length - vis.length;
  const foco = BE.mapa.candidatoFoco, preferido = BE.puntoLugar(l)?.candidato, region = !BE.sinSitio(l);
  if (!todos.length) {
    return `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">¿Dónde estaba?</h3>
      <p class="be-note be-note--uncertain"><span>No sabemos dónde estaba. Ninguna fuente da un candidato con base, así que el mapa no dibuja nada.</span></p></div></section>`;
  }
  const geo = (c) => { const g = c.geometria; return c.shape ? `zona: ${ARTICULO[c.shape.type]} ${textoForma(c.shape)}` : g.tipo === 'zona' ? `zona de unos ${Math.round(g.radio_km)} km de radio` : g.tipo === 'franja' ? 'franja entre dos puntos' : 'punto'; };
  return `<section class="be-card ficha-sec"><div class="be-card__pad">
    <h3 class="be-card__eyebrow">Candidatos y su base <b class="cuenta">${vis.length}</b></h3>
    <ul class="candidatos">${vis.map(({ c, i }) => {
      const s = BE.CANDIDATO[c.estado] || BE.CANDIDATO.alternativa;
      const calculado = /calcul/i.test(c.nota || '');
      return `<li><button type="button" class="candidato${foco && foco.lugar === l.id && foco.i === i ? ' candidato--foco' : ''}" data-cand="${esc(l.id)}|${i}" aria-label="${esc(`Ver en el mapa: ${c.nombre}`)}">
        ${region ? '' : `<span class="leyenda-cand${c === preferido ? '' : ' leyenda-cand--otro'}" aria-hidden="true">?</span>`}
        <span class="candidato-texto"><b>${esc(c.nombre)}</b><span class="be-row__meta">${esc(geo(c))}${c.razon ? ` · ${esc(c.razon)}` : ''}</span>
        ${c.nota ? `<span class="be-row__meta">${calculado ? '<span class="insignia-calculado">calculado</span> ' : ''}${esc(c.nota)}</span>` : ''}
        ${c.shape ? `<span class="be-row__meta">Forma: ${esc(c.shape.reason || '')} <span class="insignia-calculado">calculado</span> ${esc(c.shape.note || '')}</span>` : ''}</span>
        <span class="estado-cand estado-cand--${esc(c.estado)}" style="--cand:${s.color}">${esc(s.corto)}</span></button>${BE.insigniaHtml([...new Set([...(c.fuentes || []), ...(c.shape?.sources || [])])])}</li>`;
    }).join('')}</ul>
    ${ocultos ? `<p class="be-muted oculto-n2">${ocultos} ${ocultos === 1 ? 'candidato de otra fuente oculto' : 'candidatos de otras fuentes ocultos'} por el filtro «Solo fuentes principales».</p>` : ''}
    <p class="be-note be-note--uncertain"><span><b>${BE.t('¿Por qué no hay un punto?')}</b> ${region ? BE.t('Es una región: el mapa pone su nombre en la zona que dice la fuente, sin un sitio exacto.')
    : BE.t('Ni la Biblia ni las fuentes enlazadas dan un sitio seguro. El mapa lo marca con un «?» solo mientras lo tienes abierto; un punto haría creer que se sabe.')}</span></p>
  </div></section>`;
}

// ---- Lo que hay dentro del lugar o junto a él (`partes`): puertas, torres, estanques... ----
// No son otros nombres del lugar: la ficha los enseña aparte y la búsqueda da cada uno como su propia fila.
const TITULO_PARTES = { ciudad: 'Dentro de la ciudad', puerto: 'Dentro de la ciudad', monte: 'En el monte', valle: 'En el valle' };
/** «Nombre: nota», como los nombres de la ficha (BE.nombresHtml). Una parte con ficha propia es una fila que la abre. */
function filasPartes(ps) {
  let html = '', abierta = '';
  for (const p of ps) {
    const texto = BE.notaTrasNombre(p.nota);
    const enlace = !!(p.lugar && BE.L[p.lugar]);
    const lista = enlace ? 'div' : 'ul';
    if (abierta !== lista) html += `${abierta ? `</${abierta}>` : ''}${enlace ? '<div class="be-list">' : '<ul class="nombres">'}`;
    abierta = lista;
    html += enlace ? BE.botonSel(`lugar:${p.lugar}`, p.nombre, esc(texto))
      : `<li><b>${esc(p.nombre)}</b>${texto ? `<span class="be-muted">: ${esc(texto)}</span>` : ''}</li>`;
  }
  return abierta ? `${html}</${abierta}>` : '';
}
function partesHtml(l) {
  const ps = l?.partes || [];
  if (!ps.length) return '';
  const dentro = ps.filter((p) => !p.cerca), cerca = ps.filter((p) => p.cerca);
  return `<section class="be-card ficha-sec"><div class="be-card__pad">
    <h3 class="be-card__eyebrow">${BE.t(dentro.length ? TITULO_PARTES[l.tipo] || 'En este lugar' : 'Alrededor')} <b class="cuenta">${dentro.length || cerca.length}</b></h3>
    ${filasPartes(dentro)}
    ${dentro.length && cerca.length ? `<h4 class="be-caps sub-bloque">${BE.t('Alrededor')} <b class="cuenta">${cerca.length}</b></h4>` : ''}${filasPartes(cerca)}
  </div></section>`;
}

// ---- La congregación (F-11) ----
function congregacionHtml(id) {
  const l = BE.L[id];
  const recibidas = BE.D.cartas.filter((c) => BE.destinosCarta(c).includes(id));
  if (!recibidas.length) return '';
  const visitas = BE.P.filter((s) => s.lugar.id === id && !s.p.pass_by);
  const personas = new Map();
  for (const c of recibidas) for (const p of c.destinatarios?.personas || []) personas.set(p, `destinatario de ${c.libro}`);
  for (const p of Object.values(BE.PERS)) for (const r of p.relaciones || []) if (r.lugar === id && VERBO[r.tipo]) personas.set(p.id, VERBO[r.tipo]);
  // Grupo: los otros lugares que nombran las mismas cartas (las congregaciones de Galacia y sus ciudades).
  const grupo = new Set();
  for (const c of recibidas) for (const x of BE.destinosCarta(c)) if (x !== id) grupo.add(x);
  const esRegion = REGIONES.has(l.tipo);
  const primera = visitas[0];
  return `<section class="be-card ficha-sec"><div class="be-card__pad">
    <h3 class="be-card__eyebrow">La congregación${esRegion ? 's' : ''} de ${esc(l.nombre)}</h3>
    <dl class="be-kv">
      ${primera ? `<dt>Primera visita en los datos</dt><dd><button type="button" class="enlace-titulo" data-sel="parada:${esc(primera.key)}">${esc(primera.p.referencia)}</button> · ${esc(primera.p.fecha?.texto || fechaCorta(primera.p.fecha))}</dd>` : ''}
      <dt>Visitas de Pablo</dt><dd>${visitas.length || 'ninguna en los datos'}</dd>
      <dt>Cartas recibidas</dt><dd>${recibidas.map((c) => `<button type="button" class="enlace-titulo" data-sel="carta:${esc(c.id)}">${esc(c.libro)}</button>`).join(', ')}</dd>
      ${personas.size ? `<dt>Personas</dt><dd>${[...personas].map(([p, rol]) => `<button type="button" class="enlace-titulo" data-sel="persona:${esc(p)}" title="${esc(rol)}">${esc(persona(p))}</button>`).join(', ')}</dd>` : ''}
      ${grupo.size ? `<dt>${esRegion ? 'Ciudades' : 'Con'}</dt><dd>${[...grupo].map((x) => `<button type="button" class="enlace-titulo" data-sel="lugar:${esc(x)}">${esc(BE.L[x].nombre)}</button>`).join(', ')}</dd>` : ''}
    </dl></div></section>`;
}

/** Con una persona abierta, el lugar suyo que se toca (en el mapa o en su ficha): la ficha empieza por lo que los une. Vale
    solo para la selección que hace ese clic (sel): el mismo lugar elegido después de otra forma ya no viene de la persona. */
let desdePersona = null;         // { persona, lugar, sel }
const vieneDePersona = (id) => desdePersona?.lugar === id && (!desdePersona.sel || desdePersona.sel === E.sel);
document.addEventListener('click', (e) => {
  const lugar = e.target.closest?.('[data-sel^="lugar:"]')?.dataset.sel.slice(6);
  if (lugar && !(E.sel?.tipo === 'lugar' && E.sel.id === lugar)) desdePersona = E.sel?.tipo === 'persona' ? { persona: E.sel.id, lugar, sel: null } : null;
  // La ficha se pinta dentro del propio clic; al terminar se sabe qué selección hizo, o que no hizo ninguna.
  const d = desdePersona;
  if (d && !d.sel) setTimeout(() => { if (E.sel?.tipo === 'lugar' && E.sel.id === d.lugar) d.sel = E.sel; else if (desdePersona === d) desdePersona = null; }, 0);
}, true);

/** Los enlaces de la ficha. El que lleva a un capítulo entero lleva a los versículos de ese capítulo que cuentan algo de
    este lugar, y así jw.org los resalta; si ningún hecho los tiene, se queda en el capítulo. */
function enlacesConVersiculos(l) {
  if (!l.enlaces?.some((e) => e.tipo === 'biblia')) return l.enlaces;
  // El tramo más largo de cada capítulo: la estancia entera antes que una frase de ella. El que pasa a otro, el último.
  const largo = (c) => (c.capFin > c.cap ? -1 : c.versoFin - c.verso);
  const citas = hechosDe(l.id).flatMap((h) => (h.pasajes || []).flatMap((x) => BE.citas(x))).filter((c) => c.verso != null).sort((x, y) => largo(y) - largo(x));
  return l.enlaces.map((e) => {
    const c = e.tipo === 'biblia' && !/#/.test(e.url) && citas.find((x) => BE.urlCapitulo(x.libro, x.cap) === e.url);
    const versos = c && /\d+:.*$/.exec(c.texto)?.[0];
    return c ? { ...e, url: BE.urlCita(c), titulo: versos ? e.titulo.replace(/ \d+(?= \(|$)/, ` ${versos}`) : e.titulo } : e;
  });
}

/** Cuándo estuvo Pablo en una parada. Un texto sin año («tres meses de invierno») lo lleva detrás: dos estancias en
    una ciudad se distinguen por él. */
function cuandoParada(s) {
  const f = s.p.fecha, corta = fechaCorta(f);
  if (s.narrativa) return `${corta}, fecha aproximada`;
  return !f?.texto ? corta : /\d{2}/.test(f.texto) || !corta ? f.texto : `${f.texto}, ${corta}`;
}
function fichaLugar(id, headerOnly = false) {
  const l = BE.L[id];
  const tipo = BE.t(TIPOS[l.tipo] || l.tipo);
  // Si el tipo ya dice que es una región, la nota no lo repite («Región · el punto solo la representa»).
  const prec = BE.t({ punto: '', zona: REGIONES.has(l.tipo) ? ' · el punto solo la representa' : ' · región: el punto solo la representa', incierto: ' · ubicación incierta' }[l.precision] || '');
  const incierta = BE.sinSitio(l) || l.precision === 'incierto';
  const header = `${BE.migas()}${BE.cerrarHtml()}
    <section class="be-card"><div class="be-card__pad">
      <div class="be-card__eyebrow"><span class="icono-lugar" aria-hidden="true"></span>${esc(tipo + prec)}</div>${incierta ? `<span class="insignia-incierta">${BE.t('identificación incierta')}</span>` : ''}
      <h2 class="be-card__title">${esc(l.nombre)}</h2>
      ${l.resumen ? `<p class="be-card__body">${esc(l.resumen)}</p>` : ''}
      ${BE.nombresHtml(l)}
      ${BE.enlacesHtml(enlacesConVersiculos(l))}
    </div>${BE.pieHtml(BE.estadoHtml(l.estado), l.coord_url ? `<a class="be-wol" href="${esc(l.coord_url)}" ${EXTERNO} title="${esc(BE.t('Solo tomamos el punto, nunca su identificación'))}">${BE.t('Coordenada:')} ${/^openbible/.test(l.coord_fuente || '') ? 'OpenBible.info (CC BY 4.0)' : esc(String(l.coord_fuente || 'fuente').split(':')[0])}</a>` : '')}</section>`;
  return headerOnly ? header : header + placeDetails(id);
}

function placeDetails(id) {
  const l = BE.L[id];
  const incierta = BE.sinSitio(l) || l.precision === 'incierto';
  const cands = BE.candidatosDe(l);
  const paradas = BE.P.filter((s) => s.lugar.id === id);
  const otras = hechosDe(id).filter((h) => h.tipo === 'parada' && !paradas.some((s) => h.sel === `parada:${s.key}`));
  const cartasDe = BE.D.cartas.filter((c) => BE.origenesCarta(c).includes(id));
  const cartasA = BE.D.cartas.filter((c) => BE.destinosCarta(c).includes(id));
  const hallazgos = (BE.D.hallazgos || []).filter((h) => h.lugar_hallazgo === id);
  const deCarta = (c) => ((c.escritor || 'pablo') === 'pablo' ? '' : `de ${persona(c.escritor)} · `);
  const noSabemos = [...(l.no_afirmamos || [])];
  if (cands && incierta) noSabemos.unshift(`No sabemos con seguridad dónde estaba ${l.nombre}.`);
  else if (l.precision === 'incierto') noSabemos.unshift(BE.t('No se conoce el sitio exacto de {lugar}: el punto del mapa es aproximado.', { lugar: l.nombre }));
  const tira = historiaHtml(id);
  const pablo = (title, list) => (list.length ? `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">${esc(title)} <b class="cuenta">${list.length}</b></h3>
      <div class="be-list">${list.map((s) => BE.botonSel(`parada:${s.key}`, s.viaje.nombre, `${esc(s.p.referencia)} · ${esc(cuandoParada(s))}`)).join('')}</div></div></section>` : '');
  return `
    ${vieneDePersona(id) ? BE.lazoHtml(desdePersona.persona, id) : ''}
    ${partesHtml(l)}
    ${formaHtml(l)}
    ${candidatosHtml(l)}
    <div id="lugar-ahora" data-clave="${esc(claveAhora(id, E.t))}">${ahoraHtml(id, E.t)}</div>
    ${tira}
    ${pablo(BE.t('Pablo estuvo aquí'), paradas.filter((s) => !s.p.pass_by))}
    ${pablo(BE.t('place.passed', 'Pablo pasó junto a este lugar'), paradas.filter((s) => s.p.pass_by))}
    ${otras.length ? `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">Otros viajes que pasan por aquí <b class="cuenta">${otras.length}</b></h3>
      <div class="be-list">${otras.map((h) => BE.botonSel(h.sel, h.titulo, esc([tipoTexto(h), pasajeDe(h), fechaTexto(h)].filter(Boolean).join(' · ')))).join('')}</div></div></section>` : ''}
    ${cartasDe.length || cartasA.length ? `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">Cartas</h3>
      <div class="be-list">${cartasDe.map((c) => BE.botonSel(`carta:${c.id}`, `${c.libro}, escrita aquí`, esc(`${deCarta(c)}${fechaCorta(c.fecha)}`))).join('')}${cartasA.map((c) => BE.botonSel(`carta:${c.id}`, `${c.libro}, enviada aquí`, esc(`${deCarta(c)}${fechaCorta(c.fecha)}`))).join('')}</div></div></section>` : ''}
    ${congregacionHtml(id)}
    ${hallazgos.length ? `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">Hallazgos <b class="cuenta">${hallazgos.length}</b></h3>
      <div class="be-list">${hallazgos.map((h) => BE.botonSel(`hallazgo:${h.id}`, h.nombre, esc(h.fecha_objeto?.texto || fechaCorta(h.fecha_objeto)))).join('')}</div></div></section>` : ''}
    ${BE.noSabemosHtml(noSabemos)}
    ${BE.porQueHtml(l)}
    ${BE.videosHtml(id)}`;
}

/** Hechos fechados del lugar que caen en la vista de la línea de tiempo. */
const hechosEnVista = (hs) => hs.filter((h) => h.tr[0] < E.vista[1] && h.tr[1] > E.vista[0]);
/** Un suceso que abarca más de medio siglo («Una colonia judía vive en Babilonia», todo el siglo I), o un hallazgo del que
    solo se sabe el siglo (la inscripción de Corinto), no dice qué pasa aquí en una fecha concreta: ni retiene el cursor
    ni cuenta como el hecho más cercano (be-64b.7). Las estancias de personas, los reinados y los periodos, aunque sean
    largos, sí cuentan. */
const sucesoLargo = (h) => (h.tipo === 'evento' || h.tipo === 'hallazgo') && h.tr[1] - h.tr[0] > 50;
/** Fecha a la que salta el cursor al elegir un lugar: ninguna si ya pasa algo aquí o no tiene nada fechado. Si nada suyo
    cae en la vista (Edén elegido en 1473 a.e.c.), la sede de una potencia va al inicio de esa potencia (Babilonia
    elegida en 33 e.c. va a 632 a.e.c.) y cualquier otro lugar a su primer hecho, como una persona; si algo cae en la
    vista, el hecho más cercano. */
function momentoLugar(id) {
  const todos = visibles(hechosDe(id)).filter((h) => h.tr);
  if (!todos.length) return null;
  const cortos = todos.filter((h) => !sucesoLargo(h));
  const hs = cortos.length ? cortos : todos;
  const t = E.t;
  if (hs.some((h) => t >= h.tr[0] && t < h.tr[1])) return null;
  const elegir = (h, desdeInicio) => {
    // Si un suceso y una parada del mismo sitio coinciden en la misma estación, vamos al instante de la parada (F-085):
    // así abrir Mileto desde su ficha o desde el tercer viaje muestra el mismo tramo y el mismo estado de llegada.
    const p = h.tipo === 'parada' ? h : hs.find((x) => x.tipo === 'parada' && x.tr[0] >= h.tr[0] - 0.15 && x.tr[0] <= h.tr[1] + 0.15);
    if (p) {
      const s = p.sel?.startsWith('parada:') && BE.P.find((x) => `parada:${x.key}` === p.sel);
      if (s) return (s.a + s.b) / 2;
    }
    if (h.tr[1] - h.tr[0] > 3) return desdeInicio || t < h.tr[0] ? h.tr[0] + 0.01 : h.tr[1] - 0.01;
    return (h.tr[0] + h.tr[1]) / 2;
  };
  if (!hechosEnVista(hs).length) {
    const pot = (BE.D.periodos || []).find((p) => p.tipo === 'potencia' && p.lugares?.[0] === id);
    const trp = pot && BE.tramoPeriodo(pot);
    const a = trp && (t < trp[0] || t >= trp[1]) ? BE.inicioPeriodo(pot) : null;
    if (a != null) return a + 0.01;
    return elegir(hs.reduce((m, x) => (x.tr[0] < m.tr[0] || (x.tr[0] === m.tr[0] && x.tr[1] < m.tr[1]) ? x : m)), true);
  }
  const d = (h) => (t < h.tr[0] ? h.tr[0] - t : t - h.tr[1]);
  const h = hs.reduce((m, x) => (d(x) < d(m) ? x : m));
  return elegir(h, false);
}
/** ¿Tiene el lugar hechos fechados y ninguno en la vista? Entonces elegirlo en el mapa también mueve el cursor. */
const lugarFueraDeVista = (id) => {
  const todos = visibles(hechosDe(id)).filter((h) => h.tr);
  const cortos = todos.filter((h) => !sucesoLargo(h));
  return todos.length > 0 && !hechosEnVista(cortos.length ? cortos : todos).length;
};

/** Los nombres por los que se busca cada lugar, que no cambian de una tecla a otra: se juntan una vez, y otra si llega
    el detalle o cambia el idioma. */
let searchIndex = null;
function searchablePlaces() {
  const language = BE.idioma?.current, detail = BE.chunks.loaded.length;
  if (searchIndex?.source !== BE.L || searchIndex.language !== language || searchIndex.detail !== detail) {
    const kinds = Object.fromEntries(Object.entries(TIPOS).map(([k, t]) => [k, () => [t]]));   // «isla de Patmos»
    const places = Object.values(BE.L).map((l) => ({ l, kind: kinds[l.tipo],
      names: [l.nombre, ...(l.nombres || []).map((n) => n.nombre), ...(BE.candidatosDe(l) || []).map((c) => c.nombre), ...(l._es || [])],
      parts: (l.partes || []).filter((x) => !x.lugar).map((x) => ({ x, names: [x.nombre, ...(x._es || [])] })) }));
    searchIndex = { source: BE.L, language, detail, places };
  }
  return searchIndex.places;
}
BE.tipo('lugar', {
  nodo: 'lugar',
  existe: (id) => !!BE.L[id],
  nombre: (id) => BE.L[id].nombre,
  implicados(id, r) {
    r.lugares.add(id);
    BE.P.filter((s) => s.lugar.id === id).forEach((s) => BE.anadirParada(r, s));
    BE.D.cartas.filter((c) => BE.origenesCarta(c).includes(id) || BE.destinosCarta(c).includes(id)).forEach((c) => BE.anadirCarta(r, c));
    (BE.D.eventos || []).filter((e) => (e.lugares || []).includes(id)).forEach((e) => r.claves.add(`evento:${e.id}`));
    (BE.D.periodos || []).filter((p) => (p.lugares || []).includes(id)).forEach((p) => r.claves.add(`periodo:${p.id}`));
    (BE.D.hallazgos || []).filter((h) => h.lugar_hallazgo === id).forEach((h) => r.claves.add(`hallazgo:${h.id}`));
  },
  momento: momentoLugar,
  ficha: fichaLugar,
  details: placeDetails,
  buscar(q, nq, puntuar) {
    const out = [];
    for (const { l, names, kind, parts } of searchablePlaces()) {
      // Una parte sin ficha propia es su propia fila, que abre la ficha del lugar; el lugar no se encuentra por ella.
      // La que tiene ficha (`lugar`) no añade fila: esa ficha ya sale con su nombre.
      for (const { x: parte, names: suyos } of parts) {
        const pp = puntuar(suyos);
        if (pp) out.push({ grupo: 'Lugares', sel: { tipo: 'lugar', id: l.id }, parte: parte.nombre, titulo: parte.nombre, meta: BE.t(parte.cerca ? 'junto a {lugar}' : 'en {lugar}', { lugar: l.nombre }), puntos: pp });
      }
      // `otros_nombres` no son nombres suyos sino cómo lo busca la gente («frente a Mosul»): si se encuentra por uno, la
      // fila lo dice, para que no parezca que Nínive se llama Mosul.
      const nombre = puntuar(names, kind), otro = !nombre && l.otros_nombres ? l.otros_nombres.find((n) => puntuar([n])) : null;
      const p = otro ? puntuar([otro]) : nombre;
      if (!p) continue;
      const hoy = BE.nombreHoy(l);
      // Cuántos hechos fechados tiene; sin ninguno no se dice «0» (be-u66.3), y uno es «1 hecho», no «1 paradas».
      const n = hechosVisibles(l.id).length;
      const cuantos = n ? `${n} ${n === 1 ? 'hecho' : 'hechos'}` : '';
      out.push({ grupo: 'Lugares', sel: { tipo: 'lugar', id: l.id }, titulo: l.nombre, meta: [otro || (hoy ? `hoy ${hoy}` : ''), BE.sinSitio(l) || l.precision === 'incierto' ? 'ubicación incierta' : '', cuantos].filter(Boolean).join(' · '), puntos: p });
    }
    return out;
  },
});

// La ficha de un lugar cambia con el cursor: solo se repinta el bloque «Qué pasaba aquí ahora» y el cursor de la tira.
BE.pintores.push((c) => {
  if (E.sel?.tipo !== 'lugar' || !(c.cursor || c.panel)) return;
  actualizarHistoria();
  const el = document.getElementById('lugar-ahora');
  if (!el) return;
  const clave = claveAhora(E.sel.id, E.t);
  if (el.dataset.clave === clave) return;
  el.dataset.clave = clave;
  el.innerHTML = ahoraHtml(E.sel.id, E.t);
});
// Un hito de la tira mueve el cursor a su fecha (con Intro también).
function irA(el) {
  const t = parseFloat(el.dataset.irT);
  if (!Number.isFinite(t)) return;
  // Con el cursor ya en esa fecha no se movía nada y la pulsación parecía perdida.
  if (Math.floor(E.t) === Math.floor(t) && fmtCursor(E.t) === fmtCursor(t)) BE.avisar(BE.t('El mapa ya está en {fecha}', { fecha: fmtCursor(t) }), 2000);
  BE.setT(t); BE.asegurarVisible(t, true);
  BE.seguirPablo?.();
}
document.addEventListener('click', (e) => { const el = e.target.closest?.('[data-ir-t]'); if (el) { e.preventDefault(); irA(el); } });
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches?.('[data-ir-t]')) { e.preventDefault(); irA(e.target); } });
// Una fila de candidato lo marca en el mapa.
document.addEventListener('click', (e) => {
  const el = e.target.closest?.('[data-cand]');
  if (!el || !el.closest('#panel-cuerpo')) return;
  const [lugar, i] = el.dataset.cand.split('|');
  BE.mapa.enfocarCandidato(lugar, +i, true);
});

Object.assign(BE, { hechosDe, lugarFueraDeVista, partesHtml });
})();
