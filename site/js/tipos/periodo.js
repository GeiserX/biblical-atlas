/* biblical-atlas · tipo «periodo»: ficha, búsqueda y lo que implica seleccionar un periodo (era, imperio, emperador, rey,
   gobernador, sumo sacerdote). La ficha de una era o un imperio (F-09) da sus fechas, sus gobernantes en orden, las
   personas y los sucesos de ese tiempo, y abre la sincronía (A-12). Dueño durante el reparto: app-tiempo. */
'use strict';
(() => {
const BE = window.BE;
const { E, esc, fechaCorta, tramo } = BE;

const TIPOS = { emperador: 'Emperador', gobernador: 'Gobernador', potencia: 'Imperio', rey: 'Rey', era: 'Era', 'sumo-sacerdote': 'Sumo sacerdote' };
const solapa = (f, tr) => { const x = f && tramo(f); return !!x && x[1] > tr[0] && x[0] < tr[1]; };
/** Los sucesos de la historia de un periodo: los que nombra el dato y los que pasan en sus lugares mientras dura. */
function sucesosPropios(p) {
  const ids = new Set(p.sucesos || []), tr = BE.tramoPeriodo(p), a = BE.inicioPeriodo(p);
  if (!tr || !(p.lugares || []).length) return ids;
  for (const e of BE.D.eventos || []) {
    const m = BE.momentoEvento(e);
    if (m != null && m >= a && m < tr[1] && (e.lugares || []).some((x) => p.lugares.includes(x))) ids.add(e.id);
  }
  return ids;
}
function fichaPeriodo(id) {
  const p = BE.D.periodos.find((x) => x.id === id);
  const tipo = TIPOS[p.tipo] || p.tipo;
  const tr = BE.tramoPeriodo(p);   // una potencia con un extremo sin fecha llega hasta la vecina
  const amplio = p.tipo === 'era' || p.tipo === 'potencia';
  const secciones = [];
  if (amplio && tr) {
    // Desde que consta: de Asiria no sabemos cuándo empezó, y su tramo llega hasta la potencia vecina, siglos antes.
    const desde = BE.inicioPeriodo(p) ?? tr[0], suyo = [desde, tr[1]];
    const seccion = (titulo, n, cuerpo) => secciones.push(`<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">${titulo} <b class="cuenta">${n}</b></h3>
      ${cuerpo}</div></section>`);
    const reyes = BE.D.periodos.filter((x) => (x.tipo === 'rey' || x.tipo === 'emperador') && solapa(x.fecha, suyo)).sort((a, b) => tramo(a.fecha)[0] - tramo(b.fecha)[0]);
    // Los de una potencia son los que reinaron en sus lugares; los demás solo coinciden con ella en el tiempo.
    const propio = (x) => p.tipo === 'era' || (x.lugares || []).some((l) => (p.lugares || []).includes(l));
    // Los primeros a la vista y los demás detrás de «Ver los que faltan»: los 44 reyes de Israel y Judá tapaban el resto.
    const filas = (xs) => `<div class="be-list">${xs.map((x) => BE.botonSel(`periodo:${x.id}`, x.nombre, esc(x.fecha.texto || fechaCorta(x.fecha)))).join('')}</div>`;
    const lista = (xs, n) => (xs.length <= n + 2 ? filas(xs) : `${filas(xs.slice(0, n))}<details class="historial"><summary>${esc(BE.t('Ver los {n} que faltan', { n: xs.length - n }))}</summary>${filas(xs.slice(n))}</details>`);
    const suyos = reyes.filter(propio), otros = reyes.filter((x) => !propio(x));
    if (suyos.length) seccion(BE.t('Gobernantes en orden'), suyos.length, lista(suyos, 12));
    // Sus sucesos y, detrás de un botón que lleva a la línea, los que solo son de su tiempo. Si no tiene ninguno propio
    // (una era no tiene lugares), los primeros de su tiempo, y el título lo dice.
    const ids = sucesosPropios(p), porFecha = (BE.D.eventos || []).map((e) => ({ e, m: BE.momentoEvento(e) })).filter((x) => x.m != null).sort((a, b) => a.m - b.m);
    const propios = porFecha.filter((x) => ids.has(x.e.id)), deEseTiempo = porFecha.filter((x) => x.m >= desde && x.m < tr[1]);
    const vistos = (propios.length ? propios : deEseTiempo).slice(0, 12).map((x) => x.e), quedan = deEseTiempo.filter((x) => !vistos.includes(x.e)).length;
    if (vistos.length) seccion(BE.t(propios.length ? 'Sucesos' : 'Sucesos de este tiempo'), propios.length || deEseTiempo.length,
      `<div class="be-list">${vistos.map((e) => BE.botonSel(`evento:${e.id}`, e.titulo, esc(e.fecha?.texto || ''))).join('')}</div>
      ${quedan ? `<p><button type="button" class="enlace-texto" data-encuadrar="${desde}~${tr[1]}">${esc(BE.t('Ver en la línea los demás sucesos de este tiempo ({n})', { n: quedan }))}</button></p>` : ''}`);
    const personas = Object.values(BE.PERS).filter((x) => solapa(x.fecha, suyo) || BE.estancias(x.id).some((s) => s.b > desde && s.a < tr[1]))
      .sort((a, b) => (tramo(a.fecha)?.[0] ?? 1e9) - (tramo(b.fecha)?.[0] ?? 1e9));
    if (personas.length) seccion('Personas de este tiempo', personas.length,
      `<div class="fila-chips">${personas.slice(0, 40).map((x) => `<button type="button" class="be-chip" data-sel="persona:${esc(x.id)}"><span class="be-chip__dot" style="background:${BE.colorPersona(x.id)}"></span>${esc(x.nombre)}</button>`).join('')}</div>`);
    if (otros.length) seccion(BE.t('Reinaban en otros lugares en ese tiempo'), otros.length, lista(otros, 6));
  }
  // Para un rey o un gobernador, la sincronía se abre en el imperio que lo contiene.
  const contiene = (x) => { const tx = x.tipo === 'potencia' && tr && BE.tramoPeriodo(x); return !!tx && tx[1] > tr[0] && tx[0] < tr[0] + 0.5; };
  const epoca = amplio ? p : BE.D.periodos.filter(contiene).sort((a, b) => !!BE.tramoPeriodo(a).abierto - !!BE.tramoPeriodo(b).abierto)[0];
  const persona = p.persona && BE.PERS[p.persona];
  // La potencia de antes y la de después, por el orden en que acabaron.
  const potencias = p.tipo === 'potencia' ? BE.D.periodos.filter((x) => x.tipo === 'potencia').sort((a, b) => (tramo(a.fecha)?.[1] ?? 1e9) - (tramo(b.fecha)?.[1] ?? 1e9)) : [];
  const i = potencias.indexOf(p), vecina = (x, texto) => (x ? BE.botonSel(`periodo:${x.id}`, `${BE.t(texto)} ${x.nombre}`, esc(x.fecha?.texto || fechaCorta(x.fecha))) : '');
  return `${BE.migas()}${BE.cerrarHtml()}
    <section class="be-card"><div class="be-card__pad">
      <div class="be-card__eyebrow">${esc(tipo)}</div>
      <h2 class="be-card__title">${esc(p.nombre)}</h2>
      ${persona ? `<p class="be-card__sub"><button type="button" class="enlace-titulo" data-sel="persona:${esc(persona.id)}">${esc(persona.nombre)}</button></p>` : ''}
      ${p.resumen ? `<p class="be-card__body">${esc(p.resumen)}</p>` : ''}
      <div class="fila-chips">${(p.lugares || []).map((x) => BE.L[x] ? `<button type="button" class="be-chip" data-sel="lugar:${esc(x)}">${esc(BE.L[x].nombre)}</button>` : '').join('')}</div>
      <div class="fila-chips">
        ${tr ? `<button type="button" class="be-btn be-btn--sm" data-encuadrar="${tr[0]}~${tr[1]}">Ver este tramo en la línea</button>` : ''}
        ${epoca && BE.sincronia ? `<button type="button" class="be-btn be-btn--sm" data-sinc-abrir="${esc(epoca.id)}">${esc(BE.t('present.open', '¿Quién había en un lugar?'))}</button>` : ''}
      </div>
      ${potencias.length > 1 ? `<div class="be-list">${vecina(potencias[i - 1], 'Antes:')}${vecina(potencias[i + 1], 'Después:')}</div>` : ''}
    </div>${BE.pieHtml(BE.estadoHtml(p.estado))}</section>
    <section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">Cuándo</h3>${BE.fechasHtml(p, tr ? BE.inicioPeriodo(p) + 0.01 : null)}</div></section>
    ${secciones.join('')}
    ${BE.porQueHtml(p, BE.notaHtml(p.nota))}`;
}

const buscaPeriodo = (id) => BE.D.periodos.find((p) => p.id === id);
BE.tipo('periodo', {
  nodo: 'periodo',
  existe: (id) => (BE.D.periodos || []).some((p) => p.id === id),
  nombre: (id) => buscaPeriodo(id).nombre,
  // Sus lugares y lo que pasó en ellos mientras duró (be-64b.7): con Babilonia elegida, Nabucodonosor, Daniel llevado a
  // Babilonia o su caída se resaltan y la reproducción se para en ellos, en lugar de pasar siglos sin que se vea nada.
  implicados(id, r) {
    const p = buscaPeriodo(id);
    r.claves.add(`periodo:${id}`); (p.lugares || []).forEach((x) => r.lugares.add(x));
    // Los sucesos de su historia que no pasan en sus lugares los nombra el dato: la caída de Samaria es de Asiria.
    sucesosPropios(p).forEach((e) => r.claves.add(`evento:${e}`));
  },
  // Elegido desde fuera de la línea, salta al principio de lo que sabemos del periodo (BE.inicioPeriodo), nunca a su fin.
  // Si el cursor ya está dentro (Roma elegida en 49 e.c.), no se mueve, como con un lugar. No cuenta cuando lo implica
  // otra selección (un lugar no salta a su gobernador). Elegirlo no cambia la escala: para verlo entero está el botón
  // «Ver este tramo en la línea» de su ficha.
  momento: (id) => {
    const p = buscaPeriodo(id), a = BE.inicioPeriodo(p), tr = BE.tramoPeriodo(p);
    if (a == null) return null;
    return tr && E.t >= a && E.t < tr[1] ? null : a + 0.01;
  },
  ficha: fichaPeriodo,
  buscar(q, nq, puntuar) {
    const out = [];
    for (const p of BE.D.periodos || []) {
      const pp = puntuar([p.nombre, p.buscar, ...(p.otros_nombres || [])].filter(Boolean));
      // Quien busca «Babilonia» suele querer también la potencia: va justo debajo del lugar que fue su sede (be-64b.7).
      const sede = p.tipo === 'potencia' && BE.L[p.lugares?.[0]];
      const ps = sede && puntuar([sede.nombre]);
      if (ps) out.push({ grupo: 'Lugares', sel: { tipo: 'periodo', id: p.id }, titulo: p.nombre, meta: `potencia mundial con sede en ${sede.nombre}`, puntos: ps - 0.5 });
      else if (pp) out.push({ grupo: 'Periodos', sel: { tipo: 'periodo', id: p.id }, titulo: p.nombre, meta: `${TIPOS[p.tipo] || p.tipo} · ${p.fecha?.desde == null && p.fecha?.hasta != null ? BE.t('hasta {fecha}', { fecha: BE.fmtAnio(p.fecha.hasta) }) : p.fecha?.texto || ''}`, puntos: pp });
    }
    return out;
  },
});

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-encuadrar]');
  if (!b) return;
  const [a, z] = b.dataset.encuadrar.split('~').map(Number);
  BE.encuadrarTiempo(a, z);
});
})();
