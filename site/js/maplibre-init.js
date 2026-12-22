/* biblical-atlas · loads the self-hosted MapLibre GL JS 6.11.2 module and exposes window.maplibregl. */
import * as maplibregl from '../vendor/maplibre-gl/maplibre-gl.mjs';

if (location.protocol === 'file:') {
  maplibregl.setWorkerUrl(new URL('../vendor/maplibre-gl/maplibre-gl-worker.mjs', import.meta.url).href);
}
window.maplibregl = maplibregl;
