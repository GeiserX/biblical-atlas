// «Volver al mapa» in the calendar and in «Acerca de» (volver.js), read in node:vm without a browser: the link leads to the map,
// never to the start page, which opens with portada=1 and with no address at all.
//
//   node --test tests/site/return-link.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const SITE = path.resolve(process.env.BE_SITE_DIR || fileURLToPath(new URL('../../site', import.meta.url)));
/** The address of the link after a press on it. */
function pressed(href) {
  let press;
  const window = {}, location = new URL('http://site/calendario.html');
  const ctx = { window, location, URL, document: { referrer: '', addEventListener: (type, f) => { if (type === 'click') press = f; } }, history: { length: 1, state: null, replaceState() {} } };
  vm.runInNewContext(fs.readFileSync(path.join(SITE, 'js/volver.js'), 'utf8'), ctx);
  window.BEVolver.iniciar(false);
  const a = { href, getAttribute: () => a.href };
  press({ target: { closest: () => a }, button: 0, preventDefault() {} });
  return a.href;
}

test('«Volver al mapa» leads to the map also from a calendar that the start page opened', () => {
  assert.equal(pressed('index.html#portada=1'), 'index.html#t=50.3000');
  assert.equal(pressed('index.html?lang=en#portada=1'), 'index.html?lang=en#t=50.3000');
  assert.equal(pressed('index.html'), 'index.html#t=50.3000');
  assert.equal(pressed('index.html#portada=1&sel=lugar:corinto'), 'index.html#sel=lugar:corinto');
  assert.equal(pressed('index.html#t=33.2600&portada=1'), 'index.html#t=33.2600');
  assert.equal(pressed('index.html#t=33.2600&sel=lugar:corinto'), 'index.html#t=33.2600&sel=lugar:corinto');
});
