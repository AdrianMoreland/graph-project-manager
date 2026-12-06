import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Edge } from '@gpm/model';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extract, packageNameOf, type Extraction } from './extract.js';
import { createSnapshot, readSnapshot, writeSnapshot } from './snapshot.js';

const fixture = (name: string) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));

let cycles: Extraction;
beforeAll(async () => {
  cycles = await extract({ root: fixture('workspace-cycles') });
});

const edge = (x: Extraction, from: string, to: string, kind?: string): Edge | undefined =>
  x.edges.find(
    (e) => e.from === from && e.to === to && (kind === undefined || e.attributes.kind === kind),
  );

describe('packageNameOf', () => {
  it.each([
    ['zod', 'zod'],
    ['zod/v4', 'zod'],
    ['@scope/pkg', '@scope/pkg'],
    ['@scope/pkg/sub/path', '@scope/pkg'],
  ])('%s -> %s', (spec, name) => {
    expect(packageNameOf(spec)).toBe(name);
  });
});

describe('workspace discovery', () => {
  it('finds the root and every workspace package, and assigns files to the nearest one', () => {
    const pkgs = cycles.entities.filter((e) => e.type === 'package');
    expect(pkgs.map((p) => [p.name, p.dir])).toEqual([
      ['@fx/a', 'packages/a'],
      ['@fx/b', 'packages/b'],
      ['fx-root', '.'],
    ]);
    const files = cycles.entities.filter((e) => e.type === 'file');
    expect(files.map((f) => [f.path, f.package])).toEqual([
      ['packages/a/src/dyn.ts', 'pkg:@fx/a'],
      ['packages/a/src/helper.ts', 'pkg:@fx/a'],
      ['packages/a/src/index.ts', 'pkg:@fx/a'],
      ['packages/a/src/types.ts', 'pkg:@fx/a'],
      ['packages/b/src/bad.ts', 'pkg:@fx/b'],
      ['packages/b/src/index.ts', 'pkg:@fx/b'],
      ['packages/b/src/shared.ts', 'pkg:@fx/b'],
    ]);
  });

  it('reads workspaces from package.json when there is no pnpm-workspace.yaml', async () => {
    const x = await extract({ root: fixture('layered') });
    const names = x.entities.filter((e) => e.type === 'package').map((p) => p.name);
    expect(names).toEqual(['@ly/app', '@ly/core', '@ly/util', 'layered-root']);
  });
});

describe('file-level edges', () => {
  const a = 'file:packages/a/src/index.ts';
  const helper = 'file:packages/a/src/helper.ts';

  it('resolves relative imports to files, in both directions of a cycle', () => {
    expect(edge(cycles, a, helper, 'static')).toBeDefined();
    expect(edge(cycles, helper, a, 'static')).toBeDefined();
  });

  it('marks re-exports and type-only imports', () => {
    expect(edge(cycles, a, helper, 'reexport')?.attributes.typeOnly).toBe(false);
    expect(edge(cycles, a, 'file:packages/a/src/types.ts', 'static')?.attributes.typeOnly).toBe(
      true,
    );
  });

  it('records dynamic and require imports with their kind', () => {
    const dyn = 'file:packages/a/src/dyn.ts';
    expect(edge(cycles, dyn, helper, 'dynamic')).toBeDefined();
    expect(edge(cycles, dyn, 'file:packages/a/src/types.ts', 'require')).toBeDefined();
  });

  it('turns a workspace package import into a package edge even when it is not installed', () => {
    expect(edge(cycles, a, 'pkg:@fx/b')).toBeDefined();
    expect(edge(cycles, 'file:packages/b/src/index.ts', 'pkg:@fx/a')).toBeDefined();
  });

  it('resolves tsconfig path aliases to files', () => {
    expect(
      edge(cycles, 'file:packages/b/src/index.ts', 'file:packages/b/src/shared.ts'),
    ).toBeDefined();
  });

  it('records declared external packages and creates their entity', () => {
    expect(edge(cycles, a, 'ext:zod')).toBeDefined();
    expect(cycles.entities.some((e) => e.id === 'ext:zod')).toBe(true);
  });

  it('draws no edge for built-in modules and assets, and does not count them as unresolved', () => {
    const bad = cycles.edges.filter((e) => e.from === 'file:packages/b/src/bad.ts');
    expect(bad).toEqual([]);
  });

  it('gives every edge evidence whose range sits on the import text', () => {
    for (const e of cycles.edges.filter((x) => x.type === 'imports')) {
      expect(e.evidence.length).toBeGreaterThan(0);
      for (const ev of e.evidence) {
        expect(ev.startLine).toBeGreaterThanOrEqual(1);
        expect(ev.text).toMatch(/import|export|require/);
      }
    }
  });

  it('marks provenance on every edge', () => {
    for (const e of cycles.edges) {
      expect(e).toMatchObject({ origin: 'inferred', assurance: 'deterministic' });
      expect(e.extractor).toMatch(/^ts-imports@/);
    }
  });
});

describe('package-level edges', () => {
  it('derives depends_on in both directions of the package cycle, with sample evidence', () => {
    const ab = edge(cycles, 'pkg:@fx/a', 'pkg:@fx/b');
    const ba = edge(cycles, 'pkg:@fx/b', 'pkg:@fx/a');
    expect(ab).toMatchObject({ type: 'depends_on', attributes: { imports: 1, typeOnly: false } });
    expect(ba?.type).toBe('depends_on');
    expect(ab?.evidence.length).toBeGreaterThan(0);
  });

  it('derives package-to-external dependencies and no self-dependencies', () => {
    expect(edge(cycles, 'pkg:@fx/a', 'ext:zod')?.type).toBe('depends_on');
    expect(cycles.edges.some((e) => e.type === 'depends_on' && e.from === e.to)).toBe(false);
  });

  it('keeps a layered workspace acyclic and counts imports', async () => {
    const x = await extract({ root: fixture('layered') });
    const deps = x.edges.filter((e) => e.type === 'depends_on').map((e) => `${e.from}>${e.to}`);
    expect(deps).toEqual([
      'pkg:@ly/app>pkg:@ly/core',
      'pkg:@ly/app>pkg:@ly/util',
      'pkg:@ly/util>pkg:@ly/core',
    ]);
  });
});

describe('limitations and coverage', () => {
  it('reports unresolved imports with file, line, specifier and reason', () => {
    const unresolved = cycles.limitations.filter((l) => l.stage === 'resolve');
    expect(unresolved.map((l) => [l.file, l.line, l.specifier])).toEqual([
      ['packages/b/src/bad.ts', 4, './missing'],
      ['packages/b/src/bad.ts', 5, 'not-declared'],
    ]);
    expect(unresolved[0]?.reason).toContain('does not resolve');
    expect(unresolved[1]?.reason).toContain('neither installed nor declared');
  });

  it('reports non-literal dynamic imports as limitations, not edges', () => {
    const parse = cycles.limitations.filter((l) => l.stage === 'parse');
    expect(parse).toEqual([
      {
        stage: 'parse',
        reason: 'import() with a non-literal argument',
        file: 'packages/a/src/dyn.ts',
        line: 3,
      },
    ]);
  });

  it('counts every literal import as either resolved or unresolved', () => {
    expect(cycles.coverage).toMatchObject({
      filesScanned: 7,
      filesSkipped: 0,
      importsUnresolved: 2,
    });
    expect(cycles.coverage.importsResolved).toBe(13);
    expect(cycles.coverage.importsResolved + cycles.coverage.importsUnresolved).toBe(15);
  });

  it('counts excluded files as skipped', async () => {
    const x = await extract({ root: fixture('workspace-cycles'), exclude: ['packages/b'] });
    expect(x.coverage.filesScanned).toBe(4);
    expect(x.coverage.filesSkipped).toBe(3);
    expect(x.entities.some((e) => e.type === 'file' && e.path.startsWith('packages/b'))).toBe(
      false,
    );
  });
});

describe('determinism and snapshots', () => {
  const meta = {
    commit: 'abc',
    dirty: false,
    createdAt: '2026-10-18T10:00:00.000Z',
    toolVersion: '0.0.0',
  };

  it('two scans of the same tree are identical', async () => {
    const again = await extract({ root: fixture('workspace-cycles') });
    expect(again).toEqual(cycles);
    expect(createSnapshot(again, meta).contentHash).toBe(createSnapshot(cycles, meta).contentHash);
  });

  it('the content hash ignores the timestamp but not the content', () => {
    const base = createSnapshot(cycles, meta);
    expect(
      createSnapshot(cycles, { ...meta, createdAt: '2030-01-01T00:00:00.000Z' }).contentHash,
    ).toBe(base.contentHash);
    const changed = {
      ...cycles,
      limitations: [...cycles.limitations, { stage: 'parse' as const, reason: 'x' }],
    };
    expect(createSnapshot(changed, meta).contentHash).not.toBe(base.contentHash);
  });

  describe('files', () => {
    let dir: string;
    beforeAll(() => {
      dir = mkdtempSync(join(tmpdir(), 'gpm-snap-'));
    });
    afterAll(() => rmSync(dir, { recursive: true, force: true }));

    it('round-trips through disk and detects tampering and missing files', () => {
      const path = join(dir, 'snap.json');
      const snap = createSnapshot(cycles, meta);
      writeSnapshot(path, snap);
      expect(readSnapshot(path)).toEqual({ kind: 'ok', snapshot: snap });
      expect(readSnapshot(join(dir, 'nope.json'))).toEqual({ kind: 'missing' });

      writeFileSync(
        path,
        JSON.stringify({ ...snap, coverage: { ...snap.coverage, filesScanned: 999 } }),
      );
      expect(readSnapshot(path).kind).toBe('invalid');
      writeFileSync(path, 'not json');
      expect(readSnapshot(path).kind).toBe('invalid');
    });
  });
});

describe('tsconfig project references', () => {
  it('resolves path aliases defined in the referenced project of a solution-style tsconfig', async () => {
    const x = await extract({ root: fixture('solution-style') });
    expect(x.limitations.filter((l) => l.stage === 'resolve')).toEqual([]);
    expect(
      x.edges.some(
        (e) => e.from === 'file:src/a.ts' && e.to === 'file:src/lib/x.ts' && e.type === 'imports',
      ),
    ).toBe(true);
  });
});

describe('import specifiers with a query suffix', () => {
  let query: Extraction;
  beforeAll(async () => {
    query = await extract({ root: fixture('query-imports') });
  });

  it('resolves ./notes.md?raw and ./worker.ts?worker to their files instead of counting them as unresolved', () => {
    const unresolved = query.limitations
      .filter((l) => l.stage === 'resolve')
      .map((l) => l.specifier);
    expect(unresolved).toEqual(['./gone.md?raw']);
  });

  it('draws a file edge for a code module imported with a query suffix', () => {
    expect(edge(query, 'file:src/index.ts', 'file:src/worker.ts')).toBeDefined();
  });
});
