import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from './main.js';

/** Test helpers: a temporary copy of a fixture repository and a way to run the CLI in it. */
export interface Sandbox {
  dir: string;
  run(argv: string[]): Promise<{ code: number; out: string; err: string }>;
  write(path: string, content: string): void;
  copy(name: string): void;
  dispose(): void;
}

export function sandbox(prefix: string): Sandbox {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  return {
    dir,
    async run(argv) {
      let out = '';
      let err = '';
      const code = await main(argv, {
        out: (t) => (out += t),
        err: (t) => (err += t),
        cwd: () => dir,
        readFile: (p) => readFileSync(p, 'utf8'),
        fileExists: (p) => existsSync(p),
        waitForExit: () => Promise.resolve(),
      });
      return { code, out, err };
    },
    write(path, content) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), content);
    },
    copy(name) {
      const from = fileURLToPath(new URL(`../../extractor-ts/fixtures/${name}`, import.meta.url));
      cpSync(from, dir, { recursive: true, filter: (src) => !src.includes('.gpm') });
    },
    dispose() {
      rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
    },
  };
}

/**
 * The `layered` fixture scanned as the base (saved to `base.json`), then changed: one added file,
 * one removed import (app no longer uses util), one new package dependency (core uses util, which
 * closes a cycle). The latest snapshot is the changed state.
 */
export async function layeredPair(box: Sandbox): Promise<void> {
  box.copy('layered');
  await box.run(['scan']);
  writeFileSync(
    join(box.dir, 'base.json'),
    readFileSync(join(box.dir, '.gpm/snapshots/latest.json')),
  );
  box.write(
    'packages/app/src/index.ts',
    "import { core } from '@ly/core';\nexport const app = core;\n",
  );
  box.write(
    'packages/core/src/index.ts',
    "import { util } from '@ly/util';\nexport const core = util;\n",
  );
  box.write('packages/core/src/extra.ts', 'export const extra = 1;\n');
  await box.run(['scan']);
}
