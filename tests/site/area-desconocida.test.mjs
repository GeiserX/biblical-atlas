// Places whose site nobody knows (docs/decisiones.md «Un lugar desconocido no es una zona»), in a real headless browser.
//
//  - Nothing open: the map draws no «?», no zone, no fan and no hatching, at any date.
//  - A place selected shows a hollow «?» at every candidate; opened from an event or a journey, only at the one its
//    source prefers; with no candidate, none, and the card says that the site is unknown.
//  - A place with one proposed point that is not sure (Ziclag) is an ordinary small marker, hollow and dashed: no «?», no
//    halo and no fade. Its card says «ubicación incierta» and the leg of a journey that reaches it is dashed.
//  - A region the source does place (the desert of Judah) keeps its name and is no «?».
//  - A journey that comes from or goes to nowhere known (`place: null` with `unknown_area`: the astrologers, Balaam)
//    fades out next to its last known stop, toward the direction or the zone a publication gives; with neither, it
//    just ends. The stop keeps its card, with each guess and whose it is.
//  - Stop links, reading mode and framing work as for any other stop.
//
// Run from the repository root, one browser at a time:
//   node --test --test-concurrency=1 tests/site/area-desconocida.test.mjs
// Needs BE_DATA_FILE or python3 with requirements.txt, network access for MapLibre
// (unpkg.com) and playwright-core with a Chromium: either importable, or PLAYWRIGHT_MODULE_DIR=<a node_modules directory
// that holds it>. CHROME_PATH picks another Chromium binary. BE_ROOT=<a checkout> tests that checkout's site instead of
// this one.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import { fixtureData } from './fixture-data.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.env.BE_ROOT ? path.resolve(process.env.BE_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DESKTOP = { viewport: { width: 1440, height: 900 } };
const ASTRO = 'los-astrologos-de-oriente';

async function loadChromium() {
  for (const name of ['playwright-core', 'playwright']) {
    try { return (await import(name)).chromium; } catch { /* next */ }
    if (process.env.PLAYWRIGHT_MODULE_DIR) {
      try { return createRequire(path.join(path.resolve(process.env.PLAYWRIGHT_MODULE_DIR), 'index.js'))(name).chromium; } catch { /* next */ }
    }
  }
  throw new Error('playwright-core not found: install it or set PLAYWRIGHT_MODULE_DIR to a node_modules directory that holds it');
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.pbf': 'application/x-protobuf', '.webp': 'image/webp', '.jpg': 'image/jpeg' };
/** Serves the site with the built data; under /<variant>/ the same site runs with that variant's data. */
const variants = {};
function serve(siteDir, dataDir) {
  const server = http.createServer((req, res) => {
    let url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const name = url.split('/')[1];
    const v = variants[name];
    if (v) url = url.slice(name.length + 1);
    const rel = url === '/' ? 'index.html' : url.slice(1);
    const data = v?.data || dataDir;
    const file = /^data(\.[a-z]+)?\.json$|^data\.js$/.test(rel) ? path.join(data, rel) : path.join(siteDir, rel);
    if (!file.startsWith(siteDir) && !file.startsWith(dataDir)) { res.writeHead(403).end(); return; }
    fs.readFile(file, (err, body) => {
      if (err) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(body);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}
/** A copy of the built data, changed by `change`, served under /<name>/. */
function variant(name, change) {
  const D = JSON.parse(fs.readFileSync(path.join(tmp, 'data.json'), 'utf8'));
  change(D);
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'data.json'), JSON.stringify(D));
  fs.writeFileSync(path.join(dir, 'data.js'), `window.BIBLICAL_ATLAS_DATA = ${JSON.stringify(D)};\n`);
  // The site opens with data.core.json (site/js/data-chunks.js): the changed data whole as the core, and nothing to add.
  fs.writeFileSync(path.join(dir, 'data.core.json'), JSON.stringify(D));
  fs.writeFileSync(path.join(dir, 'data.detail.json'), '{}');
  variants[name] = { data: dir };
}

let browser, server, origin, tmp, page;
const errors = [];
/** A page with the data and the map loaded. Tiles from other hosts are not needed; MapLibre from unpkg is. */
async function open({ prefix = '', hash = 't=0.5&linea=normal', reducedMotion = 'no-preference' } = {}) {
  const context = await browser.newContext({ deviceScaleFactor: 1, reducedMotion, ...DESKTOP });
  const p = await context.newPage();
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await p.route((url) => !url.href.startsWith(origin) && !url.hostname.endsWith('unpkg.com'), (route) => route.abort());
  await p.goto(`${origin}${prefix}/index.html#${hash}`);
  await p.waitForFunction(() => window.__be?.map?.loaded?.() && window.__be.map.getSource('be-rastro'), null, { timeout: 30000 });
  return p;
}
before(async () => {
  tmp = fixtureData(ROOT);
  variant('sin-candidatos', (D) => { delete D.lugares.mahanaim.candidatos; });
  // The same data with every guess's sources in reverse order: «según …» must not change, because it comes from
  // according_to and not from the order of the list.
  variant('fuentes-al-reves', (D) => { for (const v of D.viajes) for (const p of v.paradas) for (const g of p.unknown_area?.guesses || []) g.sources.reverse(); });
  server = await serve(path.join(ROOT, 'site'), tmp);
  origin = `http://127.0.0.1:${server.address().port}`;
  const chromium = await loadChromium();
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  page = await open();
});
after(async () => {
  await browser?.close();
  server?.close();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

/** Stops of a journey as the timeline places them: { key, nombre, area, a, b }. */
function paradas(p, id) {
  return p.evaluate((id) => {
    const { BE } = window.__be;
    return BE.paradasDe(BE.D.viajes.find((v) => v.id === id)).map((s) => ({ key: s.key, nombre: s.lugar.nombre, area: !!s.lugar.area, a: s.a, b: s.b, lugar: s.lugar.id }));
  }, id);
}
/** Selects, puts the cursor, waits for the map and reads the «?» marks and the fading ends of journeys. */
function mapaEn(p, t, sel = null) {
  return p.evaluate(async ({ t, sel }) => {
    const { BE, map, setT, seleccionar } = window.__be;
    seleccionar(sel ? BE.parseSel(sel) : null, { mover: false, encuadrar: false });
    setT(t);
    // Frames, not milliseconds: on a busy machine one takes longer than any fixed wait.
    for (let k = 0; k < 4; k++) await new Promise((r) => requestAnimationFrame(r));
    const texto = (el) => el.textContent.replace(/\s+/g, ' ').trim();
    return {
      cand: [...document.querySelectorAll('.cand')].map((el) => ({ texto: texto(el), preferido: el.classList.contains('cand--preferido') })),
      fundidos: [...document.querySelectorAll('.viaje-fundido')].map((el) => ({ parada: el.dataset.parada, giro: Math.round(parseFloat(el.style.getPropertyValue('--giro'))) })),
      capas: map.getStyle().layers.map((l) => l.id).filter((id) => /^be-(zonas|cand|areas)/.test(id)),
      viejas: document.querySelectorAll('.area-desc, .area-chip, .rotulo-zona, .marca-lugar.difuso').length,
      ficha: texto(document.querySelector('#panel-cuerpo')),
    };
  }, { t, sel });
}

test('nothing open: no «?», no zone and no fan on the map, in any of five eras', async () => {
  for (const t of [-1900, -1149.5, -999.5, 30.5, 50.5]) {
    const r = await mapaEn(page, t);
    assert.deepEqual([r.cand, r.capas, r.viejas], [[], [], 0], `year ${t}`);
  }
  // A journey of Jesus in colour, through places nobody can point at: drawn by its date, not opened.
  await page.evaluate(() => window.__be.map.jumpTo({ center: [35.3, 32], zoom: 7 }));
  assert.deepEqual((await mapaEn(page, 33)).cand, [], 'year 33');
  const viaje = await page.evaluate(async () => {
    const { BE, map } = window.__be;
    const fs = (await Promise.all(['be-rastro', 'be-hecho', 'be-falta'].map((id) => map.getSource(id).getData()))).flatMap((d) => d.features);
    const enColor = new Set(fs.filter((f) => f.properties.estado !== 'pasado').map((f) => f.properties.viaje));
    return BE.D.viajes.find((v) => enColor.has(v.id) && v.paradas.some((p) => BE.sinSitio(BE.L[p.lugar]) && BE.puntoLugar(BE.L[p.lugar])))?.id;
  });
  assert.ok(viaje, 'no journey drawn in colour in 33 stops at an unknown place: the check above proves nothing');
  assert.ok((await mapaEn(page, 33, `viaje:${viaje}`)).cand.length > 0, `${viaje} opened shows its «?»`);
});

test('a selected unknown place shows a hollow «?» at each candidate; opened from an event, only at the preferred one', async () => {
  const s = await mapaEn(page, -1919, 'lugar:sodoma');
  assert.deepEqual(s.cand.map((c) => c.preferido).sort(), [false, true], JSON.stringify(s.cand));
  assert.match(s.cand.find((c) => c.preferido).texto, /^\? ?Sodoma$/);
  const evento = await page.evaluate(() => window.__be.BE.D.eventos.find((e) => (e.lugares || []).includes('sodoma')).id);
  const e = await mapaEn(page, -1919, `evento:${evento}`);
  const deSodoma = e.cand.filter((c) => /Sodoma/.test(c.texto));
  assert.deepEqual(deSodoma.map((c) => c.preferido), [true], JSON.stringify(e.cand));
  assert.ok(e.cand.every((c) => c.preferido), 'the other candidates wait for the place itself');
  // The mark is hollow: never drawn like a sure point.
  await mapaEn(page, -1919, 'lugar:sodoma');
  const estilo = await page.evaluate(() => {
    const punto = getComputedStyle(document.querySelector('.cand--preferido .cand-punto'));
    return { texto: document.querySelector('.cand-punto').textContent, borde: punto.borderStyle, ancho: parseFloat(punto.width) };
  });
  assert.equal(estilo.texto, '?');
  assert.ok(estilo.ancho <= 20, `small: ${JSON.stringify(estilo)}`);
});

test('a place with no candidate draws nothing and its card says that the site is unknown', async () => {
  const r = await mapaEn(page, -3900, 'lugar:nod');
  assert.deepEqual(r.cand, []);
  assert.match(r.ficha, /No sabemos dónde estaba/);
});

test('a place with one proposed point that is not sure is drawn, small, hollow and dashed, and says so', async () => {
  const ids = await page.evaluate(() => Object.values(window.__be.BE.L).filter((l) => l.precision === 'incierto' && l.lat != null).map((l) => l.id));
  assert.ok(ids.length > 200 && ['ecron', 'guilgal', 'ziclag', 'ramot-galaad', 'ezion-gueber'].every((id) => ids.includes(id)), `${ids.length} places`);
  assert.deepEqual(await page.evaluate((ids) => ids.filter((id) => window.__be.BE.sinSitio(window.__be.BE.L[id])), ids), [], 'none of them is an unknown place');
  await page.evaluate(() => window.__be.map.jumpTo({ center: [34.95, 31.45], zoom: 9 }));
  const suelto = await mapaEn(page, -1078.5);
  assert.deepEqual(suelto.cand.filter((c) => /Ziclag/.test(c.texto)), []);
  const r = await page.evaluate(() => {
    const el = document.querySelector('.marca-lugar[data-sel="lugar:ziclag"]'), p = el && getComputedStyle(el.querySelector('.punto'));
    return el && { visible: el.checkVisibility(), nombre: el.getAttribute('aria-label'), ancho: parseFloat(p.width), borde: p.borderStyle, sombra: p.boxShadow, leyenda: document.querySelector('#leyenda').textContent };
  });
  assert.ok(r?.visible, 'Ziclag is on the map with nothing open');
  assert.deepEqual([r.nombre, r.borde, r.sombra], ['Ziclag, ubicación incierta: abrir ficha', 'dashed', 'none']);
  assert.ok(r.ancho <= 10, `small: ${r.ancho} px`);
  assert.match(r.leyenda, /Punto aproximado: ubicación incierta/);
  // A journey that stops there: the leg is dashed, ends at the point and does not fade.
  const v = await page.evaluate(() => { const { BE } = window.__be; const v = BE.D.viajes.find((v) => v.paradas.some((p) => p.lugar === 'ziclag') && BE.paradasDe(v).length > 1); return { id: v.id, t: BE.paradasDe(v)[0].a }; });
  const en = await mapaEn(page, v.t, `viaje:${v.id}`);
  const tramo = await page.evaluate(async () => {
    const { BE, map } = window.__be, l = BE.L.ziclag;
    const fs = (await Promise.all(['be-rastro', 'be-hecho', 'be-falta'].map((id) => map.getSource(id).getData()))).flatMap((d) => d.features);
    return fs.filter((f) => f.geometry.coordinates.some(([x, y]) => Math.abs(x - l.lon) < 1e-6 && Math.abs(y - l.lat) < 1e-6)).map((f) => f.properties.incierto);
  });
  assert.ok(tramo.length && tramo.every(Boolean), `${v.id}: ${JSON.stringify(tramo)}`);
  assert.deepEqual([en.fundidos, en.cand.filter((c) => /Ziclag/.test(c.texto))], [[], []]);
  assert.match((await mapaEn(page, -1078.5, 'lugar:ziclag')).ficha, /ubicación incierta/);
});

test('a region the source does place keeps its name: the desert of Judah is no «?»', async () => {
  const r = await mapaEn(page, 29.5, 'lugar:desierto-de-juda');
  assert.deepEqual(r.cand.filter((c) => /Desierto/.test(c.texto)), []);
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('.marca-region')].some((el) => /Desierto de Judá/i.test(el.textContent))), true);
});

test('a journey from or to nowhere known fades out next to its last known stop, and nobody is placed there', async () => {
  const ps = await paradas(page, ASTRO);
  assert.deepEqual(ps.map((s) => [s.key, s.nombre, s.area]), [[`${ASTRO}/0`, 'Oriente', true], [`${ASTRO}/1`, 'Jerusalén', false],
    [`${ASTRO}/2`, 'Belén', false], [`${ASTRO}/3`, 'su país', true]]);
  assert.equal(await page.evaluate(({ ASTRO, t }) => window.__be.BE.donde(`grupo:${ASTRO}`, t)?.pos ?? null, { ASTRO, t: (ps[0].a + ps[0].b) / 2 }), null);
  const r = await mapaEn(page, ps[1].a, `viaje:${ASTRO}`);
  const de = Object.fromEntries(r.fundidos.map((f) => [f.parada, f.giro]));
  assert.equal(de[`${ASTRO}/0`], 0, 'the source says the east, and the fade goes east');
  assert.ok(Math.abs(de[`${ASTRO}/3`]) < 20, `toward Babylon, the guessed zone: ${JSON.stringify(de)}`);
  assert.deepEqual(r.cand, []);
  const balaam = await mapaEn(page, -1472.5, 'viaje:viaje-de-balaam');
  assert.ok(balaam.fundidos.some((f) => f.parada === 'viaje-de-balaam/7'), JSON.stringify(balaam.fundidos));
  assert.deepEqual((await mapaEn(page, ps[1].a)).fundidos.filter((f) => f.parada.startsWith('viaje-de-balaam')), [], 'gone with its journey');
});

test('with no direction and no guess the line just ends: a fade would point somewhere nobody says', async () => {
  const p = await open({ prefix: '/sin-candidatos', hash: 't=0.5&linea=normal' });
  const ps = await paradas(p, 'abner-en-gabaon');
  assert.equal(ps[0].lugar, 'mahanaim');
  const r = await mapaEn(p, ps[1].a, 'viaje:abner-en-gabaon');
  assert.deepEqual([r.fundidos, r.cand.filter((c) => /Mahanaim/.test(c.texto))], [[], []]);
  await p.context().close();
});

test('the stop card gives each guess with whose it is, whatever the order of its sources, and leads to no place card', async () => {
  const leer = (p) => p.evaluate(async (ASTRO) => {
    const { BE, seleccionar } = window.__be;
    seleccionar(BE.parseSel(`parada:${ASTRO}/0`), { mover: false, encuadrar: false });
    await new Promise((r) => setTimeout(r, 300));
    const panel = document.querySelector('#panel-cuerpo');
    return { titulo: panel.querySelector('.be-card__title')?.textContent.trim(), cuerpo: panel.textContent.replace(/\s+/g, ' '),
      lugarEnTitulo: !!panel.querySelector('.be-card__title [data-sel^="lugar:"]'), vecina: !!panel.querySelector(`[data-sel="parada:${ASTRO}/1"]`) };
  }, ASTRO);
  const reves = await open({ prefix: '/fuentes-al-reves' });
  for (const p of [page, reves]) {
    const r = await leer(p);
    assert.deepEqual([r.titulo, r.lugarEnTitulo, r.vecina], ['Oriente', false, true]);
    assert.match(r.cuerpo, /La fuente no dice dónde\. Solo da el rumbo: el este\./);
    assert.match(r.cuerpo, /Zona probable: región de Babilonia, según Perspicacia «Estrella»\./);
    assert.match(r.cuerpo, /Otra zona posible: Partia, según «El hombre en busca de Dios»\./);
  }
  await reves.context().close();
});

test('the card beside an unknown area leads to it and to the next known stop (F-017)', async () => {
  const r = await page.evaluate((ASTRO) => {
    const { BE } = window.__be;
    const en = (key) => {
      const div = document.createElement('div');
      div.innerHTML = BE.tipo('parada').ficha(key);
      return [...div.querySelectorAll('button[data-sel^="parada:"]')].map((b) => `${b.dataset.sel.split('/')[1]} ${b.querySelector('.be-row__title')?.textContent.trim()}`);
    };
    return { area: en(`${ASTRO}/0`), primera: en(`${ASTRO}/1`) };
  }, ASTRO);
  assert.deepEqual(r.area, ['1 Siguiente: Jerusalén']);
  assert.equal(r.primera[0], '0 Anterior: Oriente', `${r.primera}`);
  assert.match(r.primera[1] || '', /^2 Siguiente: /);
});

test('reading mode steps onto the unknown origin and the map does not move', async () => {
  const p = await open({ hash: 't=0.5&linea=normal&leer=mt-2' });
  await p.waitForSelector('#vista-lectura .pasaje-boton');
  const r = await p.evaluate(async () => {
    const { BE, map } = window.__be;
    const i = BE.lectura.pasajes(BE.pasajeDeId('mt-2').libro, 2).findIndex((x) => x.sel === 'parada:los-astrologos-de-oriente/0');
    map.jumpTo({ center: [35.6, 31.9], zoom: 8.2 });
    await new Promise((r) => setTimeout(r, 200));
    document.querySelector(`#vista-lectura [data-lectura-pasaje="${i}"]`).click();
    await new Promise((r) => setTimeout(r, 1200));
    const c = map.getCenter();
    return { i, sel: `${BE.E.sel?.tipo}:${BE.E.sel?.id}`, camara: [+c.lng.toFixed(3), +c.lat.toFixed(3), +map.getZoom().toFixed(2)] };
  });
  assert.deepEqual(r, { i: 0, sel: 'parada:los-astrologos-de-oriente/0', camara: [35.6, 31.9, 8.2] });
  await p.context().close();
});

test('framing a journey with an unknown end keeps its real stops apart, at 1440 and 430', async () => {
  const comprobar = async (p) => {
    const r = await p.evaluate(async (ASTRO) => {
      const { BE, map, seleccionar } = window.__be;
      seleccionar(null, { mover: false, encuadrar: false });
      map.jumpTo({ center: [12, 42], zoom: 4 });
      seleccionar(BE.parseSel(`viaje:${ASTRO}`));
      await new Promise((res) => setTimeout(res, 2500));
      const [a, b] = ['jerusalen', 'belen'].map((id) => [BE.L[id].lon, BE.L[id].lat]), q = [a, b].map((x) => map.project(x));
      return { dentro: map.getBounds().contains(a) && map.getBounds().contains(b), px: Math.round(Math.hypot(q[0].x - q[1].x, q[0].y - q[1].y)), t: BE.E.t };
    }, ASTRO);
    assert.ok(r.dentro && r.px >= 40, JSON.stringify(r));
    assert.ok(r.t >= 0 && r.t <= 2, `the cursor stays inside the journey's date: ${JSON.stringify(r)}`);
  };
  await comprobar(page);
  const ctx = await browser.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const tel = await ctx.newPage();
  await tel.route((url) => !url.href.startsWith(origin) && !url.hostname.endsWith('unpkg.com'), (route) => route.abort());
  await tel.goto(`${origin}/index.html#t=0.5`);
  await tel.waitForFunction(() => window.__be?.map?.loaded?.() && window.__be.map.getSource('be-rastro'), null, { timeout: 30000 });
  await comprobar(tel);
  await ctx.close();
});

test('old stop links still open the same stops: parada 1 is Jerusalén, numbered among the real stops', async () => {
  const r = await page.evaluate(async (ASTRO) => {
    const { BE, seleccionar } = window.__be;
    seleccionar(BE.parseSel(`parada:${ASTRO}/1`), { mover: false, encuadrar: false });
    await new Promise((res) => setTimeout(res, 300));
    const panel = document.querySelector('#panel-cuerpo');
    const uno = { titulo: panel.querySelector('.be-card__title')?.textContent.trim(), cuerpo: panel.textContent.replace(/\s+/g, ' ') };
    seleccionar(BE.parseSel(`viaje:${ASTRO}`), { mover: false, encuadrar: false });
    await new Promise((res) => setTimeout(res, 300));
    const filas = [...document.querySelectorAll('#panel-cuerpo ol.paradas li')].map((li) => li.textContent.replace(/\s+/g, ' ').trim().split('Mt ')[0]);
    return { uno, filas, doce: BE.existe('parada', 'los-12000-contra-jabes-galaad/1') && BE.nombreSel(BE.parseSel('parada:los-12000-contra-jabes-galaad/1')) };
  }, ASTRO);
  assert.equal(r.uno.titulo, 'Jerusalén');
  assert.match(r.uno.cuerpo, /Parada 1 de 2/);
  assert.deepEqual(r.filas, ['Origen: Oriente', '1. Jerusalén', '2. Belén', 'Destino: su país']);
  assert.match(String(r.doce), /^Jabés-Galaad/);
});

test('Balaam\'s lane carries the area stop as a mark of his journey, and nothing failed on the page', async () => {
  const r = await page.evaluate(async () => {
    const { BE, seleccionar } = window.__be;
    seleccionar(BE.parseSel('persona:balaam'));
    await new Promise((res) => setTimeout(res, 300));
    seleccionar(BE.parseSel('parada:viaje-de-balaam/7'));
    await new Promise((res) => setTimeout(res, 600));
    return [...document.querySelectorAll('.m[data-id]')].map((m) => m.dataset.id).filter((id) => id.includes('viaje-de-balaam/7'));
  });
  assert.equal(r.length, 1, JSON.stringify(r));
  assert.deepEqual(errors, []);
});
