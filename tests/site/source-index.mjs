// index.html as it is in git, with its scripts one by one. In CI site/ is what gets published (scripts/publish.py), where
// index.html loads them joined in js/app.js; the separate files are still there. A test that swaps or delays one script
// opens the site with this page instead.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export function sourceIndex(siteDir) {
  const here = fs.readFileSync(path.join(siteDir, 'index.html'), 'utf8');
  if (here.includes('src="js/base.js"')) return here;
  return execFileSync('git', ['-C', ROOT, 'show', 'HEAD:site/index.html'], { encoding: 'utf8' });
}
