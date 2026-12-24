/* biblical-atlas · brings MapLibre GL JS (vendor/maplibre-gl/) when a map is about to show, once: window.loadMapLibre()
   gives a promise that settles when window.maplibregl is ready, could not be loaded or takes over 30 s: the map says so and
   offers to load the page again (mapa.js), with what did come already in the browser's cache. The landing page never asks for
   it. Browsers refuse ES module files from file://, so there it is a classic script with its worker inside
   (scripts/bundle-maplibre.mjs). */
'use strict';
{
  let asked = null, intento = 0;
  const classic = () => new Promise((done) => {
    const s = document.createElement('script');
    s.src = 'vendor/maplibre-gl/maplibre-gl-file.js';
    s.onload = s.onerror = done;
    document.head.appendChild(s);
  });
  const late = () => new Promise((done) => { setTimeout(done, 30000); });
  window.loadMapLibre = () => {
    if (window.maplibregl) return Promise.resolve();
    if (!asked) {
      const n = intento++;
      const mod = () => (n === 0
        ? import(new URL('js/maplibre-init.js', document.baseURI))
        : import(new URL(`vendor/maplibre-gl/maplibre-gl.mjs?r=${n}`, document.baseURI)).then((m) => { window.maplibregl = m; }))
        .catch((e) => { console.warn('MapLibre:', e.message); });
      asked = Promise.race([late(), location.protocol === 'file:' ? classic() : mod()])
        .finally(() => { if (!window.maplibregl) asked = null; });
    }
    return asked;
  };
}
