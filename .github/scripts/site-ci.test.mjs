import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import os from 'node:os';
import path from 'node:path';
import { choose, fingerprint, matches, plan, run, seconds } from './site-ci.mjs';
import { fixtureData } from '../../tests/site/fixture-data.mjs';

const read = (file) => fs.readFileSync(file, 'utf8');
const suite = (name) => read(`tests/site/${name}.test.mjs`);
const workflow = (name) => read(`.github/workflows/${name}.yml`);

test('no fixture unconditionally builds the site', () => {
  const rebuilds = fs.readdirSync('tests/site').filter(f => f.endsWith('.test.mjs') &&
    /^  execFileSync\('python3', .*scripts\/build\.py/m.test(read('tests/site/' + f)));
  assert.deepEqual(rebuilds, []);
});

test('all workflow actions are pinned and checks have minimal privileges', () => {
  for (const file of fs.readdirSync('.github/workflows')) {
    for (const line of read('.github/workflows/' + file).split('\n').filter(l => /uses: /.test(l))) {
      assert.match(line, /@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
    }
  }
  assert.match(workflow('validar'), /permissions:\n  contents: read\n\n/);
  assert.match(workflow('validar'), /persist-credentials: false/);
  assert.match(workflow('stale'), /permissions:\n  actions: write\n  issues: write\n\n/);
  assert.match(workflow('sitio'), /npm install .*--ignore-scripts/);
});

test('Pages waits for a green site run and retries an unavailable artifact only once', () => {
  const pages = workflow('pages');
  assert.match(pages, /workflow_run\.conclusion == 'success'/);
  assert.equal(pages.match(/uses: actions\/deploy-pages@/g)?.length, 2);
  assert.match(pages, /steps.deploy.outcome == 'failure'/);
});

test('filtered mark tests always check browser failures', () => {
  const source = suite('timeline-marks');
  const cleanup = source.match(/after\(async \(\) => \{([\s\S]*?)\n\}\);/)[1];
  for (const errors of ['errors', 'failed']) assert.ok(cleanup.includes(`assert.deepEqual(${errors}, [])`));
});

test('graph checks require rendered edges and cap missing passages at 36', () => {
  const source = suite('graph-edges');
  assert.ok(source.includes('assert.ok(drawn.length > 0'));
  assert.ok(Number(source.match(/NO_PASSAGE_TODAY = (\d+);/)?.[1]) <= 36);
});

test('speed budgets include the browser frame, not just drawing functions', () => {
  const speed = suite('timeline-marks').split('speed at milenios')[1].split('await p.context().close()')[0];
  assert.ok(speed.includes('BE.programar()') && speed.includes('assert.ok(m.frame'));
});

test('history and notes wait for browser state', () => {
  for (const name of ['notes', 'historia']) assert.ok(!suite(name).includes('waitForTimeout('), name);
});

test('an omitted file fails the manifest before a matrix or smoke run can start', () => {
  const shards = plan();
  const listed = new Set(shards.flatMap(s => s.parts.map(p => p.file)));
  assert.equal(listed.size, Object.keys(seconds).length);
  const incomplete = { ...seconds };
  delete incomplete['tour-focus'];
  assert.throws(() => plan(incomplete), /Every tests\/site file/);
});

test('every split covers new names once, including the axe summary alongside its scans', () => {
  const all = plan().flatMap(s => s.parts);
  function included(file, name) {
    return all.filter(p => p.file === `tests/site/${file}.test.mjs` && p.flags.every(flag => {
      const pattern = flag.slice(flag.indexOf('=') + 1);
      return RegExp(pattern).test(name) === flag.startsWith('--test-name-pattern');
    }));
  }
  for (const name of ['1440: clicking a mark keeps the scale', '430: clicking a mark keeps the scale',
    '430: every mark in view has its whole name', 'a new test']) {
    assert.equal(included('timeline-marks', name).length, 1, name);
  }
  assert.equal(included('accesibilidad', 'new keyboard case').length, 1);
  const scans = included('accesibilidad', 'axe finds nothing outside the allowlist');
  assert.equal(scans.length, 1);
  assert.deepEqual(included('accesibilidad', 'every allowlist entry is still needed and says why'), scans);
});

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'site-ci-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('any byte or filename change invalidates reuse, including generated and hidden files', t => {
  const dir = scratch(t);
  const file = path.join(dir, 'data.json');
  fs.writeFileSync(file, 'x');
  const original = fingerprint([dir]);
  fs.writeFileSync(file, 'y');
  assert.notEqual(fingerprint([dir]), original);
  fs.writeFileSync(file, 'x');
  assert.equal(fingerprint([dir]), original);
  fs.renameSync(file, path.join(dir, '.fixture'));
  assert.notEqual(fingerprint([dir]), original);
});

test('only a full green main push of this workflow can vouch for an identical build', () => {
  const green = { path: '.github/workflows/sitio.yml', event: 'push', head_branch: 'main', conclusion: 'success' };
  const get = (runs, expired = false) => endpoint => {
    const id = endpoint.match(/^runs\/(\d+)$/)?.[1];
    if (id) return runs[id];
    assert.equal(endpoint, 'artifacts?name=site-abc&per_page=30');
    return { artifacts: runs.map((r, i) => ({ name: 'site-abc', expired, created_at: r.created_at ?? `2026-12-${28 - i}T10:00:00Z`, workflow_run: { id: i } })) };
  };
  assert.ok(matches('site-abc', get([green])));
  // A pull request with the same content comes first in the list; the main run still counts.
  assert.ok(matches('site-abc', get([{ ...green, event: 'pull_request' }, green])));
  // The newest full run on main decides, whatever the order of the list: a failure or a run still going beats an older green one.
  for (const conclusion of ['failure', null]) {
    assert.equal(matches('site-abc', get([{ ...green, conclusion }, green])), false);
    assert.equal(matches('site-abc', get([{ ...green, created_at: '2026-12-01T10:00:00Z' }, { ...green, conclusion, created_at: '2026-12-02T10:00:00Z' }])), false);
  }
  assert.ok(matches('site-abc', get([green, { ...green, conclusion: 'failure' }])));
  assert.equal(matches('site-abc', get([])), false);
  assert.equal(matches('site-abc', get([green], true)), false);
  for (const data of [{ event: 'pull_request' }, { head_branch: 'topic' }, { conclusion: 'failure' }, { path: '.github/workflows/otro.yml' }]) {
    assert.equal(matches('site-abc', get([{ ...green, ...data }])), false);
  }
  assert.equal(matches('site-abc', () => ({})), false);
});

test('only a failed file retries with tracing, and a green retry cannot hide it', t => {
  const dir = scratch(t);
  const log = path.join(dir, 'log');
  const parts = ['pass', 'flaky'].map(name => {
    const file = path.join(dir, name + '.test.mjs');
    fs.writeFileSync(file, `
      import { test } from 'node:test';
      import fs from 'node:fs';
      test('${name}', () => {
        fs.appendFileSync(${JSON.stringify(log)}, '${name} ' + Boolean(process.env.BE_TRACES) + '\\n');
        if ('${name}' === 'flaky' && !process.env.BE_TRACES) throw Error('first run');
      });
    `);
    return { file, flags: [] };
  });
  assert.throws(() => run(parts, dir), /Failed on first attempt: .*flaky\.test\.mjs/);
  assert.equal(read(log), 'pass false\nflaky false\nflaky true\n');
  assert.throws(() => run([{ ...parts[0], flags: ['--test-name-pattern=missing'] }], dir), /Failed on first attempt/);
});

test('a modified fixture cannot overwrite the shared build', t => {
  const dir = scratch(t);
  for (const name of ['data.json', 'data.js', 'data.core.json', 'data.detail.json', 'data.en.json', 'data.en.js', 'stats.json']) {
    fs.writeFileSync(path.join(dir, name), name);
  }
  const saved = process.env.BE_DATA_FILE;
  process.env.BE_DATA_FILE = path.join(dir, 'data.json');
  t.after(() => {
    if (saved === undefined) delete process.env.BE_DATA_FILE;
    else process.env.BE_DATA_FILE = saved;
  });
  const copy = fixtureData(dir);
  t.after(() => fs.rmSync(copy, { recursive: true, force: true }));
  assert.deepEqual(fs.readdirSync(copy).sort(), fs.readdirSync(dir).sort());
  fs.writeFileSync(path.join(copy, 'data.json'), 'modified');
  assert.equal(read(process.env.BE_DATA_FILE), 'data.json');
});

test('a dependency change that leaves the built site identical still runs the full suite', () => {
  assert.match(read('.github/scripts/site-ci.mjs'), /fingerprint\(\[[^\]]*'requirements\.txt'/);
});

test('a file or a complement part that runs no test fails instead of passing empty', t => {
  const file = path.join(scratch(t), 'one.test.mjs');
  fs.writeFileSync(file, "import test from 'node:test'; test('alpha', () => {});");
  run([{ file, flags: [] }], '');
  assert.throws(() => run([{ file, flags: ['--test-skip-pattern=alpha'] }], ''), /Failed on first attempt/);
  fs.writeFileSync(file, '');
  assert.throws(() => run([{ file, flags: [] }], ''), /Failed on first attempt/);
});

test('split files have no nested tests, because a name filter can drop them from every part', () => {
  for (const [name] of Object.entries(seconds).filter(([, value]) => Array.isArray(value))) {
    assert.doesNotMatch(suite(name), /\b(?:t|ctx)\.test\(|\bdescribe\(|\bsuite\(/, name);
  }
});

test('a new Pages run waits for the current deployment instead of cancelling it', () => {
  assert.match(workflow('pages'), /group: pages\n      cancel-in-progress: false\n/);
});

test('a smoke run never renews the evidence of a full run, and a manual run is always full', () => {
  assert.deepEqual(choose('site-abc', 'push', () => true), { name: 'site-abc-smoke', smoke: true });
  assert.deepEqual(choose('site-abc', 'pull_request', () => false), { name: 'site-abc', smoke: false });
  assert.deepEqual(choose('site-abc', 'workflow_dispatch', () => true), { name: 'site-abc', smoke: false });
});

test('a manual site run cannot cancel the push run that Pages waits for', () => {
  assert.match(workflow('sitio'), /group: sitio-\$\{\{ github\.ref \}\}-\$\{\{ github\.event_name == 'workflow_dispatch' && github\.run_id \|\| 'auto' \}\}/);
});
