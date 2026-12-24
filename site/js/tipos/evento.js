/* biblical-atlas · tipo «evento»: ficha, búsqueda y lo que implica seleccionar un suceso. Aquí viven también las tarjetas
   de fecha que comparten las fichas de sucesos y periodos: cronología TNM principal, fecha secular como nota (C-02, C-04),
   cálculo nuestro sin verificar y la marca de precisión (C-05). Dueño durante el reparto: app-tiempo. */
'use strict';
(() => {
const BE = window.BE;
const { E, esc, fechaCorta, tramo, norm, EXTERNO } = BE;

/** Marca de precisión de una fecha, con las mismas letras que la tabla de los libros: c., a., d. (C-05). */
function precision(f) {
  if (!f) return null;
  const tx = norm(f.texto || '');
  if (f.tipo === 'derivada') return { s: '?', t: BE.t('cálculo nuestro, sin verificar') };
  if (/^a\.\s|^antes de/.test(tx)) return { s: 'a.', t: BE.t('antes de esta fecha') };
  if (/^d\.\s|^despues de/.test(tx)) return { s: 'd.', t: BE.t('después de esta fecha') };
  if (f.tipo === 'narrativa') return { s: 'c.', t: BE.t('orden cierto, fecha aproximada') };
  if (f.aprox) return { s: 'c.', t: BE.t('fecha aproximada') };
  return { s: '', t: BE.t('fecha exacta según la fuente') };
}
// La «c.» va delante de un número. «c. 56 e.c.» ya la lleva, y con «principios de 56» no se lee.
const marcaPrecision = (f) => { const p = precision(f); return p?.s && (p.s === '?' || /^(\d|$)/.test(f.texto || '')) ? `<span class="prec" title="${esc(p.t)}" aria-label="${esc(p.t)}">${esc(p.s)}</span>` : ''; };
const MESES_NUESTROS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** El mes hebreo de una fecha con sus dos nombres si el de su época no es el de siempre («tisri (etanim)»), o null. */
function mesDe(f) {
  const mes = f?.detalle?.mes && BE.D.calendario?.meses?.find((m) => m.id === f.detalle.mes);
  if (!mes) return null;
  // Sebat, Adar y Veadar caen ya en el año siguiente al de su Nisán.
  const y = Number.isInteger(f.desde) ? f.desde - (mes.orden >= 11 ? 1 : 0) : null;
  const uno = mes.nombre.toLowerCase(), epoca = (y != null && BE.nombreMes ? BE.nombreMes(mes, y).nombre : mes.nombre).toLowerCase();
  // El nuestro: con el día, el que tocaba ese año por lunas medias, así que «hacia»; sin él, los dos en los que cae.
  let nuestro = String(mes.equivale || '');
  const M = f.detalle.dia && y != null && BE.anioHebreo?.(y).meses[mes.orden - 1];
  if (M) { const t = M.a + (f.detalle.dia - 0.5) * BE.DIA; nuestro = BE.t('hacia {mes}', { mes: MESES_NUESTROS[Math.floor((t - Math.floor(t)) * 12)] }); }
  return { uno, epoca, nombre: epoca === uno ? uno : `${uno} (${epoca})`, nuestro };
}
/** El texto de la fecha con el segundo nombre del mes detrás del primero: «día 16 de tisri (etanim)». Si ya dice los dos,
    en el orden que sea («abib (nisán)»), queda como está. */
function textoConMes(f) {
  const tx = f.texto || fechaCorta(f), m = mesDe(f);
  if (!m || m.nombre === m.uno || tx.toLowerCase().includes(m.epoca)) return tx;
  // Un mes que ya va entre paréntesis («segundo mes (iyar)») no abre otro dentro.
  return tx.includes(`(${m.uno})`) ? tx.replace(`(${m.uno})`, `(${m.uno} o ${m.epoca})`) : tx.replace(new RegExp(`\\b${m.uno}\\b`, 'i'), m.nombre);
}
/** «14 de nisán, abril», «14 y 15 de nisán», «mes de tisri (etanim), septiembre-octubre», «otoño», a partir de fecha.detalle. Lo que el texto
    de la fecha ya dice no se repite. */
function detalleTexto(f) {
  const d = f?.detalle;
  if (!d) return '';
  const m = mesDe(f);
  if (m) {
    const tx = (f.texto || '').toLowerCase();
    // Dos días o más seguidos: el éxodo va de la noche del 14 de nisán a la salida del 15.
    const dias = !d.hasta_dia ? `${d.dia} de ${m.nombre}` : d.hasta_dia === d.dia + 1 ? BE.t('date.twoDays', '{a} y {b} de {month}', { a: d.dia, b: d.hasta_dia, month: m.nombre }) : BE.t('date.dayRange', 'del {a} al {b} de {month}', { a: d.dia, b: d.hasta_dia, month: m.nombre });
    return [tx.includes(m.uno) ? '' : d.dia ? dias : `mes de ${m.nombre}`,
      m.nuestro && !m.nuestro.split('-').some((x) => tx.includes(x)) && !MESES_NUESTROS.some((x) => new RegExp(`\\b${x}\\b`).test(tx)) ? m.nuestro : ''].filter(Boolean).join(', ');
  }
  return d.estacion || '';
}
const temaDe = (f, enlaces) => { const e = (enlaces || []).find((x) => x.url === f.url); return e && e.titulo !== f.titulo ? `: ${esc(e.titulo)}` : ''; };
/** Las fuentes de una nota, una detrás de otra. Si la ficha enlaza la misma página y dice de qué trata, va en el enlace:
    «Primera parte» y «Segunda parte» no decían qué se encuentra en cada una. */
const fuentesCortas = (ids, enlaces) => (ids || []).map((id) => BE.D.fuentes[id]).filter(Boolean)
  .map((f) => `<a href="${esc(f.url)}" ${EXTERNO}><span class="be-tier be-tier--${f.nivel === 1 ? 1 : 2}" data-n="${f.nivel}"></span>${esc(f.titulo)}${temaDe(f, enlaces)}</a>${f.obra ? ` <span class="be-muted fuente-obra">${esc(f.obra)}</span>` : ''}`).join('');
/** Tarjetas de fecha de un suceso o un periodo. La TNM manda y mueve el cursor. La secular, si difiere más de un año, va
    en su tarjeta discontinua, como nota; si difiere un año o menos, en una línea. Nunca mueve el cursor sin avisar. */
function fechasHtml(o, momento) {
  const f = o.fecha;
  if (!f) return '';
  const tr = tramo(f);
  const det = detalleTexto(f);
  const pr = precision(f);
  const calc = f.tipo === 'derivada';
  const t = momento ?? (tr ? (tr[0] + tr[1]) / 2 : null);
  const tarjetas = [`<button type="button" class="fecha-tarjeta fecha-tnm${calc ? ' fecha-calculo' : ''}" ${t != null ? `data-ir-t="${t}"` : ''} title="${esc(BE.t('Llevar el cursor a esta fecha'))}">
      <span class="fecha-eyebrow">${BE.t(calc ? 'Cálculo nuestro · sin verificar' : 'Fecha según la fuente')}</span>
      <span class="fecha-grande${(f.texto || '').length > 16 ? ' fecha-grande--larga' : ''}">${marcaPrecision(f)}${esc(textoConMes(f))}</span>
      <span class="fecha-sub">${esc([det, pr?.t].filter(Boolean).join(' · '))}</span>
      ${calc && f.nota ? `<span class="fecha-nota">${esc(f.nota)}</span>` : ''}</button>`];
  const notas = [];
  const alts = BE.lineaEstado?.secular === false ? [] : (o.alternativas || []).filter((a) => a.fecha && tramo(a.fecha));
  for (const a of alts) {
    const ta = tramo(a.fecha);
    const dif = tr ? Math.round(ta[0] - tr[0]) : 0;
    const cuanto = dif ? `${Math.abs(dif)} ${Math.abs(dif) === 1 ? 'año' : 'años'} ${dif > 0 ? 'después' : 'antes'}` : '';
    if (Math.abs(dif) <= 1) {
      notas.push(`<p class="fecha-linea"><span class="be-chrono be-chrono--secular">secular: ${esc(a.fecha.texto || fechaCorta(a.fecha))}</span> ${esc(a.nota || '')}</p>`);
      continue;
    }
    tarjetas.push(`<button type="button" class="fecha-tarjeta fecha-secular" data-ir-secular="${(ta[0] + ta[1]) / 2}" title="Ver esta fecha en la línea (solo como nota)">
      <span class="fecha-eyebrow">Fecha secular · nota</span>
      <span class="fecha-grande${(a.fecha.texto || '').length > 16 ? ' fecha-grande--larga' : ''}">${esc(a.fecha.texto || fechaCorta(a.fecha))}</span>
      <span class="fecha-sub">${esc(cuanto)}</span>
      ${a.nota ? `<span class="fecha-nota">${esc(a.nota)}</span>` : ''}</button>`);
    if (a.fuentes?.length) notas.push(`<p class="fecha-linea fecha-fuentes">Fuente de la nota secular: ${fuentesCortas(a.fuentes, o.enlaces)}</p>`);
  }
  return `<div class="fechas${tarjetas.length > 1 ? ' fechas--dos' : ''}">${tarjetas.join('')}</div>${notas.join('')}
    ${alts.length ? '<p class="fecha-regla">Usamos la fecha de la cronología de la Traducción del Nuevo Mundo. La otra se enseña como nota y no mueve el cursor.</p>' : ''}`;
}

/** El plazo desde el suceso anterior del relato (orden_relato.elapsed), con su razón. Tres casos: la cifra es del texto,
    la cifra es un cálculo nuestro (estimated) o no hay cifra y la separación de la línea es una estimación. */
function plazoHtml(e) {
  const el = e.orden_relato?.elapsed;
  if (!el) return '';
  const cifra = ['days', 'months', 'years'].some((k) => typeof el[k] === 'number');
  const que = !cifra
    ? BE.t('event.gapUnknown', 'El texto no da cuánto tiempo pasa desde el suceso anterior; la separación en la línea es una estimación y solo enseña el orden.')
    : el.estimated
      ? BE.t('event.gapEstimated', 'El texto no da una cifra exacta desde el suceso anterior; el plazo de la línea es un cálculo nuestro.')
      : BE.t('event.gapStated', 'Plazo que da el texto.');
  return `<p class="fecha-linea plazo-relato">${que} ${esc(el.reason || '')}</p>`;
}

/** El nombre de cada persona de una fila; si dos se llaman igual, con lo que las distingue: «Jaazanías (hijo de Safán)». */
function nombresDistintos(ids) {
  const veces = new Map();
  for (const x of ids) veces.set(BE.PERS[x].nombre, (veces.get(BE.PERS[x].nombre) || 0) + 1);
  return (x) => {
    const n = BE.PERS[x].nombre, d = veces.get(n) > 1 ? BE.distinguishingLine?.({ tipo: 'persona', id: x }) : '';
    return d ? `${n} (${d.replace(/^(?:El|La|Hij[oa]|Padre|Madre|Espos[oa]|Herman[oa])\b/, (x) => x.toLowerCase())})` : n;
  };
}
/** Las cartas que cuenta este suceso: las que escribió alguien de él y que su título nombra («dicta la carta a los Romanos»). */
const cartasDelSuceso = (e) => (/carta/i.test(e.titulo) ? (BE.D.cartas || []).filter((c) => (e.personas || []).includes(c.escritor || 'pablo') && norm(e.titulo).includes(norm(c.libro))) : []);
function fichaEvento(id) {
  const e = BE.D.eventos.find((x) => x.id === id);
  const personas = (e.personas || []).filter((x) => BE.PERS[x]), lugares = (e.lugares || []).filter((x) => BE.L[x]);
  const nombre = nombresDistintos(personas), cartas = cartasDelSuceso(e), t = BE.momentoEvento(e);
  return `${BE.migas()}${BE.cerrarHtml()}
    <section class="be-card"><div class="be-card__pad">
      <div class="be-card__eyebrow">${BE.t('Suceso')}${BE.eventoEstimado(e) ? BE.t(' · fecha estimada') : ''}</div>
      <h2 class="be-card__title">${esc(e.titulo)}</h2>
      ${e.fecha || lugares.length ? `<div class="fila-chips">${e.fecha ? `<span class="be-chrono be-chrono--${e.fecha.tipo === 'derivada' ? 'approx' : 'tnm'}">${esc(fechaCorta(e.fecha))}</span>` : ''}${lugares.map((x) => `<button type="button" class="be-chip" data-sel="lugar:${esc(x)}">${esc(BE.L[x].nombre)}</button>`).join('')}</div>` : ''}
      ${(e.pasajes || []).length ? `<div class="fila-chips">${BE.pasajesHtml(e.pasajes.join('; '))}</div>` : ''}
      ${e.resumen ? `<p class="be-card__body">${esc(e.resumen)}</p>` : ''}
      ${personas.length ? `<div class="fila-chips">${personas.map((x) => `<button type="button" class="be-chip" data-sel="persona:${esc(x)}"><span class="be-chip__dot" style="background:${BE.colorPersona(x)}"></span>${esc(nombre(x))}</button>`).join('')}</div>` : ''}
      ${cartas.length ? `<div class="be-list">${cartas.map((c) => BE.botonSel(`carta:${c.id}`, BE.t('Abrir la carta: {libro}', { libro: c.libro }), esc(c.fecha?.texto || ''))).join('')}</div>` : ''}
    </div>${BE.pieHtml(BE.estadoHtml(e.estado))}</section>
    <section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">${BE.t('Cuándo')}</h3>${fechasHtml(e, t)}${plazoHtml(e)}${t != null ? `<p><button type="button" class="be-btn be-btn--sm" data-que-mas="${t}">${BE.t('Qué más pasaba entonces')}</button></p>` : ''}</div></section>
    ${BE.noSabemosHtml(e.no_afirmamos)}
    ${BE.porQueHtml(e, BE.notaHtml(e.nota))}`;
}

const buscaEvento = (id) => BE.D.eventos.find((e) => e.id === id);
/** Los nombres por los que se busca cada suceso: los suyos, los otros con que lo llama la gente y, en `when`, sus años.
    Se juntan una vez, y otra si llega el detalle o cambia el idioma. */
let searchIndex = null;
function searchableEvents() {
  const source = BE.D.eventos || [], language = BE.idioma?.current, detail = `${BE.chunks.loaded.length}|${BE.chunks.stamp}`;   // a card of its own also brings names
  if (searchIndex?.source !== source || searchIndex.language !== language || searchIndex.detail !== detail) {
    searchIndex = { source, language, detail, events: source.map((e) => ({ e, names: [e.titulo, e.buscar, ...(e.otros_nombres || []), ...(e._es || [])].filter(Boolean),
      when: () => [e.fecha, ...(e.alternativas || []).map((a) => a.fecha)].map((f) => f?.texto).filter(Boolean) })) };
  }
  return searchIndex.events;
}
BE.tipo('evento', {
  nodo: 'evento',
  existe: (id) => (BE.D.eventos || []).some((e) => e.id === id),
  nombre: (id) => buscaEvento(id).titulo,
  implicados(id, r) {
    const e = buscaEvento(id);
    r.claves.add(`evento:${id}`); (e.lugares || []).forEach((x) => r.lugares.add(x));
  },
  momento: (id) => BE.momentoEvento(buscaEvento(id)),
  momentoImplicado: (id) => BE.momentoEvento(buscaEvento(id)),
  ficha: fichaEvento,
  buscar(q, nq, puntuar) {
    const out = [];
    for (const { e, names, when } of searchableEvents()) {
      const pp = puntuar(names, when);
      if (pp) out.push({ grupo: 'Sucesos', sel: { tipo: 'evento', id: e.id }, titulo: e.titulo, meta: e.fecha?.texto || '', puntos: pp });
    }
    return out;
  },
});

// Las tarjetas de fecha llevan el cursor. La TNM es un [data-ir-t], que atiende tipos/lugar.js para todas las fichas; la
// secular, aquí, con un aviso de que es solo una nota.
document.addEventListener('click', (ev) => {
  // «Qué más pasaba entonces»: sin nada elegido, la ficha es «Ahora mismo», aquí en la fecha del suceso.
  const mas = ev.target.closest('[data-que-mas]');
  if (mas) {
    BE.historia.marcar();
    BE.limpiarSeleccion();
    BE.setT(+mas.dataset.queMas); BE.asegurarVisible(+mas.dataset.queMas, true);
    BE.E.panorama = BE.E.t;
    BE.pintarPanel(true);
    return;
  }
  const sec = ev.target.closest('[data-ir-secular]');
  if (sec) {
    const t = +sec.dataset.irSecular;
    BE.setT(t); BE.asegurarVisible(t, true);
    BE.avisar('Fecha secular, solo como nota: seguimos la cronología de la Traducción del Nuevo Mundo.');
  }
});

Object.assign(BE, { fechasHtml, marcaPrecision, precisionFecha: precision, detalleFecha: detalleTexto });
})();
