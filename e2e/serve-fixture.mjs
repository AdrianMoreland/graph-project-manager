// Starts `gpm serve` on a throwaway copy of the fixture repository so tests can edit the roadmap
// without touching the checked-in files. Used by playwright.config.ts as the web server command.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const work = join(tmpdir(), 'gpm-e2e-work');
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
cpSync(join(here, 'fixtures'), work, { recursive: true });

// A small scanned repository for the explorer: two files that import each other (an import cycle,
// so there is a finding) and one that imports them. Written here, not checked in, so this
// repository's own scan does not see the cycle.
const src = join(work, 'src');
mkdirSync(src, { recursive: true });
writeFileSync(join(work, 'package.json'), '{ "name": "fixture-app", "private": true }\n');
writeFileSync(
  join(src, 'orders.ts'),
  "import { price } from './pricing';\nexport const order = () => price();\n",
);
writeFileSync(
  join(src, 'pricing.ts'),
  "import { order } from './orders';\nexport const price = (): unknown => order;\n",
);
writeFileSync(
  join(src, 'main.ts'),
  "import { order } from './orders';\nexport const main = () => order();\n",
);

const cli = join(here, '..', 'packages', 'cli', 'dist', 'index.js');
execFileSync(process.execPath, [cli, 'scan'], { cwd: work, stdio: 'inherit' });
// `gpm serve` scans and reads `.gpm/` relative to its working directory.
process.chdir(work);

process.argv.push(
  'serve',
  '--roadmap',
  join(work, 'roadmap.md'),
  '--port',
  '4799',
  '--web',
  join(here, '..', 'apps', 'web', 'dist'),
);
await import('../packages/cli/dist/index.js');
