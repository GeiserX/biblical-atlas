// «Hay una versión nueva del atlas» with two updates one after the other: site/js/offline.js in node:vm with a stand-in
// for the browser's service worker registration, without a browser. The notice comes with the first version; by the
// time «Recargar» is pressed a second one has replaced it, so the message has to go to the version that waits now.
//
//   node --test tests/site/offline-notice.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createHash } from 'node:crypto';

const CODE = fs.readFileSync(new URL('../../site/js/offline.js', import.meta.url), 'utf8');
const worker = () => { const w = { state: 'installing', on: [], got: [], postMessage: (m) => w.got.push(m.type), addEventListener: (_, f) => w.on.push(f), to(s) { w.state = s; w.on.forEach((f) => f()); } }; return w; };

async function page() {
  const on = {}, boxes = [], timers = new Set();
  const reg = { waiting: null, installing: null, addEventListener: (t, f) => { reg[`on_${t}`] = f; }, update: async () => {} };
  const sw = { controller: {}, addEventListener() {}, register: async () => reg, ready: new Promise(() => {}) };
  const document = { getElementById: () => boxes[0] || null, addEventListener() {}, visibilityState: 'visible', body: { appendChild: (b) => boxes.push(b) },
    createElement: () => ({ setAttribute() {}, addEventListener(_, f) { this.click = f; }, remove() { boxes.length = 0; } }) };
  const location = { protocol: 'https:', reloads: 0, reload() { this.reloads++; } };
  vm.runInNewContext(CODE, { window: {}, navigator: { serviceWorker: sw }, location, document, addEventListener: (t, f) => { on[t] = f; }, localStorage: { getItem: () => null },
    performance: { getEntriesByType: () => [] }, setTimeout: (f, ms) => { const id = setTimeout(f, ms); timers.add(id); return id; }, clearTimeout: (id) => { timers.delete(id); clearTimeout(id); }, console, Date });
  await on.load();
  const arrive = () => { const w = worker(); reg.installing = w; reg.on_updatefound(); reg.installing = null; if (reg.waiting) reg.waiting.state = 'redundant'; reg.waiting = w; w.to('installed'); return w; };
  const press = () => { const b = { dataset: { nueva: 'recargar' }, disabled: false }; boxes[0].click({ target: { closest: () => b } }); };
  return { arrive, press, reg, boxes, location, timers };
}

test('with two updates pending, «Recargar» activates the one that waits', async () => {
  const p = await page();
  const first = p.arrive();
  assert.equal(p.boxes.length, 1, 'the first update shows the notice');
  const second = p.arrive();
  assert.equal(p.boxes.length, 1, 'one notice, not two');
  p.press();
  assert.deepEqual(second.got, ['skip-waiting']);
  assert.deepEqual(first.got, [], 'the message went to a version that no longer exists');
});

test('with nothing waiting any more, «Recargar» reloads', async () => {
  const p = await page();
  p.arrive();
  p.reg.waiting = null;
  p.press();
  assert.equal(p.location.reloads, 1);
});

test('a page that is quiet at once leaves no 30-second timer behind', async () => {
  const p = await page();
  await new Promise((ok) => setImmediate(ok));
  assert.equal(p.timers.size, 0);
});

// site/sw.js alone, with a stand-in for the caches: what the old version keeps while the new one waits goes on.
test('a version that takes over keeps what the one before stored while it waited, and brings anew what changed, also after the browser stops it', async () => {
  const BASE = 'https://x.org/', sha = (s) => createHash('sha256').update(s).digest('hex');
  const names = new Map();
  const cache = () => { const m = new Map(); const at = (k) => k.url ?? k; return { m, match: async (k) => m.get(at(k))?.clone(), put: async (k, r) => { m.set(at(k), r); }, delete: async (k) => m.delete(at(k)), keys: async () => [...m.keys()].map((url) => ({ url })) }; };
  const caches = { open: async (n) => { if (!names.has(n)) names.set(n, cache()); return names.get(n); }, has: async (n) => names.has(n), keys: async () => [...names.keys()], delete: async (n) => names.delete(n) };
  const asked = [];
  let on, online = true;
  /** sw.js started afresh, as after the browser stopped it: its memory is empty, the caches are not. */
  const start = () => {
    on = {};
    const self = { location: `${BASE}sw.js`, addEventListener: (t, f) => { on[t] = f; }, clients: { claim: async () => {} }, registration: { active: {} } };
    const box = { self, caches, URL, Response, crypto, console, importScripts() { self.SW_MANIFEST = { version: 'new', files: { 'i18n/en.js': sha('same'), 'data.en.json': sha('new text') } }; },
      fetch: async (url) => { asked.push(url.slice(BASE.length)); if (!online) throw new TypeError('offline'); return new Response(url.endsWith('data.en.json') ? 'new text' : '', { status: url.endsWith('data.en.json') ? 200 : 404 }); } };
    vm.runInNewContext(fs.readFileSync(new URL('../../site/sw.js', import.meta.url), 'utf8'), box);
  };
  start();
  const old = await caches.open('biblical-atlas-v-old');
  for (const [rel, text] of [['i18n/en.js', 'same'], ['data.en.json', 'old text']]) await old.put(BASE + rel, new Response(text, { headers: { 'x-sha256': sha(text) } }));
  const run = (type, data) => { let done; on[type]({ data, waitUntil: (p) => { done = p; } }); return done; };
  await run('activate');
  const now = names.get('biblical-atlas-v-new').m;
  assert.deepEqual([[...names.keys()], [...now.keys()].filter((k) => !k.endsWith('/.late')), asked], [['biblical-atlas-v-new'], [`${BASE}i18n/en.js`], []], 'what is the same is copied, and nothing is asked of the network before the page');
  online = false;
  start();
  await run('message', { type: 'fill' });
  assert.ok(asked.includes('data.en.json') && !now.has(`${BASE}data.en.json`), 'it asks for what changed, and there is no network');
  online = true;
  start();
  await run('message', { type: 'fill' });
  assert.equal(await now.get(`${BASE}data.en.json`)?.clone().text(), 'new text');
  assert.ok(![...now.keys()].some((k) => k.endsWith('/.late')), 'once it is stored, the list is gone');
});
