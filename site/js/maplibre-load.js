/* biblical-atlas · picks the copy of MapLibre for this address. Browsers refuse ES module files from file://, so there
   it is a classic script with its worker inside (scripts/bundle-maplibre.mjs). Runs in <head> without defer: both tags
   are written here, before base.js, so window.maplibregl is ready when the deferred scripts run. */
'use strict';
document.write(location.protocol === 'file:'
  ? '<script defer src="vendor/maplibre-gl/maplibre-gl-file.js"></script>'
  : '<script type="module" src="js/maplibre-init.js"></script>');
