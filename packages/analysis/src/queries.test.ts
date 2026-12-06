import { describe, expect, it } from 'vitest';
import { impactOf, neighborsOf, resolveId, shortestPath } from './queries.js';
import { snap } from './testing.js';

// a.ts -> b.ts -> c.ts, d.ts -> c.ts; package app holds a and d, lib holds b and c; app depends on lib.
const graph = snap({
  files: [
    ['packages/app/src/a.ts', 'app'],
    ['packages/app/src/d.ts', 'app'],
    ['packages/lib/src/b.ts', 'lib'],
    ['packages/lib/src/c.ts', 'lib'],
  ],
  imports: [
    ['packages/app/src/a.ts', 'packages/lib/src/b.ts', { line: 3 }],
    ['packages/lib/src/b.ts', 'packages/lib/src/c.ts', { line: 1, typeOnly: true }],
    ['packages/app/src/d.ts', 'packages/lib/src/c.ts', { line: 7 }],
  ],
  deps: [['app', 'lib']],
});

describe('resolveId', () => {
  it('accepts an entity ID or a repo-relative file path, and nothing else', () => {
    expect(resolveId(graph, 'pkg:app')).toBe('pkg:app');
    expect(resolveId(graph, 'packages/lib/src/b.ts')).toBe('file:packages/lib/src/b.ts');
    expect(resolveId(graph, './packages/lib/src/b.ts')).toBe('file:packages/lib/src/b.ts');
    expect(resolveId(graph, 'packages/lib/src/zzz.ts')).toBeUndefined();
  });
});

describe('neighborsOf', () => {
  it('lists outgoing and incoming relationships with their evidence, sorted', () => {
    const r = neighborsOf(graph, 'file:packages/lib/src/b.ts', 'both');
    expect(r.map((e) => [e.direction, e.from, e.to])).toEqual([
      ['out', 'file:packages/lib/src/b.ts', 'file:packages/lib/src/c.ts'],
      ['in', 'file:packages/app/src/a.ts', 'file:packages/lib/src/b.ts'],
    ]);
    expect(r[1]?.evidence[0]).toMatchObject({ file: 'packages/app/src/a.ts', startLine: 3 });
    expect(r[0]?.attributes.typeOnly).toBe(true);
  });

  it('keeps one direction and the requested relationship types only', () => {
    expect(neighborsOf(graph, 'pkg:app', 'out').map((e) => e.to)).toEqual(['pkg:lib']);
    expect(neighborsOf(graph, 'pkg:app', 'out', ['imports'])).toEqual([]);
    expect(neighborsOf(graph, 'file:packages/lib/src/c.ts', 'in').map((e) => e.from)).toEqual([
      'file:packages/app/src/d.ts',
      'file:packages/lib/src/b.ts',
    ]);
  });
});

describe('shortestPath', () => {
  it('follows relationships in their direction and returns each hop', () => {
    const hops = shortestPath(graph, 'file:packages/app/src/a.ts', 'file:packages/lib/src/c.ts');
    expect(hops?.map((e) => [e.from, e.to])).toEqual([
      ['file:packages/app/src/a.ts', 'file:packages/lib/src/b.ts'],
      ['file:packages/lib/src/b.ts', 'file:packages/lib/src/c.ts'],
    ]);
  });

  it('is empty from a node to itself and undefined when there is no path', () => {
    expect(shortestPath(graph, 'pkg:app', 'pkg:app')).toEqual([]);
    expect(
      shortestPath(graph, 'file:packages/lib/src/c.ts', 'file:packages/app/src/a.ts'),
    ).toBeUndefined();
  });
});

describe('impactOf', () => {
  it('walks importers back from a changed file, nearest first, with the import that links them', () => {
    const r = impactOf(graph, ['file:packages/lib/src/c.ts']);
    expect(r.files.map((f) => [f.path, f.distance, f.via.from, f.via.to])).toEqual([
      ['packages/app/src/d.ts', 1, 'file:packages/app/src/d.ts', 'file:packages/lib/src/c.ts'],
      ['packages/lib/src/b.ts', 1, 'file:packages/lib/src/b.ts', 'file:packages/lib/src/c.ts'],
      ['packages/app/src/a.ts', 2, 'file:packages/app/src/a.ts', 'file:packages/lib/src/b.ts'],
    ]);
    expect(r.packages).toEqual(['pkg:app', 'pkg:lib']);
    expect(r.seeds).toEqual(['file:packages/lib/src/c.ts']);
  });

  it('treats a package as all of its files', () => {
    const r = impactOf(graph, ['pkg:lib']);
    expect(r.seeds).toEqual(['file:packages/lib/src/b.ts', 'file:packages/lib/src/c.ts']);
    expect(r.files.map((f) => f.path)).toEqual(['packages/app/src/a.ts', 'packages/app/src/d.ts']);
  });

  it('follows an import of the package that holds the changed file, and says so', () => {
    const viaPackage = snap({
      files: [
        ['packages/web/src/page.ts', 'web'],
        ['packages/web/src/view.ts', 'web'],
        ['packages/types/src/index.ts', 'types'],
        ['packages/types/src/order.ts', 'types'],
      ],
      imports: [
        ['packages/types/src/index.ts', 'packages/types/src/order.ts'],
        ['packages/web/src/view.ts', 'packages/web/src/page.ts'],
      ],
    });
    viaPackage.edges.push({
      ...viaPackage.edges[0]!,
      id: 'imports:file:packages/web/src/page.ts->pkg:types:static',
      from: 'file:packages/web/src/page.ts',
      to: 'pkg:types',
    });
    const r = impactOf(viaPackage, ['file:packages/types/src/order.ts']);
    expect(r.files.map((f) => [f.path, f.distance, f.through])).toEqual([
      ['packages/types/src/index.ts', 1, 'file'],
      ['packages/web/src/page.ts', 1, 'package'],
      ['packages/web/src/view.ts', 2, 'file'],
    ]);
  });

  it('lists endpoints declared in affected files', () => {
    const withEndpoint = {
      ...graph,
      entities: [
        ...graph.entities,
        {
          type: 'endpoint' as const,
          id: 'endpoint:packages/app/src/a.ts#A.get:GET /a',
          method: 'GET',
          path: '/a',
          controller: 'A',
          handler: 'get',
          file: 'packages/app/src/a.ts',
          line: 1,
          module: null,
        },
      ],
    };
    expect(impactOf(withEndpoint, ['file:packages/lib/src/c.ts']).endpoints).toEqual([
      'endpoint:packages/app/src/a.ts#A.get:GET /a',
    ]);
  });
});
