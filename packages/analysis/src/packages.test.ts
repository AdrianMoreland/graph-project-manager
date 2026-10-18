import { describe, expect, it } from 'vitest';
import { OTHERS_ID, analyzePackages, buildMatrix, collapsePackages } from './packages.js';
import { snap } from './testing.js';

const rankOf = (g: ReturnType<typeof analyzePackages>) =>
  Object.fromEntries(g.nodes.map((n) => [n.name, n.rank]));

describe('analyzePackages', () => {
  const layered = snap({
    packages: ['app', 'util', 'core'],
    files: [
      ['a.ts', 'app'],
      ['u.ts', 'util'],
      ['c1.ts', 'core'],
      ['c2.ts', 'core'],
    ],
    deps: [
      ['app', 'util', { imports: 2 }],
      ['app', 'core'],
      ['util', 'core'],
    ],
    externals: [
      ['core', 'zod'],
      ['core', 'ms'],
    ],
  });

  it('puts dependents above what they depend on', () => {
    const g = analyzePackages(layered);
    expect(rankOf(g)).toEqual({ app: 0, util: 1, core: 2 });
    expect(g.layers).toEqual([['pkg:app'], ['pkg:util'], ['pkg:core']]);
    expect(g.hasCycle).toBe(false);
    expect(g.links.some((l) => l.back)).toBe(false);
  });

  it('counts fan-in, files and external dependencies', () => {
    const core = analyzePackages(layered).nodes.find((n) => n.name === 'core');
    expect(core).toMatchObject({ fanIn: 2, files: 2, externals: 2 });
  });

  it('keeps link import counts', () => {
    const g = analyzePackages(layered);
    expect(g.links.find((l) => l.from === 'pkg:app' && l.to === 'pkg:util')?.imports).toBe(2);
  });

  it('marks exactly one link as the back-edge of a two-package cycle', () => {
    const g = analyzePackages(
      snap({
        packages: ['a', 'b'],
        deps: [
          ['a', 'b'],
          ['b', 'a'],
        ],
      }),
    );
    expect(g.hasCycle).toBe(true);
    expect(g.links.filter((l) => l.back)).toEqual([
      { from: 'pkg:b', to: 'pkg:a', imports: 1, typeOnly: false, back: true },
    ]);
    expect(rankOf(g)).toEqual({ a: 0, b: 1 });
  });

  it('layers a cycle below the packages that use it and above what it uses', () => {
    const g = analyzePackages(
      snap({
        packages: ['app', 'a', 'b', 'core'],
        deps: [
          ['app', 'a'],
          ['a', 'b'],
          ['b', 'a'],
          ['b', 'core'],
        ],
      }),
    );
    expect(rankOf(g)).toEqual({ app: 0, a: 1, b: 2, core: 3 });
    expect(g.links.filter((l) => l.back).map((l) => `${l.from}>${l.to}`)).toEqual(['pkg:b>pkg:a']);
  });

  it('is deterministic whatever the order of the input', () => {
    const a = snap({
      packages: ['x', 'y', 'z'],
      deps: [
        ['x', 'y'],
        ['y', 'z'],
        ['x', 'z'],
      ],
    });
    const b = snap({
      packages: ['z', 'y', 'x'],
      deps: [
        ['x', 'z'],
        ['y', 'z'],
        ['x', 'y'],
      ],
    });
    expect(analyzePackages(b)).toEqual(analyzePackages(a));
  });

  it('puts an isolated package on the first row and handles an empty workspace', () => {
    expect(rankOf(analyzePackages(snap({ packages: ['lonely'] })))).toEqual({ lonely: 0 });
    expect(analyzePackages(snap({}))).toEqual({
      nodes: [],
      links: [],
      layers: [],
      hasCycle: false,
    });
  });
});

describe('buildMatrix', () => {
  it('has every dependency above the diagonal for an acyclic workspace', () => {
    const m = buildMatrix(
      analyzePackages(
        snap({
          packages: ['app', 'util', 'core'],
          deps: [
            ['app', 'util'],
            ['app', 'core'],
            ['util', 'core'],
          ],
        }),
      ),
    );
    expect(m.order.map((n) => n.name)).toEqual(['app', 'util', 'core']);
    m.cells.forEach((row, r) =>
      row.forEach((cell, c) => {
        if (cell) expect(c).toBeGreaterThan(r);
      }),
    );
    expect(m.cells[0]?.[1]?.to).toBe('pkg:util');
  });

  it('places the cycle back-link below the diagonal', () => {
    const m = buildMatrix(
      analyzePackages(
        snap({
          packages: ['a', 'b'],
          deps: [
            ['a', 'b'],
            ['b', 'a'],
          ],
        }),
      ),
    );
    expect(m.cells[0]?.[1]?.back).toBe(false);
    expect(m.cells[1]?.[0]?.back).toBe(true);
  });
});

describe('collapsePackages', () => {
  const many = () => {
    const names = ['app', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'core', 'x', 'y'];
    return analyzePackages(
      snap({
        packages: names,
        deps: [
          ['app', 'a'],
          ['app', 'core'],
          ['a', 'core'],
          ['b', 'core'],
          ['c', 'core'],
          ['d', 'core'],
          ['x', 'y'],
          ['y', 'x'],
        ],
      }),
    );
  };

  it('leaves a graph within budget untouched', () => {
    const g = analyzePackages(snap({ packages: ['a', 'b'], deps: [['a', 'b']] }));
    expect(collapsePackages(g, 9)).toBe(g);
  });

  it('merges the least connected packages into one node and says so', () => {
    const g = collapsePackages(many(), 6);
    expect(g.nodes).toHaveLength(6);
    expect(g.collapsed?.count).toBeGreaterThan(0);
    const others = g.nodes.find((n) => n.id === OTHERS_ID);
    expect(others?.name).toBe(`+${g.collapsed?.count} packages`);
    expect(g.collapsed?.names).toEqual([...(g.collapsed?.names ?? [])].sort());
  });

  it('keeps packages in a cycle and the best-connected ones', () => {
    const names = collapsePackages(many(), 6).nodes.map((n) => n.name);
    expect(names).toEqual(expect.arrayContaining(['x', 'y', 'core']));
    expect(names).not.toContain('g');
  });

  it('keeps every dependency: links to merged packages point at the merged node', () => {
    const before = many();
    const g = collapsePackages(before, 6);
    const kept = new Set(g.nodes.map((n) => n.id));
    for (const l of g.links) {
      expect(kept.has(l.from)).toBe(true);
      expect(kept.has(l.to)).toBe(true);
    }
    const total = (graph: typeof g) => graph.links.reduce((s, l) => s + l.imports, 0);
    expect(total(g)).toBeLessThanOrEqual(total(before));
    expect(g.hasCycle).toBe(true);
  });
});
