/* biblical-atlas · el sitio sin conexión (docs/development.md, «Sin conexión»). Un service worker que guarda cada
   versión del sitio entera en su caché y la sirve desde allí, con red o sin ella.

   - La versión y la huella SHA-256 de cada fichero publicado vienen de sw-manifest.js, que escribe scripts/build.py.
     Un fichero cambiado cambia la versión, y la versión da el nombre de la caché.
   - La primera vez, al instalarse guarda SHELL, lo justo para abrir el mapa: index.html con su CSS y su JS (la lista
     `app` del manifiesto) y el núcleo de los datos. Después, cuando la página ya tiene lo suyo y lo pide (mensaje
     «fill»), REST: el detalle, MapLibre, los relieves antiguos, las otras dos páginas y las listas de vídeos. Si la
     visita acaba antes, sigue en la siguiente. Lo que la página ya bajó sale de la caché HTTP, no de la red.
   - Una actualización solo se instala entera: SHELL, REST y lo demás que la versión anterior guardaba. Lo que no cambió
     se copia. Si algo no llega, falla, borra lo suyo y se intenta en la siguiente búsqueda: la versión anterior,
     completa, sigue sirviendo el sitio sin conexión.
   - Lo demás (el inglés, los otros mapas de fondo) se guarda la primera vez que el sitio lo pide. Ninguna página pide
     data.json: lo leen el servidor MCP y quien lo baje de fuera. Las teselas de OpenFreeMap también se guardan, en otra
     caché con tope: se sirven de la red y, sin red, de lo ya visto. Nunca se descarga nada más.
   - Un fichero cuya huella no es la de esta versión no se sirve ni se guarda: el servidor ya tiene otra versión, y
     mezclar un detalle nuevo con un núcleo viejo uniría datos que no casan. Responde 503 y busca la versión nueva.
   - Una versión nueva espera: js/offline.js avisa y la activa solo cuando quien lee pulsa «Recargar».
   - Lo que no está en el manifiesto (docs/, _local/, otros sitios) va a la red como si no hubiera worker. */
'use strict';
importScripts('sw-manifest.js');

const { version: VERSION, files: FILES, app: APP = [] } = self.SW_MANIFEST;
const PREFIX = 'biblical-atlas-v-';
const CACHE = PREFIX + VERSION;
const TILES = 'biblical-atlas-teselas';
const TILE_LIMIT = 600;          // teselas guardadas como mucho; al pasar, se borran las más antiguas
const IS_TILE = /\/\d+\/\d+\/\d+\.pbf$/;  // z/x/y.pbf: solo esto cuenta para el tope; estilo, TileJSON, sprites y glifos se quedan
const TILE_HOST = /(^|\.)openfreemap\.org$/;
const SHA = 'x-sha256';          // cabecera con la huella de lo que se guarda: copiarlo a la versión siguiente no lo relee
const BASE = new URL('./', self.location).href;
// Una caché con esta entrada aún no ha servido el sitio: se está instalando, espera o se quedó a medias.
const PENDING = `${BASE}.pending`;
// Lista de lo que la versión anterior guardó mientras esta esperaba y cambió: está aquí hasta que se baja. En memoria se
// perdía si el navegador paraba el worker, o si no había red, antes de bajarlo.
const LATE = `${BASE}.late`;
// Lo que se guarda cuando el sitio lo pide (el inglés, los otros mapas): quien lo tenía lo sigue teniendo al actualizar.
const ON_DEMAND = /^(data\.|i18n\/|maps\/)/;

// Lo que hace falta para abrir index.html: sin esto no hay versión nueva. APP son los estilos y los scripts que nombra
// index.html, sueltos en site/ y unidos en lo publicado; los apunta build.py.
const SHELL = [
  'index.html', ...APP, 'data.core.json', 'manifest.webmanifest', 'favicon.svg', 'logo.svg',
];
// Lo que completa el sitio sin conexión, en el orden en que hace falta. Un fichero nuevo que una de las tres páginas pide
// al abrir entra aquí si no lo nombra index.html (docs/development.md).
const REST = [
  'js/maplibre-init.js', 'vendor/maplibre-gl/maplibre-gl.mjs', 'vendor/maplibre-gl/maplibre-gl-shared.mjs',
  'vendor/maplibre-gl/maplibre-gl-worker.mjs', 'data.detail.json', 'maps/portada-relieve.webp', 'maps/mundo-antiguo.webp', 'maps/mundo-mini.webp',
  'kit/fonts.css', 'kit/fonts/EBGaramond-normal-latin.woff2', 'kit/fonts/Inter-normal-latin.woff2', 'kit/fonts/Inter-italic-latin.woff2', 'kit/fonts/EBGaramond-italic-latin.woff2',
  'kit/fonts/EBGaramond-normal-names.woff2', 'kit/fonts/EBGaramond-italic-names.woff2', 'kit/fonts/Inter-normal-names.woff2',
  'kit/fonts/EBGaramond-normal-latin-ext.woff2', 'kit/fonts/EBGaramond-italic-latin-ext.woff2', 'kit/fonts/Inter-normal-latin-ext.woff2',
  'acerca.html', 'calendario.html', 'kit/tokens.css', 'kit/components.css',
  'css/acerca.css', 'css/calendario.css', 'css/offline.css',
  'js/tema.js', 'js/acerca.js', 'js/calendario.js', 'js/volver.js', 'js/data-chunks.js', 'js/offline.js', 'js/shell.js', 'js/umami.js',
  'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png',
  // Relieves antiguos del Mediterráneo, Israel y Jerusalén: así acercar el mapa antiguo funciona también sin conexión.
  'maps/mediterraneo-antiguo.webp', 'maps/israel-antiguo.webp', 'maps/jerusalen-antiguo.webp',
  // Las listas de vídeos (1,4 MB): una ficha abierta sin conexión sale con su sección de vídeos aunque con red nunca se
  // hubiera abierto una ficha de persona o de pasaje.
  'videos.json', 'videos-personas.json', 'videos-pasajes.json',
];

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
/** «js/base.js» de una URL nuestra, sin la consulta; «index.html» para la raíz; null si no es de este sitio. */
function relPath(url) {
  if (!url.startsWith(BASE)) return null;
  const rel = decodeURIComponent(new URL(url).pathname.slice(new URL(BASE).pathname.length));
  return rel === '' ? 'index.html' : rel;
}
const stale = () => new Response('', { status: 503, statusText: 'Hay otra version del sitio' });

/** Un fichero nuestro, guardado en `cache` solo si su huella es la de esta versión: el que el navegador ya bajó, si casa,
    o el de la red. Devuelve lo guardado, o null si la huella no casa. Pedido dos veces a la vez, se baja una. */
const coming = new Map();
async function fetchOwn(cache, rel) {
  if (!coming.has(rel)) coming.set(rel, download(cache, rel).finally(() => coming.delete(rel)));
  return (await coming.get(rel))?.();
}
async function download(cache, rel) {
  for (const mode of ['force-cache', 'no-cache']) {
    const res = await fetch(BASE + (rel === 'index.html' ? '' : rel), { cache: mode });
    if (!res.ok) { if (mode === 'force-cache') continue; throw new Error(`${rel} respondió ${res.status}`); }
    const buf = await res.arrayBuffer();
    const sha = hex(await crypto.subtle.digest('SHA-256', buf));
    if (sha !== FILES[rel]) continue;
    // Una respuesta por lector sobre el mismo búfer, no un clone(): una rama sin leer de un clone puede frenar a la otra.
    const make = () => new Response(buf, { headers: { 'content-type': res.headers.get('content-type') || '', [SHA]: sha } });
    await cache.put(BASE + rel, make());
    return make;
  }
  return null;
}

/** `work` sobre cada elemento, con `n` a la vez como mucho. */
async function each(list, n, work) {
  const queue = [...list];
  await Promise.all(Array.from({ length: n }, async () => { while (queue.length) await work(queue.shift()); }));
}

async function install() {
  const missing = [...SHELL, ...REST].filter((rel) => !FILES[rel]);
  if (missing.length) throw new Error(`SHELL o REST nombran ficheros que no se publican: ${missing.join(', ')}`);
  // Si se publica otra vez la versión activa, su caché es esta misma y está sirviendo: ni se marca ni se borra.
  const serving = await caches.has(CACHE) && !(await (await caches.open(CACHE)).match(PENDING));
  const cache = await caches.open(CACHE);
  if (!serving) await cache.put(PENDING, new Response(''));
  try { await collect(cache); } catch (err) { if (!serving) await caches.delete(CACHE); throw err; }
  // Ya hay versión nueva: las que esperaban o se quedaron a medias no van a servir a nadie. La activa no lleva PENDING.
  for (const name of await others()) if (await (await caches.open(name)).match(PENDING)) await caches.delete(name);
}
const others = async () => (await caches.keys()).filter((k) => k.startsWith(PREFIX) && k !== CACHE);
/** Copia de las versiones anteriores lo que sigue igual. Devuelve lo que guardaron porque el sitio lo pidió y cambió
    (`changed`), y lo que les quedó sin bajar (`late`). */
async function inherit(cache) {
  const changed = [], late = [];
  for (const name of await others()) {
    const old = await caches.open(name);
    late.push(...(await readLate(old)).filter((rel) => FILES[rel]));
    await each(await old.keys(), 8, async (req) => {
      const rel = relPath(req.url);
      if (!rel || !FILES[rel] || await cache.match(req)) return;
      const res = await old.match(req);
      if (res?.headers.get(SHA) === FILES[rel]) await cache.put(req, res);
      else if (ON_DEMAND.test(rel)) changed.push(rel);
    });
  }
  return { changed, late };
}
const readLate = async (cache) => (await cache.match(LATE))?.json() ?? [];
/** Apunta de `list` lo que aún no está en la caché; sin nada, borra la lista. */
async function writeLate(cache, list) {
  const left = [];
  for (const rel of new Set(list)) if (!(await cache.match(BASE + rel))) left.push(rel);
  if (left.length) await cache.put(LATE, new Response(JSON.stringify(left))); else await cache.delete(LATE);
}
async function collect(cache) {
  // Lo de las versiones anteriores que sigue igual pasa a esta: los mapas ya vistos, el detalle si no cambió, MapLibre.
  const { changed, late } = await inherit(cache);
  const need = new Set([...SHELL, ...changed]);
  if (self.registration.active) REST.forEach((rel) => need.add(rel));
  await each([...need], 6, async (rel) => {
    if (await cache.match(BASE + rel)) return;
    if (!(await fetchOwn(cache, rel))) throw new Error(`${rel} no es el de la versión ${VERSION}`);
  });
  // Lo que la anterior no llegó a bajar tampoco lo exige esta: lo apunta, y «fill» lo vuelve a intentar.
  await writeLate(cache, [...await readLate(cache), ...late]);
}

/** Guarda lo que falte de REST, dos a la vez para dejar sitio a lo que pida quien lee. Lo que falle se intenta en la
    próxima visita; la página lo pide cada vez que abre. Si lo pide mientras la visita anterior aún lo está trayendo, al
    acabar se da otra vuelta: lo que falló antes ya quedó atrás, y esperaba a una tercera visita. */
let filling = null, askedAgain = false;
function fill() {
  askedAgain = true;
  return (filling ??= (async () => {
    while (askedAgain) {
      askedAgain = false;
      // Si esta vuelta falla y otra visita ya pidió la suya, se le da; si no la espera nadie, el fallo se dice.
      try { await fillOnce(); } catch (err) { if (!askedAgain) throw err; }
    }
  })().finally(() => { filling = null; }));
}
async function fillOnce() {
  const cache = await caches.open(CACHE);
  const late = await readLate(cache);
  await each([...late, ...REST], 2, async (rel) => {
    try { if (!(await cache.match(BASE + rel))) await fetchOwn(cache, rel); } catch { /* sin red: la próxima vez */ }
  });
  if (late.length) await writeLate(cache, late);
}

self.addEventListener('install', (e) => e.waitUntil(install()));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  // Mientras esta versión esperaba, la anterior pudo guardar más (el inglés, un mapa): se copia antes de borrarla. Lo que
  // cambió se baja con «fill», que la página pide al recargar: aquí la dejaría esperando a la red.
  const cache = await caches.open(CACHE);
  const { changed, late } = await inherit(cache);
  await writeLate(cache, [...await readLate(cache), ...changed, ...late]);   // también lo suyo: la misma versión instalada otra vez sigue en su caché
  for (const k of await others()) await caches.delete(k);
  await cache.delete(PENDING);
  await self.clients.claim();
})()));

self.addEventListener('message', (e) => {
  if (e.data?.type === 'skip-waiting') self.skipWaiting();
  if (e.data?.type === 'fill') e.waitUntil(fill());
  // La primera visita: lo que la página pidió antes de que el worker la controlara se guarda ya, desde la caché HTTP.
  if (e.data?.type === 'seen') e.waitUntil(remember(e.data.urls || []));
});
async function remember(urls) {
  const cache = await caches.open(CACHE);
  const tiles = await caches.open(TILES);
  await each(urls, 4, async (url) => {
    try {
      const rel = relPath(url);
      if (rel && FILES[rel] && !(await cache.match(BASE + rel))) await fetchOwn(cache, rel);
      else if (!rel && TILE_HOST.test(new URL(url).hostname) && !(await tiles.match(url))) {
        const res = await fetch(url, { mode: 'cors', cache: 'force-cache' });
        if (res.ok) await keepTile(tiles, url, res);
      }
    } catch { /* lo que no esté ya en la caché HTTP se guardará cuando se vuelva a pedir */ }
  });
}

// El tope se mira en la caché, no en un contador: el navegador para y arranca el worker a menudo, y un contador en
// memoria vuelve a cero cada vez. Se deja pasar 50 de margen para no recortar en cada tesela. Solo cuentan y se borran
// las teselas: el estilo, el TileJSON, los sprites y los glifos se guardan los primeros de cada visita, y si salieran
// por antiguos, sin red el mapa actual caería a nuestro relieve aunque se hubiera visto. Son pocos y no crecen.
async function keepTile(tiles, url, res) {
  await tiles.put(url, res);
  const keys = (await tiles.keys()).filter((k) => IS_TILE.test(new URL(k.url ?? k).pathname));
  if (keys.length <= TILE_LIMIT + 50) return;
  for (const k of keys.slice(0, keys.length - TILE_LIMIT)) await tiles.delete(k);
}
/** OpenFreeMap: de la red, y sin red de lo ya visto. Cada respuesta buena se guarda mientras la página ya la lee, y al
    pasar de TILE_LIMIT teselas se borran las más antiguas. */
async function tile(e) {
  const tiles = await caches.open(TILES);
  try {
    const res = await fetch(e.request);
    if (res.ok) e.waitUntil(keepTile(tiles, e.request.url, res.clone()));
    return res;
  } catch (err) {
    const hit = await tiles.match(e.request.url);
    if (hit) return hit;
    throw err;
  }
}

/** Lo nuestro: de la caché de esta versión; si no está, de la red, comprobado y guardado. */
async function own(rel) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(BASE + rel);
  if (hit) return hit;
  const res = await fetchOwn(cache, rel);
  if (res) return res;
  self.registration.update().catch(() => {});
  return stale();
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (TILE_HOST.test(url.hostname)) { e.respondWith(tile(e)); return; }
  const rel = relPath(url.href);
  if (rel && FILES[rel]) e.respondWith(own(rel));
});
