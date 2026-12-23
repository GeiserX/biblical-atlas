// The service worker without a browser: its tile cache, and at the end how one version follows another.
// The tile cache of the service worker (site/sw.js, docs/development.md «Sin conexión») stays under its cap even when
// the browser stops and restarts the worker every few tiles, as it does with an idle worker. No browser: sw.js runs in
// a node vm with a fake Cache Storage that outlives each "restart".
//
//   node --test tests/site/sw-teselas.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createHash } from 'node:crypto';

const SRC = fs.readFileSync(new URL('../../site/sw.js', import.meta.url), 'utf8');
const LIMIT = Number(SRC.match(/const TILE_LIMIT = (\d+);/)[1]);
const tileUrl = (i) => `https://tiles.openfreemap.org/planet/20251001_001001_pt/14/${i}/7000.pbf`;

/** A Cache Storage in memory: each cache keeps its keys in insertion order, as the browser does. */
function fakeCaches() {
  const all = new Map();
  const open = (name) => {
    if (!all.has(name)) {
      const m = new Map();
      all.set(name, {
        put: async (url, res) => { m.delete(url); m.set(url, res); },
        keys: async () => [...m.keys()],
        delete: async (url) => m.delete(url),
        match: async (url) => m.get(url),
      });
    }
    return all.get(name);
  };
  return { open: async (name) => open(name), keys: async () => [...all.keys()] };
}

/** sw.js started afresh, as after the browser stopped it: its module state is new, the caches are not. */
function startWorker(caches) {
  const self = { location: new URL('https://atlas.example/sw.js'), addEventListener() {}, registration: {} };
  const ctx = vm.createContext({
    self, caches, URL, Response: class {}, console,
    importScripts() { self.SW_MANIFEST = { version: 'v', files: {} }; },
  });
  vm.runInContext(SRC, ctx);
  return ctx;
}

test('the tile cache stays under its cap when the worker restarts every few tiles', async () => {
  const caches = fakeCaches();
  const n = LIMIT * 3;
  let worker;
  for (let i = 0; i < n; i++) {
    if (i % 7 === 0) worker = startWorker(caches);
    await worker.keepTile(await caches.open('biblical-atlas-teselas'), tileUrl(i), {});
  }
  const keys = await (await caches.open('biblical-atlas-teselas')).keys();
  assert.ok(keys.length <= LIMIT + 50, `${keys.length} tiles kept after ${n} writes; the cap is ${LIMIT} (+50 of margin)`);
  assert.ok(keys.includes(tileUrl(n - 1)), 'the newest tile was dropped');
  assert.ok(!keys.includes(tileUrl(0)), 'the oldest tile was kept');
});

test('the style, the TileJSON, the sprites and the glyphs outlive any number of tiles seen after them', async () => {
  const caches = fakeCaches();
  const worker = startWorker(caches);
  const tiles = await caches.open('biblical-atlas-teselas');
  // What the map of today asks for first, in this order, on every visit.
  const kept = ['https://tiles.openfreemap.org/styles/positron', 'https://tiles.openfreemap.org/planet',
    'https://tiles.openfreemap.org/sprites/ofm_f384/ofm.json', 'https://tiles.openfreemap.org/sprites/ofm_f384/ofm.png',
    'https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular/0-255.pbf'];
  for (const url of kept) await worker.keepTile(tiles, url, {});
  for (let i = 0; i < LIMIT + 100; i++) await worker.keepTile(tiles, tileUrl(i), {});
  const keys = await tiles.keys();
  for (const url of kept) assert.ok(keys.includes(url), `${url} was dropped to make room for tiles`);
  assert.ok(keys.filter((k) => k.endsWith('7000.pbf')).length <= LIMIT + 50, 'the tiles went past their cap');
});

// The files of the site: one version of the worker after another, over the same caches. `gone` are the files that the
// server does not give.
const BASE = 'https://atlas.example/';
function siteCaches() {
  const all = new Map(), key = (r) => new URL(r.url ?? r, BASE).href;
  const open = async (name) => {
    if (!all.has(name)) {
      const m = new Map();
      all.set(name, { put: async (r, res) => { m.set(key(r), res); }, keys: async () => [...m.keys()].map((url) => ({ url })), delete: async (r) => m.delete(key(r)), match: async (r) => m.get(key(r))?.clone() });
    }
    return all.get(name);
  };
  return { open, keys: async () => [...all.keys()], has: async (name) => all.has(name), delete: async (name) => all.delete(name) };
}
const lists = (() => {
  const self = { location: new URL(`${BASE}sw.js`), addEventListener() {} };
  const ctx = vm.createContext({ self, URL, Response, console, importScripts() { self.SW_MANIFEST = { version: 'v', files: {} }; } });
  return vm.runInContext(`${SRC}\n;[...SHELL, ...REST]`, ctx);
})();
function siteWorker(caches, version, { bodies = {}, gone = new Set(), active = true } = {}) {
  const body = (rel) => bodies[rel] ?? `the file ${rel}`, on = {};
  const files = Object.fromEntries([...lists, 'i18n/en.js', 'maps/other.webp'].map((rel) => [rel, createHash('sha256').update(body(rel)).digest('hex')]));
  const self = { location: new URL(`${BASE}sw.js`), addEventListener(type, f) { on[type] = f; }, registration: { active }, clients: { claim: async () => {} } };
  const fetch = async (url) => { const rel = url.slice(BASE.length) || 'index.html'; return gone.has(rel) ? new Response('', { status: 404 }) : new Response(body(rel)); };
  const ctx = vm.createContext({ self, caches, URL, Response, crypto, fetch, console, importScripts() { self.SW_MANIFEST = { version, files }; } });
  vm.runInContext(SRC, ctx);
  const fire = (type) => { let work; on[type]({ waitUntil(p) { work = p; } }); return work; };
  return { install: () => fire('install'), activate: () => fire('activate'), fill: () => ctx.fill() };
}
const LATE = `${BASE}.late`;
const pendingIn = async (caches, version) => (await (await (await caches.open(`biblical-atlas-v-${version}`)).match(LATE))?.json()) ?? [];

test('a new version installs although a file that the one before never got still fails, and gets it later', async () => {
  const caches = siteCaches(), gone = new Set(['maps/other.webp']);
  const one = siteWorker(caches, '1');
  await one.install(); await one.activate();
  await (await caches.open('biblical-atlas-v-1')).put(LATE, new Response(JSON.stringify(['maps/other.webp'])));
  const two = siteWorker(caches, '2', { gone });
  await two.install();
  assert.deepEqual(await pendingIn(caches, '2'), ['maps/other.webp'], 'the new version forgot it');
  await two.activate(); await two.fill();
  assert.deepEqual(await pendingIn(caches, '2'), ['maps/other.webp'], 'it is not tried again');
  gone.clear();
  await two.fill();
  assert.ok(await (await caches.open('biblical-atlas-v-2')).match(`${BASE}maps/other.webp`), 'it never came');
  assert.deepEqual(await pendingIn(caches, '2'), []);
});

test('a file that the version before had, and that changed, is still needed to install the new one', async () => {
  const caches = siteCaches(), one = siteWorker(caches, '1');
  await one.install(); await one.activate();
  const old = await caches.open('biblical-atlas-v-1');
  await old.put(`${BASE}i18n/en.js`, new Response('the file i18n/en.js', { headers: { 'x-sha256': 'of version 1' } }));
  await assert.rejects(() => siteWorker(caches, '2', { bodies: { 'i18n/en.js': 'new words' }, gone: new Set(['i18n/en.js']) }).install());
  assert.deepEqual(await caches.keys(), ['biblical-atlas-v-1'], 'the version before is whole and alone');
});

test('the same version installed again keeps its own list of files still to come', async () => {
  const caches = siteCaches(), gone = new Set(['maps/other.webp']);
  const one = siteWorker(caches, '1', { gone });
  await one.install(); await one.activate();
  await (await caches.open('biblical-atlas-v-1')).put(LATE, new Response(JSON.stringify(['maps/other.webp'])));
  const again = siteWorker(caches, '1', { gone });
  await again.install(); await again.activate();
  assert.deepEqual(await pendingIn(caches, '1'), ['maps/other.webp']);
});
