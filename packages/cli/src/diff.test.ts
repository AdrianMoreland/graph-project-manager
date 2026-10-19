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
