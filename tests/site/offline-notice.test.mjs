// «Hay una versión nueva del atlas» with two updates one after the other: site/js/offline.js in node:vm with a stand-in
// for the browser's service worker registration, without a browser. The notice comes with the first version; by the
// time «Recargar» is pressed a second one has replaced it, so the message has to go to the version that waits now.
//
//   node --test tests/site/offline-notice.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const CODE = fs.readFileSync(new URL('../../site/js/offline.js', import.meta.url), 'utf8');
const worker = () => { const w = { state: 'installing', on: [], got: [], postMessage: (m) => w.got.push(m.type), addEventListener: (_, f) => w.on.push(f), to(s) { w.state = s; w.on.forEach((f) => f()); } }; return w; };

async function page() {
  const on = {}, boxes = [];
  const reg = { waiting: null, installing: null, addEventListener: (t, f) => { reg[`on_${t}`] = f; }, update: async () => {} };
  const sw = { controller: {}, addEventListener() {}, register: async () => reg, ready: new Promise(() => {}) };
  const document = { getElementById: () => boxes[0] || null, addEventListener() {}, visibilityState: 'visible', body: { appendChild: (b) => boxes.push(b) },
    createElement: () => ({ setAttribute() {}, addEventListener(_, f) { this.click = f; }, remove() { boxes.length = 0; } }) };
  const location = { protocol: 'https:', reloads: 0, reload() { this.reloads++; } };
  vm.runInNewContext(CODE, { window: {}, navigator: { serviceWorker: sw }, location, document, addEventListener: (t, f) => { on[t] = f; }, localStorage: { getItem: () => null },
    performance: { getEntriesByType: () => [] }, setTimeout, console, Date });
  await on.load();
  const arrive = () => { const w = worker(); reg.installing = w; reg.on_updatefound(); reg.installing = null; if (reg.waiting) reg.waiting.state = 'redundant'; reg.waiting = w; w.to('installed'); return w; };
  const press = () => { const b = { dataset: { nueva: 'recargar' }, disabled: false }; boxes[0].click({ target: { closest: () => b } }); };
  return { arrive, press, reg, boxes, location };
}

test('with two updates pending, «Recargar» activates the one that waits', async () => {
  const p = await page();
  const first = p.arrive();
  assert.equal(p.boxes.length, 1, 'the first update shows the notice');
  const second = p.arrive();
  assert.equal(p.boxes.length, 1, 'one notice, not two');
  p.press();
  assert.deepEqual(second.got, ['fill', 'skip-waiting']);   // «fill»: it completes itself while it waits (sw.js)
  assert.deepEqual(first.got, ['fill'], 'the message went to a version that no longer exists');
});

test('with nothing waiting any more, «Recargar» reloads', async () => {
  const p = await page();
  p.arrive();
  p.reg.waiting = null;
  p.press();
  assert.equal(p.location.reloads, 1);
});
