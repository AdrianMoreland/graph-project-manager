import { describe, expect, it } from 'vitest';
import { cyclicComponents, shortestCycleThrough, stronglyConnected } from './scc.js';

const graph = (pairs: [string, string][]) => {
  const nodes = new Set<string>();
  const out = new Map<string, string[]>();
  for (const [a, b] of pairs) {
    nodes.add(a);
    nodes.add(b);
    out.set(a, [...(out.get(a) ?? []), b]);
  }
  return { nodes: [...nodes], out };
};

describe('stronglyConnected', () => {
  it('gives every node of a DAG its own component', () => {
    const g = graph([
      ['a', 'b'],
      ['b', 'c'],
      ['a', 'c'],
    ]);
    expect(stronglyConnected(g.nodes, g.out)).toEqual([['a'], ['b'], ['c']]);
    expect(cyclicComponents(g.nodes, g.out)).toEqual([]);
  });

  it('finds a simple cycle and leaves tails out', () => {
    const g = graph([
      ['a', 'b'],
      ['b', 'c'],
      ['c', 'a'],
      ['c', 'd'],
    ]);
    expect(cyclicComponents(g.nodes, g.out)).toEqual([['a', 'b', 'c']]);
  });

  it('merges cycles that share a node into one component', () => {
    const g = graph([
      ['a', 'b'],
      ['b', 'a'],
      ['b', 'c'],
      ['c', 'b'],
      ['x', 'y'],
      ['y', 'x'],
    ]);
    expect(cyclicComponents(g.nodes, g.out)).toEqual([
      ['a', 'b', 'c'],
      ['x', 'y'],
    ]);
  });

  it('treats a self-import as a cycle only for that node', () => {
    const g = graph([
      ['a', 'a'],
      ['a', 'b'],
    ]);
    expect(cyclicComponents(g.nodes, g.out)).toEqual([['a']]);
  });

  it('is independent of node and edge order', () => {
    const g = graph([
      ['a', 'b'],
      ['b', 'c'],
      ['c', 'a'],
    ]);
    const reversed = graph([
      ['c', 'a'],
      ['b', 'c'],
      ['a', 'b'],
    ]);
    expect(cyclicComponents(reversed.nodes, reversed.out)).toEqual(
      cyclicComponents(g.nodes, g.out),
    );
  });

  it('handles a very long chain without overflowing the stack', () => {
    const pairs: [string, string][] = [];
    for (let i = 0; i < 100_000; i++) pairs.push([`n${i}`, `n${i + 1}`]);
    pairs.push(['n100000', 'n0']);
    const g = graph(pairs);
    const cycles = cyclicComponents(g.nodes, g.out);
    expect(cycles).toHaveLength(1);
    expect(cycles[0]).toHaveLength(100_001);
  });
});

describe('shortestCycleThrough', () => {
  it('returns the shortest cycle, not just any', () => {
    const g = graph([
      ['a', 'b'],
      ['b', 'c'],
      ['c', 'd'],
      ['d', 'a'],
      ['b', 'a'],
    ]);
    expect(shortestCycleThrough('a', new Set(['a', 'b', 'c', 'd']), g.out)).toEqual(['a', 'b']);
  });

  it('follows the longer ring when there is no shortcut', () => {
    const g = graph([
      ['a', 'b'],
      ['b', 'c'],
      ['c', 'a'],
    ]);
    expect(shortestCycleThrough('a', new Set(['a', 'b', 'c']), g.out)).toEqual(['a', 'b', 'c']);
  });

  it('returns the node alone for a self-import and stays inside the member set', () => {
    const g = graph([['a', 'a']]);
    expect(shortestCycleThrough('a', new Set(['a']), g.out)).toEqual(['a']);
    const h = graph([
      ['a', 'x'],
      ['x', 'a'],
      ['a', 'b'],
      ['b', 'a'],
    ]);
    expect(shortestCycleThrough('a', new Set(['a', 'b']), h.out)).toEqual(['a', 'b']);
  });
});
