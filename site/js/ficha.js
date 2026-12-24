/* biblical-atlas · ayudas de ficha: citas, fuentes, estado, «por qué lo decimos», insignias de nivel, historial,
   «Proponer una corrección», «lo que el texto no dice», nombres, enlaces, vídeos y las piezas comunes (fila con botón,
   migas, cerrar). Las usan las fichas de todos los tipos. Dueño durante el reparto: app-mapa. */
'use strict';
(() => {
const BE = window.BE;
const { E, esc, citas, fmtDia, fmtAnio, EXTERNO, ES_FILE } = BE;

const REPO = 'https://github.com/GeiserX/biblical-atlas';
// La carpeta de data/ de cada tipo que tiene un fichero por ficha.
const CARPETA = { lugar: 'places', persona: 'people', viaje: 'journeys', carta: 'letters', evento: 'events', periodo: 'periods', hallazgo: 'finds', recorrido: 'tours' };
/** El fichero de data/ donde se corrige una ficha, o null. La parada está en el de su viaje; los libros, todos en uno, y
    un capítulo, en el de la cobertura de su libro. */
function ficheroDe(tipo, id) {
  if (!id) return null;
  if (CARPETA[tipo]) return `data/${CARPETA[tipo]}/${id}.yaml`;
  if (tipo === 'parada') return `data/${CARPETA.viaje}/${id.split('/')[0]}.yaml`;
  if (tipo === 'libro') return 'data/books.yaml';
  if (tipo === 'pasaje') { const p = BE.pasajeDeId(id); return p && `data/coverage/${p.libro.slug}.yaml`; }
  return null;
}

/** Filtro «solo nivel 1» (C-09). Lo guarda la dirección (mapa.js); aquí solo se lee. */
const soloNivel1 = () => !!BE.filtros?.nivel1;
const fuente = (id) => BE.D.fuentes[id];
/** Nivel de un hecho: 1 si alguna de sus fuentes es de nivel 1; 2 si todas son de nivel 2; null si no tiene. */
function nivelDe(ids) {
  const ns = (ids || []).map((id) => fuente(id)?.nivel).filter((n) => n != null);
  if (!ns.length) return null;
  return ns.includes(1) ? 1 : 2;
}

/** Marca pequeña del tipo de fuente, sin jerga: el nombre del nivel va en el texto emergente y para los lectores de pantalla. */
const NIVEL_TEXTO = { 1: 'La Biblia o una publicación que la explica', 2: 'Otra fuente que acompaña' };
function marcaNivel(n) {
  const k = n === 1 ? 1 : 2;
  return `<span class="marca-nivel marca-nivel--${k}" role="img" title="${NIVEL_TEXTO[k]}" aria-label="${NIVEL_TEXTO[k]}"></span>`;
}

function chipsCitas(ref) {
  return citas(ref).map((c) => `<a class="be-ref" href="${BE.urlCita(c)}" ${EXTERNO} title="${esc(BE.t('Leer {cita} en jw.org', { cita: c.texto }))}">${esc(c.texto)}</a>`).join('');
}
/** Los pasajes de una ficha: cuatro a la vista y, detrás de un botón, los demás en su sitio. Veinticinco seguidos dejaban
    la fecha y lo que cuenta la ficha fuera de la pantalla. */
const PASAJES_A_LA_VISTA = 4;
function pasajesHtml(ref) {
  const chips = BE.chipsCitas(ref).split(/(?=<a )/).filter(Boolean), resto = chips.slice(PASAJES_A_LA_VISTA);
  if (!resto.length) return chips.join('');
  return `${chips.slice(0, PASAJES_A_LA_VISTA).join('')}<button type="button" class="be-chip" data-mas-pasajes aria-expanded="false">${esc(BE.t('y {n} más', { n: resto.length }))}</button><span hidden>${resto.join('')}</span>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-mas-pasajes]');
  if (!b) return;
  const resto = [...b.nextElementSibling.children];
  b.nextElementSibling.remove();
  b.replaceWith(...resto);
  resto[0]?.focus();
});
/** Solo se marca lo que falta por comprobar: sin marca, el dato está comprobado con sus fuentes («Acerca de» lo dice). */
const estadoHtml = (estado) => (estado === 'verificado' ? '' : `<span class="estado estado--pendiente" title="${BE.t('Todavía nadie lo ha comprobado en la fuente.')}">${BE.t('Pendiente de verificar')}</span>`);
/** El pie de una ficha: la marca a un lado y el enlace o el botón al otro. Sin ninguno de los dos no hay pie. */
const pieHtml = (marca, resto = '') => (marca || resto ? `<div class="be-card__foot">${marca}${resto ? `<span class="be-spacer"></span>${resto}` : ''}</div>` : '');
/** Aviso de fuente sustituida por una publicación más reciente (C-10). La fecha de consulta se queda en los datos, no en la ficha. */
const avisoFuenteHtml = (f) => (f.nota === 'sustituida' ? '<span class="fuente-fecha"><b class="fuente-aviso">Sustituida por una publicación más reciente</b></span>' : '');
function fuentesHtml(ids) {
  let fs = (ids || []).map((id) => [id, fuente(id)]).filter(([, f]) => f);
  if (!fs.length) return `<p class="be-muted">${BE.t('Sin fuente todavía.')}</p>`;
  const ocultas = soloNivel1() ? fs.filter(([, f]) => f.nivel !== 1).length : 0;
  if (ocultas) fs = fs.filter(([, f]) => f.nivel === 1);
  return `<ul class="fuentes">${fs.map(([, f]) => `<li>
    ${marcaNivel(f.nivel)}
    <div><a href="${esc(f.url)}" ${EXTERNO}>${esc(f.titulo)}</a><span class="fuente-obra">${esc(f.obra)}${f.publicado ? ` · ${esc(f.publicado)}` : ''}</span>
    ${avisoFuenteHtml(f)}</div></li>`).join('')}</ul>${ocultas ? `<p class="be-muted oculto-n2">${ocultas} ${ocultas === 1 ? 'otra fuente oculta' : 'otras fuentes ocultas'} por el filtro «Solo fuentes principales».</p>` : ''}`;
}
/** Marca del tipo de fuente de un hecho (C-01). Al pulsarla se despliegan sus fuentes con enlace. */
function insigniaHtml(ids) {
  const n = nivelDe(ids);
  if (!n) return '';
  const fs = (ids || []).map(fuente).filter(Boolean);
  return `<details class="insignia insignia--${n}"><summary title="${NIVEL_TEXTO[n]}. Pulsa para ver las fuentes." aria-label="Fuentes de este dato: ${NIVEL_TEXTO[n]}">${marcaNivel(n)}</summary><span class="insignia-pop">${fs.map((f) => `<a href="${esc(f.url)}" ${EXTERNO}>${marcaNivel(f.nivel)} ${esc(f.titulo)}</a>`).join('')}</span></details>`;
}
/** Historial plegado de un hecho (P-06): cada cambio con su fecha y su fuente. */
function historialHtml(obj) {
  const hs = obj?.historial || [];
  if (!hs.length) return '';
  return `<details class="historial"><summary>${BE.t('Historial')} <b class="cuenta">${hs.length}</b></summary><ol>${[...hs].sort((a, b) => String(b.fecha).localeCompare(String(a.fecha))).map((h) => {
    const f = fuente(h.fuente);
    return `<li><span class="fuente-fecha">${esc(fmtDia(h.fecha))}</span> ${esc(h.cambio)}${f ? ` <a href="${esc(f.url)}" ${EXTERNO}>${esc(f.titulo)}</a>` : ''}</li>`;
  }).join('')}</ol></details>`;
}
/** «Proponer una corrección» (P-02): una incidencia de GitHub con el fichero y una plantilla ya escritos. */
function proponerHtml(tipo, id, nombre) {
  const fichero = ficheroDe(tipo, id);
  if (!fichero) return '';
  const titulo = `Corrección: ${nombre || id} (${tipo})`;
  const cuerpo = `Fichero: \`${fichero}\`\nDato: ${nombre || id}\nVista: ${location.href.split('?')[0].replace(/#.*$/, '')}#sel=${tipo}:${id}\n\n**Qué dato está mal**\n\n\n**Qué debería decir**\n\n\n**Fuente que lo sostiene** (enlace y párrafo)\n\n`;
  const url = `${REPO}/issues/new?title=${encodeURIComponent(titulo)}&body=${encodeURIComponent(cuerpo)}&labels=${encodeURIComponent('corrección')}`;
  return `<a class="be-wol proponer" href="${esc(url)}" ${EXTERNO} title="${esc(BE.t('Abre una incidencia en GitHub con el fichero {fichero}', { fichero }))}">${BE.t('Proponer una corrección')}</a><p class="be-card__sub be-muted">${BE.t('Se abre GitHub; hace falta una cuenta gratuita.')}</p>`;
}
/** Solo «Proponer una corrección», para una ficha sin «Por qué lo decimos»: la de un capítulo. */
const correccionHtml = (tipo, id, nombre) => `<section class="be-card ficha-sec"><div class="be-card__pad">${proponerHtml(tipo, id, nombre)}</div></section>`;
/** Algo que no llegó y el botón que lo vuelve a pedir. Quien lo pide pone su función en BE.reintentos[que],
    y crea el objeto si es el primero: ningún módulo depende de que este se lea antes. */
const falloHtml = (texto, que) => `<p class="be-muted" role="status">${esc(texto)} <button type="button" class="enlace-texto" data-reintentar="${esc(que)}">${BE.t('Volver a intentarlo')}</button></p>`;
Object.assign(BE.reintentos ||= {}, { textos() { BE.chunks.load().catch(() => {}); BE.pintarPanel(); }, 'videos-lugar'() { BE.otraVezVideos(); BE.pintarPanel(true); } });
document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-reintentar]'); if (b) BE.reintentos[b.dataset.reintentar]?.(); });
/** La lista de vídeos que no llegó: una sección que lo dice, en vez de ninguna. */
const videosFallidosHtml = (que) => `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">${BE.t('Vídeos de jw.org')}</h3>${falloHtml(BE.t('No se pudo cargar la lista de vídeos.'), que)}</div></section>`;
/** Por qué lo decimos: la razón, las fuentes, el historial y «Proponer una corrección». `correccion` ({ tipo, id, nombre })
    dice qué se corrige cuando `obj` no lleva su id: una parada, por ejemplo. */
function porQueHtml(obj, extra = '', correccion = null) {
  // La razón y los títulos de las fuentes llegan con el detalle (js/data-chunks.js); el núcleo solo trae sus ids. «Ahora
  // mismo» se pinta antes: aquí no salían más que puntos vacíos, y si el detalle no llegaba nadie lo decía.
  if (obj.razon == null && !BE.chunks.loaded.length && !(obj.fuentes || []).some((id) => fuente(id)?.titulo)) {
    return `<section class="be-card ficha-sec por-que"><div class="be-card__pad"><h3 class="be-card__eyebrow">${BE.t('Por qué lo decimos')}</h3>
    ${BE.chunks.failed ? falloHtml(BE.t('No se pudieron cargar los textos.'), 'textos') : `<p class="be-muted" role="status">${BE.t('Cargando los textos…')}</p>`}</div></section>`;
  }
  // Si no se dice, el tipo y el nombre salen de la selección cuando la ficha es la del objeto seleccionado.
  const c = correccion || (E.sel && obj?.id && E.sel.id === obj.id ? { tipo: E.sel.tipo, id: obj.id, nombre: BE.nombreSel(E.sel) } : null);
  const propuesta = c ? proponerHtml(c.tipo, c.id, c.nombre) : '';
  return `<section class="be-card ficha-sec por-que"><div class="be-card__pad">
    <h3 class="be-card__eyebrow">${BE.t('Por qué lo decimos')}</h3>
    ${obj.razon ? `<p class="razon">${esc(obj.razon)}</p>` : ''}${extra}
    ${fuentesHtml(obj.fuentes)}
    ${historialHtml(obj)}
    ${propuesta ? `<div class="fila-proponer">${propuesta}</div>` : ''}
  </div></section>`;
}
/** La `nota` de un hecho (cómo se repartió una fecha sin año, qué no dice el relato del lugar): va con el «por qué». */
const notaHtml = (nota) => (nota ? `<p class="razon nota-hecho"><b>${BE.t('Nota:')}</b> ${esc(nota)}</p>` : '');
/** «Lo que el texto no dice» (C-11): frases de no_afirmamos más las que deduce cada ficha. */
function noSabemosHtml(frases) {
  const xs = (frases || []).filter(Boolean);
  if (!xs.length) return '';
  return `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">${BE.t('Lo que el texto no dice')}</h3>
    <ul class="no-sabemos">${xs.map((x) => `<li class="be-note be-note--uncertain">${esc(x)}</li>`).join('')}</ul></div></section>`;
}
function enlacesHtml(enlaces) {
  if (!enlaces?.length) return '';
  // «Hechos 18 (TNM)» se lee «Hechos 18»: la sigla es jerga para quien lee y pasa al texto emergente. En inglés, «(NWT)».
  return `<div class="enlaces">${enlaces.map((e) => {
    const tnm = / \((TNM|NWT)\)$/.test(e.titulo);
    return `<a class="be-wol" href="${esc(e.url)}" ${EXTERNO}${tnm ? ` title="${esc(BE.t('Traducción del Nuevo Mundo, en jw.org'))}"` : ''}>${esc(tnm ? e.titulo.replace(/ \((TNM|NWT)\)$/, '') : e.titulo)}</a>`;
  }).join('')}</div>`;
}
/** Vídeos de jw.org que nombran un lugar (BE.VIDEOS, de videos.json) o una persona (V, de videos-personas.json).
    Con V === null desde file:// la ficha de lugar lo explica; la de persona pasa `callar` y no enseña nada. */
function videosHtml(id, V = BE.VIDEOS, callar = false) {
  if (V === undefined) return `<template data-place-videos="${esc(id)}"></template>`;   // la lista está por llegar: base.js llena el hueco
  if (V === false) return videosFallidosHtml('videos-lugar');
  if (V === null) {
    return ES_FILE && !callar ? `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">Vídeos de jw.org</h3><p class="be-muted">La lista de vídeos se ve al abrir el sitio con un servidor local (ver README).</p></div></section>` : '';
  }
  const vs = [...(V?.[id] || [])].filter((v) => v && v.url && v.titulo).sort((a, b) => (b.menciones || 0) - (a.menciones || 0));
  if (!vs.length) return '';
  const max = 6;
  return `<section class="be-card ficha-sec"><div class="be-card__pad">
    <h3 class="be-card__eyebrow">${BE.t('Vídeos de jw.org')} <b class="cuenta">${vs.length}</b></h3>
    <ul class="videos">${vs.slice(0, max).map((v) => `<li><a href="${esc(v.url)}" ${EXTERNO}>${esc(v.titulo)}</a><span class="be-row__meta">${v.publicado ? esc(fmtDia(v.publicado)) : ''}${v.menciones ? ` · lo nombra ${v.menciones} ${v.menciones === 1 ? 'vez' : 'veces'}` : ''}</span></li>`).join('')}</ul>
    ${vs.length > max ? `<p class="be-muted">Y ${vs.length - max} más en jw.org.</p>` : ''}
  </div></section>`;
}
/** La nota que sigue a «Nombre: » va en minúscula, salvo que empiece por una cita («Is 22:9»), por «Perspicacia» o por
    un nombre propio de los datos de una sola palabra y cuatro letras o más («Herodes», «Bet-Semes»; «No» y «Sin» son
    también palabras corrientes). */
let propios = null;
function notaTrasNombre(nota) {
  const s = nota ? String(nota).replace(/\.\s*$/, '') : '';
  if (!s) return '';
  if (!propios) {
    propios = new Set();
    for (const o of [...Object.values(BE.L || {}), ...Object.values(BE.PERS || {})]) {
      for (const n of [o.nombre, ...(o.nombres || []).map((x) => x.nombre)]) if (n && n.length >= 4 && !/\s/.test(n)) propios.add(n);
    }
  }
  const palabra = s.split(/[\s,:;.]/)[0];
  const mantener = /^\d?[A-ZÁÉÍÓÚ][a-záéíóúñ]{0,3} \d/.test(s) || palabra === 'Perspicacia' || propios.has(palabra)
    || !/^[A-ZÁÉÍÓÚÑ][a-záéíóúñü]/.test(s);
  return mantener ? s : s.charAt(0).toLowerCase() + s.slice(1);
}
/** Los otros nombres, en una línea bajo el resumen: «Otros nombres: Salem, Jebús, Sion y 4 más», que se abre con la época
    y la nota de cada uno. Uno solo va entero. */
function nombresHtml(obj) {
  const otros = (obj.nombres || []).filter((n) => n.nombre !== obj.nombre);
  if (!otros.length) return '';
  const lista = listaNombres(otros);
  if (otros.length === 1) return lista;
  const vistos = otros.slice(0, otros.length > 4 ? 3 : 4).map((n) => n.nombre), mas = otros.length - vistos.length;
  const texto = mas ? BE.t('Otros nombres: {nombres} y {n} más', { nombres: vistos.join(', '), n: mas }) : BE.t('Otros nombres: {nombres}', { nombres: vistos.join(', ') });
  return `<details class="historial otros-nombres"><summary>${esc(texto)}</summary>${lista}</details>`;
}
function listaNombres(otros) {
  return `<ul class="nombres">${otros.map((n) => {
    const fechas = n.desde != null || n.hasta != null ? ` (${n.desde != null ? fmtAnio(n.desde) : '…'} - ${n.hasta != null ? fmtAnio(n.hasta) : '…'})` : '';
    const nota = notaTrasNombre(n.nota);
    return `<li><b>${esc(n.nombre)}</b>${fechas}${nota ? `<span class="be-muted">: ${esc(nota)}</span>` : ''}</li>`;
  }).join('')}</ul>`;
}
const botonSel = (sel, titulo, meta = '') => `<button type="button" class="be-row fila-boton" data-sel="${esc(sel)}"><span><span class="be-row__title">${esc(titulo)}</span>${meta ? `<span class="be-row__meta">${meta}</span>` : ''}</span><span class="be-row__end" aria-hidden="true">›</span></button>`;
/** La ruta de una ficha. Un paso es un texto o, si lleva a otra ficha, { texto, sel }. Solo se escribe si alguno lleva a
    otra ficha (la parada, a su viaje) y en «Ahora mismo», donde la fecha es el título: en las demás repetiría el nombre
    de debajo. La fila se queda, vacía, porque «Cerrar ficha» y el lápiz se colocan a su altura. */
const migas = (...xs) => (xs.some((x) => x.sel) || xs[0] === 'Ahora mismo'
  ? `<nav class="be-crumbs" aria-label="${esc(BE.t('Ruta'))}">${xs.map((x) => (x.sel ? `<button type="button" class="enlace-texto" data-sel="${esc(x.sel)}">${esc(x.texto)}</button>` : `<span>${esc(x)}</span>`)).join('<span class="be-sep" aria-hidden="true">›</span>')}</nav>`
  : '<div class="be-crumbs"></div>');
/** «Cerrar ficha» y, a su lado, el lápiz de la nota privada de lo seleccionado (notes.js). */
const cerrarHtml = () => {
  const cerrar = `<button type="button" class="be-btn be-btn--sm cerrar-ficha" data-accion="cerrar">${BE.t('Cerrar ficha')} <span aria-hidden="true">×</span></button>`;
  const lapiz = BE.notes?.pencilForSel(E.sel) || '';
  return lapiz ? `<div class="card-tools">${lapiz}${cerrar}</div>` : cerrar;
};

Object.assign(BE, {
  chipsCitas, pasajesHtml, estadoHtml, pieHtml, fuentesHtml, porQueHtml, correccionHtml, falloHtml, videosFallidosHtml, ficheroDe, notaHtml, enlacesHtml, videosHtml, nombresHtml, notaTrasNombre, botonSel, migas, cerrarHtml,
  insigniaHtml, historialHtml, proponerHtml, noSabemosHtml, nivelDe, soloNivel1, marcaNivel,
});
})();
