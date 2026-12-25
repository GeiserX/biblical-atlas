// Phone, tablet, zoom and meeting-mode layout tests (lane: phone).
// Run from the repository root after `python3 scripts/build.py`:
//   PLAYWRIGHT_MODULE_DIR=/path/to/node_modules node --test --test-concurrency=1 --import ./tests/site/content-types.mjs tests/site/phone-layout.test.mjs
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

/** On a phone the timeline starts folded to one line: the date on it opens the whole of it. */
async function openLine(page) {
  if (!await page.locator('#linea-fecha').count()) return;   // an earlier checkout (BE_SITE_DIR) always shows the whole of it
  await page.locator('#linea-fecha').click({ timeout: 30000 });
  await page.waitForFunction(() => !document.documentElement.classList.contains('be-linea-plegada') && document.querySelector('#linea-filas .carril:not([hidden])'));
  await page.waitForTimeout(500);
}

async function openApp(viewport, hash, { touch = false, extraClass = [], line = false } = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, isMobile: touch, hasTouch: touch });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  await page.route((url) => url.hostname === 'umami.geiser.cloud', (r) => r.abort());
  await page.route((url) => !url.href.startsWith(base.slice(0, base.lastIndexOf('/'))), (r) => r.abort());
  await page.goto(`${base}#${hash}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.BE?.D && document.querySelector('#fecha-valor')?.textContent, null, { timeout: 30000 });
  if (extraClass.length) {
    await page.evaluate((cls) => {
      for (const c of cls) document.documentElement.classList.add(c);
      if (window.BE) { BE.sucio.linea = BE.sucio.panel = BE.sucio.etiquetas = true; BE.programar(); }
    }, extraClass);
  }
  await page.waitForTimeout(500);
  if (line && viewport.width <= 760) await openLine(page);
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
    const mapVisibleH = panel.top - mapa.top;
    const overflowX = document.documentElement.scrollWidth > window.innerWidth + 1 ||
      document.getElementById('panel-cuerpo').scrollWidth > document.getElementById('panel-cuerpo').clientWidth + 2;
    return { lineaH: linea.height, mapVisibleH, visibleSummaryPx, overflowX };
  });
  await openLine(page);
  m.completeMarks = await page.evaluate(() => {
    const lineBody = document.getElementById('linea-cuerpo').getBoundingClientRect();
    return [...document.querySelectorAll('#linea-filas .m')].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.height > 0 && r.top >= lineBody.top && r.bottom <= lineBody.bottom + 2;
    }).length;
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

  await openLine(page);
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

test('the handle of the sheet takes no touch outside the sheet', async () => {
  const page = await openApp({ width: 390, height: 844 }, 'sel=persona:pablo&t=50.3000', { touch: true });
  const above = await page.evaluate(() => {
    const top = document.querySelector('#panel').getBoundingClientRect().top;
    return [4, 10, 16].map((d) => !!document.elementFromPoint(innerWidth / 2, top - d)?.closest('#panel'));
  });
  assert.deepEqual(above, [false, false, false], 'a tap on the map over the sheet moves the sheet');
  await page.context().close();
});

test('a press on the top row of the sheet released outside it does not start a drag at the next move', async () => {
  const page = await openApp({ width: 430, height: 800 }, 'sel=persona:pablo&t=50.3000');
  const height = () => page.evaluate(() => document.getElementById('panel').getBoundingClientRect().height);
  const row = await page.locator('.sobre-hoja').boundingBox(), before = await height(), x = row.x + row.width / 2;
  await page.mouse.move(x, row.y + 2);
  await page.mouse.down();
  await page.mouse.move(x, row.y - 60);   // in one step: the row never sees the 6 px that would capture the pointer
  await page.mouse.up();
  await page.mouse.move(x, row.y + row.height - 4, { steps: 4 });
  await page.waitForTimeout(150);
  assert.equal(await height(), before, 'the sheet moved with no button pressed');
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
  const phone = await openApp({ width: 360, height: 740 }, 't=50.3000&v=8', { touch: true, line: true });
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

test('a year typed in the date picker goes with a click or a tap on «Ir», and its months follow while typing', async () => {
  for (const touch of [false, true]) {
    const page = await openApp(touch ? { width: 390, height: 844 } : { width: 1280, height: 800 }, 't=50.3000&v=40', { touch });
    await page.locator('#fecha').click();
    const input = page.locator('#date-picker [data-dp-year-input]'), go = page.locator('#date-picker [data-dp="go"]');
    await input.fill('65');
    assert.match(await page.locator('#date-picker-choice').textContent(), /65 e\.c\./);
    assert.equal(await input.evaluate((x) => x === document.activeElement), true, 'typing took the focus out of the field');
    // One press, like a person's: locator.click() would try again after a button that is replaced under it.
    await go.scrollIntoViewIfNeeded();
    const box = await go.boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
    if (touch) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y);
    await page.waitForTimeout(200);
    const after = await page.evaluate(() => ({ open: document.getElementById('date-picker').open, year: Math.floor(BE.E.t) }));
    assert.deepEqual(after, { open: false, year: 65 }, `${touch ? 'a tap' : 'a click'} on «Ir» did nothing`);
    await page.context().close();
  }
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

test('selected person own lane stays in view for Pablo, Pedro, David, Isaias and Jonas', async () => {
  const cases = [
    { name: 'pablo-844x390', vp: { width: 844, height: 390 }, touch: true, cls: [], hash: 'sel=persona:pablo&t=50.3000', lane: /Viajes de Pablo/i },
    { name: 'pablo-360x740-lg', vp: { width: 360, height: 740 }, touch: true, cls: ['be-letra-grande'], hash: 'sel=persona:pablo&t=50.3000', lane: /Viajes de Pablo/i },
    { name: 'pedro-360x740', vp: { width: 360, height: 740 }, touch: true, cls: [], hash: 'sel=persona:pedro', lane: /Pedro/i },
    { name: 'david-360x740', vp: { width: 360, height: 740 }, touch: true, cls: [], hash: 'sel=persona:david', lane: /David/i },
    { name: 'isaias-360x740', vp: { width: 360, height: 740 }, touch: true, cls: [], hash: 'sel=persona:isaias', lane: /Isaías/i },
    { name: 'jonas-360x740', vp: { width: 360, height: 740 }, touch: true, cls: [], hash: 'sel=persona:jonas-profeta', lane: /Jonás/i },
    { name: 'isaias-1440x900', vp: { width: 1440, height: 900 }, touch: false, cls: [], hash: 'sel=persona:isaias', lane: /Isaías/i, expectKings: true },
  ];
  for (const c of cases) {
    const page = await openApp(c.vp, c.hash, { touch: c.touch, extraClass: c.cls, line: true });
    if (c.name === 'isaias-1440x900' || c.name === 'david-360x740') await shot(page, c.name);
    const info = await page.evaluate((laneReStr) => {
      const re = new RegExp(laneReStr, 'i');
      const cuerpo = document.getElementById('linea-cuerpo');
      const br = cuerpo.getBoundingClientRect();
      const headH = document.querySelector('.linea-cabeza').getBoundingClientRect().height;
      const visTop = br.top + headH, visBottom = br.bottom;
      const lanes = [...document.querySelectorAll('#linea-filas .carril')].filter((el) => !el.hidden).map((el) => {
        const r = el.getBoundingClientRect();
        const label = el.querySelector('.carril-rotulo')?.textContent?.trim() || '';
        return { label, top: r.top, bottom: r.bottom, visible: r.bottom > visTop + 8 && r.top < visBottom - 8 };
      });
      const own = lanes.find((l) => re.test(l.label));
      const kings = lanes.filter((l) => /Reyes\b/i.test(l.label) && /(Jerusalén|Judá|Samaria|Tirsá|Israel)/i.test(l.label));
      return { own, kings, visibleLanes: lanes.filter((l) => l.visible).map((l) => l.label) };
    }, c.lane.source);
    assert.ok(info.own?.visible, `${c.name}: own lane ${c.lane} not visible; visible lanes: ${JSON.stringify(info.visibleLanes)}`);
    if (c.expectKings) {
      assert.ok(info.kings.length >= 2 && info.kings.every((k) => k.visible), `${c.name}: expected both kings lanes visible with own lane: ${JSON.stringify(info.kings)}`);
    }
    await page.context().close();
  }
});

test('scroll cue never covers timeline marks or names, and >= 1 complete row is readable at 844x390 and 640x400', async () => {
  for (const c of [
    { name: '360x740', vp: { width: 360, height: 740 }, touch: true, hash: 'sel=persona:pablo&t=50.3000' },
    { name: '844x390', vp: { width: 844, height: 390 }, touch: true, hash: 'sel=persona:pablo&t=50.3000' },
    { name: '640x400', vp: { width: 640, height: 400 }, touch: false, hash: 'leer=hch-16' },
  ]) {
    const page = await openApp(c.vp, c.hash, { touch: c.touch, line: true });
    const res = await page.evaluate(() => {
      const cue = document.getElementById('linea-mas-abajo');
      const cueRect = cue && !cue.hidden && getComputedStyle(cue).display !== 'none' ? cue.getBoundingClientRect() : null;
      const cuerpo = document.getElementById('linea-cuerpo');
      const br = cuerpo.getBoundingClientRect();
      const headH = document.querySelector('.linea-cabeza').getBoundingClientRect().height;
      const visTop = br.top + headH, visBottom = br.bottom;
      const hits = [];
      let completeRows = 0;
      for (const m of document.querySelectorAll('#linea-filas .m')) {
        const mr = m.getBoundingClientRect();
        if (mr.height <= 0 || mr.bottom <= visTop || mr.top >= visBottom) continue;
        const txt = m.querySelector('.m-nombre .t') || m.querySelector('.m-nombre') || m;
        const tr = txt.getBoundingClientRect();
        if (tr.height > 0 && tr.top >= visTop - 1 && tr.bottom <= visBottom + 1) completeRows++;
        if (cueRect) {
          const overlap = !(cueRect.right <= mr.left + 1 || cueRect.left >= mr.right - 1 || cueRect.bottom <= mr.top + 1 || cueRect.top >= mr.bottom - 1);
          if (overlap) hits.push(m.textContent.trim());
        }
      }
      return { hits, completeRows };
    });
    assert.deepEqual(res.hits, [], `${c.name}: scroll cue overlaps marks: ${JSON.stringify(res.hits)}`);
    assert.ok(res.completeRows >= 1, `${c.name}: expected >= 1 complete readable row, got ${res.completeRows}`);
    await page.context().close();
  }
});

test('360 px: the button to a mark out of view leaves the date readable, and both timeline buttons keep their arrow', async () => {
  for (const large of [false, true]) {
    const page = await openApp({ width: 360, height: 740 }, 'sel=persona:david', { touch: true, line: true, extraClass: large ? ['be-letra-grande'] : [] });
    const at = (what) => `${large ? 'large text' : 'normal text'}: ${what}`;
    const m = await page.evaluate(() => {
      const box = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
      const button = (id) => {
        const el = document.getElementById(id), arrow = [...el.children].find((x) => /[←→↑↓]/.test(x.textContent));
        return { shown: el.checkVisibility(), text: el.textContent, box: box(el), arrow: arrow && box(arrow) };
      };
      const names = [...document.querySelectorAll('#linea-filas .carril:not([hidden]) .be-lane-label > :is(.carril-nombre, span:not(.edad))')].filter((x) => x.checkVisibility()).map((x) => ({ text: x.textContent.trim(), ...box(x) }));
      return { names, flag: box(document.querySelector('#linea-cursor .cursor-bandera')), jump: button('linea-ir-sel'), more: button('linea-mas-abajo') };
    });
    assert.ok(m.jump.shown, at('the jump button is not there: this test proves nothing'));
    const { box: j } = m.jump, f = m.flag;
    assert.ok(j.right <= f.left || j.left >= f.right || j.bottom <= f.top || j.top >= f.bottom, at(`«${m.jump.text}» covers the date`));
    for (const n of m.names) assert.ok(j.right <= n.left || j.left >= n.right || j.bottom <= n.top + 1 || j.top >= n.bottom - 1, at(`«${m.jump.text}» covers the lane name «${n.text}»`));
    for (const [name, b] of [['jump', m.jump], ['more lanes', m.more]]) {
      assert.ok(b.shown, at(`the ${name} button is not there: this test proves nothing`));
      assert.ok(b.arrow && b.arrow.left >= b.box.left && b.arrow.right <= b.box.right, at(`«${b.text}» lost its arrow`));
    }
  }
});

test('360 px at the scale of days: no lane name falls on the next one', async () => {
  for (const large of [false, true]) {
    const page = await openApp({ width: 360, height: 740 }, 'sel=recorrido:la-ultima-semana&paso=3', { touch: true, line: true, extraClass: large ? ['be-letra-grande'] : [] });
    // Opening goes to the event of the stop, under the rows of the months: this looks at the rows from the first one.
    await page.evaluate(() => { document.querySelector('#linea-cuerpo').scrollTop = 0; return new Promise((ok) => setTimeout(ok, 300)); });
    const names = await page.evaluate(() => [...document.querySelectorAll('#linea-filas .carril:not([hidden]) .be-lane-label')].map((el) => {
      const r = el.getBoundingClientRect(); return { text: el.textContent.trim(), top: r.top, bottom: r.bottom };
    }));
    assert.ok(names.some((n) => /Fiestas/.test(n.text)), 'no row of festivals: this test proves nothing');
    // The names of the month rows are not sticky, so each one ends where the next begins.
    const months = names.findIndex((n) => /Fiestas/.test(n.text));
    for (let i = 1; i <= months + 1; i++) assert.ok(names[i].top >= names[i - 1].bottom - 1, `«${names[i].text}» falls on «${names[i - 1].text}» (${large ? 'large' : 'normal'} text)`);
  }
});

test('an undated card: the flag of the timeline gives only the date, and what a screen reader hears names no place', async () => {
  const page = await openApp({ width: 1280, height: 800 }, 't=50.3000');
  const flag = () => page.evaluate(() => ({ text: document.querySelector('#linea-cursor .cursor-texto').textContent, spoken: document.querySelector('#pista').getAttribute('aria-valuetext'), undated: BE.E.sinFecha }));
  const before = await flag();
  assert.equal(before.text, '50 e.c.');
  assert.match(before.spoken, / · Pablo (en|hacia) /, 'the date has nobody on the way: this test proves nothing');
  // The ruler is painted in the next frame, which on a busy machine can take more than a second.
  const select = async (sel, who) => {
    await page.evaluate((s) => BE.seleccionar(BE.parseSel(s)), sel);
    await page.waitForFunction((w) => / · Pablo /.test(document.querySelector('#pista').getAttribute('aria-valuetext')) === w, who, { timeout: 10000 }).catch(() => {});
    return flag();
  };
  const undated = await select('pasaje:pr-5', false);
  assert.equal(undated.undated, true);
  assert.equal(undated.text, '50 e.c.', 'the flag names something that has nothing to do with the card');
  assert.doesNotMatch(undated.spoken, /Pablo|·/, 'the ruler names a place that has nothing to do with the card');
  const again = await select('persona:pablo', true);
  assert.match(again.text, /^(c\. )?\d+ e\.c\.$/, 'the flag says more than the date');
  assert.match(again.spoken, / · Pablo (en|hacia) /, 'the ruler did not name the place again');
});

test('the top bar with a long date and a selection: nothing leaves it at any width, the search stays usable, and it gives way in order', async () => {
  const widths = [1920, 1600, 1440, 1366, 1280, 1024, 901, 844, 768, 760, 430, 360];
  const check = async ([touch, large]) => {
    const page = await openApp({ width: widths[0], height: 800 }, 'sel=recorrido:la-ultima-semana&paso=12', { touch, extraClass: large ? ['be-letra-grande'] : [] });
    for (const width of widths) {
      await page.setViewportSize({ width, height: 800 });
      await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(ok)))));
      const at = (what) => `${width} px, ${touch ? 'touch' : 'mouse'}, ${large ? 'large' : 'normal'} text: ${what}`;
      const m = await page.evaluate(() => {
        const bar = document.querySelector('.be-topbar'), shown = (q) => bar.querySelector(q).checkVisibility();
        const flow = [...bar.children].filter((x) => x.checkVisibility() && getComputedStyle(x).position !== 'absolute' && !x.matches('.be-spacer'));
        return {
          parts: flow.map((x) => { const r = x.getBoundingClientRect(); return { q: x.id || x.className, left: r.left, right: r.right }; }),
          search: document.getElementById('buscador').offsetWidth,
          modes: parseFloat(getComputedStyle(bar.querySelector('.modos .be-seg__opt')).fontSize) > 0, other: shown('.fecha-ir__texto'), months: shown('#fecha-otra'),
        };
      });
      for (let i = 1; i < m.parts.length; i++) assert.ok(m.parts[i].left >= m.parts[i - 1].right - 1, at(`${m.parts[i].q} falls on ${m.parts[i - 1].q}`));
      assert.ok(m.parts.at(-1).right <= width, at(`the bar leaves the screen by ${Math.round(m.parts.at(-1).right - width)} px`));
      assert.ok(m.search >= (width > 760 ? 140 : 44), at(`the search box is ${m.search} px wide`));
      if (width > 760) {
        assert.ok((!m.modes || m.other) && (!m.other || m.months), at(`it gave way out of order: ${JSON.stringify(m)}`));
      } else {
        await page.locator('#q').focus();
        assert.ok(await page.evaluate(() => document.getElementById('buscador').offsetWidth) >= width - 24, at('the search does not open over the whole bar'));
        await page.locator('#q').blur();
      }
    }
    await page.context().close();
  };
  await Promise.all([[false, false], [false, true], [true, false], [true, true]].map(check));
});

test('the open search list lies over the map buttons: the first results are read and tapped whole', async () => {
  await Promise.all([[360, 740], [430, 932], [768, 1024], [844, 390]].map(async ([width, height]) => {
    const page = await openApp({ width, height }, 't=33.2&v=10', { touch: true });
    await page.locator('#q').click();
    await page.locator('#q').fill('Pedro');
    await page.locator('#resultados [data-i]').first().waitFor();
    const over = await page.evaluate(() => {
      const list = document.getElementById('resultados'), box = list.getBoundingClientRect(), out = [];
      for (let y = box.top + 12; y < Math.min(box.bottom, box.top + 160); y += 8) for (let x = box.left + 12; x < box.right - 12; x += 12) {
        const el = document.elementFromPoint(x, y);
        if (!list.contains(el)) out.push(el?.closest('[id], [class]')?.outerHTML.slice(0, 80));
      }
      return [...new Set(out)];
    });
    assert.deepEqual(over, [], `${width} x ${height}: something is drawn over the search list`);
    await page.locator('#resultados [data-i]').first().click({ position: { x: 40, y: 12 } });
    await page.waitForFunction(() => window.BE.selTexto(window.BE.E.sel) === 'persona:pedro');
    await page.context().close();
  }));
});

test('a window that turns into a phone while it plays gives the date buttons back', async () => {
  const page = await openApp({ width: 901, height: 800 }, 'sel=recorrido:la-ultima-semana&paso=12', { extraClass: ['be-letra-grande'] });
  const cede = () => page.evaluate(() => +document.querySelector('.be-topbar').dataset.cede);
  await page.evaluate(() => window.BE.reproducir(true));
  await page.waitForFunction(() => window.BE.E.play);
  assert.ok(await cede() >= 3, `at 901 px the bar gave way only to ${await cede()}`);
  await page.setViewportSize({ width: 430, height: 800 });
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => window.BE.E.play), true, 'it stopped playing');
  assert.equal(await cede(), 0, 'the phone keeps what the desktop bar gave up');
  await page.context().close();
});

test('in a guided tour «12 paradas» reads whole', async () => {
  for (const [width, height] of [[1440, 900], [1280, 800]]) {
    const page = await openApp({ width, height }, 'sel=recorrido:la-ultima-semana&paso=3');
    await page.waitForFunction(() => window.__be?.map?.loaded(), null, { timeout: 30000 });
    await page.waitForTimeout(800);
    const mark = await page.evaluate(() => {
      const el = document.querySelector('.marca-num--activa'), r = el.getBoundingClientRect(), y = r.top + r.height / 2;
      return { text: el.textContent, over: [8, 24, r.width / 2, r.width - 24, r.width - 8].map((d) => document.elementFromPoint(r.left + d, y)).filter((x) => x !== el).map((x) => x.className) };
    });
    assert.match(mark.text, /^\d+ paradas$/);
    assert.deepEqual(mark.over, [], `${width} x ${height}: something is drawn over «${mark.text}»`);
  }
});

test('narrow touch screens keep the timeline menu and layers reachable', async () => {
  for (const width of [300, 320, 344, 345, 360]) {
    const page = await openApp({ width, height: 650 }, 'leer=hch-16', { touch: true, line: true });
    const menu = page.locator('#linea-menu-boton'), r = await menu.boundingBox();
    assert.ok(r.x + r.width <= width, `menu ends at ${r.x + r.width} of ${width}`);
    if (width > 344) assert.ok(r.width >= 36, `regular menu width at ${width}`);
    assert.equal(await page.locator('#reunion-boton').isVisible(), false, `the moon is in the bar at ${width}`);
    await menu.tap();
    assert.equal(await menu.getAttribute('aria-expanded'), 'true');
    await menu.tap();
    // The layers are a tab of the legend, whose button lies on the sheet, under the reading.
    await page.locator('#vista-lectura [data-lectura-cerrar]').first().tap();
    await page.locator('#leyenda-boton').tap();
    const layers = page.locator('#leyenda [data-leyenda-tab="capas"]'), box = await layers.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= width, `layers at ${width}`);
    await layers.tap();
    assert.equal(await layers.getAttribute('aria-selected'), 'true', `layers at ${width}`);
    await page.context().close();
  }
});

test('at 400% zoom reading, graph and connection can scroll and close', async () => {
  for (const hash of ['grafo=pablo&t=50.3', 'conexion=persona:loida~persona:pablo&t=49.5', 'leer=hch-16']) {
    const page = await openApp({ width: 320, height: 256 }, hash);
    const view = page.locator('.vista:visible').filter({ has: page.locator('.vista-cerrar') });
    const close = view.locator('.vista-cerrar');
    const box = await view.boundingBox(), button = await close.boundingBox();
    assert.ok(box.height >= 180 && box.y >= 0 && box.y + box.height <= 257, hash + JSON.stringify(box));
    assert.ok(button.y >= 0 && button.y + button.height <= 256 && button.x + button.width <= 320, hash);
    if (hash.startsWith('leer')) {
      assert.ok(await page.locator('.lectura-cuerpo').evaluate((e) => e.clientHeight >= 100 && e.scrollHeight > e.clientHeight));
      assert.ok(await page.locator('.pasaje-boton').evaluateAll((buttons) => buttons.every((b) =>
        b.querySelector('.pasaje-tit').getBoundingClientRect().right <= b.querySelector('.be-chrono').getBoundingClientRect().left ||
        b.querySelector('.pasaje-tit').getBoundingClientRect().bottom <= b.querySelector('.be-chrono').getBoundingClientRect().top)));
    }
    assert.ok(await view.evaluate((v) => {
      const cue = document.querySelector('#linea-mas-abajo').getBoundingClientRect();
      if (!cue.width || cue.top >= innerHeight) return true;
      const y = Math.min(innerHeight - 1, cue.y + cue.height / 2);
      return v.contains(document.elementFromPoint(cue.x + cue.width / 2, y));
    }), `the timeline cannot intercept a tap over ${hash}`);
    const scrolled = await view.evaluate((v) => {
      const body = v.querySelector('.lectura-cuerpo') || v;
      body.scrollTop = 350;
      return body.scrollTop;
    });
    assert.ok(scrolled > 0, `scrollable ${hash}`);
    assert.ok(await close.evaluate((b) => {
      const r = b.getBoundingClientRect();
      return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }), `close stays reachable in ${hash}`);
    await close.click();
    assert.equal(await view.count(), 0);
    await page.context().close();
  }
});

/** Can the middle of this element be pressed, and is it whole in the window? */
const inView = (page, q) => page.evaluate((s) => {
  const e = document.querySelector(s), r = e?.getBoundingClientRect();
  return !!r && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth && e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
}, q);

test('390 px: a reading and a story start with their text and their tools, in both text sizes', async () => {
  for (const extraClass of [[], ['be-letra-grande']]) {
    const page = await openApp({ width: 390, height: 844 }, 'leer=hch-27', { touch: true, extraClass });
    for (const q of ['[data-lectura-pasaje="0"]', '[data-lectura-wol]', '[data-share-view]', '[data-lectura-cerrar]', '[data-lectura-elegir]']) assert.ok(await inView(page, `#vista-lectura ${q}`), `${extraClass}: ${q}`);
    await page.locator('[data-lectura-elegir]').tap();
    assert.ok(await inView(page, '.cap[aria-current="page"]'), 'the open chapter is not in view behind ▾');
    await page.context().close();
  }
  const story = await openApp({ width: 390, height: 844 }, 'sel=recorrido:de-babilonia-a-jerusalen&paso=1', { touch: true });
  const n = await story.evaluate(() => BE.D.recorridos.find((r) => r.id === 'de-babilonia-a-jerusalen').paradas.length);
  for (let i = 0; i < n; i++) {
    await story.evaluate((k) => BE.recorridos.irA(k), i);
    assert.ok(await inView(story, '#follow [data-follow="play"]'), `stop ${i + 1}`);
  }
});

test('390 px: the name and the date of every stop of every story are read without moving the sheet', async () => {
  const page = await openApp({ width: 390, height: 844 }, 'sel=recorrido:pedro&paso=1', { touch: true });
  const out = await page.evaluate(async () => {
    const body = document.querySelector('#panel-cuerpo'), out = [], frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    for (const story of BE.D.recorridos) {
      window.__be.seleccionar(BE.parseSel(`recorrido:${story.id}`)); await frame();
      for (let i = 0; i < story.paradas.length; i++) {
        BE.recorridos.irA(i); await frame();
        body.scrollTop = 0;
        const foot = body.getBoundingClientRect().bottom, date = body.querySelector('.parada-cab .be-chrono').getBoundingClientRect();
        if (date.bottom > foot || body.querySelector('.parada-cab h2').getBoundingClientRect().bottom > foot) out.push(`${story.id} ${i + 1}: ${Math.round(date.bottom - foot)} px`);
      }
    }
    return out;
  });
  assert.deepEqual(out, []);
  await page.context().close();
});

test('320 px and large text: the buttons over a stop fit on one row, whole', async () => {
  for (const extraClass of [[], ['be-letra-grande']]) {
    const page = await openApp({ width: 320, height: 700 }, 'sel=recorrido:pedro&paso=5', { touch: true, extraClass });
    const row = await page.evaluate(() => {
      const kids = [...document.querySelector('.recorrido-tools').children].filter((b) => b.checkVisibility());
      return kids.map((b) => { const r = b.getBoundingClientRect(); return { text: b.textContent.trim(), left: r.left, right: r.right, top: r.top, bottom: r.bottom, cut: b.scrollWidth > b.clientWidth + 1 }; });
    });
    assert.ok(row.length >= 2);
    row.forEach((b, i) => {
      assert.ok(!b.cut && b.left >= 0 && b.right <= 320 && b.bottom - b.top >= 44, `${extraClass}: ${JSON.stringify(b)}`);
      if (i) assert.ok(b.left >= row[i - 1].right && b.top < row[i - 1].bottom, `${extraClass}: «${b.text}» is under or over «${row[i - 1].text}»`);
    });
    await page.context().close();
  }
});

test('390 px: leaf and book have a word, the moon is a row of «Estudio» that is kept, and the menu fits', async () => {
  const page = await openApp({ width: 390, height: 844 }, 't=50.3000', { touch: true });
  assert.equal((await page.locator('#inicio .bar-word').innerText()).trim(), 'Inicio');
  assert.equal((await page.locator('.estudio-texto').innerText()).trim(), 'Estudio');
  assert.equal(await page.locator('#reunion-boton').isVisible(), false, 'the moon is on the map');
  await page.locator('#estudio-boton').tap();
  const menu = await page.locator('#estudio-menu').evaluate((m) => ({ rows: [...m.querySelectorAll('[role^="menuitem"]:not([data-idioma])')].filter((x) => x.checkVisibility()).length, over: m.scrollHeight - m.clientHeight, bottom: m.getBoundingClientRect().bottom }));
  assert.ok(menu.rows <= 11 && menu.over <= 1 && menu.bottom <= 844, JSON.stringify(menu));
  const row = page.locator('[data-menu="reunion"]');
  assert.equal(await row.getAttribute('aria-checked'), 'false');
  await row.tap();
  assert.equal(await row.getAttribute('aria-checked'), 'true');
  await page.reload();
  await page.waitForFunction(() => window.BE?.D);
  assert.ok(await page.evaluate(() => document.documentElement.classList.contains('be-reunion')), 'the choice did not survive a reload');
  const wide = await openApp({ width: 1440, height: 900 }, 't=50.3000');
  assert.ok(await wide.locator('#reunion-boton').isVisible());
  await wide.locator('#estudio-boton').click();
  assert.equal(await wide.locator('[data-menu="reunion"]').isVisible(), false);
});

test('390 px: long dates, buttons and words stay inside their card, in both text sizes', async () => {
  const check = async ([hash, box, act]) => {
    for (const extraClass of [[], ['be-letra-grande']]) {
      const page = await openApp({ width: 390, height: 844 }, hash, { touch: true, extraClass });
      if (act) await act(page);
      const out = await page.evaluate((s) => [...document.querySelectorAll(s)].filter((b) => b.checkVisibility()).flatMap((b) => {
        const r = b.getBoundingClientRect(), bad = [];
        if (!r.width) return bad;
        for (const e of b.querySelectorAll('*')) {
          const x = e.getBoundingClientRect();
          if (!x.width || !e.checkVisibility() || e.closest('.sr-only, svg, .portada-mini')) continue;
          if (x.right > r.right + 1 || x.left < r.left - 1) bad.push(`${e.className || e.localName} «${e.textContent.trim().slice(0, 30)}» ${Math.round(x.left)}-${Math.round(x.right)} in ${Math.round(r.left)}-${Math.round(r.right)}`);
          else if (e.matches('.pasaje-tit, .be-card__title, .portada-tarjeta__q') && x.width < 90) bad.push(`a column of ${Math.round(x.width)} px: ${e.textContent}`);
        }
        return bad;
      }), box);
      assert.deepEqual(out, [], `${hash || 'home'} ${extraClass}`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, hash);
      await page.context().close();
    }
  };
  const search = (text) => async (page) => { await page.locator('#portada-q').fill(text); await page.waitForTimeout(300); };
  await Promise.all([['leer=hch-27', '.pasaje-item'], ['sel=recorrido:de-babilonia-a-jerusalen&paso=2', '#panel-cuerpo .be-card'], ['sel=recorrido:de-babilonia-a-jerusalen&paso=8', '#panel-cuerpo .be-card'],
    ['sel=carta:filipenses', '#panel-cuerpo .be-card'], ['leer=hch-16', '#vista-lectura .be-card'], ['portada=1', '.portada-tarjeta'], ['portada=1', '#portada-lista', search('david y goliat')], ['portada=1', '#portada-lista', search('x'.repeat(3000))]].map(check));
});

test('390 px: with large letters the headline and the hint of the start page do not shrink', async () => {
  const page = await openApp({ width: 390, height: 844 }, 'portada=1', { touch: true });
  const lines = () => page.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('#portada-titulo')); return Math.max(...[...r.getClientRects()].map((x) => x.width)); });
  assert.equal(await page.locator('#portada-q').getAttribute('placeholder'), 'Nombre, lugar, suceso o año');
  const before = await lines();
  await page.locator('#portada-letra').tap();
  assert.match(await page.locator('#portada-letra').innerText(), /Letra grande: sí/);
  assert.ok(await lines() >= before, `${await lines()} px, and ${before} before`);
});

test('the credits of the start page leave the week and the open list free, and a notice leaves the card free', async () => {
  for (const width of [820, 768]) {
    const page = await openApp({ width, height: 1180 }, 'portada=1', { touch: true });
    const free = (q) => page.locator(q).evaluateAll((es) => es.filter((e) => e.checkVisibility()).every((e) => { const r = e.getBoundingClientRect(); return [0.02, 0.5, 0.98].every((k) => e.contains(document.elementFromPoint(r.x + r.width * k, r.y + r.height / 2))); }));
    assert.ok(await free('#portada-semana button, #portada-semana a'), `${width}: the week`);
    await page.locator('#portada-q').fill('Corin');
    await page.locator('#portada-lista [data-i]').first().waitFor();
    assert.ok(await free('#portada-lista [data-i]'), `${width}: the list`);
    await page.context().close();
  }
  const page = await openApp({ width: 390, height: 844 }, 'sel=persona:pedro', { touch: true });
  await page.evaluate(() => BE.avisar('Los marineros arrojan a Jonás al mar · c. 844 a.e.c.'));
  const [notice, sheet] = await page.evaluate(() => ['#aviso', '#panel'].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return [r.top, r.bottom]; }));
  assert.ok(notice[1] <= sheet[0] && notice[0] >= 56, `the notice is at ${notice}, the card at ${sheet}`);
});

test('the scale buttons show a whole frame, the bars of a place read at 4.5:1, and the targets have their size', async () => {
  const page = await openApp({ width: 1440, height: 900 }, 't=50.3000');
  const scale = page.locator('.zoom button').nth(2);
  await page.locator('.zoom button').nth(1).focus();
  await page.keyboard.press('Tab');
  const frame = await scale.evaluate((b) => { const c = getComputedStyle(b), clip = getComputedStyle(b.closest('.zoom')).overflow; return { focus: b === document.activeElement, style: c.outlineStyle, offset: parseFloat(c.outlineOffset), width: parseFloat(c.outlineWidth), clip }; });
  assert.ok(frame.focus && frame.style !== 'none' && (frame.clip === 'visible' || frame.offset <= -frame.width), JSON.stringify(frame));
  const now = await openApp({ width: 1440, height: 900 }, 't=-518.5');
  await now.locator('#panel-cuerpo .ahora-kv').waitFor();
  const mouse = await now.evaluate(() => ({ lanes: document.querySelector('.carriles-boton').getBoundingClientRect().height,
    line: parseFloat(getComputedStyle(document.querySelector('.ahora-kv dd')).lineHeight) }));
  assert.ok(mouse.lanes >= 24 && mouse.line >= 24, JSON.stringify(mouse));
  await now.context().close();
  for (const extraClass of [[], ['be-reunion']]) {
    const p = await openApp({ width: 1440, height: 900 }, 'sinc=jerusalen~potencia-medopersa&t=-518.5', { extraClass });
    const low = await p.evaluate(() => {
      const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      const rgb = (s, under) => { c.fillStyle = `rgb(${under})`; c.fillRect(0, 0, 1, 1); c.fillStyle = s; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3); };
      const lum = (v) => { const [r, g, b] = v.map((x) => { const y = x / 255; return y <= .03928 ? y / 12.92 : ((y + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
      const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + .05) / (y + .05); };
      const bad = [];
      for (const e of document.querySelectorAll('#vista-sincronia .sinc-barra')) {
        if (!e.textContent.trim() || !e.checkVisibility()) continue;
        const chain = []; let alpha = 1;
        for (let x = e; x; x = x.parentElement) { chain.unshift(x); alpha *= x === e || e.contains(x) ? +getComputedStyle(x).opacity : 1; }
        let under = [255, 255, 255]; for (const x of chain.slice(0, -1)) under = rgb(getComputedStyle(x).backgroundColor, under);
        const bg = rgb(getComputedStyle(e).backgroundColor, under), mix = (v) => v.map((n, i) => n * alpha + under[i] * (1 - alpha));
        const k = ratio(mix(rgb(getComputedStyle(e).color, bg)), mix(bg));
        if (k < 4.5) bad.push(`${e.textContent.trim().slice(0, 25)} ${k.toFixed(2)}`);
      }
      return bad;
    });
    assert.deepEqual(low, [], String(extraClass));
    await p.context().close();
  }
  const touch = await openApp({ width: 390, height: 844 }, 't=50.3000', { touch: true, line: true });
  const lanes = await touch.evaluate(() => { const b = document.querySelector('.carriles-boton'), r = b.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; let n = 0; for (let d = -40; d <= 40; d++) if (b.contains(document.elementFromPoint(x, y + d))) n++; return n; });
  assert.ok(lanes >= 44, `«Carriles» can be tapped over ${lanes} px`);
  const first = await touch.evaluate(() => { const r = document.querySelector('.carril-rotulo').getBoundingClientRect(), z = document.querySelector('.carriles-boton').getBoundingClientRect(); return !!document.elementFromPoint(z.x + z.width / 2, r.y + 2)?.closest('.carriles-boton'); });
  assert.equal(first, false, 'the zone of «Carriles» covers the first row');
});

test('700x400: the handle makes the sheet taller, then gives back its half height', async () => {
  const page = await openApp({ width: 700, height: 400 }, 'sel=persona:pablo&t=50.3000', { touch: true });
  const height = () => page.evaluate(() => Math.round(document.getElementById('panel').getBoundingClientRect().height));
  const press = async () => { await page.evaluate(() => document.getElementById('hoja-asa').click()); await page.waitForTimeout(400); return height(); };
  const half = await height(), tall = await press(), back = await press();
  assert.ok(tall > half, `from ${half} to ${tall}`);
  assert.equal(back, half);
  await page.context().close();
});

// ---------------------------------------------------------------------------
// The timeline folded to one line on a phone (js/linea.js, «La línea en el teléfono» in css/linea.css)
// ---------------------------------------------------------------------------
const PHONE_390 = { width: 390, height: 844 };
const lineState = (page) => page.evaluate(() => {
  const h = (q) => { const e = document.querySelector(q); return e?.checkVisibility() ? Math.round(e.getBoundingClientRect().height) : 0; };
  const top = (q) => { const e = document.querySelector(q); return e?.checkVisibility() ? e.getBoundingClientRect().top : Infinity; };
  return { line: h('#linea'), text: h('#panel-cuerpo'), map: Math.round(Math.min(top('#panel'), top('#vista-lectura')) - top('#mapa')), reading: h('#vista-lectura'),
    open: BE.lineaAbierta?.() ?? true, t: BE.E.t, focus: document.activeElement.id };
});
/** One finger, in steps, as a phone sends it: the browser decides what is a scroll and what reaches the page. */
async function swipe(page, from, to, steps = 8) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await send('touchStart', ...from);
  for (let i = 1; i <= steps; i++) { await send('touchMove', from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps); await page.waitForTimeout(20); }
  await send('touchEnd');
  await page.waitForTimeout(600);
}
const middle = async (page, q) => { const b = await page.locator(q).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };

test('390: the timeline is one line of 48 px, and what it gives up goes to the card, the reading or the map', async () => {
  for (const [hash, want] of [
    ['t=50.3000', { line: 48, map: 430 }],
    ['sel=persona:pablo&t=50.3000', { line: 48, text: 355, map: 295 }],
    ['sel=parada:segundo-viaje/8', { line: 96, text: 330, map: 270 }],
    ['leer=hch-16', { line: 96, reading: 470 }],
  ]) {
    const page = await openApp(PHONE_390, hash, { touch: true });
    const s = await lineState(page);
    assert.equal(s.line, want.line, `${hash}: height of the line and the bar of what is followed`);
    for (const k of ['text', 'map', 'reading']) if (want[k]) assert.ok(s[k] >= want[k], `${hash}: ${k} is ${s[k]} px, less than ${want[k]}`);
    const c = await page.evaluate(() => {
      const box = (e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height, bottom: r.bottom }; };
      const seen = (q) => [...document.querySelectorAll(q)].filter((e) => e.checkVisibility());
      return { plays: seen('#reproducir, #follow [aria-pressed], #follow .be-play__main').map(box), date: box(document.querySelector('#linea-fecha')), name: document.querySelector('#linea-fecha').getAttribute('aria-label'),
        dots: document.querySelectorAll('#linea-cursor .punto').length, lanes: seen('#linea-filas .m').length, text: document.querySelector('#linea-fecha').textContent.trim() };
    });
    assert.equal(c.plays.length, 1, `${hash}: ${c.plays.length} buttons to play`);
    for (const b of [...c.plays, c.date]) assert.ok(b.w >= 44 && b.h >= 44, `${hash}: a target of ${b.w} x ${b.h}`);
    assert.equal(Math.round(c.date.bottom), 844, 'the line is not at the foot of the screen');
    assert.equal(c.name, `${c.text}: abrir la línea de tiempo`);
    assert.ok(c.dots >= 1, `${hash}: no dots`);
    assert.equal(c.lanes, 0, `${hash}: lanes under the line`);
    await page.context().close();
  }
});

test('390: the line has its height from the first paint, folded or left open last time', async () => {
  for (const saved of [null, '1']) {
    const ctx = await browser.newContext({ viewport: PHONE_390, isMobile: true, hasTouch: true });
    await ctx.addInitScript((v) => {
      if (v) localStorage.setItem('biblical-atlas:pref:linea-abierta', v);
      window.__heights = new Set();
      const look = () => { const e = document.querySelector('#linea'), h = e && Math.round(e.getBoundingClientRect().height); if (h) window.__heights.add(h); requestAnimationFrame(look); };
      look();
    }, saved);
    const page = await ctx.newPage();
    await page.route((url) => !url.href.startsWith(base.slice(0, base.lastIndexOf('/'))), (r) => r.abort());
    await page.goto(`${base}#sel=persona:pablo&t=50.3000`);
    await page.waitForFunction(() => window.__be && document.querySelector('#fecha-valor')?.textContent, null, { timeout: 30000 });
    await page.waitForTimeout(800);
    assert.deepEqual(await page.evaluate(() => [...window.__heights]), [saved ? 422 : 48], saved ? 'left open' : 'folded');
    await ctx.close();
  }
});

test('390: the dots are where «siguiente» goes, for a person and for a journey', async () => {
  for (const [hash, next] of [
    ['sel=persona:pablo&t=50.3000', (page) => page.keyboard.press('Shift+ArrowRight')],
    ['sel=parada:segundo-viaje/8', (page) => page.locator('#follow button').nth(2).tap()],
  ]) {
    const page = await openApp(PHONE_390, hash, { touch: true });
    for (let i = 0; i < 3; i++) {
      const before = await page.evaluate(() => ({ t: BE.E.t, v: [...BE.E.vista], w: document.querySelector('#pista').clientWidth, dots: [...document.querySelectorAll('#linea-cursor .punto')].map((c) => +c.getAttribute('cx')) }));
      await next(page);
      await page.waitForFunction((t) => BE.E.t > t, before.t, { timeout: 4000 });
      await page.waitForTimeout(400);
      const x = ((await page.evaluate(() => BE.E.t)) - before.v[0]) / (before.v[1] - before.v[0]) * before.w;
      if (x > before.w - 5) break;   // the next one was out of the view
      assert.ok(before.dots.some((d) => Math.abs(d - x) <= 7.5), `${hash}, step ${i + 1}: it went to ${x.toFixed(1)} px, and the dots are at ${before.dots}`);
    }
    await page.context().close();
  }
});

test('390: a tap and a drag on the dots move the date; pulling the line up opens it and leaves the date', async () => {
  const page = await openApp(PHONE_390, 'sel=persona:pablo&t=50.3000', { touch: true });
  const b = await page.locator('#pista').boundingBox(), y = b.y + b.height / 2, start = await lineState(page);
  await page.touchscreen.tap(b.x + b.width * 0.75, y);
  await page.waitForTimeout(600);
  const tapped = await lineState(page);
  assert.ok(tapped.t > start.t, 'the tap did not move the date');
  await swipe(page, [b.x + b.width * 0.7, y], [b.x + b.width * 0.3, y]);
  const dragged = await lineState(page);
  assert.notEqual(dragged.t, tapped.t, 'the drag did not move the date');
  assert.equal(dragged.open, false, 'a drag along the line opened it');
  await swipe(page, [b.x + b.width * 0.2, y], [b.x + b.width * 0.2 + 3, y - 90]);
  const pulled = await lineState(page);
  assert.deepEqual([pulled.open, pulled.t], [true, dragged.t], 'pulled up: open, with the same date');
  const bar = await page.locator('.linea-barra').boundingBox();
  await swipe(page, [bar.x + bar.width * 0.55, bar.y + 24], [bar.x + bar.width * 0.55 + 3, bar.y + 120]);
  const back = await lineState(page);
  assert.deepEqual([back.open, back.line, back.t], [false, 48, dragged.t], 'pulled down: one line again');
});

test('390: the date opens the timeline on the row of what is chosen, the arrow and Escape close it, and the phone remembers', async () => {
  for (const [hash, height] of [['sel=persona:moises&t=-1512.2', 422], ['sel=parada:segundo-viaje/8', 470]]) {
    const page = await openApp(PHONE_390, hash, { touch: true });
    await page.locator('#linea-fecha').tap();
    await page.waitForTimeout(700);
    const s = await lineState(page);
    assert.deepEqual([s.open, s.line, s.focus], [true, height, 'linea-alto'], hash);
    assert.match(await page.locator('#linea-alto').getAttribute('aria-label'), /^Plegar la línea de tiempo$/);
    const row = await page.evaluate(() => {
      const body = document.querySelector('#linea-cuerpo').getBoundingClientRect(), head = document.querySelector('.linea-cabeza').getBoundingClientRect();
      const sel = BE.selTexto(BE.E.sel), flag = document.querySelector('#linea-cursor .cursor-bandera').getBoundingClientRect();
      const own = [...document.querySelectorAll('#linea-filas .carril:not([hidden])')].filter((c) => c.querySelector(`.m[data-sel="${CSS.escape(sel)}"]`) || (/^persona:/.test(sel) && c.textContent.includes(BE.nombreSel(BE.E.sel))));
      return { rows: own.map((c) => { const r = (c.querySelector(`.m[data-sel="${CSS.escape(sel)}"]`) || c).getBoundingClientRect(); return r.bottom > head.bottom + 8 && r.top < body.bottom - 8; }), date: flag.left >= 0 && flag.right <= innerWidth };
    });
    assert.ok(row.rows.includes(true), `${hash}: the row of what is chosen is not in view`);
    assert.equal(row.date, true, `${hash}: the date is not in view`);
    await page.reload();
    await page.waitForFunction(() => window.__be && BE.lineaAbierta(), null, { timeout: 30000 });
    await page.waitForTimeout(500);
    await page.locator('#linea-alto').tap();
    await page.waitForTimeout(500);
    const closed = await lineState(page);
    assert.deepEqual([closed.open, closed.focus], [false, 'linea-fecha'], hash);
    await page.locator('#linea-fecha').focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => BE.lineaAbierta());
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !BE.lineaAbierta());
    assert.equal((await lineState(page)).focus, 'linea-fecha');
    assert.ok(await page.evaluate(() => BE.E.sel), 'Escape also let go of what was chosen');
    await page.context().close();
  }
});

test('390: with the timeline open, raising the card folds it: by its handle and by its whole top row', async () => {
  for (const how of ['tap', 'handle', 'row']) {
    const page = await openApp(PHONE_390, 'sel=persona:pablo&t=50.3000', { touch: true, line: true });
    const low = (await lineState(page)).text;
    if (how === 'tap') { await page.locator('#hoja-asa').tap(); await page.waitForTimeout(600); }
    else {
      const [x, y] = how === 'handle' ? await middle(page, '#hoja-asa') : await page.locator('.sobre-hoja').boundingBox().then((b) => [b.x + b.width * 0.45, b.y + b.height * 0.7]);
      await swipe(page, [x, y], [x, y - 60]);
    }
    const s = await lineState(page);
    assert.equal(s.open, false, `${how}: the timeline stayed open`);
    assert.ok(s.text >= low + 200, `${how}: the text went from ${low} to ${s.text} px`);
    await page.context().close();
  }
});

test('turning the phone, a desktop and a tablet keep the timeline they had', async () => {
  const page = await openApp({ width: 667, height: 375 }, 'sel=persona:pablo&t=50.3000', { touch: true });
  assert.equal((await lineState(page)).line, 48);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForFunction(() => document.querySelector('#linea-filas .m'));
  assert.deepEqual([(await lineState(page)).line, await page.locator('#linea-fecha').isVisible(), await page.locator('.linea-barra').isVisible()], [132, false, true]);
  await page.setViewportSize(PHONE_390);
  await page.waitForTimeout(500);
  assert.equal((await lineState(page)).line, 48);
  for (const [w, h, touch] of [[1440, 900, false], [768, 1024, true]]) {
    const wide = await openApp({ width: w, height: h }, 'sel=persona:pablo&t=50.3000', { touch });
    assert.equal(await wide.locator('#linea-fecha').isVisible(), false, `${w}`);
    assert.ok(await wide.locator('#linea-filas .m').count() > 0 && await wide.locator('#linea-menu-boton').isVisible(), `${w}: the full timeline`);
    await wide.context().close();
  }
});

test('390: the dots stand out from the line, in the light and in the dark', async () => {
  for (const extraClass of [[], ['be-reunion']]) {
    const page = await openApp(PHONE_390, 'sel=persona:pablo&t=50.3000', { touch: true, extraClass });
    const low = await page.evaluate(() => {
      const c = document.createElement('canvas').getContext('2d');
      const lum = (s) => { c.fillStyle = s; c.fillRect(0, 0, 1, 1); const [r, g, b] = [...c.getImageData(0, 0, 1, 1).data].map((x) => { const y = x / 255; return y <= 0.03928 ? y / 12.92 : ((y + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const under = lum(getComputedStyle(document.querySelector('#linea')).backgroundColor);
      return ['.punto:not(.punto--ya)', '.punto--ya', '.punto--aqui'].map((q) => { const l = lum(getComputedStyle(document.querySelector(`#linea-cursor ${q}`)).fill); return (Math.max(l, under) + 0.05) / (Math.min(l, under) + 0.05); }).filter((k) => k < 3);
    });
    assert.deepEqual(low, [], String(extraClass));
    await page.context().close();
  }
});

const savedLine = (page) => page.evaluate(() => [localStorage.getItem('biblical-atlas:pref:linea-abierta'), sessionStorage.getItem('biblical-atlas:marco:linea')]);

test('390: Escape closes «¿Quién había en un lugar?» first, and leaves the timeline under it open', async () => {
  const page = await openApp(PHONE_390, 'sel=persona:pablo&t=50.3000', { touch: true, line: true });
  await page.locator('#linea-menu-boton').tap();
  await page.locator('#linea-menu [data-linea="sincronia"]').tap();
  await page.locator('#vista-sincronia').waitFor();
  // The keyboard is still in the timeline, outside of the window over it.
  assert.equal(await page.evaluate(() => document.querySelector('#linea').contains(document.activeElement) && !document.querySelector('#vista-sincronia').contains(document.activeElement)), true);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  assert.deepEqual([await page.locator('#vista-sincronia').isVisible(), (await lineState(page)).open, (await savedLine(page))[0]], [false, true, '1']);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  assert.deepEqual([(await lineState(page)).open, (await savedLine(page))[0]], [false, '0'], 'the second Escape folds the line');
});

test('390: the arrow keys on the arrow of the timeline do not change its height', async () => {
  const page = await openApp(PHONE_390, 'sel=persona:pablo&t=50.3000', { touch: true, line: true });
  await page.locator('#linea-alto').focus();
  for (const key of ['ArrowDown', 'ArrowUp', 'Home']) await page.keyboard.press(key);
  await page.waitForTimeout(400);
  const keys = await lineState(page);
  assert.deepEqual([keys.open, keys.line, await savedLine(page)], [true, 422, ['1', null]]);
});

test('390: pulling the arrow of the timeline down folds it, and saves no height for the wide screen', async () => {
  const page = await openApp(PHONE_390, 'sel=persona:pablo&t=50.3000', { touch: true, line: true });
  const [x, y] = await middle(page, '#linea-alto');
  await swipe(page, [x, y], [x, y + 90]);
  const pulled = await lineState(page);
  assert.deepEqual([pulled.open, pulled.line, await savedLine(page)], [false, 48, ['0', null]], 'pulled down');
  await openLine(page);
  assert.equal((await lineState(page)).line, 422, 'opened again');
});

for (const [what, between, want] of [
  ['gives the timeline back', async () => {}, { open: true, line: 422 }],
  ['leaves the timeline as the reader put it meanwhile', async (page) => { await openLine(page); await page.locator('#linea-alto').tap(); await page.waitForTimeout(500); }, { open: false, line: 48 }],
  ['does not enlarge the timeline of a phone turned meanwhile', async (page) => { await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(500); }, { open: false, line: 132 }],
]) test(`390: closing «Ahora mismo» ${what}`, async () => {
  const page = await openApp(PHONE_390, 't=50.3000', { touch: true, line: true });
  await page.locator('#ahora-boton').tap();
  await page.waitForTimeout(500);
  assert.equal((await lineState(page)).open, false, '«Ahora mismo» did not fold the line');
  await between(page);
  await page.locator('#vista-ahora [data-ahora="cerrar"]').tap();
  await page.waitForTimeout(500);
  const s = await lineState(page);
  assert.deepEqual({ open: s.open, line: s.line }, want);
});

test('390: with a second finger on the folded line, the first one still opens it and the date goes back', async () => {
  for (const lifted of [false, true]) {
    const page = await openApp(PHONE_390, 'sel=persona:pablo&t=50.3000', { touch: true });
    const b = await page.locator('#pista').boundingBox(), y = b.y + b.height / 2, start = await lineState(page);
    const first = { x: b.x + b.width * 0.3, y, id: 1 }, second = { x: b.x + b.width * 0.8, y, id: 2 };
    const cdp = await page.context().newCDPSession(page);
    const send = async (type, touchPoints) => { await cdp.send('Input.dispatchTouchEvent', { type, touchPoints }); await page.waitForTimeout(40); };
    await send('touchStart', [first]);
    await send('touchStart', [first, second]);
    const rest = lifted ? [] : [second];
    if (lifted) await send('touchEnd', [second]);   // the finger that goes
    for (let dy = 15; dy <= 90; dy += 15) await send('touchMove', [{ ...first, y: y - dy }, ...rest]);
    await send('touchEnd', []);
    await page.waitForTimeout(600);
    const s = await lineState(page);
    assert.deepEqual([s.open, s.t], [true, start.t], lifted ? 'the second finger was lifted before' : 'the second finger stayed');
    await page.context().close();
  }
});

test('390: a date with nothing chosen opens the map near its places, not at the whole Mediterranean', async () => {
  const zooms = await Promise.all([['t=50.3000', 4.2], ['t=33.2', 5], ['t=-520', 5], ['t=-1000', 4.5]].map(async ([hash, least]) => {
    const page = await openApp(PHONE_390, hash, { touch: true });
    await page.waitForFunction(() => window.__be?.map?.loaded(), null, { timeout: 30000 });
    await page.waitForTimeout(1200);
    return [hash, least, await page.evaluate(() => window.__be.map.getZoom())];
  }));
  assert.deepEqual(zooms.filter(([, least, zoom]) => zoom < least - 0.01), []);
});

const lineIs = (page, px) => page.waitForFunction((h) => Math.round(document.querySelector('#linea').getBoundingClientRect().height) === h, px);
const closeNow = (page) => page.locator('#vista-ahora [data-ahora="cerrar"]').tap();

for (const line of [true, false]) test(`390: «Ahora mismo» also folds «¿Quién había en un lugar?», and closing it gives back what was open (line ${line ? 'open' : 'folded'} before)`, async () => {
  const page = await openApp(PHONE_390, line ? 't=50.3000' : 't=50.3000&sinc=jerusalen~', { touch: true, line });
  if (line) {
    await page.locator('#linea-menu-boton').tap();
    await page.locator('#linea-menu [data-linea="sincronia"]').tap();
  }
  page.setDefaultTimeout(30000);
  const sync = page.locator('#vista-sincronia'), saved = await savedLine(page);
  const back = async (when) => {
    await closeNow(page);
    await lineIs(page, 422).catch(() => assert.fail(`${when}: the height does not come back`));
    assert.deepEqual([await sync.isVisible(), await page.evaluate(() => BE.lineaAbierta()), await savedLine(page)], [true, line, saved], when);
  };
  await sync.waitFor();
  await page.locator('#ahora-boton').tap();
  await lineIs(page, 48).catch(() => assert.fail('the timeline keeps its height under «Ahora mismo»'));
  assert.deepEqual([await sync.isVisible(), await page.evaluate(() => document.querySelector('#linea-cuerpo').inert)], [false, false], 'the folded line is in use');
  await back('closed');
  await page.locator('#ahora-boton').tap();
  await lineIs(page, 48);
  await page.waitForFunction(() => /ahora=1/.test(location.hash) && /sinc=/.test(location.hash));
  await page.reload();
  await page.waitForFunction(() => window.__be && document.querySelector('#vista-ahora').checkVisibility(), null, { timeout: 30000 });
  await lineIs(page, 48).catch(() => assert.fail('loaded again, the timeline is not folded'));
  await back('closed after loading again');
});

for (const byAddress of [false, true]) test(`390: another address with «Ahora mismo» keeps the timeline folded, and closing it opens the one ${byAddress ? 'of the address' : 'left open'}`, async () => {
  const page = await openApp(PHONE_390, byAddress ? 't=50.3000&linea=grande' : 't=50.3000', { touch: true, line: !byAddress });
  page.setDefaultTimeout(30000);
  await lineIs(page, 422);
  await page.locator('#ahora-boton').tap();
  await lineIs(page, 48);
  await page.waitForFunction(() => /ahora=1/.test(location.hash));
  await page.evaluate(() => { location.hash = location.hash.replace(/t=[^&]+/, 't=51.2000'); });
  await page.waitForFunction(() => Math.abs(BE.E.t - 51.2) < 0.001);
  assert.deepEqual([(await lineState(page)).line, await page.locator('#vista-ahora').isVisible()], [48, true]);
  await closeNow(page);
  await lineIs(page, 422).catch(() => assert.fail('the timeline does not come back'));
});

test('a phone turned with a finger on the folded line does not make the timeline tall', async () => {
  const page = await openApp(PHONE_390, 't=50.3000', { touch: true });
  const [x, y] = await middle(page, '#pista'), cdp = await page.context().newCDPSession(page);
  const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  await page.evaluate(() => { window.__moves = 0; addEventListener('pointermove', () => { window.__moves++; }, true); });
  await send('touchStart', [{ x, y, id: 1 }]);
  await page.setViewportSize({ width: 844, height: 390 });
  await lineIs(page, 132);
  for (let d = 30; d <= 90; d += 30) await send('touchMove', [{ x, y: 300 - d, id: 1 }]);
  await page.waitForFunction(() => window.__moves > 0);
  await send('touchEnd', []);
  await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
  assert.deepEqual(await page.evaluate(() => [document.querySelector('#app').classList.contains('linea-grande'), Math.round(document.querySelector('#linea').getBoundingClientRect().height)]), [false, 132]);
});

test('390: the dot of a stop with a stay is on the date that going to the stop gives', async () => {
  const page = await openApp(PHONE_390, 'sel=parada:segundo-viaje/8&v=6', { touch: true });
  // The longest stay of the journey: its middle is the farthest from its start.
  const k = await page.evaluate(() => { const ps = BE.P.filter((s) => s.viaje.id === 'segundo-viaje').sort((a, b) => a.p.orden - b.p.orden); return ps.indexOf(ps.reduce((a, s) => (s.b - s.a > a.b - a.a ? s : a))); });
  await page.evaluate((i) => BE.follow.go(i), k);
  await page.waitForFunction((i) => BE.follow.now.at === i && !BE.sucio.linea && !BE.sucio.cursor, k);
  const off = await page.evaluate(() => {
    const [a, b] = BE.E.vista, w = document.querySelector('#pista').clientWidth, x = ((BE.E.t - a) / (b - a)) * w;
    return Math.min(...[...document.querySelectorAll('#linea-cursor .punto')].map((c) => Math.abs(+c.getAttribute('cx') - x)));
  });
  assert.ok(off <= 7.5, `the nearest dot is ${off.toFixed(1)} px from the date`);
});

test('390x844 with the timeline open: the low card says whose it is, cut with an ellipsis, and a screen reader hears it once', async () => {
  const page = await openApp({ width: 390, height: 844 }, 'sel=persona:pablo&t=50.3000', { touch: true, line: true });
  const read = () => page.evaluate(() => {
    const el = document.querySelector('.low-name'), r = el?.getBoundingClientRect(), close = document.querySelector('#panel .cerrar-ficha')?.getBoundingClientRect(), body = document.querySelector('#panel-cuerpo').getBoundingClientRect();
    return el && { text: el.textContent, title: document.querySelector('#panel-cuerpo .be-card__title').textContent.trim(), cut: el.scrollWidth > el.clientWidth, ellipsis: getComputedStyle(el).textOverflow, oneLine: el.offsetHeight < 32, inside: r.width > 40 && r.top >= body.top - 1 && r.bottom <= body.bottom + 1, clear: !close || r.right <= close.left };
  });
  const short = await read();
  assert.deepEqual(short, { text: 'Pablo', title: 'Pablo', cut: false, ellipsis: 'ellipsis', oneLine: true, inside: true, clear: true });
  const id = await page.evaluate(() => [...BE.D.eventos].sort((a, b) => b.titulo.length - a.titulo.length)[0].id);
  await page.evaluate((x) => BE.seleccionar({ tipo: 'evento', id: x }), id);
  await page.waitForFunction(() => document.querySelector('.low-name')?.textContent.length > 50 && !document.querySelector('#panel-cuerpo[aria-busy]'));
  const long = await read();
  assert.equal(long.text, long.title);
  assert.deepEqual({ ...long, text: '', title: '' }, { text: '', title: '', cut: true, ellipsis: 'ellipsis', oneLine: true, inside: true, clear: true });
  // The accessibility tree holds the whole name once: in the heading of the card.
  const heard = (await page.locator('#panel-cuerpo').ariaSnapshot()).split('\n').filter((l) => l.includes(long.title) && !/^\s*- button/.test(l));   // the pencil says what its note is about
  assert.equal(heard.length, 1, heard.join('\n'));
  assert.match(heard[0], /heading/);
  await page.emulateMedia({ media: 'print' });
  assert.equal(await page.locator('.low-name').isVisible(), false, 'on paper the title is there once');
  await page.emulateMedia({ media: 'screen' });
  // With the timeline folded the card is high and shows its own title: the row is the one of always.
  await page.evaluate(() => document.documentElement.classList.add('be-linea-plegada'));
  assert.equal(await page.locator('.low-name').isVisible(), false);
});

// ---------------------------------------------------------------------------
// Open, the timeline leaves the card 49 px: the text and the quiz of a story could not be read
// ---------------------------------------------------------------------------
const savedOpen = (page) => page.evaluate(() => localStorage.getItem('biblical-atlas:pref:linea-abierta'));
const openIs = (page, on) => page.waitForFunction((x) => BE.lineaAbierta() === x && (x || document.querySelector('#linea').offsetHeight < 100), on, { timeout: 15000 });
const cardHeight = (page) => page.evaluate(() => document.querySelector('#panel-cuerpo').offsetHeight);
/** The map with the timeline opened by hand. */
async function withLineOpen(hash) {
  const page = await openApp(PHONE_390, hash, { touch: true });
  page.setDefaultTimeout(30000);
  await page.locator('#linea-fecha').tap();
  await openIs(page, true);
  return page;
}
test('390: a guided story chosen with the timeline open starts folded, and opened again it stays open from stop to stop and on a reload', async () => {
  const page = await withLineOpen('sel=persona:pablo&t=50.3000');
  await page.evaluate(() => BE.seleccionar({ tipo: 'recorrido', id: 'de-babilonia-a-jerusalen' }));
  await page.waitForFunction(() => !document.querySelector('#follow').hidden);
  await openIs(page, false);
  assert.ok(await cardHeight(page) > 300, `the card has ${await cardHeight(page)} px`);
  assert.equal(await savedOpen(page), '1', 'folding for a story is not a choice of the reader');
  await page.locator('#linea-fecha').tap();
  await openIs(page, true);
  await page.locator('#follow [data-follow="1"]').tap();
  await page.waitForFunction(() => /paso=2/.test(location.hash));
  // One of its cards, and the way back to the story with the bar.
  await page.evaluate(() => BE.seleccionar({ tipo: 'lugar', id: 'babilonia' }));
  await page.waitForFunction(() => /sel=lugar/.test(location.hash));
  assert.equal(await page.evaluate(() => BE.lineaAbierta()), true, 'choosing a place folded it');
  await page.locator('#follow [data-follow="1"]').tap();
  await page.waitForFunction(() => /sel=recorrido/.test(location.hash));
  assert.equal(await page.evaluate(() => BE.lineaAbierta()), true, 'the next stop folded it');
  await page.reload();
  await page.waitForFunction(() => window.__be && document.querySelector('#follow') && !document.querySelector('#follow').hidden);
  await openIs(page, true);
});
test('390: a chapter and the reading of a week start with the timeline folded, and the next chapter leaves it as it is', async () => {
  const page = await withLineOpen('sel=persona:pablo&t=50.3000');
  for (const start of [() => BE.lectura.abrir('hch-16'), () => BE.lectura.abrirTramo('eze', 7, 8)]) {
    await page.evaluate(start);
    await openIs(page, false);
    await page.locator('#linea-fecha').tap();
    await openIs(page, true);
  }
  await page.evaluate(() => BE.lectura.abrir('eze-9'));
  await page.waitForFunction(() => /leer=eze-9/.test(location.hash));
  assert.equal(await page.evaluate(() => BE.lineaAbierta()), true);
});
test('390: «Inicio» folds the timeline, and a story opened from there starts folded', async () => {
  const page = await withLineOpen('sel=persona:pablo&t=50.3000');
  await page.locator('#inicio').tap();
  await page.waitForFunction(() => BE.portada.abierta);
  await openIs(page, false);
  await page.locator('#vista-portada a[href^="#sel=recorrido:"]').first().tap();
  await page.waitForFunction(() => !document.querySelector('#follow').hidden);
  await openIs(page, false);
  assert.ok(await cardHeight(page) > 300, `the card has ${await cardHeight(page)} px`);
});
test('390: left open last time, a story or the week opened from the start page starts folded, also when tapped before the data', async () => {
  for (const [early, link] of [[false, 'a[href^="#sel=recorrido:"]'], [false, '[data-p="semana"]'], [true, '[data-p="semana"]']]) {
    const ctx = await browser.newContext({ viewport: PHONE_390, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    await ctx.addInitScript(() => localStorage.setItem('biblical-atlas:pref:linea-abierta', '1'));
    const page = await ctx.newPage();
    page.setDefaultTimeout(30000);
    let give;
    const later = new Promise((ok) => { give = ok; });
    await page.route((url) => !url.href.startsWith(base.slice(0, base.lastIndexOf('/'))), (r) => r.abort());
    if (early) await page.route(/\/data\.[^/]*js(on)?(\?|$)/, async (r) => { await later; await r.continue(); });
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    if (!early) await page.waitForFunction(() => window.__be);
    await page.waitForSelector(`#vista-portada ${link}`, { state: 'attached' });
    await page.evaluate((q) => document.querySelector(`#vista-portada ${q}`).click(), link);
    if (early) { assert.equal(await page.evaluate(() => !!window.__be), false, 'the data were there already'); give(); }
    await page.waitForFunction(() => window.__be && !document.querySelector('#follow').hidden, null, { timeout: 30000 });
    await openIs(page, false);
    await ctx.close();
  }
});
test('390: left open last time, a shared link to a stop of a story or to a chapter starts folded; a reload, Back and Forward keep what the reader has', async () => {
  for (const [first, second] of [['sel=recorrido:pedro&paso=2', 'leer=hch-16'], ['leer=hch-16', 'sel=recorrido:pedro&paso=1']]) {
    const ctx = await browser.newContext({ viewport: PHONE_390, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    await ctx.addInitScript(() => localStorage.setItem('biblical-atlas:pref:linea-abierta', '1'));
    const page = await ctx.newPage();
    page.setDefaultTimeout(30000);
    await page.route((url) => !url.href.startsWith(base.slice(0, base.lastIndexOf('/'))), (r) => r.abort());
    const at = (hash) => page.waitForFunction((h) => window.__be && h.split('&').every((x) => location.hash.includes(x)) && (h.startsWith('leer') ? !document.querySelector('#vista-lectura').hidden : BE.recorridos.pasoDe('pedro') === +h.at(-1) - 1 && !document.querySelector('#follow').hidden), hash);
    const open = () => page.evaluate(() => BE.lineaAbierta());
    await page.goto(`${base}#${first}`, { waitUntil: 'domcontentloaded' });
    await at(first);
    await openIs(page, false);
    const room = await page.evaluate((q) => document.querySelector(q).offsetHeight, first.startsWith('leer') ? '#vista-lectura' : '#panel-cuerpo');
    assert.ok(room > 300, `${first}: ${room} px to read in`);
    assert.equal(await savedOpen(page), '1', 'folding for a link is not a choice of the reader');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await at(first);
    await openIs(page, true);
    // Another link opened in the same tab.
    await page.evaluate((h) => { location.hash = h; }, second);
    await at(second);
    await openIs(page, false);
    await page.locator('#linea-fecha').tap();
    await openIs(page, true);
    await page.goBack();
    await at(first);
    assert.equal(await open(), true, `Back to ${first} folded it`);
    await page.goForward();
    await at(second);
    assert.equal(await open(), true, `Forward to ${second} folded it`);
    await ctx.close();
  }
});
test('390: a link shared with the timeline open starts folded too, when it opens the page and in a tab that was open; a reload and Back keep it open', async () => {
  const [story, chapter] = ['sel=recorrido:pedro&paso=2&linea=grande', 'leer=hch-16&linea=grande'];
  for (const [first, second] of [[story, chapter], [chapter, story]]) {
    const page = await openApp(PHONE_390, first, { touch: true });
    const shown = (h) => page.waitForFunction((x) => (x ? !document.querySelector('#vista-lectura').hidden : !document.querySelector('#follow').hidden && document.querySelector('#vista-lectura').hidden), h === chapter);
    await shown(first);
    await openIs(page, false);
    await page.locator('#linea-fecha').tap();
    await openIs(page, true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__be);
    await shown(first);
    await openIs(page, true);
    await page.evaluate((h) => { location.hash = h; }, second);
    await shown(second);
    await openIs(page, false);
    await page.locator('#linea-fecha').tap();
    await openIs(page, true);
    await page.goBack();
    await shown(first);
    await openIs(page, true);
    await page.context().close();
  }
});
test('390: an address folds the timeline also with the colon written «%3A», and a broken «%» in it does no harm', async () => {
  const page = await openApp(PHONE_390, 'sel=persona:pablo&t=50.3000', { touch: true });
  const left = await page.evaluate(() => Object.fromEntries(['#sel=recorrido:pedro&paso=1', '#sel=recorrido%3Apedro&paso=1', '#t=30&sel=recorrido%3apedro', '#leer=hch-16', '#q=100%&sel=recorrido%3Apedro', '#sel=persona%3Apablo', '#q=100%'].map((href) => {
    BE.ponerGrande(true, true);
    BE.foldLineFor(href);
    return [href, BE.lineaAbierta()];
  })));
  assert.deepEqual(left, { '#sel=recorrido:pedro&paso=1': false, '#sel=recorrido%3Apedro&paso=1': false, '#t=30&sel=recorrido%3apedro': false, '#leer=hch-16': false, '#q=100%&sel=recorrido%3Apedro': false, '#sel=persona%3Apablo': true, '#q=100%': true });
});
test('390: choosing a person or a place with the timeline open leaves it open', async () => {
  const page = await withLineOpen('sel=persona:pablo&t=50.3000');
  for (const sel of ['persona:pedro', 'lugar:corinto']) {
    await page.evaluate((s) => BE.seleccionar(BE.parseSel(s)), sel);
    await page.waitForFunction((s) => location.hash.includes(s), sel);
    assert.equal(await page.evaluate(() => BE.lineaAbierta()), true, sel);
  }
});
