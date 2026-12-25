/* biblical-atlas · recorridos guiados (pantalla 14, A-01) con sus preguntas de repaso (A-04) y su hoja de impresión
   (A-16); modo presentación (A-11), modo reunión (D-02), letra grande (D-11) y movimiento reducido (D-10), con el menú
   «Estudio» de la barra superior, que abre también la lectura, el grafo y la conexión. Y «Compartir o imprimir», el mismo
   botón en la lectura y en los recorridos (BE.shareButton).
   Dueño durante el reparto: app-estudio. */
'use strict';
(() => {
const BE = window.BE;
const { E, esc, $, EXTERNO, fmtAnio, fechaCorta } = BE;

const busca = (id) => (BE.D.recorridos || []).find((r) => r.id === id);
const CLAVE_PASO = 'biblical-atlas:recorrido:';
// marcoLlegada: el encuadre guardado de la entrada a la que se acaba de llegar (Atrás, Adelante, una recarga), solo
// hasta el siguiente fotograma, el que abre el recorrido (seguirSeleccion). conEscala: la dirección que se acaba de leer
// trae su escala (v), y se respeta. escalaAntes: lo que abarcaba la línea antes de un recorrido día a día.
const R = { id: null, paso: 0, pasoHash: null, marcoLlegada: null, respuestas: {}, marcas: [], conEscala: false, conFecha: false, escalaAntes: null, enfocar: false };
const pasoDe = (id) => (R.id === id ? R.paso : (R.pasoHash ?? guardado(id)));
// El paso guardado es un entero desde 0; un valor que no es un número (una copia estropeada) cuenta como el primero.
// Quien lo usa lo recorta al número de paradas.
function guardado(id) {
  try {
    const n = Number(localStorage.getItem(CLAVE_PASO + id));
    return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  } catch { return 0; }
}
function guardar() { try { localStorage.setItem(CLAVE_PASO + R.id, String(R.paso)); } catch { /* sin almacenamiento */ } }

/** Cuándo pone la línea la selección de una parada, [desde, hasta), si es un suceso o una carta; null en lo demás, que
    no tiene un momento propio. */
function ventanaParada(p) {
  const s = BE.parseSel(p.sel), o = BE.objetoSel?.(s);
  if (!o) return null;
  return s.tipo === 'evento' ? BE.ventanaEvento(o) : s.tipo === 'carta' ? BE.ventanaCarta(o) : null;
}
/** La fecha de una parada que es un suceso o una carta cae dentro de él: si no, la barra decía un día y la ficha otro, y
    el mapa contaba lo de antes. La que cae fuera pasa al borde más cercano, un poco adentro. Se hace una vez, al llegar
    los datos: la ficha, el mapa, la dirección y la hoja de impresión leen todos la misma. */
function ajustarFechas(D = BE.D) {
  for (const rc of D.recorridos || []) {
    for (const p of rc.paradas || []) {
      const w = ventanaParada(p);
      if (!w || !(w[1] > w[0]) || (p.t >= w[0] && p.t < w[1])) continue;
      const m = (w[1] - w[0]) * 0.1;
      p.t = p.t < w[0] ? w[0] + m : w[1] - m;
    }
  }
}
/** ¿Cuenta el recorrido día a día? Todas sus paradas son sucesos de un día («La última semana de Jesús»). */
const diaADia = (rc) => !!rc.paradas.length && rc.paradas.every((p) => {
  const w = BE.parseSel(p.sel)?.tipo === 'evento' && ventanaParada(p);
  return !!w && w[1] - w[0] < 1.5 * BE.DIA;
});
// La escala «Días» de la línea (linea.js) y el tramo desde el que la barra ya no dice el día.
const ESCALA_DIAS = 0.12, SIN_DIA = 0.35;
/** Un recorrido día a día se abre a escala de días; al pasar de él a otro que no lo es, o al salir, vuelve la escala de antes. */
function ponerEscala(rc) {
  const s = E.vista[1] - E.vista[0], dias = diaADia(rc);
  if (dias && s >= SIN_DIA) { R.escalaAntes = s; ancho(ESCALA_DIAS); }
  else if (!dias) volverEscala();
}
/** Vuelve a lo que abarcaba la línea antes del recorrido día a día, si nadie la ha ensanchado ya a mano. */
function volverEscala() {
  if (R.escalaAntes && E.vista[1] - E.vista[0] < SIN_DIA) { ancho(R.escalaAntes); BE.asegurarVisible(E.t, true); }
  R.escalaAntes = null;
}
function ancho(s) {
  E.vista = [E.vista[0], E.vista[0] + s];   // irA la centra en la parada
  BE.sucio.linea = true;
}

/** Un mes hebreo con los nuestros al lado: «tisri de 537 a.e.c. (septiembre u octubre)». Si el texto ya nombra uno de los
    nuestros («3 de adar… (probablemente 6 de marzo)»), se queda como está. */
function withOurMonth(text) {
  const months = BE.D.calendario?.meses || [], plain = text.toLowerCase();
  if (months.some((m) => (m.equivale || '').split('-').some((x) => x && plain.includes(x)))) return text;
  for (const m of months) {
    const name = (m.nombres || []).map((n) => n.nombre.toLowerCase()).find((n) => new RegExp(`(^|[^\\p{L}])${n}(?!\\p{L})`, 'u').test(plain));
    if (!name || !m.equivale) continue;
    const [a, b] = m.equivale.split('-');
    const ours = b ? BE.t('tour.monthPair', '{a} o {b}', { a, b }).replace(/ o (?=o)/, ' u ') : a;
    if (text.endsWith(')')) return `${text.slice(0, -1)}, ${ours})`;
    const year = /\d+ (?:a\.)?e\.c\./.exec(text), at = year ? year.index + year[0].length : text.length;
    return `${text.slice(0, at)} (${ours})${text.slice(at)}`;
  }
  return text;
}
const stopName = (p) => { const s = BE.parseSel(p.sel); return s ? BE.nombreSel(s) : p.sel; };
/** Texto de la fecha de una parada: la de su selección si la tiene; si no, el año de la parada. */
function fechaParada(p) {
  const o = BE.objetoSel?.(BE.parseSel(p.sel));
  return o?.fecha?.texto ? withOurMonth(o.fecha.texto) : fmtAnio(Math.floor(p.t));
}
function lugaresParada(p) {
  const s = BE.parseSel(p.sel);
  if (!s) return [];
  if (s.tipo === 'lugar') return [s.id];
  return [...BE.implicados(s).lugares].filter((x) => BE.L[x]);
}
/** Los libros que cita una parada, en el orden en que los cita. */
const librosDe = (p) => [...new Set(BE.citas((p.pasajes || []).join('; ')).map((c) => c.libro.nombre))];

function fichaRecorrido(id) {
  const rc = busca(id);
  const n = rc.paradas.length;
  const i = Math.min(R.id === id ? R.paso : guardado(id), n - 1);
  const p = rc.paradas[i];
  const s = BE.parseSel(p.sel);
  const titulo = stopName(p);
  const q = p.pregunta;
  const resp = R.respuestas[`${id}/${i}`];
  const cita0 = BE.citas((p.pasajes || []).join('; '))[0];
  // El nombre del recorrido y «3 de 11» están en la barra de lo que sigues (follow.js).
  const kind = [BE.t('tour.kind', 'Recorrido guiado'), librosDe(p).join(', ')].filter(Boolean).join(' · '), note = i === 0 ? reviewNote(rc) : '';
  return `<div class="card-tools recorrido-tools">
      ${BE.notes?.pencilForSel({ tipo: 'recorrido', id }) || ''}
      <button type="button" class="be-btn be-btn--sm cerrar-ficha" data-recorrido-salir>Salir y explorar <span aria-hidden="true">×</span></button>
    </div>
    <section class="be-card recorrido"><div class="be-card__pad">
      <div class="be-card__eyebrow${note ? '' : ' recorrido-cuenta'}"><span><span class="recorrido-cuenta">${esc(kind)}${note ? ' · ' : ''}</span>${esc(note)}</span></div>
      <div class="parada-cab"><span class="be-num parada-num">${i + 1}</span><div><h2 class="be-card__title">${s ? `<button type="button" class="enlace-titulo" data-foco="titulo" data-sel="${esc(p.sel)}" title="Abrir su ficha">${esc(titulo)}</button>` : esc(titulo)}</h2>
        <span class="be-chrono be-chrono--tnm">${esc(fechaParada(p))}</span></div></div>
      <p class="recorrido-texto">${esc(p.texto)}</p>
      ${(p.pasajes || []).length ? `<div class="fila-chips"><span class="be-muted">Lee el relato:</span>${BE.chipsCitas(p.pasajes.join('; '))}${cita0 ? `<a class="be-wol" href="${BE.urlCita(cita0)}" ${EXTERNO}>Leer ${esc(cita0.texto)} en jw.org</a>` : ''}</div>` : ''}
      ${p.no_sabemos ? `<div class="be-note be-note--uncertain"><span aria-hidden="true">?</span><span><b>Qué no sabemos.</b> ${esc(p.no_sabemos)}</span></div>` : ''}
    </div></section>
    ${q ? `<section class="be-card ficha-sec pregunta"><div class="be-card__pad"><h3 class="be-card__eyebrow">Pregunta de repaso</h3>
      <p class="pregunta-texto">${esc(q.texto)}</p>
      <div class="opciones" role="group" aria-label="Opciones">${q.opciones.map((o) => `<button type="button" class="opcion${resp === o ? (o === q.respuesta ? ' opcion--bien' : ' opcion--elegida') : ''}${resp && o === q.respuesta ? ' opcion--correcta' : ''}" data-recorrido-respuesta="${esc(o)}" aria-pressed="${resp === o}">${esc(o)}</button>`).join('')}</div>
      ${resp ? `<p class="explicacion" role="status"><b>${resp === q.respuesta ? 'Correcto.' : `La respuesta es ${esc(q.respuesta)}.`}</b> ${esc(q.explicacion)}</p>` : '<p class="be-muted">Nada se puntúa ni se envía: la respuesta sale al elegir.</p>'}
    </div></section>` : ''}
    ${i === n - 1 ? `<section class="be-card ficha-sec"><div class="be-card__pad"><h3 class="be-card__eyebrow">${esc(BE.t('tour.earlierStops', 'Las paradas de antes'))}</h3>
      <ol class="resumen-recorrido">${rc.paradas.slice(0, -1).map((x, k) => `<li><button type="button" class="enlace-texto" data-recorrido-ir="${k}"><span class="be-chrono be-chrono--tnm">${esc(fmtAnio(Math.floor(x.t)))}</span> ${esc(stopName(x))}</button></li>`).join('')}</ol>
      ${rc.paradas.some((x) => x.pregunta) ? '<button type="button" class="be-btn be-btn--sm be-btn--ghost" data-recorrido-repasar>Repasar las preguntas</button>' : ''}
      ${(BE.D.recorridos || []).filter((x) => x.id !== id).length ? `<h4 class="subgrupo">Otros recorridos</h4><div class="be-list">${BE.D.recorridos.filter((x) => x.id !== id).map((x) => BE.botonSel(`recorrido:${x.id}`, x.titulo, `${x.paradas.length} paradas`)).join('')}</div>` : ''}
    </div></section>` : ''}
    ${BE.porQueHtml(rc)}`;
}

function marcas() {
  for (const m of R.marcas) m.remove();
  R.marcas = [];
  const rc = R.id && busca(R.id);
  const map = BE.mapa.gl, ML = window.maplibregl;
  if (!rc || !map || !ML?.Marker) return;
  const por = new Map();
  rc.paradas.forEach((p, k) => { const l = lugaresParada(p).find((x) => BE.L[x].lat != null); if (l) { if (!por.has(l)) por.set(l, []); por.get(l).push(k); } });
  for (const [l, ks] of por) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `marca-num${ks.includes(R.paso) ? ' marca-num--activa' : ''}${ks.every((k) => k < R.paso) ? ' marca-num--vista' : ''}`;
    el.textContent = ks.length > 3 ? BE.t('{n} paradas', { n: ks.length }) : ks.map((k) => k + 1).join('·');
    el.dataset.lugar = l;   // mapa.js reparte el número anclado en su lugar exacto
    el.setAttribute('aria-label', `Parada ${ks.map((k) => k + 1).join(' y ')}: ${BE.L[l].nombre}`);
    el.addEventListener('click', (ev) => { ev.stopPropagation(); irA(ks.includes(R.paso) ? R.paso : ks[0]); });
    R.marcas.push(new ML.Marker({ element: el, anchor: 'bottom', offset: [0, -14] }).setLngLat([BE.L[l].lon, BE.L[l].lat]).addTo(map));
  }
}

/** Lo que encuadra la parada i: en la primera, todas las paradas del recorrido; en las demás, la parada con la de antes
    y la de después, para que se vea de dónde viene y adónde va aunque el mapa sea bajo. En la primera no cuenta un lugar
    de ubicación desconocida (sus candidatos) de otra parada: los tres de Emaús, al oeste, alejaban de Jerusalén «La
    última semana». Se encuadran al llegar a su parada o a la de al lado. */
function encuadreParada(rc, i) {
  const ks = i === 0 ? rc.paradas.map((_, k) => k) : [i - 1, i, i + 1];
  const ids = [...new Set(ks.flatMap((k) => (rc.paradas[k] ? lugaresParada(rc.paradas[k]) : [])))];
  if (i !== 0) return ids;
  const propios = new Set(lugaresParada(rc.paradas[0]));
  const conocidos = ids.filter((id) => propios.has(id) || !BE.candidatosDe?.(BE.L[id]));
  return conocidos.length ? conocidos : ids;
}
/** Va a la parada i: cursor, mapa (su lugar resaltado y, si encuadrar, encuadrado con sus vecinas), ficha y dirección.
    Con `fecha: false` (la dirección trae la suya) el cursor se queda donde está, salvo que sea la de la parada, que la
    dirección redondea. `entrada`: es la parada con que se abre el recorrido, y «Antes: …» sigue en la barra. */
function irA(i, { historia = true, encuadrar = true, fecha = true, entrada = false } = {}) {
  const rc = busca(R.id);
  if (!rc) return;
  i = Math.max(0, Math.min(rc.paradas.length - 1, i));
  // The step the playback has just made may not have its address yet: it is written before leaving it, and Back returns to it.
  if (historia && i !== R.paso) { BE.escribirHash(); BE.historia?.marcar(); }
  R.paso = i;
  guardar();
  const p = rc.paradas[i];
  if (fecha || Math.abs(E.t - p.t) < 1e-4) BE.setT(p.t, { propio: !entrada });
  BE.asegurarVisible(BE.E.t, true);
  const ls = lugaresParada(p);
  // La parada de antes y la de después se nombran siempre, detrás de esta (mapa.js, vecinosEnFoco).
  const vecinos = [i - 1, i + 1].flatMap((k) => (rc.paradas[k] ? lugaresParada(rc.paradas[k]) : []));
  BE.mapa.resaltar(ls.length ? ls : null, vecinos);
  if (encuadrar) frameStop(rc, i);
  BE.pintarPanel(true);
  marcas();
  BE.guardarHash();
}
/** With less movement, the map goes to the stop at once. */
function frameStop(tour, i) {
  const places = encuadreParada(tour, i);
  if (places.length) BE.mapa.encuadrar(places, BE.reducido() ? { duracion: 0 } : {});
}
/** Se llama en cada fotograma: entra o sale del recorrido según la selección. */
function seguirSeleccion() {
  const marco = R.marcoLlegada, conEscala = R.conEscala, conFecha = R.conFecha;
  R.marcoLlegada = null; R.conEscala = R.conFecha = false;
  const id = E.sel?.tipo === 'recorrido' ? E.sel.id : null;
  if (id === R.id) { enfocar(); return; }
  if (R.id) BE.mapa.resaltar(null);
  R.id = id;
  if (id) {
    BE.estudio?.abrirSolo?.('recorrido');   // el recorrido lleva su propio mapa: se cierran grafo, conexión y lectura
    // Without a stop it is a story that starts; with one, the way back to it (Back, a reload, its bar over one of its cards).
    if (R.pasoHash == null) BE.foldLine();
    const rc = busca(id);
    R.paso = Math.min(rc.paradas.length - 1, R.pasoHash ?? guardado(id));
    R.pasoHash = null;
    if (conEscala) R.escalaAntes = null; else ponerEscala(rc);
    // Al llegar a una entrada que guarda su encuadre, el mapa se queda como se dejó, no en el de la parada.
    irA(R.paso, { historia: false, encuadrar: !marco, fecha: !conFecha, entrada: true });
    if (marco) BE.mapa.ponerMarco(marco);
  } else {
    if (conEscala) R.escalaAntes = null; else volverEscala();   // una dirección con su escala (Atrás) la conserva
    marcas();
  }
  enfocar();
}
/** Un recorrido abierto desde el menú, que se cierra y suelta el foco, lo pone en «parada siguiente», en la barra de lo que
    sigues. Así las flechas pasan de parada. Se espera a la barra mientras nadie ponga el foco en otro sitio. */
function focusNext() { R.enfocar = true; }
function enfocar() {
  if (!R.enfocar) return;
  // El botón pulsado del menú, ya escondido, puede tener el foco hasta que se pinte el fotograma.
  const a = document.activeElement, libre = !a || a === document.body || !a.checkVisibility();
  if (!R.id || !libre) { R.enfocar = false; return; }
  // En la última parada no hay siguiente, y queda el nombre.
  const b = [...document.querySelectorAll('#follow [data-follow="1"], #follow [data-follow="list"]')].sort((x, y) => x.disabled - y.disabled || (y.dataset.follow === '1') - (x.dataset.follow === '1'))[0];
  if (b?.checkVisibility()) { R.enfocar = false; b.focus({ preventScroll: true }); }
}
/** Lo que lleva la barra de lo que sigues (follow.js): el recorrido abierto o, con `id`, uno del que se abrió una ficha. */
function followed(id = E.sel.id) {
  const rc = busca(id);
  return rc && { kind: 'tour', id, sel: { tipo: 'recorrido', id }, name: rc.titulo, at: Math.min(pasoDe(id), rc.paradas.length - 1), total: rc.paradas.length,
    items: rc.paradas.map((p, k) => ({ n: k + 1, name: stopName(p), meta: fmtAnio(Math.floor(p.t)), t: p.t })),
    go(k, auto) {
      if (R.id === id && E.sel?.id === id) { irA(k, { historia: !auto }); return; }
      R.pasoHash = k;
      BE.seleccionar({ tipo: 'recorrido', id }, { mover: false, encuadrar: false });
    } };
}

// ---------------------------------------------------------------------------
// Hoja de impresión (A-16): la historia, las fechas en su escala, las referencias y las preguntas con su respuesta
// ---------------------------------------------------------------------------
// Browser print uses the current view. Only a completed sheet takes its place, for one dialog.
function printSheet(sheet) {
  sheet.classList.add('print-ready');
  window.addEventListener('afterprint', () => sheet.remove(), { once: true });
  window.print();
}
/** Las posiciones `xs`, apartadas lo justo para que entre dos vecinas quede `gap`, sin salir de [lo, hi]. */
function spread(xs, gap, lo, hi) {
  const order = xs.map((_, k) => k).sort((a, b) => xs[a] - xs[b] || a - b), out = [...xs];
  gap = Math.min(gap, (hi - lo) / Math.max(1, xs.length - 1));
  order.forEach((k, j) => { out[k] = Math.max(out[k], lo + j * gap, j ? out[order[j - 1]] + gap : lo); });
  order.reverse().forEach((k, j) => { out[k] = Math.min(out[k], j ? out[order[j - 1]] - gap : hi); });
  return out;
}
function hojaImpresion(id) {
  const rc = busca(id);
  const ts = rc.paradas.map((p) => p.t);
  const a = Math.min(...ts), z = Math.max(...ts), ancho = Math.max(1, z - a);
  // Los años van alternos, arriba y abajo: 38 entre dos puntos dejan 76 a cada año, que mide unos 60.
  const xs = spread(ts.map((t) => 40 + ((t - a) / ancho) * 920), 38, 40, 960);
  const escala = `<svg class="hoja-escala" viewBox="0 0 1000 60" aria-hidden="true"><line x1="20" y1="30" x2="980" y2="30"/>${rc.paradas.map((p, k) => `<circle cx="${xs[k]}" cy="30" r="9"/><text x="${xs[k]}" y="34">${k + 1}</text><text class="hoja-anio" x="${xs[k]}" y="${k % 2 ? 56 : 12}">${esc(fmtAnio(Math.floor(p.t)))}</text>`).join('')}</svg>`;
  const qs = rc.paradas.map((p, k) => ({ q: p.pregunta, stop: BE.t('tour.stopNumber', 'Parada {n}.', { n: k + 1 }) })).filter((x) => x.q);
  const url = BE.direccionPublica().split('#')[0] + `#sel=recorrido:${rc.id}&paso=1`;   // desde el principio, no desde la parada de ahora
  let h = document.getElementById('hoja-recorrido');
  if (!h) { h = document.createElement('div'); h.id = 'hoja-recorrido'; h.className = 'hoja-impresion'; document.body.appendChild(h); }
  h.innerHTML = `<h1>${esc(rc.titulo)}</h1>${rc.resumen ? `<p>${esc(rc.resumen)}</p>` : ''}
    <p class="hoja-meta">${rc.paradas.length} paradas · ${esc(fechaCorta({ desde: Math.floor(a), hasta: Math.floor(z) }))} · fechas según la Traducción del Nuevo Mundo · biblical-atlas</p>
    ${escala}
    <ol class="hoja-paradas">${rc.paradas.map((p) => { const s = BE.parseSel(p.sel); return `<li><b>${esc(s ? BE.nombreSel(s) : p.sel)}</b> <span class="hoja-fecha">${esc(fechaParada(p))}</span><br>${esc(p.texto)}${(p.pasajes || []).length ? `<br><i>${esc(p.pasajes.join('; '))}</i>` : ''}${p.no_sabemos ? `<br>No sabemos: ${esc(p.no_sabemos)}` : ''}</li>`; }).join('')}</ol>
    ${qs.length ? `<h2>Preguntas</h2><ul class="hoja-preguntas">${qs.map(({ q, stop }) => `<li><b>${esc(stop)}</b> ${esc(q.texto)} <span class="hoja-opciones">(${esc(q.opciones.join(' · '))})</span></li>`).join('')}</ul>` : ''}
    <p class="hoja-meta">El relato se lee en jw.org. Vista en línea: ${esc(url)}</p>
    ${qs.length ? `<section class="hoja-respuestas"><h2>Respuestas</h2><ul>${qs.map(({ q, stop }) => `<li><b>${esc(stop)} ${esc(q.respuesta)}.</b> ${esc(q.explicacion)}</li>`).join('')}</ul></section>` : ''}`;
  printSheet(h);
}

// ---------------------------------------------------------------------------
// «Compartir o imprimir»: el mismo botón arriba de la lectura y de la lectura de la semana, y al pie de la parada de un recorrido
// ---------------------------------------------------------------------------
function shareButton() {
  return `<button type="button" class="be-btn be-btn--sm share-button" data-share-view aria-haspopup="menu" aria-expanded="false">${esc(BE.t('share.menuLabel', 'Compartir o imprimir'))}</button>`;
}
/** La misma cita que «Citar» en una ficha: resumen, referencias, fuentes y dirección. */
async function copyQuote(sel) {
  BE.escribirHash();   // la cita lleva la dirección de la vista de ahora
  try {
    await navigator.clipboard.writeText(BE.textoCita(sel));
    BE.avisar(BE.t('share.quoteCopied', 'Cita copiada: resumen, referencias, fuente y enlace.'));
  } catch { BE.avisar(BE.t('share.quoteFailed', 'Este navegador no ha dejado copiar la cita.')); }
}
function openShare(button) {
  if (button.closest('#vista-lectura')) BE.shareMenu(button, { link: true, quote: () => copyQuote(BE.lectura.current), print: () => BE.week.print() });
  else BE.shareMenu(button, { link: true, quote: () => copyQuote(BE.parseSel(busca(R.id).paradas[R.paso].sel) || E.sel), print: () => hojaImpresion(R.id), present: () => presentar(true) });
}

// ---------------------------------------------------------------------------
// Presentación (A-11), reunión (D-02), letra grande (D-11)
// ---------------------------------------------------------------------------
const PREF = 'biblical-atlas:pref:';
const raiz = document.documentElement;
function pref(nombre, valor) {
  if (valor === undefined) { try { return localStorage.getItem(PREF + nombre) === '1'; } catch { return false; } }
  try { localStorage.setItem(PREF + nombre, valor ? '1' : '0'); } catch { /* sin almacenamiento */ }
  return valor;
}
function ponerClase(nombre, on) { BE.ponerPreferencia(nombre, on); pintarMenu(); }
function avanzar(d) {
  if (!BE.follow.step(d)) BE.saltar(d);
}
let showed = false;   // the presentation has had something to follow
/** Without its story there is nothing to present, and the page had no tools: it ends there. Behind the landing page, always. */
function endWithStory() {
  if (!raiz.classList.contains('be-presentando')) return;
  if (BE.follow.now) showed = true; else if (showed || BE.portada?.abierta) presentar(false);
}
function presentar(on) {
  raiz.classList.toggle('be-presentando', on);
  if (on) BE.lectura.leaveOnlyReading();   // it hides the bar that has «Salir»
  showed = on && !!BE.follow.now;
  if (on || !BE.nowOpen()) BE.prestarLinea(on);
  // Con `display` y no con `hidden`: `.be-btn` pone el suyo, y el botón se quedaba a la vista empujando el buscador.
  const salida = document.querySelector('.presentar-salir');
  // The button that ends it leaves the page, and the keyboard began again from the top: it goes on from «Estudio».
  const lost = !on && [salida, document.body].includes(document.activeElement);
  if (salida) salida.style.display = on ? '' : 'none';
  if (lost) document.getElementById('estudio-boton').focus();
  // What opened it is hidden now: the keyboard goes on from the step that comes next or, without a story, from «Salir».
  if (on && (document.activeElement === document.body || !document.activeElement.checkVisibility())) {
    ['#follow [data-follow="1"]', '#follow [data-follow="-1"]', '.presentar-salir'].map((q) => document.querySelector(q)).find((b) => b && !b.disabled && b.checkVisibility())?.focus({ preventScroll: true });
  }
  if (on) {
    $('#panel-cuerpo').scrollTop = 0;   // la sala ve el número, la fecha y el título
    raiz.requestFullscreen?.().catch(() => {});
    // Sin teclado, la pista sobra: se sale con el botón «Salir» de la barra.
    if (!matchMedia('(pointer: coarse)').matches) BE.avisar('Presentación: ← y → (o el mando) avanzan; Esc sale.');
  } else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  pintarMenu();
  BE.sucio.linea = BE.sucio.etiquetas = true; BE.programar();
  reframe();
}
/** El mapa cambia de tamaño al entrar en la presentación, al llegar la pantalla completa y al salir: la parada se encuadra otra vez. */
function reframe() {
  const rc = busca(R.id);
  if (!rc) return;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (busca(R.id) !== rc) return;
    BE.mapa.gl?.resize();
    frameStop(rc, R.paso);
  }));
}
/** The menu or the dialog that is open («Estudio», «Compartir o imprimir», «Ayuda», a note): the keys are for it (base.js, OPEN). */
// Of two dialogs, one over the other («Mis notas» and the editor of a note), the upper one covers the page.
const openOnTop = () => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('dialog[open]') || BE.openPopup();
let escapeLeft = -Infinity;   // when Escape was left to that menu
document.addEventListener('fullscreenchange', () => {
  if (!raiz.classList.contains('be-presentando')) return;
  reframe();
  if (document.fullscreenElement) return;
  // With the whole screen, the browser takes Escape for itself and the page only sees this. An open menu still goes first.
  const top = openOnTop();
  // A dialog does not close with a key that a script sends: it gets the «cancel» that Escape gives it, which it can refuse.
  if (top?.matches('dialog')) { if (top.dispatchEvent(new Event('cancel', { cancelable: true }))) top.close(); }
  else if (top) (top.contains(document.activeElement) ? document.activeElement : top).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  else if (performance.now() - escapeLeft > 500) presentar(false);
});
window.addEventListener('keydown', (e) => {
  if (!raiz.classList.contains('be-presentando')) return;
  if (openOnTop()) { if (e.key === 'Escape') escapeLeft = performance.now(); return; }
  // Con Alt, ⌘ o Ctrl las teclas son del navegador (Alt + ←, atrás; Ctrl + Av Pág, otra pestaña).
  if (e.altKey || e.metaKey || e.ctrlKey || e.target.matches?.('input, textarea, select')) return;
  const k = e.key;
  if (['ArrowRight', 'PageDown', 'ArrowDown'].includes(k) || (k === ' ' && !e.target.matches?.('button, a'))) { e.preventDefault(); e.stopImmediatePropagation(); avanzar(1); }
  else if (['ArrowLeft', 'PageUp', 'ArrowUp'].includes(k)) { e.preventDefault(); e.stopImmediatePropagation(); avanzar(-1); }
  else if (k === 'Escape') { e.stopImmediatePropagation(); presentar(false); }
}, true);

// Menú «Estudio» en la barra superior: entra en las vistas de estudio y cambia la forma de ver el sitio.
function reviewNote(tour) {
  const n = tour.paradas.filter((stop) => stop.pregunta).length;
  if (!n) return '';
  return n === 1 ? BE.t('tour.reviewOne', 'Incluye 1 pregunta de repaso.')
    : BE.t('tour.reviewMany', 'Incluye {n} preguntas de repaso.', { n });
}
const menuRow = (id, text, extra = '') => `<button type="button" role="menuitem" data-menu="${id}"${extra}>${esc(text)}</button>`;
/** Una fila que se marca y se desmarca. `clase`: «menu-phone» si solo sale en el teléfono. */
const menuCheck = (id, text, clase = '') => `<button type="button" role="menuitemcheckbox" aria-checked="${raiz.classList.contains(`be-${id === 'presentar' ? 'presentando' : id}`)}" data-menu="${id}"${clase && ` class="${clase}"`}>${esc(text)}</button>`;
/** Diez filas, once en el teléfono: allí la luna no cabe en el mapa y es «Fondo oscuro». «Compartir» la atiende shell.js. */
function pintarMenu() {
  const m = document.getElementById('estudio-menu');
  if (!m) return;
  // Con las letras grandes, el menú no cabe entero en un teléfono bajo: se desplaza por dentro.
  Object.assign(m.style, { maxHeight: 'calc(100dvh - var(--topbar-h) - 12px)', overflowY: 'auto' });
  m.innerHTML = `${BE.week?.menuItem() ?? ''}
    ${menuRow('recorridos', BE.t('menu.tours', 'Recorridos guiados'))}
    ${menuRow('lectura', BE.t('El capítulo en el mapa'))}
    ${menuRow('conexion', BE.t('menu.related', '¿Cómo se relacionan dos?'))}
    ${menuRow('notas', BE.t('menu.notes', 'Mis notas'))}
    ${menuCheck('letra-grande', BE.t('menu.largeText', 'Letra grande'))}
    ${menuCheck('reunion', BE.t('menu.dark', 'Fondo oscuro'), 'menu-phone')}
    ${menuCheck('presentar', BE.t('share.present', 'Presentar'))}
    ${menuRow('compartir', BE.t('shell.shareView', 'Compartir'))}
    ${menuRow('ayuda', BE.t('menu.help', 'Ayuda: signos, fechas y teclas'))}
    ${BE.idioma?.menuItem() ?? ''}`;
}
const menuRows = () => [...document.querySelectorAll('#estudio-menu [role^="menuitem"]')].filter((x) => x.checkVisibility());
function menu(abrir) {
  const b = document.getElementById('estudio-boton'), m = document.getElementById('estudio-menu');
  m.hidden = !abrir;
  b.setAttribute('aria-expanded', String(abrir));
  if (abrir) { pintarMenu(); menuRows()[0]?.focus(); }
}
/** El capítulo de lo que está abierto: el de la ficha, el primero que cita, el de la parada o el suceso más cercanos al
    cursor de un lugar o de una persona, o el primer pasaje que enseña la ficha. null si no cita ninguno. */
function chapterInView(sel) {
  const of = (refs) => { const c = BE.citas(refs)[0]; return c ? BE.idPasaje(c.libro, c.cap) : null; };
  if (!sel) return null;
  if (sel.tipo === 'pasaje') return sel.id;
  if (sel.tipo === 'libro') return BE.idPasaje(BE.libroPorSlug(sel.id), 1);
  if (sel.tipo === 'recorrido') return of((busca(sel.id)?.paradas[pasoDe(sel.id)]?.pasajes || []).join('; '));
  const o = BE.objetoSel?.(sel), own = of(o?.referencia || (o?.pasajes || []).join('; '));
  if (own) return own;
  if (sel.tipo === 'lugar' || sel.tipo === 'persona') {
    const near = [];
    for (const s of BE.P) if (sel.tipo === 'lugar' ? s.lugar.id === sel.id : BE.duenoViaje(s.viaje) === sel.id) near.push([Math.abs((s.a + s.b) / 2 - E.t), s.p.referencia]);
    for (const e of BE.D.eventos) {
      const t = (e[sel.tipo === 'lugar' ? 'lugares' : 'personas'] || []).includes(sel.id) ? BE.momentoDe({ tipo: 'evento', id: e.id }) : null;
      if (t != null) near.push([Math.abs(t - E.t), (e.pasajes || []).join('; ')]);
    }
    for (const [, refs] of near.sort((a, b) => a[0] - b[0])) { const id = of(refs || ''); if (id) return id; }
  }
  return of(document.querySelector('#panel-cuerpo a.be-ref')?.textContent || '');
}
function accionMenu(a) {
  // Una casilla deja el menú abierto, con el foco en su fila y la marca a la vista.
  if (a === 'letra-grande' || a === 'reunion') {
    ponerClase(a, !raiz.classList.contains(`be-${a}`));
    document.querySelector(`#estudio-menu [data-menu="${a}"]`).focus();
    return;
  }
  menu(false);
  const sel = E.sel;
  if (a === 'lectura') {
    const id = chapterInView(sel);
    if (id) BE.lectura.abrir(id); else BE.lectura.ask();
  } else if (a === 'recorridos') BE.buscarTexto('Recorridos');
  else if (a === 'conexion') BE.conexion.abrir(sel && ['persona', 'lugar', 'carta'].includes(sel.tipo) ? BE.selTexto(sel) : null, null);
  else if (a.startsWith('week:')) BE.week.open(a.slice(5));
  else if (a === 'notas') BE.notes?.openList();
  else if (a === 'presentar') presentar(!raiz.classList.contains('be-presentando'));
  // Después de este clic, que cerraría la ayuda al llegar al documento.
  else if (a === 'ayuda') setTimeout(() => BE.openHelp());
}
function iniciar() {
  if (pref('letra-grande')) raiz.classList.add('be-letra-grande');
  if (pref('reunion')) raiz.classList.add('be-reunion');   // el modo reunión se pone y se quita con el botón de la luna (base.js)
  // El botón va en la barra superior, delante de «Acerca de».
  const cont = document.createElement('div');
  cont.className = 'estudio-ajustes';
  cont.innerHTML = '<button type="button" class="be-btn be-btn--sm be-btn--ghost" id="estudio-boton" aria-haspopup="menu" aria-expanded="false" aria-controls="estudio-menu" title="Estudio"><svg class="be-i be-i--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5C6.5 4.5 9.5 4.5 12 6c2.5-1.5 5.5-1.5 8-.5v13c-2.5-1-5.5-1-8 .5-2.5-1.5-5.5-1.5-8-.5Z M12 6v13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg><span class="estudio-texto">Estudio</span></button><div class="be-results estudio-menu" id="estudio-menu" role="menu" hidden></div>';
  const bar = document.querySelector('.be-topbar');
  bar.insertBefore(cont, document.getElementById('acerca'));
  // El botón que sale de la presentación, en la misma barra: en un teléfono o una tableta no hay Esc.
  bar.insertAdjacentHTML('beforeend', `<button type="button" class="be-btn presentar-salir" data-presentar style="display:none">${esc(BE.t('Salir'))}</button>`);
  document.getElementById('estudio-boton').addEventListener('click', () => menu(document.getElementById('estudio-menu').hidden));
  document.getElementById('estudio-menu').addEventListener('click', (e) => { const b = e.target.closest('[data-menu]'); if (b) accionMenu(b.dataset.menu); });
  cont.addEventListener('keydown', (e) => {
    if (document.getElementById('estudio-menu').hidden) return;
    if (e.key === 'Tab') { menu(false); document.getElementById('estudio-boton').focus(); return; }   // y el tabulador sigue desde «Estudio»
    const bs = menuRows(), i = bs.indexOf(document.activeElement);
    const to = { ArrowDown: (i + 1) % bs.length, ArrowUp: (i - 1 + bs.length) % bs.length, Home: 0, End: bs.length - 1 }[e.key];
    if (to != null) { e.preventDefault(); e.stopPropagation(); bs[to].focus(); }
  });
  // Una casilla pinta el menú de nuevo: la fila pulsada ya no está en la página, y no es un clic fuera.
  document.addEventListener('click', (e) => { if (e.target.isConnected && !e.target.closest('.estudio-ajustes')) { const m = document.getElementById('estudio-menu'); if (m && !m.hidden) menu(false); } });

  // Botones de la ficha del recorrido.
  document.getElementById('panel-cuerpo').addEventListener('click', (e) => {
    const t = e.target;
    const ir = t.closest('[data-recorrido-ir]');
    if (ir) { irA(+ir.dataset.recorridoIr); return; }
    if (t.closest('[data-recorrido-salir]')) { salir(); return; }
    const r = t.closest('[data-recorrido-respuesta]');
    if (r) { R.respuestas[`${R.id}/${R.paso}`] = r.dataset.recorridoRespuesta; BE.pintarPanel(true); return; }
    if (t.closest('[data-recorrido-repasar]')) { const rc = busca(R.id); const k = rc.paradas.findIndex((x) => x.pregunta); for (const key of Object.keys(R.respuestas)) if (key.startsWith(`${R.id}/`)) delete R.respuestas[key]; if (k >= 0) irA(k); }
  });
  // Con el foco en la tarjeta del recorrido en la ficha (la parada, su pregunta), ← y → pasan de parada, no mueven la fecha. Con Alt, ⌘ o Ctrl son del navegador; con Mayúsculas, el salto de
  // siempre. Fuera de ellas (las migas, «Salir y explorar», «Por qué lo decimos»), las flechas mueven la fecha.
  const flechaParada = (e) => {
    if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || !R.id || E.sel?.tipo !== 'recorrido' || E.sel.id !== R.id || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
    if (e.target.matches?.('input, textarea, select, [contenteditable="true"]')) return;
    e.preventDefault(); e.stopPropagation();
    irA(R.paso + (e.key === 'ArrowRight' ? 1 : -1));
  };
  document.getElementById('panel-cuerpo').addEventListener('keydown', (e) => { if (e.target.closest?.('.recorrido, .pregunta')) flechaParada(e); });
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-presentar]')) presentar(!raiz.classList.contains('be-presentando'));
    const share = e.target.closest('[data-share-view]');
    if (share) openShare(share);
  });
  // Deslizar el dedo sobre la ficha en el móvil pasa de parada.
  let x0 = null;
  const cuerpo = document.getElementById('panel-cuerpo');
  cuerpo.addEventListener('touchstart', (e) => { x0 = R.id ? e.touches[0].clientX : null; }, { passive: true });
  cuerpo.addEventListener('touchend', (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 70) irA(R.paso + (dx < 0 ? 1 : -1)); x0 = null; });
  BE.mapa.conMapa(() => { if (R.id) marcas(); });   // un enlace a un recorrido llega antes que el mapa
}
/** «Salir y explorar»: deja la fecha y el mapa como están y quita la selección. Al volver se retoma la parada. */
function salir() {
  guardar();
  BE.seleccionar(null, { mover: false, encuadrar: false });
  // The button pressed goes away with the story: the keyboard goes on from the card, or from its handle when it is folded.
  const card = $('#panel-cuerpo');
  (card.checkVisibility() ? card : $('#hoja-asa')).focus({ preventScroll: true });
}
BE.inicios.push(() => ajustarFechas(), iniciar);
BE.pintores.push(seguirSeleccion, endWithStory);
// La parada solo va en la dirección mientras el recorrido está elegido: al quitarlo (Atrás a la portada, otra
// selección) no se queda colgada hasta el fotograma que lo cierra. Recién elegido, antes de que seguirSeleccion lo
// abra, ya dice la parada en la que va a abrir (la de la dirección, la guardada o la primera): si no, el historial veía
// dos vistas, el recorrido sin parada y la parada, y guardaba dos entradas que se ven igual.
function pasoEscrito() {
  if (E.sel?.tipo !== 'recorrido') return null;
  if (E.sel.id === R.id) return String(R.paso + 1);
  const rc = BE.D && busca(E.sel.id);
  return rc ? String(Math.min(rc.paradas.length - 1, pasoDe(E.sel.id)) + 1) : null;
}
BE.parametros.push({ nombre: 'paso', historia: true, escribir: pasoEscrito,
  leer(v) {
    const n = v ? Math.max(0, (+v || 1) - 1) : null;
    // Se lee al llegar a una entrada: si el recorrido se abre en el fotograma siguiente, su encuadre es el guardado.
    R.marcoLlegada = BE.historia?.marco() ?? null;
    R.conEscala = /[#&]v=/.test(location.hash);
    // Una fecha en la dirección gana a la de la parada: con un recorrido abierto se puede buscar otra.
    R.conFecha = /[#&]t=/.test(location.hash);
    // Solo se va ya a la parada si el recorrido que llega es el abierto. Si es otro, se abre en ella en el fotograma
    // siguiente: ir ahora movía el que se deja, y perdía la parada en que se quedó.
    const s = BE.parseSel(new URLSearchParams(location.hash.slice(1)).get('sel'));
    const abierto = !!R.id && s?.tipo === 'recorrido' && s.id === R.id;
    R.pasoHash = abierto ? null : n;
    if (abierto && n != null && n !== R.paso) irA(n, { historia: false, fecha: !R.conFecha });
  } });

BE.printSheet = printSheet;
BE.shareButton = shareButton;
BE.recorridos = { focusNext, followed, reviewNote, ficha: fichaRecorrido, irA, pasoDe, salir, presentar, avanzar, ajustarFechas, withOurMonth };
})();
