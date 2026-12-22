// Phone, tablet, zoom and meeting-mode layout tests (lane: phone).
// Run from the repository root after `python3 scripts/build.py`:
//   PLAYWRIGHT_MODULE_DIR=/path/to/node_modules node --test --test-concurrency=1 --import ./tests/site/cdn-local.mjs tests/site/phone-layout.test.mjs
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SITE_DIR = path.resolve(process.env.BE_SITE_DIR || path.join(ROOT, 'site'));
const SHOTS_DIR = process.env.BE_PHONE_SHOTS || '';

function loadChromium() {
  const dirs = [process.env.PLAYWRIGHT_MODULE_DIR, process.env.PLAYWRIGHT_CORE && path.dirname(path.resolve(process.env.PLAYWRIGHT_CORE))].filter(Boolean);
  const reqs = dirs.map((d) => createRequire(path.join(path.resolve(d), 'index.js')));
  reqs.push(createRequire(import.meta.url));
  for (const r of reqs) {
    for (const name of ['playwright-core', 'playwright']) {
      try { return r(name).chromium; } catch { /* next */ }
    }
  }
  throw new Error('playwright-core not found: set PLAYWRIGHT_MODULE_DIR or PLAYWRIGHT_CORE');
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff',
};

function serve(dir) {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(dir, rel.endsWith('/') ? `${rel}index.html` : rel);
    if (!file.startsWith(dir) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

let browser, server, base;
before(async () => {
  if (!fs.existsSync(path.join(SITE_DIR, 'data.json'))) throw new Error(`${SITE_DIR}/data.json is missing: run python3 scripts/build.py first`);
  const chromium = loadChromium();
  server = await serve(SITE_DIR);
  base = `http://127.0.0.1:${server.address().port}/index.html`;
  const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  try { browser = await chromium.launch({ headless: true, args }); }
  catch { browser = await chromium.launch({ headless: true, args, channel: 'chrome' }); }
  if (SHOTS_DIR) fs.mkdirSync(SHOTS_DIR, { recursive: true });
});

afterEach(async () => {
  for (const c of browser?.contexts() || []) await c.close().catch(() => {});
});

after(async () => {
  await browser?.close();
  server?.close();
});

async function openApp(viewport, hash, { touch = false, extraClass = [] } = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, isMobile: touch, hasTouch: touch });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  await page.route((url) => url.hostname === 'umami.geiser.cloud', (r) => r.abort());
  await page.route((url) => !url.href.startsWith(base.slice(0, base.lastIndexOf('/'))) && !url.href.includes('unpkg.com/maplibre-gl'), (r) => r.abort());
  await page.goto(`${base}#${hash}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.BE?.D && document.querySelector('#fecha-valor')?.textContent, null, { timeout: 30000 });
  if (extraClass.length) {
    await page.evaluate((cls) => {
      for (const c of cls) document.documentElement.classList.add(c);
      if (window.BE) { BE.sucio.linea = BE.sucio.panel = BE.sucio.etiquetas = true; BE.programar(); }
    }, extraClass);
  }
  await page.waitForTimeout(500);
  await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
  return page;
}

async function shot(page, name) {
  if (SHOTS_DIR) await page.screenshot({ path: path.join(SHOTS_DIR, `${name}.png`) });
}

test('844x390 landscape phone: map and card have usable height and timeline stays compact', async () => {
  const page = await openApp({ width: 844, height: 390 }, 'sel=persona:pablo&t=50.3000', { touch: true });
  await shot(page, '844x390-pablo');
  const m = await page.evaluate(() => {
    const mapa = document.getElementById('mapa').getBoundingClientRect();
    const panel = document.getElementById('panel').getBoundingClientRect();
    const linea = document.getElementById('linea').getBoundingClientRect();
    const overflowX = document.documentElement.scrollWidth > window.innerWidth + 1;
    return { mapaH: mapa.height, panelH: panel.height, lineaH: linea.height, overflowX };
  });
  assert.ok(m.mapaH >= 160, `map height ${m.mapaH}px should be >= 160px`);
  assert.ok(m.panelH >= 160, `card height ${m.panelH}px should be >= 160px`);
  assert.ok(m.lineaH <= 140, `timeline height ${m.lineaH}px should be <= 140px`);
  assert.equal(m.overflowX, false, 'page should not overflow horizontally');
});

test('360x740 portrait phone: Pablo summary is visible, map and timeline are usable, no text overflow', async () => {
  const page = await openApp({ width: 360, height: 740 }, 'sel=persona:pablo&t=50.3000', { touch: true });
  await shot(page, '360x740-pablo');
  const m = await page.evaluate(() => {
    const mapa = document.getElementById('mapa').getBoundingClientRect();
    const panel = document.getElementById('panel').getBoundingClientRect();
    const cuerpo = document.getElementById('panel-cuerpo').getBoundingClientRect();
    const linea = document.getElementById('linea').getBoundingClientRect();
    const summary = document.querySelector('#panel-cuerpo .be-card__body');
    const summaryRect = summary ? summary.getBoundingClientRect() : null;
    const visibleSummaryPx = summaryRect ? Math.min(summaryRect.bottom, cuerpo.bottom) - Math.max(summaryRect.top, cuerpo.top) : 0;
    const marks = [...document.querySelectorAll('#linea-filas .m')];
    const lineBody = document.getElementById('linea-cuerpo').getBoundingClientRect();
    const completeMarks = marks.filter((el) => {
      const r = el.getBoundingClientRect();
      return r.height > 0 && r.top >= lineBody.top && r.bottom <= lineBody.bottom + 2;
    }).length;
    const mapVisibleH = panel.top - mapa.top;
    const overflowX = document.documentElement.scrollWidth > window.innerWidth + 1 ||
      document.getElementById('panel-cuerpo').scrollWidth > document.getElementById('panel-cuerpo').clientWidth + 2;
    return { lineaH: linea.height, mapVisibleH, visibleSummaryPx, completeMarks, overflowX };
  });
  assert.ok(m.lineaH <= 200, `timeline height ${m.lineaH}px should be <= 200px`);
  assert.ok(m.mapVisibleH >= 180, `visible map height ${m.mapVisibleH}px should be >= 180px`);
  assert.ok(m.visibleSummaryPx >= 20, `Pablo summary visible height ${m.visibleSummaryPx}px should be >= 20px`);
  assert.ok(m.completeMarks >= 1, `timeline should show at least 1 complete mark, got ${m.completeMarks}`);
  assert.equal(m.overflowX, false, 'no horizontal text overflow');
});

test('640x400 (200% zoom): reading mode Cerrar is visible and clickable, map is usable', async () => {
  const page = await openApp({ width: 640, height: 400 }, 'leer=hch-16', { touch: false });
  await page.waitForSelector('.vista-lectura:not([hidden]) .vista-cerrar');
  await shot(page, '640x400-lectura');
  const m = await page.evaluate(() => {
    const mapa = document.getElementById('mapa').getBoundingClientRect();
    const cerrar = document.querySelector('.vista-lectura .vista-cerrar').getBoundingClientRect();
    const lectura = document.querySelector('.vista-lectura').getBoundingClientRect();
    const overflowX = document.documentElement.scrollWidth > window.innerWidth + 1;
    return {
      mapaH: mapa.height,
      cerrar: { top: cerrar.top, bottom: cerrar.bottom, left: cerrar.left, right: cerrar.right, w: cerrar.width, h: cerrar.height },
      lecturaTop: lectura.top,
      overflowX,
    };
  });
  assert.ok(m.mapaH >= 120, `map height ${m.mapaH}px should be >= 120px`);
  assert.ok(m.cerrar.top >= 0 && m.cerrar.bottom <= 400, `Cerrar vertical bounds [${m.cerrar.top}, ${m.cerrar.bottom}] must be within [0, 400]`);
  assert.ok(m.cerrar.left >= 0 && m.cerrar.right <= 640, `Cerrar horizontal bounds [${m.cerrar.left}, ${m.cerrar.right}] must be within [0, 640]`);
  assert.equal(m.overflowX, false, 'no horizontal overflow at 640x400');
  await page.click('.vista-lectura .vista-cerrar');
  const closed = await page.evaluate(() => document.querySelector('.vista-lectura').hidden);
  assert.equal(closed, true, 'Cerrar button must close reading mode');
});

test('touch text defaults and Letra grande scale body, timeline axis/flag, and --map-label-scale', async () => {
  const page = await openApp({ width: 360, height: 740 }, 'sel=persona:pablo&t=50.3000', { touch: true });
  const touchSizes = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    const bodyEl = document.querySelector('#panel-cuerpo .be-card__body');
    const bodyFs = bodyEl ? parseFloat(getComputedStyle(bodyEl).fontSize) : 0;
    const mapScale = parseFloat(cs.getPropertyValue('--map-label-scale'));
    return { bodyFs, mapScale };
  });
  assert.ok(touchSizes.bodyFs >= 16, `touch body font size ${touchSizes.bodyFs}px should be >= 16px`);
  assert.ok(touchSizes.mapScale > 1, `--map-label-scale on touch (${touchSizes.mapScale}) should be > 1`);

  await page.evaluate(() => {
    document.documentElement.classList.add('be-letra-grande');
    BE.sucio.linea = BE.sucio.panel = BE.sucio.etiquetas = true; BE.programar();
  });
  await page.waitForTimeout(300);
  await shot(page, '360x740-letra-grande');
  const largeSizes = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    const bodyEl = document.querySelector('#panel-cuerpo .be-card__body');
    const tick = document.querySelector('#linea-svg .tick-texto');
    const flag = document.querySelector('#linea-cursor .cursor-texto');
    return {
      bodyFs: bodyEl ? parseFloat(getComputedStyle(bodyEl).fontSize) : 0,
      minFs: parseFloat(cs.getPropertyValue('--fs-2xs')),
      tickFs: tick ? parseFloat(getComputedStyle(tick).fontSize) : 0,
      flagFs: flag ? parseFloat(getComputedStyle(flag).fontSize) : 0,
      mapScale: parseFloat(cs.getPropertyValue('--map-label-scale')),
    };
  });
  assert.ok(largeSizes.bodyFs >= 18.5, `Letra grande body ${largeSizes.bodyFs}px should be >= 18.5px`);
  assert.ok(largeSizes.minFs >= 15, `Letra grande minimum token --fs-2xs (${largeSizes.minFs}px) should be >= 15px`);
  assert.ok(largeSizes.tickFs >= 14, `Letra grande timeline axis ${largeSizes.tickFs}px should be >= 14px`);
  assert.ok(largeSizes.flagFs >= 14, `Letra grande date flag ${largeSizes.flagFs}px should be >= 14px`);
  assert.ok(largeSizes.mapScale >= 1.25, `Letra grande --map-label-scale (${largeSizes.mapScale}) should be >= 1.25`);
});

test('sheet can be dragged from its whole top row and blocks accidental pull-to-refresh', async () => {
  const page = await openApp({ width: 360, height: 740 }, 'sel=persona:pablo&t=50.3000', { touch: true });
  const before = await page.evaluate(() => {
    const htmlOs = getComputedStyle(document.documentElement).overscrollBehaviorY;
    const bodyOs = getComputedStyle(document.body).overscrollBehaviorY;
    const panelH = document.getElementById('panel').getBoundingClientRect().height;
    const row = document.querySelector('.sobre-hoja').getBoundingClientRect();
    return { htmlOs, bodyOs, panelH, rowX: row.left + row.width / 2, rowY: row.top + row.height / 2 };
  });
  assert.ok(before.htmlOs === 'none' || before.bodyOs === 'none', `overscroll-behavior-y should be none (got html=${before.htmlOs}, body=${before.bodyOs})`);

  // Drag upwards from the middle of .sobre-hoja (not #hoja-asa)
  await page.mouse.move(before.rowX, before.rowY);
  await page.mouse.down();
  await page.mouse.move(before.rowX, before.rowY - 120, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(150);
  const afterH = await page.evaluate(() => document.getElementById('panel').getBoundingClientRect().height);
  assert.ok(afterH > before.panelH + 60, `dragging .sobre-hoja up should grow sheet height from ${before.panelH}px, got ${afterH}px`);
});

test('meeting mode: toast is dark, map is dimmed below 0.55, and map labels have >= 4.5:1 real-pixel contrast', async () => {
  const page = await openApp({ width: 1440, height: 900 }, 'sel=lugar:corinto&t=50.3000', { touch: false, extraClass: ['be-reunion'] });
  await page.waitForFunction(() => window.__be?.map?.loaded(), null, { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => BE.avisar('Prueba de aviso en modo reunión', 5000));
  await page.waitForTimeout(300);
  await shot(page, '1440x900-reunion');
  const m = await page.evaluate(() => {
    const aviso = document.getElementById('aviso');
    const bg = getComputedStyle(aviso).backgroundColor;
    const nums = bg.match(/[\d.]+/g).map(Number);
    const lin = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
    const lum = 0.2126 * lin(nums[0]) + 0.7152 * lin(nums[1]) + 0.0722 * lin(nums[2]);
    const canvas = document.querySelector('.mapa-gl .maplibregl-canvas');
    const filter = canvas ? getComputedStyle(canvas).filter : '';
    const match = filter.match(/brightness\(([\d.]+)\)/);
    const labels = [...document.querySelectorAll('.marca-lugar:not(.sin-etiqueta) .etiqueta')].slice(0, 5).map((el) => {
      const r = el.getBoundingClientRect();
      return { text: el.textContent.trim(), x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
    }).filter((l) => l.w > 8 && l.h > 8 && l.x >= 0 && l.y >= 60);
    return { bg, lum, filter, brightness: match ? parseFloat(match[1]) : 1, labels };
  });
  assert.ok(m.lum < 0.2, `meeting mode toast background ${m.bg} (lum=${m.lum.toFixed(3)}) must be dark (< 0.2)`);
  assert.ok(m.brightness <= 0.55, `meeting mode map brightness (${m.brightness}, filter=${m.filter}) should be <= 0.55`);
  if (m.labels.length) {
    // Check real rendered pixels inside the first visible map label box via PNG decode in canvas
    const png = await page.screenshot();
    const contrast = await page.evaluate(async ({ b64, box }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await new Promise((ok) => { img.onload = ok; });
      const c = document.createElement('canvas');
      c.width = box.w; c.height = box.h;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
      const data = ctx.getImageData(0, 0, box.w, box.h).data;
      const lin = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
      let minL = 1, maxL = 0;
      for (let i = 0; i < data.length; i += 4) {
        const L = 0.2126 * lin(data[i]) + 0.7152 * lin(data[i + 1]) + 0.0722 * lin(data[i + 2]);
        if (L < minL) minL = L;
        if (L > maxL) maxL = L;
      }
      return (maxL + 0.05) / (minL + 0.05);
    }, { b64: png.toString('base64'), box: m.labels[0] });
    assert.ok(contrast >= 4.5, `meeting mode map label "${m.labels[0].text}" real-pixel contrast ${contrast.toFixed(2)}:1 should be >= 4.5:1`);
  }
});

test('scale menu does not clip at 360px and map mode labels stay visible at 1440px', async () => {
  const phone = await openApp({ width: 360, height: 740 }, 't=50.3000&v=8', { touch: true });
  const sel = await phone.evaluate(() => {
    const el = document.getElementById('zoom-select');
    const cs = getComputedStyle(el);
    const label = el.options[el.selectedIndex]?.textContent || '';
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const textW = ctx.measureText(label).width;
    const innerW = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    return { label, textW, innerW, clientW: el.clientWidth };
  });
  assert.ok(sel.innerW >= sel.textW - 1, `scale menu "${sel.label}" clipped: innerW=${sel.innerW.toFixed(1)}px < textW=${sel.textW.toFixed(1)}px`);

  const desk = await openApp({ width: 1440, height: 900 }, 't=50.3000', { touch: false });
  await shot(desk, '1440x900-topbar');
  const modes = await desk.evaluate(() => {
    const opts = [...document.querySelectorAll('.modos .be-seg__opt')];
    return opts.map((o) => ({ text: o.textContent.trim(), fs: parseFloat(getComputedStyle(o).fontSize) }));
  });
  for (const o of modes) {
    assert.ok(o.fs >= 12, `map mode "${o.text}" at 1440px should show text, got font-size ${o.fs}px`);
  }
});

test('date picker fits viewport and lets the user type a year with a.e.c./e.c.', async () => {
  const page = await openApp({ width: 360, height: 740 }, 't=50.3000&v=40', { touch: true });
  await page.tap('#fecha');
  await page.waitForSelector('#date-picker[open]');
  await shot(page, '360x740-datepicker');
  const fit = await page.evaluate(() => {
    const dlg = document.getElementById('date-picker');
    const inner = dlg.querySelector('.date-picker__inner');
    const r = dlg.getBoundingClientRect();
    return {
      left: r.left, top: r.top, right: r.right, bottom: r.bottom,
      vw: window.innerWidth, vh: window.innerHeight,
      overflowX: inner.scrollWidth > inner.clientWidth + 2,
    };
  });
  assert.ok(fit.left >= -1 && fit.right <= fit.vw + 1, `date picker horizontal bounds [${fit.left}, ${fit.right}] overflow vw=${fit.vw}`);
  assert.ok(fit.top >= -1 && fit.bottom <= fit.vh + 1, `date picker vertical bounds [${fit.top}, ${fit.bottom}] overflow vh=${fit.vh}`);
  assert.equal(fit.overflowX, false, 'date picker inner should not overflow horizontally');

  const input = page.locator('#date-picker [data-dp-year-input]');
  assert.equal(await input.count(), 1, 'date picker must have a year input field');
  await page.locator('#date-picker [data-dp-era="bce"]').click();
  await input.fill('607');
  await input.press('Enter');
  await page.waitForTimeout(200);
  const t = await page.evaluate(() => Math.floor(BE.E.t));
  assert.equal(t, -606, 'typing 607 with a.e.c. should move cursor to 607 a.e.c. (astronomical -606)');
});

test('kings of Judah and Israel are visible together and timeline shows a cue when rows continue below', async () => {
  const page = await openApp({ width: 1440, height: 900 }, 'sel=persona:isaias&t=-740.5', { touch: false });
  const info = await page.evaluate(() => {
    const cuerpo = document.getElementById('linea-cuerpo');
    const bodyRect = cuerpo.getBoundingClientRect();
    const headH = document.querySelector('.linea-cabeza').getBoundingClientRect().height;
    const visTop = bodyRect.top + headH;
    const visBottom = bodyRect.bottom;
    const kings = [...document.querySelectorAll('#linea-filas .carril')].filter((el) => {
      if (el.hidden) return false;
      const txt = el.querySelector('.carril-rotulo')?.textContent || '';
      return /Reyes\b/i.test(txt) && /(Jerusalén|Judá|Samaria|Tirsá|Israel)/i.test(txt);
    }).map((el) => {
      const r = el.getBoundingClientRect();
      return {
        label: el.querySelector('.carril-rotulo')?.textContent?.trim(),
        top: r.top, bottom: r.bottom,
        visible: r.bottom > visTop + 8 && r.top < visBottom - 8,
      };
    });
    const hasMore = cuerpo.scrollHeight > cuerpo.clientHeight + 2 && cuerpo.scrollTop + cuerpo.clientHeight < cuerpo.scrollHeight - 2;
    const cue = document.getElementById('linea-mas-abajo');
    const cueVisible = cue ? !cue.hidden && getComputedStyle(cue).display !== 'none' : false;
    return { kings, hasMore, cueVisible };
  });
  assert.ok(info.kings.length >= 2, `expected both Judah and Israel kings lanes, found ${JSON.stringify(info.kings)}`);
  assert.ok(info.kings.every((k) => k.visible), `both kings lanes should be visible together: ${JSON.stringify(info.kings)}`);
  if (info.hasMore) {
    assert.equal(info.cueVisible, true, 'a visible scroll cue (#linea-mas-abajo) should appear when rows continue below');
  }
});
