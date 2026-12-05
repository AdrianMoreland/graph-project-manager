import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listSourceFiles } from './discover.js';

describe('listSourceFiles', () => {
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'gpm-discover-'));
    const files = {
      'src/a.ts': 'export const a = 1;\n',
      'apps/web/dist/assets/index.js': 'import "./chunk.js";\n',
      'apps/web/dist/assets/chunk.js': 'import "./index.js";\n',
      'packages/x/.turbo/out.js': 'export {};\n',
    };
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(root, path, '..'), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    execFileSync('git', ['init', '-q'], { cwd: root });
    execFileSync('git', ['add', '-A', '-f'], { cwd: root });
  });

  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('skips build output even when git tracks it', async () => {
    const { files } = await listSourceFiles(root, []);
    expect(files).toEqual(['src/a.ts']);
  });
});
