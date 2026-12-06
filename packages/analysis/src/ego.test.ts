import { describe, expect, it } from 'vitest';
import { EGO_COLUMN, EGO_MAX_ROWS, EGO_ROW, egoGraph, rankedLayout } from './ego.js';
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
