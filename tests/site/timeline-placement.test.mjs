// Where the timeline places events and people (bead be-64b.10), tested in a real headless browser through what the
// site exposes on window.BE and through the flag of the timeline cursor.
//
//  - Every event of Acts that one of its travellers lives at a stop of his journeys is placed while he is at that stop,
//    not on the road between two stops (the six events of Philippi, the Areopagus, Elymas, the visit to Cephas). Only
//    stops at a place with a point count, and for anyone but Paul (whose stops follow the account) only a stop that
//    tells a verse of the event.
//  - A stop the data gives as one moment is stretched to hold its events by days, not months, and the stretched part
//    is shown as estimated.
//  - Nobody is placed after his death, except by an event that names him (a burial, the risen Jesus), and Jesus is
//    nowhere after the ascension.
//  - The events of each series (orden_relato) come in the order of the account, and an event with «tras» comes after
//    its target, measured on the window where the target was placed.
//  - A second person with journeys takes only the events that land on his stops, and a «tras» that points at an event
//    left with its whole year moves only its own event (both on data changed in a temporary copy).
//  - An event whose window is its own date is not «estimated»; one placed in a part of its exact year is.
//  - Outside Acts, events and letters fall where the code before this change put them, except the changes listed in
//    EXPECTED_CHANGES. This one is a record of this change only: it runs the code of REFERENCE_REV on today's data,
//    and that code reads the data keys in Spanish. Delete it or pin it again when the schema migration renames them.
//    It compares only the events and letters that existed at REFERENCE_REV. One added later (a new book, a new event
//    of an old book) was never placed by that code, so where that code would put it records nothing about this change,
//    and every new book turned the record red (Judges: 59 events). The added ones still take part in the placement:
//    if one of them moves an event or letter that existed then, the record fails.
//    It skips itself, with a message, where git does not have REFERENCE_REV (a shallow clone, a source archive).
//  - Nobody stands where an event only names him. A stop is held by the events that happen at it, not by those that name
//    it; a jump back in the account does not undo the order of the rest; the events of one day share that day in order;
//    an act of unknown date inside decades is one year long; a stay dated by years starts when the person arrives. These
//    five run trayectorias.js in node:vm on a few made-up events, without the page.
//  - At the moment of every event, the people it places are at its place. On the page, Jonah is not in Nineveh while he is
//    at sea, nor Solomon and Hiram in Ophir while their ships sail.
//  - «Ahora mismo» does not count days or months from a date of which only the year is known.
//  - During the baptism of Lydia the flag says Paul is in Philippi, on a desktop and on a phone.
//
// Run from the repository root, one browser at a time:
//   node --test --test-concurrency=1 tests/site/timeline-*.test.mjs
// Needs BE_DATA_FILE or python3 with requirements.txt, git for the record test, and
// playwright-core with a Chromium: either importable, or PLAYWRIGHT_MODULE_DIR=<a node_modules directory that holds
// it>. CHROME_PATH picks another Chromium binary.
// BE_ROOT=<a checkout> tests that checkout's data and site instead of this one (the control).
// These tests read the keys of the compiled data.json (orden_relato, personas, fecha, viajes, paradas), which stay in
// Spanish after the schema migration (`compiled` in scripts/migration/map.yaml); they never read data/ directly.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { sourceIndex } from './source-index.mjs';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { fixtureData } from './fixture-data.mjs';
import { ROUTES } from './route-events.mjs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.BE_ROOT ? path.resolve(process.env.BE_ROOT) : path.resolve(HERE, '../..');
// The last main commit before this change; its site/js/trayectorias.js is the reference for the placements outside Acts.
const REFERENCE_REV = process.env.BE_REFERENCE_REV || 'c150bd3';
const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 430, height: 932 }, isMobile: true, hasTouch: true };
// How long a page may take to start and paint its first frame. These tests wait for the state they read (the data, the
// card, the flag), never for a fixed time; this is only when they give up. With the map drawn by SwiftShader on the CPU,
// the first frame after the data came 10 s later on a loaded machine, and the flag of the baptism of Lydia was never read.
const BOOT = 60000;

// Events and letters outside Acts that this change moves, and why. 1: a «tras» of the same series bounded the whole
// group with the raw date of its target, so the group did not fit and fell back to its dates. 2: Paul was drawn on
// the road while they happened at a stop of one moment. 3: the window differed from the event's own date only by the
// cut at its end, so it no longer counts as moved by the account (it keeps its date and is not «estimated»).
// 4: Gálatas anchored the event to c. 49 by the study note on Gál 2:12 (commit c6bf8f0).
// 5: a book put a neighbour of the same series inside the event's year, so the event takes a part of that year.
// 6: the events of one day, month or year share it in the order of the account, a jump back or ahead no longer puts
// the whole group back on its dates, and an act known only within decades takes one year.
// 7: the events told at one stop share its stay in the order of the account, and the split of the kingdom falls in the
// months its journey gives it.
// 8: the account says how much time passes since the event before (narrative_order.elapsed), or one more event shares
// its years.
// 9: the event leaves its people the time to walk to it or from it, or its share of the year gives room to that walk.
// 10: its own date names the days the account gives, where it only named the month, or its text names a part of the year.
// 11: it shares its stretch with events of 10, which now end with the winter: it takes a slightly shorter part of it.
// Only events and letters that existed at REFERENCE_REV are listed: the record compares no other.
const EXPECTED_CHANGES = {
  'evento:creacion-de-eva': 1, 'evento:pecado-de-adan-y-eva': 1, 'evento:juicio-en-eden': 1, 'evento:expulsion-del-eden': 1,
  'evento:nacimiento-de-cain': 1, 'evento:ofrendas-de-cain-y-abel': 1, 'evento:cain-mata-a-abel': 1, 'evento:cain-edifica-enoc': 1,
  'evento:poema-de-lamec': 1, 'evento:nacimiento-de-set': 1, 'evento:nacimiento-de-noe': 1,
  'evento:angeles-toman-esposas': 1, 'evento:dios-fija-120-anos': 1,
  'evento:nemrod-funda-su-reino-en-sinar': 1, 'evento:noe-sale-del-arca': 1, 'evento:pacto-con-noe': 1,
  'evento:noe-maldice-a-canaan': 1, 'evento:torre-de-babel': 1, 'evento:nemrod-edifica-en-asiria': 1,
  'evento:anuncio-a-maria': 1, 'evento:maria-visita-a-elisabet': 1,
  'evento:nacimiento-de-juan-el-bautista': 1, 'evento:jose-lleva-a-maria-a-su-casa': 1, 'evento:envio-de-los-setenta': 1,
  'evento:buen-samaritano-y-casa-de-marta': 1, 'evento:en-casa-de-marta-y-maria': 1, 'evento:oracion-modelo-y-amigo-insistente': 1,
  'evento:dedo-de-dios-y-senal-de-jonas': 1, 'evento:come-con-un-fariseo': 1, 'evento:rico-insensato-y-mayordomo-fiel': 1,
  'evento:mujer-encorvada-y-grano-de-mostaza': 1,
  'evento:tito-trae-noticias-de-corinto': 2, 'evento:segundo-encierro-en-roma': 2, 'carta:2-corintios': 2, 'carta:2-timoteo': 2,
  'evento:hombres-de-ezequias-copian-proverbios-de-salomon': 3,
  'evento:pablo-corrige-a-pedro-en-antioquia': 4,
  // 2 Reyes gave these a series (2-reyes): the «tras» of Ahaz in Damascus (2Re 16) bounded its old group (1), and
  // Jehoiakim differs only by the cut at its end (3).
  'evento:elias-llevado-en-la-tempestad': 1, 'evento:jehu-acaba-con-la-casa-de-acab': 1, 'evento:atalia-usurpa-el-trono': 1,
  'evento:jehoas-coronado': 1, 'evento:jehoiaquim-vasallo-de-babilonia': 3,
  // Jeremías gave the commission a series (jeremias): the code before put the whole series back on its dates because of
  // its «tras» (1); without them it too puts the commission in the first half of 647, before Jer 2-6.
  'evento:jeremias-comisionado': 1,
  // Daniel gave the last vision a series (daniel) and the range 536-535 of «Profecías de Daniel»: the last of its series,
  // its window differs from its date only by the cut at its end (3): [-535, -533.001] before, [-535, -533] now.
  'evento:vision-del-tercer-ano-de-ciro': 3,
  // 1 Pedro put pedro-escribe-1-pedro (c. 62-64) at 2854 of hechos: with it in the series, the letter of Santiago (until 62)
  // keeps its whole year and differs from its date only by the cut at its end (3): [62, 62.499] before, [62, 62.999] now.
  'carta:santiago': 3,
  // Esdras gave the ban on the temple work (522) a series (esdras, 4007): placed with its year, it differs from its date
  // only by the cut at its end (3): [-521, -520.001] before, [-521, -520] now.
  'evento:obra-del-templo-prohibida-522': 3,
  // The death of Josiah moved from 628 to 629, apart from the removal of Jehoahaz (628): alone in its year, it differs from
  // its date only by the cut at its end (3): [-628, -627.001] before, [-628, -627] now.
  'evento:muerte-de-josias': 3,
  // Judas put enoc-anuncia-el-juicio-de-jehova (Enoc's lifetime, until 3039) at 5020, just before God takes Enoc (5021):
  // the taking now shares its year with it and sits in the second half (5): [-3038, -3037] before, [-3037.5, -3037.001] now.
  'evento:dios-toma-a-enoc': 5,
  // «entre finales de 538 y principios de 537 a.e.c.»: from the autumn of 538 to the end of that winter: [-537, -535.001]
  // before, [-536.28, -535.78] now.
  'evento:decreto-de-ciro': 10,
  // Éx 16:1, 13: the quails come on the 15th of iyar and the manna the next morning.
  'evento:codornices-y-mana-en-el-desierto-de-sin': 10,
  // «Principios de 32 e.c.» and «Principios de 33 e.c.» end with that winter, as «principios de» does in every other date: their
  // stretch ran on past it, to 32.242 (the death of Juan) and into the spring of 33. Each moves less than ten days, and keeps its order.
  ...Object.fromEntries(`
    muerte-de-juan-el-bautista resurreccion-de-lazaro complot-y-retiro-a-efrain cura-a-diez-leprosos
    viuda-persistente-y-fariseo-y-cobrador matrimonio-y-divorcio bendice-a-unos-ninos joven-rico-y-trabajadores-de-la-vina
    tercer-anuncio-de-su-muerte`.trim().split(/\s+/).map((id) => [`evento:${id}`, 10])),
  // Told before them in the same stretch («31 o 32 e.c.», «Después de la Dedicación de 32 e.c. y antes de la Pascua de 33»).
  ...Object.fromEntries(`
    parabolas-del-reino hija-de-jairo tercera-gira-y-envio-de-los-doce ensena-en-perea puerta-angosta-y-lamento-por-jerusalen
    invitados-a-una-comida calcular-el-costo oveja-moneda-e-hijo-perdidos mayordomo-injusto-y-rico-y-lazaro`.trim().split(/\s+/).map((id) => [`evento:${id}`, 11])),
  ...Object.fromEntries(`
    agricultores-asesinos-y-banquete-de-boda alimenta-a-5000 altar-reconstruido-537 ante-pilato-y-herodes
    aparicion-a-las-mujeres aparicion-a-los-discipulos-sin-tomas aparicion-a-maria-magdalena aparicion-a-pedro
    arresto-en-getsemani caida-de-babilonia caida-de-samaria camina-sobre-el-mar camino-de-emaus cena-del-senor
    cesar-resurreccion-y-mandamiento conversacion-con-nicodemo cuestionan-su-autoridad cumpleanos-del-faraon
    david-rey-en-hebron decima-plaga-mueren-los-primogenitos denuncia-a-escribas-y-fariseos despide-a-judas
    diez-mandamientos donativo-de-la-viuda entrada-triunfal-en-jerusalen higuera-maldita-y-limpieza-del-templo
    hijo-de-david israel-llega-al-sinai israel-se-santifica-ante-el-sinai 
    jehova-desciende-sobre-el-monte-sinai jehova-habla-desde-el-cielo
    jehova-ofrece-su-pacto-a-israel 
    jose-interpreta-los-suenos-del-copero-y-el-panadero juda-reconoce-a-tamar juda-se-casa-con-la-hija-de-sua
    juda-y-tamar-en-enaim judas-acuerda-la-traicion juicio-ante-el-sanedrin
    la-gloria-de-jehova-llena-el-tabernaculo lava-los-pies-a-los-apostoles leccion-de-la-higuera-seca
    luz-del-mundo-y-ciego-de-nacimiento maria-unge-a-jesus moises-recibe-las-decisiones-judiciales
    muerte-de-jesus nacimiento-de-jesus nacimiento-de-perez-y-zerah pan-de-la-vida pastores-visitan-a-jesus
    planean-matarlo-10-de-nisan planean-matarlo-12-de-nisan predice-las-negaciones-de-pedro
    primera-limpieza-del-templo primera-pascua regreso-de-537 se-monta-el-tabernaculo
    senal-de-su-presencia tamar-enviuda-de-er-y-onan ultima-pascua ultimo-discurso-y-oracion
    virgenes-talentos-ovejas-y-cabras`.trim().split(/\s+/).map((id) => [`evento:${id}`, 6])),
  ...Object.fromEntries(`
    division-del-reino fiesta-de-los-tabernaculos-32 jehova-instituye-la-pascua
    noche-en-betania-10-de-nisan primera-carta-de-pablo`.trim().split(/\s+/).map((id) => [`evento:${id}`, 7])),
  ...Object.fromEntries(`
    abrahan-compra-la-cueva-de-macpela abrahan-ofrece-a-isaac abran-rescata-a-lot batalla-del-valle-de-sidim
    boaz-recompra-la-herencia-de-elimelec dios-bendice-a-jacob-en-betel elimelec-se-va-a-moab
    hamor-pide-a-dina-para-siquem jehova-se-aparece-a-isaac-en-beer-seba kedorlaomer-arrasa-la-region
    melquisedec-bendice-a-abran muere-raquel-al-dar-a-luz-a-benjamin noemi-y-rut-llegan-a-belen
    orpa-vuelve-y-rut-se-queda pacto-de-isaac-con-abimelec rut-en-la-era-de-boaz rut-espiga-en-el-campo-de-boaz
    simeon-y-levi-matan-a-los-hombres-de-siquem elias-en-el-carmelo muerte-de-josias pacto-con-david`.trim().split(/\s+/).map((id) => [`evento:${id}`, 8])),
  ...Object.fromEntries(`
    aaron-sale-al-encuentro-de-moises abran-acampa-entre-betel-y-hai abran-llega-a-siquem abran-y-lot-se-separan
    abran-y-sarai-en-egipto agua-de-la-roca-en-horeb angeles-en-casa-de-lot anuncio-del-reino-en-galilea
    aparicion-a-tomas astrologos-en-belen batalla-contra-amalec-en-refidim batalla-de-carquemis bautismo-de-jesus
    calma-la-tormenta cura-al-muchacho-endemoniado curacion-de-un-leproso curacion-de-un-paralitico
    curaciones-en-capernaum david-rey-de-todo-israel dejarlo-todo-por-el-reino demonios-a-los-cerdos
    dos-ciegos-y-un-mudo duelo-en-la-era-de-atad el-faraon-persigue-a-israel el-mayor-en-el-reino
    el-siervo-de-abrahan-encuentra-a-rebeca entierro-de-jacob fiesta-de-la-dedicacion-32
    hijo-del-funcionario-y-sinagoga-de-nazaret isaac-envia-a-jacob-a-padan-aram israel-acampa-en-elim
    israel-acampa-en-ezam israel-canta-junto-al-mar-rojo jacob-decide-volver-a-canaan jacob-entra-en-egipto
    jacob-huye-de-laban jacob-lucha-con-un-angel jacob-ofrece-sacrificios-en-beer-seba jacob-sabe-que-jose-vive
    jacob-se-establece-en-sucot jacob-se-prepara-para-ver-a-esau jacob-suena-con-una-escalera-en-betel
    jacob-ve-a-los-angeles-en-mahanaim jacob-y-esau-se-reconcilian jehova-endulza-el-agua-de-mara
    jerico-ciegos-zaqueo-y-minas jesus-en-el-templo-a-los-12 jesus-en-sicar jetro-visita-a-moises
    jose-cuenta-sus-suenos juda-responde-por-benjamin la-vara-de-aaron-se-traga-las-de-los-magos
    laban-alcanza-a-jacob-en-galaad levadura-y-ciego-de-betsaida llamada-de-cuatro-pescadores llamada-de-mateo
    llaves-del-reino llegada-a-betania-8-de-nisan madre-y-hermanos-lo-visitan mano-paralizada-en-sabado
    moises-nombra-jefes-para-juzgar muere-isaac muerte-de-moises nabucodonosor-contra-egipto
    nehemias-vuelve-a-la-corte-443 no-hacer-tropezar-perdonar-y-fe pacto-de-jacob-y-laban-en-galeed
    peticion-de-santiago-y-juan predica-en-judea primer-sabado-en-el-desierto primera-gira-por-galilea
    primera-plaga-el-agua-se-convierte-en-sangre primeros-discipulos rechazado-otra-vez-en-nazaret
    resurreccion-en-nain sarai-da-a-agar-a-abran segundo-anuncio-de-su-muerte siervo-del-oficial sirofenicia-y-4000
    sisaq-invade-juda tradiciones-humanas transfiguracion va-a-betania-del-otro-lado-del-jordan`.trim().split(/\s+/).map((id) => [`evento:${id}`, 9])),
};
// Deaths named by the id of their event, not by the rule of the code: the person dies in that event.
const DEATHS = {
  'muerte-de-adan': 'adan', 'muerte-de-abrahan': 'abrahan', 'muere-isaac': 'isaac', 'muerte-de-jacob': 'jacob',
  'muerte-de-jose': 'jose-hijo-de-jacob', 'muere-raquel-al-dar-a-luz-a-benjamin': 'raquel', 'muerte-de-moises': 'moises',
  'muerte-de-josue': 'josue-hijo-de-nun', 'muerte-de-josias': 'josias', 'muerte-de-juan-el-bautista': 'juan-el-bautista',
  'muerte-de-judas': 'judas-iscariote', 'muerte-de-jesus': 'jesus', 'muerte-de-ananias-y-safira': 'ananias-de-jerusalen',
  'muerte-de-esteban': 'esteban', 'muerte-de-santiago-hijo-de-zebedeo': 'santiago-hijo-de-zebedeo',
  'muerte-de-herodes-agripa-i': 'herodes-agripa-i', 'muerte-del-apostol-juan': 'juan-apostol',
};
// A journey of Peter in 36 that is not in the data, to test the code with a second person with journeys.
const PETER_JOURNEY = {
  id: 'viaje-de-prueba-de-pedro', nombre: 'Viaje de prueba', persona: 'pedro', referencia: 'Hch 9:32',
  fecha: { desde: 36, hasta: 36, precision: 'año', aprox: true, tipo: 'anclada', cronologia: 'tnm', texto: 'c. 36 e.c.' },
  paradas: ['jerusalen', 'lida', 'jope', 'cesarea', 'jerusalen'].map((lugar, i) => ({ orden: i + 1, lugar, referencia: 'Hch 9:32',
    fecha: { desde: 36, hasta: 36, precision: 'año', aprox: true, tipo: 'anclada', cronologia: 'tnm', texto: 'c. 36 e.c.' }, fuentes: [], estado: 'verificado' })),
};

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
/** Serves the site with the built data. Under /<variant>/ the same site runs with that variant's data directory and, if
    it has one, its own trayectorias.js (the reference code). */
const variants = {};
function serve(siteDir, dataDir) {
  const server = http.createServer((req, res) => {
    let url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const name = url.split('/')[1];
    const v = variants[name];
    if (v) url = url.slice(name.length + 1);
    const rel = url === '/' ? 'index.html' : url.slice(1);
    if (v?.code && rel === 'index.html') { res.writeHead(200, { 'content-type': 'text/html' }).end(sourceIndex(siteDir)); return; }
    if (v?.code && rel === 'js/trayectorias.js') {
      res.writeHead(200, { 'content-type': 'text/javascript' }).end(v.code);
      return;
    }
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
async function open(prefix = '', hash = '', opts = DESKTOP) {
  const context = await browser.newContext({ deviceScaleFactor: 1, ...opts });
  const p = await context.newPage();
  // A variant with its own trayectorias.js (the reference code of the record test) runs old code inside today's site.
  // If its map finishes loading before the test closes it, today's map code calls BE.puntoLugar, which the old code
  // lacks. Whether the map wins depends on the machine and the network (on the GitHub runners it did, and the error
  // then failed the last test of the file, the baptism of Lydia), so what that page throws is not the site's error.
  if (!variants[prefix.slice(1)]?.code) {
    p.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error' && !/GPU stall|GL Driver Message|ReadPixels/.test(m.text())) errors.push(`console: ${m.text()}`); });
  }
  await p.goto(`${origin}${prefix}/index.html${hash ? `#${hash}` : ''}`);
  await p.waitForFunction(() => window.BE && window.BE.D && Array.isArray(window.BE.P) && window.BE.P.length, null, { timeout: BOOT });
  return p;
}
before(async () => {
  tmp = fixtureData(ROOT);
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

test('every event of Acts lived at a stop of a journey is placed while the traveller is at that stop', async () => {
  const r = await page.evaluate(() => {
    const BE = window.BE;
    const years = (f) => (f && (f.desde ?? f.hasta) != null ? [f.desde ?? f.hasta, (f.hasta ?? f.desde) + 1] : null);
    const travellers = new Set(BE.D.viajes.map(BE.duenoViaje));
    const checked = [], wrong = [];
    for (const e of BE.D.eventos) {
      if (!(e.pasajes || []).some((p) => /^\s*Hch\b/.test(p))) continue;
      const who = (e.personas || []).find((p) => travellers.has(p) && (!e.presentes || e.presentes.includes(p)));
      const te = years(e.fecha);
      if (!who || !te) continue;
      // «Has a stop»: a stop of his journeys at one of the places of the event, with a point on the map (a place without
      // one is a stay too, but this record was taken with places that have one), whose own years meet the event's years. Paul's
      // stops carry his events; anyone else's stops follow the events of the account, so for them the stop also has to
      // tell a verse of the event (the Red Sea camp of Num 33:10 is not the crossing of Exod 14, though both are «mar-rojo»).
      const verses = (txt) => {
        const out = [];
        let book = null;
        for (const part of String(txt || '').split(';')) {
          const m = part.trim().match(/^((?:[123]\s?)?\p{L}+\.?)?\s*(\d+):(.+)$/u);
          if (!m) continue;
          if (m[1]) book = m[1].normalize('NFD').replace(/[\u0300-\u036f\s.]/g, '').toLowerCase();
          for (const r of m[3].split(',')) {
            const n = r.trim().match(/^(\d+)(?:\s*[-–]\s*(?:(\d+):)?(\d+))?/);
            if (n && book) out.push([book, +m[2] * 1000 + +n[1], n[3] ? (n[2] ? +n[2] : +m[2]) * 1000 + +n[3] : +m[2] * 1000 + +n[1]]);
          }
        }
        return out;
      };
      const ev = verses((e.pasajes || []).join('; '));
      const tells = (s) => who === 'pablo' || verses(s.referencia).some(([l, a, b]) => ev.some(([m, c, d]) => l === m && a <= d && c <= b));
      const stops = BE.D.viajes.filter((v) => BE.duenoViaje(v) === who).flatMap((v) => v.paradas);
      if (!stops.some((s) => (e.lugares || []).includes(s.lugar) && BE.L[s.lugar]?.lat != null && years(s.fecha)
        && years(s.fecha)[0] < te[1] && te[0] < years(s.fecha)[1] && tells(s))) continue;
      checked.push(e.id);
      const v = BE.ventanaEvento(e);
      for (const k of [0.001, 0.25, 0.5, 0.75, 0.999]) {
        const t = v[0] + (v[1] - v[0]) * k, w = BE.donde(who, t);
        // A stop the data gives as one instant that falls exactly on t is where he is at that instant, not the road:
        // on 14 Nisan 33 Jesus is at Golgotha at the instant of that stop, inside the day of his sentence.
        const instante = w?.parada && w.en.viaje && w.en.b - w.en.a < 1e-9;
        if (!w && BE.haMuerto(who, t)) continue;   // the event is his death, in the middle of its window
        if (!w || !w.parada || (!(e.lugares || []).includes(w.en.lugar.id) && !instante)) {
          wrong.push(`${e.id} at ${t.toFixed(3)}: ${w ? `${w.parada ? 'en' : 'hacia'} ${(w.parada ? w.en : w.sig).lugar.id}` : 'nowhere'}`);
          break;
        }
      }
    }
    return { checked: checked.length, wrong };
  });
  assert.ok(r.checked >= 50, `the events of Acts with a stop exist (${r.checked})`);
  assert.deepEqual(r.wrong, [], `${r.wrong.length} of ${r.checked} events of Acts place their traveller away from the stop`);
});

test('a stop the data gives as one moment is stretched by days, not months, and the stretched part is estimated', async () => {
  const r = await page.evaluate(() => {
    const BE = window.BE, day = 1 / 365.2425, long = [], certain = [];
    let moments = 0, stretched = 0;
    for (const s of BE.P) {
      const f = s.p.fecha || {};
      // «c. 36 e.c.»: one year and no season, so one moment; the data says nothing of how long he stayed.
      if (s.narrativa || f.desde == null || f.desde !== (f.hasta ?? f.desde) || !/^c\. \d+ e\.c\.$/.test(f.texto || '')) continue;
      moments++;
      if (s.b - s.a > 31 * day) long.push(`${s.key} ${s.lugar.id} «${f.texto}» [${s.a.toFixed(3)}, ${s.b.toFixed(3)}]`);
      if (s.b - s.a < 2e-3) continue;
      stretched++;
      for (const t of [s.a + 1e-4, s.b - 1e-4]) {
        const w = BE.dondeEsta(t);
        if (w?.en === s && w.parada && !w.estimada) certain.push(`${s.key} at ${t.toFixed(4)}`);
      }
    }
    // Acts 9:30: they take him down to Caesarea and send him to Tarsus; he passes through, he does not stay for months.
    const cesarea = BE.P.find((s) => s.key === 'primeros-anos-de-pablo/6');
    return { long, certain, moments, stretched, cesarea: cesarea && cesarea.b - cesarea.a };
  });
  assert.ok(r.moments >= 20 && r.stretched >= 5, `stops of one moment exist (${r.moments}) and some are stretched to hold their events (${r.stretched})`);
  assert.deepEqual(r.long, [], 'no stop of one moment lasts more than a month');
  assert.deepEqual(r.certain, [], 'where a stop of one moment is stretched, the position is estimated');
  assert.ok(r.cesarea != null && r.cesarea < 0.1, `Caesarea in Acts 9:30 lasts ${(r.cesarea * 365.2425).toFixed(1)} days`);
});

test('nobody is placed after his death except by an event that names him, and Jesus is nowhere after the ascension', async () => {
  const r = await page.evaluate((deaths) => {
    const BE = window.BE;
    const wrong = [];
    let checked = 0;
    for (const [eventId, id] of Object.entries(deaths)) {
      const death = BE.D.eventos.find((e) => e.id === eventId);
      const end = death && BE.ventanaEvento(death)?.[1];
      if (end == null || !BE.estancias(id).length) continue;
      checked++;
      for (let t = end + 0.0005; t < end + 3; t += 0.004) {
        const w = BE.donde(id, t);
        if (!w) continue;
        const stays = w.parada && !w.entre ? [w.en] : [w.en, w.sig];
        // On the road to an event that names him (the burial of Jacob) the event places him; a stay of his life does not.
        const from = w.parada ? stays : [w.sig];
        if (from.some((s) => s.origen !== 'evento')) {
          wrong.push(`${id} at ${t.toFixed(3)}, after ${eventId} (${end.toFixed(3)}): ${w.parada ? 'en' : 'hacia'} ${(w.parada ? w.en : w.sig).lugar.id} from ${stays.map((s) => s.key).join(', ')}`);
          break;
        }
      }
    }
    const up = BE.ventanaEvento(BE.D.eventos.find((e) => e.id === 'ascension-de-jesus'));
    const jesus = [];
    for (let t = up[1] + 0.0005; t < up[1] + 5; t += 0.002) {
      const w = BE.donde('jesus', t);
      if (w) { jesus.push(`${t.toFixed(4)} ${w.parada ? 'en' : 'hacia'} ${(w.parada ? w.en : w.sig).lugar.id} (${w.en.key})`); break; }
    }
    return { wrong, jesus, checked };
  }, DEATHS);
  assert.ok(r.checked >= 10, `people with a dated death were checked (${r.checked})`);
  assert.deepEqual(r.wrong, [], 'after his death only an event that names him places a person');
  assert.deepEqual(r.jesus, [], 'nothing places Jesus after the ascension');
});

test('the events of each series come in the order of the account, and «tras» is read on the placed window of its target', async () => {
  const r = await page.evaluate(() => {
    const BE = window.BE;
    const travellers = new Set(BE.D.viajes.map(BE.duenoViaje));
    const share = (a, b) => (a.personas || []).some((p) => (b.personas || []).includes(p));
    const onJourney = (e) => (e.personas || []).some((p) => travellers.has(p));
    const series = new Map();
    BE.D.eventos.forEach((e, i) => {
      const o = e.orden_relato;
      if (!o) return;
      if (!series.has(o.serie)) series.set(o.serie, []);
      series.get(o.serie).push({ e, i, v: BE.ventanaEvento(e), f: BE.ventanaFecha(e.fecha) });
    });
    const wrong = [], shifted = [];
    let pairs = 0, shared = 0;
    for (const [name, xs] of series) {
      xs.sort((x, y) => x.e.orden_relato.orden - y.e.orden_relato.orden || x.i - y.i);
      for (let i = 0; i < xs.length; i++) {
        for (let j = i + 1; j < xs.length; j++) {
          const a = xs[i], b = xs[j];
          if (!a.v || !b.v || !a.f || !b.f || a.e.orden_relato.orden === b.e.orden_relato.orden) continue;
          if (!(a.f[0] < b.f[1])) continue;   // their own dates put the later one first: the account looks back
          // The account of a traveller and the account of people who do not travel with him are two threads that run at
          // the same time (Philip in Samaria while Saul is converted): the order binds them only where they share someone.
          if ((onJourney(a.e) || onJourney(b.e)) && !share(a.e, b.e)) continue;
          pairs++;
          // A window says the event happens somewhere inside it: the order is broken if the later event is over before
          // the earlier one can begin.
          if (b.v[1] <= a.v[0] + 1e-6) wrong.push(`${name}: ${b.e.id} [${b.v.map((x) => x.toFixed(3))}] ends before ${a.e.id} [${a.v.map((x) => x.toFixed(3))}] starts`);
          // Between events that share a person, the later one also does not start earlier nor end earlier, unless one
          // window holds the other (a whole stay in Caesarea holds each event of it).
          if (!share(a.e, b.e)) continue;
          shared++;
          const nested = (a.v[0] <= b.v[0] + 1e-9 && b.v[1] <= a.v[1] + 1e-9) || (b.v[0] <= a.v[0] + 1e-9 && a.v[1] <= b.v[1] + 1e-9);
          if (!nested && (b.v[0] < a.v[0] - 1e-6 || b.v[1] < a.v[1] - 1e-6)) shifted.push(`${name}: ${b.e.id} [${b.v.map((x) => x.toFixed(3))}] starts or ends before ${a.e.id} [${a.v.map((x) => x.toFixed(3))}]`);
        }
      }
    }
    const tras = [];
    let trasChecked = 0;
    for (const e of BE.D.eventos.filter((x) => x.orden_relato?.tras)) {
      const t = BE.D.eventos.find((x) => x.id === e.orden_relato.tras);
      const v = BE.ventanaEvento(e), w = t && BE.ventanaEvento(t);
      if (!v || !w) continue;
      trasChecked++;
      // 1e-3: the cut the code leaves at the end of an event in a shared stretch, when both end with the same season.
      if (v[0] < w[0] - 1e-9 || v[1] < w[1] - 1.001e-3) tras.push(`${e.id} [${v.map((x) => x.toFixed(4))}] is not after ${t.id} [${w.map((x) => x.toFixed(4))}]`);
    }
    return { pairs, shared, wrong, shifted, tras, trasChecked };
  });
  assert.ok(r.pairs > 1000 && r.shared > 1000, `pairs of events in the account were compared (${r.pairs}, ${r.shared} sharing a person)`);
  assert.deepEqual(r.wrong, [], `${r.wrong.length} pairs of events are out of the order of the account`);
  assert.deepEqual(r.shifted, [], `${r.shifted.length} pairs of events that share a person start or end out of order`);
  assert.ok(r.trasChecked >= 8, `events with «tras» were compared (${r.trasChecked})`);
  assert.deepEqual(r.tras, [], 'every event with «tras» comes after its target');
});

test('a second person with journeys takes only the events that land on his stops', async () => {
  const collect = () => {
    const BE = window.BE, own = {}, placed = {};
    for (const e of BE.D.eventos) { own[e.id] = BE.ventanaFecha(e.fecha); placed[e.id] = BE.ventanaEvento(e); }
    const mid = (id) => { const w = placed[id]; return w && (w[0] + w[1]) / 2; };
    const at = (who, id) => { const w = BE.donde(who, mid(id)); return w?.parada ? w.en.lugar.id : null; };
    return { own, placed, paul: BE.P.map((s) => `${s.key} ${s.a.toFixed(6)} ${s.b.toFixed(6)}`),
      peter: { lida: at('pedro', 'pedro-sana-a-eneas'), jope: at('pedro', 'pedro-resucita-a-dorcas') } };
  };
  variant('peter', (D) => D.viajes.push(PETER_JOURNEY));
  const before = await page.evaluate(collect);
  const p = await open('/peter');
  const after = await p.evaluate(collect);
  await p.context().close();
  const same = (x, y) => x && y && Math.abs(x[0] - y[0]) < 1e-9 && Math.abs(x[1] - y[1]) < 1e-9;
  const fellBack = Object.keys(after.placed).filter((id) => !same(before.placed[id], before.own[id]) && same(after.placed[id], after.own[id]));
  assert.deepEqual(fellBack, [], 'no event falls back to its whole date because someone else has journeys');
  assert.deepEqual(after.paul, before.paul, 'the stops of Paul do not move');
  assert.deepEqual(after.peter, { lida: 'lida', jope: 'jope' }, 'the healing of Aeneas and the raising of Dorcas land on the stops of Peter');
});

test('a «tras» that points at an event left with its whole year moves only its own event', async () => {
  const collect = () => Object.fromEntries(window.BE.D.eventos.map((e) => [e.id, window.BE.ventanaEvento(e)]));
  // The appearance to James (A7) is left with its whole year at the place 125 it had in the account before 1 Corintios
  // moved it to 133, inside its year: both variants give it 125 again, and only the second adds the «tras».
  const whole = (D) => {
    const t = D.eventos.find((x) => x.id === 'aparicion-a-santiago');
    assert.ok(t && D.eventos.some((x) => x.id === 'manda-esperar-en-jerusalen'), 'the meeting of Acts 1:4 and the appearance to James exist');
    t.orden_relato.orden = 125;
  };
  variant('tras-base', whole);
  variant('tras', (D) => { whole(D); D.eventos.find((x) => x.id === 'manda-esperar-en-jerusalen').orden_relato.tras = 'aparicion-a-santiago'; });
  const base = await open('/tras-base');
  const before = await base.evaluate(collect);
  await base.context().close();
  const p = await open('/tras');
  const after = await p.evaluate(collect);
  await p.context().close();
  const target = after['aparicion-a-santiago'], meeting = after['manda-esperar-en-jerusalen'];
  assert.ok(target[1] - target[0] > 0.9, `the target keeps its whole year in this data (${target.map((x) => x.toFixed(4))})`);
  assert.ok(before['manda-esperar-en-jerusalen'][1] < target[1], 'without «tras» the meeting ends before its target: the «tras» has work to do');
  assert.ok(meeting[0] >= target[0] - 1e-9 && meeting[1] >= target[1] - 1e-9, `the event with «tras» comes after its target (${meeting.map((x) => x.toFixed(4))})`);
  // The commission in Galilea (Mt 28:16-20) is the event before the meeting for the same men: it ends when they leave for
  // Jerusalén. With the meeting left in its whole year they need not leave so soon, so it lasts longer; it still starts
  // when it did, and nothing else changes.
  const moved = Object.keys(after).filter((id) => id !== 'manda-esperar-en-jerusalen' && JSON.stringify(after[id]) !== JSON.stringify(before[id]));
  assert.deepEqual(moved, ['mandato-de-hacer-discipulos'], 'the rest of the series stays where it was');
  assert.equal(after[moved[0]][0], before[moved[0]][0], 'and the commission starts when it did');
  assert.ok(after[moved[0]][1] > before[moved[0]][1], 'it only has more time before they leave');
});

test('outside Acts, events and letters fall where the code before this change put them, except the listed changes', async (t) => {
  let code, existed;
  try {
    code = execFileSync('git', ['-C', HERE, 'show', `${REFERENCE_REV}:site/js/trayectorias.js`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    // One file per event or letter, named by its id. Without --full-tree the paths are read from tests/site and the
    // list comes back empty.
    existed = execFileSync('git', ['-C', HERE, 'ls-tree', '--full-tree', '--name-only', REFERENCE_REV, 'data/eventos/', 'data/cartas/'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch {
    t.skip(`git has no ${REFERENCE_REV} here (a shallow clone or a source archive): the record of this change cannot run`);
    return;
  }
  variants.ref = { data: tmp, code };
  const collect = () => {
    const BE = window.BE;
    const out = {};
    for (const e of BE.D.eventos) {
      if ((e.pasajes || []).some((p) => /^\s*Hch\b/.test(p))) continue;
      out[`evento:${e.id}`] = BE.ventanaEvento(e);
    }
    for (const c of BE.D.cartas) out[`carta:${c.id}`] = BE.ventanaCarta(c);
    return out;
  };
  const now = await page.evaluate(collect);
  const refPage = await open('/ref');
  const before = await refPage.evaluate(collect);
  await refPage.context().close();
  const then = new Set(existed.split('\n').map((f) => f.match(/^data\/(evento|carta)s\/(.+)\.yaml$/)).filter(Boolean).map((m) => `${m[1]}:${m[2]}`));
  const record = Object.keys(now).filter((k) => then.has(k));
  const moved = record.filter((k) => {
    const a = before[k], b = now[k];
    if (!a || !b) return !!a !== !!b;
    return Math.abs(a[0] - b[0]) > 1e-9 || Math.abs(a[1] - b[1]) > 1e-9;
  }).sort();
  assert.ok(record.length > 300, `events and letters outside Acts that existed at ${REFERENCE_REV} exist (${record.length} of ${Object.keys(now).length})`);
  assert.deepEqual(moved, Object.keys(EXPECTED_CHANGES).sort(), 'exactly the listed events and letters move');
});

const MONTHS = ['nisan', 'iyar', 'sivan', 'tamuz', 'ab', 'elul', 'tisri', 'bul', 'kislev', 'tebet', 'sebat', 'adar'].map((id, i) => ({ id, orden: i + 1, nombre: id }));
/** trayectorias.js on made-up data, in node:vm: only what base.js and it touch while loading exists. */
function calc({ events, people = {}, journeys = [] }) {
  const nothing = () => null;
  const el = new Proxy({}, { get: (_, k) => (k === 'classList' ? { add: nothing, remove: nothing, toggle: nothing, contains: () => false } : k === 'style' ? {} : nothing) });
  const document = { querySelector: nothing, querySelectorAll: () => [], addEventListener: nothing, documentElement: el, head: el, body: el, createElement: () => el };
  const window = { addEventListener: nothing, location: { protocol: 'http:', hash: '' }, document };
  const Observer = class { observe() {} };
  const context = vm.createContext({ window, document, location: window.location, matchMedia: () => ({ matches: false, addEventListener: nothing }),
    ResizeObserver: Observer, MutationObserver: Observer, sessionStorage: { getItem: nothing, setItem: nothing, removeItem: nothing }, setTimeout, clearTimeout, console });
  for (const f of ['base.js', 'trayectorias.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, 'site/js', f), 'utf8'), context, { filename: f });
  const BE = window.BE, places = Object.fromEntries(['a', 'b', 'c'].map((id) => [id, { id, nombre: id, lat: 31, lon: 35 }]));
  const D = { eventos: events, personas: people, lugares: places, viajes: journeys, cartas: [], periodos: [], calendario: { meses: MONTHS } };
  Object.assign(BE, { D, L: places, PERS: people });
  BE.P = BE.prepararParadas();
  const ev = (id) => events.find((e) => e.id === id);
  const win = (id) => BE.ventanaEvento(ev(id)), at = (who, t) => { const w = BE.donde(who, t); return w?.parada ? w.en.lugar.id : null; };
  return { BE, ev, win, at, mid: (id) => { const w = win(id); return (w[0] + w[1]) / 2; } };
}
const range = (desde, hasta, extra = {}) => ({ desde, hasta, tipo: 'narrativa', texto: '', ...extra });
const act = (id, lugares, orden, fecha, pasaje, extra = {}) => ({ id, titulo: id, personas: ['ana'], lugares, pasajes: [pasaje], fecha, ...(orden ? { orden_relato: { serie: 's', orden } } : {}), ...extra });

test('a stop is held by the events that happen at it, not by one that only names it', () => {
  const f = range(-843, -843), stop = (orden, lugar, referencia) => ({ orden, lugar, referencia, fecha: f });
  const S = calc({ events: [act('flees', ['a', 'b'], 1, f, 'Jon 1:1-3'), act('sea', [], 2, f, 'Jon 1:4-16', { presentes: [] }), act('preaches', ['b'], 3, f, 'Jon 3:1-4')],
    journeys: [{ id: 'j', persona: 'ana', fecha: f, paradas: [stop(1, 'a', 'Jon 1:3'), stop(2, 'b', 'Jon 1:2; 3:3')] }] });
  assert.equal(S.at('ana', S.mid('flees')), 'a');
  assert.notEqual(S.at('ana', S.mid('sea')), 'b', 'he is not at the second stop while he is at sea');
  assert.equal(S.at('ana', S.mid('preaches')), 'b');
});

test('who is sent to a stop is there from then on when the account tells nothing in between', () => {
  const f = range(55, 55), stop = (orden, lugar, referencia) => ({ orden, lugar, referencia, fecha: f });
  const S = calc({ events: [act('sent', ['a', 'b'], 1, f, 'Ac 19:22'), act('riot', ['a'], 2, f, 'Ac 19:23', { personas: ['bea'] }), act('there', ['b'], 3, f, '2Co 1:1')],
    people: { ana: { id: 'ana', nombre: 'ana' }, bea: { id: 'bea', nombre: 'bea' } },
    journeys: [{ id: 'j', persona: 'ana', fecha: f, paradas: [stop(1, 'a', 'Ac 19:22'), stop(2, 'b', 'Ac 19:22; 2Co 1:1')] }] });
  assert.equal(S.at('ana', S.mid('sent')), 'a');
  assert.equal(S.at('ana', S.mid('riot')), 'b', 'she is already there while the riot happens');
});

test('a jump back in the account does not undo the order of the events around it', () => {
  const f = range(-1076, -1074);
  const S = calc({ events: [act('one', ['a'], 1, f, '2Sa 2:1'), act('two', ['b'], 2, f, '2Sa 3:1'), act('back', ['c'], 3, range(-1080, -1080), '2Sa 4:4'), act('three', ['a'], 4, f, '2Sa 4:5')] });
  assert.deepEqual(['one', 'two', 'three'].map((id) => S.at('ana', S.mid(id))), ['a', 'b', 'a']);
  assert.ok(S.win('one')[1] <= S.win('two')[0] && S.win('two')[1] <= S.win('three')[0], 'they come one after the other');
  assert.ok(S.win('back')[1] <= -1079, 'the jump back keeps its own date');
});

test('a jump ahead in the account keeps its date and does not undo the order either', () => {
  const f = range(-1748, -1747);
  const S = calc({ events: [act('one', ['a'], 1, f, 'Gn 35:1'), act('ahead', ['c'], 2, range(-1736, -1726), 'Gn 36:6'), act('two', ['b'], 3, f, 'Gn 37:2'), act('three', ['a'], 4, f, 'Gn 37:12')] });
  assert.deepEqual(['one', 'two', 'three'].map((id) => S.at('ana', S.mid(id))), ['a', 'b', 'a']);
  assert.ok(S.win('one')[1] <= S.win('two')[0] && S.win('two')[1] <= S.win('three')[0], 'they come one after the other');
  assert.deepEqual([...S.win('ahead')], [-1736, -1725]);
});

test('the events of one day share the day in the order of the account and stay exact', () => {
  const f = range(33, 33, { tipo: 'anclada', detalle: { mes: 'nisan', dia: 14 } });
  const S = calc({ events: ['a', 'b', 'c'].map((l, i) => act(`e${i}`, [l], i + 1, f, `Mt 26:${i + 1}`)) });
  const day = S.BE.ventanaFecha(f);
  assert.deepEqual([0, 1, 2].map((i) => S.at('ana', S.mid(`e${i}`))), ['a', 'b', 'c']);
  assert.ok(Math.abs(S.win('e0')[0] - day[0]) < 1e-9 && Math.abs(S.win('e2')[1] - day[1]) < 1e-9, `together they fill the day ${day}: ${S.win('e0')} ${S.win('e2')}`);
  assert.ok([0, 1, 2].every((i) => !S.BE.eventoEstimado(S.ev(`e${i}`))), 'their date is still exact');
});

test('an event of two days in a row takes its share of the first one and goes on into the second', () => {
  const f = (detalle) => range(-1512, -1512, { tipo: 'anclada', detalle: { mes: 'nisan', ...detalle } });
  const S = calc({ events: [act('eve', ['a'], 1, f({ dia: 14 }), 'Ex 12:21'), act('both', ['b'], 2, f({ dia: 14, hasta_dia: 15 }), 'Ex 12:31'), act('next', ['c'], 3, f({ dia: 15 }), 'Ex 13:1', { presentes: [] })] });
  const [first, second] = [14, 15].map((dia) => S.BE.ventanaFecha(f({ dia })));
  assert.ok(S.win('eve')[1] <= S.win('both')[0] + 1e-9 && S.win('both')[0] < first[1], `it starts on the first day, after what comes before: ${S.win('eve')} ${S.win('both')}`);
  assert.ok(Math.abs(S.win('both')[1] - second[1]) < 1e-9, `it ends with the second day: ${S.win('both')}`);
  assert.deepEqual([S.at('ana', S.mid('eve')), S.at('ana', S.mid('both'))], ['a', 'b']);
});

test('the events of one month come after the day of that month told before them', () => {
  const f = (dia) => range(-1511, -1511, { tipo: 'anclada', detalle: { mes: 'nisan', ...(dia ? { dia } : {}) } });
  const S = calc({ events: [act('day', ['a'], 1, f(8), 'Le 9:1'), act('m1', ['b'], 2, f(), 'Le 11:1'), act('m2', ['c'], 3, f(), 'Le 16:1'), act('later', ['a'], 4, f(20), 'Le 17:1')] });
  const order = ['day', 'm1', 'm2', 'later'];
  order.slice(1).forEach((id, i) => assert.ok(S.win(order[i])[1] <= S.win(id)[0] + 1e-9, `${order[i]} ${S.win(order[i])} is over when ${id} ${S.win(id)} starts`));
});

test('an act of unknown date inside decades is drawn as one year, not as decades', () => {
  const f = range(-646, -606);
  const S = calc({ events: [act('jar', ['b'], 0, f, 'Jer 19:1'), act('belt', ['a'], 0, f, 'Jer 13:1')] });
  for (const id of ['belt', 'jar']) assert.ok(Math.abs(S.win(id)[1] - S.win(id)[0] - 1) < 1e-9, `${id}: ${S.win(id)}`);
  assert.deepEqual([S.at('ana', S.mid('belt')), S.at('ana', S.mid('jar'))], ['a', 'b']);
  assert.ok(S.mid('belt') < S.mid('jar'), 'in the order of their passages');
  assert.ok(S.BE.eventoEstimado(S.ev('belt')));
});

test('a stay dated by years starts when the person gets there', () => {
  const f = range(-606, -606), people = { ana: { id: 'ana', nombre: 'ana', relaciones: [{ tipo: 'vivio_en', lugar: 'b', fecha: { ...f, tipo: 'anclada' } }] } };
  const S = calc({ people, events: [act('prison', ['a'], 1, f, 'Jer 38:1'), act('named', ['a'], 2, f, 'Jer 39:1', { presentes: [] }), act('settles', ['b'], 3, f, 'Jer 40:6')] });
  assert.notEqual(S.at('ana', S.mid('named')), 'b', 'not there while the account has her elsewhere');
  assert.equal(S.at('ana', S.mid('settles')), 'b');
});

test('at the moment of every event the people it places are at its place', async () => {
  const wrong = await page.evaluate((routes) => window.BE.D.eventos.flatMap((e) => {
    const w = BE.ventanaEvento(e), places = (e.lugares || []).map((id) => BE.L[id]);
    if (!w || !places.length) return [];
    // Two places less than 2 km apart are one (the temple and Jerusalén). The people are at the first place of the event; only
    // in one that is a route (ROUTES) may they be at another of its places, or on the road between two.
    const km = (a, b) => { const x = BE.puntoLugar(a)?.c, y = BE.puntoLugar(b)?.c; return x && y ? Math.hypot(x[1] - y[1], (x[0] - y[0]) * Math.cos(y[1] * Math.PI / 180)) * 111.2 : Infinity; };
    const named = (l, of) => of.some((p) => p === l || km(p, l) < 2);
    // Paul has his own model: an event happens at one of his stops, and its place may be a part of the stop's.
    return [...new Set(e.presentes || e.personas || [])].filter((p) => p !== 'pablo' && BE.D.personas[p]).filter((p) => {
      const d = BE.donde(p, (w[0] + w[1]) / 2);
      if (!d) return true;
      // Who dies in the event dies at its first place: the others are of the burial (Acab in Samaria, 1Re 22:37).
      const of = routes.includes(e.id) && e.roles?.[p]?.role !== 'died' ? places : places.slice(0, 1);
      return !(d.parada ? named(d.en.lugar, of) : of.length > 1 && named(d.en.lugar, of) && named(d.sig.lugar, of));
    }).map((p) => `${e.id}: ${p}`);
  }), Object.keys(ROUTES));
  assert.deepEqual(wrong.sort(), []);
});

test('with the card of an event open, «Suceso siguiente» opens the event after it and «Suceso anterior» goes back', async () => {
  const p = await open('', 'sel=evento:dioses-en-listra');
  await p.waitForFunction(() => document.querySelector('#panel')?.textContent.includes('Cuándo'), null, { timeout: BOOT });
  const press = async (button, id) => {
    await p.locator(button).first().click();
    await p.waitForFunction((id) => window.__be.E.sel?.id === id, id, { timeout: BOOT });
    return p.evaluate(() => { const w = BE.ventanaEvento(BE.D.eventos.find((e) => e.id === window.__be.E.sel.id)); return window.__be.E.t >= w[0] && window.__be.E.t < w[1]; });
  };
  assert.ok(await press('#siguiente', 'apedrean-a-pablo-en-listra'), 'the cursor is inside the event');
  assert.ok(await press('#anterior', 'dioses-en-listra'), 'and inside the first one again');
  await p.context().close();
});

test('«Qué pasa» says the span of years of an event that has one', async () => {
  const at = await page.evaluate(() => { const e = BE.D.eventos.find((x) => x.id === 'sofonias-lee-a-jeremias-la-carta-de-semaya'); return { t: BE.momentoEvento(e), text: e.fecha.texto.replace(/\s*\([^)]*\)\s*$/, '') }; });
  const p = await open('', `t=${at.t}&v=1&ahora=1`);
  await p.waitForSelector('.ahora-kv', { state: 'attached', timeout: BOOT });
  const now = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.ahora-kv dt')].map((dt) => [dt.textContent.trim(), dt.nextElementSibling.textContent.replace(/\s+/g, ' ').trim()]))['Qué pasa']);
  await p.context().close();
  assert.ok(now?.includes(`· ${at.text}`), `«${now}» says «${at.text}»`);
});

test('on the page Jonah is not in Nineveh while he is at sea, nor Solomon and Hiram in Ophir while their ships sail', async () => {
  /** The rows of «Ahora mismo» at the moment of an event: place or kind of row → text. */
  const now = async (id) => {
    const t = await page.evaluate((id) => BE.momentoEvento(BE.D.eventos.find((e) => e.id === id)).toFixed(4), id);
    const p = await open('', `t=${t}&ahora=1`);
    await p.waitForSelector('.ahora-kv', { state: 'attached', timeout: BOOT });
    const rows = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.ahora-kv dt')].map((dt) => [dt.textContent.trim(), dt.nextElementSibling.textContent.replace(/\s+/g, ' ').trim()])));
    await p.context().close();
    return rows;
  };
  for (const id of ['los-marineros-arrojan-a-jonas-al-mar', 'un-gran-pez-se-traga-a-jonas']) {
    const rows = await now(id);
    assert.match(rows['Qué pasa'] || '', /Jonás/, `${id}: the event is in the card`);
    assert.doesNotMatch(rows['Nínive'] || '', /Jonás/, `${id}: Jonah is not in Nineveh yet`);
  }
  assert.match((await now('jonas-predica-en-ninive'))['Nínive'] || '', /Jonás/, 'he is there when he preaches');
  const fleet = await now('flota-de-salomon-a-ofir');
  assert.match(fleet['Qué pasa'] || '', /Ofir/, 'the fleet is in the card');
  assert.doesNotMatch(fleet['Ofir'] || '', /Salomón|Hiram/, 'the kings are not in Ophir');
});

test('«Ahora mismo» never counts finer than the less exact of the two dates', async () => {
  const rows = async (hash) => {
    const p = await open('', hash);
    await p.waitForSelector('.ahora-kv', { state: 'attached', timeout: BOOT });
    const r = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.ahora-kv dt')].map((dt) => [dt.textContent.trim(), dt.nextElementSibling.textContent.replace(/\s+/g, ' ').trim()])));
    await p.context().close();
    return r;
  };
  // January of a year, seen by months, when the last thing that happened is of the year before and the source gives only
  // the year, as with the fall of Samaria.
  const january = await page.evaluate(() => {
    for (let y = -1500; y < 60; y++) {
      const x = BE.resumenAhora(y + 0.05), f = x.antes?.e.fecha;
      if (f && f.precision === 'año' && !f.aprox && !f.detalle && f.desde === y - 1 && f.hasta === y - 1 && !x.ahora.includes(x.antes.e)) return { t: y + 0.05, text: f.texto };
    }
    return null;
  });
  assert.ok(january, 'such a January exists');
  const { Antes } = await rows(`t=${january.t}&v=1&ahora=1`);
  assert.ok(Antes.endsWith(`${january.text}, el año anterior`), Antes);
  // Inside the years of the conquest, known only as a span.
  const conquest = await rows('t=-1469.9&v=1&ahora=1');
  for (const k of ['Antes', 'Qué viene']) assert.match(conquest[k], /entre 1473 y 1467 a\.e\.c\..*, por esos mismos años$/, k);
  const said = await page.evaluate(() => {
    const e = (id) => BE.D.eventos.find((x) => x.id === id).fecha, d = (t, f, falta, fino) => BE.distancia(t, f, { falta, fino });
    const nisan14 = e('muerte-de-jesus'), [a, b] = BE.ventanaFecha(nisan14), month = { desde: 33, hasta: 33, precision: 'mes', detalle: { mes: 'nisan' } }, m = BE.ventanaFecha(month), year = e('caida-de-samaria');
    const finer = [];
    for (const f of BE.D.eventos.map((x) => x.fecha).filter((x) => x && !x.detalle?.mes)) for (const falta of [false, true]) for (const step of [0.02, 0.4, 1.3]) {
      const v = BE.ventanaFecha(f), text = v && d(falta ? v[0] - step : v[1] + step, f, falta, true);
      if (text && /día|mes/.test(text)) finer.push(`${f.texto}: ${text}`);
    }
    return { finer, day: [d(b + 1.5 * BE.DIA, nisan14, false, true), d(a - 0.5 * BE.DIA, nisan14, true, true), d(b + 1.5 * BE.DIA, nisan14, false, false)],
      month: [d(m[1] + 0.01, month, false, true), d(m[0] - 0.2, month, true, true)], year: [d(-736.5, year, false, true), d(-739.1, year, true, true), d(-741.5, year, true, true)] };
  });
  assert.deepEqual(said.finer, [], 'without a month in the source, no days and no months');
  assert.deepEqual(said.day, ['hace 2 días', 'al día siguiente', 'ese mismo año']);
  assert.deepEqual(said.month, ['el mes anterior', 'dentro de 3 meses']);
  assert.deepEqual(said.year, ['hace 2 años', 'al año siguiente', 'dentro de 3 años']);
});

test('an approximate date never counts in days, and its distance says «unos», in months as in years', async () => {
  const said = await page.evaluate(() => {
    const d = (t, f, falta) => BE.distancia(t, f, { falta, fino: true });
    const about = (precision, detalle) => ({ desde: 33, hasta: 33, precision, aprox: true, detalle });
    const day = about('día', { mes: 'nisan', dia: 14 }), month = about('mes', { mes: 'nisan' }), [a, b] = BE.ventanaFecha(day), m = BE.ventanaFecha(month);
    const loose = [];   // every event of the data with an approximate month or day
    for (const f of BE.D.eventos.map((x) => x.fecha).filter((x) => x?.aprox && x.detalle?.mes)) for (const falta of [false, true]) for (const step of [0.004, 0.02, 0.4, 1.3, 3.3]) {
      const v = BE.ventanaFecha(f), text = v && d(falta ? v[0] - step : v[1] + step, f, falta);
      if (text && (/día/.test(text) || !/unos|alrededor|hacia|entre|esos/.test(text))) loose.push(`${f.texto}: ${text}`);
    }
    return { loose, day: [d(b + 1.5 * BE.DIA, day), d(b + 1.5 * BE.MES_LUNAR, day), d(a - 0.5 * BE.DIA, day, true), d((a + b) / 2, day)],
      month: [d(m[1] + 0.01, month), d(m[1] + 5.5 * BE.MES_LUNAR, month), d(m[0] - 5.5 * BE.MES_LUNAR, month, true)] };
  });
  assert.deepEqual(said.loose, []);
  assert.deepEqual(said.day, ['hace alrededor de un mes', 'hace unos 2 meses', 'alrededor de un mes después', 'hacia ese mismo mes']);
  assert.deepEqual(said.month, ['hace alrededor de un mes', 'hace unos 6 meses', 'dentro de unos 6 meses']);
});

test('the floating «Ahora mismo» counts again when the date moves inside one month', async () => {
  const p = await open('', 't=33.2600&v=1&ahora=1');
  await p.waitForSelector('#vista-ahora .ahora-kv', { state: 'attached', timeout: BOOT });   // out of sight: the card has the table
  // The card counts in years until the timeline reaches the scale of the address: only then does it say the days.
  await p.waitForFunction(() => ['#vista-ahora', '#panel'].every((root) => [...document.querySelectorAll(`${root} .ahora-kv dd`)].some((d) => /hace \d+ días$/.test(d.textContent.trim()))), null, { timeout: BOOT });
  const read = () => p.evaluate(() => {
    const row = (root) => Object.fromEntries([...document.querySelectorAll(`${root} .ahora-kv dt`)].map((dt) => [dt.textContent.trim(), dt.nextElementSibling.textContent.replace(/\s+/g, ' ').trim()]));
    return { floating: row('#vista-ahora').Antes, side: row('#panel').Antes };
  });
  const before = await read();
  await p.evaluate(() => { BE.irA(33.2750, 1); });
  await p.waitForFunction((old) => document.querySelector('#panel .ahora-kv') && ![...document.querySelectorAll('#panel .ahora-kv dd')].some((d) => d.textContent.replace(/\s+/g, ' ').trim() === old), before.side, { timeout: BOOT });
  await p.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
  const after = await read();
  await p.context().close();
  assert.match(before.floating, /hace \d+ días$/);
  assert.notEqual(after.side, before.side, 'the date moved enough for the distance to change');
  assert.equal(after.floating, after.side, 'both cards say the same');
});

test('an event whose window is its own date but for the cut at the end is not «estimated»; one placed inside its year is', async () => {
  // Seven events of Genesis with an exact year share that year with their neighbours in the account, as 101 of the 108
  // events with an exact year in a series already did on main: the part of the year is ours, so it says «estimated»,
  // and it never leaves the year the data gives. God taking Enoc joined them when Judas put Enoc's prophecy before it.
  // Isaac joined them when Esaú's move to Seír, which comes after his death (Gé 36:6; 35:29), was put right after it.
  const shared = ['muere-isaac', 'dios-toma-a-enoc', 'nacimiento-de-set', 'nacimiento-de-noe', 'dios-fija-120-anos', 'noe-sale-del-arca', 'pacto-con-noe'];
  const r = await page.evaluate((ids) => ids.map((id) => {
    const BE = window.BE, e = BE.D.eventos.find((x) => x.id === id);
    if (!e) return `${id} missing`;
    const w = BE.ventanaEvento(e), own = BE.ventanaFecha(e.fecha);
    const inside = w[0] >= own[0] - 1e-9 && w[1] <= own[1] + 1e-9;
    return `${id} ${BE.eventoEstimado(e)}${inside ? '' : ` outside its date ${w.map((x) => x.toFixed(4))}`}`;
  }), ['muerte-de-jehoas-de-juda', ...shared]);
  assert.deepEqual(r, ['muerte-de-jehoas-de-juda false', ...shared.map((id) => `${id} true`)]);
});

test('an old link to an event of a block takes the cursor to the event; the card and the header say what is estimated', async () => {
  // Before be-64b.15 the gathering at Mizpah sat in 1432 a.e.c.; links shared then carry that t, and no v.
  const id = 'israel-se-reune-en-mizpa-contra-guibea';
  const p = await open('', `t=-1432.7&sel=evento:${id}`);
  await p.waitForFunction(() => document.querySelector('#panel')?.textContent.includes('Cuándo'), null, { timeout: BOOT });
  await p.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));   // the card is painted first, the header in the next frame
  const r = await p.evaluate((id) => {
    const BE = window.BE, e = BE.D.eventos.find((x) => x.id === id), w = BE.ventanaEvento(e), t = window.__be.E.t;
    return { w, t, panel: document.querySelector('#panel').textContent.replace(/\s+/g, ' '), ayuda: document.querySelector('#fecha-valor').title };
  }, id);
  await p.context().close();
  assert.ok(r.w[0] <= r.t && r.t < r.w[1], `the cursor is inside the event (${r.t.toFixed(4)} in ${r.w.map((x) => x.toFixed(4))})`);
  assert.match(r.panel, /El texto no da cuánto tiempo pasa desde el suceso anterior/, 'the card says the text gives no interval');
  assert.match(r.ayuda, /Fecha estimada: sabemos el orden del relato/, `the header says the date is estimated: «${r.ayuda}»`);
  // A link whose t is inside the event stays where it is (the control), and a gap with a figure shows its reason.
  const q = await open('', 'sel=evento:israel-pierde-la-segunda-batalla-contra-benjamin');
  const dentro = await q.evaluate(() => { const BE = window.BE; const w = BE.ventanaEvento(BE.D.eventos.find((x) => x.id === 'israel-pierde-la-segunda-batalla-contra-benjamin')); return w[0] + (w[1] - w[0]) / 3; });
  await q.context().close();
  const q2 = await open('', `t=${dentro}&v=0.05&sel=evento:israel-pierde-la-segunda-batalla-contra-benjamin`);
  await q2.waitForFunction(() => document.querySelector('#panel')?.textContent.includes('Cuándo'), null, { timeout: BOOT });
  const r2 = await q2.evaluate(() => ({ t: window.__be.E.t, panel: document.querySelector('#panel').textContent.replace(/\s+/g, ' ') }));
  await q2.context().close();
  assert.ok(Math.abs(r2.t - dentro) < 1e-6, `a t inside the event is kept (${r2.t} and ${dentro})`);
  assert.match(r2.panel, /Plazo que da el texto\. Jue 20:22-25/, 'the card shows the reason of the gap');
});

test('during the baptism of Lydia the flag says Paul is in Philippi, on a desktop and on a phone', async () => {
  const w = await page.evaluate(() => window.BE.ventanaEvento(window.BE.D.eventos.find((e) => e.id === 'lidia-se-bautiza')));
  assert.ok(w, 'the baptism of Lydia exists');
  assert.ok(w[1] - w[0] < 0.5, `the baptism is placed inside the year, not over all of it (${w.map((x) => x.toFixed(4))})`);
  // The start, the middle and the end of its window: all of it is in Philippi, not only the middle of the year.
  const moments = [w[0] + 2e-4, (w[0] + w[1]) / 2, w[1] - 2e-4].map((x) => x.toFixed(4));
  for (const opts of [DESKTOP, PHONE]) {
    for (const t of moments) {
      const p = await open('', `t=${t}`, opts);
      await p.waitForFunction(() => document.querySelector('#pista')?.getAttribute('aria-valuetext'), null, { timeout: BOOT });
      const flag = await p.getAttribute('#pista', 'aria-valuetext');
      assert.match(flag, /Pablo en Filipos/, `${opts.viewport.width} px at ${t}: the flag says «${flag}»`);
      await p.context().close();
    }
  }
  assert.deepEqual(errors, [], 'no page error or console error while the pages loaded');
});

/** The stops of some journeys, by key, and the windows of some events, as the page places them. */
const placed = (journeys, events = []) => page.evaluate(([js, es]) => ({
  stops: Object.fromEntries(js.flatMap((id) => {
    const who = BE.duenoViaje(BE.D.viajes.find((v) => v.id === id));
    return (who === 'pablo' ? BE.P : BE.estancias(who)).filter((s) => s.viaje?.id === id).map((s) => [s.key, [s.a, s.b]]);
  })),
  events: Object.fromEntries(es.map((id) => [id, [...BE.ventanaEvento(BE.D.eventos.find((e) => e.id === id))]])),
}), [journeys, events]);

test('a stop dated «principios de» a year stands in that part of the year, and Tito is back in Corinto in the second half of 55', async () => {
  const { stops } = await placed(['febe-a-roma', 'viaje-de-maria-a-judea', 'viajes-de-aquila-y-priscila', 'tito-y-la-colecta-de-corinto']);
  for (const [key, from, to] of [['febe-a-roma/1', 56, 56.34], ['febe-a-roma/2', 56, 56.34], ['viaje-de-maria-a-judea/3', -1, -0.55],
    ['viajes-de-aquila-y-priscila/1', 49, 50.34], ['tito-y-la-colecta-de-corinto/4', 55.58, 56]]) {
    assert.ok(stops[key][0] >= from && stops[key][1] <= to, `${key}: ${stops[key]} is not in ${from}..${to}`);
  }
  const said = await page.evaluate((t) => { const w = BE.donde('pablo', t); return w.parada ? w.en.lugar.id : w.sig.lugar.id; }, stops['febe-a-roma/1'][0]);
  assert.notEqual(said, 'mileto');
});

test('«principios de» narrows only the year where a date ends, and «finales de» only the one where it starts', () => {
  const S = calc({ events: [] }), win = (desde, hasta, texto) => [...S.BE.ventanaFecha({ desde, hasta, tipo: 'anclada', texto })].map((x) => +x.toFixed(2));
  assert.deepEqual(win(56, 56, 'principios de 56 e.c.'), [56, 56.22]);
  assert.deepEqual(win(-1, -1, 'c. principios de 2 a.e.c.'), [-1, -0.78]);
  assert.deepEqual(win(-537, -536, 'finales de 538 o principios de 537 a.e.c.'), [-536.28, -535.78]);
  assert.deepEqual(win(-537, -536, 'entre finales de 538 y comienzos de 537 a.e.c.'), [-536.28, -535.78]);
  assert.deepEqual(win(33, 36, 'de principios de 33 e.c. a 36 e.c.'), [33, 37]);
  assert.deepEqual(win(-1069, -1039, 'entre 1070 y 1040 a.e.c. (tiempo narrativo: hacia el final del reinado de David)'), [-1069, -1038]);
});

test('what a letter asks for is dated with the letter', async () => {
  const { events } = await placed([], ['pablo-pide-perdonar-al-expulsado-de-corinto', 'pablo-escribe-2-corintios']);
  const [pardon, letter] = Object.values(events);
  assert.ok(pardon[0] >= letter[0] - 1e-9 && pardon[1] <= letter[1] + 1e-9, `${pardon} is not inside ${letter}`);
});

test('Manasés is taken to Babilonia, comes back and builds the wall at different dates of his reign', async () => {
  const { stops, events } = await placed(['manases-llevado-a-babilonia'], ['manases-construye-una-muralla-exterior', 'manases-quita-los-dioses-extranjeros-del-templo']);
  const [out, there, back] = [1, 2, 3].map((n) => stops[`manases-llevado-a-babilonia/${n}`]);
  assert.ok(out[0] < there[0] && there[0] < back[0] && back[1] < -661, `${out} | ${there} | ${back}`);
  const [wall, temple] = Object.values(events);
  assert.ok(back[0] <= wall[0] && wall[1] <= temple[0] && temple[1] <= -659, `${back} | ${wall} | ${temple}`);
});

test('Salomón sees his two ports in one trip, and is in Jerusalén when the queen of Sabá comes', async () => {
  const { stops, events } = await placed(['salomon-va-a-ezion-gueber'], ['la-reina-de-saba-visita-a-salomon']);
  const [port, next] = [2, 3].map((n) => stops[`salomon-va-a-ezion-gueber/${n}`]);
  assert.ok(next && Math.floor(port[0]) === Math.floor(next[0]) && next[1] < -998, `${port} | ${next}`);
  const visit = events['la-reina-de-saba-visita-a-salomon'];
  const seen = await page.evaluate((t) => ({ at: BE.donde('salomon', t)?.en.lugar.id, rules: BE.resumenAhora(t).gobierno.map((p) => p.persona) }), (visit[0] + visit[1]) / 2);
  assert.equal(seen.at, 'jerusalen');
  assert.ok(!seen.rules.includes('rehoboam'), `${seen.rules}`);
});

test('one meeting told in two journeys has one date', async () => {
  const { stops } = await placed(['regreso-del-funcionario-etiope', 'viajes-de-felipe']);
  assert.deepEqual(stops['regreso-del-funcionario-etiope/2'], stops['viajes-de-felipe/3']);
  assert.ok(stops['regreso-del-funcionario-etiope/2'][0] - stops['regreso-del-funcionario-etiope/1'][1] < 0.1, 'he leaves Jerusalén days before, not years');
  const met = stops['viajes-de-felipe/3'];
  const seen = await page.evaluate((t) => ['felipe-evangelizador', 'eunuco-etiope'].map((id) => { const w = BE.donde(id, t); return [w.en.lugar.id, w.incierto]; }), (met[0] + met[1]) / 2);
  assert.deepEqual(seen, [['camino-de-jerusalen-a-gaza', true], ['camino-de-jerusalen-a-gaza', true]], 'they meet on the road, at no sure point, and not in the town');
});
