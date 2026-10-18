// Starts `gpm serve` on a throwaway copy of the fixture repository so tests can edit the roadmap
// without touching the checked-in files. Used by playwright.config.ts as the web server command.
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const work = join(tmpdir(), 'gpm-e2e-work');
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
cpSync(join(here, 'fixtures'), work, { recursive: true });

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
