// The one place that gives the test servers the types of the shell's files. Each test file has its own small server and
// table of types, and a table without .mjs sends MapLibre as application/octet-stream: the browser then refuses the
// module and the site opens with no map. Loaded before each test file, as .github/scripts/site-ci.mjs does:
//   node --test --import ./tests/site/content-types.mjs tests/site/notes.test.mjs
// It only fills in what a server left as unknown; a type the server chose itself is kept.
import http from 'node:http';

const TYPES = { '.mjs': 'text/javascript; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8' };

const writeHead = http.ServerResponse.prototype.writeHead;
http.ServerResponse.prototype.writeHead = function (status, headers, ...rest) {
  const type = TYPES[this.req?.url?.split('?')[0].match(/\.\w+$/)?.[0]];
  if (type && headers?.['content-type'] === 'application/octet-stream') headers = { ...headers, 'content-type': type };
  return writeHead.call(this, status, headers, ...rest);
};
