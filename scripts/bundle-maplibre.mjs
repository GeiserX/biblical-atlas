// Writes site/vendor/maplibre-gl/maplibre-gl-file.js, the copy of MapLibre that index.html loads from file://.
// Browsers refuse ES module files and workers from file://, so this one is a classic script with the worker inside.
// Run it after replacing the four vendored files with another version of maplibre-gl:
//   npm install --prefix /tmp/esb --ignore-scripts esbuild@0.25.12
//   ESBUILD=/tmp/esb/node_modules/esbuild node scripts/bundle-maplibre.mjs
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { buildSync } = createRequire(import.meta.url)(path.resolve(process.env.ESBUILD || 'esbuild'));
const dir = fileURLToPath(new URL('../site/vendor/maplibre-gl/', import.meta.url));
const common = { bundle: true, format: 'iife', minify: true, charset: 'utf8', legalComments: 'none', logLevel: 'error',
  logOverride: { 'empty-import-meta': 'silent' } };
const worker = buildSync({ ...common, entryPoints: [dir + 'maplibre-gl-worker.mjs'], write: false }).outputFiles[0].text;
buildSync({ ...common, outfile: dir + 'maplibre-gl-file.js',
  banner: { js: '/* MapLibre GL JS, 3-Clause BSD (LICENSE.txt). Written by scripts/bundle-maplibre.mjs. */' },
  stdin: { resolveDir: dir, contents: `import * as maplibregl from './maplibre-gl.mjs';
    // «.cjs» makes MapLibre start a classic worker: from file:// the module worker of a blob is blocked.
    maplibregl.setWorkerUrl(URL.createObjectURL(new Blob([${JSON.stringify(worker)}], { type: 'text/javascript' })) + '#.cjs');
    window.maplibregl = maplibregl;` } });
