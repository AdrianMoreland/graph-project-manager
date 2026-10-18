import { describe, expect, it } from 'vitest';
import { layerGraph, linkKey } from './layers.js';

const nodes = (...ids: string[]) => ids.map((id) => ({ id, name: id }));

describe('layerGraph', () => {
  it('puts a dependency one row below its deepest dependent', () => {
    const { rank, back } = layerGraph(nodes('a', 'b', 'c'), [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
      { from: 'a', to: 'c' },
    ]);
    expect([rank.get('a'), rank.get('b'), rank.get('c')]).toEqual([0, 1, 2]);
    expect(back.size).toBe(0);
  });

  it('marks exactly one back link in a ring and keeps rows increasing along the rest', () => {
    const { rank, back } = layerGraph(nodes('a', 'b', 'c'), [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
      { from: 'c', to: 'a' },
    ]);
    expect([...back]).toEqual([linkKey('c', 'a')]);
    expect([rank.get('a'), rank.get('b'), rank.get('c')]).toEqual([0, 1, 2]);
  });

  it('ignores links to unknown nodes and self links', () => {
    const { rank, back } = layerGraph(nodes('a'), [
      { from: 'a', to: 'a' },
      { from: 'a', to: 'ghost' },
    ]);
    expect(rank.get('a')).toBe(0);
    expect(back.size).toBe(0);
  });

  it('gives the same answer for any input order', () => {
    const links = [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'a' },
      { from: 'b', to: 'c' },
    ];
    const one = layerGraph(nodes('a', 'b', 'c'), links);
    const two = layerGraph(nodes('c', 'b', 'a'), [...links].reverse());
    expect([...two.rank].sort()).toEqual([...one.rank].sort());
    expect([...two.back]).toEqual([...one.back]);
  });
});
