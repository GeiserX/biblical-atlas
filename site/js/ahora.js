/* biblical-atlas · «Ahora mismo» y sincronía. Sin nada seleccionado, la ficha enseña dónde está Pablo (v0) o, si los
   datos no lo sitúan, quién está dónde en la fecha del cursor (T-09). La frase de contexto de la línea (T-23). La vista
   «Ahora mismo» (#vista-ahora) sobre el mapa, y la sincronía por lugar (#vista-sincronia, A-12): ¿quién había en un
   lugar en una época? Dueño durante el reparto: app-tiempo. */
'use strict';
(() => {
const BE = window.BE;
const { E, esc, fmtAnio, fechaCorta, tramo, $, clamp, sucio, programar } = BE;

// ---------------------------------------------------------------------------
// Qué pasa en t
// ---------------------------------------------------------------------------
const GOBIERNO = ['emperador', 'rey', 'gobernador', 'sumo-sacerdote'];
const NOMBRE_TIPO = { emperador: 'Emperador', rey: 'Rey', gobernador: 'Gobernador', 'sumo-sacerdote': 'Sumo sacerdote', potencia: 'Imperio', era: 'Era' };
const cubre = (f, t) => { const tr = BE.ventanaFecha(f) || tramo(f); return !!tr && t >= tr[0] && t < tr[1]; };
/** ¿El periodo cubre t? Una potencia con un extremo sin fecha cubre hasta la potencia vecina (BE.tramoPotencia). */
const cubreP = (p, t) => { if (p.tipo !== 'potencia') return cubre(p.fecha, t); const tr = BE.tramoPotencia(p); return !!tr && t >= tr[0] && t < tr[1]; };
/** Potencias en t: la de fechas conocidas más reciente o, si solo caen ahí potencias con el cambio sin fechar (entre
    Egipto y Asiria, antes de 740 a.e.c.), todas ellas, porque no sabemos cuál mandaba. */
function potenciasEn(ps, t) {
  const xs = ps.filter((p) => p.tipo === 'potencia' && cubreP(p, t)).sort((a, b) => tramo(b.fecha)[0] - tramo(a.fecha)[0]);
  // Una potencia sin fecha de ascenso cuenta como fija desde el año en que ya consta como tal (Asiria al tomar Samaria).
  const fijas = xs.filter((p) => !BE.tramoPotencia(p).abierto || (p.consta_desde != null && t >= p.consta_desde));
  if (fijas.length) return [fijas[0]];
  return xs.sort((a, b) => BE.tramoPotencia(a)[0] - BE.tramoPotencia(b)[0] || (BE.tramoPotencia(a).abierto === 'd' ? -1 : 1));
}
/** Los mandatos (rey, emperador, gobernador, sumo sacerdote) con el momento en que cambian de manos, una vez por carga de
    datos: Map(periodo → { a, b, empieza, acaba }). Sus fechas van por años, y el que acaba y el que empieza salían juntos
    todo ese año: Salomón reinaba ya cuando Adonías intentó hacerse rey. Si un suceso cuenta la muerte del anterior, el
    cambio es ahí. Si no, el año del cambio lleva a los dos, y `empieza` y `acaba` son ese año, para decirlo. */
let mandatosCache = null;
function mandatos() {
  if (mandatosCache?.D === BE.D) return mandatosCache.m;
  const ps = (BE.D.periodos || []).filter((p) => GOBIERNO.includes(p.tipo) && tramo(p.fecha));
  const m = new Map(ps.map((p) => { const [a, b] = BE.ventanaFecha(p.fecha) || tramo(p.fecha); return [p, { a, b }]; }));
  const cargo = (p) => (p.tipo === 'emperador' || p.tipo === 'sumo-sacerdote' ? null : p.lugares || []);
  const mismo = (p, q) => p.tipo === q.tipo && (!cargo(p) || cargo(p).some((l) => cargo(q).includes(l)));
  const orden = [...ps].sort((p, q) => m.get(p).a - m.get(q).a || m.get(p).b - m.get(q).b);
  orden.forEach((p, i) => {
    const x = m.get(p), muere = p.persona ? BE.finDeVida(p.persona) : null;
    const desde = x.a;
    for (const q of orden.slice(0, i)) {
      const y = m.get(q), hasta = y.fin ?? y.b;
      if (!mismo(p, q) || q.persona && q.persona === p.persona || hasta < desde || hasta > desde + 1) continue;
      const t = q.persona ? BE.finDeVida(q.persona) : null;
      if (t != null && t >= hasta - 1 && t < desde + 1) { y.b = t; x.a = Math.max(x.a, t); delete y.acaba; continue; }
      x.a = Math.max(x.a, y.a);
      if (hasta > desde) { x.empieza = [desde, desde + 1]; y.acaba = [desde, desde + 1]; }
    }
    x.fin = x.b;
    if (muere != null && muere > x.a && muere < x.b) x.b = muere;
  });
  mandatosCache = { D: BE.D, m };
  return m;
}
const nombreCorto = (p) => p.nombre.split(',')[0];
/** «entre Egipto y Asiria» cuando el poder pasó de una a otra en una fecha que las fuentes no dan. */
const entrePotencias = (r, nombre = nombreCorto) => BE.t('now.powersBetween', 'entre {a} y {b}', { a: nombre(r.potencias[0]), b: nombre(r.potencias.at(-1)) });
const textoPotencias = (r) => (r.potencias.length > 1 ? entrePotencias(r) : r.potencia?.nombre || '');
function cursorContext(t) {
  const ps = BE.D.periodos || [];
  const ultimo = (xs) => xs.sort((a, b) => tramo(b.fecha)[0] - tramo(a.fecha)[0])[0] || null;
  const era = ultimo(ps.filter((p) => p.tipo === 'era' && cubre(p.fecha, t)));
  const potencias = potenciasEn(ps, t);
  const potencia = potencias[0] || null;
  const mandan = mandatos(), dentro = (v) => !!v && t >= v[0] && t < v[1];
  const gobierno = ps.filter((p) => { const x = mandan.get(p); return x && t >= x.a && t < x.b; })
    .sort((a, b) => GOBIERNO.indexOf(a.tipo) - GOBIERNO.indexOf(b.tipo) || tramo(a.fecha)[0] - tramo(b.fecha)[0]);
  const porLugar = new Map();
  for (const x of BE.presentes(t)) {
    const id = x.w.en.lugar.id;
    if (!porLugar.has(id)) porLugar.set(id, []);
    porLugar.get(id).push(x);
  }
  const lugares = [...porLugar.entries()].map(([id, xs]) => ({ lugar: BE.L[id], xs })).sort((a, b) => b.xs.length - a.xs.length || a.lugar.nombre.localeCompare(b.lugar.nombre, 'es'));
  // Los que cambian de manos ese año sin que sepamos cuándo: periodo → 'empieza', 'acaba' o 'ambos'.
  const cambios = new Map(gobierno.map((p) => {
    const empieza = dentro(mandan.get(p).empieza), acaba = dentro(mandan.get(p).acaba);
    return [p, empieza && acaba ? 'ambos' : empieza ? 'empieza' : acaba ? 'acaba' : null];
  }).filter(([, x]) => x));
  return { t, era, potencia, potencias, gobierno, cambios, lugares };
}
function resumen(t) {
  const context = cursorContext(t);
  const camino = [];
  for (const id of BE.personasCerca(t)) {
    const w = BE.donde(id, t);
    if (w && !w.parada) camino.push({ persona: id, w });
  }
  const evs = (BE.D.eventos || []).map((e) => ({ e, v: BE.ventanaEvento(e) })).filter((x) => x.v);
  const ahora = evs.filter((x) => t >= x.v[0] && t < x.v[1]).map((x) => x.e);
  const antes = evs.filter((x) => x.v[1] <= t).sort((a, b) => b.v[1] - a.v[1])[0] || null;
  const despues = evs.filter((x) => x.v[0] > t).sort((a, b) => a.v[0] - b.v[0])[0] || null;
  const presentes = new Set(context.lugares.flatMap(g => g.xs).concat(camino).map((x) => x.persona));
  // Personas activas en esta fecha a las que los datos no ponen en ningún lugar: se dicen, no se sitúan.
  const sinLugar = Object.values(BE.PERS).filter((p) => p.fecha && !presentes.has(p.id) && cubre(p.fecha, t) && !BE.haMuerto(p.id, t)).slice(0, 6);
  // Lo que los historiadores ponen aquí y el atlas en otro año (587 a.e.c. y la destrucción de Jerusalén).
  const seculares = (BE.D.eventos || []).filter((e) => (e.alternativas || []).some((a) => a.fecha?.cronologia === 'secular' && cubre(a.fecha, t)) && !ahora.includes(e));
  return { ...context, camino, ahora, antes, despues, sinLugar, seculares };
}
/** ¿Tiene sentido decir que no sabemos dónde estaba Pablo? Solo entre su primera parada y unos años después de la
    última (murió hacia 65). Antes de su conversión, en la vida de Jesús o en otra época, no se nombra. */
const conPablo = (t) => BE.P.length > 0 && t >= BE.P[0].a && t < BE.P.at(-1).b + 5;
/** Frase de contexto del cursor (T-23): «Roma · Claudio · Pablo en Corinto · Galión». */
function fraseAhora(t) {
  const r = cursorContext(t);
  const partes = [];
  if (r.potencia) partes.push(textoPotencias(r));
  else if (r.era) partes.push(r.era.nombre);
  const mandan = r.gobierno.filter((p) => p.tipo === 'emperador' || p.tipo === 'rey').slice(0, 2).map((p) => p.nombre.split(',')[0]);
  partes.push(...mandan);
  const w = BE.dondeEsta(t);
  if (w) partes.push(`Pablo ${w.parada ? 'en' : 'hacia'} ${w.parada ? w.en.lugar.nombre : w.sig.lugar.nombre}`);
  else if (conPablo(t)) partes.push('Sin datos de Pablo');
  const otros = r.lugares.flatMap((g) => g.xs.filter((x) => x.persona !== 'pablo').map((x) => `${BE.PERS[x.persona].nombre.replace(/^([^,]+), (.+)$/, '$1 ($2)')} en ${g.lugar.nombre}`));
  partes.push(...otros.slice(0, w ? 1 : 2));
  partes.push(...r.gobierno.filter((p) => p.tipo === 'gobernador').slice(0, 1).map((p) => p.nombre));
  return partes.join(' · ');
}

// ---------------------------------------------------------------------------
// Ficha sin selección
// ---------------------------------------------------------------------------
/** Los textos de una distancia, por su clave: lo que ya pasó, lo que falta (`After`) y, si la fecha es aproximada, `about`. */
const DISTANCIAS = {
  'now.sameDay': 'ese mismo día', 'now.dayBefore': 'el día anterior', 'now.dayAfter': 'al día siguiente',
  'now.daysBefore': 'hace {n} días', 'now.daysAfter': 'dentro de {n} días',
  'now.sameMonth': 'ese mismo mes', 'now.monthBefore': 'el mes anterior', 'now.monthAfter': 'al mes siguiente',
  'now.monthsBefore': 'hace {n} meses', 'now.monthsAfter': 'dentro de {n} meses',
  'now.aboutSameMonth': 'hacia ese mismo mes', 'now.aboutMonthBefore': 'hace alrededor de un mes', 'now.aboutMonthAfter': 'alrededor de un mes después',
  'now.aboutMonthsBefore': 'hace unos {n} meses', 'now.aboutMonthsAfter': 'dentro de unos {n} meses',
  'now.sameYear': 'ese mismo año', 'now.yearBefore': 'el año anterior', 'now.yearAfter': 'al año siguiente',
  'now.yearsBefore': 'hace {n} años', 'now.yearsAfter': 'dentro de {n} años',
  'now.aboutSameYear': 'hacia ese mismo año', 'now.aboutYearBefore': 'hace alrededor de un año', 'now.aboutYearAfter': 'alrededor de un año después',
  'now.aboutYearsBefore': 'hace unos {n} años', 'now.aboutYearsAfter': 'dentro de unos {n} años',
  'now.sameYears': 'por esos mismos años', 'now.rangeBefore': 'hace entre {a} y {b} años', 'now.rangeAfter': 'entre {a} y {b} años después',
};
/** Cuánto hace de una fecha, o cuánto falta (`falta`), nunca más fino que la menos exacta de las dos: con solo el año de
    un suceso se cuentan años, con el mes, meses. El cursor vale un año si la ficha enseña el año, o su día (`fino`).
    Una fecha aproximada nunca se cuenta en días, y su distancia dice «unos». */
function distancia(t, f, { falta = false, fino = BE.span() < 4 } = {}) {
  const di = (clave, vars) => BE.t(clave, DISTANCIAS[clave], vars);
  const lado = falta ? 'After' : 'Before';
  const y = Math.floor(t), a = f?.desde ?? f?.hasta, b = f?.hasta ?? a;
  if (a == null) return '';
  const cuantos = (n, unidad, aprox) => {
    const u = aprox ? `about${unidad}` : unidad.toLowerCase();
    if (n <= 0) return di(`now.${aprox ? 'aboutSame' : 'same'}${unidad}`);
    return n === 1 ? di(`now.${u}${lado}`) : di(`now.${u}s${lado}`, { n });
  };
  const v = fino && f.detalle?.mes && a === b && ['día', 'mes'].includes(f.precision) && BE.ventanaFecha(f);
  if (v) {
    const cuenta = (u) => Math.max(0, Math.ceil((falta ? v[0] - t : t - v[1]) / u - 1e-6));
    const dias = cuenta(BE.DIA), meses = cuenta(BE.MES_LUNAR);
    if (f.precision === 'día' && f.detalle.dia && !f.aprox && dias < 60) return cuantos(dias, 'Day', false);
    if (meses < 24) return cuantos(meses, 'Month', f.aprox);
  }
  const [cerca, lejos] = falta ? [a - y, b - y] : [y - b, y - a];
  if (b - a > 20) return '';   // «829-740 a.e.c.» ya lo dice todo: «hace entre 1 y 90 años» no añade nada
  if (a !== b) return cerca <= 0 ? di('now.sameYears') : di(`now.range${lado}`, { a: cerca, b: lejos });
  return cuantos(cerca, 'Year', f.aprox);
}
const conDistancia = (e, t, opciones) => [e.fecha?.texto || '', distancia(t, e.fecha, opciones)].filter(Boolean).map(esc).join(', ');
/** Clave de la ficha sin selección: si no cambia, la ficha no se vuelve a pintar. */
/** Quien pide «Qué más pasaba entonces» quiere el panorama de esa fecha, aunque Pablo tenga ese día una parada. Dura
    hasta que el cursor se mueve. */
const pidePanorama = () => E.panorama != null && Math.abs(E.panorama - E.t) < 1e-9;
function claveAhora() {
  if (!pidePanorama()) E.panorama = null;
  const w = pidePanorama() ? null : BE.dondeEsta(E.t);
  if (w) return `ahora|${w.en.key}|${w.parada ? '' : w.sig?.key}|${BE.D.cartas.filter((c) => BE.cartaVisible(c, E.t)).map((c) => c.id)}`;
  const r = resumen(E.t);
  return `res|${claveResumen(r)}|${claveFecha(r)}`;
}
/** Lo que la ficha y la vista flotante dicen de la fecha: ella misma y las distancias, que cambian dentro de un mes. */
function claveFecha(r) {
  return [fechaTabla(r), distancia(E.t, r.antes?.e.fecha), distancia(E.t, r.despues?.e.fecha, { falta: true })].join('|');
}
function claveResumen(r) {
  return [todosLosLugares, r.era?.id, r.potencias.map((p) => p.id), r.gobierno.map((p) => `${p.id}${r.cambios.get(p) || ''}`), r.lugares.map((g) => `${g.lugar.id}:${g.xs.map((x) => x.persona)}`), r.camino.map((x) => x.persona), r.ahora.map((e) => e.id), r.antes?.e.id, r.despues?.e.id, r.seculares.map((e) => e.id)].join('|');
}
/** El margen de un suceso que cae en un tramo de años y no en este: «entre 647 y 607 a.e.c.». Lo de entre paréntesis, que
    explica el tramo, queda para su ficha. */
const margen = (e) => {
  const f = e.fecha;
  return f?.desde != null && f.hasta != null && f.hasta > f.desde ? ` <span class="be-muted">· ${esc((f.texto || fechaCorta(f)).replace(/\s*\([^)]*\)\s*$/, ''))}</span>` : '';
};
const boton = (sel, texto, clase = '') => `<button type="button" class="enlace-titulo ${clase}" data-sel="${esc(sel)}">${esc(texto)}</button>`;
/** Junto a quien empieza o acaba de mandar un año sin fecha de relevo: así dos reyes de un mismo trono no parecen a la vez. */
const cambioHtml = (c) => (c ? ` <span class="be-muted">(${esc(c === 'ambos' ? BE.t('now.reignBoth', 'empieza y acaba este año') : c === 'empieza' ? BE.t('now.reignStarts', 'empieza este año') : BE.t('now.reignEnds', 'acaba este año'))})</span>` : '');
/** ¿Se enseñan todos los lugares con personas? Lo pide el botón de la última fila. */
let todosLosLugares = false;
/** Filas de «Ahora mismo»: imperio, gobierno, quién está dónde, qué pasa, qué pasó y qué viene, de quién no sabemos. */
function filasResumen(r, { max = 5 } = {}) {
  const filas = [];
  if (r.potencia || r.era) {
    const pot = r.potencias.length > 1 ? BE.t('now.powersUnknown', '{powers}: no se sabe cuándo pasó el poder', { powers: entrePotencias(r, (p) => boton(`periodo:${p.id}`, nombreCorto(p))) }) : r.potencia ? boton(`periodo:${r.potencia.id}`, r.potencia.nombre) : '';
    filas.push(['Época', [pot, r.era && boton(`periodo:${r.era.id}`, r.era.nombre)].filter(Boolean).join('<br>')]);
  }
  if (r.gobierno.length) filas.push(['Gobierno', r.gobierno.map((p) => `${boton(`periodo:${p.id}`, p.nombre)}${p.tipo !== 'rey' && p.tipo !== 'emperador' && !BE.norm(p.nombre).includes(BE.norm(NOMBRE_TIPO[p.tipo])) ? ` <span class="be-muted">(${esc(NOMBRE_TIPO[p.tipo].toLowerCase())})</span>` : ''}${cambioHtml(r.cambios.get(p))}`).join('<br>')]);
  for (const e of r.seculares) {
    const texto = BE.t('now.secularDate', 'Fecha secular de «{event}»; aquí va en {date}', { event: '\u0001', date: e.fecha.texto || fechaCorta(e.fecha) });
    filas.push([esc(BE.t('now.secular', 'Otra fecha')), esc(texto).replace('\u0001', () => boton(`evento:${e.id}`, e.titulo))]);
  }
  const ids = [...r.lugares.flatMap((g) => g.xs), ...r.camino].map((x) => x.persona).concat(r.sinLugar.map((p) => p.id));
  // Si solo queda uno fuera, va él: ocupa lo mismo que decir que falta.
  const sobran = r.lugares.length - max, vistos = todosLosLugares || sobran === 1 ? r.lugares : r.lugares.slice(0, max);
  for (const g of vistos) {
    filas.push([esc(g.lugar.nombre), enLista(g.xs.map((x) => {
      const edad = BE.edad(x.persona, r.t);
      return `${nombreEnTabla(x.persona, ids, r.t)}${x.w.estimada ? '<span class="be-muted" title="Fecha estimada: sabemos el orden, no el día"> (c.)</span>' : ''}${edad ? `<span class="be-muted"> · ${esc(edad.texto)}</span>` : ''}`;
    })), `lugar:${g.lugar.id}`]);
  }
  if (sobran > 1) filas.push(['', `<button type="button" class="enlace-titulo" data-ahora="lugares" aria-expanded="${todosLosLugares}">${esc(todosLosLugares ? BE.t('now.fewerPlaces', 'Ver menos lugares') : BE.t('now.morePlaces', 'Ver {n} lugares más con personas', { n: sobran }))}</button>`]);
  if (r.camino.length) filas.push(['De camino', r.camino.slice(0, 4).map((x) => `${nombreEnTabla(x.persona, ids, r.t)} <span class="be-muted">de ${esc(x.w.en.lugar.nombre)} a ${esc(x.w.sig.lugar.nombre)} (c.)</span>`).join('<br>')]);
  if (r.ahora.length) filas.push(['Qué pasa', r.ahora.slice(0, 3).map((e) => `${boton(`evento:${e.id}`, e.titulo)}${margen(e)}${BE.chipsCitas((e.pasajes || []).slice(0, 1).join('; '))}`).join('<br>')]);
  if (r.antes && !r.ahora.includes(r.antes.e)) filas.push(['Antes', `${boton(`evento:${r.antes.e.id}`, r.antes.e.titulo)} <span class="be-muted">· ${conDistancia(r.antes.e, r.t)}</span>`]);
  if (r.despues) filas.push(['Qué viene', `${boton(`evento:${r.despues.e.id}`, r.despues.e.titulo)} <span class="be-muted">· ${conDistancia(r.despues.e, r.t, { falta: true })}</span>`]);
  if (r.sinLugar.length) filas.push(['Sin lugar', `${enLista(r.sinLugar.map((p) => nombreEnTabla(p.id, ids, r.t)))} <span class="be-muted">· activos en esta fecha; los datos no dicen dónde</span>`]);
  return filas;
}
/** Los nombres seguidos de una coma que no se queda sola al empezar una línea: con el dedo, cada nombre es una caja. */
const enLista = (xs) => xs.map((x, i) => `<span style="display:inline-block">${x}${i < xs.length - 1 ? ',' : ''}</span>`).join(' ');
/** El nombre de una persona en la tabla: el profeta lo dice, y dos que se llaman igual llevan lo que los distingue. */
function nombreEnTabla(id, ids, t) {
  const p = BE.PERS[id];
  const profeta = !/profeta|prophet/i.test(p.nombre) && (p.offices || []).some((o) => o.office === 'prophet' && o.date && cubre(o.date, t));
  const otro = ids.some((x) => x !== id && BE.PERS[x].nombre === p.nombre);
  const linea = otro ? BE.distinguishingLine({ tipo: 'persona', id }) : '';
  const dice = linea ? linea.charAt(0).toLowerCase() + linea.slice(1) : profeta ? BE.t('now.prophet', 'profeta') : '';
  return `${boton(`persona:${id}`, p.nombre)}${dice ? ` <span class="be-muted">(${esc(dice)})</span>` : ''}`;
}
const kv = (filas) => `<dl class="be-kv ahora-kv">${filas.map(([k, v, sel]) => `<dt>${sel ? `<button type="button" class="enlace-titulo" data-sel="${esc(sel)}">${k}</button>` : k}</dt><dd>${v}</dd>`).join('')}</dl>`;
/** La fecha de la tabla: con mes o día solo si los da el suceso elegido, mientras el cursor está en él, o algo de lo que
    pasa entonces; o si la escala es de meses y el cursor no está a mitad de un año, donde lo deja una fecha que es solo
    un año. El mes hebreo, con los nuestros al lado. */
function fechaTabla(r) {
  const { t } = r, year = BE.fmtMes(t);
  const elegido = E.sel?.tipo === 'evento' && r.ahora.find((e) => e.id === E.sel.id);
  const fs = (elegido ? [elegido.fecha] : [...r.ahora.map((e) => e.fecha), ...r.lugares.flatMap((g) => g.xs.map((x) => x.w.en.p?.fecha))])
    .filter((f) => { const v = f?.detalle?.mes && BE.ventanaFecha(f); return v && t >= v[0] && t < v[1]; });
  const f = fs.find((x) => x.detalle.dia) || fs[0];
  const deCerca = !elegido && BE.span() < 4 && Math.abs(t - Math.floor(t) - 0.5) > 1e-6;
  const h = f || deCerca ? BE.diaHebreo(t) : null;
  if (!h) return year;
  const month = h.nombre.toLowerCase(), ours = h.mes.equivale;
  return f?.detalle.dia ? BE.t('now.dateDay', '{day} de {month} ({ours}) de {year}', { day: f.detalle.hasta_dia ? h.dia : f.detalle.dia, month, ours, year })
    : BE.t('now.dateMonth', '{month} ({ours}) de {year}', { month, ours, year });
}
function fichaResumen(t) {
  const r = resumen(t);
  // Primero quién está dónde, que es lo que se viene a mirar: en el teléfono, el imperio y el gobierno lo tapaban.
  const todas = filasResumen(r), quien = todas.filter(([k, , sel]) => sel || k === 'Y más'), filas = [...quien, ...todas.filter((f) => !quien.includes(f))];
  const antesP = [...BE.P].reverse().find((s) => s.b < t), despuesP = BE.P.find((s) => s.a > t);

  const titulo = r.potencia ? `${fechaTabla(r)} · ${textoPotencias(r)}` : fechaTabla(r);
  return `${BE.migas('Ahora mismo', BE.fmtMes(t))}
    <section class="be-card ahora"><div class="be-card__pad">
      <div class="be-card__eyebrow">Ahora mismo · lo que dicen los datos</div>
      <h2 class="be-card__title">${esc(titulo)}</h2>
      ${filas.length ? kv(filas) : '<p class="be-card__body">No tenemos datos con fecha para este momento. No rellenamos el hueco: estos son los hechos fechados más cercanos.</p>'}
      ${!filas.length && (r.antes || r.despues) ? `<div class="be-list">${r.antes ? BE.botonSel(`evento:${r.antes.e.id}`, `Antes: ${r.antes.e.titulo}`, esc(r.antes.e.fecha?.texto || '')) : ''}${r.despues ? BE.botonSel(`evento:${r.despues.e.id}`, `Después: ${r.despues.e.titulo}`, esc(r.despues.e.fecha?.texto || '')) : ''}</div>` : ''}
    </div></section>
    ${conPablo(t) && !BE.dondeEsta(t) ? `<section class="be-card ficha-sec"><div class="be-card__pad">
        <h3 class="be-card__eyebrow">No sabemos dónde estaba Pablo en esta fecha</h3>
        <p class="be-card__body">Los datos no lo sitúan en ${esc(BE.fmtMes(t))}; no inventamos una posición: estas son las paradas con fecha más cercanas.</p>
        <div class="be-list">${antesP ? BE.botonSel(`parada:${antesP.key}`, `Antes: ${antesP.lugar.nombre}`, esc(antesP.p.referencia)) : ''}${despuesP ? BE.botonSel(`parada:${despuesP.key}`, `Después: ${despuesP.lugar.nombre}`, esc(despuesP.p.referencia)) : ''}</div>
      </div></section>` : ''}${cartasCercaHtml()}`;
}
function fichaAhora() {
  const w = pidePanorama() ? null : BE.dondeEsta(E.t);
  if (w) return BE.fichaParada(w.en, w);
  return fichaResumen(E.t);
}
function cartasCercaHtml() {
  const cs = BE.D.cartas.filter((c) => BE.cartaVisible(c, E.t));
  if (!cs.length) return '';
  return `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">Cartas cerca de esta fecha</h3>
    <div class="be-list">${cs.map((c) => BE.botonSel(`carta:${c.id}`, c.libro, `${esc(BE.origenesCarta(c).map((id) => BE.L[id].nombre).join(' o '))} → ${esc(BE.destinosCarta(c).map((id) => BE.L[id].nombre).join(', ') || 'destino no indicado')} · ${esc(fechaCorta(c.fecha))}`)).join('')}</div></div></section>`;
}

// ---------------------------------------------------------------------------
// Vista «Ahora mismo» sobre el mapa (#vista-ahora)
// ---------------------------------------------------------------------------
let ahoraAbierta = false, claveVista = '';
const ICONO_RELOJ = '<svg class="be-i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 7v5l3 2" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';
/** ¿Enseña ya la ficha esta misma tabla? Sin nada elegido, y con Pablo sin sitio en esta fecha (fichaAhora). */
const tablaEnLaFicha = () => !E.sel && !BE.fichaPlegada() && !BE.dondeEsta(E.t);
/** El reloj: si la tabla ya está en la ficha no la repite sobre el mapa, lleva a ella y señala su título un momento: con la
    ficha ya arriba, pulsar no cambiaba nada en la pantalla y el botón parecía roto. */
let noted = 0;
function pulsarReloj() {
  if (ahoraAbierta || !tablaEnLaFicha()) { ponerAhora(!ahoraAbierta); if (ahoraAbierta) tomarFoco($('#vista-ahora')); return; }
  const cuerpo = $('#panel-cuerpo');
  cuerpo.scrollTop = 0;
  cuerpo.focus({ preventScroll: true });
  const title = cuerpo.querySelector('.ahora-kv')?.closest('.be-card')?.querySelector('.be-card__title');
  if (!title) return;
  clearTimeout(noted);
  title.classList.remove('now-noted');
  void title.offsetWidth;   // pressed twice, it is marked again
  title.classList.add('now-noted');
  noted = setTimeout(() => title.classList.remove('now-noted'), 1800);
}
/** Las dos vistas que se abren aquí toman el foco al pulsar lo que las abre y lo devuelven al cerrarse. */
let volverA = null;
function tomarFoco(vista) {
  volverA = document.activeElement;
  vista.querySelector('[data-ahora="cerrar"], [data-sinc="cerrar"]')?.focus({ preventScroll: true });
}
function devolverFoco(vista) {
  if (!vista.contains(document.activeElement)) return;
  (volverA?.isConnected && volverA.checkVisibility() ? volverA : $('#ahora-boton') || $('#panel-cuerpo')).focus({ preventScroll: true });
}
/** On a phone the box and the card do not fit over the map together: the box folds the card while it is open. */
function ponerAhora(on) {
  if (!on) devolverFoco($('#vista-ahora'));
  ahoraAbierta = on;
  if (on && !tablaEnLaFicha()) BE.foldSheet(); else if (!on) BE.unfoldSheet();
  $('#ahora-boton')?.setAttribute('aria-pressed', String(on));
  claveVista = '';
  pintarVistaAhora();
  BE.programar();
  BE.guardarHash();
}
/** Enseña todos los lugares, o vuelve a los primeros. El foco pasa al primero de los nuevos o se queda en el botón. */
function verLugares(b) {
  const caja = b.closest('#panel, #vista-ahora'), fila = [...caja.querySelectorAll('.ahora-kv dt')].indexOf(b.closest('dd').previousElementSibling);
  todosLosLugares = !todosLosLugares;
  BE.sucio.panel = true;
  programar();
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const dt = todosLosLugares ? caja.querySelectorAll('.ahora-kv dt')[fila] : null;
    (dt?.querySelector('button') || caja.querySelector('[data-ahora="lugares"]'))?.focus({ preventScroll: !todosLosLugares });
  }));
}
function pintarVistaAhora() {
  $('#vista-ahora').hidden = !ahoraAbierta || tablaEnLaFicha();
  if (!ahoraAbierta) return;
  const r = resumen(E.t);
  const w = BE.dondeEsta(E.t);
  const clave = `${claveResumen(r)}|${w?.en.key}|${w?.parada}|${claveFecha(r)}|${BE.chunks?.stamp}`;   // el detalle trae lo que distingue a dos del mismo nombre
  if (clave === claveVista) return;
  claveVista = clave;
  const filas = filasResumen(r, { max: 4 });
  if (w) filas.splice(r.gobierno.length ? 2 : 1, 0, ['Pablo', `${w.parada ? 'en' : 'hacia'} ${boton(`lugar:${(w.parada ? w.en : w.sig).lugar.id}`, (w.parada ? w.en : w.sig).lugar.nombre)}${w.estimada ? ' <span class="be-muted">(c.)</span>' : ''}`]);
  const conFoco = $('#vista-ahora').contains(document.activeElement);
  $('#vista-ahora').innerHTML = `<div class="be-float ahora-flotante">
    <div class="ahora-cabecera"><span class="be-card__eyebrow">${ICONO_RELOJ} ${esc(BE.t('now.title', 'Ahora mismo'))}</span><button type="button" class="menu-x" data-ahora="cerrar" aria-label="${esc(BE.t('now.close', 'Cerrar «Ahora mismo»'))}">×</button></div>
    <div class="ahora-fecha">${esc(fechaTabla(r))}</div>
    ${filas.length ? kv(filas) : '<p class="be-muted">No tenemos datos con fecha para este momento.</p>'}</div>`;
  if (conFoco) $('#vista-ahora [data-ahora="cerrar"]').focus({ preventScroll: true });
}

// ---------------------------------------------------------------------------
// «Quién había en un lugar» (A-12, pantalla 09): ¿quién había en [lugar] en la época de [periodo]?
// ---------------------------------------------------------------------------
const S = { abierta: false, lugar: null, periodo: null };
const ETIQ = 150;
const epocas = () => (BE.D.periodos || []).filter((p) => (p.tipo === 'potencia' || p.tipo === 'era') && tramo(p.fecha))
  .sort((a, b) => (a.tipo === b.tipo ? 0 : a.tipo === 'potencia' ? -1 : 1) || BE.tramoPeriodo(a)[0] - BE.tramoPeriodo(b)[0]);
function rangoEpoca(p) {
  const tr = BE.tramoPeriodo(p);
  return [tr[0], Math.max(tr[1], tr[0] + 1)];
}
/** Estancias de todas las personas dentro de [a, b], por lugar: Map(lugar → Map(persona → [estancias])). */
function estanciasEn(a, b) {
  const m = new Map();
  for (const id of BE.personasCerca(a, b)) {
    for (const s of BE.estancias(id)) {
      if (s.b <= a || s.a >= b) continue;
      const l = s.lugar.id;
      if (!l) continue;   // un área desconocida no es un lugar de la sincronía
      if (!m.has(l)) m.set(l, new Map());
      const pm = m.get(l);
      if (!pm.has(id)) pm.set(id, []);
      pm.get(id).push(s);
    }
  }
  return m;
}
function alternar(on = !S.abierta, opciones = {}) {
  S.abierta = on;
  if (opciones.periodo) S.periodo = opciones.periodo;
  if (opciones.lugar) S.lugar = opciones.lugar;
  if (!on) devolverFoco($('#vista-sincronia'));
  $('#vista-sincronia').hidden = !on;
  for (const tapado of ['#linea-cuerpo', '#linea-ir-sel']) $(tapado).inert = on;   // lo que tapa no toma el foco
  $('#app').classList.toggle('con-sincronia', on);
  if (on) pintarSincronia(); else $('#vista-sincronia').innerHTML = '';
  BE.guardarHash();
}
/** Lo que oye quien no ve la fila de una barra: «Pedro en Jerusalén, 33 a 49 e.c.», y el texto de la barra si dice otra cosa. */
function nombreBarra(person, s, texto) {
  const place = s.lugar.nombre, date = s.fecha?.texto || '';
  const name = date ? BE.t('now.stayDated', '{person} en {place}, {date}', { person, place, date }) : BE.t('now.stay', '{person} en {place}', { person, place });
  return texto && texto !== place && texto !== date ? `${name}: ${texto}` : name;
}
function pasoEje(total) {
  return [1000, 500, 200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.25].find((p) => total / p >= 6) || 0.25;
}
function pintarSincronia() {
  const vista = $('#vista-sincronia');
  const eps = epocas();
  if (!eps.length) {
    vista.innerHTML = `<div class="sinc-cabecera"><span class="sinc-pregunta">${esc(BE.t('present.title', 'Quién había en un lugar'))}</span><span class="be-spacer"></span><button type="button" class="be-btn be-btn--sm" data-sinc="cerrar">Cerrar ×</button></div><p class="sinc-vacio">Todavía no hay épocas (imperios o eras) en los datos.</p>`;
    return;
  }
  let ep = eps.find((p) => p.id === S.periodo);
  if (!ep) ep = eps.find((p) => p.tipo === 'potencia' && cubreP(p, E.t)) || eps.find((p) => cubreP(p, E.t)) || eps[0];
  S.periodo = ep.id;
  const [e0, e1] = rangoEpoca(ep);
  const porLugar = estanciasEn(e0, e1);
  const lugaresOrden = [...porLugar.entries()].map(([id, pm]) => ({ id, n: pm.size })).sort((x, y) => y.n - x.n || (x.id === 'jerusalen' ? -1 : 0));
  if (S.lugar !== 'todo' && !porLugar.has(S.lugar)) S.lugar = porLugar.has('jerusalen') ? 'jerusalen' : (lugaresOrden[0]?.id || 'todo');
  const elegidos = S.lugar === 'todo' ? lugaresOrden.map((x) => x.id) : [S.lugar];
  // Corte y gobierno: reyes y emperadores del imperio; gobernadores y sumos sacerdotes, si son del lugar.
  const gob = (BE.D.periodos || []).filter((p) => GOBIERNO.includes(p.tipo) && tramo(p.fecha) && tramo(p.fecha)[1] > e0 && tramo(p.fecha)[0] < e1)
    .filter((p) => p.tipo === 'rey' || p.tipo === 'emperador' || S.lugar === 'todo' || (p.lugares || []).includes(S.lugar));
  // Hechos fechados en la época y en esos lugares.
  const hechos = (BE.D.eventos || []).map((e) => ({ e, m: BE.momentoEvento(e) }))
    .filter((x) => x.m != null && x.m >= e0 && x.m <= e1 && (S.lugar === 'todo' || (x.e.lugares || []).some((l) => elegidos.includes(l))))
    .sort((x, y) => x.m - y.m);
  // La escala se ciñe a lo que hay en la época (con un margen), no a toda la época: así las barras se leen.
  const ext = [];
  for (const lid of elegidos) for (const ss of (porLugar.get(lid) || new Map()).values()) for (const x of ss) ext.push(Math.max(x.a, e0), Math.min(x.b, e1));
  for (const h of hechos) ext.push(h.m);
  if (!ext.length) for (const p of gob) { const tr = tramo(p.fecha); ext.push(Math.max(tr[0], e0), Math.min(tr[1], e1)); }
  const d0 = ext.length ? Math.min(...ext) : e0, d1 = ext.length ? Math.max(...ext) : e1;
  const pad = Math.max((d1 - d0) * 0.04, 1);
  const a = Math.max(e0 - pad, d0 - pad), b = Math.min(e1 + pad, d1 + pad);
  const pct = (t) => clamp(((t - a) / (b - a)) * 100, 0, 100);
  const filas = [];
  const barra = (t0, t1, clase, sel, texto, titulo, color = '', nombre = '') => {
    const x0 = pct(t0), x1 = pct(t1);
    return `<button type="button" class="sinc-barra ${clase}" style="${color ? `--c:${color};` : ''}left:${x0}%;width:max(6px, ${x1 - x0}%)" data-sel="${esc(sel)}" data-a="${t0}" data-b="${t1}" title="${esc(titulo)}"${nombre ? ` aria-label="${esc(nombre)}"` : ''}><span>${esc(texto)}</span></button>`;
  };
  const rombo = (t, clase, sel, texto, titulo) => `<button type="button" class="sinc-rombo ${clase}" style="left:${pct(t)}%" data-sel="${esc(sel)}" data-a="${t}" data-b="${t}" title="${esc(titulo)}"><i></i><span>${esc(texto)}</span></button>`;
  if (gob.length) {
    filas.push('<div class="sinc-grupo">Corte y gobierno</div>');
    for (const tipo of GOBIERNO) {
      const ps = gob.filter((p) => p.tipo === tipo).sort((x, y) => tramo(x.fecha)[0] - tramo(y.fecha)[0]);
      const fin = [];
      const filasTipo = [];
      for (const p of ps) {
        const tr = tramo(p.fecha);
        let i = fin.findIndex((f) => f <= tr[0] + 1e-6);
        if (i < 0) { i = fin.length; filasTipo.push([]); }
        fin[i] = tr[1];
        filasTipo[i].push(p);
      }
      filasTipo.forEach((lista, i) => filas.push(`<div class="sinc-fila"><div class="sinc-nombre">${esc(NOMBRE_TIPO[tipo])}${i ? ` <small>${i + 1}</small>` : ''}</div><div class="sinc-pista">${lista.map((p) => {
        const tr = tramo(p.fecha);
        const abierto = p.fecha.hasta == null ? ' abierta' : '';
        return barra(tr[0], tr[1], `sinc-periodo${abierto}${p.fecha.tipo === 'narrativa' ? ' narrativa' : ''}${p.fecha.aprox ? ' aprox' : ''}`, `periodo:${p.id}`, p.nombre, `${p.nombre} · ${p.fecha.texto || fechaCorta(p.fecha)}`);
      }).join('')}</div></div>`));
    }
    const alts = BE.lineaEstado.secular ? gob.flatMap((p) => (p.alternativas || []).map((alt) => ({ p, alt }))) : [];
    if (alts.length) filas.push(`<div class="sinc-fila"><div class="sinc-nombre sinc-secular">Secular <small>nota</small></div><div class="sinc-pista">${alts.map(({ p, alt }) => {
      const tr = tramo(alt.fecha);
      return barra(tr[0], tr[1], 'sinc-alt', `periodo:${p.id}`, `${p.nombre} · ${alt.fecha.texto || ''}`, `Fecha secular, solo como nota: ${alt.fecha.texto || ''}. ${alt.nota || ''}`);
    }).join('')}</div></div>`);
  }
  // Personas por lugar.
  let alguien = false;
  for (const lid of elegidos) {
    const pm = porLugar.get(lid);
    if (!pm?.size) continue;
    alguien = true;
    filas.push(`<div class="sinc-grupo"><button type="button" class="enlace-titulo" data-sel="lugar:${esc(lid)}">En ${esc(BE.L[lid].nombre)}</button></div>`);
    const personas = [...pm.entries()].sort((x, y) => Math.min(...x[1].map((s) => s.a)) - Math.min(...y[1].map((s) => s.a)));
    for (const [pid, ss] of personas) {
      const p = BE.PERS[pid], linea = personas.some(([x]) => x !== pid && BE.PERS[x].nombre === p.nombre) ? BE.distinguishingLine({ tipo: 'persona', id: pid }) : '';
      const quien = linea ? `${p.nombre} (${linea})` : p.nombre;
      filas.push(`<div class="sinc-fila"><div class="sinc-nombre">${boton(`persona:${pid}`, p.nombre)}</div><div class="sinc-pista">${ss.map((s) => {
        const texto = s.larga ? (s.fecha?.texto || s.titulo) : s.titulo;
        return barra(Math.max(s.a, a), Math.min(s.b, b), `sinc-estancia${s.narrativa ? ' estimada' : ''}${s.larga ? ' larga' : ''}`, s.sel, texto, `${s.titulo} · ${s.lugar.nombre}${s.fecha?.texto ? ` · ${s.fecha.texto}` : ''}${s.narrativa ? ' · fecha estimada' : ''}`, BE.colorPersona(pid), nombreBarra(quien, s, texto));
      }).join('')}</div></div>`);
    }
  }
  if (hechos.length) {
    filas.push('<div class="sinc-grupo">Hechos fechados</div>');
    const fin = [], filasH = [];
    for (const h of hechos) {
      const x = pct(h.m), ancho = (h.e.titulo.length * 0.6 + 6) * 0.1;   // estimación en % para no pisar etiquetas
      let i = fin.findIndex((f) => f <= x);
      if (i < 0) { i = fin.length; filasH.push([]); }
      fin[i] = x + ancho * 1.4 + 2;
      filasH[i].push(h);
    }
    filasH.forEach((lista, i) => filas.push(`<div class="sinc-fila"><div class="sinc-nombre">${i ? '' : 'Sucesos'}</div><div class="sinc-pista">${lista.map(({ e, m }) => {
      const calc = e.fecha?.tipo === 'derivada';
      return rombo(m, calc ? 'calculo' : '', `evento:${e.id}`, `${fmtAnio(Math.floor(m)).replace(' e.c.', '')} ${e.titulo}${calc ? ' · sin verificar' : ''}`, `${e.titulo} · ${e.fecha?.texto || ''}${calc ? ' · cálculo nuestro, sin verificar' : ''}`);
    }).join('')}</div></div>`));
  }
  // Eje.
  const paso = pasoEje(e1 - e0);
  const ticks = [];
  for (let L = Math.ceil((1 - b) / paso) * paso; L <= 1 - a; L += paso) if (L >= 1) ticks.push(1 - L);
  for (let L = Math.max(1, Math.ceil(a / paso) * paso); L <= b; L += paso) if (L >= 1) ticks.push(L);
  const eje = `<div class="sinc-fila sinc-eje"><div class="sinc-nombre"></div><div class="sinc-pista">${ticks.sort((x, y) => x - y).map((t) => `<span class="sinc-tick" style="left:${pct(t)}%">${esc(fmtAnio(t))}</span>`).join('')}</div></div>`;
  const vecinos = !alguien && S.lugar !== 'todo' ? lugaresOrden.slice(0, 4) : [];
  const opcionesLugar = [...lugaresOrden.map((x) => x.id), ...(porLugar.has(S.lugar) || S.lugar === 'todo' ? [] : [S.lugar])];
  vista.innerHTML = `<div class="sinc-cabecera">
      <span class="sinc-pregunta">¿Quién había en <select data-sinc="lugar" aria-label="Lugar">${opcionesLugar.map((id) => `<option value="${esc(id)}"${id === S.lugar ? ' selected' : ''}>${esc(BE.L[id]?.nombre || id)}</option>`).join('')}<option value="todo"${S.lugar === 'todo' ? ' selected' : ''}>todos los lugares</option></select>
      en la época de <select data-sinc="periodo" aria-label="Época">${eps.map((p) => `<option value="${esc(p.id)}"${p.id === ep.id ? ' selected' : ''}>${esc(p.nombre)} (${esc(p.fecha.texto || fechaCorta(p.fecha))})</option>`).join('')}</select>?</span>
      <span class="be-spacer"></span>
      <span class="sinc-nota">Las fechas en rayado son estimadas; «sin verificar» es un cálculo nuestro.</span>
      <button type="button" class="be-btn be-btn--sm" data-sinc="cerrar">Cerrar <span aria-hidden="true">×</span></button>
    </div>
    <div class="sinc-cuerpo"><div class="sinc-tabla" style="--etiq:${ETIQ}px" data-a="${a}" data-b="${b}">
      ${eje}${filas.join('')}
      ${vecinos.length || !filas.length ? `<div class="sinc-vacio">No sabemos de nadie en ${esc(BE.L[S.lugar]?.nombre || 'este lugar')} en esta época.${vecinos.length ? ` Sí hay datos en: ${vecinos.map((v) => `<button type="button" class="be-chip" data-sinc-lugar="${esc(v.id)}">${esc(BE.L[v.id].nombre)} · ${v.n}</button>`).join(' ')}` : ''}</div>` : ''}
      <div class="sinc-cursor" aria-hidden="true"></div>
    </div></div>`;
  cursorSincronia();
}
/** Mueve el cursor de la sincronía y resalta lo que corta (lo demás baja de opacidad). */
function cursorSincronia() {
  const tabla = $('#vista-sincronia .sinc-tabla');
  if (!tabla) return;
  const a = +tabla.dataset.a, b = +tabla.dataset.b;
  const dentro = E.t >= a && E.t <= b;
  const c = tabla.querySelector('.sinc-cursor');
  c.hidden = !dentro;
  c.style.left = `calc(var(--etiq) + (100% - var(--etiq)) * ${(E.t - a) / (b - a)})`;
  c.dataset.fecha = BE.fmtMes(E.t);
  tabla.querySelectorAll('[data-a]').forEach((el) => {
    if (el === tabla) return;
    const x0 = +el.dataset.a, x1 = +el.dataset.b;
    const corta = x0 === x1 ? Math.abs(E.t - x0) < (b - a) * 0.01 : E.t >= x0 && E.t < x1;
    el.classList.toggle('corta', dentro && corta);
    el.classList.toggle('fuera', dentro && !corta);
  });
}

// ---------------------------------------------------------------------------
// Arranque
// ---------------------------------------------------------------------------
BE.inicios.push(() => {
  const botones = $('#linea-botones');
  if (botones) {
    const b = document.createElement('button');
    b.type = 'button'; b.id = 'ahora-boton'; b.className = 'be-btn be-btn--icon be-btn--ghost linea-boton';
    b.setAttribute('aria-pressed', 'false');
    b.title = BE.t('now.button', 'Ahora mismo: quién está dónde en esta fecha');
    b.setAttribute('aria-label', b.title);
    b.innerHTML = ICONO_RELOJ;
    b.addEventListener('click', pulsarReloj);
    botones.prepend(b);
  }
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-ahora="cerrar"]')) { ponerAhora(false); return; }
    const lugares = e.target.closest('[data-ahora="lugares"]');
    if (lugares) { verLugares(lugares); return; }
    const abrir = e.target.closest('[data-sinc-abrir]');
    if (abrir) { alternar(true, { periodo: abrir.dataset.sincAbrir, lugar: abrir.dataset.sincLugar || null }); tomarFoco($('#vista-sincronia')); return; }
    const cerrar = e.target.closest('[data-sinc="cerrar"]');
    if (cerrar) { alternar(false); return; }
    const lug = e.target.closest('[data-sinc-lugar]');
    if (lug && lug.closest('#vista-sincronia')) { S.lugar = lug.dataset.sincLugar; pintarSincronia(); BE.guardarHash(); return; }
    // Un clic en el fondo de una fila de la sincronía mueve el cursor a esa fecha.
    const pista = e.target.closest('#vista-sincronia .sinc-pista');
    if (pista && !e.target.closest('[data-sel]')) {
      const tabla = pista.closest('.sinc-tabla');
      const r = pista.getBoundingClientRect();
      const f = (e.clientX - r.left) / r.width;
      BE.setT(+tabla.dataset.a + f * (+tabla.dataset.b - +tabla.dataset.a));
      BE.asegurarVisible(E.t, false);
    }
  });
  document.addEventListener('change', (e) => {
    const s = e.target.closest?.('#vista-sincronia select[data-sinc]');
    if (!s) return;
    if (s.dataset.sinc === 'lugar') S.lugar = s.value;
    if (s.dataset.sinc === 'periodo') { S.periodo = s.value; const tr = rangoEpoca(BE.D.periodos.find((p) => p.id === s.value)); if (E.t < tr[0] || E.t > tr[1]) { BE.setT(tr[0] + 0.5); BE.asegurarVisible(E.t, true); } }
    pintarSincronia(); BE.guardarHash();
  });
});
BE.pintores.push((c) => {
  // Something chosen, or the handle, opened the card again on a phone: it takes the place of the box.
  if (ahoraAbierta && !E.hojaPlegada && !tablaEnLaFicha() && matchMedia('(max-width: 760px)').matches) ponerAhora(false);
  if (ahoraAbierta && (c.cursor || c.panel || c.mapa)) pintarVistaAhora();
  if (S.abierta && (c.cursor || c.panel)) cursorSincronia();
});
BE.parametros.push(
  // «Ahora mismo» y la sincronía son vistas, como el grafo y la lectura: cada una tiene su entrada de historial.
  { nombre: 'ahora', historia: true, escribir: () => (ahoraAbierta ? '1' : null), leer: (v) => { if ((v === '1') !== ahoraAbierta) ponerAhora(v === '1'); } },
  { nombre: 'sinc', historia: true, escribir: () => (S.abierta ? `${S.lugar || ''}~${S.periodo || ''}` : null),
    leer: (v) => {
      if (!v) { if (S.abierta) alternar(false); return; }
      const [lugar, periodo] = v.split('~');
      if (lugar) S.lugar = lugar;
      if (periodo) S.periodo = periodo;
      alternar(true);
    } },
);

BE.cerrarAhora = () => ponerAhora(false);
BE.nowOpen = () => ahoraAbierta;
BE.sincronia = { alternar, abierta: () => S.abierta, pintar: pintarSincronia };
Object.assign(BE, { claveAhora, fichaAhora, cartasCercaHtml, fraseAhora, resumenAhora: resumen, filasAhora: filasResumen, distancia });
})();
