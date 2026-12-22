/* biblical-atlas · brings MapLibre GL JS (vendor/maplibre-gl/) when a map is about to show, once: window.loadMapLibre()
   gives a promise that settles when window.maplibregl is ready or could not be loaded. The landing page never asks for
   it. Browsers refuse ES module files from file://, so there it is a classic script with its worker inside
   (scripts/bundle-maplibre.mjs). */
'use strict';
{
  let asked = null;
  const classic = () => new Promise((done) => {
    const s = document.createElement('script');
    s.src = 'vendor/maplibre-gl/maplibre-gl-file.js';
    s.onload = s.onerror = done;
    document.head.appendChild(s);
  });
  window.loadMapLibre = () => (asked ??= location.protocol === 'file:' ? classic()
    : import(new URL('js/maplibre-init.js', document.baseURI)).catch((e) => { console.warn('MapLibre:', e.message); }));
}
