/* biblical-atlas · trayectorias: dónde está cada persona en cada momento y en qué ventana de tiempo cae cada carta o suceso.
   Pablo sigue sus paradas, y sus sucesos y cartas se colocan en ellas (colocarEnParadas). Con cualquier otra persona que
   viaja manda el relato: sus sucesos quedan donde los ponen su fecha y el orden del relato, y sus paradas los siguen
   (sucesosDeParadas). Cualquier otra persona se sitúa con sus viajes, los sucesos que la nombran con lugar y sus relaciones fechadas
   (vivio_en, nacio_en, murio_en). Nunca se inventa una posición: fuera de lo que dicen los datos, BE.donde devuelve
   null. Un lugar sin punto sigue siendo una estancia; el mapa la dibuja donde dice BE.puntoLugar. Dueño durante el
   reparto: app-tiempo. */
'use strict';
(() => {
const BE = window.BE;
const { norm, tramo, interpolar } = BE;

const DIA = 1 / 365.2425;
const MES_LUNAR = (29 + 12 / 24 + 44 / 1440) * DIA;   // 29 días, 12 horas y 44 minutos (Perspicacia «Calendario»)

// Momento del año que damos a cada estación cuando la fuente la nombra: [si abre el tramo, si lo cierra].
const ESTACIONES = {
  'finales del verano': [0.68, 0.68], 'principios del otono': [0.75, 0.75], primavera: [0.25, 0.4],
  verano: [0.55, 0.65], otono: [0.8, 0.85], invierno: [0.9, 0.15], pascua: [0.28, 0.28], pentecostes: [0.42, 0.42],
};
const RE_ESTACION = /finales del verano|principios del otono|primavera|verano|otono|invierno|pascua|pentecostes/g;
// Parte del año que nombra el texto de la fecha: «principios de 56 e.c.» o «finales de 32 e.c.».
const RE_PARTE = /\b(principios|comienzos|final(?:es)?) de (\d+)( a\. ?e\. ?c)?/g;
// Tramo del año de cada estación de fecha.detalle.estacion (invierno pasa al año siguiente).
const TRAMO_ESTACION = { primavera: [0.22, 0.47], verano: [0.47, 0.72], 'otoño': [0.72, 0.97], otono: [0.72, 0.97], invierno: [0.97, 1.22] };

// ---------------------------------------------------------------------------
// Calendario hebreo: un cálculo nuestro, aproximado. Los meses van de luna nueva a luna nueva (Perspicacia
// «Calendario»: una lunación dura de media 29 días, 12 horas y 44 minutos). Nisán empieza con la luna nueva más
// cercana al equinoccio de primavera, hacia el 21 de marzo (Perspicacia «Nisán», párr. 3: si la luna nueva quedaba
// demasiado lejos del equinoccio, ese mes era el decimotercero y Nisán empezaba con la luna siguiente).
// Un año con trece lunas lleva Veadar entre Adar y Nisán. El día hebreo va de una puesta de sol a la siguiente
// (Perspicacia «Día»), y las horas de luz, más o menos de seis a seis: cada mes empieza a las 18:00 de la víspera.
// Las lunas son medias, no observadas: las fechas que salen de aquí llevan siempre «c.».
// ---------------------------------------------------------------------------
const EQUINOCCIO = (59 + 20.5) * DIA;   // mediodía del 21 de marzo, en nuestros días sin bisiestos (31 + 28 días antes de marzo)
const LUNA_0 = 2000 + (5 + 18.23 / 24) * DIA;   // luna nueva media del 6 de enero de 2000, 18:14 UT (dato astronómico)
let calCache = null;
function calendario() {
  if (calCache && calCache.D === BE.D) return calCache;
  const meses = BE.D?.calendario?.meses || [];
  const inicio = EQUINOCCIO;
  const porId = new Map(meses.map((m) => [m.id, m]));
  const porOrden = new Map(meses.map((m) => [m.orden, m]));
  calCache = { D: BE.D, inicio, meses, porId, porOrden, anios: new Map() };
  return calCache;
}
/** Primera puesta de sol (18:00) en o después de t. Nuestros días van de y + k·DIA a y + (k + 1)·DIA. */
function puestaDesde(t) {
  const y = Math.floor(t);
  return y + (Math.ceil((t - y) / DIA - 0.75) + 0.75) * DIA;
}
/** Año hebreo que empieza en la primavera de nuestro año y: { nisan, meses: [{ mes, a, b }] }, con 12 o 13 meses. */
function anioHebreo(y) {
  const c = calendario();
  if (c.anios.has(y)) return c.anios.get(y);
  const luna = (anio) => LUNA_0 + Math.round((anio + c.inicio - LUNA_0) / MES_LUNAR) * MES_LUNAR;
  const l0 = luna(y), l1 = luna(y + 1);
  const n = Math.round((l1 - l0) / MES_LUNAR);
  const meses = [];
  for (let k = 0; k < n; k++) {
    const mes = c.porOrden.get(k + 1) || c.porOrden.get(12);
    meses.push({ mes, a: puestaDesde(l0 + k * MES_LUNAR), b: puestaDesde(k + 1 < n ? l0 + (k + 1) * MES_LUNAR : l1) });
  }
  const r = { anio: y, nisan: meses[0]?.a, meses };
  if (c.anios.size > 400) c.anios.clear();
  c.anios.set(y, r);
  return r;
}
/** Año decimal en que empieza el mes hebreo `mes` (id). Por defecto `y` es el año de nuestro calendario que da el texto
    («3 de adar de 515 a.e.c.»): sebat, adar y veadar caen en enero-marzo, así que son los últimos meses del año hebreo
    que empezó en el nisán anterior. Con `anioHebreo`, `y` es el año en que empieza ese año hebreo (la rejilla de meses).
    Veadar en un año sin él da el final de adar, es decir, el 1 de nisán, y lo avisa: nuestro cálculo de lunas medias
    no le da ese mes a ese año. */
function inicioMes(y, mes, esAnioHebreo = false) {
  const c = calendario();
  const m = c.porId.get(mes);
  if (!m) return null;
  const A = anioHebreo(!esAnioHebreo && m.orden >= 11 ? y - 1 : y);
  const k = Math.min(m.orden, A.meses.length + 1) - 1;
  if (k < A.meses.length) return A.meses[k].a;
  BE.avisar?.(`Según nuestro cálculo, aproximado, el año hebreo que empezó en ${BE.fmtAnio(A.anio)} no tuvo ${m.nombre}: `
    + `la fecha cae en ${nombreMes(c.porOrden.get(1), A.anio + 1).nombre || 'nisán'}.`, 8000);
  return A.meses.at(-1).b;
}
/** Nombre del mes en la época del año hebreo y (desde/hasta de `nombres`, como los lugares). Si ningún nombre es de
    esa época (Siván antes del exilio, que la Biblia llama «el tercer mes»), da el de siempre con `anacronico`.
    En el año frontera, que dos épocas comparten (Abib hasta -536, Nisán desde -536), gana el nombre que empieza, sea
    cual sea el orden del YAML; con la misma época exacta (Hesván y Marhesván), el primero de la lista. */
function nombreMes(m, y) {
  const ns = m?.nombres || [];
  let n = null;
  for (const x of ns) {
    if (!((x.desde == null || y >= x.desde) && (x.hasta == null || y <= x.hasta))) continue;
    if (!n || (x.desde ?? -Infinity) > (n.desde ?? -Infinity)) n = x;
  }
  if (n) return { nombre: n.nombre, nota: n.nota || '', anacronico: false };
  return { nombre: m?.nombre || '', nota: ns[0]?.nota || '', anacronico: ns.length > 0 };
}
/** Día hebreo aproximado en t: { mes, dia, anio, nombre, anacronico, a, b } o null si no hay calendario. */
function diaHebreo(t) {
  const c = calendario();
  if (!c.meses.length) return null;
  let A = anioHebreo(Math.floor(t - c.inicio));
  if (t < A.nisan) A = anioHebreo(A.anio - 1);
  else if (t >= A.meses.at(-1).b) A = anioHebreo(A.anio + 1);
  const M = A.meses.find((x) => t >= x.a && t < x.b) || A.meses.at(-1);
  const nm = nombreMes(M.mes, A.anio);
  return { mes: M.mes, dia: Math.min(30, Math.floor((t - M.a) / DIA) + 1), anio: A.anio, nombre: nm.nombre, anacronico: nm.anacronico, a: M.a, b: M.b };
}
/** Ventana [a, b) de un objeto FECHA, afinada con fecha.detalle (mes y día hebreos, o estación). */
function ventanaFecha(f) {
  const tr = tramo(f);
  if (!tr) return null;
  const d = f.detalle;
  if (d?.mes && calendario().porId.has(d.mes)) {
    const a = inicioMes(tr[0], d.mes);
    if (d.dia) return [a + (d.dia - 1) * DIA, a + (d.hasta_dia ?? d.dia) * DIA];
    return [a, a + MES_LUNAR];
  }
  if (d?.estacion && TRAMO_ESTACION[d.estacion]) {
    const [x, y] = TRAMO_ESTACION[d.estacion];
    return [tr[0] + x, tr[0] + y];
  }
  return parteDelTexto(f, tr) || tr;
}
/** La fecha recortada a la parte del año que dice su texto, o null si no dice ninguna. «Principios de» (o «comienzos de»)
    el año en que acaba la fecha la acaba con el invierno: «49 o principios de 50 e.c.» no llega a la primavera de 50.
    «Finales de» el año en que empieza la empieza con el otoño. */
function parteDelTexto(f, tr) {
  if (!/principios|comienzos|final/i.test(f.texto || '')) return null;   // casi ninguna fecha lo dice, y se pregunta miles de veces
  const texto = norm(f.texto || '');
  let [a, b] = tr;
  for (const [, parte, n, aec] of texto.matchAll(RE_PARTE)) {
    const y = aec || tr[1] <= 1 ? 1 - n : +n;   // sin era escrita, la del último año: tr[1] ya no es suyo, y en 1 a.e.c. es 1
    const abre = !parte.startsWith('final');
    if (abre && y + 1 === tr[1]) b = y + TRAMO_ESTACION.invierno[1] - 1;
    if (!abre && y === tr[0]) a = y + TRAMO_ESTACION.otono[0];
  }
  return b > a && (a > tr[0] || b < tr[1]) ? [a, b] : null;
}

// ---------------------------------------------------------------------------
// Paradas de los viajes (el modelo de v0 de Pablo, para cualquiera con viajes)
// ---------------------------------------------------------------------------
/** Momentos [inicio, fin] (años decimales) en que situamos una parada anclada. Con fecha.detalle (mes y día hebreos, o
    estación), el principio de esa ventana: un solo momento, como el de un año, que sus sucesos alargan. */
function momentos(f) {
  const d = f.desde ?? f.hasta, h = f.hasta ?? f.desde;
  if (d == null) return null;
  if (f.detalle && (f.detalle.mes || f.detalle.estacion)) {
    const w = ventanaFecha(f);
    if (w && w !== tramo(f) && w[1] - w[0] < 1) return [w[0], w[0]];
  }
  const parte = parteDelTexto(f, tramo(f));
  if (parte) return parte[1] - parte[0] < 1 ? [(parte[0] + parte[1]) / 2, (parte[0] + parte[1]) / 2] : parte;
  const hits = [...norm(f.texto).matchAll(RE_ESTACION)].map((m) => ESTACIONES[m[0]]);
  if (d === h) {
    if (hits.length >= 2) return [d + hits[0][0], d + hits[hits.length - 1][1]];
    if (hits.length === 1) return [d + hits[0][0], d + hits[0][0]];
    return [d + 0.5, d + 0.5];
  }
  const ini = d + (hits.length ? hits[0][0] : 0.5);
  let fin = h + 0.5;
  if (hits.length >= 2) fin = h + hits[hits.length - 1][1];
  else if (hits.length === 1 && hits[0] === ESTACIONES.invierno) fin = h + 0.15;
  return [ini, Math.max(ini, fin)];
}
// Un viaje sin `persona` es de Pablo y una carta sin `escritor` es suya: así lo dice el esquema de los datos. Quién hace
// cada viaje (una persona, un grupo o Pablo) lo dicen BE.duenoViaje y sus vecinas, en base.js.
const { duenoViaje, esGrupo } = BE;
const escritorDe = (c) => c.escritor || 'pablo';
const esDe = (v, persona) => duenoViaje(v) === persona;
/** Quién lleva sus sucesos y cartas en sus paradas: Pablo, cuyas paradas se fecharon una a una con Hechos (el modelo de
    v0). Con cualquier otra persona manda el relato: sus sucesos se quedan donde los pone su fecha y el orden del relato,
    y son sus paradas las que los siguen (sucesosDeParadas). Así un viaje nuevo no saca de su sitio ningún suceso. */
const SUCESOS_EN_PARADAS = new Set(['pablo']);
/** Para quien no es Pablo, lo que el relato dice de cada parada: Map(parada → { w, exacta }).
    Una parada que cuenta un suceso suyo (en el primer lugar del suceso, con algún versículo en común y en años que
    se tocan) va en la ventana donde quedó el suceso (si son varios, de la primera a la última), y es exacta: la persona
    está allí mientras pasa. Si solo la nombra, va en un momento, al empezar o al acabar el suceso (`en`). Una parada que no cuenta ninguno, pero cuya fecha es de años, va entre los sucesos suyos que
    el mismo libro cuenta antes y después de ella (por su primer pasaje): Saúl busca las burras antes de que lo unjan en
    Zuf y vuelve después. */
function sucesosDeParadas(persona, P) {
  const m = new Map();
  // Para el orden cuenta todo suceso que la nombra; para estar en la parada, solo aquel en que está (`presentes`).
  // Un grupo no sale en `personas`: sus sucesos son los que cuentan algún versículo de la referencia del viaje.
  const vsGrupo = grupos().get(persona);
  const evs = (vsGrupo ? sucesosQueCuentan(vsGrupo) : BE.eventsForPerson(persona))
    .map((e) => ({ e, presente: !!vsGrupo || !e.presentes || e.presentes.includes(persona), vs: versiculosDe(e), te: tramo(e.fecha), primero: versiculos((e.pasajes || [])[0])[0], v: null }));
  if (!evs.length) return m;
  const ventana = (x) => (x.v ??= (enParadas(x.e) ? ventanaEnSuParada(x.e) : ventanaEvento(x.e)) || false);
  for (const s of P) {
    const ts = tramo(s.p.fecha);
    const vs = versiculos(s.p.referencia);
    let w = null, narr = false, nombra = null, parte = false;
    // Un suceso pone a la persona en su primer lugar (estancias): los demás de la lista solo se nombran. Jonás huye en
    // Jope y su suceso nombra Nínive, pero no llega allí hasta que predica.
    for (const x of evs) {
      if (!x.e.lugares?.includes(s.lugar.id)) continue;
      const te = x.te;
      // Con `presentes` vacío nadie dice dónde estaba, salvo este viaje, si su parada cuenta lo mismo y el suceso no nombra más lugares.
      if (!(x.presente || (!x.e.presentes.length && x.e.lugares?.length === 1)) || !te || (ts && !(te[0] < ts[1] && ts[0] < te[1])) || !seCruzan(x.vs, vs)) continue;
      const v = ventana(x);
      if (x.e.lugares[0] !== s.lugar.id) {
        // Si la nombran varios, manda el que pasa en otra parada del viaje: Haróset sale en la opresión de Jabín, que se
        // cuenta en Hazor, y en la batalla del Cisón, adonde va Sísara desde allí.
        const delViaje = P.some((q) => q.viaje === s.viaje && q.lugar.id === x.e.lugares[0]);
        if (v && (!nombra || (delViaje && !nombra.delViaje))) nombra = { v, lugar: x.e.lugares[0], entera: contiene(x.vs, vs), delViaje };
        continue;
      }
      if (v && !contiene(x.vs, vs)) parte = true;
      if (v) w = w ? [Math.min(w[0], v[0]), Math.max(w[1], v[1])] : [v[0], v[1]];
      if (v && x.e.fecha?.tipo === 'narrativa') narr = true;
    }
    // Si el suceso de aquí solo comparte un trozo de la referencia y el que la nombra la cuenta entera, la parada es del
    // segundo: David sale de Belén hacia el valle de Elá (1Sa 17:12-20) años después de nacer allí (1Sa 17:12-14).
    if (w && parte && nombra?.entera) w = null;
    // Una fecha anclada gana a un tramo narrativo: la parada no sale de la suya aunque la alargue un suceso que solo el
    // orden del relato sitúa (Epafras enseña en Colosas entre 33 y 61; la parada es su salida hacia Roma, c. 59-61).
    const propia = w && narr && s.p.fecha?.tipo === 'anclada' && ventanaParada(s.p.fecha);
    // Si un suceso anterior la nombra como destino (Pablo manda a Timoteo a Macedonia) y el relato no cuenta nada suyo entre
    // medias, llega después de él y no cuando pasa allí lo siguiente. Jonás no: entre medias está en el mar.
    const salida = nombra?.v[1];
    if (w && !propia && salida < w[0] && P.slice(0, P.indexOf(s)).some((q) => q.viaje === s.viaje && q.lugar.id === nombra.lugar)
      && !evs.some((x) => { const v = ventana(x); return v && v[1] > salida + 1e-6 && v[0] < w[0] - 1e-6; })) w = [salida, w[1]];
    if (propia) w = Math.max(w[0], propia[0]) < Math.min(w[1], propia[1]) ? [Math.max(w[0], propia[0]), Math.min(w[1], propia[1])] : propia;
    if (w) { m.set(s, { w, exacta: true }); continue; }
    // Ninguno pasa aquí, pero uno la nombra: la parada es de donde sale hacia el lugar de ese suceso o adonde va después
    // (el Arca sale de Siló hacia Ebenézer). Un momento: al acabar el suceso, si va después, o el camino antes de que
    // empiece, si sale de allí (José deja Nazaret antes de que nazca Jesús en Belén), sin pisar lo que hizo antes. Un viaje
    // que no pasa por el lugar del suceso no lo sigue (Israel acampa en Bene-Jaacán años antes de morir Aarón en Hor).
    const i = P.indexOf(s), j = nombra ? P.findIndex((q) => q.viaje === s.viaje && q.lugar.id === nombra.lugar) : -1;
    if (j >= 0 && !(s.p.fecha?.tipo === 'anclada' && s.p.fecha.detalle)) {
      const { v } = nombra;
      if (j < i) { m.set(s, { w: v, exacta: true, en: v[1] - Math.min(1e-3, (v[1] - v[0]) / 10) }); continue; }
      // Si está a un día de camino, sale el mismo día en que empieza (el Arca, de Siló al campamento).
      if (kmLugares(s.lugar, BE.L[nombra.lugar]) < 40) { m.set(s, { w: v, exacta: true, en: v[0] }); continue; }
      const antes = Math.max(ts ? ts[0] : -Infinity, ...evs.map((x) => (x.presente && ventana(x)[1] <= v[0] + 1e-9 ? ventana(x)[1] : -Infinity)));
      const en = Math.min(v[0], Math.max(v[0] - TRAMO, (Math.max(antes, v[0] - 2 * TRAMO) + v[0]) / 2));
      m.set(s, { w: [en, v[1]], exacta: true, en, sale: true });
      continue;
    }
    const r = vs[0], f = s.p.fecha || {};
    if (!r || !ts || s.narrativa || f.detalle) continue;
    // Después de que acaben los de antes y antes de que empiecen los de después; si no hay sitio, basta con que no
    // quede antes de que empiecen los de antes ni después de que acaben los de después.
    let lo = ts[0], hi = ts[1], lo2 = ts[0], hi2 = ts[1];
    for (const x of evs) {
      if (!x.primero || x.primero[0] !== r[0]) continue;
      const v = ventana(x);
      if (!v || !(v[0] < ts[1] && ts[0] < v[1])) continue;
      if (x.primero[2] < r[1]) { lo = Math.max(lo, v[1]); lo2 = Math.max(lo2, v[0]); }
      else if (x.primero[1] > r[2]) { hi = Math.min(hi, v[0]); hi2 = Math.min(hi2, v[1]); }
    }
    if (!(hi > lo)) { lo = lo2; hi = hi2; }
    if (hi > lo && (lo > ts[0] || hi < ts[1])) m.set(s, { w: [lo, hi], exacta: false });
  }
  return m;
}
const TRAMO = 0.04;   // lo que dura un tramo de camino, en años: unos quince días
const clampT = (x, a, b) => Math.max(a, Math.min(b, x));
/** Ventana en que tiene que caer una parada anclada: su fecha afinada con el detalle (un año, un mes, un día). */
function ventanaParada(f) {
  return ventanaFecha(f) || tramo(f);
}
/** Las paradas de los viajes de una persona, en su orden y todavía sin momento. */
function paradasDeViajes(persona) {
  const viajes = BE.D.viajes.filter((v) => esDe(v, persona)).sort((a, b) => (a.fecha?.desde ?? 0) - (b.fecha?.desde ?? 0));
  const todas = [];
  for (const v of viajes) {
    const ps = [...v.paradas].sort((a, b) => a.orden - b.orden);
    const primera = new Map();          // parada de salida → el primero de sus destinos en paralelo
    ps.forEach((p, i) => {
      const lugar = p.unknown_area ? lugarDesconocido(p.unknown_area) : BE.L[p.lugar];
      if (!lugar) return;
      const s = { key: `${v.id}/${p.orden}`, viaje: v, p, lugar, i, n: ps.length, narrativa: !!p.unknown_area || p.fecha?.tipo === 'narrativa' || !momentos(p.fecha || {}) };
      // El primer destino de una salida entra en el reparto; los demás toman su momento después (paralelaDe).
      if (p.branches_from != null && primera.has(p.branches_from)) s.paralelaDe = primera.get(p.branches_from);
      else if (p.branches_from != null) primera.set(p.branches_from, s);
      todas.push(s);
    });
  }
  return todas;
}
/** Ordena las paradas de los viajes de una persona (Pablo si no se dice) y les da un momento.
    Paradas ancladas: su fecha. Cada una va al menos 0.04 años (unos quince días) por cada tramo de camino después de la
    anterior, pero ese empujón nunca la saca de su propia fecha ni la deja después de la muerte de la persona: si no hay
    sitio, las anteriores se adelantan dentro de las suyas y los empujones se acortan (dieciocho paradas de un mismo
    año caben en ese año; tres paradas del 9 de nisán, en ese día). Paradas en tiempo narrativo: repartidas por igual
    entre las dos anclas que las rodean. Los destinos en paralelo que salen de una misma parada (`branches_from`) van a
    la vez: se coloca el primero y los demás toman su momento, sin ir uno detrás de otro. */
function prepararParadas(persona = 'pablo') {
  const todas = paradasDeViajes(persona);
  // Las áreas desconocidas no entran en el reparto: van pegadas a su parada vecina con lugar (colocarAreas). Tampoco
  // los destinos en paralelo que no son el primero de su salida: toman el momento de ese primero.
  const out = enReparto(todas);
  const suceso = SUCESOS_EN_PARADAS.has(persona) ? new Map() : sucesosDeParadas(persona, out);
  const anclas = out.map((s, i) => (s.narrativa && !suceso.has(s) ? -1 : i)).filter((i) => i >= 0);
  // La muerte de la persona (su fecha, sin colocar: colocarla depende de estas paradas) cierra el tiempo de sus paradas.
  const muerte = muerteDe(persona);
  const finVida = muerte ? ventanaFecha(muerte.fecha)?.[1] : null;
  // Primero, cada ancla en su fecha y al menos 0.04 años por tramo después de la anterior (el modelo de Pablo).
  const A = anclas.map((j, k) => {
    const r = suceso.get(out[j]);
    const w = r ? r.w : ventanaParada(out[j].p.fecha);
    let [a, b] = r?.en != null ? [r.en, r.en] : r?.exacta ? w : momentos(out[j].p.fecha);
    // Entre los sucesos que la rodean, su momento de siempre (la mitad del año) si cae dentro; si no, el más cercano.
    if (r && !r.exacta) { const d = Math.min(b - a, w[1] - w[0]); a = clampT(a, w[0], w[1] - d); b = a + d; }
    const hi = finVida != null && finVida > w[0] && finVida < w[1] ? finVida : w[1];
    return { a, b, ini: a, s: out[j], fin: r?.exacta && r.en == null ? Math.min(b, hi) : null, lo: w[0], hi, clave: `${w[0]}|${w[1]}`, sale: r?.sale, g: TRAMO * (j - (k ? anclas[k - 1] : -1)), tramos: TRAMO * (j - (k ? anclas[k - 1] : -1)) };
  });
  // Quien sale hacia un suceso ya va con su camino hecho: no empuja al suceso.
  A.forEach((x, k) => {
    if (k && x.a < A[k - 1].b + x.g && !(A[k - 1].sale && x.a >= A[k - 1].b)) { x.a = A[k - 1].b + x.g; x.b = Math.max(x.b, x.a); }
  });
  // Si ese empujón deja alguna fuera de su fecha (o después de la muerte), las anteriores se adelantan lo justo para que
  // quepa, sin salir de las suyas. Las que comparten una ventana se reparten su anchura: ni el empujón ni la estancia de
  // cada una pasan de la parte que le toca.
  if (A.some((x) => x.a >= x.hi)) {
    const cuenta = new Map();
    A.forEach((x) => cuenta.set(x.clave, (cuenta.get(x.clave) || 0) + 1));
    A.forEach((x) => {
      const n = cuenta.get(x.clave);
      x.g = Math.min(x.g, (x.hi - x.lo) / (n + 1)); x.d = Math.min(x.b - x.a, (x.hi - x.lo) / n);
    });
    let tope = Infinity;
    for (let k = A.length - 1; k >= 0; k--) {
      const x = A[k];
      tope = Math.min(x.hi - Math.max(x.d, Math.min(DIA, (x.hi - x.lo) / 2)), tope - x.d);
      if (x.a > tope) { x.a = Math.max(x.lo, tope); x.b = x.a + x.d; }
      tope = x.a - x.g;
    }
    // Una estancia de años que la anterior empujó vuelve con ella si quedó más lejos que lo que dura el camino: empieza al
    // acabarlo, a unos 30 km por día (de Antípatris a Cesarea llega al día siguiente, Hch 23:32, 33, y no en cinco meses).
    A.forEach((x, k) => {
      const y = A[k - 1];
      if (!y || !(x.hi - x.lo > 1 + 1e-6) || x.a <= x.ini || x.a <= y.b + x.tramos + 1e-9) return;
      const a = Math.max(x.ini, y.b + Math.min(x.g, kmEntre(y.s.lugar, x.s.lugar) / 30 * DIA));
      if (a < x.a) { x.b = Math.max(a, x.b === x.a ? a : x.b); x.a = a; }
    });
    // El empujón se comió el final de las que tienen sucesos: vuelven a durar hasta que acaba el último (el Arca sigue en
    // Ebenézer cuando la capturan). Lo que pase de la siguiente se corta aquí debajo.
    for (const x of A) if (x.fin != null && x.a < x.fin) x.b = Math.max(x.b, x.fin);
    // Las que se adelantan no pasan por encima de la anterior, y la anterior acaba antes de que llegue la siguiente.
    A.forEach((x, k) => {
      if (!k) return;
      const y = A[k - 1];
      x.a = Math.max(x.a, y.a); x.b = Math.max(x.b, x.a);
      if (y.b > x.a) y.b = x.a;
    });
  }
  A.forEach((x, k) => { out[anclas[k]].a = x.a; out[anclas[k]].b = x.b; });
  let prev = -1;
  for (let k = 0; k <= anclas.length; k++) {
    const j = k < anclas.length ? anclas[k] : out.length;
    const nNar = j - prev - 1;
    if (nNar > 0) {
      const primero = out[prev + 1], ultimo = out[j - 1];
      const t0 = prev >= 0 ? out[prev].b : (primero.viaje.fecha?.desde ?? 0);
      const t1 = j < out.length ? out[j].a : ((ultimo.viaje.fecha?.hasta ?? t0) + 1);
      repartirNarrativas(out.slice(prev + 1, j), t0, t1);
    }
    prev = j;
  }
  if (!SUCESOS_EN_PARADAS.has(persona)) ajustarPasos(out, persona);
  else out.forEach((s, i) => {   // las de Pablo ya siguen a sus sucesos: solo les falta durar lo mínimo
    const falta = (PARADA_MINIMA - (s.b - s.a)) / 2;
    if (falta > 0) { s.a = Math.max(s.a - falta, out[i - 1]?.b ?? -Infinity); s.b = Math.min(s.b + falta, out[i + 1]?.a ?? Infinity); }
  });
  for (const s of todas) if (s.paralelaDe) { s.a = s.paralelaDe.a; s.b = s.paralelaDe.b; if (s.paralelaDe.banda) s.banda = s.paralelaDe.banda; }
  // Cada destino en paralelo va justo después del primero de su salida, que es el que tiene su momento.
  const P = colocarAreas(todas.some((s) => s.paralelaDe) ? todas.flatMap((s) => (s.paralelaDe ? [] : [s, ...todas.filter((x) => x.paralelaDe === s)])) : todas);
  P.forEach((s, i) => { s.g = i; s.sel = `parada:${s.key}`; s.titulo = s.lugar.nombre; s.referencia = s.p.referencia; });
  return P;
}
// La dirección lleva la fecha con cuatro decimales (base.js): una parada más corta que esto no se encuentra con la suya.
const PARADA_MINIMA = 1.1e-4;   // unos 58 minutos
/** Los sucesos que fijan las paradas de una persona: [{ e, f, l }]. Fijan los que la ponen en su primer lugar, si una
    parada (f) va a ese sitio, en años que se tocan y con algún versículo en común. Si el suceso cuenta también las paradas
    que siguen (todos sus versículos, en otros de sus lugares) y da tiempo a andarlas, acaba en la última de ellas (l): el
    censo de Joab. No mira el momento de ninguna parada, así que sirve antes de colocarlas. f y l cuentan entre las paradas
    que entran en el reparto (enReparto), que son las mismas para quien pregunte: se busca una vez por persona. */
let fijosCache = null;
const fijosDe = (persona) => viajeDe(persona).fijos;
/** { P, fijos } de una persona: sus paradas en reparto, sin momento, y los sucesos que las fijan. */
function viajeDe(persona) {
  if (!viajeros().has(persona)) return SIN_VIAJE;
  if (fijosCache?.D !== BE.D) fijosCache = { D: BE.D, de: new Map() };
  if (!fijosCache.de.has(persona)) {
    const P = enReparto(paradasDeViajes(persona));
    fijosCache.de.set(persona, { P, fijos: buscarFijos(persona, P) });
  }
  return fijosCache.de.get(persona);
}
const SIN_VIAJE = { P: [], fijos: [] };
/** Las paradas que toman su momento por sí mismas: ni las áreas desconocidas ni los destinos en paralelo. */
const enReparto = (P) => P.filter((s) => !s.lugar.area && !s.paralelaDe);
function buscarFijos(persona, P) {
  const vsGrupo = grupos().get(persona);
  const vs = P.map((s) => versiculos(s.p.referencia)), out = [];
  for (const e of vsGrupo ? sucesosQueCuentan(vsGrupo) : BE.eventsForPerson(persona)) {
    if (e.roles?.[persona]?.role === 'born') continue;   // nadie sale de viaje al nacer
    const lugares = (e.lugares || []).map((id) => BE.L[id]), ve = versiculosDe(e), te = tramo(e.fecha);
    if (!lugares[0] || !te || (!vsGrupo && e.presentes && !e.presentes.includes(persona) && (e.presentes.length || lugares.length > 1))) continue;
    // Una parada con fecha anclada no va a un suceso que solo coloca el relato fuera de ella (Epafras predica antes de 59).
    const v = ventanaEntera(e), cae = ([a, b], ts) => a < ts[1] && ts[0] < b;
    const toca = (s) => { const ts = tramo(s.p.fecha); return !ts || (cae(te, ts) && (s.p.fecha.tipo !== 'anclada' || e.fecha.tipo === 'anclada' || cae(v, ts))); };
    // La que cuenta entera, si la hay; si no, la que más versículos suyos cuenta: a Jerusalén vuelve varias veces.
    const comunes = vs.map((x) => (!seCruzan(ve, x) ? 0 : contiene(ve, x) ? Infinity : cuantos(ve, x)));
    const mejor = (es) => P.reduce((g, s, i) => (comunes[i] > (comunes[g] || 0) && es(s.lugar) && toca(s) ? i : g), -1);
    const exacta = mejor((x) => x.id === lugares[0].id), f = exacta >= 0 ? exacta : mejor((x) => mismoLugar(x, lugares[0]));
    if (f < 0) continue;
    let l = f, camino = 0;
    while (P[l + 1]?.viaje === P[f].viaje && toca(P[l + 1]) && contiene(ve, vs[l + 1]) && lugares.some((x) => mismoLugar(P[l + 1].lugar, x))
      && (camino += pasoHasta(P, l + 1) + PARADA_MINIMA) < (v[1] - v[0]) / 2) l++;
    out.push({ e, f, l });
  }
  return out;
}
const mismoLugar = (x, y) => x === y || (x?.id != null && x.id === y?.id) || kmLugares(x, y) < 2;
/** Los días de camino entre dos paradas seguidas del mismo viaje; entre dos viajes solo cuenta el orden. */
const pasoHasta = (P, i) => (P[i - 1].viaje === P[i].viaje ? tiempoCamino(P[i - 1].lugar, P[i].lugar) : 0);
/** Da su momento definitivo a las paradas, todas a la vez. Cada una tiene un momento preferido (s.a, s.b) y dos puntos
    fijos: cuándo tiene que haber llegado y hasta cuándo no puede irse, por los sucesos en que la persona está allí y por
    la fecha de la parada. Entre una y otra van los días de camino, y ninguna dura menos que PARADA_MINIMA. Donde no
    caben, se acortan por igual los caminos de ese trecho: ganan el orden del relato y estar en el suceso. */
function ajustarPasos(P0, persona) {
  if (!P0.length) return;
  const muerte = muerteDe(persona), fin = finDeVida(muerte, persona) ?? Infinity, fijos = fijosDe(persona);
  // Lo que vive fuera de sus paradas también lo ocupa.
  const suyos = new Set(fijos.map(({ e }) => e)), fuera = BE.eventsForPerson(persona).filter((e) => !suyos.has(e) && e.lugares?.length && (e.presentes || e.personas || []).includes(persona))
    .map((e) => ({ e, v: ventanaEvento(e), lugar: BE.L[e.lugares[0]] })).filter(({ v }) => v).sort((x, y) => x.v[0] - y.v[0]);
  const { P, en } = conLoDeFuera(P0, fijos, fuera), n = P.length;
  const llega = P.map((s) => (s.v ? s.v[0] : Infinity)), sale = P.map((s) => (s.v ? s.v[1] : -Infinity));
  for (const { e, ...x } of fijos) {
    const v = ventanaEvento(e), f = en[x.f], l = en[x.l];
    llega[f] = Math.min(llega[f], v[0]); sale[l] = Math.max(sale[l], Math.min(v[1], fin));
    if (l > f) {
      // Muere donde pasa el suceso de su muerte: las paradas que siguen son de su entierro (a Acab lo llevan a Samaria) y van
      // después de su vida, así que estancias las deja fuera de la línea de tiempo.
      sale[f] = Math.max(sale[f], e === muerte ? Math.min(v[1], fin) : v[0] + PARADA_MINIMA);
      // Y llega a la última antes de que acabe, si otro suceso no lo retiene en las de antes (Pedro, de Samaria a Jerusalén).
      if (!fijos.some((y) => y.e !== e && y.l >= x.f && y.l < x.l && ventanaEvento(y.e)[1] > v[0])) llega[l] = Math.min(llega[l], v[1] - Math.max(PARADA_MINIMA, (v[1] - v[0]) / 50));
    }
  }
  P.forEach((s, i) => {
    if (s.v) return;
    const w = s.p.fecha && ventanaParada(s.p.fecha);
    if (w) { llega[i] = Math.min(llega[i], Math.max(w[1], sale[i]) - PARADA_MINIMA); sale[i] = Math.max(sale[i], Math.min(w[0], llega[i]) + PARADA_MINIMA); }
    llega[i] = Math.min(llega[i], fin - PARADA_MINIMA);
  });
  const paso = P.map((s, i) => (!i ? 0 : s.v ? tiempoCamino(P[i - 1].lugar, s.lugar) : P[i - 1].v ? pieDesde(P[i - 1], s.lugar) : pasoHasta(P, i))), dura = P.map(() => PARADA_MINIMA);
  // De los trechos cortos a los largos: el largo cuenta ya con lo que acortó el corto, y no lo encoge dos veces.
  for (let largo = 1; largo < n; largo++) {
    for (let i = 0; i + largo < n; i++) {
      const j = i + largo, hay = Math.max(0, llega[j] - sale[i]);
      if (hay === Infinity) continue;
      let anda = paso[j], para = 0;
      for (let k = i + 1; k < j; k++) { anda += paso[k]; para += dura[k]; }
      if (!(anda + para > hay + 1e-12)) continue;
      // Cede el camino; las paradas, solo si ni así caben.
      const [f, g] = para < hay * 0.9 ? [(hay - para) / anda, 1] : [hay / (anda + para), hay / (anda + para)];
      for (let k = i + 1; k <= j; k++) { paso[k] *= f; if (k < j) dura[k] *= g; }
    }
  }
  const ultima = [], tarde = [];   // lo más tarde que puede irse y llegar
  for (let i = n - 1; i >= 0; i--) {
    ultima[i] = i < n - 1 ? Math.max(sale[i], tarde[i + 1] - paso[i + 1]) : Infinity;
    tarde[i] = Math.min(llega[i], ultima[i] - dura[i]);
  }
  let antes = -Infinity;
  P.forEach((s, i) => {
    if (s.v) { antes = Math.max(antes, s.v[1]); return; }
    // Ninguna empieza a mitad de un suceso en otro sitio, ni sin tiempo de venir de él o de ir al siguiente.
    for (const x of fuera) {
      const { v } = x;
      if (v[1] < s.a - HUECO_CAMINO || v[0] > s.b + HUECO_CAMINO || mismoLugar(x.lugar, s.lugar)) continue;
      if (v[0] <= s.a && v[1] <= tarde[i]) s.a = Math.max(s.a, Math.min(v[1] + pieDesde(x, s.lugar), tarde[i]));
      else if (v[0] > s.a) s.b = Math.min(s.b, v[0] - tiempoCamino(s.lugar, x.lugar));
    }
    const a = Math.max(Math.min(s.a, tarde[i]), antes + paso[i]), b = Math.max(Math.min(s.b, ultima[i]), a + dura[i], sale[i]);
    s.a = a; s.b = antes = Math.min(b, Math.max(fin, a));
  });
}
/** El camino de un suceso a una parada que va después. Ninguno si el suceso ya nombra ese sitio: el éxodo sale de Ramesés,
    en Egipto. */
const pieDesde = (x, lugar) => (x.e.lugares.includes(lugar.id) ? 0 : tiempoCamino(x.lugar, lugar));
/** Las paradas y, entre ellas, el suceso de fuera de sus viajes que va justo antes del primero que cuenta cada viaje y el
    que va justo después del último: { P, en }, con el sitio de cada parada en la nueva lista. No entra si las paradas de
    en medio van al otro lado de él (enMedio): David lleva la cabeza de Goliat a Jerusalén, 1Sa 17:54, después de que Saúl
    pregunte por él ese mismo día. */
function conLoDeFuera(P0, fijos, fuera) {
  const P = [], en = [], despues = new Set();   // despues: los que van antes del final de un viaje ya puesto
  P0.forEach((s, i) => {
    const suyos = fijos.filter(({ f }) => P0[f].viaje === s.viaje);
    if (suyos.length && P0[i - 1]?.viaje !== s.viaje) {
      const x = suyos.reduce((p, q) => (q.f < p.f ? q : p)), ini = ventanaEvento(x.e)[0], y = fuera.findLast(({ v }) => v[1] <= ini + 1e-9);
      if (y && !P.includes(y) && !despues.has(y) && !fijos.some(({ e, l }) => l < i && ventanaEvento(e)[1] > y.v[0])
        && enMedio(P0.slice(i, x.f), y, { v: [ini], lugar: P0[x.f].lugar }, ini - y.v[1])) P.push(y);
    }
    en.push(P.push(s) - 1);
    if (!suyos.length || P0[i + 1]?.viaje === s.viaje) return;
    const z = suyos.reduce((p, q) => (q.l > p.l ? q : p)), v = ventanaEvento(z.e), w = fuera.find((o) => o.v[0] >= v[1] - 1e-9);
    if (!w || fijos.some(({ e, f }) => f > i && ventanaEvento(e)[0] < w.v[1])) return;
    if (enMedio(P0.slice(z.l + 1, i + 1), { v, lugar: P0[z.l].lugar }, w, w.v[0] - v[1])) P.push(w); else despues.add(w);
  });
  return { P, en };
}
/** ¿Van estas paradas entre lo que acaba en x y lo que empieza en y? Si lo dejan sus fechas y da tiempo (hay) a andarlas,
    aunque sea al doble de paso. */
function enMedio(ss, x, y, hay) {
  const sitios = [x, ...ss, y];
  return ss.every((s) => { const w = s.p.fecha && ventanaParada(s.p.fecha); return !w || (w[1] > x.v.at(-1) && w[0] < y.v[0]); })
    && sitios.reduce((n, s, k) => n + (k ? tiempoCamino(sitios[k - 1].lugar, s.lugar) : 0), 0) / 2 <= hay;
}
/** Reparte por igual entre t0 y t1 las paradas en tiempo narrativo seguidas, cada una dentro de su propia fecha: sin otra
    ancla de ese viaje detrás, t1 es del viaje siguiente, que puede ser años después. Las seguidas con la misma fecha
    van juntas, y dos fechas que se solapan se reparten lo común según cuántas paradas tiene cada una. Si la fecha no
    deja sitio entre t0 y t1, manda el orden. */
function repartirNarrativas(ss, t0, t1) {
  const grupos = [];
  for (const s of ss) {
    const [lo, hi] = tramo(s.p.fecha) || [-Infinity, Infinity], g = grupos.at(-1);
    if (g && g.lo === lo && g.hi === hi) g.ss.push(s); else grupos.push({ lo, hi, ss: [s] });
  }
  let desde = t0;
  grupos.forEach((g, k) => {
    const sig = grupos[k + 1];
    let a = Math.max(desde, g.lo), b = Math.min(t1, g.hi);
    if (sig && Math.max(a, sig.lo) < b) b = Math.max(a, sig.lo) + (b - Math.max(a, sig.lo)) * g.ss.length / (g.ss.length + sig.ss.length);
    if (!(b > a)) { a = Math.min(desde, t1); b = t1; }
    const hueco = (b - a) / (g.ss.length + 1);
    g.ss.forEach((s, m) => { const c = a + (m + 1) * hueco; s.a = c - hueco * 0.2; s.b = c + hueco * 0.2; s.banda = [a, b]; });
    desde = Math.max(desde, g.ss.at(-1).b);
  });
}
/** El «lugar» de una parada que la fuente no sitúa (`unknown_area`): sin id ni punto, con las palabras de la fuente
    como nombre y su rumbo, si lo da. BE.puntoLugar no le encuentra sitio, así que la persona no se dibuja allí y la
    línea de su viaje se desvanece (mapa.js, pintarFundidos). */
function lugarDesconocido(area) {
  return { id: null, nombre: area.words, area: { palabras: area.words, rumbo: area.direction || null, zonas: (area.guesses || []).map(zonaConjeturada) } };
}
/** Una zona que conjeturamos para un área desconocida (`guesses`): la preferida va primera. No se dibuja: la
    cuenta la ficha de su parada, y el mapa solo toma de ella hacia qué lado se desvanece la línea. Es una conjetura con su
    fuente, no lo que dice el texto: nadie se sitúa en ella (BE.puntoLugar no la mira). */
function zonaConjeturada(g) {
  const b = g.bbox, c = g.center ? [g.center.lon, g.center.lat] : [(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2];
  return { nombre: g.name, centro: c, fuentes: g.sources || [], segun: g.according_to, fuerza: g.strength || 'probable',
    razon: g.reason, nota: g.note, estado: g.status };
}
/** Tiempo de cada área desconocida, ya colocadas las demás paradas: un tramo de camino antes de la primera parada con
    lugar de su viaje (de allí vienen) o después de la última (allí van), sin salir de la fecha del viaje si cabe. El
    tramo es el de siempre entre dos paradas, 0.04 años; si la fecha no deja sitio, la mitad de lo que deja. Es una
    estimación: la parada va como narrativa. Un viaje sin ninguna parada con lugar no la coloca. */
function colocarAreas(todas) {
  for (const s of todas) {
    if (!s.lugar.area) continue;
    const delViaje = todas.filter((x) => x.viaje === s.viaje && !x.lugar.area && x.a != null);
    if (!delViaje.length) continue;
    const f = tramo(s.viaje.fecha);
    if (s.i < delViaje[0].i) {
      const k = delViaje[0], hueco = f && k.a - f[0] > DIA ? Math.min(TRAMO, (k.a - f[0]) / 2) : TRAMO;
      s.b = k.a - hueco; s.a = s.b - hueco;
    } else {
      const k = delViaje[delViaje.length - 1], hueco = f && f[1] - k.b > DIA ? Math.min(TRAMO, (f[1] - k.b) / 2) : TRAMO;
      s.a = k.b + hueco; s.b = s.a + hueco;
    }
    s.vecina = s.i < delViaje[0].i ? delViaje[0] : delViaje[delViaje.length - 1];
  }
  return todas.filter((s) => s.a != null);
}

// ---------------------------------------------------------------------------
// Sucesos y cartas en las paradas de Pablo (SUCESOS_EN_PARADAS)
// ---------------------------------------------------------------------------
/** Personas con viajes. */
let viajerosCache = null;
function viajeros() {
  if (viajerosCache && viajerosCache.D === BE.D) return viajerosCache.s;
  viajerosCache = { D: BE.D, s: new Set((BE.D.viajes || []).map(duenoViaje)) };
  return viajerosCache.s;
}
/** Las personas de `personas` que tienen viajes y que estaban allí (`presentes`), en su orden. */
function candidatos(e) {
  const vs = viajeros();
  return (e.personas || []).filter((p) => vs.has(p) && SUCESOS_EN_PARADAS.has(p) && (!e.presentes || e.presentes.includes(p)));
}
/** Paradas de cada persona con viajes y los sucesos y cartas colocados en ellas, una vez por carga de datos:
    { its: Map(persona → { P, m }), quien: Map(suceso → persona) }. Un suceso es de las paradas de la primera de sus
    candidatas que tiene una parada en uno de sus lugares y en su fecha; si ninguna la tiene, no es de ninguna parada y
    se coloca con su fecha y el orden del relato. Se mira con las paradas sin alargar, así que no depende del orden. */
let itCache = null;
function itinerarios() {
  if (itCache && itCache.D === BE.D) return itCache;
  const its = new Map();
  for (const p of viajeros()) if (SUCESOS_EN_PARADAS.has(p)) its.set(p, { P: prepararParadas(p), m: new Map() });
  const quien = new Map();
  for (const e of BE.D.eventos || []) {
    const tr = ventanaFecha(e.fecha);
    if (!tr) continue;
    const p = candidatos(e).find((q) => its.get(q).P.some((s, g) => (e.lugares || []).includes(s.lugar.id) && ventanaEnParada(its.get(q).P, g, tr)));
    if (p) quien.set(e, p);
  }
  itCache = { D: BE.D, its, quien };
  for (const [p, it] of its) it.m = colocarEnParadas(it.P, p, quien);
  return itCache;
}
const SIN_PARADAS = { P: [], m: new Map() };
/** Paradas de una persona. Las de quien no es Pablo siguen a sus sucesos ya colocados, así que se calculan aparte y
    después (itinerarios no las necesita: ningún suceso va en ellas). */
let otrosCache = null;
function itinerario(persona) {
  const it = itinerarios().its.get(persona);
  if (it) return it;
  if (!viajeros().has(persona)) return SIN_PARADAS;
  if (!otrosCache || otrosCache.D !== BE.D) otrosCache = { D: BE.D, its: new Map() };
  if (!otrosCache.its.has(persona)) otrosCache.its.set(persona, { P: prepararParadas(persona), m: new Map() });
  return otrosCache.its.get(persona);
}
/** Quién sitúa al suceso con sus paradas, o null si ninguna parada de nadie lo acoge. */
const viajeroDe = (e) => itinerarios().quien.get(e) || null;
/** Lo más que una parada se alarga hacia cada lado para acoger sus sucesos. Una parada de un solo momento («c. 36 e.c.»)
    no dice cuánto duró: la dejamos en unos días, marcados como estimados, y no en meses (Gál 1:18 habla de quince días). */
const ALCANCE_MAX = 15 * DIA;
/** Tiempo en que la persona puede estar en la parada g: su estancia y, a cada lado, el 40 % del camino hasta la parada
    vecina (la vecina toma otro 40 % y queda un 20 % de camino), sin pasar de ALCANCE_MAX. Sin vecina a un lado, nada más
    lo limita: Saulo ya vivía en Jerusalén antes de salir hacia Damasco. */
function alcance(P, g) {
  const s = P[g];
  const antes = g > 0 ? Math.max(0, s.a - P[g - 1].b) : null;
  const despues = g < P.length - 1 ? Math.max(0, P[g + 1].a - s.b) : null;
  // El camino que queda da para andarlo (tiempoCamino), si deja un día a cada lado.
  const parte = (hueco, x, y) => Math.min(ALCANCE_MAX, 0.4 * hueco, x && y ? Math.max(DIA, (hueco - tiempoCamino(x.lugar, y.lugar)) / 2) : Infinity);
  const solo = P.length < 2 ? 0 : Infinity;
  return [s.a - parte(antes ?? solo, antes == null ? null : P[g - 1], s), s.b + parte(despues ?? solo, s, despues == null ? null : P[g + 1])];
}
/** Versículos de una referencia («Hch 8:3; 9:1, 2», «Hch 21:27–23:30»): [[libro, desde, hasta]], con capítulo × 1000 +
    versículo. Un trozo sin libro sigue el libro del anterior. */
const citasLeidas = new Map();   // el mismo texto se compara con cada parada
function versiculos(texto) {
  if (citasLeidas.has(texto)) return citasLeidas.get(texto);
  const out = [];
  citasLeidas.set(texto, out);
  let libro = null;
  for (const trozo of String(texto || '').split(';')) {
    const m = trozo.trim().match(/^((?:[123]\s?)?\p{L}+\.?)?\s*(\d+):(.+)$/u);
    if (!m) continue;
    if (m[1]) libro = norm(m[1]).replace(/[\s.]/g, '');
    if (!libro) continue;
    const cap = +m[2];
    for (const parte of m[3].split(',')) {
      const r = parte.trim().match(/^(\d+)(?:\s*[-–]\s*(?:(\d+):)?(\d+))?/);
      if (r) out.push([libro, cap * 1000 + +r[1], r[3] ? (r[2] ? +r[2] : cap) * 1000 + +r[3] : cap * 1000 + +r[1]]);
    }
  }
  return out;
}
/** Los versículos de un suceso, una vez: los grupos preguntan por todos los sucesos. */
const citasDeSuceso = new WeakMap();
const versiculosDe = (e) => citasDeSuceso.get(e) || citasDeSuceso.set(e, versiculos((e.pasajes || []).join('; '))).get(e);
/** Los de cada grupo, que no sale en `personas`: los de la referencia de su viaje. Map(grupo → versículos). */
let gruposCache = null;
function grupos() {
  if (gruposCache?.D !== BE.D) gruposCache = { D: BE.D, m: new Map((BE.D.viajes || []).filter((v) => esGrupo(duenoViaje(v))).map((v) => [duenoViaje(v), versiculos(v.referencia)])) };
  return gruposCache.m;
}
/** Los sucesos que cuentan algún versículo de una lista, en el orden de los datos. */
let porLibro = null;
function sucesosQueCuentan(vs) {
  if (porLibro?.D !== BE.D) {
    porLibro = { D: BE.D, m: new Map() };
    (BE.D.eventos || []).forEach((e, i) => { for (const l of new Set(versiculosDe(e).map(([x]) => x))) (porLibro.m.get(l) || porLibro.m.set(l, []).get(l)).push([i, e]); });
  }
  const m = new Map([...new Set(vs.map(([l]) => l))].flatMap((l) => porLibro.m.get(l) || []));
  return [...m].filter(([, e]) => seCruzan(versiculosDe(e), vs)).sort(([i], [j]) => i - j).map(([, e]) => e);
}
/** ¿Comparten algún versículo dos listas de versiculos()? */
const seCruzan = (xs, ys) => xs.some(([l, a, b]) => ys.some(([m, c, d]) => l === m && a <= d && c <= b));
/** Cuántos versículos tienen en común, sin salir de un capítulo. */
const cuantos = (xs, ys) => xs.reduce((n, [l, a, b]) => n + ys.reduce((k, [m, c, d]) => k + (l === m ? Math.max(0, Math.min(b, d) - Math.max(a, c) + 1) : 0), 0), 0);
/** ¿Están todos los versículos de ys en xs? */
const contiene = (xs, ys) => ys.length > 0 && ys.every(([m, c, d]) => xs.some(([l, a, b]) => l === m && a <= c && d <= b));
/** Parte del tramo tr en que la persona está en la parada g: dentro de la estancia si el tramo la toca y ella dura;
    si no (una parada de un solo momento, o un suceso fuera de ella), dentro de su alcance. null si no cabe. */
function ventanaEnParada(P, g, tr) {
  const s = P[g];
  if (s.b - s.a >= 1e-3) {
    const a = Math.max(s.a, tr[0]), b = Math.min(s.b, tr[1]);
    if (b > a) return [a, b];
  }
  const [x, y] = alcance(P, g);
  const a = Math.max(x, tr[0]), b = Math.min(y, tr[1]);
  return b > a ? [a, b] : null;
}
/** Parte del tramo tr que cae fuera de una lista de estancias ordenada, donde no sabemos dónde estaba; si no hay, tr. */
function fueraDeLista(P, tr) {
  const ini = P[0]?.a ?? Infinity, fin = P.at(-1)?.b ?? -Infinity;
  if (tr[0] < fin && fin < tr[1]) return [fin + 1e-3, tr[1]];
  if (tr[0] < ini && ini < tr[1]) return [tr[0], ini];
  return tr;
}
/** Coloca en las paradas P los sucesos que la persona vive (quien) y las cartas que escribe, y alarga cada parada
    para que dure al menos lo que duran ellos: mientras pasan, la persona está allí, no de camino. Lo alargado queda
    fuera de [a0, b0], la estancia que dan los datos, y se muestra como estimado.
    Un suceso con orden_relato va a una parada de sus lugares, en su fecha, que no queda antes de la del suceso anterior
    de su serie: el orden del relato elige la visita (Perga a la vuelta, la carta de Jerusalén después del concilio).
    Entre ellas gana la primera cuya referencia tiene los versículos del suceso (el arresto de Hch 21:27 va en la
    custodia, no en la llegada de Pentecostés; la tormenta de Hch 27, en Cauda y no en Malta); si ninguna, la primera
    de su primer lugar. Sin orden, o si todas quedan antes, va a su primer lugar con paradas en su fecha y gana la
    estancia más larga. Devuelve Map(suceso o carta → [a, b]). */
function colocarEnParadas(P, persona, quien) {
  const m = new Map();
  if (!P.length) return m;
  const cosas = [];
  (BE.D.eventos || []).forEach((e, i) => { if (quien.get(e) === persona) cosas.push({ x: e, i, lugares: e.lugares, tr: ventanaFecha(e.fecha), o: e.orden_relato, vs: versiculosDe(e) }); });
  (BE.D.cartas || []).forEach((c, i) => { if (escritorDe(c) === persona) cosas.push({ x: c, i: 1e9 + i, lugares: c.escrita_en, tr: ventanaFecha(c.fecha) }); });
  const vsParada = P.map((s) => versiculos(s.referencia));
  // En el orden del relato; con el mismo número, el destino de un «tras» va antes.
  cosas.sort((p, q) => {
    if (!p.o || !q.o) return (p.o ? 0 : 1) - (q.o ? 0 : 1) || p.i - q.i;
    if (p.o.serie !== q.o.serie) return p.o.serie < q.o.serie ? -1 : 1;
    if (p.o.orden !== q.o.orden) return p.o.orden - q.o.orden;
    if (q.o.tras === p.x.id) return -1;
    if (p.o.tras === q.x.id) return 1;
    return p.i - q.i;
  });
  const ultima = new Map();   // serie → parada del último suceso de esa serie
  const colocadas = [];
  for (const c of cosas) {
    if (!c.tr) continue;
    const desde = c.o ? (ultima.get(c.o.serie) ?? 0) : 0;
    let elegida = null, libre = null;
    const validas = [];
    for (const id of c.lugares || []) {
      const opciones = [];
      P.forEach((s, g) => { if (s.lugar.id === id) { const w = ventanaEnParada(P, g, c.tr); if (w) opciones.push({ g, w }); } });
      if (!opciones.length) continue;
      if (c.o) validas.push(...opciones.filter((x) => x.g >= desde));
      libre ??= opciones.reduce((x, y) => (y.w[1] - y.w[0] > x.w[1] - x.w[0] ? y : x));
      if (!c.o) break;
    }
    if (c.o) elegida = validas.find((x) => seCruzan(c.vs, vsParada[x.g])) || validas[0] || null;
    if (elegida && c.o) ultima.set(c.o.serie, elegida.g);
    const r = elegida || libre;
    if (r) { m.set(c.x, r.w); colocadas.push({ ...r, c }); } else m.set(c.x, fueraDeLista(P, c.tr));
  }
  m.repartidos = ordenarEnParada(colocadas, m);
  // Las paradas se alargan después de colocarlo todo: el alcance de cada una se mide con las paradas sin alargar.
  for (const s of P) { s.a0 = s.a; s.b0 = s.b; }
  for (const { g, w } of colocadas) { P[g].a = Math.min(P[g].a, w[0]); P[g].b = Math.max(P[g].b, w[1]); }
  repartirPasos(P, new Set(colocadas.map(({ g }) => g)));
  // La banda de las paradas en tiempo narrativo va de la parada anclada anterior a la siguiente, ya alargadas.
  P.forEach((s, g) => {
    if (!s.banda) return;
    let i = g - 1, j = g + 1;
    while (i >= 0 && P[i].narrativa) i--;
    while (j < P.length && P[j].narrativa) j++;
    s.banda = [Math.min(s.a, i >= 0 ? P[i].b : s.banda[0]), Math.max(s.b, j < P.length ? P[j].a : s.banda[1])];
  });
  return m;
}

/** Donde a un tramo le toca ir más deprisa que un barco, las paradas de un momento, sin sucesos, que van entre dos de un
    mismo viaje se reparten los días según lo que hay de una a otra: de Pátara a Tiro hay seis veces más mar que de Cos a
    Rodas. Si alguna sale así de su fecha, se quedan como estaban. */
const BARCO = 5;   // veces el paso de quien va a pie: unos 150 km por día
function repartirPasos(P, conSucesos) {
  const pasa = (i) => i > 0 && i < P.length - 1 && !conSucesos.has(i) && !P[i].narrativa && P[i].b - P[i].a < DIA && P[i - 1].viaje === P[i].viaje && P[i + 1].viaje === P[i].viaje;
  for (let i = 1, j; i < P.length; i = j + 1) {
    for (j = i; pasa(j);) j++;
    if (j === i) continue;
    const pies = P.slice(i, j + 1).map((s, k) => tiempoCamino(P[i + k - 1].lugar, s.lugar)), suma = pies.reduce((n, x) => n + x, 0);
    const ss = P.slice(i, j), dura = ss.map((s) => s.b - s.a), hay = P[j].a - P[i - 1].b - dura.reduce((n, x) => n + x, 0);
    if (!(hay > 0) || !pies.some((x, k) => x > BARCO * (P[i + k].a - P[i + k - 1].b))) continue;
    let t = P[i - 1].b;
    const ini = ss.map((s, k) => { t += hay * pies[k] / suma; const a = t; t += dura[k]; return a; });
    if (ss.every((s, k) => { const w = ventanaParada(s.p.fecha); return w[0] <= ini[k] && ini[k] + dura[k] <= w[1]; })) ss.forEach((s, k) => { s.a = s.a0 = ini[k]; s.b = s.b0 = ini[k] + dura[k]; });
  }
}
/** Los sucesos de una serie que caen en la misma parada y con la misma ventana se la reparten por igual en el orden del
    relato: en Listra lo toman por dios y después lo apedrean. Si entre ellos el relato cuenta otro de esa fecha en que él
    no está, con alguien en común (Agripa visita a Festo antes de oír a Pablo), se le deja su hueco. Una ventana de más
    de un año no se reparte: puede ser lo que dura el suceso (predica dos años en Roma). */
function ordenarEnParada(colocadas, m) {
  const partes = new Map();
  const grupos = new Map();
  for (const x of colocadas) {
    if (!x.c.o) continue;
    const k = `${x.c.o.serie}|${x.g}|${x.w}`;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(x);
  }
  for (const xs of grupos.values()) {
    // Un «tras» ata a uno de ellos a otra serie, que tiene la ventana entera: partida, ya no iría detrás.
    if (xs.some((x) => x.c.o.tras)) continue;
    const [a, b] = xs[0].w;
    if (b - a > 1) continue;
    const { serie } = xs[0].c.o, n1 = xs[0].c.o.orden, n2 = xs.at(-1).c.o.orden;
    // Lo que la serie cuenta justo antes, desde el último suceso que ya tiene su parada, también necesita sitio.
    const n0 = Math.max(-Infinity, ...[...m.keys()].map((e) => e.orden_relato).filter((o) => o?.serie === serie && o.orden < n1).map((o) => o.orden));
    const suyos = new Set(xs.map((x) => x.c.x)), gente = new Set([...suyos].flatMap((e) => e.personas || []));
    const huecos = (BE.D.eventos || []).filter((e) => {
      const o = e.orden_relato, f = o?.serie === serie && o.orden > n0 && o.orden < n2 && !m.has(e) && ventanaFecha(e.fecha);
      // Lo de antes que puede pasar antes de esta ventana no le quita sitio (a Esteban lo eligen meses antes de su muerte).
      return f && f[0] < b && a < f[1] && !(o.orden < n1 && f[0] < a - (b - a)) && (e.personas || []).some((p) => gente.has(p));
    }).map((e) => ({ e, orden: e.orden_relato.orden }));
    if (xs.length + huecos.length < 2) continue;
    const fila = [...xs.map((x) => ({ e: x.c.x, orden: x.c.o.orden, suyo: true })), ...huecos];
    fila.sort((x, y) => x.orden - y.orden);   // estable: con el mismo número, el orden en que se colocaron
    fila.forEach((x, k) => { if (x.suyo) partes.set(x.e, [a + (b - a) * k / fila.length, a + (b - a) * (k + 1) / fila.length]); });
  }
  return partes;
}

// ---------------------------------------------------------------------------
// Dónde se dibuja un lugar
// ---------------------------------------------------------------------------
/** Candidatos por los que se dibuja un lugar sin punto, del preferido al último; nunca uno descartado. */
const PREFERENCIA_PUNTO = ['seguro', 'favorecido_nivel_1', 'tradicion', 'alternativa', 'solo_nivel_2'];
/** Dónde se dibuja un lugar y cuán seguro es: { c: [lon, lat], incierto, candidato } o null si no hay dónde.
    Un lugar con punto va en su punto, incierto si el punto es el de una región o no es seguro (precision zona o
    incierto). Un lugar sin punto va en su candidato preferido de los que se ven (con «Solo fuentes principales», nunca uno que solo propone otra
    fuente): el centro de su zona o de su franja, o el sitio propuesto. Es incierto y lleva el candidato. Sin candidato,
    null: la estancia existe, pero el mapa no la dibuja. Lo usan BE.donde (el marcador de la persona) y el mapa (las
    rutas de los viajes y los nombres del encuadre), así que la persona y la línea de su viaje llegan al mismo sitio. */
function puntoLugar(l) {
  if (!l) return null;
  if (!Array.isArray(l.candidatos)) return l.lat != null && l.lon != null ? { c: [l.lon, l.lat], incierto: l.precision !== 'punto', candidato: null } : null;
  const cs = l.candidatos.filter((c) => PREFERENCIA_PUNTO.includes(c.estado) && !(BE.filtros?.nivel1 && c.estado === 'solo_nivel_2')
    && c.geometria?.lat != null && c.geometria?.lon != null);
  if (!cs.length) return null;
  const c = cs.sort((a, b) => PREFERENCIA_PUNTO.indexOf(a.estado) - PREFERENCIA_PUNTO.indexOf(b.estado))[0], g = c.geometria;
  return { c: g.tipo === 'franja' && g.hasta ? [(g.lon + g.hasta.lon) / 2, (g.lat + g.hasta.lat) / 2] : [g.lon, g.lat], incierto: true, candidato: c };
}
/** Parte de una respuesta de BE.donde que dice dónde se dibuja la persona en un lugar: pos ([lon, lat] o null, si el
    lugar no tiene dónde) e incierto (lo que diga puntoLugar: un candidato o el punto de una región se dibujan como
    posición estimada). */
function sitio(l) {
  const d = puntoLugar(l);
  return { pos: d ? d.c : null, incierto: d ? d.incierto : true };
}
/** Lo mismo de camino entre dos lugares, a la fracción f del tramo; sin posición si uno de los dos no tiene dónde. */
function camino(a, b, f) {
  const x = puntoLugar(a), y = puntoLugar(b);
  return { pos: x && y ? interpolar({ lon: x.c[0], lat: x.c[1] }, { lon: y.c[0], lat: y.c[1] }, f) : null, incierto: !x || !y || x.incierto || y.incierto };
}

/** Is a stay only a pass: a stop with `pass_by` (the ship goes by Salmone, Hch 27:7), or an event that tells one and has that
    place as its first (the storm drives the ship past Cauda)? There the person is never «here»: BE.donde says it in
    `passBy`, and whoever writes the place says that they pass by it. */
const passesBy = (s) => !!(s?.p?.pass_by || s?.passBy);
let passesCache = null;
/** The verses of a reference in every form validate.py allows for a passage («Hch 27:13-38», «Hechos 27», «Flm 10-12»), as
    versiculos() gives them, a whole chapter up to its 999. versiculos() reads fewer forms and stays so: it also places
    people in time, and more matches would move their stays. */
function coveredVerses(texto) {
  const plain = (x) => norm(x).replace(/[\s.]/g, ''), out = [];
  let book = null;
  for (const piece of String(texto || '').split(';')) {
    const m = piece.trim().match(/^((?:[123]\s?)?\p{L}[^\d]*?)?\.?\s*(\d.*)$/u);
    if (!m) continue;
    if (m[1]) { const form = plain(m[1]); book = (BE.D.libros || []).find((l) => [l.abr, l.nombre, ...(l.formas || [])].some((x) => plain(x) === form)) || null; }
    if (!book) continue;
    let chapter = book.capitulos === 1 ? 1 : null;   // with no chapter yet, a bare number is a whole one
    for (const part of m[2].split(',')) {
      const r = part.trim().match(/^(\d+)(?::(\d+))?(?:\s*[-–]\s*(\d+)(?::(\d+))?)?$/);
      if (!r) continue;
      const [a, v, c, b] = r.slice(1).map((x) => (x ? +x : null));
      if (v != null) chapter = a;
      const first = chapter == null ? a * 1000 : chapter * 1000 + (v ?? a);
      out.push([book.slug, first, b != null ? c * 1000 + b : chapter == null ? (c ?? a) * 1000 + 999 : c != null ? chapter * 1000 + c : first]);
      if (b != null) chapter = c;
    }
  }
  return out;
}
const eventVerses = new WeakMap();
function passedIn(e) {
  if (passesCache?.D !== BE.D) passesCache = { D: BE.D, list: (BE.D.viajes || []).flatMap((v) => (v.paradas || []).filter((p) => p.pass_by).map((p) => ({ place: p.lugar, verses: coveredVerses(p.referencia) }))) };
  const at = passesCache.list.filter((x) => x.place === e.lugares?.[0]);
  if (!at.length) return false;
  if (!eventVerses.has(e)) eventVerses.set(e, coveredVerses((e.pasajes || []).join('; ')));
  return at.some((x) => seCruzan(eventVerses.get(e), x.verses));
}
/** Dónde está alguien en t según una lista de paradas ordenadas (el modelo de Pablo). null si ninguna lo cubre. */
function dondeEnParadas(P, t) {
  if (!P.length || t < P[0].a || t > P[P.length - 1].b) return null;
  let lo = 0, hi = P.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (P[m].a <= t) lo = m; else hi = m - 1; }
  const s = P[lo];
  if (t <= s.b || lo === P.length - 1) {
    // Fuera de [a0, b0] la parada está alargada para acoger sus sucesos: esa parte de la estancia es nuestra, estimada.
    const alargada = !s.narrativa && (t < (s.a0 ?? s.a) || t > (s.b0 ?? s.b));
    return { en: s, sig: P[lo + 1] || null, parada: true, passBy: passesBy(s), estimada: s.narrativa || alargada, ...sitio(s.lugar), banda: s.banda || (alargada ? [s.a, s.b] : null) };
  }
  const n = P[lo + 1];
  const f = (t - s.b) / Math.max(1e-6, n.a - s.b);
  const banda = s.narrativa ? s.banda : (n.narrativa ? n.banda : null);
  return { en: s, sig: n, parada: false, f, estimada: s.narrativa || n.narrativa, ...camino(s.lugar, n.lugar, f), banda };
}
/** ¿Dónde está Pablo en t? null si ninguna parada lo cubre. */
const dondeEsta = (t) => dondeEnParadas(BE.P, t);
function viajeActual(w) {
  if (!w || !w.en.viaje) return null;
  if (!w.parada && w.en.i === w.en.n - 1 && w.sig) return w.sig.viaje;
  return w.en.viaje;
}
/** Parte de la fecha f en que una lista de estancias pone a la persona en uno de los lugares.
    Se prueba cada lugar en orden (el primero es el preferido) y, dentro de él, gana la estancia más larga.
    Una estancia sin duración cuenta desde que sale de la anterior hasta que llega a la siguiente.
    Si ninguna encaja, se queda la parte de la fecha que cae fuera de la lista, donde no sabemos dónde estaba. */
function ventanaEnLista(P, f, lugares) {
  const tr = ventanaFecha(f);
  if (!tr) return null;
  for (const id of lugares || []) {
    let mejor = null;
    for (let g = 0; g < P.length; g++) {
      const s = P[g];
      if (s.lugar.id !== id) continue;
      let a = s.a, b = s.b;
      if (b - a < 1e-3) { a = g > 0 ? P[g - 1].b + 1e-3 : a; b = g < P.length - 1 ? P[g + 1].a : b; }
      a = Math.max(a, tr[0]); b = Math.min(b, tr[1]);
      if (b > a && (!mejor || b - a > mejor[1] - mejor[0])) mejor = [a, b];
    }
    if (mejor) return mejor;
  }
  return fueraDeLista(P, tr);
}
const ventanaPablo = (f, lugares) => ventanaEnLista(BE.P, f, lugares);

// ---------------------------------------------------------------------------
// Sucesos: ventana de tiempo, con día hebreo, estación y orden del relato
// ---------------------------------------------------------------------------
/** Sucesos de una misma serie de orden_relato (la armonía A7, los capítulos de Hechos), colocados en el orden del relato.
    Los que tienen fecha de un día o de un mes hacen de anclas y se quedan en su fecha. Los demás van entre las dos anclas
    que los rodean en el relato, repartidos por igual, y cada uno dentro de su propia fecha: una estación o un año no
    es un ancla, es el margen en que tiene que caer (lo de «principios de 33, antes de Betania» queda antes del 8 de
    nisán; las apariciones, entre la resurrección y la ascensión). Si su fecha no cabe entre las anclas, se queda con su
    fecha.
    Los sucesos de las paradas de quien viaja no se reparten: ya están en ellas (colocarEnParadas). Los de la serie que
    comparten con ellos alguna persona siguen el orden del relato respecto a ellos si su fecha lo permite: empiezan
    cuando acaba el anterior (Apolos llega a Éfeso después de que Pablo se embarca) y acaban antes de que empiece el
    posterior (Saulo se convierte en el camino, antes de que Ananías le devuelva la vista en Damasco). Si su fecha no da
    para tanto, se aflojan: desde que empieza el anterior o hasta que acaba el posterior. Esos límites son de ese suceso
    y de nadie más: el relato de Felipe en Samaria (Hch 8) no se aprieta por la conversión de Saulo (Hch 9), que la
    cuenta después pero pasa mientras tanto. Si los límites lo dejan en un ancla (ANCLA_MAX o menos), va ahí, fuera de
    la tanda. Devuelve Map(evento → [a, b]) solo con los que cambian. */
const ANCLA_MAX = 40 * DIA;
// Lo que el orden del relato reparte dentro de un mismo día o mes (repartirAnclas). Va aparte de repartoRelato: cada
// suceso sigue en su fecha, que es exacta, y no pasa a ser una estimación.
const delMismoDia = new Map();
let relatoCache = null;
const sinSitio = new Set();   // cabezas de las cadenas que no cupieron en su trozo (relato-cadenas.test.mjs pide que no haya)
/** Los sucesos que van en el bloque de su cadena, con los plazos del texto. */
const atados = new Set();
/** Los sucesos en que empieza o acaba un plazo que dice el texto. */
const medidos = new Set();
const enParadas = (e) => itinerarios().quien.has(e);
function repartoRelato() {
  if (relatoCache && relatoCache.D === BE.D) return relatoCache.m;
  sinSitio.clear();
  atados.clear();
  medidos.clear();
  delMismoDia.clear();
  const porId = new Map((BE.D.eventos || []).map((e) => [e.id, e]));
  const series = new Map();
  (BE.D.eventos || []).forEach((e, i) => {
    const o = e.orden_relato;
    if (!o) return;
    if (!series.has(o.serie)) series.set(o.serie, { xs: [], fijos: [] });
    const S = series.get(o.serie);
    if (enParadas(e)) { const v = ventanaEnSuParada(e); if (v) S.fijos.push({ e, v }); return; }
    const v = ventanaFecha(e.fecha);
    if (v) S.xs.push({ e, v, i, ancla: v[1] - v[0] <= ANCLA_MAX, lo: -Infinity, hi: Infinity });
  });
  const m = new Map();
  const estado = new Map();
  /** Ventana en que quedó colocado un suceso de otra serie (o de quien viaja), y si de verdad se colocó. En un ciclo de
      series, su fecha. */
  const colocado = (e) => {
    if (enParadas(e)) return { v: ventanaEnSuParada(e), puesto: true };
    const s = e.orden_relato?.serie;
    if (series.has(s) && !estado.has(s)) colocarSerie(s);
    return m.has(e) ? { v: m.get(e), puesto: true } : { v: ventanaFecha(e.fecha), puesto: false };
  };
  const comparten = (a, b) => (a.personas || []).some((p) => (b.personas || []).includes(p));
  const cabe = (x, lo, hi) => Math.min(x.v[1], hi) - Math.max(x.v[0], lo) > 2e-4;
  function colocarSerie(s) {
    estado.set(s, 'en curso');
    const { xs, fijos } = series.get(s);
    xs.sort((x, y) => x.e.orden_relato.orden - y.e.orden_relato.orden || x.i - y.i);
    // Tandas: lo que va entre dos anclas del relato. Una tanda empieza cuando acaba la última ancla anterior y termina
    // cuando empieza la siguiente.
    // Si el ancla anterior acaba después de que empiece la siguiente (un mes y un día de ese mes), la tanda empieza con
    // el ancla anterior.
    let fin = -Infinity, ini = -Infinity, tanda = [], vuelta = [];
    // Una vuelta atrás del relato (ver más abajo) se reparte aparte, sin las anclas de alrededor.
    // Si es un solo acto y le quedan decenios de duda, un año en medio, como a los sueltos.
    const cerrarVuelta = () => {
      if (vuelta.length) colocar(vuelta, -Infinity, Infinity, m, cadenas(vuelta));
      for (const { e } of vuelta) { const w = m.get(e); if (w && w[1] - w[0] > SUELTO) m.set(e, unAno(w)); }
      vuelta = [];
    };
    const cerrar = (inicio) => {
      cerrarVuelta();
      if (tanda.length) colocar(tanda, fin < inicio ? fin : ini, inicio, m, cadenas(tanda));
      tanda = [];
    };
    // Un día dentro del mes del ancla anterior la acorta: lo que sigue al 15 de nisán no espera a que acabe nisán.
    const anclar = (v) => { cerrar(v[0]); fin = v[0] >= ini ? v[1] : Math.max(fin, v[1]); ini = v[0]; };
    for (const [k, x] of xs.entries()) {
      // orden_relato.tras de otra serie (Matías se elige después de la ascensión, que va en la armonía A7 y no en
      // Hechos): si ese suceso quedó colocado, o su fecha ya es un ancla, hace de ancla justo antes de él: lo anterior del
      // relato acaba antes, y él empieza después. Si se quedó con una fecha larga (un año entero), solo él empieza
      // cuando acaba: esa fecha no aprieta al resto de la serie. De la misma serie ya va antes en el orden.
      let atras = false;
      const t = x.e.orden_relato.tras ? porId.get(x.e.orden_relato.tras) : null;
      if (t && t !== x.e) {
        const otra = t.orden_relato?.serie !== s || enParadas(t);
        const { v, puesto } = colocado(t);
        // Si lo anterior del relato ya va después de ese suceso, el relato vuelve atrás (Rezón se hace rey en Damasco tras
        // una guerra de David, y se cuenta en la vejez de Salomón): solo sujeta a este.
        atras = v && tanda.some((y) => y.v[0] >= v[1]);
        if (v && otra && !atras && (puesto || v[1] - v[0] <= ANCLA_MAX)) anclar(v);
        else if (v && (otra || atras)) {
          if (v[1] < x.v[1] - 2e-4) x.lo = Math.max(x.lo, v[1]);
          // Los dos acaban a la vez. Si aquel está colocado, basta con que este no empiece antes; si es todo un año, este
          // se queda con su fecha entera (Adoram, el año en que se divide el reino) y no aprieta a los demás.
          else if (puesto && v[0] < x.v[1] - 2e-4) x.lo = Math.max(x.lo, v[0]);
          else continue;
        }
      }
      // Límites de los sucesos de las paradas: lo que el relato cuenta después de uno de ellos no empieza antes que él
      // (el entierro de Esteban y Felipe en Samaria, después de su muerte); si comparten persona, empieza cuando acaba,
      // y lo que cuenta antes acaba antes de que él empiece.
      let loE = -Infinity, loI = -Infinity, hiI = Infinity, hiE = Infinity;
      for (const y of fijos) {
        const oy = y.e.orden_relato.orden, ox = x.e.orden_relato.orden, junto = comparten(y.e, x.e);
        if (oy < ox && y.v[0] < x.v[1]) { loE = Math.max(loE, junto ? y.v[1] : y.v[0]); loI = Math.max(loI, y.v[0]); }
        if (junto && oy > ox && y.v[1] > x.v[0]) { hiI = Math.min(hiI, y.v[0]); hiE = Math.min(hiE, y.v[1]); }
      }
      if (!x.ancla && (loI > -Infinity || hiE < Infinity)) {
        const lo0 = x.lo;
        const [l, h] = [[loE, hiI], [loI, hiI], [loE, hiE], [loI, hiE]].find(([l, h]) => cabe(x, Math.max(lo0, l), h)) || [loI, hiE];
        x.lo = Math.max(lo0, l); x.hi = h;
        const w = [Math.max(x.v[0], x.lo), Math.min(x.v[1], x.hi)];
        // Sujeto por los dos lados a unos días: va ahí, como un suceso de las paradas, y no mueve a nadie más.
        if (x.hi < Infinity && w[1] - w[0] <= ANCLA_MAX) {
          // Sin sitio entre sus límites: va al borde de su fecha que queda junto al límite, nunca fuera de ella.
          if (!(w[1] - w[0] > 2e-4)) w.splice(0, 2, ...(x.lo >= x.v[1] ? [x.v[1] - DIA, x.v[1]] : [x.v[0], x.v[0] + DIA]));
          if (w[0] > x.v[0] + 1e-6 || w[1] < x.v[1] - 1e-6) m.set(x.e, w);
          continue;
        }
      }
      // También es una vuelta atrás lo que acaba antes de que empiece algo ya contado (la cojera de Mefibóset, contada en
      // la muerte de Is-Bóset). Va en su fecha, con lo que se cuenta seguido, y no aprieta a los demás de la tanda.
      if (!x.ancla && (atras || tanda.some((y) => y.v[0] >= x.v[1]))) {
        if (atras || vuelta.some((y) => y.v[0] >= x.v[1])) cerrarVuelta();
        vuelta.push(x);
        continue;
      }
      // Y se adelanta lo que empieza cuando lo siguiente ya acabó, si lo siguiente sí sigue a lo anterior (Esaú se va a
      // Seír al morir Isaac, contado antes de la venta de José): va en su fecha.
      const sig = xs[k + 1];
      if (!x.ancla && sig && tanda.length && sig.v[1] <= x.v[0] && sig.v[0] >= tanda.at(-1).v[0]) continue;
      if (!x.ancla) cerrarVuelta();
      if (!x.ancla) { tanda.push(x); continue; }
      anclar(x.v);
    }
    cerrar(Infinity);
    repartirAnclas(xs.filter((x) => x.ancla));
    estado.set(s, 'hecha');
  }
  for (const s of series.keys()) if (!estado.has(s)) colocarSerie(s);
  // El destino de un «tras» puede quedar colocado después que él (un ciclo de series) o dentro del mismo día o mes: el que
  // se quedó con su fecha entera empieza entonces cuando acaba su destino.
  const queda = (e, f) => m.get(e) || delMismoDia.get(e) || f;
  for (const { xs } of series.values()) for (const [k, x] of xs.entries()) {
    const t = x.e.orden_relato.tras && porId.get(x.e.orden_relato.tras);
    if (!t || t === x.e || enParadas(t) || queda(x.e, x.v) !== x.v) continue;
    // Un destino que tiene su día en los datos no se reparte: vale su fecha (Nabucodonosor sube al trono el 1 de elul).
    const suya = ventanaFecha(t.fecha), w = queda(t, suya && suya[1] - suya[0] <= ANCLA_MAX ? suya : null);
    if (!w || !(x.v[0] < w[0] - 1e-9 && x.v[1] - w[1] > 2e-4)) continue;
    // Y acaba, como muy tarde, cuando acaba lo que su serie cuenta luego: el aviso a Guedalías no pasa del mes de su muerte.
    const fin = Math.min(x.v[1], ...xs.slice(k + 1).map((y) => queda(y.e, y.v)).filter((v) => v[0] >= w[1] - 1e-9).map((v) => v[1]));
    (x.ancla ? delMismoDia : m).set(x.e, [w[1], fin - w[1] > 2e-4 ? fin : x.v[1]]);
  }
  relatoCache = { D: BE.D, m };
  return m;
}
/** Los sucesos seguidos de una serie con la misma fecha de un día o de un mes se reparten esa fecha por igual, en el orden
    del relato: la cena, Getsemaní y el Gólgota son el mismo 14 de nisán, pero nadie está en los tres sitios a la vez. Si
    el relato cuenta antes o después un día de ese mes, el mes empieza o acaba en él (las leyes de Levítico 11, después
    del 8 de nisán de Levítico 9). */
function repartirAnclas(xs) {
  for (let i = 0, j; i < xs.length; i = j) {
    let [a, b] = xs[i].v;
    for (j = i + 1; j < xs.length && xs[j].v[0] === a && xs[j].v[1] === b;) j++;
    const dentro = (x) => x.v[0] >= a && x.v[1] <= b && x.v[1] - x.v[0] < b - a - 1e-9;
    const lo = Math.max(a, ...xs.slice(0, i).filter(dentro).map((x) => x.v[1])), hi = Math.min(b, ...xs.slice(j).filter(dentro).map((x) => x.v[0]));
    const recorta = lo < hi && (lo > a || hi < b);
    if (lo < hi) [a, b] = [lo, hi];
    // El que sigue y empieza ese mismo día, pero acaba otro (el éxodo, el 14 y el 15 de nisán), toma también su parte de este.
    const sigue = xs[j]?.e.fecha.detalle?.hasta_dia && xs[j].v[0] === xs[i].v[0] ? 1 : 0, paso = (b - a) / (j - i + sigue);
    if (j - i + sigue > 1 || recorta) for (let k = i; k < j + sigue; k++) delMismoDia.set(xs[k].e, [a + (k - i) * paso, k < j ? a + (k - i + 1) * paso : xs[k].v[1]]);
    j += sigue;
  }
}
/** Sucesos sueltos: un acto de alguien (tiene `personas`) sin orden_relato y del que solo se sabe que cae en un tramo de
    más de SUELTO años («entre 647 y 607, durante la obra de Jeremías»). Ese tramo es la duda sobre su fecha, no lo que
    dura: se le da un año, en medio. Los que comparten tramo y persona se lo reparten en el orden de sus pasajes, para que nadie
    esté en dos sitios a la vez; si ninguno sitúa a nadie, todos van en medio. Es una estimación (son de fecha narrativa) y la línea sigue dibujando el
    tramo entero como su margen. Map(evento → [a, b]). */
const SUELTO = 20;
const unAno = ([a, b]) => [(a + b) / 2 - 0.5, (a + b) / 2 + 0.5];
let sueltosCache = null;
function sueltos() {
  if (sueltosCache?.D === BE.D) return sueltosCache.m;
  const m = new Map(), grupos = [];
  for (const e of BE.D.eventos || []) {
    if (e.orden_relato || e.fecha?.tipo !== 'narrativa' || !(e.personas || []).length || enParadas(e)) continue;
    const v = ventanaFecha(e.fecha);
    if (!v || !(v[1] - v[0] > SUELTO)) continue;
    const suyos = grupos.filter((g) => g.v[0] === v[0] && g.v[1] === v[1] && e.personas.some((p) => g.quien.has(p)));
    for (const x of suyos) grupos.splice(grupos.indexOf(x), 1);
    grupos.push({ v, quien: new Set([...e.personas, ...suyos.flatMap((x) => [...x.quien])]), es: [...suyos.flatMap((x) => x.es), e] });
  }
  const primero = (e) => versiculos((e.pasajes || [])[0])[0] || ['', 0];
  const situa = (e) => !!e.lugares?.length && (e.presentes || e.personas).length > 0;
  for (const { v: [a, b], es } of grupos) {
    if (!es.some(situa)) { es.forEach((e) => m.set(e, unAno([a, b]))); continue; }
    es.sort((x, y) => { const p = primero(x), q = primero(y); return p[0] < q[0] ? -1 : p[0] > q[0] ? 1 : p[1] - q[1]; });
    const paso = (b - a) / es.length;
    es.forEach((e, k) => m.set(e, unAno([a + k * paso, a + (k + 1) * paso])));
  }
  sueltosCache = { D: BE.D, m };
  return m;
}
// Un mes del relato es un mes lunar; un año, uno de los nuestros.
const PLAZO = { days: DIA, months: MES_LUNAR, years: 1 };
/** Años que el relato dice que pasan (orden_relato.elapsed; meses y días se suman), o null si el texto no da la cifra. */
const plazo = (el) => { const ks = Object.keys(PLAZO).filter((k) => typeof el[k] === 'number'); return ks.length ? ks.reduce((n, k) => n + el[k] * PLAZO[k], 0) : null; };
/** Kilómetros en línea recta entre los puntos en que se dibujan dos lugares (puntoLugar), o Infinity si uno no tiene dónde. */
function kmLugares(x, y) {
  const a = puntoLugar(x), b = puntoLugar(y);
  return a && b ? kmEntre({ lat: a.c[1], lon: a.c[0] }, { lat: b.c[1], lon: b.c[0] }) : Infinity;
}
/** Lo que se tarda a pie de un lugar a otro, en años: unos 30 km por día. Cero si uno no tiene dónde. */
function tiempoCamino(x, y) {
  const km = kmLugares(x, y);
  return km < Infinity ? km / 30 * DIA : 0;
}
/** Quien está en el suceso x y antes en alguno de xs, los de su cadena, viene del último de ellos: [[índice en xs, camino hasta x]].
    Un suceso pone a la persona en su primer lugar (estancias); con `presentes` vacío y un solo lugar, basta su viaje (sucesosDeParadas). */
function viajesHasta(xs, x) {
  const sitio = (y) => BE.L[(y.e.lugares || [])[0]], estan = (y) => (y.e.personas || []).filter((p) => !y.e.presentes || y.e.presentes.includes(p) || (!y.e.presentes.length && y.e.lugares.length === 1));
  if (!sitio(x)) return [];
  const de = new Set(estan(x).map((p) => xs.findLastIndex((y) => sitio(y) && estan(y).includes(p))));
  return [...de].filter((n) => n >= 0).map((n) => [n, tiempoCamino(sitio(xs[n]), sitio(x))]).filter(([, c]) => c > 0);
}
/** Reparte los sucesos de un mismo día: del primero al último no pasan más de dieciocho horas, y queda la noche para el
    que llega al amanecer (los mensajeros corren de Bahurim al Jordán). */
function enUnDia(xs, off) {
  const a = off.get(xs[0]), cabe = 3 / 4 * DIA;
  if (off.get(xs.at(-1)) - a > cabe + 1e-9) xs.forEach((y, k) => off.set(y, a + cabe * k / (xs.length - 1)));
}
/** Cadenas de una tanda (be-64b.15). Un suceso con orden_relato.elapsed se ata al suceso anterior de su serie, o al de
    `since` (la cabeza de la cadena o uno atado de ella), y con él forma un bloque del largo que dice el texto: empieza a ese plazo del suceso al que se ata; sin cifra
    en el texto, un día después, lo mínimo que se dibuja, o lo que tarda en llegar a pie quien está en los dos (tiempoCamino).
    Dos del mismo día van con seis horas entre uno y otro, para que se vea su orden, o con menos si son tantos que no
    cabrían: del primero al último no pasan más de dieciocho (enUnDia). Los que no llevan elapsed entre dos atados se reparten por igual entre ellos (el Arca pasa por
    Asdod, Gat y Ecrón dentro de los siete meses). Cada uno dura hasta que empieza el siguiente, y el último, un día;
    si alguien suyo tiene que ir después a otro sitio, acaba a tiempo para que le quede el camino.
    Devuelve [{ xs, ini, dur, largo }]: los sucesos de la tanda, dónde empieza cada uno (años desde el primero), cuánto
    dura y el largo del bloque. Un `since` que no está en la cadena, o fechas que no se tocan, la cortan ahí;
    validate.py no deja escribir ninguno de los dos. */
function cadenas(tanda) {
  const out = [];
  let C = null;
  const soltar = () => {
    if (C && C.xs.length > 1) {
      const xs = C.xs, ini = xs.map((y) => C.off.get(y)), largo = ini.at(-1) + DIA;
      const dur = ini.map((a, k) => (k + 1 < ini.length ? ini[k + 1] : largo) - a);
      // Si la cifra es de camino (`travel`: cuarenta días hasta Horeb), quien va sale enseguida y el camino dura esa cifra.
      xs.forEach((x, k) => { for (const [n, pie] of viajesHasta(xs.slice(0, k), x)) { const el = x.e.orden_relato?.elapsed, c = el?.travel ? plazo(el) : pie; dur[n] = Math.min(dur[n], Math.max(DIA / 4, ini[k] - c - ini[n])); } });
      out.push({ xs, ini, dur, largo });
    }
    C = null;
  };
  tanda.forEach((x, k) => {
    const el = x.e.orden_relato?.elapsed;
    if (!el) { C?.pend.push(x); return; }
    // Sin `since` se ata al suceso de justo antes. Si ese no está atado, la cadena de antes acaba y empieza otra en él.
    if (!el.since && C && C.xs.at(-1) !== tanda[k - 1]) soltar();
    if (!C) {
      if (!k || el.since) return;
      C = { xs: [tanda[k - 1]], off: new Map([[tanda[k - 1], 0]]), pend: [], v: tanda[k - 1].v, fijos: [] };
    }
    const prev = C.xs.length - 1;
    const ref = el.since ? C.xs.find((y) => y.e.id === el.since) : C.xs.at(-1);
    let v = C.v;
    for (const y of [...C.pend, x]) v = [Math.max(v[0], y.v[0]), Math.min(v[1], y.v[1])];
    if (!ref || !(v[1] > v[0])) { soltar(); return; }
    let ult = C.off.get(C.xs.at(-1)), o = C.off.get(ref) + (plazo(el) ?? DIA);
    // La cifra del texto gana a los pasos sin cifra que hay desde `since`: se acortan hasta que quepan. Los tramos que ya
    // tienen su cifra (C.fijos, [desde, hasta]) se quedan enteros, y uno que viene de antes de `since` fija dónde acaba.
    const r = C.xs.indexOf(ref), n0 = Math.max(r, ...C.fijos.filter(([i]) => i < r).map(([, j]) => j)), base = C.off.get(C.xs[n0]);
    if (plazo(el) != null && ult > base && o < ult + DIA / 4) {
      const pasos = C.xs.slice(n0 + 1).map((y, i) => ({ y, largo: C.off.get(y) - C.off.get(C.xs[n0 + i]), fijo: C.fijos.some(([i0, j]) => i0 >= n0 && i0 <= n0 + i && n0 + i < j) }));
      const suma = (f) => pasos.reduce((n, q) => n + (q.fijo === f ? q.largo : 0), 0), libre = o - base - suma(true);
      if (libre > 0 && suma(false) > 0) {
        const f = libre * (1 - 1 / (C.xs.length - n0)) / suma(false);
        let en = base;
        for (const q of pasos) { en += q.fijo ? q.largo : q.largo * f; C.off.set(q.y, en); }
        ult = en;
      }
    }
    if (o <= ult) o = ult + DIA / 4;   // el orden del relato manda
    // Sin cifra, cada uno de los que faltan espera a que lleguen los suyos.
    const llegan = (y, a) => Math.max(a, ...viajesHasta(C.xs, y).map(([n, c]) => C.off.get(C.xs[n]) + DIA / 4 + c));
    C.pend.forEach((y, n) => {
      const a = ult + (o - ult) * (n + 1) / (C.pend.length + 1);
      C.off.set(y, plazo(el) == null ? llegan(y, Math.max(a, C.off.get(C.xs.at(-1)) + DIA / 4)) : a); C.xs.push(y);
    });
    C.pend = [];
    if (plazo(el) == null) o = llegan(x, Math.max(o, C.off.get(C.xs.at(-1)) + DIA / 4));
    C.xs.push(x); C.off.set(x, o); C.v = v;
    // Mismo día: el primero de la racha y todos los que le siguen, también los que no llevan plazo entre dos de ella.
    C.dia = plazo(el) !== 0 ? null : C.dia != null && r >= C.dia ? C.dia : r === prev ? r : null;
    if (C.dia != null) enUnDia(C.xs.slice(C.dia), C.off);
    if (plazo(el) != null) { C.fijos.push([r, C.xs.length - 1]); medidos.add(ref.e).add(x.e); }
  });
  soltar();
  return out;
}
/** Dónde empieza cada uno de los sucesos xs que se reparten un trozo de este largo, y al final el largo. Va por igual, menos
    donde a alguien no le da tiempo a llegar a pie desde su suceso anterior (de Petor al Arnón, en los días que toca a cada
    escena de Balaam) o no cabe una cadena (cads): entonces primero se apartan el camino y la cadena, y el resto va por
    igual. Si no caben, el camino se acorta. */
function repartir(xs, largo, cads) {
  const n = xs.length, paso = largo / n, igual = [...xs.map((x, k) => k * paso), largo];
  const pies = xs.map((x, k) => viajesHasta(xs.slice(0, k), x));
  const bloques = cads.map((c) => [xs.indexOf(c.xs[0]), xs.indexOf(c.xs.at(-1)) + 1, c.largo + 1.1e-3]).filter(([i, j]) => i >= 0 && j > i);
  if (!pies.some((vs, k) => vs.some(([i, c]) => c > (k - i) * paso - Math.min(DIA, paso / 2))) && bloques.every(([i, j, c]) => (j - i) * paso >= c)) return igual;
  const prueba = (queda, f) => {
    const ini = [0];
    for (let k = 1; k <= n; k++) ini[k] = Math.max(ini[k - 1] + queda, ...(pies[k] || []).map(([i, c]) => ini[i] + queda + c * f), ...bloques.filter(([, j]) => j === k).map(([i, , c]) => ini[i] + c));
    return ini;
  };
  const mayor = (tope, q) => { let a = 0, b = tope; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (q(m)[n] <= largo) a = m; else b = m; } return q(a); };
  const poco = paso / 4;
  let out = prueba(poco, 1)[n] <= largo ? mayor(paso, (d) => prueba(d, 1)) : prueba(poco, 0)[n] <= largo ? mayor(1, (f) => prueba(poco, f)) : igual;
  out = [...out]; out[n] = largo;
  return out;
}
/** Coloca una tanda entre lo (fin del ancla anterior) y hi (inicio de la siguiente) sin romper el orden del relato ni
    sacar a nadie de su fecha. Los seguidos con la misma fecha y los mismos límites propios (x.lo y x.hi, de un «tras» o
    de los sucesos de quien viaja) forman un grupo. Cada grupo empieza donde acaba el anterior y no antes de su límite
    propio; si sus fechas se solapan, el trozo común se reparte entre los dos según cuántos sucesos lleva cada uno.
    El límite propio de fin (x.hi) solo acorta a su grupo: no empuja hacia atrás a los anteriores. Si lo deja sin sitio,
    el grupo va junto a ese límite, con lo que le tocaba. Dentro de un grupo, los sucesos se reparten por igual.
    Después, cada cadena (cadenas) toma el trozo que el reparto dio a sus sucesos y va en medio de él, con los plazos del
    texto: lo de fuera queda donde estaba. Si no cabe, sus sucesos se quedan con su reparto y la cadena se apunta en
    sinSitio. */
function colocar(tanda, lo, hi, m, cads = []) {
  const pos = new Map();
  const grupos = [];
  for (const x of tanda) {
    const g = grupos.at(-1);
    const xlo = x.lo ?? -Infinity, xhi = x.hi ?? Infinity;
    if (g && g.v[0] === x.v[0] && g.v[1] === x.v[1] && g.lo === xlo && g.hi === xhi) g.xs.push(x);
    else grupos.push({ v: x.v, lo: xlo, hi: xhi, xs: [x] });
  }
  const n = grupos.length;
  for (let j = 0; j < n; j++) grupos[j].L = Math.max(lo, grupos[j].v[0], grupos[j].lo, j ? grupos[j - 1].L : -Infinity);
  for (let j = n - 1; j >= 0; j--) grupos[j].U = Math.min(hi, grupos[j].v[1], j < n - 1 ? grupos[j + 1].U : Infinity);
  let inicio = grupos[0].L;
  grupos.forEach((g, j) => {
    const U = Math.min(g.U, g.hi);
    let fin = U;
    const h = grupos[j + 1];
    if (h) {
      const a = Math.max(h.L, inicio), b = U;
      // Las cadenas del siguiente tienen que caber (los siete años de Nabucodonosor, antes de la campaña de Egipto).
      const pide = cads.reduce((n, c) => n + (c.xs.every((x) => h.xs.includes(x)) ? c.largo + 1.1e-3 : 0), 0);
      const h2 = grupos[j + 2], hU = Math.min(h.U, h.hi), a2 = h2 && Math.max(h2.L, a);
      const finH = h2 && hU > a2 ? a2 + (hU - a2) * h.xs.length / (h.xs.length + h2.xs.length) : hU;
      const igual = a + (b - a) * g.xs.length / (g.xs.length + h.xs.length);
      const corte = !(b > a) ? b : pide && finH - igual < pide && finH - a > pide * 1.01 ? finH - pide : igual;
      fin = Math.min(corte, U);
      g.sig = Math.max(corte, h.L);
    }
    let a = Math.max(inicio, g.L), b = fin, junto = false;
    inicio = g.sig ?? inicio;
    if (!(b - a > 2e-4) && g.hi < Infinity) {      // su límite propio de fin lo deja sin sitio: va junto a ese límite
      b = Math.min(g.hi, g.v[1]);
      a = Math.max(g.v[0], g.lo, b - Math.max(fin - a, DIA));
      junto = true;
    }
    if (!(b - a > 2e-4)) return;                   // no cabe entre las anclas: cada uno se queda con su fecha
    const paso = (b - a) / g.xs.length;
    const ini = repartir(g.xs, b - a, cads);
    g.xs.forEach((x, k) => {
      // Junto a su límite, el último acaba en él y no un poco antes: ese límite puede ser el final del destino de su
      // «tras» (la expulsión del inmoral, entre la visita de Estéfanas y 1 Corintios, que acaban juntas en Éfeso).
      const corte = junto && k === g.xs.length - 1 ? 0 : Math.min(1e-3, paso / 10);
      const w = [a + ini[k], a + ini[k + 1] - corte];
      pos.set(x, w);
      // Solo cambia si se aparta de su fecha más que el corte del final.
      if (w[0] > x.v[0] + 1e-6 || w[1] < x.v[1] - corte - 1e-6) m.set(x.e, w);
    });
  });
  for (const c of cads) {
    const ws = c.xs.map((x) => pos.get(x));
    const a = ws[0]?.[0], b = ws.at(-1)?.[1];
    if (ws.some((w) => !w) || !(b - a >= c.largo)) { sinSitio.add(c.xs[0].e.id); continue; }
    const t = a + (b - a - c.largo) / 2;   // en medio: es lo que menos afirma sobre el año
    const nuevas = c.xs.map((x, k) => [t + c.ini[k], t + c.ini[k] + c.dur[k] - Math.min(1e-3, c.dur[k] / 10)]);
    // Cada suceso dentro de su propia fecha, o la cadena no va.
    if (nuevas.some((w, k) => w[0] < c.xs[k].v[0] - 1e-9 || w[1] > c.xs[k].v[1] + 1e-9)) { sinSitio.add(c.xs[0].e.id); continue; }
    c.xs.forEach((x, k) => {
      atados.add(x.e);
      const w = nuevas[k], corte = Math.min(1e-3, c.dur[k] / 10);
      if (w[0] > x.v[0] + 1e-6 || w[1] < x.v[1] - corte - 1e-6) m.set(x.e, w); else m.delete(x.e);
    });
  }
}
/** Un suceso no dura hasta que empieza el siguiente si alguien suyo tiene que ir andando de uno a otro: acaba cuando sale.
    El camino es el que cuentan las paradas de su viaje (fijosDe) o, si no hay, el directo. A cada suceso le queda al menos
    un día, o la mitad de lo que duraba. Se mira por persona y solo cuando se pregunta por un suceso suyo: { fin, ini }.
    fin: Map(suceso → hasta cuándo puede durar). ini: Map(suceso → [[[y, camino]]]): cada lista dice de dónde viene, y
    empieza lo que tarda ese camino después de que acabe el suceso y o, sin suceso, en ese momento. */
let pasosCache = null;
function pasosDe(quien) {
  if (pasosCache?.D !== BE.D) pasosCache = { D: BE.D, de: new Map() };
  if (pasosCache.de.has(quien)) return pasosCache.de.get(quien);
  const fin = new Map(), ini = new Map(), { P, fijos } = SUCESOS_EN_PARADAS.has(quien) ? SIN_VIAJE : viajeDe(quien);
  pasosCache.de.set(quien, { fin, ini });
  const acaba = (x, hasta) => { if (hasta < (fin.get(x.e) ?? Infinity)) fin.set(x.e, hasta); };
  const empieza = (x, llega) => (ini.get(x.e) || ini.set(x.e, []).get(x.e)).push(llega);
  const fecha = P.map((s) => s.p.fecha && ventanaParada(s.p.fecha)), paso = P.map((s, i) => (i ? pasoHasta(P, i) + PARADA_MINIMA : 0));
  // Un viaje que empieza donde acabó el anterior sigue el mismo camino.
  const sigue = P.map((s, i) => i > 0 && (P[i - 1].viaje === s.viaje || mismoLugar(P[i - 1].lugar, s.lugar)));
  // Para llegar al suceso siguiente, y a cada parada antes de que acabe su fecha; y después de venir del anterior, y de
  // cada parada, que no es de antes de su fecha.
  const suyos = fijos.filter(({ e }) => !esGrupo(quien) || !enParadas(e)).map((x) => ({ ...x, v: ventanaEntera(x.e) }));
  for (const x of suyos) {
    let camino = 0;
    for (let i = x.l + 1; sigue[i]; i++) {
      camino += paso[i];
      if (fecha[i]) acaba(x, fecha[i][1] - camino);
      for (const y of suyos) {
        if (x.v[0] >= y.v[0]) continue;
        if (y.f === i) acaba(x, y.v[0] - camino);
        else if (y.l === i && y.f <= x.l) acaba(x, y.v[1] - camino);
      }
    }
    const llega = [];
    camino = 0;
    for (let i = x.f; sigue[i]; i--) {
      camino += paso[i];
      if (fecha[i - 1]) llega.push([null, fecha[i - 1][0] + camino]);
      for (const y of suyos) if (y.l === i - 1 && y.v[0] < x.v[0]) llega.push([y.e, camino]);
    }
    if (llega.length) empieza(x, llega);
  }
  // Dos seguidos en dos lugares. Solo cuentan los que tienen lugar: los demás no dicen dónde estaba.
  const xs = BE.eventsForPerson(quien).filter((e) => BE.L[(e.lugares || [])[0]] && (e.presentes || e.personas).includes(quien) && ventanaEntera(e));
  // Con `presentes` vacío, lo que dice que estaba allí es su viaje.
  if (xs.length) for (const { e } of fijos) if (!xs.includes(e)) xs.push(e);
  const orden = xs.map((e) => ({ e, v: ventanaEntera(e), lugar: BE.L[e.lugares[0]] })).sort((x, y) => x.v[0] - y.v[0] || x.v[1] - y.v[1]);
  for (let k = 1; k < orden.length; k++) {
    const x = orden[k - 1], y = orden[k];
    if (x.v[1] > y.v[0] + 1e-9) continue;
    const pie = caminoEntre(x, y, P, fijos);
    if (y.v[0] - x.v[1] >= pie) continue;
    // Los sucesos de las paradas de Pablo ya van con el camino de esas paradas.
    if (!enParadas(x.e)) acaba(x, y.v[0] - pie);
    if (!enParadas(y.e)) empieza(y, [[x.e, pie]]);
  }
  return pasosCache.de.get(quien);
}
/** De quién mirar los pasos para saber cuánto dura un suceso: de los que están en él y de los grupos que lo cuentan. */
const pasan = new WeakMap();   // se pregunta dos veces por suceso, y mirar los grupos cuesta
const quienesPasan = (e) => pasan.get(e) || pasan.set(e, BE.L[(e.lugares || [])[0]] ? [...new Set(e.personas), ...[...grupos()].filter(([, vs]) => seCruzan(versiculosDe(e), vs)).map(([q]) => q)] : []).get(e);
const queda = ([a, b]) => Math.min(DIA, (b - a) / 2);
/** Lo menos que dura: lo de siempre o, si su fecha son varios días, hasta entrar tres horas en el último. */
const minimo = (e, v) => (e.fecha.detalle?.hasta_dia ? v[1] - 7 / 8 * DIA - v[0] : queda(v));
/** Primero cede el final. */
const finales = new Map();
function finDe(e) {
  if (!finales.has(e)) {
    const v = ventanaEntera(e), h = Math.max(Math.min(...quienesPasan(e).map((q) => pasosDe(q).fin.get(e) ?? Infinity)), v[0] + minimo(e, v));
    finales.set(e, h < v[1] - 1e-9 ? h : v[1]);
  }
  return finales.get(e);
}
/** Donde no basta, cede el principio. No si el relato mide un plazo desde él o hasta él: se cuenta de principio a principio. */
function inicioDe(e) {
  const v = ventanaEntera(e), b = finDe(e), dia = e.fecha.detalle?.dia;
  if (medidos.has(e)) return v[0];
  // El que tiene su día solo cede si con eso basta: Jesús llega a Betania entrado el 8 de nisán.
  const tope = b - (dia ? DIA / 4 : queda(v));
  return quienesPasan(e).flatMap((q) => pasosDe(q).ini.get(e) || []).reduce((a, llega) => {
    const desde = Math.max(...llega.map(([y, t]) => (y ? finDe(y) + t : t)));
    return desde > a + 1e-9 && !(dia && desde > tope) && tope > a ? Math.min(desde, tope) : a;
  }, desdeSuTras(e, v, tope));
}
/** Si el destino de su «tras» empezaba a la vez que él y ha cedido su principio, él tampoco empieza antes: Pablo manda a
    Timoteo a Corinto cuando ya han llegado Estéfanas y los demás. */
const enCurso = new Set();   // un «tras» que da la vuelta (validate.py no lo deja escribir) no se sigue sin fin
function desdeSuTras(e, v, tope) {
  const t = e.orden_relato?.tras && BE.D.eventos.find((x) => x.id === e.orden_relato.tras), w = t && t !== e && !enCurso.has(t) && ventanaEntera(t);
  if (!w || Math.abs(w[0] - v[0]) >= 1e-9 || w[1] < v[1] - 1e-9) return v[0];
  enCurso.add(e);
  const a = inicioDe(t);
  enCurso.delete(e);
  return Math.max(v[0], Math.min(a, tope));
}
/** El camino de un suceso al siguiente: directo, o por las paradas que nadie más fija al final del viaje del primero y al
    principio del viaje del segundo (de Jezreel a Samaria, de donde sale Acab hacia la viña). */
function caminoEntre(x, y, P, fijos) {
  const fx = fijos.find(({ e }) => e === x.e), fy = fijos.find(({ e }) => e === y.e);
  let pasa = [];
  if (!fx || !fy || P[fx.l].viaje !== P[fy.f].viaje) {
    for (const [fijo, dir] of [[fx?.l, 1], [fy?.f, -1]]) {
      if (fijo == null) continue;
      const ss = [];
      let i = fijo + dir;
      for (; P[i]?.viaje === P[fijo].viaje && !fijos.some(({ f, l }) => f <= i && i <= l); i += dir) ss.push(P[i]);
      if (P[i]?.viaje === P[fijo].viaje) continue;   // antes está otro suceso del viaje
      pasa.push(...(dir > 0 ? ss : ss.reverse()));
    }
  }
  if (!enMedio(pasa, x, y, y.v[1] - x.v[0])) pasa = [];
  const sitios = [x.lugar, ...pasa.map((s) => s.lugar), y.lugar];
  return sitios.reduce((n, l, i) => n + (i ? tiempoCamino(sitios[i - 1], l) : 0), pasa.length * PARADA_MINIMA);
}
const ventanas = new Map(), recortadas = new Map();
/** Las cartas de quien viaja (Pablo) siguen sus paradas (colocarEnParadas); las de otro escritor, las estancias de ese
    escritor si las tiene. */
const ventanaCarta = (c) => {
  if (!ventanas.has(c)) {
    const quien = escritorDe(c);
    const it = SUCESOS_EN_PARADAS.has(quien) && viajeros().has(quien) ? itinerario(quien) : null;
    ventanas.set(c, it?.P.length ? (it.m.get(c) || ventanaFecha(c.fecha)) : (ventana(quien, c.fecha, c.escrita_en) || ventanaFecha(c.fecha)));
  }
  return ventanas.get(c);
};
/** Toda la ventana que la parada da a un suceso de quien viaja, sin la parte que le toca entre los de esa parada
    (ordenarEnParada). Es para el orden del relato; quien está en el suceso, está en su ventana (ventanaEvento). */
const ventanaEnSuParada = (e) => itinerario(viajeroDe(e)).m.get(e) || ventanaFecha(e.fecha);
/** Los sucesos de quien viaja (viajeroDe) siguen sus paradas; los demás, su fecha afinada con el detalle o el orden del
    relato. */
const ventanaEvento = (e) => {
  if (!recortadas.has(e)) recortadas.set(e, ventanaEntera(e) && [inicioDe(e), finDe(e)]);
  return recortadas.get(e);
};
/** La ventana de un suceso sin lo que cede al camino (pasosDe). */
const ventanaEntera = (e) => {
  if (!ventanas.has(e)) {
    let v;
    if (enParadas(e)) v = itinerario(viajeroDe(e)).m.repartidos?.get(e) || ventanaEnSuParada(e);
    else v = repartoRelato().get(e) || delMismoDia.get(e) || sueltos().get(e) || ventanaFecha(e.fecha);
    ventanas.set(e, v);
  }
  return ventanas.get(e);
};
const momentoCarta = (c) => { const v = ventanaCarta(c); return v ? (v[0] + v[1]) / 2 : null; };
const momentoEvento = (e) => { const v = ventanaEvento(e); return v ? (v[0] + v[1]) / 2 : null; };
/** El suceso de antes (dir < 0) o el de después de otro, o null si no hay. Van por su momento; los de un mismo momento, en
    el orden del relato si son de la misma serie. */
let enOrden = null;
function sucesoVecino(id, dir) {
  if (enOrden?.D !== BE.D) {
    const xs = (BE.D.eventos || []).map((e, i) => ({ id: e.id, i, o: e.orden_relato, t: momentoEvento(e) })).filter((x) => x.t != null);
    for (const x of xs) x.t = Math.round(x.t * 1e6);
    xs.sort((x, y) => x.t - y.t || (x.o && y.o ? (x.o.serie < y.o.serie ? -1 : x.o.serie > y.o.serie ? 1 : x.o.orden - y.o.orden) : (x.o ? 0 : 1) - (y.o ? 0 : 1)) || x.i - y.i);
    enOrden = { D: BE.D, ids: xs.map((x) => x.id) };
  }
  const k = enOrden.ids.indexOf(id);
  return k < 0 ? null : enOrden.ids[k + dir] ?? null;
}
/** Sucesos que el orden del relato coloca dentro de su fecha, por sus ventanas, para saber en un instante si la fecha que
    se lee de la línea sale de él: Map(evento → ventana). */
let relatoEnCache = null;
/** ¿Cae t dentro de un suceso que el orden del relato coloca? La cabecera lo dice en su texto emergente. */
function relatoEn(t) {
  if (!relatoEnCache || relatoEnCache.D !== BE.D) relatoEnCache = { D: BE.D, ws: [...repartoRelato().values()] };
  return relatoEnCache.ws.some((w) => w[0] <= t && t < w[1]);
}
/** ¿El suceso tiene una fecha que no es exacta (narrativa, aproximada, repartida por el relato o calculada)? */
const eventoEstimado = (e) => !!(e.fecha?.aprox || e.fecha?.tipo === 'narrativa' || e.fecha?.tipo === 'derivada' || repartoRelato().has(e));

// ---------------------------------------------------------------------------
// Cualquier persona
// ---------------------------------------------------------------------------
const RELACIONES_LUGAR = new Set(['vivio_en', 'nacio_en', 'murio_en']);
// Keep source order for first birth/death and equal dates. A mention need not imply presence.
let personEvents;
function eventsForPerson(id) {
  if (!personEvents || personEvents.data !== BE.D) {
    const byPerson = new Map();
    for (const event of BE.D.eventos || []) {
      for (const person of new Set(event.personas)) {
        if (!byPerson.has(person)) byPerson.set(person, []);
        byPerson.get(person).push(event);
      }
    }
    personEvents = { data: BE.D, byPerson };
  }
  return personEvents.byPerson.get(id) || [];
}

/** Una relación con fecha de años («vivió en Mizpá», 607) no dice en qué momento de su primer año llega ni en cuál del
    último se va. Si ese año otra estancia la pone antes en otro sitio, empieza con lo primero que la sitúa en su lugar;
    si después la pone en otro sitio, acaba ahí: Jeremías no está en Mizpá mientras cae la muralla. */
function ajustarRelaciones(lista) {
  const cortas = lista.filter((s) => !s.larga);
  for (const s of lista) {
    if (!s.larga) continue;
    const [a, b] = [s.a, s.b];
    const aqui = cortas.filter((x) => x.lugar.id === s.lugar.id && x.b > a && x.a < b), fuera = cortas.filter((x) => x.lugar.id !== s.lugar.id && x.b > a && x.a < b);
    const llega = Math.min(...aqui.map((x) => x.a)), sale = Math.max(...aqui.map((x) => x.b));
    if (llega < a + 1 && fuera.some((x) => x.a < llega)) s.a = Math.max(a, llega);
    // Se va cuando empieza lo siguiente que la pone en otro sitio. Si lo último de aquí es de años antes, solo si después
    // vive en otro lugar: Priscila deja Corinto al embarcarse en Cencreas y se queda en Éfeso.
    const muda = lista.some((x) => x.larga && x.lugar.id !== s.lugar.id && x.a < b && x.b > b);
    if (sale > b - 1 || muda) s.b = Math.min(b, ...fuera.filter((x) => x.a >= Math.max(sale, b - 1)).map((x) => x.a));
  }
}

/** Dónde vive quien tiene un cargo mientras nada más lo sitúa: Salomón, en Jerusalén a mitad de su reinado. Hacen falta dos
    datos que coincidan: un cargo con fecha en un solo lugar y un `vivio_en` sin fecha en ese lugar. El lugar del cargo solo
    no basta (Ciro no vive en Babilonia ni Agripa en toda Iturea). Rellena los huecos en que lo último que se sabe de su
    mandato lo deja allí: tras verlo en otro sitio (Manasés, preso en Babilonia), hasta que vuelva no se dice nada. El primer
    año, en que pudo llegar al cargo en otra parte, y el último, si no hay suceso de su muerte, quedan fuera. */
function residencias(p, lista, finVida) {
  const out = [];
  for (const o of p?.offices || []) {
    const lugar = BE.L[o.place], v = o.date && ventanaFecha(o.date);
    if (!lugar || !v || !(p.relaciones || []).some((r) => r.tipo === 'vivio_en' && r.lugar === o.place && !r.fecha)) continue;
    const periodo = o.origin?.startsWith('period:') && BE.D.periodos.find((x) => x.id === o.origin.slice(7));
    if (periodo && periodo.lugares?.length !== 1) continue;
    const fin = finVida != null && finVida <= v[1] ? finVida : v[1] - 1;
    const alli = (s) => s.lugar.id === lugar.id || enElMismoSitio(s.lugar, lugar);
    const xs = lista.filter((s) => s.b > v[0] && s.a < fin).sort((x, y) => x.a - y.a);
    let desde = v[0] + 1, ultimas = [];   // ultimas: las estancias que acaban más tarde de las ya vistas
    for (const s of [...xs, null]) {
      const hasta = s ? s.a - (alli(s) ? 0 : TRAMO) : fin;
      if (hasta - desde > (s ? HUECO_CAMINO : 0) && ultimas.every(alli)) {
        out.push({ key: `cargo:${p.id}:${out.length}`, sel: `persona:${p.id}`, lugar, a: desde, b: hasta, narrativa: true, titulo: `En ${lugar.nombre}`,
          referencia: o.date.texto || '', origen: 'vivio_en', fecha: o.date, larga: true });
      }
      if (!s) break;
      const max = ultimas[0]?.b ?? -Infinity;
      if (s.b > max) ultimas = [s]; else if (s.b === max) ultimas.push(s);
      desde = Math.max(ultimas[0].b, v[0] + 1);
    }
  }
  return out;
}
/** Kilómetros en línea recta entre dos lugares cercanos; infinito si uno no tiene punto. */
const kmEntre = (x, y) => (x?.lat != null && y?.lat != null ? Math.sqrt((x.lat - y.lat) ** 2 + ((x.lon - y.lon) * Math.cos(y.lat * Math.PI / 180)) ** 2) * 111.2 : Infinity);
/** ¿Está un punto dentro del otro o a su lado (el monte Moria y Jerusalén)? */
const enElMismoSitio = (x, y) => kmEntre(x, y) < 2;

const cacheEst = new Map(), SIN_CUENTA = new Set();
/** Los viajes de otro en que va cada persona (`companions`), una vez por carga de datos: Map(persona → [viaje]). */
let acompanaCache = null;
function acompana() {
  if (acompanaCache?.D === BE.D) return acompanaCache.de;
  const de = new Map();
  for (const v of BE.D.viajes || []) {
    const dueno = duenoViaje(v);
    for (const p of BE.acompanantes(v)) if (p !== dueno && p !== 'pablo') (de.get(p) || de.set(p, []).get(p)).push(v);
  }
  acompanaCache = { D: BE.D, de };
  return de;
}
/** Las paradas de quien lleva el viaje que cuenta un suceso, o null. A Pablo lo ponen sus paradas también dentro de un suceso:
    en la tormenta pasan todos por Cauda antes de Malta. Se guarda por suceso: solo se miran los de quien se pregunta. */
const cuentas = new Map();
function cuentaDe(dueno, e) {
  if (cuentas.get(dueno)?.D !== BE.D) cuentas.set(dueno, { D: BE.D, P: enReparto(dueno === 'pablo' ? BE.P : itinerario(dueno).P), fijos: new Map(dueno === 'pablo' ? [] : fijosDe(dueno).map((x) => [x.e, x])), m: new Map() });
  const { P, fijos, m } = cuentas.get(dueno);
  if (!m.has(e)) {
    const x = fijos.get(e), v = dueno === 'pablo' && (e.presentes || e.personas || []).includes('pablo') && ventanaEvento(e);
    const ss = v ? P.filter((s) => s.a < v[1] && v[0] < s.b) : x ? P.slice(x.f, x.l + 1) : [];
    m.set(e, ss.length ? new Set(ss.map((s) => s.key)) : null);
  }
  return m.get(e);
}
/** Las paradas que cuenta un suceso: las suyas y las de quien lo lleva. Las de otro se miran solo si alguien pregunta: casi ningún suceso choca. */
const juntas = (suya, duenos, e) => (duenos.length ? { has: (k) => !!suya?.has(k) || duenos.some((q) => !!cuentaDe(q, e)?.has(k)) } : suya || SIN_CUENTA);
const SUCESO_LARGO = 0.5;
/** Un suceso cuya fecha es una duda de años no retiene a quien ya ha salido de viaje desde allí: Pablo escribe a los
    colosenses en 60 o 61, y Tíquico y Onésimo están en Roma hasta que se van con la carta. Si el viaje vuelve allí
    mientras dura el suceso, o el suceso cuenta la parada siguiente, no se toca. */
function acabarAlSalir(persona, lista, ajenos) {
  const largos = lista.filter((x) => x.origen === 'evento' && x.b - x.a > SUCESO_LARGO);
  if (!largos.length) return;
  const viajes = [...new Set(lista.filter((s) => s.viaje).map((s) => s.viaje))].map((v) => lista.filter((s) => s.viaje === v));
  for (const v of ajenos) { const dueno = duenoViaje(v); viajes.push((dueno === 'pablo' ? BE.P : itinerario(dueno).P).filter((s) => s.viaje === v && BE.acompanantes(v, s.p.orden).includes(persona))); }
  for (const x of largos) for (const ss of viajes) {
    const k = ss.findIndex((s, i) => ss[i + 1] && mismoLugar(s.lugar, x.lugar) && s.a < x.b && x.a < s.b && !mismoLugar(ss[i + 1].lugar, x.lugar) && ss[i + 1].a < x.b - 1e-9);
    if (k < 0 || x.cuenta.has(ss[k + 1].key) || ss.slice(k + 1).some((s) => s.a < x.b && mismoLugar(s.lugar, x.lugar))) continue;
    x.b = ss[k].b;
  }
}
/** Quien acompaña a otro está en las paradas de ese viaje en que los datos lo ponen con él, y en los mismos momentos: Sara y
    Lot llegan a Harán con Abrahán. Mandan sus propios sucesos y viajes: una parada que cae mientras él está en otro sitio
    no es suya, salvo que ese suceso cuente también la parada. */
function paradasCompartidas(persona, lista, ajenos) {
  const suyas = [];
  for (const v of ajenos) {
    const dueno = duenoViaje(v);
    for (const s of dueno === 'pablo' ? BE.P : itinerario(dueno).P) {
      if (s.viaje !== v || !BE.acompanantes(v, s.p.orden).includes(persona)) continue;
      const choca = (x) => x.viaje !== v && x.a < s.b - 1e-9 && s.a < x.b - 1e-9 && !mismoLugar(x.lugar, s.lugar) && !x.cuenta?.has(s.key);
      if (!lista.some(choca) && !suyas.some(choca)) suyas.push({ ...s, origen: 'viaje' });
    }
  }
  return suyas;
}
/** Estancias de una persona, ordenadas: { key, sel, lugar, a, b, narrativa, titulo, referencia, origen }.
    Pablo: sus paradas. Los demás: sus viajes, los de otro en que van (paradasCompartidas), los sucesos que la nombran con un lugar situado y sus relaciones
    vivio_en, nacio_en y murio_en con fecha. Un suceso con varios lugares la pone en el primero, tenga punto o no (un
    lugar incierto): el siguiente lugar de la lista no es donde estaba. Si el suceso trae
    `presentes`, solo sitúa a esas personas: las demás de `personas` solo se nombran (Augusto en el nacimiento de Jesús). */
function estancias(persona) {
  if (persona === 'pablo') return BE.P;
  if (cacheEst.has(persona) && cacheEst.get(persona).D === BE.D) return cacheEst.get(persona).lista;
  const lista = estanciasCon(persona, acompana().get(persona) || []);
  cacheEst.set(persona, { D: BE.D, lista });
  return lista;
}
/** Lo mismo para contestar solo por el momento t: sin los viajes de otro que caen lejos. Quien pregunta por el año 50 no
    espera a que se coloquen los viajes de Jesús porque Pedro fuera con él. Las estancias de alrededor de t son iguales: si
    en t dura un suceso de años, cuentan también los viajes de todos esos años, que pueden acabarlo antes (acabarAlSalir). */
const cacheCerca = new Map();
function estanciasCerca(persona, t) {
  const todos = acompana().get(persona);
  if (persona === 'pablo' || !todos || cacheEst.get(persona)?.D === BE.D) return estancias(persona);
  let vs = todos.filter((v) => viajeCerca(v, t, t));
  if (vs.length < todos.length) { const [a, b] = aniosAlrededor(persona, t); if (a < b) vs = todos.filter((v) => viajeCerca(v, a, b)); }
  if (vs.length === todos.length) return estancias(persona);
  const k = [persona, ...vs.map((v) => v.id)].join('|');
  if (cacheCerca.get(k)?.D !== BE.D) cacheCerca.set(k, { D: BE.D, lista: estanciasCon(persona, vs) });
  return cacheCerca.get(k).lista;
}
/** [t, t], o lo que duran los sucesos largos de la persona que tocan t y los que se pisan con ellos. */
function aniosAlrededor(persona, t) {
  let a = t, b = t;
  if (sucesosLargos.get(persona)?.D !== BE.D) sucesosLargos.set(persona, { D: BE.D, ws: BE.eventsForPerson(persona).filter((e) => !e.presentes || e.presentes.includes(persona)).map(ventanaEvento).filter((v) => v && v[1] - v[0] > SUCESO_LARGO) });
  for (let quedan = sucesosLargos.get(persona).ws, n = -1; n !== quedan.length;) {
    n = quedan.length;
    quedan = quedan.filter((v) => { const toca = v[0] - HUECO_MISMO <= b && a <= v[1] + HUECO_MISMO; if (toca) { a = Math.min(a, v[0]); b = Math.max(b, v[1]); } return !toca; });
  }
  return [a, b];
}
const sucesosLargos = new Map();
/** ¿Hay paradas de un viaje a menos de un año de [a, b]? Se miran las ventanas en que quedan, no sus fechas: Jesús sigue en
    Nazaret años después de la Pascua de sus doce. Solo se coloca el viaje si quien lo hace puede estar por esos años. */
const ventanasViaje = new WeakMap();
function viajeCerca(v, a, b) {
  const dueno = duenoViaje(v);
  if (dueno !== 'pablo' && !cercanos(a, b).has(dueno)) return false;
  if (!ventanasViaje.has(v)) {
    const ss = (dueno === 'pablo' ? BE.P : itinerario(dueno).P).filter((s) => s.viaje === v);
    ventanasViaje.set(v, ss.length ? [Math.min(...ss.map((s) => s.a)), Math.max(...ss.map((s) => s.b))] : null);
  }
  const w = ventanasViaje.get(v);
  return !!w && w[0] - 1 < b && a < w[1] + 1;
}
function estanciasCon(persona, ajenos) {
  const lista = [];
  const { P } = itinerario(persona), suyas = enReparto(P);
  for (const s of P) lista.push({ ...s, origen: 'viaje' });
  // Las paradas que cuenta cada suceso (fijosDe): mientras dura, va de una a otra.
  const cuenta = new Map(fijosDe(persona).map(({ e, f, l }) => [e, new Set(suyas.slice(f, l + 1).map((s) => s.key))]));
  // Y las que cuenta de quien lleva el viaje en que va: los espías recorren Canaán con Josué.
  const duenos = [...new Set(ajenos.map(duenoViaje))];
  for (const e of BE.eventsForPerson(persona)) {
    if (e.presentes && !e.presentes.includes(persona)) continue;
    const lugar = BE.L[(e.lugares || [])[0]];
    const v = ventanaEvento(e);
    if (!lugar || !v) continue;
    lista.push({ key: `evento:${e.id}`, sel: `evento:${e.id}`, lugar, a: v[0], b: v[1], momento: momentoEvento(e), narrativa: eventoEstimado(e), titulo: e.titulo, passBy: passedIn(e), cuenta: juntas(cuenta.get(e), duenos, e),
      referencia: (e.pasajes || []).join('; '), origen: 'evento', fecha: e.fecha });
  }
  acabarAlSalir(persona, lista, ajenos);
  lista.push(...paradasCompartidas(persona, lista, ajenos));
  const p = BE.PERS[persona];
  (p?.relaciones || []).forEach((r, i) => {
    if (!RELACIONES_LUGAR.has(r.tipo) || !r.fecha) return;
    const lugar = BE.L[r.lugar], v = ventanaFecha(r.fecha);
    if (!lugar || !v) return;
    lista.push({ key: `rel:${persona}:${i}`, sel: `persona:${persona}`, lugar, a: v[0], b: v[1],
      narrativa: !!(r.fecha.aprox || r.fecha.tipo === 'narrativa' || r.deducido), titulo: `${({ vivio_en: 'En', nacio_en: 'Nace en', murio_en: 'Muere en' })[r.tipo]} ${lugar.nombre}`,
      referencia: r.fecha.texto || '', origen: r.tipo, fecha: r.fecha, larga: true });
  });
  ajustarRelaciones(lista);
  // Nadie se sitúa después de su muerte: sus relaciones y sus viajes acaban ahí, aunque su fecha sea de todo el año.
  // Solo un suceso que la nombra la sitúa después (su entierro; Jesús resucitado).
  const muerte = muerteDe(persona), finVida = finDeVida(muerte, persona);
  // Un suceso empezado antes, que dura en la línea lo que dura su fecha, acaba para ella ahí. Lo de después empieza después.
  if (finVida != null) for (const s of lista) if (s.origen === 'evento' && s.a < finVida && s.b > finVida) s.b = finVida;
  const vivas = finVida == null ? lista : lista.filter((s) => s.origen === 'evento' || s.a < finVida);
  if (finVida != null) vivas.forEach((s) => { if (s.origen !== 'evento' && s.b > finVida) s.b = finVida; });
  vivas.push(...residencias(p, vivas, finVida));
  vivas.sort((x, y) => x.a - y.a || (y.b - y.a) - (x.b - x.a));
  vivas.forEach((s, g) => { s.g = g; });
  return vivas;
}
/** Huecos máximos (años) entre dos estancias. Entre dos lugares distintos, hasta unos tres meses lo damos por un viaje
    («de camino», estimado). En el mismo lugar, hasta medio año lo damos por una estancia seguida (estimada). Más largo:
    no sabemos dónde estaba y BE.donde devuelve null. */
const HUECO_CAMINO = 0.25, HUECO_MISMO = 0.5;
/** Las dos paradas seguidas de un mismo viaje entre las que cae t, si el camino entre las dos se dibuja; o null. */
const tramosCache = new WeakMap();
function tramoEn(L, t) {
  if (!tramosCache.has(L)) {
    const ultima = new Map(), tramos = [];
    for (const s of L.filter((x) => x.viaje).sort((x, y) => x.a - y.a || x.b - y.b)) {
      const p = ultima.get(s.viaje);
      if (p && s.a > p.b && s.a - p.b <= HUECO_CAMINO && s.lugar.id !== p.lugar.id) tramos.push([p, s]);
      ultima.set(s.viaje, s);
    }
    tramosCache.set(L, tramos);
  }
  return tramosCache.get(L).find(([p, s]) => p.b < t && t < s.a) || null;
}
function dondeGeneral(persona, t, L = estancias(persona)) {
  if (!L.length) return null;
  // La estancia más corta de una clase que cubre t. Pero en el momento justo de un suceso (su mitad,
  // adonde llevan su ficha y las flechas, con los cuatro decimales de la dirección) manda ese suceso: quien estuvo en él
  // está allí, aunque otro libro cuente otra cosa del mismo año.
  const largo = (s) => (s.origen === 'evento' && Math.abs(s.momento - t) < 5.1e-5 ? -1 / (1 + s.b - s.a) : s.b - s.a);
  // En el instante en que una estancia acaba y otra empieza, ya está en la que empieza.
  const aqui = L.filter((s) => s.a <= t && t <= s.b), hay = aqui.some((s) => s.a === t && t < s.b && (s.viaje || s.origen === 'evento')) ? aqui.filter((s) => t < s.b) : aqui;
  const cubre = (es) => { let m = null; for (const s of hay) if (es(s) && (!m || largo(s) < largo(m))) m = s; return m; };
  const suceso = cubre((s) => s.origen === 'evento'), parada = cubre((s) => s.viaje);
  let enCamino = tramoEn(L, t);
  // Quien está en un suceso está en su lugar, del principio al fin. Solo se mueve si el suceso cuenta también ese viaje:
  // entonces está en la parada, o en el camino entre dos, de los lugares que nombra (Joab, por Israel durante el censo).
  const dentro = (s) => suceso.cuenta.has(s.key);
  let mejor = suceso;
  if (parada && (!suceso || dentro(parada) || (mismoLugar(parada.lugar, suceso.lugar) && largo(parada) < largo(suceso)))) mejor = parada;
  else if (!parada && enCamino && suceso && enCamino.every((s) => suceso.cuenta.has(s.key))) mejor = null;
  else if (suceso) enCamino = null;
  // Sin suceso ni parada, el camino entre dos paradas gana a «vivió en».
  if (!mejor && !enCamino) mejor = cubre(() => true);
  if (mejor) {
    const sig = L.find((s) => s.a > mejor.b) || null;
    return { persona, en: mejor, sig, parada: true, passBy: passesBy(mejor), estimada: mejor.narrativa, ...sitio(mejor.lugar), banda: mejor.narrativa ? [mejor.a, mejor.b] : null };
  }
  let [prev, sig] = enCamino || [null, null];
  if (!prev) for (const s of L) { if (s.b < t && (!prev || s.b > prev.b)) prev = s; if (s.a > t && (!sig || s.a < sig.a)) sig = s; }
  if (!prev || !sig) return null;
  const hueco = sig.a - prev.b;
  if (prev.lugar.id === sig.lugar.id) {
    if (hueco > HUECO_MISMO) return null;
    return { persona, en: prev, sig, parada: true, passBy: passesBy(prev), entre: true, estimada: true, ...sitio(prev.lugar), banda: [prev.b, sig.a] };
  }
  if (hueco > HUECO_CAMINO) return null;
  const f = (t - prev.b) / Math.max(1e-6, sig.a - prev.b);
  return { persona, en: prev, sig, parada: false, f, estimada: true, ...camino(prev.lugar, sig.lugar, f), banda: [prev.b, sig.a] };
}
/** Suceso en el que BE.donde pone a la persona en t, o null si su lugar no sale de un suceso. La tarjeta «Mientras
    tanto» lo usa para nombrar el mismo suceso y el mismo lugar que la bandera de la línea. */
function sucesoEn(persona, t) {
  const w = donde(persona, t);
  if (!w?.parada || w.entre || !w.en.sel?.startsWith('evento:')) return null;
  const id = w.en.sel.slice(7);
  return (BE.D.eventos || []).find((e) => e.id === id) || null;
}
/** Interfaz fija para los demás ficheros: dónde está una persona en t, o null si los datos no la sitúan. */
const donde = (persona, t) => (persona === 'pablo' ? dondeEsta(t) : dondeGeneral(persona, t));
/** Parte de la fecha en que las estancias de la persona la ponen en uno de esos lugares (ver ventanaEnLista). */
function ventana(persona, fecha, lugares) {
  if (persona === 'pablo') return ventanaPablo(fecha, lugares);
  const L = estancias(persona);
  return L.length ? ventanaEnLista(L, fecha, lugares) : null;
}
/** Personas con estancias (se calcula una vez por carga de datos). */
let conEstancias = null;
function personasConEstancias() {
  if (conEstancias && conEstancias.D === BE.D) return conEstancias.ids;
  const ids = Object.keys(BE.PERS || {}).filter((id) => estancias(id).length);
  conEstancias = { D: BE.D, ids };
  return ids;
}
/** Las personas que pueden tener una estancia, o el hueco entre dos, entre a y b: las que tienen algo con fecha cerca. Solo a
    ellas hay que buscarles las estancias para contestar por un momento. Una estancia nunca sale de la fecha de su dato, y las
    paradas de un viaje, de lo que va del primer dato de quien viaja al último, con un año de margen. */
let cercaCache = null;
function personasCerca(a, b = a) {
  const cerca = new Set(cercanos(a, b));
  // Quien acompaña está en las paradas de ese viaje, que se mueven con las de quien lo hace.
  for (const [id, vs] of acompana()) if (!cerca.has(id) && BE.PERS[id] && vs.some((v) => viajeCerca(v, a, b))) cerca.add(id);
  return cercaCache.ids.filter((id) => cerca.has(id));
}
/** Las de sus propios datos, sin los viajes de otro. Se guarda la última respuesta: se pregunta por cada viaje. */
function cercanos(a, b) {
  if (cercaCache?.D !== BE.D) {
    const de = new Map(Object.keys(BE.PERS || {}).map((id) => [id, []]));
    const pon = (id, v) => { if (v) (de.get(id) || de.set(id, []).get(id)).push(v); };
    for (const e of BE.D.eventos || []) { const v = ventanaFecha(e.fecha); for (const id of e.presentes || e.personas || []) pon(id, v); }
    for (const [id, p] of Object.entries(BE.PERS || {})) {
      for (const x of p.relaciones || []) if (RELACIONES_LUGAR.has(x.tipo)) pon(id, ventanaFecha(x.fecha));
      for (const x of p.offices || []) pon(id, ventanaFecha(x.date));
    }
    for (const v of BE.D.viajes || []) for (const f of [v.fecha, ...v.paradas.map((s) => s.fecha)]) pon(duenoViaje(v), tramo(f));
    for (const id of viajeros()) if (de.get(id)?.length) de.set(id, [[Math.min(...de.get(id).map((v) => v[0])) - 1, Math.max(...de.get(id).map((v) => v[1])) + 1]]);
    cercaCache = { D: BE.D, de: [...de], ids: Object.keys(BE.PERS || {}), a: NaN, b: NaN, son: null };
  }
  if (cercaCache.a !== a || cercaCache.b !== b) Object.assign(cercaCache, { a, b, son: new Set(cercaCache.de.filter(([, vs]) => vs.some((v) => v[0] - HUECO_MISMO <= b && a <= v[1] + HUECO_MISMO)).map(([id]) => id)) });
  return cercaCache.son;
}
/** Quién está dónde en t: [{ persona, w }] de todas las personas que los datos sitúan en un lugar en t. */
function presentes(t) {
  const out = [];
  for (const id of personasCerca(t)) {
    const w = id === 'pablo' ? dondeEsta(t) : dondeGeneral(id, t, estanciasCerca(id, t));
    // En un área desconocida la persona está de viaje, pero en ningún lugar que se pueda nombrar.
    // Quien solo pasa junto a un lugar tampoco está en él.
    if (w && w.parada && !w.passBy && w.en.lugar.id) out.push({ persona: id, w });
  }
  return out;
}
/** Suceso cuyo título empieza por `re` («Nace…», «Muerte de…») y que tiene a la persona en primer lugar, con fecha que
    no sea cálculo. En un nacimiento o una muerte la primera de `personas` es quien nace o muere; las demás estaban allí
    (María y José en el nacimiento de Jesús), así que no cuentan. */
const sucesoDe = (persona, re, idRe = null) => BE.eventsForPerson(persona).find((e) => (e.personas || [])[0] === persona && (re.test(e.titulo || '') || (idRe && idRe.test(e.id || ''))) && e.fecha && e.fecha.tipo !== 'derivada');
/** Suceso de la muerte de la persona: su título empieza por «Muere…»/«Muerte…» o, si el título cuenta otra cosa
    («Esteban muere apedreado», «Herodes Agripa I manda matar a Santiago»), su id empieza por «muerte-de-» o «muere-».
    Si el suceso le da el papel de quien muere (`died`), ese: Nadab y Abihú mueren a la vez, y solo uno va el primero. */
const muerteDe = (persona) => BE.eventsForPerson(persona).find((e) => e.roles?.[persona]?.role === 'died' && e.fecha?.tipo !== 'derivada') || sucesoDe(persona, /^(muere|muerte)\b/i, /^(muerte-de|muere)-/);
/** Cuándo deja de vivir la persona que muere en ese suceso: en la mitad de su ventana, el momento que dan su ficha y las
    flechas. Lo que venga después, aunque caiga en esos mismos días, ya no la encuentra. Si el suceso cuenta más de un año,
    la mitad no dice nada de su muerte: vive hasta la fecha de su papel, si la lleva (Job, 140 años después de la prueba),
    o hasta que acaba el suceso (Elimélec, en Moab). El margen es el redondeo de la fecha en la dirección. null sin suceso. */
function finDeVida(muerte, persona) {
  const v = muerte && ventanaEvento(muerte);
  if (!v) return null;
  const suya = ventanaFecha(muerte.roles?.[persona]?.date || {}), toda = ventanaFecha(muerte.fecha);
  return suya && suya[1] - suya[0] < toda[1] - toda[0] - 1e-6 ? Math.min(suya[1], v[1]) : v[1] - v[0] > 1 + 1e-6 ? v[1] : momentoEvento(muerte) + 6e-5;
}
/** ¿Ha muerto ya en t, según el suceso de su muerte? */
const haMuerto = (persona, t) => { const fin = finDeVida(muerteDe(persona), persona); return fin != null && t > fin; };
/** Edad aproximada en t, solo con un nacimiento fechado: un nacio_en con fecha o un suceso «Nace…»/«Nacimiento de…» que
    la ponga primera (nunca se calcula de otra cosa). { n, texto, nacimiento, fuentes } o null. */
function edad(persona, t) {
  const p = BE.PERS[persona];
  if (!p) return null;
  const r = (p.relaciones || []).find((x) => x.tipo === 'nacio_en' && x.fecha && x.fecha.tipo !== 'derivada');
  const ev = r ? null : sucesoDe(persona, /^(nace|nacimiento)\b/i);
  const v = r ? ventanaFecha(r.fecha) : ev && ventanaEvento(ev);
  if (!v) return null;
  // Nada de edades después de su muerte ni fuera de su vida conocida.
  const muerte = (p.relaciones || []).find((x) => x.tipo === 'murio_en' && x.fecha);
  const evMuerte = muerte ? null : muerteDe(persona);
  const fin = muerte ? ventanaFecha(muerte.fecha)?.[1] : evMuerte ? ventanaEvento(evMuerte)?.[1] : (p.fecha?.hasta != null ? tramo(p.fecha)[1] : null);
  if (fin != null && t > fin) return null;
  const n = Math.floor(t - (v[0] + v[1]) / 2);
  if (n < 0 || n > 130) return null;
  const f = r ? r.fecha : ev.fecha;
  return { n, texto: `c. ${n} ${n === 1 ? 'año' : 'años'}`, nacimiento: f.texto || '', fuentes: (r || ev).fuentes || [] };
}

// ---------------------------------------------------------------------------
// Potencias mundiales con un extremo sin fecha
// ---------------------------------------------------------------------------
/** Tramo [a, b) de un periodo. Una potencia mundial con un extremo sin fecha (Egipto sin fin, Asiria sin principio) no
    se reduce a un año: el extremo que falta llega hasta el extremo conocido de la potencia vecina, y el tramo lleva
    `abierto` = 'd' (fin sin fecha) o 'i' (principio sin fecha). Ese trozo es el cambio sin fechar: se dibuja difuso. */
let cachePot = null;
function tramoPotencia(p) {
  const tr = tramo(p?.fecha);
  if (!tr || p.tipo !== 'potencia' || (p.fecha.desde != null && p.fecha.hasta != null)) return tr;
  if (!cachePot || cachePot.D !== BE.D) {
    const clave = (x) => x.fecha.desde ?? x.fecha.hasta - 0.5;   // la que solo tiene fin va antes de la que empieza ese año
    cachePot = { D: BE.D, m: new Map(), ps: (BE.D.periodos || []).filter((x) => x.tipo === 'potencia' && tramo(x.fecha)).sort((a, b) => clave(a) - clave(b)) };
  }
  if (cachePot.m.has(p)) return cachePot.m.get(p);
  const ps = cachePot.ps, i = ps.indexOf(p);
  let out = tr;
  if (p.fecha.hasta == null && ps[i + 1]) {
    const f = ps[i + 1].fecha;
    // Empieza la siguiente o, si no tiene principio, el año desde el que ya consta como potencia o, si tampoco, acaba.
    const fin = f.desde ?? ps[i + 1].consta_desde ?? f.hasta;
    if (fin > tr[0]) { out = [tr[0], fin]; out.abierto = 'd'; }
  } else if (p.fecha.desde == null && i > 0) {
    const f = ps[i - 1].fecha;
    const ini = f.hasta != null ? f.hasta + 1 : f.desde;   // acaba la anterior o, si tampoco tiene fin, empieza
    if (ini < tr[1]) { out = [ini, tr[1]]; out.abierto = 'i'; }
  }
  cachePot.m.set(p, out);
  return out;
}
/** Tramo de cualquier periodo: el de su fecha, salvo las potencias con un extremo sin fecha (tramoPotencia). */
const tramoPeriodo = (p) => (p?.tipo === 'potencia' ? tramoPotencia(p) : tramo(p?.fecha));
/** Dónde empieza lo que sabemos de un periodo (be-64b.7): su principio con fecha; si no lo tiene, el año desde el que ya
    consta (Asiria, 740 a.e.c.); si tampoco, el principio del tramo que se dibuja. Nunca su fin: elegir Asiria no lleva a 632. */
function inicioPeriodo(p) {
  const tr = tramoPeriodo(p);
  if (!tr) return null;
  return p.fecha?.desde ?? (p.consta_desde != null && p.consta_desde < tr[1] ? p.consta_desde : tr[0]);
}

Object.assign(BE, {
  prepararParadas: () => itinerario('pablo').P, passesBy, passedIn, dondeEsta, puntoLugar, viajeActual, ventanaPablo, ventanaCarta, ventanaEvento, momentoCarta, momentoEvento, sucesoVecino,
  bloquesSinSitio: () => (repartoRelato(), [...sinSitio]), relatoEn, donde, sucesoEn, ventana, eventsForPerson, estancias, presentes, personasConEstancias, personasCerca, haMuerto, finDeVida: (persona) => finDeVida(muerteDe(persona), persona), edad, tramoPotencia, tramoPeriodo, inicioPeriodo, ventanaFecha, inicioMes, diaHebreo, anioHebreo, nombreMes, eventoEstimado, calendario, DIA, MES_LUNAR,
});
})();
