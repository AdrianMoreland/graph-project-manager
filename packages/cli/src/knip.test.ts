import { copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sandbox, type Sandbox } from './diff-scenario.js';

const sample = fileURLToPath(new URL('../../analysis/test-data/knip-demo.json', import.meta.url));

let box: Sandbox;
beforeEach(() => {
  box = sandbox('gpm-knip-');
});
afterEach(() => box.dispose());

describe('--knip', () => {
  it('lists dead-code findings next to the detector findings', async () => {
    box.copy('layered');
    await box.run(['scan']);
    copyFileSync(sample, join(box.dir, 'knip.json'));
    const plain = await box.run(['findings']);
    expect(plain.out).not.toContain('dead-code/');
    const { code, out } = await box.run(['findings', '--knip', 'knip.json']);
    expect(code).toBe(0);
    expect(out).toContain('WARNING dead-code/unused-file  Unused file: src/orphan.ts');
    expect(out).toContain('INFO    dead-code/unused-export  Unused export: dead in src/lib.ts');
    expect(out).toContain('src/lib.ts:2');
  });

  it('does not fail check by default, and fails at --fail-on warning until accepted', async () => {
    box.copy('layered');
    copyFileSync(sample, join(box.dir, 'knip.json'));
    await box.run(['baseline', 'update']);
    const clean = await box.run(['check', '--knip', 'knip.json', '--fail-on', 'warning']);
    expect(clean.code).toBe(1);
    expect(clean.out).toContain('NEW  WARNING dead-code/unused-file');
    expect((await box.run(['check', '--knip', 'knip.json'])).code).toBe(0);
    await box.run(['baseline', 'update', '--knip', 'knip.json']);
    const accepted = await box.run(['check', '--knip', 'knip.json', '--fail-on', 'warning']);
    expect(accepted.code).toBe(0);
    expect(accepted.out).toContain('0 new, 3 existing');
  });

  it('exits 2 for a missing or non-knip file', async () => {
    box.copy('layered');
    await box.run(['scan']);
    expect((await box.run(['findings', '--knip', 'nope.json'])).code).toBe(2);
    box.write('other.json', '{"hello":1}');
    const bad = await box.run(['findings', '--knip', 'other.json']);
    expect(bad.code).toBe(2);
    expect(bad.err).toContain('not a knip JSON report');
    expect((await box.run(['check', '--knip', 'nope.json'])).code).toBe(2);
  });

  it('puts the findings in the report', async () => {
    box.copy('layered');
    await box.run(['scan']);
    copyFileSync(sample, join(box.dir, 'knip.json'));
    const { code, out } = await box.run(['report', '--knip', 'knip.json']);
    expect(code).toBe(0);
    expect(out).toContain('0 errors, 2 warnings');
  });
});
