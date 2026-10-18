import { finding } from '@gpm/model';
import { describe, expect, it } from 'vitest';
import { detectCycles } from './cycles.js';
import { snap } from './testing.js';

const files = (...paths: string[]): [string, string][] => paths.map((p) => [p, 'app']);

describe('cycles/file', () => {
  it('reports nothing for an acyclic graph', () => {
    const s = snap({
      files: files('a.ts', 'b.ts', 'c.ts'),
      imports: [
        ['a.ts', 'b.ts'],
        ['b.ts', 'c.ts'],
        ['a.ts', 'c.ts'],
      ],
    });
    expect(detectCycles(s)).toEqual([]);
  });

  it('reports a two-file cycle as an error with evidence at both imports', () => {
    const s = snap({
      files: files('a.ts', 'b.ts'),
      imports: [
        ['a.ts', 'b.ts', { line: 3 }],
        ['b.ts', 'a.ts', { line: 7 }],
      ],
    });
    const [f, ...rest] = detectCycles(s);
    expect(rest).toEqual([]);
    expect(f).toMatchObject({
      ruleId: 'cycles/file',
      severity: 'error',
      confidence: 'proven',
      assurance: 'deterministic',
      affected: ['file:a.ts', 'file:b.ts'],
    });
    expect(f?.evidence.map((e) => [e.file, e.startLine])).toEqual([
      ['a.ts', 3],
      ['b.ts', 7],
    ]);
    expect(f?.relations).toEqual([
      { from: 'file:a.ts', to: 'file:b.ts', typeOnly: false },
      { from: 'file:b.ts', to: 'file:a.ts', typeOnly: false },
    ]);
    expect(f?.explanation).toContain('a.ts -> b.ts -> a.ts');
  });

  it('finds a barrel cycle through a re-export', () => {
    const s = snap({
      files: files('index.ts', 'a.ts'),
      imports: [
        ['index.ts', 'a.ts', { kind: 'reexport' }],
        ['a.ts', 'index.ts'],
      ],
    });
    const f = detectCycles(s);
    expect(f).toHaveLength(1);
    expect(f[0]?.severity).toBe('error');
  });

  it('reports a cycle that exists only through type-only imports as a warning', () => {
    const s = snap({
      files: files('a.ts', 'b.ts'),
      imports: [
        ['a.ts', 'b.ts'],
        ['b.ts', 'a.ts', { typeOnly: true }],
      ],
    });
    const f = detectCycles(s);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ severity: 'warning' });
    expect(f[0]?.title).toContain('type-only');
  });

  it('reports one error for the value cycle even when type-only links surround it', () => {
    const s = snap({
      files: files('a.ts', 'b.ts', 'c.ts'),
      imports: [
        ['a.ts', 'b.ts'],
        ['b.ts', 'a.ts'],
        ['b.ts', 'c.ts', { typeOnly: true }],
        ['c.ts', 'b.ts', { typeOnly: true }],
      ],
    });
    const found = detectCycles(s).filter((f) => f.ruleId === 'cycles/file');
    expect(found.map((f) => [f.severity, f.affected.length])).toEqual([['error', 2]]);
  });

  it('reports a file that imports itself', () => {
    const f = detectCycles(snap({ files: files('a.ts'), imports: [['a.ts', 'a.ts']] }));
    expect(f).toHaveLength(1);
    expect(f[0]?.title).toBe('a.ts imports itself');
  });

  it('reports separate cycles separately', () => {
    const s = snap({
      files: files('a.ts', 'b.ts', 'x.ts', 'y.ts'),
      imports: [
        ['a.ts', 'b.ts'],
        ['b.ts', 'a.ts'],
        ['x.ts', 'y.ts'],
        ['y.ts', 'x.ts'],
      ],
    });
    expect(detectCycles(s).filter((f) => f.ruleId === 'cycles/file')).toHaveLength(2);
  });

  it('keeps the fingerprint when edges are reordered or imports move within their files', () => {
    const a = snap({
      files: files('a.ts', 'b.ts'),
      imports: [
        ['a.ts', 'b.ts', { line: 1 }],
        ['b.ts', 'a.ts', { line: 1 }],
      ],
    });
    const b = snap({
      files: files('b.ts', 'a.ts'),
      imports: [
        ['b.ts', 'a.ts', { line: 40 }],
        ['a.ts', 'b.ts', { line: 12 }],
      ],
    });
    expect(detectCycles(a)[0]?.fingerprint).toBe(detectCycles(b)[0]?.fingerprint);
    expect(detectCycles(a)[0]?.id).toBe(detectCycles(b)[0]?.id);
  });

  it('gives different cycles different fingerprints', () => {
    const s = snap({
      files: files('a.ts', 'b.ts', 'x.ts', 'y.ts'),
      imports: [
        ['a.ts', 'b.ts'],
        ['b.ts', 'a.ts'],
        ['x.ts', 'y.ts'],
        ['y.ts', 'x.ts'],
      ],
    });
    const ids = detectCycles(s).map((f) => f.fingerprint);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('every finding satisfies the shared contract', () => {
    const s = snap({
      files: files('a.ts', 'b.ts'),
      imports: [
        ['a.ts', 'b.ts'],
        ['b.ts', 'a.ts'],
      ],
    });
    for (const f of detectCycles(s)) expect(finding.safeParse(f).success).toBe(true);
  });

  it('ignores imports of packages and externals', () => {
    const s = snap({ files: files('a.ts'), packages: ['other'] });
    s.edges.push({
      id: 'imports:file:a.ts->pkg:other:static',
      type: 'imports',
      from: 'file:a.ts',
      to: 'pkg:other',
      origin: 'inferred',
      assurance: 'deterministic',
      extractor: 't',
      attributes: { kind: 'static', typeOnly: false },
      evidence: [],
    });
    expect(detectCycles(s)).toEqual([]);
  });
});

describe('cycles/package', () => {
  it('reports a package dependency cycle with sample evidence', () => {
    const s = snap({
      packages: ['a', 'b'],
      deps: [
        ['a', 'b'],
        ['b', 'a'],
      ],
    });
    const f = detectCycles(s);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({
      ruleId: 'cycles/package',
      severity: 'error',
      affected: ['pkg:a', 'pkg:b'],
    });
    expect(f[0]?.evidence.length).toBe(2);
  });

  it('finds nothing in a layered workspace, whatever the external dependencies', () => {
    const s = snap({
      packages: ['app', 'core'],
      deps: [['app', 'core']],
      externals: [['core', 'zod']],
    });
    expect(detectCycles(s)).toEqual([]);
  });

  it('warns for a package cycle made only of type-only dependencies', () => {
    const s = snap({
      packages: ['a', 'b'],
      deps: [
        ['a', 'b'],
        ['b', 'a', { typeOnly: true }],
      ],
    });
    expect(detectCycles(s)[0]).toMatchObject({ severity: 'warning', ruleId: 'cycles/package' });
  });
});
