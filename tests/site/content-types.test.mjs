// Guards tests/site/content-types.mjs: a test server that does not know .mjs or .webmanifest must still send their type,
// and a type that a server chose itself must stay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import './content-types.mjs';

test('unknown shell files get their type and a type already chosen stays', async (t) => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': req.url.startsWith('/own') ? 'text/plain' : 'application/octet-stream' }).end();
  });
  t.after(() => server.close());
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const type = async (file) => (await fetch(`http://127.0.0.1:${server.address().port}/${file}`)).headers.get('content-type');
  assert.match(await type('vendor/a.mjs?v=1'), /^text\/javascript/);
  assert.match(await type('manifest.webmanifest'), /^application\/manifest\+json/);
  assert.equal(await type('maps/a.bin'), 'application/octet-stream');
  assert.equal(await type('own.mjs'), 'text/plain');
});
