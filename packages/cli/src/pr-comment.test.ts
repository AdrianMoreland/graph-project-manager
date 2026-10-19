import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { layeredPair, sandbox, type Sandbox } from './diff-scenario.js';

const expectedPath = fileURLToPath(new URL('../test-data/pr-comment-layered.md', import.meta.url));

let box: Sandbox;
beforeEach(() => {
  box = sandbox('gpm-prc-');
});
afterEach(() => box.dispose());

describe('gpm pr-comment', () => {
  it('matches the stored summary for the fixture pair', async () => {
    await layeredPair(box);
    const { code, out } = await box.run(['pr-comment', '--base-snapshot', 'base.json']);
    expect(code).toBe(0);
    if (process.env['GPM_UPDATE_EXPECTED']) writeFileSync(expectedPath, out);
    expect(out).toBe(readFileSync(expectedPath, 'utf8'));
  });

  it('names the new finding and the dependency change', async () => {
    await layeredPair(box);
    const { out } = await box.run(['pr-comment', '--base-snapshot', 'base.json']);
    expect(out).toContain('### New findings');
    expect(out).toContain('`cycles/package`');
    expect(out).toContain('added `@ly/core -> @ly/util`');
    expect(out).toContain('removed `@ly/app -> @ly/util`');
  });

  it('says a clean diff in one line', async () => {
    box.copy('layered');
    await box.run(['scan']);
    const { code, out } = await box.run([
      'pr-comment',
      '--base-snapshot',
      '.gpm/snapshots/latest.json',
    ]);
    expect(code).toBe(0);
    expect(out.trimEnd().split('\n')).toHaveLength(1);
    expect(out).toContain('no changes');
  });

  it('uses the baseline by default, says file detail is unavailable, and prints only', async () => {
    box.copy('layered');
    await box.run(['scan']);
    await box.run(['baseline', 'update']);
    box.write(
      'packages/core/src/index.ts',
      "import { util } from '@ly/util';\nexport const core = util;\n",
    );
    await box.run(['scan']);
    const { code, out } = await box.run(['pr-comment']);
    expect(code).toBe(0);
    expect(out).toContain('**1 new finding**');
    expect(out).toContain('File-level impact is not available');
  });

  it('counts dead-code findings from --knip against the baseline', async () => {
    box.copy('layered');
    await box.run(['baseline', 'update']);
    box.write(
      'knip.json',
      JSON.stringify({ issues: [{ file: 'src/old.ts', files: [{ name: 'src/old.ts' }] }] }),
    );
    await box.run(['scan']);
    const { code, out } = await box.run(['pr-comment', '--knip', 'knip.json']);
    expect(code).toBe(0);
    expect(out).toContain('dead-code/unused-file');
    const refused = await box.run([
      'pr-comment',
      '--knip',
      'knip.json',
      '--base-snapshot',
      '.gpm/snapshots/latest.json',
    ]);
    expect(refused.code).toBe(2);
  });

  it('exits 2 when the base is missing', async () => {
    box.copy('layered');
    await box.run(['scan']);
    expect((await box.run(['pr-comment'])).code).toBe(2);
    expect((await box.run(['pr-comment', '--base-snapshot', 'nope.json'])).code).toBe(2);
  });
});
