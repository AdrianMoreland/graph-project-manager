import { describe, expect, it } from 'vitest';
import { openEntity, parseExploreSearch, withControls } from './explore-search.js';

describe('explore search params', () => {
  it('keeps only valid, non-default values', () => {
    expect(
      parseExploreSearch({ id: 'a', depth: '2', dir: 'out', blast: 'true', cell: 'x|y' }),
    ).toEqual({
      id: 'a',
      depth: 2,
      dir: 'out',
      blast: true,
      cell: 'x|y',
    });
    expect(
      parseExploreSearch({ id: '', depth: 1, dir: 'both', blast: false, trail: [1, 'a'] }),
    ).toEqual({
      trail: ['a'],
    });
    expect(parseExploreSearch({ depth: 9, dir: 'sideways' })).toEqual({});
  });

  it('opening an entity extends the trail, keeps the controls and caps the trail', () => {
    const a = openEntity({ id: 'a', depth: 3, blast: true }, 'b');
    expect(a).toEqual({ id: 'b', depth: 3, blast: true, trail: ['a'] });
    const long = openEntity({ id: 'g', trail: ['a', 'b', 'c', 'd', 'e'] }, 'h');
    expect(long.trail).toEqual(['b', 'c', 'd', 'e', 'g']);
    expect(openEntity({ id: 'a', trail: ['x'] }, 'a')).toEqual({ id: 'a', trail: ['x'] });
  });

  it('changing controls drops defaults', () => {
    expect(withControls({ id: 'a', depth: 2, dir: 'in' }, { depth: 1, direction: 'both' })).toEqual(
      { id: 'a' },
    );
    expect(withControls({ id: 'a' }, { blast: true })).toEqual({ id: 'a', blast: true });
  });
});
