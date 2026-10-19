import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { layeredPair, sandbox, type Sandbox } from './diff-scenario.js';

let box: Sandbox;
beforeEach(() => {
  box = sandbox('gpm-diff-');
});
afterEach(() => box.dispose());

describe('gpm diff', () => {
  it('lists the added file, the removed import and the new package dependency', async () => {
    await layeredPair(box);
    const { code, out } = await box.run(['diff', '--base-snapshot', 'base.json']);
    expect(code).toBe(0);
    expect(out).toContain('+ file    packages/core/src/extra.ts');
    expect(out).toContain('+ import  packages/core/src/index.ts -> @ly/util');
    expect(out).toContain('~ file    packages/app/src/index.ts');
    expect(out).toContain('- import  packages/app/src/index.ts -> @ly/util');
    expect(out).toContain('+ package @ly/core -> @ly/util');
    expect(out).toContain('- package @ly/app -> @ly/util');
  });

  it('prints the same facts as JSON', async () => {
    await layeredPair(box);
    const { code, out } = await box.run(['diff', '--base-snapshot', 'base.json', '--json']);
    expect(code).toBe(0);
    const json = JSON.parse(out) as {
      files: { added: string[]; removed: string[]; changed: string[] };
      dependencies: { added: string[]; removed: string[] };
    };
    expect(json.files.added).toEqual(['packages/core/src/extra.ts']);
    expect(json.files.removed).toEqual([]);
    expect(json.dependencies.added).toEqual(['pkg:@ly/core>pkg:@ly/util']);
    expect(json.dependencies.removed).toEqual(['pkg:@ly/app>pkg:@ly/util']);
  });

  it('says there are no differences when base and latest are the same', async () => {
    box.copy('layered');
    await box.run(['scan']);
    const { code, out } = await box.run(['diff', '--base-snapshot', '.gpm/snapshots/latest.json']);
    expect(code).toBe(0);
    expect(out).toContain('No differences.');
  });
});

describe('gpm diff base selection', () => {
  it('uses the committed baseline by default and compares package dependencies only', async () => {
    box.copy('layered');
    await box.run(['scan']);
    await box.run(['baseline', 'update']);
    box.write(
      'packages/app/src/index.ts',
      "import { core } from '@ly/core';\nexport const app = core;\n",
    );
    await box.run(['scan']);
    const { code, out } = await box.run(['diff']);
    expect(code).toBe(0);
    expect(out).toContain('Diff baseline');
    expect(out).toContain('- package @ly/app -> @ly/util');
    expect(out).toContain('no file or import detail');
    const json = JSON.parse((await box.run(['diff', '--json'])).out) as {
      files: unknown;
      dependencies: { removed: string[] };
    };
    expect(json.files).toBeNull();
    expect(json.dependencies.removed).toEqual(['pkg:@ly/app>pkg:@ly/util']);
  });

  it('exits 2 when the baseline is missing, naming both ways out', async () => {
    box.copy('layered');
    await box.run(['scan']);
    const { code, err } = await box.run(['diff']);
    expect(code).toBe(2);
    expect(err).toContain('gpm.baseline.json is missing');
    expect(err).toContain('--base-snapshot');
  });

  it('exits 2 when the baseline is damaged', async () => {
    box.copy('layered');
    await box.run(['scan']);
    box.write('gpm.baseline.json', '{ not json');
    const { code, err } = await box.run(['diff']);
    expect(code).toBe(2);
    expect(err).toContain('not valid JSON');
  });

  it('exits 2 when --base-snapshot is missing or damaged', async () => {
    box.copy('layered');
    await box.run(['scan']);
    const missing = await box.run(['diff', '--base-snapshot', 'nope.json']);
    expect(missing.code).toBe(2);
    expect(missing.err).toContain('Base snapshot not found');
    box.write('bad.json', '{"schemaVersion":1}');
    const damaged = await box.run(['diff', '--base-snapshot', 'bad.json']);
    expect(damaged.code).toBe(2);
    expect(damaged.err).toContain('Base snapshot unusable');
  });

  it('exits 2 when there is no latest snapshot', async () => {
    box.copy('layered');
    const { code, err } = await box.run(['diff']);
    expect(code).toBe(2);
    expect(err).toContain('Run: gpm scan');
  });
});
