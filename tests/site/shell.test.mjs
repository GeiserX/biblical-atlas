// Shell lane checks: privacy (Umami), notes persistence & export reminder, self-hosted MapLibre + file://,
// offline precache & notice, PWA manifest & icons, Estudio menu share + OG/canonical, independence notice,
// referral/ShinyProxy removal, robots.txt & sitemap.xml, referrer policy + meta CSP + https URLs,
// deployed date in acerca.html, and #fecha without aria-live.
//
// Run from the repository root, one browser at a time:
//   PLAYWRIGHT_CORE=/Volumes/Data/scratch/ba/shell/pw/node_modules/playwright-core \
//     node --test --test-concurrency=1 tests/site/shell.test.mjs
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SITE = path.resolve(process.env.BE_SITE_DIR || path.join(ROOT, 'site'));
const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 430, height: 932 }, isMobile: true, hasTouch: true };

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

function loadChromium() {
  const req = createRequire(import.meta.url);
  const tries = [
    process.env.PLAYWRIGHT_MODULE_DIR && path.join(process.env.PLAYWRIGHT_MODULE_DIR, 'playwright-core'),
    process.env.PLAYWRIGHT_CORE,
    'playwright-core',
    'playwright',
  ].filter(Boolean);
  for (const t of tries) {
    try { const m = req(t); if (m.chromium) return m.chromium; } catch { /* next */ }
  }
  throw new Error('playwright-core not found: set PLAYWRIGHT_CORE or PLAYWRIGHT_MODULE_DIR.');
}

function serve(dir) {
  const s = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(dir, rel.endsWith('/') ? `${rel}index.html` : rel);
    if (!file.startsWith(dir) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404); res.end(); return;
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
  return new Promise((ok) => s.listen(0, '127.0.0.1', () => ok(s)));
}

function sha384(filePath) {
  return 'sha384-' + crypto.createHash('sha384').update(fs.readFileSync(filePath)).digest('base64');
}

function pngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  assert.equal(buf.toString('hex', 0, 8), '89504e470d0a1a0a', `${filePath} is not a PNG`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

let browser, server, base;
before(async () => {
  server = await serve(SITE);
  base = `http://127.0.0.1:${server.address().port}/`;
  const chromium = loadChromium();
  const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];   // no --allow-file-access-from-files: a reader's browser does not have it
  try { browser = await chromium.launch({ headless: true, args }); }
  catch { browser = await chromium.launch({ headless: true, args, channel: 'chrome' }); }
});

afterEach(async () => {
  for (const c of browser?.contexts() || []) await c.close().catch(() => {});
});

after(async () => {
  await browser?.close();
  server?.close();
});

const STYLE = 'https://tiles.openfreemap.org/styles/positron';
const FAKE_STYLE = { version: 8, sources: {}, layers: [{ id: 'fondo', type: 'background', paint: { 'background-color': '#dfe8ec' } }] };

async function newContext(opts = DESKTOP) {
  const ctx = await browser.newContext({ deviceScaleFactor: 1, acceptDownloads: true, ...opts });
  ctx.setDefaultTimeout(15000);
  // Always abort external requests (including umami.geiser.cloud); fulfill OpenFreeMap style with a tiny stand-in.
  await ctx.route((u) => !u.href.startsWith(base) && u.protocol !== 'file:' && u.protocol !== 'data:' && u.protocol !== 'blob:', (r) => {
    if (r.request().url() === STYLE) {
      return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(FAKE_STYLE) });
    }
    return r.abort();
  });
  return ctx;
}

async function newPage(ctx) {
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') page.errors.push(`${m.text()} (${m.location().url})`);
  });
  return page;
}

const started = (page) => page.waitForFunction(() => window.BE?.D && window.__be, null, { timeout: 30000 });

// ---------------------------------------------------------------------------
// 1. Privacy (Umami)
// ---------------------------------------------------------------------------
test('Umami beforeSend sends a constant title, strips hash/query, and honours Do Not Track', async () => {
  const umamiScript = path.join(SITE, 'js/umami.js');
  assert.ok(fs.existsSync(umamiScript), 'site/js/umami.js is missing');

  // Capture and abort a simulated Umami load on the published domain.
  const ctx = await browser.newContext({ deviceScaleFactor: 1, ...DESKTOP });
  const requested = [];
  await ctx.route('**/*', (r) => {
    const url = r.request().url();
    if (url.startsWith('https://biblical-atlas.geiser.cloud/')) {
      const rel = decodeURIComponent(new URL(url).pathname).replace(/^\/+/, '') || 'index.html';
      const file = path.join(SITE, rel);
      if (fs.existsSync(file) && fs.statSync(file).isFile()) {
        return r.fulfill({ status: 200, contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
      }
      return r.fulfill({ status: 404, body: '' });
    }
    if (url.startsWith('https://umami.geiser.cloud/')) {
      requested.push(url);
      return r.abort();
    }
    return r.abort();
  });
  const page = await newPage(ctx);
  await page.goto('https://biblical-atlas.geiser.cloud/acerca.html?desde=sel%3Apersona%3Apablo#privacidad');
  await page.waitForTimeout(300);

  // Script tag was injected with data-before-send, data-do-not-track, data-exclude-search, data-exclude-hash.
  const tag = await page.evaluate(() => {
    const s = document.querySelector('script[src="https://umami.geiser.cloud/script.js"]');
    return s ? { ...s.dataset } : null;
  });
  assert.ok(tag, 'Umami script tag was not injected on published domain');
  assert.equal(tag.doNotTrack, 'true');
  assert.equal(tag.excludeSearch, 'true');
  assert.equal(tag.excludeHash, 'true');
  assert.ok(tag.beforeSend, 'data-before-send missing');
  assert.ok(requested.some((u) => u.startsWith('https://umami.geiser.cloud/script.js')), 'Umami script request was not captured');

  // Verify beforeSend hook strips title, query and hash.
  const sanitized = await page.evaluate((fnName) => {
    const fn = window[fnName];
    return fn('event', {
      title: 'Pablo · Hechos 16 · biblical-atlas',
      url: '/index.html?lang=es#sel=persona:pablo&t=50.3',
      website: '6bd73384-068e-46b3-9c1b-3f3aa887edbe',
    });
  }, tag.beforeSend);
  assert.equal(sanitized.title, 'biblical-atlas');
  assert.equal(sanitized.url, '/index.html');

  // With Do Not Track enabled, Umami must not load or send.
  const ctxDnt = await browser.newContext({ deviceScaleFactor: 1, ...DESKTOP });
  await ctxDnt.addInitScript(() => {
    Object.defineProperty(navigator, 'doNotTrack', { get: () => 'yes', configurable: true });
  });
  const dntRequests = [];
  await ctxDnt.route('**/*', (r) => {
    const url = r.request().url();
    if (url.startsWith('https://biblical-atlas.geiser.cloud/')) {
      const rel = decodeURIComponent(new URL(url).pathname).replace(/^\/+/, '') || 'index.html';
      const file = path.join(SITE, rel);
      if (fs.existsSync(file) && fs.statSync(file).isFile()) {
        return r.fulfill({ status: 200, contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
      }
      return r.fulfill({ status: 404, body: '' });
    }
    if (url.startsWith('https://umami.geiser.cloud/')) dntRequests.push(url);
    return r.abort();
  });
  const pageDnt = await newPage(ctxDnt);
  await pageDnt.goto('https://biblical-atlas.geiser.cloud/acerca.html');
  await pageDnt.waitForTimeout(300);
  assert.deepEqual(dntRequests, [], 'Umami was requested despite Do Not Track');
  const blockedByHook = await pageDnt.evaluate(() => window.beUmamiBeforeSend?.('event', { title: 'x', url: '/' }));
  assert.equal(blockedByHook, false, 'beforeSend must return false when DNT is enabled');

  // acerca.html explains what is counted, no cookies, and how to switch it off; docs/how-it-works.md is accurate.
  const acerca = fs.readFileSync(path.join(SITE, 'acerca.html'), 'utf8');
  assert.match(acerca, /Umami/i);
  assert.match(acerca, /cookies/i);
  assert.match(acerca, /Do Not Track|No rastrear/i);
  const how = fs.readFileSync(path.join(ROOT, 'docs/how-it-works.md'), 'utf8');
  assert.doesNotMatch(how, /No hay analítica/i);
  assert.match(how, /Umami/i);
});

// ---------------------------------------------------------------------------
// 2. Notes: navigator.storage.persist() and gentle export reminder
// ---------------------------------------------------------------------------
test('notes calls navigator.storage.persist() on first save and shows a gentle export reminder', async () => {
  const ctx = await newContext();
  await ctx.addInitScript(() => {
    window.__persistCalls = 0;
    const orig = navigator.storage;
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: {
        persist: async () => { window.__persistCalls++; return true; },
        persisted: async () => false,
        estimate: orig?.estimate?.bind(orig),
      },
    });
  });
  const page = await newPage(ctx);
  await page.goto(`${base}index.html#sel=lugar:filipos&t=50.5`);
  await started(page);
  await page.locator('#panel-cuerpo .note-pencil').first().click();
  await page.locator('#note-text').fill('Nota de prueba sobre Filipos.');
  await page.getByRole('button', { name: 'Listo' }).click();

  assert.equal(await page.evaluate(() => window.__persistCalls), 1, 'navigator.storage.persist() must be called on first saved note');

  // Open «Mis notas» and check plain persistence sentence + gentle reminder (never exported).
  await page.locator('#estudio-boton').click();
  await page.locator('#estudio-menu [data-menu="notas"]').click();
  const listText = await page.locator('#notes-list').textContent();
  assert.match(listText, /Safari|semana/i, 'plain persistence sentence missing');
  const reminder = page.locator('#notes-list .note-reminder');
  await reminder.waitFor({ state: 'visible' });

  // Export clears the reminder.
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#notes-list [data-notes-export]').click(),
  ]);
  assert.ok(dl.suggestedFilename().endsWith('.json'));
  assert.equal(await reminder.count(), 0, 'reminder must clear immediately after export');

  // Simulate last export 31 days ago and a note updated since: reminder comes back gently.
  await page.evaluate(() => {
    const old = new Date(Date.now() - 31 * 86400 * 1000).toISOString();
    localStorage.setItem('biblical-atlas:notes:exported', old);
  });
  await page.locator('#notes-list [data-notes-close]').click();
  await page.locator('#estudio-boton').click();
  await page.locator('#estudio-menu [data-menu="notas"]').click();
  assert.equal(await reminder.count(), 1, 'reminder must appear when notes changed and last export was >30 days ago');
});

test('an export that does not start is not a backup, and importing older notes counts as a change', async () => {
  const ctx = await newContext();
  await ctx.addInitScript(() => {
    window.__persistCalls = 0;
    Object.defineProperty(navigator, 'storage', { configurable: true, value: { persist: async () => { window.__persistCalls++; return true; } } });
  });
  const page = await newPage(ctx);
  await page.goto(`${base}index.html#sel=lugar:filipos&t=50.5`);
  await started(page);
  await page.evaluate(() => BE.notes.openList());
  const old = (key) => JSON.stringify({ format: 'biblical-atlas-notes', version: 1,
    notes: { [key]: { text: 'Una nota de hace tiempo', updated: '2020-01-01T00:00:00.000Z' } } });
  const bring = async (key) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#notes-list [data-notes-import]').click()]);
    await chooser.setFiles({ name: 'notas.json', mimeType: 'application/json', buffer: Buffer.from(old(key)) });
    await page.locator('#notes-list .notes-message', { hasText: 'Importación hecha' }).waitFor();
  };
  await bring('lugar:filipos');
  assert.equal(await page.evaluate(() => window.__persistCalls), 1, 'an import must ask to keep the storage');

  // Something stops the download: nothing is recorded, the message says so and the reminder stays.
  const exported = () => page.evaluate(() => localStorage.getItem('biblical-atlas:notes:exported'));
  await page.evaluate(() => {
    window.__stop = (e) => { if (e.target.closest?.('a[download]')) e.preventDefault(); };
    document.addEventListener('click', window.__stop, true);
  });
  await page.locator('#notes-list [data-notes-export]').click();
  assert.equal(await exported(), null, 'a download that did not start was recorded as a backup');
  assert.match(await page.locator('#notes-list .notes-message').textContent(), /no ha empezado/);
  assert.equal(await page.locator('#notes-list .note-reminder').count(), 1);

  await page.evaluate(() => document.removeEventListener('click', window.__stop, true));
  await Promise.all([page.waitForEvent('download'), page.locator('#notes-list [data-notes-export]').click()]);
  assert.ok(await exported());
  assert.match(await page.locator('#notes-list .notes-message').textContent(), /Ha empezado la descarga de 1 nota/);

  // The notes in the file are from 2020; bringing them in after a backup 31 days old still leaves that backup behind.
  await page.evaluate(() => {
    const past = (days) => new Date(Date.now() - days * 86400e3).toISOString();
    localStorage.setItem('biblical-atlas:notes:exported', past(31));
    localStorage.setItem('biblical-atlas:notes:changed', past(32));
  });
  await bring('persona:pablo');
  assert.match(await page.locator('#notes-list .note-reminder').textContent(), /más de 30 días/);
});

// ---------------------------------------------------------------------------
// 3. Self-hosted MapLibre 6.11.2 + file://
// ---------------------------------------------------------------------------
test('MapLibre 6.11.2 is self-hosted with verified hashes, no unpkg, and file:// opens the map', async () => {
  const vendor = path.join(SITE, 'vendor/maplibre-gl');
  const expected = {
    'maplibre-gl.css': 'sha384-ntw3zEt6rcVML7jDK0ULmHa5hxLB23afsPqzqfY+gLgMfAkbFCnCgPpkZvV5mmZX',
    'maplibre-gl.mjs': 'sha384-KQzExYlfg1SnYNpLaXHTnaCTjr5wmiZ6X3sasvPb94caZfH+3+T1Sl4eJziXUtmN',
    'maplibre-gl-shared.mjs': 'sha384-V59ofCEPEqpSk5Mswc19DtDYbZWJtne210dFzS328Il6O31eLwTV7v57+Z3NjW/7',
    'maplibre-gl-worker.mjs': 'sha384-BfIf+4jO28q62q2VTXccpqCPJDpfdf/laFAz1VjwenAq0+Mxw7Mlx4Uf/UZxIY6U',
  };
  for (const [name, hash] of Object.entries(expected)) {
    const p = path.join(vendor, name);
    assert.ok(fs.existsSync(p), `missing ${p}`);
    assert.equal(sha384(p), hash, `hash mismatch for ${name}`);
  }
  assert.ok(fs.existsSync(path.join(vendor, 'LICENSE.txt')), 'missing MapLibre LICENSE.txt');

  for (const f of ['index.html', 'acerca.html', 'calendario.html', '404.html', 'sw.js']) {
    const txt = fs.readFileSync(path.join(SITE, f), 'utf8');
    assert.doesNotMatch(txt, /unpkg\.com/i, `${f} still references unpkg.com`);
  }

  // Test file:// opens the map cleanly with no console errors.
  const ctx = await newContext();
  const page = await newPage(ctx);
  await page.goto(`${pathToFileURL(path.join(SITE, 'index.html')).href}#sel=persona:pablo&t=50.3000`);
  await started(page);
  await page.waitForFunction(() => window.__be?.map && document.querySelector('#mapa-gl canvas'), null, { timeout: 30000 });
  await page.waitForFunction(() => window.__be.map.loaded(), null, { timeout: 30000 });   // needs its worker
  assert.deepEqual(page.errors, [], `file:// console errors: ${page.errors.join('\n')}`);
  for (const f of ['acerca.html', 'calendario.html']) {
    const other = await newPage(ctx);
    await other.goto(pathToFileURL(path.join(SITE, f)).href);
    await other.locator('main h1').waitFor();
    if (f === 'calendario.html') await other.locator('#los-meses').waitFor();
    assert.deepEqual(other.errors, [], `${f} from file://: ${other.errors.join('\n')}`);
  }
});

// ---------------------------------------------------------------------------
// 4. Offline: precache ancient maps + offline status line + acerca.html
// ---------------------------------------------------------------------------
test('sw.js keeps Mediterranean, Israel and Jerusalem ancient maps and offline banner appears', async () => {
  const src = fs.readFileSync(path.join(SITE, 'sw.js'), 'utf8');
  const selfObj = { location: 'http://x/sw.js', addEventListener() {} };
  const box = { self: selfObj, importScripts() { selfObj.SW_MANIFEST = { version: 't', files: {} }; }, URL, Response, console };
  vm.runInNewContext(`${src}\n;globalThis.__lists = { REST };`, box);
  for (const m of ['maps/mediterraneo-antiguo.webp', 'maps/israel-antiguo.webp', 'maps/jerusalen-antiguo.webp']) {
    assert.ok(box.__lists.REST.includes(m), `${m} missing from REST in sw.js`);
  }

  const acerca = fs.readFileSync(path.join(SITE, 'acerca.html'), 'utf8');
  assert.match(acerca, /sin conexión/i, 'acerca.html must state the atlas works offline');

  const ctx = await newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await newPage(ctx);
  await page.goto(`${base}index.html#sel=parada:tercer-viaje/14`);
  await started(page);
  assert.equal(await page.locator('#estado-sin-conexion').count(), 0, 'offline line should not show while online');

  // State 2: offline — compact line with ×, never covering timeline rows or Estudio menu.
  await ctx.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  const banner = page.locator('#estado-sin-conexion');
  await banner.waitFor({ state: 'visible' });
  const text = await banner.textContent();
  assert.match(text, /Sin conexión: lo guardado funciona/);
  const overlapsTimeline = await page.evaluate(() => {
    const b = document.getElementById('estado-sin-conexion').getBoundingClientRect();
    const t = document.getElementById('linea').getBoundingClientRect();
    return b.top < t.bottom - 1 && b.bottom > t.top + 1;
  });
  assert.equal(overlapsTimeline, false, 'offline line covers the timeline on phone');

  // State 3: jw.org link while offline gives a visible notice on top and does not navigate.
  const jwLink = page.locator('#panel-cuerpo a[href*="jw.org"]').first();
  await jwLink.waitFor({ state: 'visible' });
  const pagesBefore = ctx.pages().length;
  await jwLink.click();
  await page.locator('#be-shell-notice').waitFor({ state: 'visible' });
  assert.match(await page.locator('#be-shell-notice').textContent(), /sin conexión/i);
  assert.equal(ctx.pages().length, pagesBefore, 'offline jw.org link opened a tab');

  // Dismissing with × closes the line.
  await banner.locator('[data-offline-close]').click();
  assert.equal(await banner.count(), 0, '× did not close the offline line');

  // State 4: back online — shows «Ha vuelto la conexión» and disappears after a few seconds.
  await ctx.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await banner.waitFor({ state: 'visible' });
  assert.match(await banner.textContent(), /Ha vuelto la conexión/);
  await banner.waitFor({ state: 'detached', timeout: 8000 });
});

// ---------------------------------------------------------------------------
// 5. Installable: manifest, icons, theme-color on every page
// ---------------------------------------------------------------------------
test('the local copy (file://) shares the public address with the same view, and «Acerca de» says the date of its data', async () => {
  const ctx = await newContext(PHONE);
  await ctx.addInitScript(() => {
    window.__sent = [];
    navigator.share = async (data) => { window.__sent.push(data.url); };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (txt) => { window.__sent.push(txt); } } });
  });
  const page = await newPage(ctx);
  await page.goto(`${pathToFileURL(path.join(SITE, 'index.html')).href}#sel=lugar:filipos&t=50.5`);
  await started(page);
  await page.locator('#estudio-boton').click();
  await page.locator('#estudio-menu [data-menu="compartir"]').waitFor({ state: 'visible' });
  const sent = await page.evaluate(async () => {
    window.BE.setT(55.25);
    document.querySelector('#estudio-menu [data-menu="compartir"]').click();
    const linkBtn = document.querySelector('#be-share-menu [data-share-action="link"]');
    if (!linkBtn) throw new Error('missing #be-share-menu [data-share-action="link"]');
    linkBtn.click();
    await window.BE.copiarEnlace('x');
    return window.__sent;
  });
  assert.equal(sent.length, 2);
  for (const url of sent) assert.match(url, /^https:\/\/biblical-atlas\.geiser\.cloud\/#(?=.*sel=lugar:filipos)(?=.*t=55\.2500)/);
  const english = await newPage(ctx);
  await english.goto(`${pathToFileURL(path.join(SITE, 'index.html')).href}?lang=en#sel=lugar:filipos&t=50.5`);
  await started(english);
  assert.match(await english.evaluate(() => window.BE.direccionPublica()), /^https:\/\/biblical-atlas\.geiser\.cloud\/\?lang=en#(?=.*sel=lugar:filipos)/, 'the link lost its language');
  await page.goto(pathToFileURL(path.join(SITE, 'acerca.html')).href);
  await page.waitForFunction(() => /^Datos del \d{1,2} [a-z]{3,4}\. \d{4}$/.test(document.getElementById('acerca-version').textContent));
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('«Acerca de» says in one sentence who makes the site, and no other page does (F-020)', () => {
  const text = (p) => fs.readFileSync(path.join(SITE, p), 'utf8');
  assert.equal(text('acerca.html').match(/<p>Lo hace Sergio Fernández \(<a href="https:\/\/github\.com\/GeiserX" target="_blank" rel="noopener">GeiserX<\/a> en GitHub\)\.<\/p>/g)?.length, 1);
  assert.doesNotMatch(text('acerca.html'), /mailto:|[\w.]+@[\w-]+\.\w/);
  for (const p of ['index.html', 'calendario.html', '404.html']) assert.doesNotMatch(text(p), /Sergio/, p);
});

test('PWA manifest, icons (192, 512, maskable), and theme-color exist on every page', () => {
  const manifestPath = path.join(SITE, 'manifest.webmanifest');
  assert.ok(fs.existsSync(manifestPath), 'site/manifest.webmanifest missing');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.name, 'biblical-atlas');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.theme_color);

  assert.deepEqual(pngDimensions(path.join(SITE, 'icon-192.png')), { width: 192, height: 192 });
  assert.deepEqual(pngDimensions(path.join(SITE, 'icon-512.png')), { width: 512, height: 512 });
  assert.deepEqual(pngDimensions(path.join(SITE, 'icon-maskable-512.png')), { width: 512, height: 512 });
  assert.ok(manifest.icons.some((i) => i.purpose === 'maskable' && i.src === 'icon-maskable-512.png'));

  for (const f of ['index.html', 'acerca.html', 'calendario.html', '404.html']) {
    const html = fs.readFileSync(path.join(SITE, f), 'utf8');
    assert.match(html, /<link[^>]+rel="manifest"[^>]+manifest\.webmanifest/, `${f} missing manifest link`);
    assert.match(html, /<meta[^>]+name="theme-color"/, `${f} missing theme-color`);
  }
});

// ---------------------------------------------------------------------------
// 6. Sharing: shared menu BE.shareMenu + Estudio menu «Compartir» + OG/canonical
// ---------------------------------------------------------------------------
test('Estudio menu has Compartir opening the shared menu with Copiar enlace, navigator.share and clipboard fallback', async () => {
  const ctx = await newContext(PHONE);
  await ctx.addInitScript(() => {
    window.__shared = null;
    navigator.share = async (data) => { window.__shared = data; };
  });
  const page = await newPage(ctx);
  await page.goto(`${base}index.html#sel=lugar:filipos&t=50.5`);
  await started(page);
  await page.locator('#estudio-boton').click();
  const shareBtn = page.locator('#estudio-menu [data-menu="compartir"]');
  await shareBtn.waitFor({ state: 'visible' });
  assert.equal((await shareBtn.textContent()).trim(), 'Compartir');
  await shareBtn.click();
  const linkItem = page.locator('#be-share-menu [data-share-action="link"]');
  const nativeItem = page.locator('#be-share-menu [data-share-action="share"]');
  await linkItem.waitFor({ state: 'visible' });
  await nativeItem.waitFor({ state: 'visible' });
  assert.equal((await linkItem.textContent()).trim(), 'Copiar enlace');
  assert.equal((await nativeItem.textContent()).trim(), 'Compartir…');
  await nativeItem.click();
  await page.waitForFunction(() => window.__shared !== null);
  const shared = await page.evaluate(() => window.__shared);
  assert.ok(shared.url.includes('sel=lugar:filipos'));

  assert.equal(await page.evaluate(() => document.activeElement?.id), 'estudio-boton', 'the focus was left on the body');

  // A date chosen just before sharing is in the link, and share() is called inside the click.
  await page.locator('#estudio-boton').click();
  await shareBtn.waitFor({ state: 'visible' });
  await shareBtn.click();
  await nativeItem.waitFor({ state: 'visible' });
  const now = await page.evaluate(() => {
    window.__shared = null;
    BE.setT(55.25);
    document.querySelector('#be-share-menu [data-share-action="share"]').click();
    return window.__shared?.url ?? null;
  });
  assert.match(now ?? '', /[#&]t=55\.2500(&|$)/, 'shared before the address had the new date');

  // Without navigator.share, «Compartir…» is hidden and «Copiar enlace» copies to clipboard.
  const ctx2 = await newContext(PHONE);
  await ctx2.addInitScript(() => {
    delete navigator.share;
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    window.__copied = null;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (txt) => { window.__copied = txt; } },
    });
  });
  const page2 = await newPage(ctx2);
  await page2.goto(`${base}index.html#sel=lugar:filipos&t=50.5`);
  await started(page2);
  await page2.locator('#estudio-boton').click();
  await page2.locator('#estudio-menu [data-menu="compartir"]').click();
  assert.equal(await page2.locator('#be-share-menu [data-share-action="share"]').count(), 0, 'Compartir… shown without navigator.share');
  await page2.locator('#be-share-menu [data-share-action="link"]').click();
  await page2.waitForFunction(() => window.__copied !== null);
  assert.ok((await page2.evaluate(() => window.__copied)).includes('sel=lugar:filipos'));
});

test('BE.shareMenu renders only the options given, supports keyboard/touch/screen reader, and Escape closes it as the top thing', async () => {
  const ctx = await newContext(DESKTOP);
  const page = await newPage(ctx);
  await page.goto(`${base}index.html#sel=lugar:filipos&t=50.5`);
  await started(page);

  // Renders only the lines passed (2 of 4).
  await page.evaluate(() => {
    const btn = document.createElement('button');
    btn.id = 'test-share-anchor';
    btn.type = 'button';
    btn.textContent = 'Compartir o imprimir';
    document.querySelector('.be-topbar').appendChild(btn);
    window.__ran = [];
    btn.addEventListener('click', () => {
      window.BE.shareMenu(btn, {
        link: () => window.__ran.push('link'),
        quote: () => window.__ran.push('quote'),
      });
    });
  });
  await page.locator('#test-share-anchor').click();
  const menu = page.locator('#be-share-menu');
  await menu.waitFor({ state: 'visible' });
  assert.equal(await menu.getAttribute('role'), 'menu');
  assert.equal(await page.locator('#test-share-anchor').getAttribute('aria-expanded'), 'true');
  assert.deepEqual(
    await menu.locator('[role="menuitem"]').allTextContents(),
    ['Copiar enlace', 'Copiar cita'],
  );

  // Keyboard navigation: ArrowDown, ArrowUp, End, Home, Enter.
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.shareAction), 'link');
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.shareAction), 'quote');
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.shareAction), 'link');
  await page.keyboard.press('End');
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.shareAction), 'quote');

  // Escape closes ONLY the menu (top thing), keeps the open card underneath, and returns focus to anchor.
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden' });
  assert.equal(await page.locator('#test-share-anchor').getAttribute('aria-expanded'), 'false');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'test-share-anchor');
  assert.equal(await page.evaluate(() => window.BE.selTexto(window.BE.E.sel)), 'lugar:filipos', 'Escape cleared the card underneath');

  // Tab leaves the menu and goes on from the button that opened it.
  await page.locator('#test-share-anchor').click();
  await menu.waitFor({ state: 'visible' });
  await page.keyboard.press('Tab');
  await menu.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => {
    const a = document.activeElement;
    return a !== document.body && !!(document.getElementById('test-share-anchor').compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING);
  }), true, 'Tab lost its place');

  // All 4 lines and activating an item.
  await page.evaluate(() => {
    const btn = document.getElementById('test-share-anchor');
    window.BE.shareMenu(btn, {
      link: () => window.__ran.push('link'),
      quote: () => window.__ran.push('quote'),
      print: () => window.__ran.push('print'),
      present: () => window.__ran.push('present'),
    });
  });
  await menu.waitFor({ state: 'visible' });
  assert.deepEqual(
    await menu.locator('[role="menuitem"]').allTextContents(),
    ['Copiar enlace', 'Copiar cita', 'Imprimir una hoja', 'Presentar'],
  );
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await menu.waitFor({ state: 'hidden' });
  assert.deepEqual(await page.evaluate(() => window.__ran), ['print']);

  // Phone touch target >= 44 px.
  const ctxP = await newContext(PHONE);
  const pageP = await newPage(ctxP);
  await pageP.goto(`${base}index.html#sel=lugar:filipos&t=50.5`);
  await started(pageP);
  await pageP.locator('#estudio-boton').tap();
  await pageP.locator('#estudio-menu [data-menu="compartir"]').tap();
  const itemBox = await pageP.locator('#be-share-menu [role="menuitem"]').first().boundingBox();
  assert.ok(itemBox && itemBox.height >= 44, `touch menuitem too short: ${itemBox?.height}`);
});

test('point 6: Estudio -> Compartir -> Estudio does not stack menus and restores aria-controls', async () => {
  const ctx = await newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await newPage(ctx);
  await page.goto(`${base}index.html#sel=lugar:filipos&t=50.5`);
  await started(page);
  await page.locator('#estudio-boton').click();
  await page.locator('#estudio-menu [data-menu="compartir"]').click();
  await page.locator('#be-share-menu').waitFor({ state: 'visible' });
  await page.locator('#estudio-boton').click();
  assert.equal(await page.locator('#be-share-menu').isVisible(), false, 'point 6 stacked share menu on top of Estudio');
  assert.equal(await page.locator('#estudio-menu').isVisible(), true, 'point 6 did not open Estudio');
  assert.equal(await page.locator('#estudio-boton').getAttribute('aria-controls'), 'estudio-menu');
  assert.equal(await page.locator('#estudio-boton').getAttribute('aria-expanded'), 'true');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#estudio-menu').isVisible(), false, 'point 6 Escape left Estudio open');
  assert.equal(await page.locator('#estudio-boton').getAttribute('aria-expanded'), 'false');
});

test('point 7: offline jw.org notice is visible above reading panel on phone', async () => {
  const ctx = await newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await newPage(ctx);
  await page.goto(`${base}index.html#leer=hch-20`);
  await started(page);
  await page.locator('#vista-lectura').waitFor({ state: 'visible' });
  await ctx.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  const jwBtn = page.locator('#vista-lectura a[href*="jw.org"]').first();
  await jwBtn.waitFor({ state: 'visible' });
  await jwBtn.click();
  const notice = page.locator('#be-shell-notice');
  await notice.waitFor({ state: 'visible' });
  const onTop = await page.evaluate(() => {
    const el = document.getElementById('be-shell-notice');
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!hit && (hit === el || el.contains(hit));
  });
  assert.equal(onTop, true, 'point 7 offline jw.org notice is covered by the reading panel');
});

test('point h: shell notice stays clear of timeline controls on phone', async () => {
  const ctx = await newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await newPage(ctx);
  await page.goto(`${base}index.html#leer=hch-20`);
  await started(page);
  await page.locator('#vista-lectura').waitFor({ state: 'visible' });
  await ctx.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.locator('#vista-lectura a[href*="jw.org"]').first().click();
  await page.locator('#be-shell-notice').waitFor({ state: 'visible' });
  const overlapsTimeline = await page.evaluate(() => {
    const r = document.getElementById('be-shell-notice').getBoundingClientRect();
    const tl = document.getElementById('linea').getBoundingClientRect();
    return r.bottom > tl.top + 1 && r.top < tl.bottom - 1;
  });
  assert.equal(overlapsTimeline, false, 'point h shell notice covers timeline controls on phone');
});

test('point 9: Copiar enlace copies while Compartir… uses native share only when available', async () => {
  const ctx = await newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => {
    window.__shared = [];
    window.__copied = [];
    navigator.share = async (data) => { window.__shared.push(data); };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (txt) => { window.__copied.push(txt); } },
    });
  });
  const page = await newPage(ctx);
  await page.goto(`${base}index.html#sel=lugar:filipos&t=50.5`);
  await started(page);
  await page.locator('#estudio-boton').click();
  await page.locator('#estudio-menu [data-menu="compartir"]').click();
  assert.deepEqual(
    await page.locator('#be-share-menu [role="menuitem"]').allTextContents(),
    ['Copiar enlace', 'Compartir…'],
  );
  await page.locator('#be-share-menu [data-share-action="link"]').click();
  await page.waitForFunction(() => window.__copied.length === 1);
  assert.equal(await page.evaluate(() => window.__shared.length), 0, 'point 9 Copiar enlace invoked navigator.share');
  await page.locator('#estudio-boton').click();
  await page.locator('#estudio-menu [data-menu="compartir"]').click();
  await page.locator('#be-share-menu [data-share-action="share"]').click();
  await page.waitForFunction(() => window.__shared.length === 1);
});

test('all pages have og:image (our own social.png), og:url, description, and canonical', () => {
  assert.ok(fs.existsSync(path.join(SITE, 'social.png')), 'site/social.png missing');
  for (const f of ['index.html', 'acerca.html', 'calendario.html', '404.html']) {
    const html = fs.readFileSync(path.join(SITE, f), 'utf8');
    assert.match(html, /<meta[^>]+name="description"/, `${f} missing description`);
    assert.match(html, /<meta[^>]+property="og:image"[^>]+https:\/\/biblical-atlas\.geiser\.cloud\/social\.png/, `${f} missing og:image`);
    assert.match(html, /<meta[^>]+property="og:url"/, `${f} missing og:url`);
    assert.doesNotMatch(html, /og:image[^>]+jw\.org/i, `${f} must not use jw.org og:image`);
    if (f !== '404.html') {
      assert.match(html, /<link[^>]+rel="canonical"[^>]+https:\/\/biblical-atlas\.geiser\.cloud\//, `${f} missing canonical`);
    }
  }
});

// ---------------------------------------------------------------------------
// 7, 8, 9, 11, 12. Independence notice, referrals/ShinyProxy removal, robots/sitemap, acerca date, #fecha
// ---------------------------------------------------------------------------
test('independence notice, referral/ShinyProxy removal, robots.txt, sitemap.xml, and #fecha aria-live', () => {
  const notice = /Proyecto independiente, sin relación con jw\.org/;
  for (const p of [path.join(SITE, 'index.html'), path.join(SITE, 'calendario.html'), path.join(ROOT, 'README.md')]) {
    assert.match(fs.readFileSync(p, 'utf8'), notice, `${p} missing independence notice`);
  }

  assert.ok(!fs.existsSync(path.join(ROOT, 'docs/tools.md')), 'docs/tools.md must be removed');
  assert.ok(!fs.existsSync(path.join(ROOT, 'ShinyProxy')), 'ShinyProxy/ must be removed');
  for (const p of [path.join(SITE, 'acerca.html'), path.join(ROOT, 'README.md'), path.join(ROOT, 'zensical.toml'), path.join(ROOT, 'docs/index.md')]) {
    const txt = fs.readFileSync(p, 'utf8');
    assert.doesNotMatch(txt, /hostinger|railway\.com|buymeacoffee|sponsors\/geiserx|geiserx\.github\.io\/referrals|Herramientas y descuentos|tools\.md/i, `${p} still has referral/tools text`);
  }

  const robots = fs.readFileSync(path.join(SITE, 'robots.txt'), 'utf8');
  assert.match(robots, /Sitemap:\s*https:\/\/biblical-atlas\.geiser\.cloud\/sitemap\.xml/);
  assert.match(robots, /Sitemap:\s*https:\/\/biblical-atlas\.geiser\.cloud\/docs\/sitemap\.xml/);

  const sitemap = fs.readFileSync(path.join(SITE, 'sitemap.xml'), 'utf8');
  for (const u of ['https://biblical-atlas.geiser.cloud/', 'https://biblical-atlas.geiser.cloud/acerca.html', 'https://biblical-atlas.geiser.cloud/calendario.html']) {
    assert.ok(sitemap.includes(`<loc>${u}</loc>`), `sitemap.xml missing ${u}`);
  }

  // #fecha must not have aria-live.
  const indexHtml = fs.readFileSync(path.join(SITE, 'index.html'), 'utf8');
  const fechaTag = indexHtml.match(/<div[^>]+id="fecha"[^>]*>/)?.[0] || '';
  assert.ok(fechaTag, '#fecha not found');
  assert.doesNotMatch(fechaTag, /aria-live/, '#fecha must not have aria-live');
});

test('«Acerca de» says what a record without a mark means (I-16)', () => {
  const about = fs.readFileSync(path.join(SITE, 'acerca.html'), 'utf8');
  assert.match(about, /Un dato sin marca está comprobado con sus fuentes, salvo unas pocas relaciones; el que aún no hemos comprobado lleva la marca «<a href="https:\/\/biblical-atlas\.geiser\.cloud\/docs\/investigacion\/registro\/pendientes\/" target="_blank" rel="noopener">Pendiente de verificar<\/a>»\./);
  // The page the mark opens is in the registry build.py writes.
  assert.ok(fs.existsSync(path.join(ROOT, 'docs/investigacion/registro/pendientes.md')));
});

test('every name in the list of what is still to be verified opens the card with the mark, and the last section says which cards have none', async () => {
  const [marked, bare] = fs.readFileSync(path.join(ROOT, 'docs/investigacion/registro/pendientes.md'), 'utf8').split('## Relaciones y candidatos sin la marca')
    .map((t) => [...t.matchAll(/^\| .*?\[\*\*.+?\*\*\]\(https:\/\/biblical-atlas\.geiser\.cloud\/#sel=([^)]+)\)/gm)].map((m) => m[1]));
  assert.ok(marked.length > 0 && bare.length > 0);
  const ctx = await newContext(), page = await newPage(ctx);
  await page.goto(`${base}index.html#t=50.3000`);
  await started(page);
  const wrong = await page.evaluate(([marked, bare]) => {
    const card = (sel) => { const k = sel.indexOf(':'), type = BE.tipos.get(sel.slice(0, k)), id = sel.slice(k + 1); return type.existe(id) ? type.ficha(id) : null; };
    const hasMark = (sel) => /estado--pendiente/.test(card(sel) || '');
    return { noMark: marked.filter((sel) => !hasMark(sel)), noCard: bare.filter((sel) => !card(sel)), marked: bare.filter((sel) => sel.startsWith('persona:') && hasMark(sel) && !marked.includes(sel)) };
  }, [marked, bare]);
  assert.deepEqual(wrong, { noMark: [], noCard: [], marked: [] });
  await ctx.close();
});

test('404.html works at any depth: every address in it is absolute', () => {
  const html = fs.readFileSync(path.join(SITE, '404.html'), 'utf8');
  const relative = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]).filter((u) => !/^(\/|https:)/.test(u));
  assert.deepEqual(relative, []);
});

// ---------------------------------------------------------------------------
// 10 & 11. Security (CSP, referrer, no inline scripts, console clean on all pages, videos https, acerca date)
// ---------------------------------------------------------------------------
test('referrer policy, strict meta CSP (no unsafe-inline scripts), no inline script but the one its hash allows, clean console on every page, and acerca date', async () => {
  for (const f of ['index.html', 'acerca.html', 'calendario.html', '404.html']) {
    const html = fs.readFileSync(path.join(SITE, f), 'utf8');
    assert.match(html, /<meta[^>]+name="referrer"/, `${f} missing referrer policy`);
    const csp = html.match(/<meta[^>]+http-equiv="Content-Security-Policy"[^>]+content="([^"]+)"/)?.[1];
    assert.ok(csp, `${f} missing meta CSP`);
    const scriptSrc = csp.match(/script-src\s+([^;]+)/)?.[1] || '';
    assert.doesNotMatch(scriptSrc, /unsafe-inline/, `${f} script-src must not allow unsafe-inline`);
    assert.doesNotMatch(csp, /unpkg\.com/, `${f} CSP must not allow unpkg.com`);
    // No inline <script> but the one scripts/publish.py writes in index.html, which its policy names by its hash.
    const inline = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter((m) => !/\bsrc=/i.test(m[1]));
    const hashes = inline.map((m) => `'sha256-${crypto.createHash('sha256').update(m[2]).digest('base64')}'`);
    assert.ok(inline.length <= (f === 'index.html' ? 1 : 0), `${f} has an inline <script> without src`);
    assert.deepEqual(scriptSrc.match(/'sha\d+-[^']+'/g) || [], hashes, `${f}: the policy allows exactly the inline script of the page`);
  }

  // Validate all videos*.json URLs are https://
  for (const vf of ['videos.json', 'videos-personas.json', 'videos-pasajes.json']) {
    const data = JSON.parse(fs.readFileSync(path.join(SITE, vf), 'utf8'));
    const bad = [];
    const walk = (x) => {
      if (Array.isArray(x)) x.forEach(walk);
      else if (x && typeof x === 'object') {
        if ('url' in x && !String(x.url).startsWith('https://')) bad.push(x.url);
        Object.values(x).forEach(walk);
      }
    };
    walk(data);
    assert.deepEqual(bad, [], `${vf} has non-https URLs: ${bad.slice(0, 5).join(', ')}`);
  }

  // Check every page over HTTP for zero console/CSP errors.
  const ctx = await newContext();
  for (const rel of ['index.html', 'acerca.html', 'calendario.html', '404.html']) {
    const page = await newPage(ctx);
    await page.goto(base + rel);
    if (rel === 'index.html') await started(page);
    else if (rel === 'calendario.html') await page.locator('#los-meses').waitFor();
    else if (rel === 'acerca.html') await page.locator('#acerca-version').waitFor();
    await page.waitForTimeout(300);
    assert.deepEqual(page.errors, [], `${rel} had console errors: ${page.errors.join('\n')}`);
    if (rel === 'acerca.html') {
      const ver = (await page.locator('#acerca-version').textContent()).trim();
      assert.match(ver, /^Datos del \d{1,2} [a-z]{3,4}\. \d{4}$/, `acerca.html version/date missing: ${ver}`);
    }
    await page.close();
  }
});

test('BE.t supports stable keys with Spanish default alongside old calls, and every i18n/en.js key appears in site/js', async () => {
  // Dead-key check matching language.test.mjs
  const ctxVm = { window: {} };
  vm.createContext(ctxVm);
  vm.runInContext(fs.readFileSync(path.join(SITE, 'i18n/en.js'), 'utf8'), ctxVm);
  const keys = Object.keys(ctxVm.window.BE_I18N.en);
  const code = [];
  const walk = (d) => {
    for (const f of fs.readdirSync(d)) {
      const p = path.join(d, f);
      if (fs.statSync(p).isDirectory()) walk(p);
      else if (f.endsWith('.js')) code.push(fs.readFileSync(p, 'utf8'));
    }
  };
  walk(path.join(SITE, 'js'));
  const all = code.join('\n');
  const dead = keys.filter((k) => !all.includes(`'${k}'`));
  assert.deepEqual(dead, [], `dead keys in site/i18n/en.js: ${dead.join(', ')}`);

  // Runtime check in Spanish and English
  const ctxEs = await newContext();
  const pEs = await newPage(ctxEs);
  await pEs.goto(`${base}index.html#t=50.3000`);
  await started(pEs);
  const resEs = await pEs.evaluate(() => ({
    oldCall: BE.t('Suceso'),
    oldVars: BE.t('Leer {cita} en jw.org', { cita: 'Hch 16:1' }),
    newKey: BE.t('shell.shareView', 'Compartir esta vista'),
    newKeyVars: BE.t('shell.example', 'Hola {n}', { n: 3 }),
  }));
  assert.deepEqual(resEs, {
    oldCall: 'Suceso',
    oldVars: 'Leer Hch 16:1 en jw.org',
    newKey: 'Compartir esta vista',
    newKeyVars: 'Hola 3',
  });

  const ctxEn = await newContext();
  const pEn = await newPage(ctxEn);
  await pEn.goto(`${base}index.html?lang=en#t=50.3000`);
  await started(pEn);
  const resEn = await pEn.evaluate(() => ({
    oldCall: BE.t('Suceso'),
    newKey: BE.t('shell.shareView', 'Compartir esta vista'),
    fallbackKey: BE.t('shell.untranslatedKey', 'Texto en español'),
  }));
  assert.deepEqual(resEn, {
    oldCall: 'Event',
    newKey: 'Share',
    fallbackKey: 'Texto en español',
  });
});
