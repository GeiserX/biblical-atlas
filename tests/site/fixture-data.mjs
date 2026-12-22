// Four suites create modified data sets below this directory. Give each its own
// writable scratch space, never the directory that cleanup would then remove.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function fixtureData(root) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'be-site-'));
  try {
    if (process.env.BE_DATA_FILE) {
      const source = path.dirname(path.resolve(process.env.BE_DATA_FILE));
      for (const name of ['data.json', 'data.js', 'data.core.json', 'data.detail.json', 'data.en.json', 'data.en.js', 'stats.json']) {
        const file = name === 'data.json' ? process.env.BE_DATA_FILE : path.join(source, name);
        fs.copyFileSync(file, path.join(tmp, name), fs.constants.COPYFILE_FICLONE);
      }
    } else {
      execFileSync('python3', [path.join(root, 'scripts/build.py'), '--out', tmp], { cwd: root, stdio: 'pipe' });
    }
    return tmp;
  } catch (error) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw error;
  }
}
