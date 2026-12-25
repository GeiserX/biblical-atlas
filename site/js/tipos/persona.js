/* biblical-atlas · tipo «persona»: ficha (F-01), búsqueda con homónimos (G-12), lo que implica seleccionarla (B-01) y
   sus conexiones con fecha y referencia, que usan el grafo y la conexión entre dos (aristas). Dueño durante el reparto: app-estudio. */
'use strict';
(() => {
const BE = window.BE;
const { E, esc, fechaCorta, tramo } = BE;

const persona = (id) => BE.PERS[id];
const nombreDe = (sel) => { const s = BE.parseSel(sel); return s ? BE.nombreSel(s) : sel; };
/** Tramo [a, b) de una FECHA con los extremos que faltan abiertos (una relación «desde 49» sigue vigente). */
function tramoAbierto(f) {
  if (!f || (f.desde == null && f.hasta == null)) return null;
  return [f.desde ?? -Infinity, f.hasta == null ? Infinity : f.hasta + 1];
}
/** 'ahora', 'pasado', 'futuro' o 'siempre' (sin fecha) de un tramo en el año t. */
function vigencia(tr, t) {
  if (!tr) return 'siempre';
  if (t < tr[0]) return 'futuro';
  if (t >= tr[1]) return 'pasado';
  return 'ahora';
}
const refsDe = (texto) => [...new Set(BE.citasEnTexto(texto).map((c) => c.texto))].join('; ');

/** Dónde está una persona en t, como lugar. Usa BE.donde, que app-tiempo generaliza a cualquier persona. Devuelve
    también la referencia y las fuentes de la estancia que la sitúa (una parada, un suceso o una relación con fecha):
    la arista «está aquí ahora» las toma de ahí o no se dibuja (docs/investigacion/modelo.md, sección 10). */
function lugarActual(id, t) {
  let w = null;
  try { w = BE.donde(id, t); } catch { w = null; }
  if (!w) return null;
  const x = w.en?.lugar?.id || w.lugar?.id || (typeof w.lugar === 'string' ? w.lugar : null);
  if (!x || !BE.L[x]) return null;
  const e = w.en || {};
  const rel = String(e.key || '').startsWith('rel:') ? persona(id)?.relaciones?.[Number(e.key.split(':')[2])] : null;
  const ev = !rel && String(e.sel || '').startsWith('evento:') ? (BE.D.eventos || []).find((s) => s.id === e.sel.slice(7)) : null;
  const ref = rel ? rel.reference || '' : ev ? (ev.pasajes || []).join('; ') : e.p?.referencia || '';
  const fuentes = (rel || ev || e.p || {}).fuentes || [];
  return { id: x, parada: w.parada !== false, passBy: !!w.passBy, estimada: !!w.estimada, ref, fuentes };
}

/** Verbo de una relación visto desde el centro, tal como lo compila build.py desde data/vocabulary.yaml: `verb` si la
    relación está escrita en el centro (adelante) y `inverse_verb` si está escrita en el otro. Sin verbo no hay arista. */
const verboRelacion = (r, adelante) => (adelante ? r.verb : r.inverse_verb) || '';

/** Todas las conexiones de una persona, cada una con verbo, tramo, referencia y fuentes (G-06). Una arista sin
    referencia ni fuente no se devuelve. grupo: Personas, Lugares, Cartas o Hechos (G-02). */
const MEMO = new Map();   // los datos no cambian después de cargar: las aristas de cada persona se calculan una vez
function aristas(id) {
  if (MEMO.has(id)) return MEMO.get(id);
  const r = calcularAristas(id);
  MEMO.set(id, r);
  return r;
}
function calcularAristas(id) {
  const p = persona(id);
  if (!p) return [];
  const out = [];
  const poner = (a) => { if ((a.fuentes && a.fuentes.length) || a.ref) out.push({ ...a, tr: a.tr !== undefined ? a.tr : tramoAbierto(a.fecha) }); };
  // Una relación da arista si trae su verbo y su referencia (un pasaje o, si la Biblia no lo dice, una publicación de
  // jw.org entre sus fuentes), y no es la copia que no manda de un par escrito en las dos fichas (duplicate_of): así
  // ningún vínculo sale dos veces (docs/investigacion/modelo.md, sección 10).
  const ponerRelacion = (r, adelante, a) => {
    const verbo = verboRelacion(r, adelante);
    if (!verbo || r.duplicate_of || !(r.reference || fuenteJw(r.fuentes))) return;
    out.push({ ...a, verbo, fecha: r.fecha, deducido: !!r.deducido, estado: r.estado, fuentes: r.fuentes, razon: r.razon, ref: r.reference, origen: 'relacion', tipoRel: r.tipo, type: r.type, palabraVoc: r.word || null, oficio: r.office || null, alias: r.type === 'same_as', inversa: !adelante, grupoFamilia: (adelante ? r.family : r.inverse_family) || null, etiqueta: (adelante ? r.relacion : r.inverse_label) || '', tr: tramoAbierto(r.fecha) });
  };
  for (const r of p.relaciones || []) {
    const otro = r.persona ? `persona:${r.persona}` : r.lugar ? `lugar:${r.lugar}` : null;
    if (!otro || !BE.parseSel(otro)) continue;
    ponerRelacion(r, true, { sel: otro, grupo: r.persona ? 'Personas' : 'Lugares' });
  }
  for (const q of Object.values(BE.PERS)) {
    if (q.id === id) continue;
    for (const r of q.relaciones || []) {
      if (r.persona !== id) continue;
      ponerRelacion(r, false, { sel: `persona:${q.id}`, grupo: 'Personas' });
    }
  }
  for (const v of BE.D.viajes || []) {
    const gente = [v.persona, ...BE.acompanantes(v)].filter(Boolean);
    if (!gente.includes(id)) continue;
    // Un acompañante puede ir solo en un tramo (pregunta 3 de viajes-modelo): viajan juntos los que comparten una parada.
    const paradas = (x) => (v.paradas || []).filter((p) => x === v.persona || BE.acompanantes(v, p.orden).includes(x)).map((p) => p.orden);
    const mias = paradas(id);
    poner({ sel: `viaje:${v.id}`, grupo: 'Hechos', verbo: v.persona === id ? 'su viaje' : 'va en este viaje', fecha: v.fecha, ref: v.referencia, fuentes: v.fuentes, razon: v.razon, estado: v.estado, origen: 'viaje' });
    for (const g of gente) if (g !== id && BE.PERS[g] && paradas(g).some((k) => mias.includes(k))) poner({ sel: `persona:${g}`, grupo: 'Personas', verbo: `viajan juntos · ${v.nombre}`, fecha: v.fecha, ref: v.referencia, fuentes: v.fuentes, razon: v.razon, estado: v.estado, origen: 'viaje' });
  }
  // Los lugares de sus paradas, cada uno en el tramo en que estuvo allí (hoy solo Pablo tiene paradas).
  for (const s of BE.P || []) {
    if (s.viaje?.persona !== id) continue;
    poner({ sel: `lugar:${s.lugar.id}`, grupo: 'Lugares', verbo: s.p.pass_by ? BE.t('graph.passByHere', 'pasa sin detenerse') : s.b - s.a > 0.4 ? 'se queda aquí' : 'pasa por aquí', tr: [s.a, s.b], textoFecha: s.p.fecha?.texto || fechaCorta(s.p.fecha), ref: s.p.referencia, fuentes: s.p.fuentes || s.viaje.fuentes, razon: s.p.razon, estado: s.p.estado, origen: 'parada', incierto: !!s.narrativa, fuerte: !s.p.pass_by && s.b - s.a > 0.4 });
  }
  for (const e of BE.eventsForPerson(id)) {
    const ref = (e.pasajes || []).join('; ');
    const base = { fecha: e.fecha, ref, fuentes: e.fuentes, razon: e.razon, estado: e.estado, origen: 'evento', incierto: e.fecha?.tipo === 'narrativa' || e.fecha?.tipo === 'derivada' };
    poner({ ...base, sel: `evento:${e.id}`, grupo: 'Hechos', verbo: 'está en este suceso' });
    // Solo el primer lugar: es donde ocurre lo principal y el único donde el suceso sitúa a sus personas (docs/investigacion/README.md).
    const l = (e.lugares || [])[0];
    if (estuvo(e, id) && l && BE.L[l]) poner({ ...base, sel: `lugar:${l}`, grupo: 'Lugares', verbo: e.titulo });
    // «Juntos» solo si los dos estuvieron allí: Jesús habló a Ananías en una visión, no estuvo con él en Damasco.
    for (const g of e.personas) {
      if (g === id || !BE.PERS[g]) continue;
      const juntos = !e.presentes || (e.presentes.includes(id) && e.presentes.includes(g));
      poner({ ...base, sel: `persona:${g}`, grupo: 'Personas', verbo: `${juntos ? 'juntos' : 'en el mismo suceso'}: ${e.titulo}` });
    }
  }
  for (const c of BE.D.cartas || []) {
    const roles = [];
    if (c.escritor === id) roles.push('la escribe');
    if ((c.destinatarios?.personas || []).includes(id)) roles.push('la recibe');
    if ((c.portadores || []).includes(id)) roles.push('la lleva');
    if (!roles.length) continue;
    poner({ sel: `carta:${c.id}`, grupo: 'Cartas', verbo: roles.join(' y '), fecha: c.fecha, ref: c.referencia, fuentes: c.fuentes, razon: c.razon, estado: c.estado, origen: 'carta', incierto: (c.escrita_en || []).length > 1 });
  }
  for (const pe of BE.D.periodos || []) {
    if (pe.persona !== id) continue;
    poner({ sel: `periodo:${pe.id}`, grupo: 'Hechos', verbo: pe.tipo === 'rey' ? 'reina' : 'su periodo', fecha: pe.fecha, ref: refsDe(pe.razon), fuentes: pe.fuentes, razon: pe.razon, estado: pe.estado, origen: 'periodo' });
  }
  for (const h of BE.D.hallazgos || []) {
    if (!(h.relaciona || []).includes(`persona:${id}`)) continue;
    poner({ sel: `hallazgo:${h.id}`, grupo: 'Hechos', verbo: 'lo menciona un hallazgo', fecha: h.fecha_objeto, ref: refsDe(h.razon), fuentes: h.fuentes, razon: h.razon, estado: h.estado, origen: 'hallazgo', nivel2: true });
  }
  return out.filter((a) => BE.parseSel(a.sel));
}
const textoFecha = (a) => a.textoFecha || a.fecha?.texto || (a.fecha ? fechaCorta(a.fecha) : 'sin fecha');

// ---------------------------------------------------------------------------
// Ficha
// ---------------------------------------------------------------------------
/** Barra de vida: su actividad conocida, difuminada donde la fuente no da fecha. */
function barraVida(p) {
  const f = p.fecha;
  if (!f) return '';
  const abierto = (x) => x == null;
  return `<div class="vida" title="${esc(f.texto || fechaCorta(f))}">
    <span class="vida-barra${abierto(f.desde) || f.aprox ? ' vida-barra--ini' : ''}${abierto(f.hasta) || f.aprox ? ' vida-barra--fin' : ''}"></span>
    <span class="vida-texto"><span class="be-chrono be-chrono--tnm">${esc(f.texto || fechaCorta(f))}</span>${f.aprox ? ' <span class="be-muted">sin fecha exacta de principio ni de fin</span>' : ''}</span></div>`;
}
// Familia: padres, cónyuges, hijos y hermanos. build.py dice en qué grupo sale cada relación, visto desde cada lado
// (family e inverse_family, de data/vocabulary.yaml): un padre de X hace a X su hijo; cónyuges y hermanos se repiten.
const GRUPOS_FAMILIA = [['parents', 'Padres'], ['grandparents', 'Abuelos'], ['spouses', 'Cónyuges'], ['children', 'Hijos'], ['siblings', 'Hermanos']];
const ABUELOS = new Set(['grandfather', 'grandmother']);
/** El grupo de familia en el que sale una relación, o null. Los abuelos se leen de su palabra: build.py no les da grupo. */
const grupoFamiliaDe = (a) => a.grupoFamilia || (a.type === 'kin' && ((ABUELOS.has(a.palabraVoc) && !a.inversa) || (a.palabraVoc === 'grandson' && a.inversa)) ? 'grandparents' : null);
const mayuscula = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);
/** { parents: [...], grandparents, spouses, children, siblings }, cada miembro una vez, los hijos por fecha de nacimiento si se sabe. */
function familia(id) {
  const g = { parents: [], grandparents: [], spouses: [], children: [], siblings: [] };
  const vistos = new Set();
  for (const a of aristas(id)) {
    if (a.origen !== 'relacion' || !g[grupoFamiliaDe(a)] || !a.sel.startsWith('persona:')) continue;
    if (vistos.has(a.sel)) continue;
    vistos.add(a.sel);
    // El nombre del vínculo: la palabra si está escrita en esta persona; si no, el que el vocabulario da por seguro
    // desde el otro lado (inverse_label: «esposo» de quien llama a alguien esposa), o ninguno.
    g[grupoFamiliaDe(a)].push({ ...a, palabra: a.etiqueta });
  }
  // Orden de nacimiento: el del relato que cita cada vínculo (Gé 29:32 Rubén antes que Gé 30:22 José); sin cita, la fecha.
  const clave = (a) => {
    const c = BE.citas(a.ref || '')[0];
    if (c) return [0, c.libro.num, c.cap, +(c.texto.match(/:(\d+)/)?.[1] || 0)];
    return [1, BE.PERS[a.sel.slice(8)]?.fecha?.desde ?? Infinity, 0, 0];
  };
  const orden = (x, y) => { const a = clave(x), b = clave(y); for (let i = 0; i < 4; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };
  g.children.sort(orden);
  g.siblings.sort(orden);
  return g;
}
// Sucesión en un cargo: el tipo `succeeds` de data/vocabulary.yaml. Escrita en X con destino Y dice «X sucedió a Y»:
// en la ficha de X, Y es su predecesor; en la de Y (la arista inversa), X es su sucesor.
const esSucesion = (a) => a.origen === 'relacion' && a.type === 'succeeds' && a.sel.startsWith('persona:');
/** { antes: [...], despues: [...] }: predecesores y sucesores, cada persona una vez por cargo. */
function sucesion(id) {
  const s = { antes: [], despues: [] };
  const vistos = new Set();
  for (const a of aristas(id)) {
    if (!esSucesion(a) || vistos.has(`${a.sel}|${a.oficio}|${a.inversa}`)) continue;
    vistos.add(`${a.sel}|${a.oficio}|${a.inversa}`);
    s[a.inversa ? 'despues' : 'antes'].push(a);
  }
  return s;
}
/** El cargo en español («rey»), del que lo compila build.py en offices de cualquiera de las dos personas. */
function oficioEs(codigo, ids) {
  for (const x of ids) for (const o of BE.PERS[x]?.offices || []) if (o.office === codigo && o.es) return o.es;
  return '';
}
// Hermanos: con más de estos van aparte, plegados entre las relaciones, para que el bloque siga siendo corto.
const MAX_HERMANOS = 6;
const etiquetaDeducido = '<span class="be-chip etiqueta-deducido" title="Lo deduce la fuente; el texto bíblico no lo dice">deducido</span>';

/** «Familia y cargo», bajo el resumen: padres, cónyuges, hijos, hermanos si son pocos, predecesor y sucesor en un
    cargo y los cargos con su periodo. Cada persona es un botón que la elige. Solo salen las filas que tienen a alguien;
    sin ninguna, nada. */
function familiaCargoHtml(id) {
  const g = familia(id);
  const s = sucesion(id);
  const cargos = BE.PERS[id]?.offices || [];
  const filas = [];
  // Con varias personas en un grupo, la palabra solo se escribe si precisa el vínculo: la que tiene más de una palabra
  // («medio hermano», «padre adoptivo», «hermano gemelo»). «padre» o «hermana» ya los dice el grupo.
  // Con más de tres, van seguidas en una fila (las fechas pasan al texto emergente) para que el bloque no crezca.
  const miembro = (a, varios, enFila, matizCargo) => {
    const q = BE.PERS[a.sel.slice(8)];
    const fecha = q?.fecha ? (q.fecha.texto || fechaCorta(q.fecha)) : '';
    const matiz = matizCargo || (varios && /\s/.test((a.palabra || '').trim()) ? a.palabra : '');
    const titulo = [enFila ? fecha : '', a.razon].filter(Boolean).join(' · ');
    return `<li><button type="button" class="enlace-texto" data-sel="${esc(a.sel)}"${titulo ? ` title="${esc(titulo)}"` : ''}>${esc(q?.nombre || nombreDe(a.sel))}</button>${matiz ? ` <span class="be-muted">(${esc(matiz)})</span>` : ''}${a.deducido ? ` ${etiquetaDeducido}` : ''}${fecha && !enFila ? `<span class="fam-fecha">${esc(fecha)}</span>` : ''}${chipsRef(a) ? `<span class="fam-refs">${chipsRef(a)}</span>` : ''}</li>`;
  };
  const lista = (xs, f) => `<ul${xs.length > 3 ? ' class="fam-fila"' : ''}>${xs.map((a) => f(a, xs.length > 3)).join('')}</ul>`;
  // Con una sola persona el título es su vínculo («Padre», «Esposo», «Padre adoptivo»); con varias, el plural.
  const titulo = (k, plural) => (g[k].length === 1 && g[k][0].palabra ? mayuscula(g[k][0].palabra) : plural);
  for (const [k, plural] of GRUPOS_FAMILIA) {
    if (!g[k].length || (k === 'siblings' && g[k].length > MAX_HERMANOS)) continue;
    filas.push([titulo(k, plural), lista(g[k], (a, enFila) => miembro(a, g[k].length > 1, enFila))]);
  }
  const hayFamilia = filas.length > 0;
  const conCargo = (a) => { const es = oficioEs(a.oficio, [id, a.sel.slice(8)]); return es ? `como ${es}` : ''; };
  if (s.antes.length) filas.push([s.antes.length > 1 ? 'Predecesores' : 'Predecesor', lista(s.antes, (a, enFila) => miembro(a, true, enFila, conCargo(a)))]);
  if (s.despues.length) filas.push([s.despues.length > 1 ? 'Sucesores' : 'Sucesor', lista(s.despues, (a, enFila) => miembro(a, true, enFila, conCargo(a)))]);
  // Un cargo que sale de un periodo (origin «period:<id>») enlaza ese periodo; el resto es su nombre y, si lo tiene, su lugar.
  const cargo = (o) => {
    const pe = String(o.origin || '').startsWith('period:') ? (BE.D.periodos || []).find((x) => x.id === o.origin.slice(7)) : null;
    const fecha = o.date ? (o.date.texto || fechaCorta(o.date)) : '';
    const lugar = o.place && BE.L[o.place] ? ` en <button type="button" class="enlace-texto" data-sel="lugar:${esc(o.place)}">${esc(nombreDe(`lugar:${o.place}`))}</button>` : '';
    const que = pe ? `<button type="button" class="enlace-texto" data-sel="periodo:${esc(pe.id)}"${o.reason ? ` title="${esc(o.reason)}"` : ''}>${esc(pe.nombre)}</button>`
      : `<span${o.reason ? ` title="${esc(o.reason)}"` : ''}>${esc(o.es || o.office)}</span>${lugar}`;
    return `<li>${que}${o.inferred ? ` ${etiquetaDeducido}` : ''}${fecha ? `<span class="fam-fecha">${esc(fecha)}</span>` : ''}</li>`;
  };
  if (cargos.length) filas.push([cargos.length > 1 ? 'Cargos' : 'Cargo', `<ul>${cargos.map(cargo).join('')}</ul>`]);
  if (!filas.length) return '';
  const hayCargo = s.antes.length || s.despues.length || cargos.length;
  const cabecera = hayFamilia && hayCargo ? 'Familia y cargo' : hayFamilia ? 'Familia' : 'Cargo';
  return `<div class="familia-cargo"><h3 class="be-card__eyebrow">${cabecera}</h3>
    <dl class="familia-lista">${filas.map(([t, dd]) => `<dt>${esc(t)}</dt><dd>${dd}</dd>`).join('')}</dl></div>`;
}

// El resto de las relaciones, por clases. Las claves son las de data/vocabulary.yaml (tipo y palabra); el sentido
// importa donde la palabra no es simétrica: quien escribe «master» sirve al destino, y en la ficha del destino es al
// revés. Una relación que ninguna clase reconoce cae en «Otras relaciones»: nunca se pierde.
const SIRVE = new Set(['master', 'mistress']);
const GRUPOS_RELACION = [
  ['hermanos', 'Hermanos', (a) => a.grupoFamilia === 'siblings' && a.sel.startsWith('persona:')],
  ['parientes', 'Otros parientes', (a) => a.type === 'kin'],
  ['a-su-servicio', 'A su servicio', (a) => a.type === 'tie' && ((SIRVE.has(a.palabraVoc) && a.inversa) || (a.palabraVoc === 'servant' && !a.inversa))],
  ['sirvio-a', 'Al servicio de', (a) => a.type === 'tie' && ((SIRVE.has(a.palabraVoc) && !a.inversa) || (a.palabraVoc === 'servant' && a.inversa))],
  ['maestro', 'Su maestro', (a) => a.type === 'disciple_of' && !a.inversa],
  ['discipulos', 'Sus discípulos', (a) => a.type === 'disciple_of' && a.inversa],
  ['companeros', 'Compañeros', (a) => a.type === 'accompanies'],
  ['amigos', 'Amigos y aliados', (a) => a.type === 'tie' && (a.palabraVoc === 'friend' || a.palabraVoc === 'ally')],
  ['enemigos', 'Enemigos', (a) => a.type === 'tie' && a.palabraVoc === 'enemy'],
  ['trato', 'Otros tratos', (a) => a.type === 'tie'],
  ['apariciones', 'Apariciones', (a) => a.type === 'appears_to'],
  ['misma', '¿La misma persona?', (a) => a.type === 'same_as'],
  ['lugares', 'Lugares', (a) => a.sel.startsWith('lugar:')],
  ['otras', 'Otras relaciones', () => true],
];
/** [{ k, titulo, items }] en el orden de GRUPOS_RELACION, solo las clases con algo. */
function gruposRelacion(rels) {
  const por = new Map();
  for (const a of rels) {
    const [k, titulo] = GRUPOS_RELACION.find(([, , es]) => es(a));
    if (!por.has(k)) por.set(k, { k, titulo, items: [] });
    por.get(k).items.push(a);
  }
  return GRUPOS_RELACION.map(([k]) => por.get(k)).filter(Boolean);
}
// Una clase de tres relaciones o menos va abierta; las demás, plegadas con su cuenta. Lo abierto a mano se recuerda por
// persona mientras dura la visita: la ficha se vuelve a pintar (llegan los vídeos, Atrás) sin cerrar nada.
const ABIERTA_HASTA = 3;
const ABIERTOS = new Map();
function grupoRelacionHtml(id, gr, li) {
  const n = gr.items.length;
  const cuerpo = gr.items.map(li).join('');
  if (n <= ABIERTA_HASTA) return `<div class="rel-grupo"><h4 class="rel-grupo__titulo">${esc(gr.titulo)} <b class="cuenta">${n}</b></h4><ul class="relaciones">${cuerpo}</ul></div>`;
  const abierto = !!ABIERTOS.get(id)?.has(gr.k);
  const lid = `rel-grupo-${id}-${gr.k}`;
  return `<div class="rel-grupo rel-grupo--plegable"><h4 class="rel-grupo__titulo"><button type="button" class="rel-grupo__boton" aria-expanded="${abierto}" aria-controls="${esc(lid)}" data-rel-grupo="${esc(gr.k)}" data-persona="${esc(id)}"><span>${esc(gr.titulo)}</span> <b class="cuenta">${n}</b></button></h4>
    <ul class="relaciones" id="${esc(lid)}"${abierto ? '' : ' hidden'}>${cuerpo}</ul></div>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-rel-grupo]');
  if (!b) return;
  const abrir = b.getAttribute('aria-expanded') !== 'true';
  b.setAttribute('aria-expanded', String(abrir));
  const lista = document.getElementById(b.getAttribute('aria-controls'));
  if (lista) lista.hidden = !abrir;
  const abiertos = ABIERTOS.get(b.dataset.persona) || new Set();
  if (abrir) abiertos.add(b.dataset.relGrupo); else abiertos.delete(b.dataset.relGrupo);
  ABIERTOS.set(b.dataset.persona, abiertos);
});

// Vídeos de jw.org que nombran a la persona (site/videos-personas.json). Si el fichero falta o se abre desde file://,
// la sección no sale y no se dice nada.
let VIDEOS_PERSONAS;   // undefined: sin pedir; null: por llegar; objeto: lo que hay, vacío si no llegó
function cargarVideosPersonas() {
  if (VIDEOS_PERSONAS !== undefined) return;
  VIDEOS_PERSONAS = null;
  if (BE.ES_FILE) return;
  // Junto a data.json: con ?datos=_local/<carril>/data.json, los datos de prueba llevan su propio fichero.
  const d = new URLSearchParams(location.search).get('datos');
  const ruta = d && /^_local\/[\w./-]+\.json$/.test(d) && !d.split('/').includes('..') ? d.replace(/[^/]+$/, 'videos-personas.json') : 'videos-personas.json';
  // Un fichero que no existe (404) es un sitio sin esa lista: no se dice nada. Otro fallo, sí.
  fetch(ruta, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : r.status === 404 ? {} : false)).catch(() => false).then((j) => {
    VIDEOS_PERSONAS = j === false ? false : j && typeof j === 'object' ? j : {};
    const slot = document.querySelector('#panel-cuerpo [data-person-videos]');
    if (slot) slot.outerHTML = videosPersonaHtml(slot.dataset.personVideos);
  });
}

const videosPersonaHtml = (id) => (VIDEOS_PERSONAS === false ? BE.videosFallidosHtml('videos-persona') : BE.videosHtml(id, VIDEOS_PERSONAS || {}, true));
(BE.reintentos ||= {})['videos-persona'] = () => { VIDEOS_PERSONAS = undefined; BE.pintarPanel(true); };
/** La primera publicación de jw.org entre las fuentes de una relación: su referencia cuando la Biblia no la dice (el
    padre de Nabucodonosor lo da Perspicacia, no un pasaje). */
function fuenteJw(ids) {
  for (const id of ids || []) {
    const f = BE.D.fuentes?.[id];
    if (f?.url && /^https:\/\/(www\.|wol\.)?jw\.org\//.test(f.url)) return f;
  }
  return null;
}
/** Las citas de una relación o, sin pasaje, el enlace a la publicación de jw.org que la sostiene. */
function chipsRef(a) {
  if (a.ref) return BE.chipsCitas(a.ref);
  const f = fuenteJw(a.fuentes);
  if (!f) return '';
  const obra = /^Perspicacia/.test(f.obra || '') ? 'Perspicacia' : (f.obra || 'jw.org');
  return `<a class="be-chip chip-fuente" href="${esc(f.url)}" target="_blank" rel="noopener noreferrer" title="${esc(`${f.obra}: «${f.titulo}»`)}">${esc(obra)}</a>`;
}
/** Quién es mujer, por lo que dicen de ella las relaciones de los demás: esposa, madre, hija… */
const DE_MUJER = new Set(['wife', 'mother', 'daughter', 'sister', 'grandmother', 'concubine', 'mistress']);
let MUJERES = null;
function mujeres() {
  if (MUJERES?.D !== BE.D || MUJERES.detalle !== BE.chunks?.stamp) {
    const ids = new Set();
    for (const p of Object.values(BE.PERS)) for (const r of p.relaciones || []) if (r.persona && DE_MUJER.has(r.word)) ids.add(r.persona);
    MUJERES = { D: BE.D, detalle: BE.chunks?.stamp, ids };
  }
  return MUJERES.ids;
}
/** Un verbo que ya nombra a la otra persona («Bartimeo estuvo con Jesús», «estuvo con Jesús») lleva el botón en ese
    nombre, para no escribirlo dos veces; si no lo nombra, el botón va detrás del verbo. */
function verboConBoton(a, propio = '') {
  const nombre = nombreDe(a.sel);
  const boton = `<button type="button" class="enlace-texto" data-sel="${esc(a.sel)}">${esc(nombre)}</button>`;
  // Escrita en la otra ficha, la frase dice qué es esta persona para la otra: «Nehemías es su enemigo», detrás de «Guésem:».
  // Pegado al final («Nehemías es su enemigo Guésem») se leía al revés. Enemigos lo son los dos: «Guésem es su enemigo».
  if (a.inversa && propio && a.sel.startsWith('persona:') && a.verbo.startsWith(`${propio} es su `)) {
    if (a.palabraVoc === 'enemy') return `<span class="rel-verbo">${boton} ${esc(BE.t(mujeres().has(a.sel.slice(8)) ? 'es su enemiga' : 'es su enemigo'))}</span>`;
    return `<span class="rel-verbo">${boton}: ${esc(a.verbo)}</span>`;
  }
  const m = nombre ? new RegExp(`(^|[^\\p{L}])${nombre.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'u').exec(a.verbo) : null;
  if (!m) return `<span class="rel-verbo">${esc(a.verbo)}</span>${boton}`;
  const i = m.index + m[1].length;
  return `<span class="rel-verbo">${esc(a.verbo.slice(0, i))}${boton}${esc(a.verbo.slice(i + nombre.length))}</span>`;
}
/** Cuántas relaciones de la persona, en su ficha o en la del otro, no se dibujan porque aún no citan un pasaje ni una
    publicación de jw.org
    (docs/investigacion/modelo.md, sección 10). La copia que no manda de un par doble no cuenta: la otra la dice. */
function sinPasaje(id) {
  let n = 0;
  const contar = (r, adelante) => { if (verboRelacion(r, adelante) && !r.reference && !fuenteJw(r.fuentes) && !r.duplicate_of) n += 1; };
  for (const r of BE.PERS[id]?.relaciones || []) contar(r, true);
  for (const q of Object.values(BE.PERS)) if (q.id !== id) for (const r of q.relaciones || []) if (r.persona === id) contar(r, false);
  return n;
}

function fichaPersona(id, headerOnly = false) {
  const p = BE.PERS[id];
  cargarVideosPersonas();
  const header = `${BE.migas()}${BE.cerrarHtml()}
    <section class="be-card"><div class="be-card__pad">
      <div class="cabecera-carta"><span class="be-node be-node--persona be-node--lg" aria-hidden="true">${esc(p.nombre[0])}</span>
      <div><h2 class="be-card__title">${esc(p.nombre)}</h2></div></div>
      ${p.resumen ? `<p class="be-card__body en-una-frase">${esc(p.resumen)}</p>` : ''}
      ${barraVida(p)}
      ${BE.nombresHtml(p)}
      ${p.desambiguacion ? `<div class="be-note"><span aria-hidden="true">≠</span><span>${esc(p.desambiguacion)}</span></div>` : ''}
      ${familiaCargoHtml(id)}
      ${BE.enlacesHtml(p.enlaces)}
    </div>${BE.pieHtml(BE.estadoHtml(p.estado))}</section>`;
  return headerOnly ? header : header + personDetails(id);
}

function personDetails(id) {
  const p = BE.PERS[id];
  const as = aristas(id);
  const nSinPasaje = sinPasaje(id);
  const avisoSinPasaje = nSinPasaje ? `<p class="be-muted">${nSinPasaje === 1 ? 'Una relación no se muestra: todavía no cita un pasaje ni una fuente que lo diga.' : `${nSinPasaje} relaciones no se muestran: todavía no citan un pasaje ni una fuente que lo diga.`}</p>` : '';
  // Lo que ya sale en «Familia y cargo» no se repite abajo; los hermanos, si son muchos, sí van abajo, plegados.
  const muchosHermanos = familia(id).siblings.length > MAX_HERMANOS;
  const rels = as.filter((a) => a.origen === 'relacion' && !esSucesion(a)
    && !(grupoFamiliaDe(a) && a.sel.startsWith('persona:') && !(muchosHermanos && a.grupoFamilia === 'siblings')));
  const lugares = [];
  for (const a of as.filter((x) => x.grupo === 'Lugares').sort((x, y) => (x.tr?.[0] ?? 1e9) - (y.tr?.[0] ?? 1e9))) {
    if (!lugares.some((l) => l.sel === a.sel)) lugares.push(a);
  }
  const eventos = as.filter((a) => a.origen === 'evento' && a.sel.startsWith('evento:')).sort((x, y) => (x.tr?.[0] ?? 1e9) - (y.tr?.[0] ?? 1e9));
  const viajes = as.filter((a) => a.origen === 'viaje' && a.sel.startsWith('viaje:'));
  const cartas = as.filter((a) => a.origen === 'carta');
  const recorridos = (BE.D.recorridos || []).filter((r) => (r.paradas || []).some((x) => x.sel === `persona:${id}`));
  const tag = (a) => (a.deducido ? etiquetaDeducido : '');
  // La misma relación con la misma persona en tres periodos es una fila con tres fechas: la cuenta es de personas.
  const juntas = new Map();
  for (const a of rels) {
    const k = `${a.sel}|${a.verbo}|${!!a.deducido}`;
    if (juntas.has(k)) juntas.get(k).veces.push(a); else juntas.set(k, { ...a, veces: [a] });
  }
  const filas = [...juntas.values()];
  const metaDe = (a) => `<span class="rel-meta">${a.fecha ? esc(textoFecha(a)) : ''}${a.fecha && chipsRef(a) ? ' · ' : ''}${chipsRef(a)}</span>`;
  const relacionLi = (a) => `<li>${verboConBoton(a, p.nombre)}${tag(a)}
        ${a.veces.map(metaDe).join('')}${[...new Set(a.veces.map((x) => x.razon).filter(Boolean))].map((x) => `<span class="rel-razon">${esc(x)}</span>`).join('')}</li>`;
  // «455 a.e.c. · Jerusalén · Ne 2:11-16»: dónde pasó cada suceso.
  const eventoDe = new Map((BE.D.eventos || []).map((e) => [e.id, e]));
  const lugarDe = (sel) => BE.L[eventoDe.get(sel.slice(7))?.lugares?.[0]]?.nombre || '';
  return `
    ${recorridos.length ? `<div class="be-note be-note--uncertain aviso-recorrido"><span aria-hidden="true">◎</span><span>Esta ficha forma parte de un recorrido: ${recorridos.map((r) => `<button type="button" class="enlace-texto" data-sel="recorrido:${esc(r.id)}">${esc(r.titulo)}</button>`).join(', ')}.</span></div>` : ''}
    ${rels.length || avisoSinPasaje ? `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">${BE.t('Relaciones')} <b class="cuenta">${filas.length}</b></h3>
      ${gruposRelacion(filas).map((gr) => grupoRelacionHtml(id, gr, relacionLi)).join('')}${avisoSinPasaje}</div></section>` : ''}
    ${lugares.length ? `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">${BE.t('Lugares de su vida')} <b class="cuenta">${lugares.length}</b></h3>
      <div class="be-list">${lugares.slice(0, 14).map((a) => BE.botonSel(a.sel, nombreDe(a.sel), esc([a.tr ? textoFecha(a) : '', a.verbo].filter(Boolean).join(' · ')))).join('')}</div>
      ${lugares.length > 14 ? `<p class="be-muted">${esc(BE.t('person.morePlaces', 'Y {n} más: están todos en «Relacionar con…», «Ver el grafo».', { n: lugares.length - 14 }))}</p>` : ''}</div></section>` : ''}
    ${eventos.length ? `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">${BE.t('Sucesos')} <b class="cuenta">${eventos.length}</b></h3>
      <div class="be-list">${eventos.map((a) => BE.botonSel(a.sel, nombreDe(a.sel), esc([textoFecha(a), lugarDe(a.sel), a.ref].filter(Boolean).join(' · ')))).join('')}</div></div></section>` : ''}
    ${viajes.length ? `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">${viajes.some((a) => a.verbo === 'su viaje') ? 'Sus viajes' : 'Viajes'}</h3>
      <div class="be-list">${viajes.map((a) => BE.botonSel(a.sel, nombreDe(a.sel), `${esc(a.ref || '')} · ${esc(textoFecha(a))}`)).join('')}</div></div></section>` : ''}
    ${cartas.length ? `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">Cartas <b class="cuenta">${cartas.length}</b></h3>
      <div class="be-list">${cartas.sort((x, y) => (x.tr?.[0] ?? 1e9) - (y.tr?.[0] ?? 1e9)).map((a) => BE.botonSel(a.sel, nombreDe(a.sel), esc(`${a.verbo} · ${textoFecha(a)}`))).join('')}</div></div></section>` : ''}
    ${(p.no_afirmamos || []).length ? `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">Lo que no afirmamos</h3>
      <ul class="no-afirmamos">${p.no_afirmamos.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><p class="be-muted">Ni la Biblia ni las fuentes enlazadas lo dicen; por eso no sale en el mapa ni en la línea.</p></div></section>` : ''}
    ${(p.no_confundir_con || []).filter((x) => BE.PERS[x]).length ? `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">No confundir con</h3>
      <div class="be-list">${p.no_confundir_con.filter((x) => BE.PERS[x]).map((x) => BE.botonSel(`persona:${x}`, BE.PERS[x].nombre, esc(BE.PERS[x].desambiguacion || BE.PERS[x].resumen || ''))).join('')}</div></div></section>` : ''}
    ${VIDEOS_PERSONAS != null || BE.ES_FILE ? videosPersonaHtml(id) : `<template data-person-videos="${esc(id)}"></template>`}
    ${BE.porQueHtml(p)}`;
}

// ---------------------------------------------------------------------------
// Los lugares de una persona: una sola regla para el mapa, el encuadre, la línea de tiempo y la ficha del lugar
// ---------------------------------------------------------------------------
/** ¿Estuvo la persona en el lugar del suceso? Sin `presentes`, los datos dicen que estaban todos los que nombra. */
const estuvo = (e, id) => !e.presentes || e.presentes.includes(id);
/** ¿Es suyo el suceso? Si estuvo, si tuvo un papel en él (nació, murió, habló, escribió) o si pasa en un sitio que el
    texto no nombra (`presentes` vacío). Un suceso que solo la nombra no: la profecía de Isaías sobre Ciro no es de la vida
    de Ciro. */
const suyo = (e, id) => (e.personas || []).includes(id) && (estuvo(e, id) || !!e.roles?.[id] || !e.presentes.length);
const GOBIERNAN = new Set(['rey', 'emperador', 'gobernador']);   // los periodos en los que gobernó; un sumo sacerdote tuvo un cargo
const LAZOS = new Map();         // persona → { D, detalle, out }: los cargos y las referencias llegan con el detalle
/** Lo que une a una persona con cada lugar, y nada más: vivió, nació o murió allí, lo gobernó o tuvo allí un cargo, un viaje suyo para allí,
    estuvo en un suceso que pasó allí, o escribió, llevó o recibió una carta allí. No cuenta que un suceso la nombre, ni que
    el suceso nombre de paso otro lugar, ni el sitio desde el que otro le escribe.
    [{ lugar, texto, fecha, ref, fuentes, sel, fuerte }]; fuerte: por sí solo hace del lugar uno de los principales. */
function lazosLugar(id) {
  const memo = LAZOS.get(id), detalle = BE.chunks?.stamp;
  if (memo?.D === BE.D && memo.detalle === detalle) return memo.out;
  const out = [];
  const poner = (lugar, x) => { if (BE.L[lugar]) out.push({ lugar, ...x }); };
  const DE_SU_VIDA = { vivio_en: BE.t('vivió aquí'), nacio_en: BE.t('nació aquí'), murio_en: BE.t('murió aquí') };
  for (const r of BE.PERS[id]?.relaciones || []) {
    if (r.lugar) poner(r.lugar, { texto: r.verb || DE_SU_VIDA[r.tipo] || '', fecha: r.fecha, ref: r.reference, fuentes: r.fuentes, deducido: !!r.deducido, fuerte: true });
  }
  for (const p of BE.D.periodos || []) {
    if (p.persona === id) for (const l of p.lugares || []) poner(l, { texto: GOBIERNAN.has(p.tipo) ? BE.t('lo gobernó: {periodo}', { periodo: p.nombre }) : BE.t('su cargo aquí: {cargo}', { cargo: p.nombre }), fecha: p.fecha, fuentes: p.fuentes, sel: `periodo:${p.id}`, fuerte: true });
  }
  for (const o of BE.PERS[id]?.offices || []) {
    if (o.place && !String(o.origin || '').startsWith('period:')) poner(o.place, { texto: BE.t('su cargo aquí: {cargo}', { cargo: o.es || o.office }), fecha: o.date, fuentes: o.sources, deducido: !!o.inferred, fuerte: true });
  }
  for (const v of BE.D.viajes || []) {
    if (BE.duenoViaje(v) !== id && !BE.acompanantes(v).includes(id)) continue;
    // De un viaje ajeno, solo las paradas de su tramo: Lucas no estuvo en Atenas aunque vaya en el segundo viaje.
    for (const p of v.paradas || []) {
      if (BE.duenoViaje(v) === id || BE.acompanantes(v, p.orden).includes(id)) poner(p.lugar, { texto: p.pass_by ? BE.t('person.passBy', 'de paso en un viaje: {viaje}', { viaje: v.nombre }) : BE.t('parada de un viaje: {viaje}', { viaje: v.nombre }), fecha: p.fecha || v.fecha, ref: p.referencia, fuentes: p.fuentes || v.fuentes, sel: `viaje:${v.id}` });
    }
  }
  for (const e of BE.eventsForPerson(id)) {
    // Solo el primer lugar: es donde ocurre lo principal. Quien nace o muere en otro sitio lo dice en su papel.
    const papel = e.roles?.[id], l = papel?.place || (estuvo(e, id) ? e.lugares?.[0] : null);
    poner(l, { texto: e.titulo, fecha: papel?.date || e.fecha, ref: (e.pasajes || []).join('; '), fuentes: e.fuentes, sel: `evento:${e.id}`, fuerte: papel?.role === 'born' || papel?.role === 'died' });
  }
  for (const c of BE.D.cartas || []) {
    const escribe = (c.escritor || 'pablo') === id, lleva = (c.portadores || []).includes(id), recibe = (c.destinatarios?.personas || []).includes(id);
    if (!escribe && !lleva && !recibe) continue;
    const x = { fecha: c.fecha, ref: c.referencia, fuentes: c.fuentes, sel: `carta:${c.id}` };
    // Quien la recibe está al final, no donde se escribió: Filemón no estuvo en Roma.
    if (escribe || lleva) for (const l of BE.origenesCarta(c)) poner(l, { ...x, texto: BE.t(escribe ? 'desde aquí escribió {carta}' : 'desde aquí llevó {carta}', { carta: c.libro }), fuerte: escribe && BE.origenesCarta(c).length === 1 });
    for (const l of BE.destinosCarta(c)) poner(l, { ...x, texto: BE.t(escribe ? 'aquí envió {carta}' : lleva ? 'hasta aquí llevó {carta}' : 'aquí recibió {carta}', { carta: c.libro }) });
  }
  LAZOS.set(id, { D: BE.D, detalle, out });
  return out;
}
/** Los lugares principales de una persona: con un lazo fuerte o con tres lazos o más. Los demás se ven más suaves. Si no hay
    ninguno, lo son todos. */
function lugaresPrincipales(lazos) {
  const n = new Map();
  for (const x of lazos) n.set(x.lugar, (n.get(x.lugar) || 0) + (x.fuerte ? 3 : 1));
  const p = [...n].filter(([, k]) => k >= 3).map(([l]) => l);
  return new Set(p.length ? p : n.keys());
}
function implicadosPersona(id, r) {
  const viajes = BE.D.viajes.filter((v) => BE.duenoViaje(v) === id || BE.acompanantes(v).includes(id));
  viajes.forEach((v) => { r.claves.add(`viaje:${v.id}`); BE.P.filter((s) => s.viaje === v && (BE.duenoViaje(v) === id || BE.acompanantes(v, s.p.orden).includes(id))).forEach((s) => r.claves.add(`parada:${s.key}`)); });
  BE.D.cartas.filter((c) => c.escritor === id || (!c.escritor && id === 'pablo') || (c.portadores || []).includes(id) || (c.destinatarios?.personas || []).includes(id)).forEach((c) => r.claves.add(`carta:${c.id}`));
  (BE.D.periodos || []).filter((p) => p.persona === id).forEach((p) => r.claves.add(`periodo:${p.id}`));
  const mentions = BE.eventsForPerson(id);
  const eventos = mentions.filter((e) => suyo(e, id));
  // De quien solo se habla (nadie dice que estuviera en nada), los sucesos que la nombran: es todo lo que hay.
  (eventos.length || r.claves.size ? eventos : mentions).forEach((e) => r.claves.add(`evento:${e.id}`));
  const lazos = lazosLugar(id);
  lazos.forEach((x) => r.lugares.add(x.lugar));
  r.principales = lugaresPrincipales(lazos);
}
/** Abierta una persona, al tocar uno de sus lugares la ficha dice primero qué los une: hasta cinco lazos, los fuertes antes. */
function lazoHtml(id, lugar) {
  const xs = lazosLugar(id).filter((x) => x.lugar === lugar);
  if (!xs.length) return '';
  const vistos = new Set();
  const orden = xs.filter((x) => { const k = `${x.texto}|${x.sel}`; return !vistos.has(k) && vistos.add(k); })
    .sort((a, b) => !!b.fuerte - !!a.fuerte || (tramo(a.fecha)?.[0] ?? 1e9) - (tramo(b.fecha)?.[0] ?? 1e9));
  const fila = (x) => `<li>${x.sel ? `<button type="button" class="enlace-titulo" data-sel="${esc(x.sel)}">${esc(x.texto)}</button>` : `<b>${esc(x.texto)}</b>`}${x.deducido ? ` ${etiquetaDeducido}` : ''}
    <span class="rel-meta">${x.fecha ? esc(textoFecha(x)) : ''}${x.fecha && chipsRef(x) ? ' · ' : ''}${chipsRef(x)}</span></li>`;
  return `<section class="be-card ficha-sec lazo-lugar"><div class="be-card__pad"><h3 class="be-card__eyebrow">${esc(BE.t('{persona} y este lugar', { persona: BE.PERS[id].nombre }))} <b class="cuenta">${orden.length}</b></h3>
    <ul class="relaciones">${orden.slice(0, 5).map(fila).join('')}</ul>
    <button type="button" class="enlace-texto" data-sel="persona:${esc(id)}">${esc(BE.t('Volver a {persona}', { persona: BE.PERS[id].nombre }))}</button></div></section>`;
}
/** Como en v0: salta a lo primero que implica. Si en ese momento los datos no la sitúan en ningún sitio (Pedro en los
    primeros discípulos, sin lugar con punto) y tiene estancias, salta a la primera, para que la bandera y «Mientras
    tanto» arranquen situándola. Si no implica nada con fecha, a su primera estancia (Sara, Taré), al principio de su
    actividad conocida o, si no tiene, al principio de lo que abarca el libro que la cuenta. */
function momentoPersona(id, related) {
  // Como un lugar: si la fecha que ya hay es de su vida y se sabe dónde estaba, se queda; también la de quien no tiene
  // ninguna estancia (Loida). Al venir de la portada nadie ha elegido esa fecha (portada.js pone BE.E.fromStart), y va a
  // su propio tiempo.
  const suya = tramo(BE.PERS[id].fecha), viva = !!suya && E.t >= suya[0] && E.t < suya[1];
  if (!E.fromStart && (!suya || viva)) {
    if (BE.donde?.(id, E.t)) return null;
    const suyas = id === 'pablo' ? [] : BE.estancias?.(id) || [];
    if (viva && !suyas.length) return null;
    // Un hueco de semanas entre dos estancias (Jeremías a mitad de 607) no lo manda a otra época: al momento más cercano
    // del mismo año en el que se sabe dónde estaba.
    const cerca = viva ? suyas.map((s) => (E.t < s.a ? Math.min(s.a + 0.001, (s.a + s.b) / 2) : Math.max(s.b - 0.001, (s.a + s.b) / 2)))
      .filter((t) => Math.floor(t) === Math.floor(E.t)).sort((a, b) => Math.abs(a - E.t) - Math.abs(b - E.t))[0] : null;
    if (cerca != null) return cerca;
  }
  const r = related || BE.implicados({ tipo: 'persona', id });
  const ts = [];
  for (const k of r.claves) { const i = k.indexOf(':'); const x = BE.tipo(k.slice(0, i))?.momentoImplicado?.(k.slice(i + 1)); if (x != null) ts.push(x); }
  const est = id === 'pablo' ? [] : BE.estancias?.(id) || [];
  const enEstancia = (s) => (s.b - s.a < 1 ? (s.a + s.b) / 2 : s.a + 0.01);
  if (ts.length) {
    const t = Math.min(...ts);
    return est.length && !BE.donde?.(id, t) ? enEstancia(est[0]) : t;
  }
  if (est.length) return enEstancia(est[0]);
  const tr = tramo(BE.PERS[id].fecha);
  if (tr) return tr[0] + 0.01;
  // Sin nada fechado (los jueces): al principio del tiempo que abarca el libro del primer capítulo que la cuenta.
  // Sus fuentes llegan con el detalle; hasta entonces el núcleo trae ese libro (`first_book`, scripts/build.py).
  const p = BE.PERS[id];
  for (const f of p.fuentes || (p.first_book ? [`${p.first_book}-1`] : [])) {
    const m = /^(.+)-\d+$/.exec(f), lib = m && (BE.LIBROS || []).find((l) => l.slug === m[1]);
    const ab = lib?.abarca && tramo(lib.abarca);
    if (ab) return ab[0] + 0.01;
  }
  return null;
}

let searchIndex;
function searchablePeople() {
  const language = BE.idioma?.current, detail = `${BE.chunks.loaded.length}|${BE.chunks.stamp}`;   // a card of its own also brings names
  if (searchIndex?.source !== BE.PERS || searchIndex.language !== language || searchIndex.detail !== detail) {
    const counts = new Map();
    const people = Object.values(BE.PERS).map(person => {
      const key = BE.norm(person.nombre);
      counts.set(key, (counts.get(key) || 0) + 1);
      return { person, key, names: [person.nombre, ...(person.nombres || []).map(n => n.nombre), ...(person.otros_nombres || []), ...(person._es || [])],
        // Quién es, para buscarla sin su nombre («madre de Timoteo»): llega con el detalle.
        about: [person.desambiguacion, person.resumen?.split(/[.;:]/, 1)[0]].filter(Boolean) };
    });
    searchIndex = { source: BE.PERS, language, detail, people, counts };
  }
  return searchIndex;
}

BE.tipo('persona', {
  nodo: 'persona',
  existe: (id) => !!BE.PERS[id],
  nombre: (id) => BE.PERS[id].nombre,
  implicados: implicadosPersona,
  momento: momentoPersona,
  ficha: fichaPersona,
  details: personDetails,
  // G-12: los homónimos salen separados, cada uno con lo que lo distingue y cuántos comparten el nombre.
  buscar(q, nq, puntuar) {
    const out = [];
    const { people, counts } = searchablePeople();
    for (const { person: p, key, names, about } of people) {
      const pp = puntuar(names, null, () => about);
      if (!pp) continue;
      const n = counts.get(key);
      out.push({ grupo: 'Personas', sel: { tipo: 'persona', id: p.id }, titulo: p.nombre, meta: p.desambiguacion || p.resumen || '', puntos: pp, etiqueta: n > 1 ? `${n} con este nombre` : '' });
    }
    return out;
  },
});

Object.assign(BE, { aristas, lazosLugar, lazoHtml, familia, sucesion, gruposRelacion, vigencia, tramoAbierto, lugarActual, textoFechaArista: textoFecha, nombreDeSel: nombreDe });
})();
