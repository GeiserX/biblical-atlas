/* biblical-atlas · los datos en dos trozos (docs/development.md, «Los trozos de los datos»). El sitio abre con
   data.core.json, lo que pintan el mapa, la línea de tiempo y la portada, y pide data.detail.json (los textos de las
   fichas, las relaciones entre personas y las fuentes) la primera vez que una ficha, el grafo, la conexión o la búsqueda lo necesitan,
   al entrar en una caja de búsqueda, cuando el mapa termina de cargar o a los tres segundos de arrancar. Cada trozo se
   pide una sola vez: se guarda su promesa. Desde file:// carga data.js, que trae los datos enteros, como siempre. Si no
   hay data.core.json (una carpeta de ?datos= compilada antes de los trozos), carga data.json entero.
   calendario.html lo carga también, sin base.js: pide los dos trozos a la vez, pinta con el núcleo y repinta con el
   detalle. */
'use strict';
(() => {
const BE = window.BE ??= {};   // en calendario.html no hay base.js
const FILE = location.protocol === 'file:';

/** ?datos=_local/<carril>/data.json carga otro data.json para probar. Solo vale una ruta dentro de _local/
    (ignorada en git) que acabe en .json. Cualquier otra cosa es un error, para no enseñar en silencio los datos de siempre. */
function dataPath() {
  const r = new URLSearchParams(location.search).get('datos');
  if (r == null) return 'data.json';
  if (/^_local\/[\w./-]+\.json$/.test(r) && !r.split('/').includes('..')) return r;
  throw new Error(`?datos=${r} no vale: solo se aceptan rutas dentro de _local/ que acaben en .json.`);
}
/** data.json → data.core.json, data.detail.json: los trozos viven junto a su data.json. */
const chunkPath = (name) => dataPath().replace(/\.json$/, `.${name}.json`);

async function fetchJson(path, { priority = 'auto', signal } = {}) {
  const r = await fetch(path, { cache: 'no-cache', priority, signal });
  if (!r.ok) throw Object.assign(new Error(`${path} respondió ${r.status}`), { status: r.status });
  return r.json();
}
function loadScript(src) {
  return new Promise((ok) => {
    const s = document.createElement('script');
    s.src = src; s.onload = ok; s.onerror = ok;
    document.head.appendChild(s);
  });
}

let whole = false;          // BE.D trae los datos enteros (file:// o data.json): no hay nada más que pedir
let core = null;            // promesa del núcleo
const loads = new Map();    // nombre del trozo → promesa de ese trozo ya unido al núcleo
const merged = new Set();   // trozos ya unidos
const waiting = new Set();  // repintados que esperan al detalle
let early = null;           // los textos que pide la dirección antes de arrancar, su ficha suelta o el detalle: start() los espera un poco
let merges = 0;             // sube con cada unión: quien guarda algo calculado con los textos sabe que ya no vale (BE.chunks.stamp)
const cards = new Map();    // «persona:pablo» → 'pending' mientras baja su ficha suelta, 'there' si ya tiene sus textos, 'none' si no sirvió
let failure = null, failedAt = 0;   // el error de la última descarga fallida y cuándo
const RETRY_MS = 5000;      // tras un fallo, un repintado no vuelve a pedirlo antes: nada de bucles sin red
const CARD_MS = 8000;       // una ficha suelta son pocos KB: si no llega en este tiempo, no va a llegar

/** Las palabras «tiempo narrativo» son nuestras, de los YAML, y nadie más las usa: salen de cada fecha aquí, una sola vez,
    y «(tiempo narrativo: en vida de Josué)» llega a todas las pantallas como «(en vida de Josué)». Todas las fechas van
    en el núcleo; el detalle no trae ninguna (scripts/build.py, y una prueba lo comprueba). */
function plainDates(node) {
  if (typeof node.texto === 'string' && node.texto.includes('(tiempo narrativo')) {
    node.texto = node.texto.replace(/ ?\(tiempo narrativo\)/g, '').replace(/\(tiempo narrativo[:;] /g, '(');
  }
  for (const k in node) if (node[k] && typeof node[k] === 'object') plainDates(node[k]);
  return node;
}

/** El núcleo, o los datos enteros si no hay núcleo. base.js lo pone en BE.D al arrancar. */
function loadCore() {
  if (!core) {
    core = (async () => {
      const path = dataPath();
      if (FILE) {
        const js = path.replace(/\.json$/, '.js');
        if (!window.BIBLICAL_ATLAS_DATA) await loadScript(js);
        if (!window.BIBLICAL_ATLAS_DATA) throw new Error(`No encuentro ${js} junto a ${location.pathname.split('/').pop() || 'index.html'}.`);
        whole = true;
        return plainDates(window.BIBLICAL_ATLAS_DATA);
      }
      try { return plainDates(await fetchJson(chunkPath('core'))); } catch (err) { if (err.status !== 404) throw err; }
      whole = true;
      return plainDates(await fetchJson(path));
    })();
  }
  return core;
}

/** Lo que espera base.js para arrancar: el núcleo y, si la dirección ya abre una ficha, también sus textos, que se
    pidieron a la vez y suelen estar ya. Si tardan más de EARLY_MS, el sitio arranca y la ficha dice que está cargando. */
const EARLY_MS = 1000;
async function start() {
  const D = await loadCore();
  if (early) await Promise.race([early.catch(() => {}), new Promise((ok) => { setTimeout(ok, EARLY_MS); })]);
  return D;
}

/** Une `detail` a `target` como scripts/build.py (merge_chunks): un objeto clave a clave, una lista posición a
    posición (null no aporta nada) y cualquier otro valor se pone. Los objetos del núcleo se conservan: quien ya
    guardaba un lugar o una persona ve sus textos al llegar. */
function mergeInto(target, detail) {
  if (Array.isArray(target) && Array.isArray(detail)) {
    detail.forEach((d, i) => { if (d != null) target[i] = mergeInto(target[i], d); });
    return target;
  }
  if (target && detail && typeof target === 'object' && typeof detail === 'object' && !Array.isArray(target) && !Array.isArray(detail)) {
    for (const [k, v] of Object.entries(detail)) target[k] = k in target ? mergeInto(target[k], v) : v;
    return target;
  }
  return detail;
}

/** Pide un trozo (hoy solo hay uno, «detail») y lo une al núcleo, que es BE.D. La promesa se guarda: pedirlo otra
    vez no lo descarga otra vez. Si la descarga falla, la siguiente petición lo intenta de nuevo. */
function load(name = 'detail') {
  if (whole || merged.has(name)) return Promise.resolve();
  if (!loads.has(name)) {
    failure = null;
    // Pedido antes de que llegue el núcleo (una dirección que abre una ficha), baja a la vez que él.
    const pending = FILE ? null : fetchJson(chunkPath(name), { priority: 'low' });
    pending?.catch(() => {});   // si el núcleo resulta ser data.json entero, el detalle sobra
    const p = loadCore().then(async (D) => {
      if (!whole) {
        const detail = await pending;
        // Un despliegue cayó entre las dos descargas: unirlos mezclaría dos versiones. js/fresh.js carga la página otra vez.
        if (detail.version !== D.version) {
          if (window.atlasRefresh?.()) return new Promise(() => {});
          throw Object.assign(new Error('hay una versión nueva del atlas'), { newer: true });
        }
        mergeInto(D, detail);
        merges++;
        // language.js: lo recién llegado pasa al idioma de quien lee. Antes de que base.js ponga BE.D no: los scripts
        // que vienen detrás aún no han corrido, y el apply de base.js al arrancar ya cubre lo unido.
        if (BE.D) await BE.idioma?.apply(D);
      }
      merged.add(name);
    });
    loads.set(name, p);
    p.catch((err) => { loads.delete(name); failure = err; failedAt = Date.now(); }).finally(() => {
      const fs = [...waiting];
      waiting.clear();
      fs.forEach((f) => f());
    });
  }
  return loads.get(name);
}
/** La ficha suelta de una persona, un lugar o un suceso, `sel`: scripts/publish.py deja sus textos en un
    fichero propio de pocos KB (cards/), y con él la ficha sale sin esperar al detalle entero, que baja después del mapa.
    null si `sel` no tiene una ficha así o este sitio no tiene esos ficheros (site/ sin publicar, ?datos=). En
    una visita posterior el detalle ya está en la caché del service worker: entonces va directo a él. Si el fichero no
    llega o es de otra versión, también. */
function loadCard(sel) {
  const m = /^(persona|lugar|evento):([\w-]+)$/.exec(sel || '');
  if (FILE || whole || !m || dataPath() !== 'data.json' || !document.querySelector('meta[name="atlas-cards"]')) return null;
  const read = async () => {
    if (navigator.serviceWorker?.controller && await caches.match(new URL(chunkPath('detail'), location.href).href)) throw new Error('el detalle ya está guardado');
    const file = fetchJson(`cards/${m[1]}-${m[2]}.json`, { signal: AbortSignal.timeout(CARD_MS) });
    // Un fichero que no llega o no sirve se sabe sin esperar al núcleo: el detalle se pide ya, a la vez que él.
    const useful = file.then((c) => { if (!c.version) throw new Error('la ficha suelta no trae versión'); return c; });
    const [D, { version, ...card }] = await Promise.all([loadCore(), useful]);
    if (version !== D.version) throw new Error('la ficha suelta es de otra versión de los datos');
    if (merged.has('detail')) return;
    for (const [col, records] of Object.entries(card)) {
      const byId = Array.isArray(D[col]) ? Object.fromEntries(D[col].map((x) => [x.id, x])) : D[col];
      for (const [id, texts] of Object.entries(records)) mergeInto(byId[id], texts);
    }
    merges++;
    if (!BE.D) return;
    await BE.idioma?.apply(D);   // llegó con el sitio ya arrancado
    BE.mapa.alLlegarTextos();
  };
  cards.set(sel, 'pending');
  return read().then(() => cards.set(sel, 'there'), (err) => {
    cards.set(sel, 'none');
    // Si el detalle acaba de fallar, nadie lo pide antes de RETRY_MS (ready), y la ficha lo dice en vez de «Cargando…».
    if (!loads.has('detail') && Date.now() - failedAt <= RETRY_MS) failure ??= err;
    ready();
    return loads.get('detail');
  })
    .finally(() => { if (BE.D) BE.pintarPanel(); });
}
/** ¿Tiene ya sus textos la ficha `sel` («persona:pablo»)? Mientras no ha llegado el detalle pide su ficha suelta, que son
    pocos KB: en una línea lenta, un toque en la portada esperaba diez segundos más por los textos de todas. Si no la hay,
    o no llega en CARD_MS, hace falta el detalle (ready), que sí se vuelve a pedir. */
function readyCard(sel, repaint) {
  if (whole || merged.has('detail') || cards.get(sel) === 'there') return true;
  if (!cards.has(sel)) {
    const coming = loadCard(sel);
    if (coming) failure = null;   // esta ficha está en camino: lo que falló antes no lo dice
    coming?.catch(() => {});
  }
  return cards.get(sel) === 'pending' ? whenReady(repaint) : ready(repaint);
}
/** ¿Está el detalle? Si no, lo pide y llama a `repaint` cuando llegue, o cuando falle, para que lo diga: una ficha,
    el grafo, la conexión o la búsqueda pintan un aviso mientras tanto. Tras un fallo nadie lo vuelve a pedir antes de
    RETRY_MS, ni un repintado ni otra ficha: sin red, nada de bucles. Pasado ese tiempo, lo pide quien lo necesite. */
function ready(repaint, name = 'detail') {
  if (whole || merged.has(name)) return true;
  if (repaint) waiting.add(repaint);
  if (!failure || Date.now() - failedAt > RETRY_MS) load(name).catch(() => {});   // el fallo lo dice waitingHtml
  return false;
}
/** ¿Está el detalle? Si no, llama a `repaint` cuando llegue, sin pedirlo antes de tiempo: «Ahora mismo» se pinta con
    el núcleo y otra vez con los textos de la parada en curso cuando el detalle llega por su cuenta. */
function whenReady(repaint, name = 'detail') {
  if (whole || merged.has(name)) return true;
  waiting.add(repaint);
  return false;
}
/** El aviso mientras llega el detalle, o el fallo con un botón que lo pide otra vez. Lo que falló (un fichero, un número)
    no le sirve a quien lee. Si la página y el detalle son de dos versiones, solo lo arregla cargar la página de nuevo:
    ese botón es el de js/fresh.js. */
function waitingHtml(what = 'la ficha') {
  if (!failure) return `<div class="be-card__pad"><p class="be-muted" role="status" aria-busy="true">Cargando ${what}…</p></div>`;
  const words = what === 'el grafo' ? BE.t('data.graphFailed', 'No se pudo cargar el grafo.')
    : what === 'la conexión' ? BE.t('data.connectionFailed', 'No se pudo cargar la conexión.')
      : BE.t('data.cardFailed', 'No se pudieron cargar los textos de esta ficha.');
  return `<div class="be-card__pad"><p role="status">${words}</p><button type="button" class="be-btn" ${failure.newer ? 'data-atlas-reload' : 'data-detail-retry'}>${BE.t('start.retry', 'Volver a intentarlo')}</button></div>`;
}
/** «Volver a intentarlo»: quien pintó el fallo espera en `waiting`; se repinta, y al hacerlo pide el detalle. */
document.addEventListener('click', (e) => {
  if (!e.target.closest?.('[data-detail-retry]')) return;
  failure = null;
  const painters = [...waiting];
  waiting.clear();
  painters.forEach((f) => f());
  load().catch(() => {});
});

// El detalle se pide antes de que haga falta. Si la dirección ya abre una ficha (también un enlace a un pasaje, #p=),
// el grafo o la conexión, sus textos van a la vez que el núcleo, y el arranque los espera (start): si esperaran al mapa,
// en el teléfono llegarían detrás de su relieve. Son los de su ficha suelta (loadCard) o, sin ella, el detalle entero. Si
// la dirección no abre ninguna, o tras la ficha suelta, el detalle se pide al entrar en una caja de búsqueda y, tras el arranque, con lo primero que pase
// de tres cosas: el mapa termina de cargar su estilo («load»), queda quieto («idle») o pasan DETAIL_CAP_MS desde que llegó MapLibre. Un mapa que
// no para de moverse nunca queda quieto, pero carga; uno cuyo estilo no llega no hace ninguna de las dos: lo cubre el tope.
// La primera regla va al final del fichero, cuando BE.chunks ya existe.
const DETAIL_CAP_MS = 3000, NO_MAP_CAP_MS = 10000;
document.addEventListener('focusin', (e) => { if (e.target.matches?.('#q, #portada-q')) load().catch(() => {}); });
BE.inicios?.push(() => {
  let asked = false, cap = 0;
  const pedir = () => {
    if (asked) return;   // una sola vez; ready() no lo repite antes de RETRY_MS si acaba de fallar
    asked = true;
    clearTimeout(cap);
    ready();
  };
  const esperar = () => { cap = setTimeout(pedir, DETAIL_CAP_MS); };
  // Con la portada puesta no hay mapa al que esperar: solo cuenta el tope, para que un toque nada más abrir («Explorar»)
  // tenga la línea entera para el mapa.
  if (BE.portada?.abierta) { esperar(); return; }
  // Si no, el tope cuenta desde que llega MapLibre: el detalle pesa cinco veces más y le quitaría la línea. Si no llega,
  // el detalle no lo espera para siempre.
  setTimeout(pedir, NO_MAP_CAP_MS);
  window.loadMapLibre().then(() => setTimeout(() => {   // el mapa se crea justo antes (montar, mapa.js)
    const gl = BE.mapa?.gl;
    esperar();
    if (gl?.once) { gl.once('load', pedir); gl.once('idle', pedir); }
    else pedir();
  }, 0));
});

BE.chunks = {
  loadCore, start, load, readyCard, ready, whenReady, waitingHtml, mergeInto,
  get stamp() { return merges; },
  get loaded() { return whole ? ['whole'] : [...merged]; },
  get failed() { return !!failure; },
};
try {
  const address = new URLSearchParams(location.hash.slice(1));
  early = (['grafo', 'conexion', 'p'].some((k) => address.has(k)) ? null : loadCard(address.get('sel')))
    ?? (/(^#|&)(sel|grafo|conexion|p)=/.test(location.hash) ? load() : null);
} catch { /* ?datos= no vale: lo dice el arranque */ }
early?.catch(() => {});
})();
