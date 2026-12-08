import { describe, expect, it } from 'vitest';
import { EGO_COLUMN, EGO_MAX_ROWS, EGO_ROW, edgeKindOf, egoGraph, rankedLayout } from './ego.js';
import { snap } from './testing.js';

// a -> b -> c, d -> c; app holds a and d, lib holds b and c; app depends on lib.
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
const A = 'file:packages/app/src/a.ts';
const B = 'file:packages/lib/src/b.ts';
const C = 'file:packages/lib/src/c.ts';
const D = 'file:packages/app/src/d.ts';

const layers = (g: ReturnType<typeof egoGraph>) =>
  Object.fromEntries(g.nodes.map((n) => [n.id, n.layer]));

describe('egoGraph', () => {
  it('puts what the focus uses on the right and what uses it on the left, by hop', () => {
    const g = egoGraph(graph, B, { depth: 1, direction: 'both' });
    expect(layers(g)).toEqual({ [A]: -1, [B]: 0, [C]: 1 });
    expect(g.edges).toEqual([
      { from: A, to: B, count: 1, typeOnly: false },
      { from: B, to: C, count: 1, typeOnly: true },
    ]);
    expect(g.collapsed).toBe(false);
  });

  it('follows more hops with depth and one side with direction', () => {
    expect(layers(egoGraph(graph, C, { depth: 2, direction: 'in' }))).toEqual({
      [A]: -2,
      [B]: -1,
      [C]: 0,
      [D]: -1,
    });
    expect(Object.keys(layers(egoGraph(graph, C, { depth: 3, direction: 'out' })))).toEqual([C]);
    // Depth is clamped to 1..3.
    expect(egoGraph(graph, C, { depth: 9, direction: 'in' }).entities).toBe(4);
  });

  it('collapses by package and layer above the limit, counting what each group holds', () => {
    const g = egoGraph(graph, C, { depth: 2, direction: 'in', collapseAbove: 2 });
    expect(g.collapsed).toBe(true);
    expect(g.nodes.map((n) => [n.id, n.members, n.group])).toEqual([
      ['group:pkg:app@-2', 1, 'pkg:app'],
      ['group:pkg:app@-1', 1, 'pkg:app'],
      ['group:pkg:lib@-1', 1, 'pkg:lib'],
      [C, 1, undefined],
    ]);
    expect(g.edges).toContainEqual({
      from: 'group:pkg:app@-1',
      to: C,
      count: 1,
      typeOnly: false,
    });
    expect(g.entities).toBe(4);
    expect(g.relationships).toBe(3);
  });

  it('folds by package or directory on request, and never when told not to', () => {
    const small = { depth: 2, direction: 'in' as const };
    expect(egoGraph(graph, C, small).collapsed).toBe(false);
    expect(egoGraph(graph, C, small).groupBy).toBe('none');
    const byPackage = egoGraph(graph, C, { ...small, groupBy: 'package' });
    expect(byPackage.groupBy).toBe('package');
    expect(byPackage.nodes.map((n) => n.group).filter(Boolean)).toContain('pkg:app');
    const byDir = egoGraph(graph, C, { ...small, groupBy: 'directory' });
    expect(byDir.groupBy).toBe('directory');
    expect(byDir.nodes.map((n) => n.group).filter(Boolean)).toEqual([
      'dir:packages/app/src',
      'dir:packages/app/src',
      'dir:packages/lib/src',
    ]);
    const large = egoGraph(graph, C, { ...small, collapseAbove: 2, groupBy: 'none' });
    expect(large.collapsed).toBe(false);
  });

  it('shows an expanded group as its members, each pointing at the group', () => {
    const g = egoGraph(graph, C, {
      depth: 2,
      direction: 'in',
      groupBy: 'package',
      open: ['pkg:lib'],
    });
    const members = g.nodes.filter((n) => n.parent === 'pkg:lib');
    expect(members.map((n) => n.id)).toEqual([B]);
    expect(g.nodes.some((n) => n.id === 'group:pkg:lib@-1')).toBe(false);
    expect(g.nodes.some((n) => n.id === 'group:pkg:app@-1')).toBe(true);
    // Opening a group changes what is drawn, not what is counted.
    expect(g.entities).toBe(4);
    expect(g.relationships).toBe(3);
  });

  it('leaves out hidden edge kinds before walking the graph', () => {
    const all = egoGraph(graph, C, { depth: 2, direction: 'in' });
    expect(Object.keys(layers(all)).sort()).toEqual([A, B, C, D].sort());
    const noTypeOnly = egoGraph(graph, C, { depth: 2, direction: 'in', hide: ['type-only'] });
    expect(Object.keys(layers(noTypeOnly)).sort()).toEqual([C, D].sort());
    expect(noTypeOnly.relationships).toBe(1);
    const none = egoGraph(graph, C, { depth: 2, direction: 'in', hide: ['static', 'type-only'] });
    expect(none.nodes.map((n) => n.id)).toEqual([C]);
  });

  it('classifies edges for the filter', () => {
    const kinds = snap({
      files: [
        ['a.ts', 'p'],
        ['b.ts', 'p'],
      ],
      imports: [
        ['a.ts', 'b.ts', { kind: 'dynamic' }],
        ['b.ts', 'a.ts', { kind: 'reexport' }],
        ['a.ts', 'b.ts', { typeOnly: true }],
        ['a.ts', 'b.ts', { kind: 'require' }],
      ],
    });
    expect(kinds.edges.map(edgeKindOf)).toEqual(
      expect.arrayContaining(['dynamic', 'reexport', 'type-only', 'static']),
    );
    expect(edgeKindOf({ ...kinds.edges[0]!, type: 'imports_module' })).toBe('framework');
  });

  it('gives the same picture for the same view, whatever the order of the open groups', () => {
    const view = { depth: 2, direction: 'in' as const, groupBy: 'directory' as const };
    const one = egoGraph(graph, C, {
      ...view,
      open: ['dir:packages/lib/src', 'dir:packages/app/src'],
    });
    const two = egoGraph(graph, C, {
      ...view,
      open: ['dir:packages/app/src', 'dir:packages/lib/src'],
    });
    expect(two).toEqual(one);
  });

  it('gives the same positions for the same input', () => {
    const one = egoGraph(graph, C, { depth: 2, direction: 'both' });
    const two = egoGraph(graph, C, { depth: 2, direction: 'both' });
    expect(two.nodes).toEqual(one.nodes);
    expect(one.nodes.find((n) => n.id === C)).toMatchObject({ x: 0, y: 0 });
  });
});

describe('rankedLayout', () => {
  it('spaces columns by layer and orders rows by their neighbours nearer the focus', () => {
    const pos = rankedLayout(
      [
        { id: 'f', layer: 0 },
        { id: 'p', layer: 1 },
        { id: 'q', layer: 1 },
        { id: 'z', layer: 2 },
        { id: 'y', layer: 2 },
      ],
      [
        { from: 'f', to: 'p' },
        { from: 'f', to: 'q' },
        { from: 'q', to: 'y' },
        { from: 'p', to: 'z' },
      ],
    );
    expect(pos.get('p')).toEqual({ x: EGO_COLUMN, y: -EGO_ROW / 2 });
    expect(pos.get('q')).toEqual({ x: EGO_COLUMN, y: EGO_ROW / 2 });
    // z hangs off p (upper row), y off q: z goes above y although y sorts first by ID.
    expect(pos.get('z')?.y).toBeLessThan(pos.get('y')?.y ?? 0);
  });

  it('wraps a tall layer into side-by-side sub-columns and keeps the focus at x 0', () => {
    const many = Array.from({ length: EGO_MAX_ROWS * 2 + 1 }, (_, i) => ({
      id: `u${String(i).padStart(3, '0')}`,
      layer: -1,
    }));
    const pos = rankedLayout(
      [...many, { id: 'f', layer: 0 }, { id: 'd', layer: 1 }],
      [...many.map((m) => ({ from: m.id, to: 'f' })), { from: 'f', to: 'd' }],
    );
    expect(pos.get('f')).toEqual({ x: 0, y: 0 });
    expect(pos.get('d')).toEqual({ x: EGO_COLUMN, y: 0 });
    const xs = [...new Set(many.map((m) => pos.get(m.id)?.x ?? 0))].sort((a, b) => a - b);
    expect(xs).toEqual([-3, -2, -1].map((k) => k * EGO_COLUMN));
    const tallest = Math.max(...many.map((m) => Math.abs(pos.get(m.id)?.y ?? 0)));
    expect(tallest).toBeLessThanOrEqual((EGO_MAX_ROWS / 2) * EGO_ROW);
  });
});
