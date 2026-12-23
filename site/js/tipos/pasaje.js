/* biblical-atlas · tipo «pasaje»: un capítulo de la Biblia («pasaje:hch-16»): ficha, búsqueda («Hch 16»), lo que cuenta
   en el mapa y la línea, «aparece en» (todo lo que cita el capítulo) y los vídeos de jw.org que lo citan.
   Dueño durante el reparto: app-estudio. */
'use strict';
(() => {
const BE = window.BE;
const { esc, EXTERNO, fechaCorta, norm, citas, libro, implicados, ES_FILE } = BE;

// The first abbreviation wins, even when an earlier book has the same slug.
let bookIndex;
function bookForKey(key) {
  if (!bookIndex || bookIndex.books !== BE.LIBROS) {
    const byKey = new Map();
    for (const book of BE.LIBROS || []) {
      const abbreviation = norm(book.abr);
      if (!byKey.has(abbreviation)) byKey.set(abbreviation, book);
    }
    for (const book of BE.LIBROS || []) if (!byKey.has(book.slug)) byKey.set(book.slug, book);
    bookIndex = { books: BE.LIBROS, byKey };
  }
  return bookIndex.byKey.get(key);
}

/** «hch-16» (abreviatura, como en v0) o «hechos-16» (slug, como las fuentes implícitas) → { libro, cap }. */
function pasajeDeId(id) {
  const m = String(id).match(/^([a-z0-9-]+?)-(\d+)$/);
  if (!m) return null;
  const lib = bookForKey(m[1]);
  const cap = +m[2];
  if (!lib || cap < 1 || (lib.capitulos && cap > lib.capitulos)) return null;
  return { libro: lib, cap };
}
const idPasaje = (lib, cap) => `${norm(lib.abr)}-${cap}`;
function citaCubre(cs, lib, cap) { return cs.some((c) => c.libro.num === lib.num && cap >= c.cap && cap <= c.capFin); }

// ---------------------------------------------------------------------------
// Citas dentro de un texto libre («Perspicacia … (Hch 18:12-17); 2Ti 1:5») y fuentes que son capítulos
// ---------------------------------------------------------------------------
let RE_CITA = null, RE_LIBROS = null;
function reCita() {
  if (RE_CITA && RE_LIBROS === BE.LIBROS) return RE_CITA;
  RE_LIBROS = BE.LIBROS;
  const formas = new Set();
  for (const l of BE.LIBROS || []) for (const f of [l.abr, l.nombre, ...(l.formas || [])]) formas.add(String(f).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const alt = [...formas].sort((a, b) => b.length - a.length).join('|');
  RE_CITA = new RegExp(`(?:^|[^\\p{L}\\d])((?:[123]\\s?)?(?:${alt}))\\.?\\s+(\\d{1,3})(?::(\\d{1,3}))?(?:\\s*[-–]\\s*(\\d{1,3})(?::(\\d{1,3}))?)?((?:\\s*;\\s*\\d{1,3}:\\d{1,3}(?:\\s*[-–]\\s*\\d{1,3})?)*)`, 'giu');
  return RE_CITA;
}
/** Todas las citas de un texto, con su libro. Sigue «Hch 17:14; 18:5» como dos capítulos del mismo libro. */
function citasEnTexto(s) {
  const out = [];
  if (!s) return out;
  const re = reCita();
  re.lastIndex = 0;
  let m;
  while ((m = re.exec(String(s)))) {
    const lib = libro(m[1]);
    if (!lib) continue;
    const cap = +m[2];
    let capFin = cap;
    if (m[5]) capFin = +m[4]; else if (!m[3] && m[4]) capFin = +m[4];
    out.push({ libro: lib, cap, capFin, texto: m[0].replace(/^[^\p{L}\d]/u, '').trim() });
    for (const x of (m[6] || '').matchAll(/(\d{1,3}):\d/g)) out.push({ libro: lib, cap: +x[1], capFin: +x[1] });
  }
  return out;
}
/** Una fuente que es un capítulo (hch-16, mateo-26 o su URL de wol.jw.org o de jw.org) → { libro, cap }.
    En jw.org el libro va por su nombre sin tildes ni mayúsculas y con guiones («G%C3%A9nesis», «el-cantar-de-los-cantares»). */
function capituloDeFuente(id) {
  const p = BE.pasajeDeId(id);
  if (p) return p;
  const url = String(BE.D.fuentes?.[id]?.url || '');
  const m = url.match(/\/wol\/b\/r4\/lp-s\/nwt(?:sty)?\/(\d+)\/(\d+)/);
  const j = !m && url.match(/^https:\/\/www\.jw\.org\/es\/biblioteca\/biblia\/(?:biblia-estudio|nwt)\/libros\/([^/?#]+)\/(\d+)\/?(?:[?#]|$)/);
  if (!m && !j) return null;
  let slug = null;
  if (j) { try { slug = norm(decodeURIComponent(j[1])); } catch { return null; } }
  const lib = (BE.LIBROS || []).find((l) => (m ? l.num === +m[1] : l.slug === slug || norm(l.nombre).replace(/\s+/g, '-') === slug));
  const cap = +(m || j)[2];
  return lib ? { libro: lib, cap } : null;
}

// Índice «aparece en» (B-12): capítulo → selecciones que lo citan en su referencia, sus pasajes, su razón o sus fuentes.
let INDICE = null;
function indiceReferencias() {
  if (INDICE) return INDICE;
  INDICE = new Map();
  const poner = (lib, cap, capFin, sel) => {
    for (let c = cap; c <= Math.min(capFin, cap + 40); c++) {
      const k = `${lib.num}-${c}`;
      if (!INDICE.has(k)) INDICE.set(k, new Set());
      INDICE.get(k).add(sel);
    }
  };
  const anotar = (sel, textos, fuentes) => {
    for (const t of textos) for (const c of citasEnTexto(t)) poner(c.libro, c.cap, c.capFin, sel);
    for (const f of fuentes || []) { const p = capituloDeFuente(f); if (p) poner(p.libro, p.cap, p.cap, sel); }
  };
  const D = BE.D;
  for (const p of Object.values(BE.PERS)) anotar(`persona:${p.id}`, [p.razon, p.desambiguacion, ...(p.relaciones || []).map((r) => r.razon)], [...(p.fuentes || []), ...(p.relaciones || []).flatMap((r) => r.fuentes || [])]);
  for (const l of Object.values(BE.L)) anotar(`lugar:${l.id}`, [l.razon], l.fuentes);
  for (const e of D.eventos || []) anotar(`evento:${e.id}`, [...(e.pasajes || []), e.razon], e.fuentes);
  for (const c of D.cartas || []) anotar(`carta:${c.id}`, [c.referencia, c.razon], c.fuentes);
  for (const v of D.viajes || []) anotar(`viaje:${v.id}`, [v.referencia], v.fuentes);
  for (const p of D.periodos || []) anotar(`periodo:${p.id}`, [p.razon], p.fuentes);
  for (const h of D.hallazgos || []) anotar(`hallazgo:${h.id}`, [h.razon, h.resumen], h.fuentes);
  for (const r of D.recorridos || []) anotar(`recorrido:${r.id}`, (r.paradas || []).flatMap((p) => p.pasajes || []), r.fuentes);
  return INDICE;
}
const GRUPO_SEL = { persona: 'Personas', lugar: 'Lugares', evento: 'Sucesos', carta: 'Cartas', viaje: 'Viajes', periodo: 'Periodos', hallazgo: 'Hallazgos', recorrido: 'Recorridos' };
function apareceEnHtml(lib, cap, yaListados) {
  const sels = [...(indiceReferencias().get(`${lib.num}-${cap}`) || [])].filter((s) => !yaListados.has(s) && BE.parseSel(s));
  if (!sels.length) return '';
  const grupos = {};
  for (const s of sels) { const t = s.slice(0, s.indexOf(':')); (grupos[t] = grupos[t] || []).push(s); }
  return `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">Aparece en <b class="cuenta">${sels.length}</b></h3>
    <p class="be-muted">Fichas que citan ${esc(lib.nombre)} ${cap} en su referencia, en su razón o entre sus fuentes.</p>
    ${Object.entries(grupos).map(([t, xs]) => `<h4 class="subgrupo">${esc(GRUPO_SEL[t] || t)}</h4><div class="be-list">${xs.map((s) => BE.botonSel(s, BE.nombreSel(BE.parseSel(s)))).join('')}</div>`).join('')}
  </div></section>`;
}

// ---------------------------------------------------------------------------
// Vídeos de jw.org que citan el capítulo (site/videos-pasajes.json). Si el fichero falta, la sección no sale.
// ---------------------------------------------------------------------------
let VIDEOS_PASAJES;   // undefined: sin pedir; null: por llegar; objeto: lo que hay, vacío si no llegó
function cargarVideosPasajes() {
  if (VIDEOS_PASAJES !== undefined || ES_FILE) return;
  VIDEOS_PASAJES = null;
  // Junto a data.json: con ?datos=_local/<carril>/data.json, los datos de prueba llevan su propio fichero.
  const d = new URLSearchParams(location.search).get('datos');
  const ruta = d && /^_local\/[\w./-]+\.json$/.test(d) && !d.split('/').includes('..') ? d.replace(/[^/]+$/, 'videos-pasajes.json') : 'videos-pasajes.json';
  // Un fichero que no existe (404) es un sitio sin esa lista: no se dice nada. Otro fallo, sí.
  fetch(ruta, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : r.status === 404 ? {} : false)).catch(() => false).then((j) => {
    VIDEOS_PASAJES = j === false ? false : j && typeof j === 'object' ? j : {};
    const slot = document.querySelector('#panel-cuerpo [data-chapter-videos]');
    const chapter = slot && pasajeDeId(slot.dataset.chapterVideos);
    if (chapter) slot.outerHTML = videosPasajeHtml(chapter.libro, chapter.cap);
    BE.lectura?.repintar?.();
  });
}
// La lista se pide aquí: desde una lectura, la ficha abierta es la de un suceso y no la pide nadie al repintar.
(BE.reintentos ||= {})['videos-pasaje'] = () => { VIDEOS_PASAJES = undefined; cargarVideosPasajes(); BE.pintarPanel(true); BE.lectura?.repintar?.(); };
/** Los vídeos que citan un capítulo. El fichero es { <libro>: { serie: [...], capitulos: { "16": [...] } } } y cada vídeo,
    { titulo, url, publicado? }. */
function videosDe(lib, cap) {
  return (VIDEOS_PASAJES?.[lib.slug]?.capitulos?.[cap] || []).filter((v) => v.url && v.titulo);
}
const MAX_VIDEOS = 6;   // los mismos que enseña la ficha de una persona (videosHtml en ficha.js)
function videosPasajeHtml(lib, cap) {
  if (VIDEOS_PASAJES === false) return BE.videosFallidosHtml('videos-pasaje');
  const vs = videosDe(lib, cap);
  if (!vs.length) return '';
  const lista = (xs) => `<ul class="videos">${xs.map((v) => `<li><a href="${esc(v.url)}" ${EXTERNO}>${esc(v.titulo)}</a>${v.publicado ? `<span class="be-row__meta">${esc(BE.fmtDia(v.publicado))}</span>` : ''}</li>`).join('')}</ul>`;
  const resto = vs.slice(MAX_VIDEOS);
  // «Presentación del capítulo 6» no es Ezequiel 6: es el capítulo 6 del libro del que trata ese vídeo.
  const otroNumero = vs.some((v) => { const m = /cap[ií]tulos?\s+(\d+)/i.exec(v.titulo); return m && +m[1] !== cap; });
  return `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">${esc(BE.t('Vídeos de jw.org que lo citan'))} <b class="cuenta">${vs.length}</b></h3>
    <p class="be-muted">${otroNumero ? `${esc(BE.t('El número de capítulo de un título es el del libro del que trata el vídeo.'))} ` : ''}${esc(BE.t('Cada enlace abre la página del vídeo en jw.org; el reproductor está más abajo en ella.'))}</p>
    ${lista(vs.slice(0, MAX_VIDEOS))}
    ${resto.length ? `<details class="videos-mas"><summary style="cursor:pointer;padding-block:12px;font-weight:600">${esc(BE.t('Ver {n} más', { n: resto.length }))}</summary>${lista(resto)}</details>` : ''}</div></section>`;
}

// ---------------------------------------------------------------------------
// Búsqueda: un pasaje como lo escribe la gente, o un enlace de jw.org o de wol.jw.org
// ---------------------------------------------------------------------------
/** Un enlace a la Biblia de jw.org o de wol.jw.org → la referencia que abre («Ezequiel 8:1»), o null. Tres formas:
    wol.jw.org/…/nwtsty/26/8 (con #…v=26:8:1 en un versículo), …?bible=26008001 (o 26008001-26008005), y
    …/libros/ezequiel/8/#v26008001. BBCCCVVV es el libro, el capítulo y el versículo. */
function refDeEnlace(q) {
  let u;
  try { u = new URL(/^https?:/i.test(q) ? q : `https://${q}`); } catch { return null; }
  if (!/(^|\.)jw\.org$/i.test(u.hostname)) return null;
  const ref = (num, c1, v1, c2 = c1, v2 = v1) => {
    const l = (BE.LIBROS || []).find((x) => x.num === num);
    if (!l) return null;
    if (Math.min(c1, c2) < 1 || Math.max(c1, c2) > l.capitulos) return null;   // ni «Filemón 2» ni un capítulo 0 existen: no son Filemón 1
    if (l.capitulos === 1) return `${l.nombre} ${v1 ? (v2 !== v1 ? `${v1}-${v2}` : v1) : `1-${l.versiculos?.[0] || 1}`}`;
    return `${l.nombre} ${c1}${v1 ? `:${v1}` : ''}${c2 !== c1 ? `-${c2}${v2 ? `:${v2}` : ''}` : v2 !== v1 ? `-${v2}` : ''}`;
  };
  const num8 = (s) => { const m = String(s || '').match(/(\d{1,2})(\d{3})(\d{3})(?:-v?(\d{1,2})(\d{3})(\d{3}))?$/); return m && (!m[4] || +m[4] === +m[1]) ? ref(+m[1], +m[2], +m[3], +(m[5] || m[2]), +(m[6] || m[3])) : null; };
  const finder = num8(u.searchParams.get('bible'));
  if (finder) return finder;
  const wol = u.pathname.match(/\/wol\/b\/r\d+\/lp-[a-z-]+\/[a-z0-9]+\/(\d{1,2})\/(\d{1,3})\/?$/i);
  if (wol) {
    const v = u.hash.match(/[#&:]v=(\d+):(\d+):(\d+)(?:-(?:\d+:(\d+):)?(\d+))?/);
    return v && +v[1] === +wol[1] ? ref(+v[1], +v[2], +v[3], +(v[4] || v[2]), +(v[5] || v[3])) : ref(+wol[1], +wol[2], 0);
  }
  const libros = u.pathname.match(/\/([^/]+)\/(\d{1,3})\/?$/);
  if (!libros) return null;
  const verso = u.hash.match(/^#v(\d.*)$/);
  if (verso) return num8(verso[1]);
  let slug = '';
  try { slug = norm(decodeURIComponent(libros[1])); } catch { return null; }
  const l = (BE.LIBROS || []).find((x) => x.slug === slug || norm(x.nombre).replace(/\s+/g, '-') === slug);
  return l ? ref(l.num, +libros[2], 0) : null;
}
/** Los tramos que nombra lo escrito. Sin dos puntos, los números son capítulos: «Eze 7, 8», «Eze 7 y 8», «Mat 26-28».
    «Hch 16.12» es 16:12. */
function tramosDe(q) {
  const s = q.trim();
  const ref = /jw\.org\//i.test(s) ? refDeEnlace(s)
    : s.replace(/(\d)\s*\.\s*(?=\d)/g, '$1:').replace(/(\d)\s+(?:y|e)\s+(?=\d)/gi, '$1, ').replace(/(\d)\s+(?:a|al|hasta)\s+(?=\d)/gi, '$1-');
  return ref ? BE.pasajeEnlace?.parseRefs(ref) || [] : [];
}

/** El capítulo que se lee ahora en «El capítulo en el mapa» no se repite en la ficha: queda lo que la lectura no dice. */
const enLectura = (lib, cap) => !!BE.lectura?.abarca?.(lib, cap);

/** ¿Abrió este capítulo un enlace a un pasaje que nada cita? Entonces passage-link.js pone en la ficha su propia línea,
    que ya dice que nada del atlas lo cita, y la de que no cuenta ningún suceso sobra. */
const lineaDeEnlace = (id) => { const a = BE.pasajeEnlace?.active; return !!a?.stretch && !a.found.length && a.opens[0] === `pasaje:${id}`; };
const SIN_SUCESOS = 'Este capítulo no cuenta ningún suceso con lugar o fecha.';
const cartasHtml = (cartas) => (cartas.length ? `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">Carta</h3><div class="be-list">${cartas.map((c) => BE.botonSel(`carta:${c.id}`, c.libro, esc(fechaCorta(c.fecha)))).join('')}</div></div></section>` : '');
function fichaPasaje(id) {
  cargarVideosPasajes();
  const { libro: lib, cap } = pasajeDeId(id);
  const r = implicados({ tipo: 'pasaje', id });
  const paradas = BE.P.filter((s) => r.claves.has(`parada:${s.key}`));
  const cartas = BE.D.cartas.filter((c) => r.claves.has(`carta:${c.id}`));
  const eventos = (BE.D.eventos || []).filter((e) => r.claves.has(`evento:${e.id}`));
  const ya = new Set([...cartas.map((c) => `carta:${c.id}`), ...eventos.map((e) => `evento:${e.id}`)]);
  const sinDatos = !paradas.length && !cartas.length && !eventos.length;
  // Un capítulo del que el atlas no cuenta ni cita nada no tiene dato que corregir.
  const aparece = apareceEnHtml(lib, cap, ya), corregir = sinDatos && !aparece ? '' : BE.correccionHtml('pasaje', id, `${lib.nombre} ${cap}`);
  if (enLectura(lib, cap)) {
    return `${BE.migas()}${BE.cerrarHtml()}
    <section class="be-card"><div class="be-card__pad">
      <div class="be-card__eyebrow">${esc(BE.t('reading.openHere', 'Abierto en «El capítulo en el mapa»'))}</div>
      <p class="be-card__body">${esc(BE.t('Aquí queda lo demás del atlas que cita este capítulo.'))} <button type="button" class="enlace-texto" data-sel="libro:${esc(lib.slug)}">${esc(BE.t('Ficha de {libro}', { libro: lib.nombre }))}</button></p>
    </div></section>
    ${cartasHtml(cartas)}
    ${aparece}
    ${corregir}`;
  }
  return `${BE.migas()}${BE.cerrarHtml()}
    <section class="be-card"><div class="be-card__pad">
      <div class="be-card__eyebrow">Pasaje · <button type="button" class="enlace-texto" data-sel="libro:${esc(lib.slug)}">${esc(lib.nombre)}</button></div>
      <h2 class="be-card__title">${esc(lib.nombre)} ${cap}</h2>
      <p class="be-card__body">${esc(BE.t('El texto se lee en jw.org, con las notas de estudio al lado.'))}${sinDatos ? '' : ` ${esc(BE.t('En el mapa y en la línea de tiempo queda resaltado lo que cuenta este capítulo.'))}`}</p>
      ${sinDatos && !lineaDeEnlace(id) ? `<p class="be-card__body pasaje-sin-fecha">${esc(BE.t(SIN_SUCESOS))}</p>` : ''}
    </div><div class="be-card__foot"><button type="button" class="be-btn be-btn--sm" data-leer="${esc(idPasaje(lib, cap))}">${BE.t('El capítulo en el mapa')}</button><span class="be-spacer"></span><a class="be-wol" href="${BE.urlCapitulo(lib, cap)}" ${EXTERNO}>Leer ${esc(lib.nombre)} ${cap} y sus notas de estudio</a></div></section>
    ${paradas.length ? `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">Paradas de Pablo <b class="cuenta">${paradas.length}</b></h3>
      <div class="be-list">${paradas.map((s) => BE.botonSel(`parada:${s.key}`, s.lugar.nombre, `${esc(s.p.referencia)} · ${esc(s.viaje.nombre)}`)).join('')}</div></div></section>` : ''}
    ${cartasHtml(cartas)}
    ${eventos.length ? `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">Sucesos <b class="cuenta">${eventos.length}</b></h3><div class="be-list">${eventos.map((e) => BE.botonSel(`evento:${e.id}`, e.titulo, esc([(e.pasajes || []).join('; '), e.fecha?.texto || ''].filter(Boolean).join(' · ')))).join('')}</div></div></section>` : ''}
    ${aparece}
    ${VIDEOS_PASAJES != null || ES_FILE ? videosPasajeHtml(lib, cap) : `<template data-chapter-videos="${esc(id)}"></template>`}
    ${corregir}`;
}

/** Al elegir un capítulo, el cursor va al primer pasaje del relato con fecha (Génesis 12 empieza en 1943 a.e.c., aunque
    cite de pasada el nacimiento de Abrahán). Sin índice de lectura, a lo primero que implica, como cualquier tipo. */
function momentoPasaje(id) {
  const p = pasajeDeId(id);
  if (!p) return null;
  const deSel = (s) => { const d = s && BE.tipos.get(s.tipo); return d?.momentoImplicado?.(s.id) ?? null; };
  for (const x of BE.lectura?.pasajes?.(p.libro, p.cap) || []) {
    const t = deSel(BE.parseSel(x.sel));
    if (t != null) return t;
  }
  const ts = [...implicados({ tipo: 'pasaje', id }).claves].map((k) => { const i = k.indexOf(':'); return deSel({ tipo: k.slice(0, i), id: k.slice(i + 1) }); }).filter((t) => t != null);
  return ts.length ? Math.min(...ts) : null;
}
BE.tipo('pasaje', {
  nodo: 'texto',
  existe: (id) => !!pasajeDeId(id),
  nombre: (id) => { const p = pasajeDeId(id); return `${p.libro.nombre} ${p.cap}`; },
  implicados(id, r) {
    const { libro: lib, cap } = pasajeDeId(id);
    BE.P.filter((s) => citaCubre(citas(s.p.referencia), lib, cap)).forEach((s) => BE.anadirParada(r, s));
    BE.D.viajes.filter((v) => citaCubre(citas(v.referencia), lib, cap)).forEach((v) => r.claves.add(`viaje:${v.id}`));
    BE.D.cartas.filter((c) => citas(c.referencia)[0]?.libro.num === lib.num).forEach((c) => BE.anadirCarta(r, c));
    (BE.D.eventos || []).filter((e) => citaCubre(citas((e.pasajes || []).join('; ')), lib, cap)).forEach((e) => { r.claves.add(`evento:${e.id}`); (e.lugares || []).forEach((x) => r.lugares.add(x)); });
  },
  momento: momentoPasaje,
  ficha: fichaPasaje,
  // «Hch 16», «Hechos 16:12», «1 Corintios 13», «Eze 7, 8», «Mat 26-28» o un enlace de jw.org. Un resultado por tramo;
  // `tramo` dice a la lectura qué abrir.
  buscar(q) {
    return tramosDe(q).map((r) => {
      const id = idPasaje(r.book, r.c1), n = new Set();
      for (let c = r.c1; c <= r.c2; c++) for (const k of implicados({ tipo: 'pasaje', id: idPasaje(r.book, c) }).claves) n.add(k);
      return { grupo: 'Pasajes', sel: { tipo: 'pasaje', id }, tramo: r, titulo: BE.pasajeEnlace.readable(r),
        meta: n.size ? `${n.size} ${n.size === 1 ? 'dato' : 'datos'} en el mapa` : BE.t('no cuenta ningún suceso con lugar o fecha'), puntos: 1000 };
    });
  },
});

Object.assign(BE, { tramosDe, pasajeDeId, idPasaje, citaCubre, citasEnTexto, capituloDeFuente, indiceReferencias, videosDe, videosPasajeHtml, cargarVideosPasajes, refDeEnlace, SIN_SUCESOS });
})();
