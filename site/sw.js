/* biblical-atlas · el sitio sin conexión (docs/development.md, «Sin conexión»). Un service worker que guarda cada
   versión del sitio entera en su caché y la sirve desde allí, con red o sin ella.

   - La versión y la huella SHA-256 de cada fichero publicado vienen de sw-manifest.js, que escribe scripts/build.py.
     Un fichero cambiado cambia la versión, y la versión da el nombre de la caché.
   - Al instalarse guarda SHELL, lo justo para abrir el mapa: index.html con su CSS y su JS (la lista `app` del
     manifiesto) y el núcleo de los datos. Después, sin prisa y cuando la página lo pide (mensaje «fill»), REST: el
     detalle, MapLibre, los relieves antiguos, las otras dos páginas y las listas de vídeos. Lo que ya estaba en la
     caché anterior con la misma huella se copia, no se descarga. Si la visita acaba antes, sigue en la siguiente.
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

// Lo que hace falta para abrir index.html: sin esto no hay versión nueva. APP son los estilos y los scripts que nombra
// index.html, sueltos en site/ y unidos en lo publicado; los apunta build.py.
const SHELL = [
  'index.html', ...APP, 'data.core.json', 'manifest.webmanifest', 'favicon.svg', 'logo.svg',
  'kit/fonts/EBGaramond-normal-latin.woff2', 'kit/fonts/Inter-normal-latin.woff2',
];
// Lo que completa el sitio sin conexión, en el orden en que hace falta. Un fichero nuevo que una de las tres páginas pide
// al abrir entra aquí si no lo nombra index.html (docs/development.md).
const REST = [
  'js/maplibre-init.js', 'vendor/maplibre-gl/maplibre-gl.mjs', 'vendor/maplibre-gl/maplibre-gl-shared.mjs',
  'vendor/maplibre-gl/maplibre-gl-worker.mjs', 'data.detail.json', 'maps/portada-relieve.webp', 'maps/mundo-antiguo.webp', 'maps/mundo-mini.webp',
  'kit/fonts/Inter-italic-latin.woff2', 'kit/fonts/EBGaramond-italic-latin.woff2',
  'kit/fonts/EBGaramond-normal-latin-ext.woff2', 'kit/fonts/EBGaramond-italic-latin-ext.woff2', 'kit/fonts/Inter-normal-latin-ext.woff2',
  'acerca.html', 'calendario.html', 'kit/fonts.css', 'kit/tokens.css', 'kit/components.css',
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

/** Un fichero nuestro de la red, guardado en `cache` solo si su huella es la de esta versión. Devuelve lo guardado,
    o null si la huella no casa. */
async function fetchOwn(cache, rel, mode = 'no-cache') {
  const res = await fetch(BASE + rel, { cache: mode });
  if (!res.ok) throw new Error(`${rel} respondió ${res.status}`);
  const buf = await res.arrayBuffer();
  const sha = hex(await crypto.subtle.digest('SHA-256', buf));
  if (sha !== FILES[rel]) return null;
  // Dos respuestas del mismo búfer, no un clone(): una rama sin leer de un clone puede frenar a la otra.
  const make = () => new Response(buf, { headers: { 'content-type': res.headers.get('content-type') || '', [SHA]: sha } });
  await cache.put(BASE + rel, make());
  return make();
}

/** `work` sobre cada elemento, con `n` a la vez como mucho. */
async function each(list, n, work) {
  const queue = [...list];
  await Promise.all(Array.from({ length: n }, async () => { while (queue.length) await work(queue.shift()); }));
}

async function install() {
  const missing = [...SHELL, ...REST].filter((rel) => !FILES[rel]);
  if (missing.length) throw new Error(`SHELL o REST nombran ficheros que no se publican: ${missing.join(', ')}`);
  const cache = await caches.open(CACHE);
  // Lo de las versiones anteriores que sigue igual pasa a esta: los mapas ya vistos, el detalle si no cambió, MapLibre.
  for (const name of (await caches.keys()).filter((k) => k.startsWith(PREFIX) && k !== CACHE)) {
    const old = await caches.open(name);
    await each(await old.keys(), 8, async (req) => {
      const rel = relPath(req.url), res = await old.match(req);
      if (rel && res?.headers.get(SHA) === FILES[rel]) await cache.put(req, res);
    });
  }
  // Todo a la vez: de uno en uno, en el teléfono, no acababa antes de que se cerrara la página.
  await Promise.all(SHELL.map(async (rel) => {
    if (await cache.match(BASE + rel)) return;
    if (!(await fetchOwn(cache, rel))) throw new Error(`${rel} no es el de la versión ${VERSION}`);
  }));
}

/** Guarda lo que falte de REST, dos a la vez para dejar sitio a lo que pida quien lee. Lo que falle se intenta en la
    próxima visita; la página lo pide cada vez que abre. */
let filling = null;
function fill() {
  return (filling ??= (async () => {
    const cache = await caches.open(CACHE);
    const have = new Set((await cache.keys()).map((r) => relPath(r.url)));
    await each(REST.filter((rel) => !have.has(rel)), 2, async (rel) => {
      try { if (!(await cache.match(BASE + rel))) await fetchOwn(cache, rel); } catch { /* sin red: la próxima vez */ }
    });
  })().finally(() => { filling = null; }));
}

self.addEventListener('install', (e) => e.waitUntil(install()));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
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
      if (rel && FILES[rel] && !(await cache.match(BASE + rel))) await fetchOwn(cache, rel, 'force-cache');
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
