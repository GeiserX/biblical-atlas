// What the atlas tells its readers about its sources: that each fact links to its source, and nothing more. The texts
// for readers (the site's pages and messages, the README, the published pages of the documentation) never say that the
// content comes from a given site, nor that it is not copied. The links themselves, and the names of the linked
// publications, stay.
//
//   node --test tests/site/textos-fuentes.test.mjs
//
// No browser, no data. The working rules for contributors (CONTRIBUTING.md, docs/investigacion/, docs/decisiones.md, the
// validator) are not texts for readers and are not read here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const LECTORES = ['site/index.html', 'site/acerca.html', 'site/calendario.html', 'site/js', 'README.md', 'zensical.toml',
  'docs/index.md', 'docs/getting-started.md', 'docs/usage.md', 'docs/how-it-works.md'];
// Sentences that name where the content comes from, or say it is not copied.
const PROHIBIDAS = [
  /\bno (?:se )?copia(?:mos|n)?\b/i, /\bnunca (?:se )?copia(?:mos)?\b/i, /\bnada se copia\b/i, /\bsolo enlaza\b/i,
  /fuente (?:principal )?(?:es|en) (?:jw\.org|wol)/i, /\bsalen? de (?:jw\.org|wol|estas publicaciones de jw)/i,
  /de jw\.org gana/i, /\bfuentes citadas\b/i, /\bfuentes de jw\.org\b/i, /\bsolo cuando jw\.org/i,
  /tabla A7 de la TNM/i, /y de jw\.org\b/i, /de las que sale cada dato/i, /de jw\.org que lo sostiene/i,
  // The words of the cards, the legend and the filter: they name the kind of source, not the site.
  /\b(?:según|por) jw\.org\b/i, /\bcita jw\.org\b/i, /\bjw\.org (?:ha usado|usa|use)\b/i, /\bBiblia (?:y|ni|o) (?:(?:una )?publicación de )?jw\.org\b/i,
  /\bfechas? de jw\.org\b/i, /\bres[uú]menes nuestros\b/i,
  // The general shapes, so that a new wording of the same idea fails too: any «de/según/por jw.org» (the links that only
  // say where to read, «en jw.org», stay), a publication «de jw.org», content taken or coming from it, and any «not
  // copied».
  /\b(?:de|según|por|desde) (?:wol\.)?jw\.org\b/i, /\bpublicaci(?:ón|ones) de jw\b/i,
  /\b(?:extra[ií]d|tomad|sacad|copiad|procede|viene|sale)\w* de (?:(?:la )?web de )?(?:jw|wol|sus publicaciones)\b/i,
  /\b(?:no|nunca|jam[aá]s|ni)\s+(?:se\s+|lo\s+|la\s+|los\s+|las\s+)?copi(?:a|amos|an|ado|ados|ada|adas|ar)\b/i, /\bsin copiar\b/i,
];
// Names of things that are themselves on jw.org, not claims about where the content comes from: the videos section and
// «No es un sitio de jw.org».
const PERMITIDAS = [/v[ií]deos (?:p[uú]blicos )?de jw\.org/gi, /un sitio de jw\.org/gi];

function ficheros(rel) {
  const p = ROOT + rel;
  if (!fs.statSync(p).isDirectory()) return [rel];
  return fs.readdirSync(p, { recursive: true }).filter((f) => String(f).endsWith('.js')).map((f) => `${rel}/${f}`);
}
// A comment in the code is for whoever edits it, not for readers.
// A block comment keeps its line breaks, so the line numbers in a failure are the file's own.
const sinComentarios = (rel, s) => (rel.endsWith('.js')
  ? s.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, '')).replace(/^\s*\/\/.*$/gm, '') : s);

test('no text for readers says where the content comes from or that it is not copied', () => {
  const hallados = [];
  for (const rel of LECTORES.flatMap(ficheros)) {
    const texto = sinComentarios(rel, fs.readFileSync(ROOT + rel, 'utf8'));
    texto.split('\n').forEach((original, i) => {
      const linea = PERMITIDAS.reduce((l, re) => l.replace(re, ''), original);
      for (const re of PROHIBIDAS) if (re.test(linea)) hallados.push(`${rel}:${i + 1} ${re} «${original.trim().slice(0, 120)}»`);
    });
  }
  assert.deepEqual(hallados, []);
});

test('each of those texts still says that facts link to their sources', () => {
  for (const rel of ['site/index.html', 'site/acerca.html', 'README.md', 'docs/index.md', 'zensical.toml', 'docs/how-it-works.md']) {
    assert.match(fs.readFileSync(ROOT + rel, 'utf8'), /enlaza(?:do)? a su fuente|enlazado a su fuente|enlaza a la página/, rel);
  }
});

test('«Proponer una corrección» names a file that exists, for one record of each kind (F-063)', () => {
  // The function alone, as the site runs it: the folders in its table are those of data/, not the Spanish ones they had.
  const code = fs.readFileSync(`${ROOT}site/js/ficha.js`, 'utf8');
  const tabla = /const CARPETA = \{[^}]*\};/.exec(code)?.[0], funcion = /function ficheroDe\([\s\S]*?\n\}/.exec(code)?.[0];
  const CARPETA = new Function(`${tabla} return CARPETA;`)();
  for (const [tipo, carpeta] of Object.entries(CARPETA)) assert.ok(fs.existsSync(`${ROOT}data/${carpeta}`), `${tipo}: data/${carpeta} does not exist`);
  assert.ok(funcion, 'the site has no function that names the file of a record');
  const ficheroDe = new Function('BE', `${tabla} ${funcion} return ficheroDe;`)({ pasajeDeId: (id) => ({ libro: { slug: { hch: 'hechos' }[id.split('-')[0]] } }) });
  for (const [tipo, carpeta] of Object.entries(CARPETA)) {
    const id = fs.readdirSync(`${ROOT}data/${carpeta}`).find((f) => f.endsWith('.yaml')).slice(0, -5);
    assert.ok(fs.existsSync(ROOT + ficheroDe(tipo, id)), `${tipo}: ${ficheroDe(tipo, id)}`);
  }
  const otros = { parada: ['segundo-viaje/9', 'data/journeys/segundo-viaje.yaml'], libro: ['hechos', 'data/books.yaml'], pasaje: ['hch-16', 'data/coverage/hechos.yaml'] };
  for (const [tipo, [id, fichero]] of Object.entries(otros)) {
    assert.equal(ficheroDe(tipo, id), fichero);
    assert.ok(fs.existsSync(ROOT + fichero), fichero);
  }
});

test('one wording for a doubtful date and one name for the reading, on the cards (I-19)', () => {
  const tipos = ['evento', 'parada', 'hallazgo', 'viaje', 'libro', 'pasaje', 'persona', 'periodo', 'lugar', 'carta'];
  for (const t of tipos) {
    const js = sinComentarios(`site/js/tipos/${t}.js`, fs.readFileSync(`${ROOT}site/js/tipos/${t}.js`, 'utf8'));
    assert.doesNotMatch(js, /orden seguro/, `${t}.js`);
    assert.doesNotMatch(js, />Modo lectura</, `${t}.js`);
  }
});

test('what the data says of the wreck, of Ezekiel 7, of two journeys and of two places (F-101, F-102, F-149, F-150, F-191)', () => {
  const leer = (rel) => fs.readFileSync(`${ROOT}data/${rel}.yaml`, 'utf8').replace(/\s+/g, ' ');
  const resumen = (rel) => /summary: (.*?) (?:type|date|places|people|relations|passages|sources|names|kind|other_names|reason|[a-z_]+): /.exec(leer(rel))[1];
  assert.match(resumen('events/el-barco-encalla-en-malta'), /Malta/);
  assert.match(resumen('events/ezequiel-anuncia-el-fin-de-la-tierra-de-israel'), /desterrados junto al río Kebar/);
  assert.match(leer('journeys/viaje-a-roma'), /El barco solo pasa frente a él; no desembarcan\./);
  assert.match(resumen('journeys/primer-viaje'), /mismas ciudades de Galacia y navegan de Atalia a Siria/);
  assert.match(resumen('periods/potencia-babilonica'), /con capital en Babilonia/);
  assert.match(resumen('places/belen'), /a unos 9 km de Jerusalén/);
});

test('«Acerca de» and the 404 page in plain words (F-143, F-164, F-165, F-193, F-195)', () => {
  const acerca = fs.readFileSync(`${ROOT}site/acerca.html`, 'utf8').replace(/\s+/g, ' ');
  assert.match(acerca, /cuando cita versículos, los verás allí resaltados/);
  assert.doesNotMatch(acerca, /fragmento/);
  assert.match(acerca, /No sabemos qué pasaje ni qué persona/);
  const lineas = /<ul class="atribucion">(.*?)<\/ul>/.exec(acerca)?.[1].match(/<li>.*?<\/li>/g) || [];
  assert.deepEqual(lineas.map((x) => /<li>(Mapa antiguo|Mapa actual): «biblical-atlas · /.exec(x)?.[1]), ['Mapa antiguo', 'Mapa actual']);
  assert.match(lineas[0], /Natural Earth/); assert.match(lineas[1], /OpenStreetMap/);
  assert.match(acerca, /Código en GitHub \(se abre en otra pestaña\)/);
  const no = fs.readFileSync(`${ROOT}site/404.html`, 'utf8');
  assert.match(no, /biblical-atlas/); assert.doesNotMatch(no, /Atlas Bíblico/); assert.match(no, /tokens\.css/);
  for (const url of ['/', '/calendario.html', '/acerca.html']) assert.ok(no.includes(`href="${url}"`), url);
});
