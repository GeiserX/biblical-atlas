/* biblical-atlas · tipo «viaje»: ficha, búsqueda y lo que implica seleccionar un viaje. Dueño durante el reparto: app-tiempo. */
'use strict';
(() => {
const BE = window.BE;
const { E, esc, fechaCorta } = BE;

/** Paradas de un viaje: las de Pablo salen de BE.P; las de otra persona, de sus estancias. */
function paradasDe(v) {
  const quien = BE.duenoViaje(v);
  return (quien === 'pablo' ? BE.P : BE.estancias(quien)).filter((s) => s.viaje === v);
}
/** Filas de la ficha: todas las paradas del viaje en su orden. Cada una abre su parada, también la de un lugar sin
    punto (Mahanaim, Sodoma), que es una estancia como las demás, y la de un área que la fuente no sitúa. Si una parada
    no está entre las estancias de la persona (cae después de su muerte), lo que falta es su sitio en la línea de
    tiempo: abre su lugar y la fila lo dice. */
function filasParadas(v, ps) {
  const conPunto = new Map(ps.map((s) => [s.p, s]));
  return [...(v.paradas || [])].sort((a, b) => a.orden - b.orden).map((p, i) => {
    const s = conPunto.get(p);
    // Un destino en paralelo lo dice en su fila: no es la etapa que sigue a la de encima.
    const desde = p.branches_from != null ? BE.L[(v.paradas || []).find((x) => x.orden === p.branches_from)?.lugar]?.nombre : null;
    const antes = `${p.pass_by ? `${esc(BE.t('stop.passByType', 'De paso'))} · ` : ''}${desde ? `en paralelo desde ${esc(desde)} · ` : ''}`;
    if (s?.lugar.area) return BE.botonSel(`parada:${s.key}`, `${s.vecina && s.i < s.vecina.i ? 'Origen' : 'Destino'}: ${s.lugar.nombre}`, `${esc(s.p.referencia)} · la fuente no dice dónde`);
    const duda = BE.L[p.lugar] ? BE.dudaSitio(BE.L[p.lugar]) : '';
    // Una parada sin fecha propia dice el tramo en que cae; «fecha aproximada» sin ninguna fecha al lado no decía nada.
    const f = p.fecha, fecha = f ? (s?.narrativa ? fechaCorta(f) : f.texto || fechaCorta(f)) : '';
    if (s) return BE.botonSel(`parada:${s.key}`, `${p.orden}. ${s.lugar.nombre}`, `${antes}${esc(s.p.referencia)}${duda ? ` · ${esc(duda)}` : ''}${fecha ? ` · ${esc(fecha)}` : ''}`);
    const l = BE.L[p.lugar];
    return l ? BE.botonSel(`lugar:${l.id}`, `${p.orden}. ${l.nombre}`, `${antes}${esc(p.referencia || '')}${duda ? ` · ${esc(duda)}` : ''} · fuera de la línea de tiempo`) : '';
  });
}
/** Dónde va un acompañante que no hace todo el viaje: «de Listra a Berea y en Corinto». Vacío si va en todo. */
function tramosDe(v, id) {
  const lugar = (n) => { const p = (v.paradas || []).find((x) => x.orden === n); return BE.L[p?.lugar]?.nombre || p?.unknown_area?.words || `la parada ${n}`; };
  return (v.tramos_companeros || []).filter((c) => c.persona === id)
    .map((c) => (c.desde === c.hasta ? `en ${lugar(c.desde)}` : `de ${lugar(c.desde)} a ${lugar(c.hasta)}`)).join(' y ');
}
function fichaViaje(id) {
  const v = BE.D.viajes.find((x) => x.id === id);
  const ps = paradasDe(v);
  const filas = filasParadas(v, ps);
  const comp = BE.acompanantes(v).map((x) => BE.PERS[x]).filter(Boolean);
  const tramo = (p) => { const t = tramosDe(v, p.id); return t ? ` <span class="be-muted">(${esc(t)})</span>` : ''; };
  return `${BE.migas()}${BE.cerrarHtml()}
    <section class="be-card"><div class="be-card__pad">
      <div class="be-card__eyebrow">${BE.esGrupo(BE.duenoViaje(v)) ? `Viaje ${esc(/^el /.test(v.grupo) ? `del ${v.grupo.slice(3)}` : `de ${v.grupo}`)}` : 'Viaje'} · ${BE.paradasConLugar(v)} paradas</div>
      <h2 class="be-card__title">${esc(v.nombre)}</h2>
      ${v.resumen ? `<p class="be-card__body">${esc(v.resumen)}</p>` : ''}
      ${BE.frasesParalelos(v).map((f) => `<p class="be-card__sub paralelos">${esc(f.texto)}</p>`).join('')}
      ${comp.length ? `<p class="be-card__sub">Con ${comp.map((p) => `<button type="button" class="enlace-titulo" data-sel="persona:${esc(p.id)}">${esc(p.nombre)}</button>${tramo(p)}`).join(', ')}</p>` : ''}
      <div class="fila-chips">${BE.chipsCitas(v.referencia)}<span class="be-chrono be-chrono--tnm">${esc(v.fecha?.texto || fechaCorta(v.fecha))}</span></div>
    </div>${BE.pieHtml(BE.estadoHtml(v.estado))}</section>
    <section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">Paradas</h3>
      <ol class="be-list paradas">${filas.map((f) => `<li>${f}</li>`).join('')}</ol></div></section>
    ${BE.porQueHtml({ ...v, razon: v.razon || 'La referencia del viaje enlaza el relato; cada parada lleva su propia fuente.' }, '', { tipo: 'viaje', id: v.id, nombre: v.nombre })}`;
}

const buscaViaje = (id) => BE.D.viajes.find((v) => v.id === id);
BE.tipo('viaje', {
  nodo: 'persona',
  existe: (id) => BE.D.viajes.some((v) => v.id === id),
  nombre: (id) => buscaViaje(id).nombre,
  implicados(id, r) {
    r.claves.add(`viaje:${id}`);
    paradasDe(buscaViaje(id)).forEach((s) => BE.anadirParada(r, s));
  },
  ficha: fichaViaje,
  buscar(q, nq, puntuar) {
    const out = [];
    for (const v of BE.D.viajes) {
      const pp = puntuar([v.nombre, ...(v.otros_nombres || [])], () => [BE.nombreDueno(v, true)]);
      if (pp) out.push({ grupo: 'Viajes', sel: { tipo: 'viaje', id: v.id }, titulo: v.nombre, meta: `${v.referencia} · ${fechaCorta(v.fecha)}`, puntos: pp });
    }
    return out;
  },
});
/** Lo que lleva la barra de lo que sigues (js/follow.js): las paradas del viaje de la ficha abierta, en su orden, o las de `id`,
    el viaje del que se abrió una ficha. Un área que la fuente no sitúa va en su sitio, sin número. */
BE.followedJourney = (id = E.sel.id.split('/')[0]) => {
  const v = buscaViaje(id);
  if (!v) return null;
  const ps = paradasDe(v).sort((a, b) => a.p.orden - b.p.orden);
  return { kind: 'journey', id, sel: { tipo: 'viaje', id }, name: v.nombre, total: BE.paradasConLugar(v), people: [BE.duenoViaje(v), ...BE.acompanantes(v)],
    at: E.sel?.tipo === 'parada' ? ps.findIndex((s) => s.key === E.sel.id) : -1,
    items: ps.map((s) => ({ n: s.lugar.area ? null : s.p.orden, passBy: !!s.p.pass_by, label: s.vecina && s.i < s.vecina.i ? BE.t('Origen') : BE.t('Destino'), name: s.lugar.nombre, meta: s.p.referencia || '', t: BE.momentoDe({ tipo: 'parada', id: s.key }) })),
    go(k) { BE.seleccionar({ tipo: 'parada', id: ps[k].key }); } };
};
BE.paradasDe = paradasDe;
})();
