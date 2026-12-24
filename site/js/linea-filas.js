/* biblical-atlas · filas de la línea de tiempo: cada marca reserva el sitio de su dibujo y de su nombre, y la primera
   fila libre de su carril se la queda. Ningún nombre se tapa ni se corta. Sin DOM: todo lo que usa llega como argumento,
   así que se prueba en node (tests/site/timeline-rows.test.mjs). linea.js lo usa a través de BE.filas.

   Una marca (item) es { id, name, cert, shape, start, end, anchor, w0, w1, group, openEnd, seq }:
   - shape «moment»: un punto en `anchor`, con la ventana [w0, w1) en la que pudo ser;
   - shape «span»: una barra de `start` a `end`;
   - cert: «exact» (la fuente la da), «approx» («c.»), «computed» (cuenta nuestra o el orden del relato), «uncertain»;
   - group: 0, 1 o 2; cada grupo va en filas propias, debajo del anterior: los viajes, sus paradas (1) y, en el carril
     de un viajero, sus sucesos y los sitios donde vivió (2);
   - seq: orden del relato entre marcas de la misma ventana (storyOrder);
   - place: el lugar de una estancia. En un carril con `join`, las estancias de un mismo lugar que no caben cada una con su
     nombre en una fila van en una sola marca con la cuenta, «Jerusalén · 15» (joinPlaces), que las lleva en `members`. */
'use strict';
(() => {
const BE = window.BE;

// Qué palabra lleva el nombre según la certeza. Una fecha calculada no lleva palabra: la marca hueca ya lo dice, y la
// ficha lo cuenta entero. Quitar o poner una palabra es cambiar esta tabla y nada más: medir y dibujar la leen los dos.
const TAG = { approx: 'aprox.', uncertain: '¿?' };
// Un viaje que se repetía cada año lo dice tras el nombre (y tras su palabra, si la lleva), con la letra de la palabra.
const REPEAT = '↻ cada año';
const labelText = (it) => [it.name, TAG[it.cert], it.repite && REPEAT].filter(Boolean).join(' ');
// Hueco quiere decir una sola cosa: fecha calculada por nosotros. Lo dudoso se difumina y lleva «¿?».
const hollow = (it) => it.cert === 'computed';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// Una barra o la línea de un momento que sigue más allá de un borde de la franja no acaba en ese borde: ahí lleva una
// flecha y se aclara en EDGE px (place, _cut). Sin eso, lo que corta el borde parecía empezar o acabar allí.
const EDGE = 18;
/** Dónde puede ir el nombre de una marca: la franja menos la zona de la flecha de cada lado que la corta. */
const limits = (it, w) => [it._cut?.[0] ? EDGE : 0, w - (it._cut?.[1] ? EDGE : 0)];
/** Qué flechas se pintan: [izquierda, derecha]. La flecha ocupa de 2 a 9 px desde su borde. Solo falta la de un lado
    cortado cuando el nombre no cabe junto a su punto sin pasar por encima de ella (edgeRows): antes la flecha que el
    punto. El extremo aclarado y el texto emergente siguen diciendo que continúa. */
const arrows = (it, w) => {
  const c = it._cut || [false, false];
  if (!c[0] && !c[1]) return [false, false];
  const a = it._lx, b = it._lx + lwOf(it);
  return [c[0] && a >= 10, c[1] && b <= w - 10];
};

/** Qué extremos se difuminan: [izquierdo, derecho] en px. */
function softEnds(it, G) {
  if (it.cert === 'approx') return [G.fade, G.fade];
  if (it.cert === 'uncertain') {
    if (it.openEnd === 'end') return [0, G.fadeOpen];
    if (it.openEnd === 'start') return [G.fadeOpen, 0];
    return [G.fade, G.fade];
  }
  if (it.cert === 'computed' && it.shape === 'moment') return [G.fade, G.fade];
  return [0, 0];
}

/** Los extremos [principio, fin] de una barra de los que solo sabemos el año, a la escala de meses o de días (menos de
    cuatro años a la vista). Una barra que acaba en un año entero ocupa ese año entero: ahí, un borde seco diría
    «1 de enero». */
const yearOnly = (it, span) => (it.shape === 'span' && span < 4 && !it.secular && !it.openEnd && (it.cert === 'exact' || it.cert === 'approx') ? [Number.isInteger(it.start), Number.isInteger(it.end)] : [false, false]);

/** Ancho de cada nombre con su palabra. `meas` = { name(texto), tag(texto), space }: anchos en px de la letra de verdad.
    En el teléfono (G.maxLabel) un nombre largo va en dos o tres líneas dentro de su fila. */
function measure(items, meas, G) {
  for (const it of items) {
    const toks = it.name.split(' ').map((w) => ({ w: meas.name(w), gap: meas.space }));
    const tag = TAG[it.cert];
    if (tag) toks.push({ w: meas.tag(tag), gap: meas.space });
    if (it.repite) for (const w of REPEAT.split(' ')) toks.push({ w: meas.tag(w), gap: meas.space });
    const full = toks.reduce((sum, t, i) => sum + t.w + (i ? t.gap : 0), 0);
    it.fullW = Math.ceil(full) + 2;   // en una sola línea: así va dentro de una barra que la cabe
    it.lines = 1;
    if (!G.maxLabel || full <= G.maxLabel) { it.labelW = Math.ceil(full) + 2; continue; }
    for (let maxW = G.maxLabel; ; maxW += 16) {
      const lines = [];
      let cur = 0;
      for (const t of toks) {
        if (!cur) cur = t.w;
        else if (cur + t.gap + t.w <= maxW) cur += t.gap + t.w;
        else { lines.push(cur); cur = t.w; }
      }
      lines.push(cur);
      if (lines.length <= 3) { it.labelW = Math.ceil(Math.max(...lines)) + 6; it.lines = lines.length; break; }
    }
  }
}

// ---------------------------------------------------------------------------
// Filas del mundo: en píxeles desde el principio de la historia, a la escala de ahora. No dependen de dónde está la
// vista, así que arrastrar no cambia la fila de ninguna marca. El nombre va dentro de la barra si cabe entero en una
// línea; si no, a la derecha del dibujo. En los bordes de la pantalla, rescueEdges lo mete dentro si hay sitio.
// ---------------------------------------------------------------------------
function extent(it, ppy, t0, G) {
  const lw = it.labelW;
  const px = (t) => (t - t0) * ppy;
  let lx, g0, g1;
  if (it.shape === 'span') {
    const x0 = px(it.start), x1 = Math.max(px(it.end), x0 + 3);
    const s = softEnds(it, G);
    const pad = G.pad + Math.max(s[0], s[1]);
    // Dentro de la barra, en una sola línea, si la barra la cabe entera: nunca un nombre de dos líneas en una barra.
    // En una marca unida, solo si una estancia las cubre todas: si no, taparía los huecos y los tramos.
    it.inside = x1 - x0 >= it.fullW + 2 * pad && (!it.segs || it.whole);
    it._pad = pad;
    lx = it.inside ? x0 + pad : x1 + 4;
    g0 = x0; g1 = x1;
    if (it.inside) { it.ext0 = x0; it.ext1 = x1 + 0.5; it._lxw = lx; return; }
  } else {
    const a = px(it.anchor), w0 = px(it.w0), w1 = px(it.w1), r = G.dotR;
    lx = a + r + 4;
    g0 = Math.min(w0, a - r); g1 = Math.max(w1, a + r);
  }
  it._lxw = lx;
  it.ext0 = Math.min(g0, lx);
  const labelOut = lx + lw > g1 + 0.5 || lx < g0 - 0.5;
  it.ext1 = Math.max(g1, lx + lw) + (labelOut || it.shape === 'moment' ? G.gap : 0.5);
}
/** Orden de las marcas al repartir filas: por dónde empiezan; entre dos que empiezan igual (sucesos del mismo día), el
    orden del relato; luego por su sitio dentro de la ventana compartida (el reparto del relato ya coloca cada suceso en
    su trocito: sin este desempate, al apilarse mandaba lo ancho del nombre y las plagas de Egipto salían mezcladas);
    después, por dónde acaban. */
function packOrder(a, b) {
  return a.ext0 - b.ext0 || (a.seq != null && b.seq != null ? a.seq - b.seq : 0) || a.start - b.start || a.ext1 - b.ext1;
}
/** Las marcas que lleva una marca unida, o ella misma. */
const members = (it) => it.members || [it];
const hasSel = (it, sel) => (it.members ? it.members.some((m) => m.sel === sel) : it.sel === sel);
/** Lo que se dibuja de una marca unida: un tramo por cada estancia, sin los que tapa otro. Entre uno y otro no se dibuja
    nada: la marca no dice que siguiera allí. Si uno las cubre todas, va el primero y `whole` lo dice. */
function segments(ms) {
  const segs = ms.map((m) => ({ start: m.shape === 'moment' ? m.w0 : m.start, end: m.shape === 'moment' ? m.w1 : m.end, cert: m.cert, hollow: hollow(m) }))
    .sort((a, b) => a.start - b.start || b.end - a.end);
  const out = [];
  for (const s of segs) {
    if (out.some((o) => o.start <= s.start && o.end >= s.end && (o.hollow === s.hollow || !o.hollow))) continue;
    const last = out[out.length - 1];
    if (last && last.hollow === s.hollow && s.start <= last.end) { last.end = Math.max(last.end, s.end); continue; }
    out.push(s);
  }
  const lo = segs[0].start, hi = Math.max(...segs.map((s) => s.end));
  const base = out.find((s) => s.start === lo && s.end === hi);
  if (base) { out.splice(out.indexOf(base), 1); out.unshift(base); }
  return { segs: out, start: lo, end: hi, base };
}
/** Lo exacto y lo calculado no llevan palabra y se pueden unir; lo aproximado y lo dudoso, solo entre sí. */
const joinKey = (it) => `${it.group || 0}|${it.within || ''}|${it.cert === 'computed' ? 'exact' : it.cert}|${it.openEnd || ''}|${it.place}`;
/** Las marcas de un carril a esta escala, con las estancias de un mismo lugar unidas cuando la siguiente empieza antes de
    que acabe el nombre de la anterior: repetido, el nombre abría una fila por estancia. Una marca unida no pasa de un
    tercio de la franja (`w`), salvo que las estancias se pisen: así su nombre siempre cabe a un lado. */
function joinPlaces(lane, ppy, t0, G, w) {
  const open = new Map(), out = [];
  const list = lane.items.filter((it) => it.place);
  for (const it of list) extent(it, ppy, t0, G);
  for (const it of list.sort((a, b) => a.ext0 - b.ext0)) {
    const k = joinKey(it), g = open.get(k);
    const lo = it.shape === 'moment' ? it.w0 : it.start, hi = it.shape === 'moment' ? it.w1 : it.end;
    if (g && it.ext0 < g.ext1 && (lo <= g.end || (hi - g.start) * ppy <= w / 3)) {
      g.ms.push(it); g.end = Math.max(g.end, hi); g.ext1 = Math.max(g.ext1, it.ext1);
    } else { const n = { ms: [it], start: lo, end: hi, ext1: it.ext1 }; open.set(k, n); out.push(n); }
  }
  lane.joins ||= new Map();   // la misma unión a otra escala es la misma marca, con su botón
  return [...lane.items.filter((it) => !it.place), ...out.map(({ ms }) => {
    if (ms.length === 1) return ms[0];
    const id = ms.map((m) => m.id).join('+');
    let j = lane.joins.get(id);
    if (!j) {
      const { segs, start, end, base } = segments(ms), tag = ms[0].cert === 'approx' || ms[0].cert === 'uncertain';
      j = { ...ms[0], id: ms[0].id, name: `${ms[0].name} · ${ms.length}`, titulo: '', shape: 'span', start, end, anchor: null, w0: null, w1: null,
        cert: tag ? ms[0].cert : base ? base.cert : ms.every(hollow) ? 'computed' : 'exact', members: ms, segs, whole: !!base, el: null };
      for (const k of ['barEl', 'winEl', 'dotEl', 'labEl', 'txtEl', 'sigueEl', '_tema', '_sigue', '_aria', '_mascara']) delete j[k];
      measure([j], lane.meas, G);
      lane.joins.set(id, j);
    }
    return j;
  })];
}
/** Filas del mundo de un carril. Se guarda con su clave: no se repite al arrastrar, al mover el cursor ni al elegir. */
const STORY_PPY = 35;
function pack(lane, ppy, t0, G, key, w = Infinity) {
  if (lane.packKey === key) return false;
  lane.packKey = key;
  lane.drawn = lane.join && lane.meas ? joinPlaces(lane, ppy, t0, G, w) : lane.items;
  let base = 0;
  for (const g of [0, 1, 2]) {
    const list = lane.drawn.filter((it) => (it.group || 0) === g);
    if (!list.length) continue;
    for (const it of list) extent(it, ppy, t0, G);
    list.sort(packOrder);
    const ends = [], before = new Map();
    for (const it of list) {
      // Las paradas de un viaje bajan en el orden del relato: la que pisa a la anterior va debajo de ella, no en la primera
      // fila libre de más arriba. Con un año en menos de STORY_PPY px (décadas, siglos) caen casi en el mismo punto: ahí el
      // orden no se leería y costaría casi la mitad más de filas.
      const prev = it.within && ppy >= STORY_PPY && before.get(it.within);
      let r = prev && prev.ext1 > it.ext0 ? prev.row - base + 1 : 0;
      if (it.within) before.set(it.within, it);
      while (r < ends.length && ends[r] > it.ext0) r++;
      while (ends.length < r) ends.push(-Infinity);
      ends[r] = it.ext1;
      it.row = base + r;
    }
    base += ends.length;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Colocar lo que se ve
// ---------------------------------------------------------------------------
const lwOf = (it) => (it._in ? it.fullW : it.labelW);
/** Coloca una marca visible en la vista { v0, span } de ancho w: su dibujo, su nombre y su caja. */
function place(it, view, w, t0, G) {
  const ppy = w / view.span;
  const X = (t) => (t - view.v0) * ppy;
  const LIM0 = -60, LIM1 = w + 60;
  it._in = !!it.inside;
  const lw = lwOf(it);
  let g0, g1, lx;
  if (it.shape === 'span') {
    const x0 = X(it.start), x1r = X(it.end), x1 = Math.max(x1r, x0 + 3);
    const c0 = clamp(x0, LIM0, LIM1), c1 = clamp(x1, LIM0, LIM1);
    const s = softEnds(it, G);
    // Por sus fechas, no por su dibujo: una barra corta se dibuja de 3 px y puede pasar del borde aunque acabe dentro.
    const cut0 = x0 < -0.5, cut1 = x1r > w + 0.5;
    // Un extremo fuera de la vista no se difumina como fecha dudosa: lo que se ve de ese lado es el borde de la franja.
    const fl = cut0 ? 0 : Math.min(s[0], (x1 - x0) / 3), fr = cut1 ? 0 : Math.min(s[1], (x1 - x0) / 3);
    g0 = c0; g1 = Math.max(c1, c0 + 3);
    lx = it._lxw - (view.v0 - t0) * ppy;
    // El nombre dentro de la barra va con la parte que se ve, sin salir de la barra, y nunca encima de la flecha del borde.
    if (it._in) lx = clamp(Math.max(x0, cut0 ? EDGE : 4) + it._pad, x0 + it._pad, Math.min(x1, cut1 ? w - EDGE : Infinity) - it._pad - lw);
    const [y0, y1] = yearOnly(it, view.span), year = Math.min(ppy, (x1 - x0) / 2);
    it._soft = y0 || y1 ? [x0, y0 ? year : 0, x1, y1 ? year : 0] : null;
    it._bar = [g0, g1 - g0, y0 ? 0 : fl, y1 ? 0 : fr];   // el otro extremo se difumina como siempre
    it._x0 = x0; it._ppy = ppy;
    it._cut = [cut0, cut1];
    it._win = null; it._dot = null;
  } else {
    it._bar = null;
    const a = X(it.anchor), w0 = X(it.w0), w1 = X(it.w1);
    lx = it._lxw - (view.v0 - t0) * ppy;
    const showWin = (w1 - w0) > 2 * G.dotR + 2;
    const c0 = clamp(w0, LIM0, LIM1), c1 = clamp(w1, LIM0, LIM1);
    g0 = showWin ? c0 : a - G.dotR; g1 = showWin ? c1 : a + G.dotR;
    g0 = Math.min(g0, a - G.dotR); g1 = Math.max(g1, a + G.dotR);
    const s = softEnds(it, G);
    const cut0 = showWin && w0 < -0.5, cut1 = showWin && w1 > w + 0.5;
    it._win = showWin ? [c0, c1 - c0, cut0 ? 0 : Math.min(s[0], (w1 - w0) / 3), cut1 ? 0 : Math.min(s[1], (w1 - w0) / 3)] : null;
    it._cut = [cut0, cut1];
    it._dot = a;
  }
  it._g = [g0, g1];
  it._lx = lx;
  hitOf(it, w, G);
}
/** Caja de la marca (dibujo y nombre). En táctil ningún blanco mide menos de 44 px de ancho. */
function hitOf(it, w, G) {
  const LIM0 = -60, LIM1 = w + 60;
  it._hit = [clamp(Math.min(it._g[0], it._lx), LIM0, LIM1), clamp(Math.max(it._g[1], it._lx + lwOf(it)), LIM0, LIM1)];
  if (G.coarse && it._hit[1] - it._hit[0] < 44) { const c = (it._hit[0] + it._hit[1]) / 2; it._hit = [c - 22, c + 22]; }
  it._labOnFill = !!(it._bar && it._in && !hollow(it) && it._lx >= it._bar[0] && it._lx + lwOf(it) <= it._bar[0] + it._bar[1]
    && (!it._soft || (it._lx >= it._soft[0] + it._soft[1] * 0.6 && it._lx + lwOf(it) <= it._soft[2] - it._soft[3] * 0.6)));
}
/** Un nombre que se saldría por un borde de la franja se mete dentro si su fila tiene sitio (nunca encima de otra marca). */
function rescueEdges(vis, w, G) {
  const byRow = new Map();
  for (const it of vis) { if (!byRow.has(it.row)) byRow.set(it.row, []); byRow.get(it.row).push(it); }
  for (const list of byRow.values()) {
    list.sort((a, b) => a._hit[0] - b._hit[0]);
    for (let i = 0; i < list.length; i++) {
      const it = list[i], lw = lwOf(it), [wl, wr] = limits(it, w);
      if (it._lx + lw > wr - 2) {
        const prevRight = i > 0 ? list[i - 1]._hit[1] : -Infinity;
        // Primero al otro lado del dibujo, si se ve; si no, pegado al borde, en el sitio libre de la fila.
        const drawL = it.shape === 'moment' ? it._dot - G.dotR - 4 : it._g[0] - 4;
        const drawIn = it.shape === 'moment' ? it._dot + G.dotR >= 0 && it._dot - G.dotR <= w : it._g[1] >= 0 && it._g[0] <= w;
        if (drawIn && !it._in && drawL <= wr && drawL - lw >= Math.max(wl + 4, prevRight + G.gap)) { it._lx = drawL - lw; hitOf(it, w, G); }
        else {
          // Pegado al borde, pero nunca encima de su propio dibujo: el nombre taparía el punto o la barra. Si no cabe sin
          // taparlo, edgeRows lo lleva a otra fila, al otro lado del dibujo.
          const nx = Math.max(wr - lw - 4, prevRight + G.gap);
          const drawR = it.shape === 'moment' ? it._dot + G.dotR : it._g[1];
          if (nx < it._lx && (it._in || !drawIn || nx >= drawR + 4)) { it._lx = nx; hitOf(it, w, G); }
        }
      }
      if (it._lx < wl + 2) {
        const nextLeft = i < list.length - 1 ? list[i + 1]._hit[0] : Infinity;
        const nx = Math.min(wl + 4, nextLeft - G.gap - lw);
        if (nx > it._lx) { it._lx = nx; hitOf(it, w, G); }
      }
    }
  }
}
/** Una marca cuyo nombre no se lee entero en su fila (pegada a un borde, sin sitio al lado) baja a una fila del borde,
    al final del carril, donde su nombre cabe al otro lado de su dibujo. Si su dibujo ni se ve, no está en la vista.
    Nunca se corta un nombre. `holdEdge`: durante un arrastre, lo que ya cambió de fila se queda en ella mientras tenga
    sitio. */
function edgeRows(vis, w, G, holdEdge) {
  const occ = new Map();   // fila (clave) -> intervalos ocupados
  const free = (k, a, b) => !(occ.get(k) || []).some(([x, y]) => a < y + G.gap && x < b + G.gap);
  const take = (k, a, b) => { if (!occ.has(k)) occ.set(k, []); occ.get(k).push([a, b]); };
  const unfit = [];
  for (const it of vis) {
    const lw = lwOf(it), [wl, wr] = limits(it, w);
    it._key = it.row;
    it._gone = false;
    const pin = holdEdge && holdEdge.has(it.id);
    // Un nombre cabe en su fila si está dentro de la franja y no tapa la flecha de un borde que corta su marca.
    const fits = it._lx >= wl && it._lx + lw <= wr;
    if (!pin && fits) { take(it.row, it._hit[0], it._hit[1]); continue; }
    // Una marca retenida en una fila del borde que ya cabe en su fila del mundo guarda ese sitio, por si su fila del
    // borde se llena.
    it._world = fits ? { lx: it._lx, inside: it._in } : null;
    const d0 = it.shape === 'moment' ? it._dot - G.dotR : it._g[0], d1 = it.shape === 'moment' ? it._dot + G.dotR : it._g[1];
    if (d1 < 0 || d0 > w) { it._gone = true; continue; }
    // Una barra que solo asoma unos píxeles por un borde todavía no está en la vista: aparece al arrastrar un poco. Una
    // barra corta que está entera dentro sí está en la vista, por estrecha que sea: su nombre busca otro sitio. Los 3 px
    // de margen son el ancho mínimo de una barra, que puede pasar del borde aunque sus fechas estén dentro.
    if (it.shape === 'span' && (d0 < -3 || d1 > w + 3) && Math.min(d1, w) - Math.max(d0, 0) < 24) { it._gone = true; continue; }
    it._in = false;
    const lw2 = lwOf(it);
    if (d0 - 4 - lw2 >= wl + 2 && d0 - 4 <= wr) it._lx = d0 - 4 - lw2;
    else if (d1 + 4 >= wl && d1 + 4 + lw2 <= wr - 2) it._lx = d1 + 4;
    // Sin sitio a un lado fuera de las flechas, el nombre va sobre la flecha antes que sobre su propio punto (arrows).
    else if (d0 - 4 - lw2 >= 2) it._lx = d0 - 4 - lw2;
    else if (d1 + 4 + lw2 <= w - 2) it._lx = d1 + 4;
    else it._lx = Math.max(wl + 2, wr - lw2 - 2);
    hitOf(it, w, G);
    unfit.push(it);
  }
  // Primero una fila del carril que ya se ve y tenga sitio; si no hay, una fila nueva al final.
  const rowsSeen = [...new Set(vis.filter((it) => !it._gone).map((it) => it.row))].sort((a, b) => a - b);
  unfit.sort((a, b) => (holdEdge && holdEdge.has(b.id) ? 1 : 0) - (holdEdge && holdEdge.has(a.id) ? 1 : 0));
  for (const it of unfit) {
    let k = holdEdge && holdEdge.has(it.id) ? holdEdge.get(it.id) : null;
    // Durante un arrastre, una marca se queda en su fila del borde mientras tenga sitio en ella. Si otra marca llega a
    // ese sitio, vuelve a su fila del mundo si allí cabe, o va a otra fila libre: nunca encima de otra.
    if (k != null && !free(k, it._hit[0], it._hit[1])) {
      k = null;
      holdEdge.delete(it.id);
      const back = it._world;
      if (back) {
        const edge = [it._lx, it._in];
        it._lx = back.lx; it._in = back.inside; hitOf(it, w, G);
        if (free(it.row, it._hit[0], it._hit[1])) { take(it.row, it._hit[0], it._hit[1]); it._key = it.row; continue; }
        [it._lx, it._in] = edge; hitOf(it, w, G);
      }
    }
    if (k == null) {
      k = rowsSeen.find((r) => free(r, it._hit[0], it._hit[1]));
      for (let e = 0; k == null; e++) if (free(100000 + e, it._hit[0], it._hit[1])) k = 100000 + e;
      if (holdEdge) holdEdge.set(it.id, k);
    }
    take(k, it._hit[0], it._hit[1]);
    it._key = k;
  }
}

/** Todo un carril en la vista { v0, span }. geom = { w, t0, G, key }: ancho de la franja, origen del mundo, geometría y
    la clave de la letra (si cambia, se vuelven a repartir las filas). hold = null, o { rows, edge } mientras se arrastra:
    ninguna marca cambia de fila salvo para no quedar encima de otra, un carril no encoge, y una fila que aparece va
    abajo del todo.
    Devuelve { visible, nRows, rowMap }: las marcas que se ven, cada una con su fila en pantalla (_drow), cuántas filas
    hay y qué fila del mundo va en cada fila de la pantalla (con ella se congela lo que se ve al empezar a reproducir). */
function layoutLane(lane, view, geom, hold) {
  const { w, t0, G } = geom;
  const ppy = w / view.span;
  pack(lane, ppy, t0, G, `${view.span}|${w}|${geom.key || ''}`, w);
  const v0 = view.v0, v1 = v0 + view.span;
  const rr = G.dotR / ppy;
  const vis = [];
  for (const it of lane.drawn) {
    const a = it.shape === 'moment' ? Math.min(it.w0, it.anchor - rr) : it.start;
    const b = it.shape === 'moment' ? Math.max(it.w1, it.anchor + rr) : Math.max(it.end, it.start + 3 / ppy);
    if (b >= v0 && a <= v1) vis.push(it);
  }
  for (const it of vis) place(it, view, w, t0, G);
  rescueEdges(vis, w, G);
  edgeRows(vis, w, G, hold ? hold.edge : null);
  const shown = vis.filter((it) => !it._gone);
  // Las filas son las del mundo, sin las que no tienen nada a la vista: una vida con una marca a la vista ocupa una fila.
  const worldRows = [...new Set(shown.map((it) => it._key))].sort((a, b) => a - b);
  let rowMap;
  if (hold) {
    rowMap = hold.rows.get(lane.id) || new Map();
    let next = Math.max(rowMap.size ? Math.max(...rowMap.values()) + 1 : 0, rowMap.next || 0);
    // Lo que aparece toma primero una fila que se quedó vacía: así un carril congelado crece lo menos posible.
    const live = new Set(worldRows), idle = [...rowMap].filter(([r]) => !live.has(r)).sort((a, b) => b[1] - a[1]);
    for (const r of worldRows) {
      if (rowMap.has(r)) continue;
      const free = idle.pop();
      if (free) rowMap.delete(free[0]);
      rowMap.set(r, free ? free[1] : next++);
    }
    rowMap.next = next;
    hold.rows.set(lane.id, rowMap);
  } else rowMap = new Map(worldRows.map((r, i) => [r, i]));
  for (const it of shown) it._drow = rowMap.get(it._key);
  const nRows = shown.length || hold ? (rowMap.size ? Math.max(...rowMap.values()) + 1 : 0) : 0;
  shown.sort((a, b) => a._hit[0] - b._hit[0] || a._drow - b._drow);
  return { visible: shown, nRows, rowMap };
}

// ---------------------------------------------------------------------------
// El clic: dónde entra el cursor en la marca
// ---------------------------------------------------------------------------
/** Momento al que va el cursor al pulsar una marca: el punto señalado (pointerT) o, con el teclado (pointerT null), el
    punto de la marca más cercano al cursor. La marca es [lo, hi): su final ya es lo que viene después, así que el
    cursor se queda antes (una hora, o la mitad si es más corta). Solo cuenta la parte que se ve; si no se ve nada de
    ella, null: el cursor no se mueve. `day` = un día en años. */
function clickTarget(it, pointerT, cursorT, view, day) {
  const lo = it.shape === 'moment' ? it.w0 : it.start, hi0 = it.shape === 'moment' ? it.w1 : it.end;
  const hi = hi0 > lo ? hi0 - Math.min((hi0 - lo) / 2, day / 24) : hi0;
  const vlo = Math.max(lo, view.v0), vhi = Math.min(hi, view.v0 + view.span);
  if (vlo > vhi) return null;
  return clamp(pointerT != null ? pointerT : cursorT, vlo, vhi);
}

// ---------------------------------------------------------------------------
// Certeza y orden del relato (lo mismo que docs/ideas/mockups/linea/extract.py)
// ---------------------------------------------------------------------------
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// Duda en el texto de la fecha: un solo extremo («antes de 62», «después de 1600»), una interrogación, «quizá», «tal
// vez» o dos años a elegir («31 o 32»). «Después de X y antes de Y» es un tramo con dos extremos: no cuenta.
const UNCERTAIN = /^a\.\s|^antes de|^d\.\s|^despues de(?!.* y antes de)|fin sin fecha|al menos hasta|\?|quiza|tal vez|\d o \d/;
/** uncertain: un extremo sin fecha o duda en el texto. computed: fecha nuestra (derivada) o del orden del relato
    (narrativa). approx: la fuente dice «c.». exact: el resto. */
function certainty(f, openEnd) {
  f = f || {};
  if (f.desde == null || f.hasta == null || openEnd || UNCERTAIN.test(norm(f.texto))) return 'uncertain';
  if (f.tipo === 'derivada' || f.tipo === 'narrativa') return 'computed';
  if (f.aprox) return 'approx';
  return 'exact';
}
const PASSAGE = /^(\S+)\s+(\d+):(\d+)/;
/** Los sucesos de una misma ventana (el mismo día, casi siempre) no traen orden en los datos. Lo deducimos de los
    pasajes: si dos comparten un libro, va antes el que empieza antes en ese libro; con varios libros, manda la mayoría
    y un empate no decide. Se ordena por esas precedencias y, donde no dicen nada (o hay un ciclo), por el orden en que
    vienen. items = [{ start, end, passages }] en el orden de los datos; pone `seq` en los de una ventana compartida. */
function storyOrder(items) {
  const starts = (it) => {
    const out = new Map();
    for (const p of it.passages || []) {
      const g = PASSAGE.exec(String(p).trim());
      if (g && !out.has(g[1])) out.set(g[1], [+g[2], +g[3]]);
    }
    return out;
  };
  const cmp = (a, b) => a[0] - b[0] || a[1] - b[1];
  const groups = new Map();
  for (const it of items) {
    const k = `${it.start.toFixed(6)}|${it.end.toFixed(6)}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(it);
  }
  for (const ms of groups.values()) {
    if (ms.length < 2) continue;
    const pos = ms.map(starts), n = ms.length;
    const before = ms.map(() => new Set());   // before[j]: los que van antes que j
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      let vote = 0;
      for (const [book, p] of pos[i]) if (pos[j].has(book)) vote += Math.sign(cmp(p, pos[j].get(book)));
      if (vote < 0) before[j].add(i); else if (vote > 0) before[i].add(j);
    }
    const done = new Set(), order = [];
    while (order.length < n) {
      let k = -1;
      for (let x = 0; x < n; x++) if (!done.has(x) && [...before[x]].every((y) => done.has(y))) { k = x; break; }
      if (k < 0) for (let x = 0; x < n; x++) if (!done.has(x)) { k = x; break; }   // un ciclo: manda el orden de los datos
      done.add(k); order.push(k);
    }
    order.forEach((k, seq) => { ms[k].seq = seq; });
  }
}

/** Lo que queda elegido al pulsar una marca: la marca, o nada si es lo elegido y la misma marca que se pulsó la última
    vez (un segundo clic la suelta, como en el mapa). Otra marca de lo mismo (otra estancia de la persona elegida) lleva
    el cursor a ella y no suelta nada. `markSel` y `selT` son textos de selección («persona:pablo»), `selT` vacío si no
    hay nada elegido; `markId` es la marca pulsada y `lastId` la última pulsada, o null si lo elegido llegó de otro sitio
    (el mapa, un enlace, la búsqueda). */
const nextSel = (markSel, markId, selT, lastId) => (markSel === selT && markId === lastId ? null : markSel);
/** Si se ve algo de una marca: su caja (`hit`, dibujo y nombre, en px de la franja) toca el ancho de la franja `w`, y su
    fila (de `y` a `y + row`, en px de los carriles) toca lo que enseña el panel, de `top` a `top + h`. Deja de verse
    cuando sale entera; un píxel dentro basta para que se vea. */
const inView = (hit, y, v) => hit[1] > 0 && hit[0] < v.w && y + v.row > v.top && y < v.top + v.h;
/** Si lo que no tiene que ver con lo elegido se atenúa: mientras se ve una marca de lo elegido (`own`: si tiene alguna en
    los carriles; `ownInView`: si se ve alguna) o, si no tiene marca propia (un lugar), mientras se ve algo que tiene que
    ver con él (`relatedInView`). Fuera de la vista lo elegido, las demás recuperan su color; la selección se queda. */
const dimOthers = ({ own, ownInView, relatedInView }) => (own ? ownInView : relatedInView);

/** Las paradas en los sucesos al reproducir. A escala de años, meses y días cada suceso que pasa el cursor para la
    reproducción un momento. A escala de décadas, siglos y milenios (`coarse`) una parada se gana: solo para si han pasado
    al menos `gap` segundos de reproducción desde la anterior (o desde que se pulsó reproducir); los sucesos de en medio
    no la paran, se cuentan al pasar (`passed`). Con Jesús elegido a 3 meses por segundo eran 138 paradas de 1,5 s, casi
    todas a menos de 1,5 s de la anterior: se movía un instante y se paraba, una vez y otra.
    `since`: segundos de reproducción desde la última parada; `played`: los de este fotograma; `hits`: los sucesos que el
    cursor pasó en este fotograma, en orden. Devuelve { stop, passed, since }. */
const STOP_GAP = 3, STOP_MS = { fine: 1500, coarse: 2500 };
function playStop(since, played, hits, coarse, gap = STOP_GAP) {
  const t = since + Math.max(0, played);
  if (!hits.length) return { stop: null, passed: [], since: t };
  if (!coarse || t >= gap) return { stop: hits[0], passed: [], since: 0 };
  return { stop: null, passed: hits, since: t };
}
/** El aviso de una parada: tres sucesos de los que pasaron en ese fotograma, y entre ellos siempre el que para (`stop`). */
function stopNotice(texts, stop) {
  const shown = texts.indexOf(stop) < 3 ? texts.slice(0, 3) : [...texts.slice(0, 2), stop];
  return shown.join(' / ') + (texts.length > 3 ? ' …' : '');
}

/** La estancia de una marca unida que se señala en t: la más corta de las que lo contienen (con `slack` años de margen,
    que un tramo corto se dibuja más ancho de lo que es) o, si no hay, la más cercana. */
function memberAt(it, t, slack = 0) {
  if (!it.members) return it;
  const lo = (m) => (m.shape === 'moment' ? m.w0 : m.start), hi = (m) => (m.shape === 'moment' ? m.w1 : m.end);
  const far = (m) => { const d = t < lo(m) ? lo(m) - t : t > hi(m) ? t - hi(m) : 0; return d <= slack ? 0 : d; };
  return it.members.reduce((best, m) => (far(m) - far(best) || (hi(m) - lo(m)) - (hi(best) - lo(best))) < 0 ? m : best);
}

BE.filas = { members, hasSel, memberAt, joinPlaces, STOP_GAP, STOP_MS, playStop, stopNotice, TAG, REPEAT, EDGE, arrows, labelText, hollow, softEnds, yearOnly, measure, extent, packOrder, pack, place, hitOf, lwOf, rescueEdges, edgeRows, layoutLane, clickTarget, certainty, storyOrder, norm, nextSel, inView, dimOthers };
})();
