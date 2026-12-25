import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Seconds of test bodies in run 51035346243, rounded up (before removing
// tracing); `follow` is from run 51501709307 (97)
// with about 18 more for the four tests of a place that is only passed, and `phone-layout` from run 51602180118
// (213) with about 49 more for the thirteen tests added after it. Keep all axe scans and their
// aggregate allowlist check together.
// Each split has one automatic complement so even a new test runs exactly once.
export const seconds = {
  'accesibilidad': [
    ['^axe finds |^every allowlist entry', 588], [null, 201],
  ],
  'area-desconocida': 94,
  'buscar-lectura': 20,
  'account-dates': 1,
  'capitulo-fuente': 1,
  'citas-datos': 1,
  'content-types': 1,
  'data-chunks': 173,
  'date-picker': 111,
  'destinos-paralelos': 67,
  'enlaces-pasaje': 64,
  'enlaces-pasaje-reglas': 1,
  'enlaces-versiculos': 1,
  'estancias-sin-punto': 34,
  'failure-traces': 2,
  'ficha-persona': 28,
  'first-load': 240,
  'follow': 115,
  'fondos': 60,
  'fundir-claves': 1,
  'graph-cards': 214,
  'graph-edges': 33,
  'graph-events': 109,
  'graph-overlap': 81,
  'graph-paths': 26,
  'graph-shapes': 42,
  'graph-touch': 115,
  'historia': 271,
  'interaction-work': 4,
  'landing': 192,
  'language': 40,
  'lectura-foco': 13,
  'map-frame': 152,
  'map-journeys': 145,
  'map-labels': 91,
  'map-legend': 42,
  'map-modern-names': 1,
  'map-shapes': 83,
  'migrar-claves': 1,
  'navigation': 73,
  'notes': 319,
  'now-table': 1,
  'offline': 112,
  'offline-notice': 1,
  'phone-layout': 262,
  'pruned-controls': 25,
  'place-parts': 1,
  'playback-companions': 88,
  'portada-destinos': 1,
  'portada-reglas': 1,
  'presence-rules': 20,
  'relato-cadenas': 2,
  'return-link': 1,
  'search-namesakes': 118,
  'search-other-names': 1,
  'search-popular-words': 2,
  'shell': 60,
  'sw-teselas': 1,
  'tema-oscuro': 440,
  'textos-fuentes': 1,
  'timeline-acts': 17,
  'timeline-edges': 84,
  'timeline-lane-names': 20,
  'timeline-marks': [
    ['^1440: clicking a mark keeps the scale', 447, 1],
    ['^430: clicking a mark keeps the scale', 415, 1],
    ['every mark in view has its whole name', 162],
    [null, 477],
  ],
  'timeline-placement': 42,
  'timeline-playback': 104,
  'timeline-playstop': 1,
  'timeline-rows': 1,
  'timeline-scrollbar': 19,
  'timeline-selection': 1,
  'tour-dates': 1,
  'tour-focus': 427,
  'visit-history': 1,
  'week': 85,
  'week-rules': 1,
};

export function plan(manifest = seconds, count = 11) {
  const files = fs.readdirSync('tests/site', { recursive: true }).filter(f => f.endsWith('.test.mjs'));
  assert.deepEqual(Object.keys(manifest).map(n => n + '.test.mjs').sort(), files.sort(),
    'Every tests/site file needs a duration in site-ci.mjs');
  const parts = Object.entries(manifest).flatMap(([name, value]) => {
    const file = `tests/site/${name}.test.mjs`;
    if (typeof value === 'number') return [{ file, time: value, flags: [] }];
    assert.equal(value.at(-1)[0], null);
    const previous = [];
    return value.map(([pattern, time, expected]) => {
      const flags = previous.length ? ['--test-skip-pattern=' + previous.join('|')] : [];
      if (pattern !== null) {
        flags.push('--test-name-pattern=' + pattern);
        previous.push(pattern);
      }
      return { file, time, flags, expected };
    });
  });
  const shards = Array.from({ length: count }, () => ({ time: 0, parts: [] }));
  for (const part of parts.sort((a, b) => b.time - a.time)) {
    const shard = shards.reduce((a, b) => a.time <= b.time ? a : b);
    shard.parts.push(part);
    shard.time += part.time;
  }
  return shards;
}

const smoke = [{ file: 'tests/site/landing.test.mjs', expected: 1, flags: ['--test-name-pattern=^a cold open shows the landing'] }];

export function run(parts, traces) {
  const failed = [];
  function attempt({ file, flags, expected }, retry) {
    const env = { ...process.env, NO_COLOR: '1' };
    delete env.NODE_TEST_CONTEXT;
    delete env.FORCE_COLOR;
    delete env.BE_TRACES;
    if (retry) env.BE_TRACES = traces;
    console.log(`\n${retry ? 'Trace retry' : 'Run'}: ${file} ${flags.join(' ')}`);
    const result = spawnSync(process.execPath, ['--test', '--test-reporter=spec',
      '--import', './tests/site/content-types.mjs', '--import', './tests/site/failure-traces.mjs',
      ...flags, file], { env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    if (result.error) throw result.error;
    process.stdout.write(result.stdout);
    process.stderr.write(result.stderr);
    // Node reports the file itself as a passing test when no test in it runs.
    const pattern = flags.find(f => f.startsWith('--test-name-pattern='))?.slice('--test-name-pattern='.length);
    const passed = Number(result.stdout.match(/^ℹ pass (\d+)$/m)?.[1]);
    const names = [...result.stdout.matchAll(/^\s*✔ (.+) \([\d.]+ms\)$/gm)].map(m => m[1])
      .filter(n => path.resolve(n) !== path.resolve(file));
    if (!names.length) return false;
    if (pattern) {
      if (!names.some(n => RegExp(pattern).test(n))) return false;
      if (expected !== undefined && passed !== expected) return false;
    }
    return result.status === 0 && passed > 0 &&
      /^ℹ skipped 0$/m.test(result.stdout) && /^ℹ todo 0$/m.test(result.stdout);
  }
  for (const part of parts) if (!attempt(part, false)) failed.push(part);
  for (const part of failed) attempt(part, true);
  if (failed.length) throw new Error('Failed on first attempt: ' + failed.map(p => p.file).join(', '));
}

// Length-delimited paths and contents, including the generated files ignored
// by git and the auxiliary inputs read by tests.
export function fingerprint(roots) {
  const hash = createHash('sha256');
  for (const root of roots) {
    const files = fs.statSync(root).isDirectory()
      ? fs.readdirSync(root, { recursive: true }).map(f => path.join(root, f)).sort() : [root];
    for (const file of files) {
      const stat = fs.lstatSync(file);
      if (stat.isDirectory()) continue;
      assert.ok(stat.isFile(), `Unexpected input: ${file}`);
      hash.update(JSON.stringify([file, stat.size])).update(fs.readFileSync(file));
    }
  }
  return hash.digest('hex');
}

export function matches(name, get) {
  try {
    const { artifacts } = get(`artifacts?name=${name}&per_page=30`);
    const newest = artifacts.filter(a => a.expired === false && a.name === name)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    for (const a of newest) {
      const run = get(`runs/${a.workflow_run.id}`);
      if (run.path !== '.github/workflows/sitio.yml' || run.event !== 'push' || run.head_branch !== 'main') continue;
      return run.conclusion === 'success';   // only the last one counts: an older green one may be a flaky pass
    }
    return false;
  } catch (error) {
    console.warn('No confirmed green baseline:', error.message);
    return false;
  }
}

// Only a full run leaves an artifact with the plain name, so the age of the
// evidence is bounded by the artifact retention in sitio.yml.
export function choose(name, event, green) {
  const smoke = event !== 'workflow_dispatch' && green(name);
  return { name: smoke ? name + '-smoke' : name, smoke };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const shards = plan();
  const [command, index] = process.argv.slice(2);
  if (command === 'check') {
    for (const shard of shards) console.log(shard.time, shard.parts.map(p => path.basename(p.file)).join(' '));
  } else if (command === 'prepare') {
    // Both the Playwright browser revision and axe version are pinned in sitio.yml.
    const key = 'site-' + fingerprint(['site', 'tests', '.github/scripts', '.github/workflows/sitio.yml',
      'requirements.txt', 'data', 'scripts/homonyms.py', 'scripts/validate.py', 'scripts/bible_coverage.py', 'scripts/formas.py', 'scripts/languages.py', 'README.md', 'zensical.toml',
      'docs/index.md', 'docs/getting-started.md', 'docs/usage.md', 'docs/how-it-works.md']);
    const { name, smoke: reuse } = choose(key, process.env.GITHUB_EVENT_NAME, key => matches(key, endpoint => JSON.parse(execFileSync('gh', ['api',
      `repos/${process.env.GITHUB_REPOSITORY}/actions/${endpoint}`], { encoding: 'utf8', timeout: 10000 }))));
    const matrix = reuse ? ['smoke'] : shards.map((_, i) => String(i));
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `name=${name}\nmatrix=${JSON.stringify(matrix)}\n`);
    console.log(name, reuse ? 'matches green main' : 'full suite');
  } else if (command === 'run') {
    run(index === 'smoke' ? smoke : shards[index].parts, path.join(process.env.RUNNER_TEMP, 'trazas'));
  } else {
    throw new Error('Expected check, prepare or run <index>');
  }
}
