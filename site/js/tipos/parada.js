/* biblical-atlas · tipo «parada»: cada parada de un viaje de Pablo: su ficha y lo que implica. Dueño durante el reparto: app-tiempo. */
'use strict';
(() => {
const BE = window.BE;
const { E, esc, EXTERNO, fechaCorta, citas } = BE;

/** Añade una parada y su lugar a lo que implica una selección. Un área desconocida no tiene lugar: cuenta el de su parada
    vecina, donde el mapa la dibuja, así que el encuadre se queda allí y no salta a la época. */
function anadirParada(r, s) { r.claves.add(`parada:${s.key}`); r.lugares.add(s.lugar.area ? s.vecina?.lugar.id : s.lugar.id); r.lugares.delete(undefined); r.lugares.delete(null); }
/** Una parada de Pablo o, si no, de los viajes de otra persona. */
const buscaParada = (id) => BE.P.find((x) => x.key === id)
  || BE.D.viajes.filter((v) => BE.duenoViaje(v) !== 'pablo').flatMap((v) => BE.paradasDe(v)).find((x) => x.key === id);
BE.buscaParada = buscaParada;   // base.js: los vídeos del lugar de la parada
/** El momento de una parada: el medio de su estancia. El de un área desconocida cae dentro de la fecha del viaje: el
    origen, en la llegada a su vecina (aún abierto), y el destino, justo después de salir de ella. Su estancia puede
    quedar fuera de la fecha, pegada a la vecina, y el cursor no debe salir de la fecha del viaje. */
const momentoParada = (id) => {
  const s = buscaParada(id);
  if (!s.lugar.area || !s.vecina) {
    // Con un día en los datos, ese día, aunque la estancia siga: Pablo llega a Jerusalén en Pentecostés, el 6 de siván.
    const d = s.p.fecha?.detalle?.dia && BE.ventanaFecha(s.p.fecha), m = d && (d[0] + d[1]) / 2;
    return d && m >= s.a && m <= s.b ? m : (s.a + s.b) / 2;
  }
  const f = BE.tramo(s.viaje.fecha) || [-Infinity, Infinity];
  const llega = s.i < s.vecina.i;
  const t = llega ? s.vecina.a : Math.min((s.a + s.b) / 2, Math.max(f[1] - 1e-3, s.vecina.b + 1e-4));
  return Math.max(f[0], Math.min(f[1] - 1e-4, t));
};
/** Cuántas paradas con lugar tiene un viaje: las que numeran «parada 1 de N». Un área no cuenta. */
const paradasConLugar = (v) => (v.paradas || []).filter((p) => !p.unknown_area).length;

/** Una parada se corrige en el fichero de su viaje, que la busca por su número. */
const correccionParada = (s) => ({ tipo: 'parada', id: s.key, nombre: `${s.lugar.nombre}, parada ${s.p.orden} de «${s.viaje.nombre}»` });
/** El botón que lleva a la parada de antes o a la de después. */
const botonVecina = (s, despues) => BE.botonSel(`parada:${s.key}`, BE.t(despues ? 'Siguiente: {lugar}' : 'Anterior: {lugar}', { lugar: s.lugar.nombre }), esc(s.p.referencia));
/** Las paradas entre las que está esta en su viaje: { antes, despues }. Un destino en paralelo viene de la parada de la
    que sale, y de esa se va a todos sus destinos. La que no tiene sitio en la línea de tiempo se salta. */
function vecinasParada(s) {
  const ant = BE.anterioresParada(s.viaje), en = new Map(BE.paradasDe(s.viaje).map((x) => [x.p.orden, x]));
  const previa = (orden) => { let o = ant.get(orden); while (o != null && !en.has(o)) o = ant.get(o); return o ?? null; };
  return { antes: en.get(previa(s.p.orden)) || null, despues: [...ant.keys()].filter((o) => en.has(o) && previa(o) === s.p.orden).map((o) => en.get(o)) };
}

/** Rumbo de un área desconocida, en palabras: el que da la fuente (`direction`). */
const RUMBOS = { north: 'norte', northeast: 'nordeste', east: 'este', southeast: 'sudeste', south: 'sur', southwest: 'suroeste', west: 'oeste', northwest: 'noroeste' };
/** Qué hace en el mapa la línea de un viaje que viene de un área desconocida o va a ella: se desvanece hacia el rumbo de
    la fuente o hacia la zona conjeturada y, sin ninguno de los dos, se queda en la parada conocida. */
function lineaArea(a, llega) {
  if (a.rumbo) return BE.t('En el mapa, la línea del viaje se desvanece hacia ese lado, sin marcar un sitio.');
  if (a.zonas?.length) return BE.t('En el mapa, la línea del viaje se desvanece hacia la zona de abajo, que es una conjetura, sin marcar un sitio.');
  return llega ? BE.t('En el mapa, la línea del viaje empieza en la primera parada conocida.') : BE.t('En el mapa, la línea del viaje termina en la última parada conocida.');
}
/** Una región que la fuente sitúa en su zona y nadie discute (Judá, Perea) no tiene punto, pero se sabe dónde está. */
const REGION = new Set(['region', 'pais', 'provincia', 'reino', 'desierto', 'valle', 'llanura']);
const ZONA_SABIDA = ['seguro', 'favorecido_nivel_1', 'descartado_nivel_1'];
/** Qué duda deja el sitio de un lugar, en palabras, o vacío. Con punto propio que no es seguro, su ubicación es incierta;
    solo es desconocido el que no tiene punto propio, aunque haya sitios propuestos. */
function dudaSitio(l) {
  if (l.lat != null && l.lon != null) return l.precision === 'incierto' ? BE.t('ubicación incierta') : '';
  const cs = l.candidatos || [];
  if (cs.length && l.precision === 'zona' && REGION.has(l.tipo) && cs.every((c) => ZONA_SABIDA.includes(c.estado) && c.geometria?.tipo === 'zona')) return '';
  return BE.t('sitio desconocido');
}
/** Ficha de una parada que la fuente no sitúa: sus palabras, que no se sabe dónde es y la parada con lugar de al lado. */
function fichaArea(s) {
  const v = s.viaje, f = s.p.fecha || {}, a = s.lugar.area, k = s.vecina;
  const llega = k && s.i < k.i;
  return `${BE.migas(BE.nombreDueno(v, true), { texto: v.nombre, sel: `viaje:${v.id}` })}${E.sel ? BE.cerrarHtml() : ''}
    <section class="be-card"><div class="be-card__pad">
      <div class="be-card__eyebrow"><span class="icono-lugar icono-lugar--area" aria-hidden="true"></span>${llega ? 'Origen del viaje' : 'Destino del viaje'}</div>
      <h2 class="be-card__title">${esc(s.lugar.nombre)}</h2>
      <p class="be-card__body"><b>La fuente no dice dónde.</b> ${a.rumbo ? `Solo da el rumbo: el ${esc(RUMBOS[a.rumbo] || a.rumbo)}. ` : ''}${esc(lineaArea(a, llega))}</p>
      ${s.p.nota ? `<p class="be-card__body">${esc(s.p.nota)}</p>` : ''}
      <div class="fila-chips">${BE.chipsCitas(s.p.referencia)}<span class="be-chrono be-chrono--tnm">${esc(fechaCorta(f))}</span><span class="be-chrono be-chrono--approx">${BE.t('orden cierto, fecha aproximada')}</span></div>
      ${k ? `<div class="be-list">${botonVecina(k, llega)}</div>` : ''}
    </div><div class="be-card__foot">${BE.estadoHtml(s.p.estado)}<span class="be-spacer"></span>${citas(s.p.referencia)[0] ? `<a class="be-wol" href="${BE.urlCita(citas(s.p.referencia)[0])}" ${EXTERNO}>Leer en jw.org</a>` : ''}</div></section>
    ${a.zonas?.length ? `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">Dónde pudo estar: una conjetura</h3>
      ${a.zonas.map((z, i) => `<div class="zona-probable"><p class="be-card__body"><b>${esc(i ? `Otra ${BE.textoZona(z)}` : BE.textoZona(z).replace(/^z/, 'Z'))}.</b> ${esc(z.razon || '')}</p>
        <p class="be-muted">${esc(z.nota || '')} No es lo que dice el texto.</p>${BE.fuentesHtml(z.fuentes)}</div>`).join('')}</div></section>` : ''}
    ${BE.porQueHtml(s.p, '', correccionParada(s))}`;
}
function fichaParada(s, w) {
  if (s.lugar.area) return fichaArea(s);
  const v = s.viaje;
  // Un destino en paralelo no es la parada que sigue a la anterior: la ficha lo dice en vez de su número de orden.
  const paralelo = s.p.branches_from != null ? BE.frasesParalelos(v).find((f) => f.desde?.orden === s.p.branches_from) : null;
  const ordinal = paralelo ? `Destino en paralelo desde ${BE.L[paralelo.desde.lugar]?.nombre || paralelo.desde.lugar}` : `Parada ${s.p.orden} de ${paradasConLugar(v)}`;
  const enCamino = w && !w.parada && w.sig;
  const eyebrow = w ? (enCamino ? `${ordinal} · De camino a ${w.sig.lugar.nombre}` : `${ordinal} · Dónde está ${BE.nombreDueno(v)}`) : ordinal;
  const f = s.p.fecha || {}, duda = dudaSitio(s.lugar);
  // Solo quienes van en esta parada: un acompañante puede unirse o separarse a mitad del viaje.
  const comp = BE.acompanantes(v, s.p.orden).map((id) => BE.PERS[id]).filter(Boolean);
  const quien = BE.nombreDueno(v, true);
  // De camino, la siguiente puede ser la primera de otro viaje: entonces no está entre las vecinas de esta.
  const { antes, despues } = vecinasParada(s);
  if (enCamino && !despues.some((x) => x.key === w.sig.key)) despues.push(w.sig);
  return `${BE.migas(quien, { texto: v.nombre, sel: `viaje:${v.id}` })}${E.sel ? BE.cerrarHtml() : ''}
    <section class="be-card"><div class="be-card__pad">
      <div class="be-card__eyebrow"><span class="icono-lugar" aria-hidden="true"></span>${esc(eyebrow)}${duda ? ` <span class="insignia-incierta">${esc(duda)}</span>` : ''}</div>
      <h2 class="be-card__title"><button type="button" class="enlace-titulo" data-sel="lugar:${esc(s.lugar.id)}">${esc(s.lugar.nombre)}</button></h2>
      <div class="fila-chips"><span class="be-chrono be-chrono--tnm">${esc(s.narrativa ? fechaCorta(f) : (f.texto || fechaCorta(f)))}</span>${s.narrativa ? `<span class="be-chrono be-chrono--approx">${BE.t('orden cierto, fecha aproximada')}</span>` : ''}</div>
      ${paralelo ? `<p class="be-card__sub paralelos">${esc(paralelo.texto)}</p>` : ''}
      ${s.p.nota ? `<p class="be-card__body">${esc(s.p.nota)}</p>` : ''}
      <div class="fila-chips">${BE.pasajesHtml(s.p.referencia)}</div>
      ${antes || despues.length ? `<div class="be-list">${antes ? botonVecina(antes, false) : ''}${despues.map((x) => botonVecina(x, true)).join('')}</div>` : ''}
      ${s.lugar.resumen ? `<p class="be-card__body be-muted">${esc(s.lugar.resumen)}</p>` : ''}
      ${BE.nombresHtml(s.lugar)}
    </div><div class="be-card__foot">${BE.estadoHtml(s.p.estado)}<span class="be-spacer"></span>${citas(s.p.referencia)[0] ? `<a class="be-wol" href="${BE.urlCita(citas(s.p.referencia)[0])}" ${EXTERNO}>Leer en jw.org</a>` : ''}</div></section>
    ${comp.length ? `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">Con ${esc(BE.nombreDueno(v))} en esta parada</h3>
      <div class="companeros">${comp.map((p) => `<button type="button" class="companero" data-sel="persona:${esc(p.id)}"><span class="be-node be-node--persona be-node--sm">${esc(p.nombre[0])}</span><span><b>${esc(p.nombre)}</b><span class="be-row__meta">${esc(p.resumen)}</span></span></button>`).join('')}</div></div></section>` : ''}
    ${BE.porQueHtml(s.p, '', correccionParada(s))}
    ${BE.videosHtml(s.lugar.id)}
    ${!E.sel ? BE.cartasCercaHtml() : ''}`;
}

BE.tipo('parada', {
  existe: (id) => !!buscaParada(id),
  nombre: (id) => { const s = buscaParada(id); return `${s.lugar.nombre} (${s.p.referencia})`; },
  implicados(id, r) {
    const s = buscaParada(id);
    anadirParada(r, s); r.claves.add(`viaje:${s.viaje.id}`);
  },
  momento: momentoParada,
  momentoImplicado: momentoParada,
  ficha: (id) => fichaParada(buscaParada(id), null),
});

Object.assign(BE, { anadirParada, fichaParada, paradasConLugar, dudaSitio });
})();
