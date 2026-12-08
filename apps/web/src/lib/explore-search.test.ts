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

  it('parses grouping, expanded groups and hidden edge kinds, and drops what it does not know', () => {
    expect(
      parseExploreSearch({
        id: 'a',
        collapse: 'directory',
        open: ['dir:b', 'dir:a', 'dir:b', 3],
        skip: ['type-only', 'bogus', 'dynamic'],
      }),
    ).toEqual({
      id: 'a',
      collapse: 'directory',
      open: ['dir:a', 'dir:b'],
      skip: ['dynamic', 'type-only'],
    });
    expect(parseExploreSearch({ collapse: 'folder', open: [], skip: ['bogus'] })).toEqual({});
  });

  it('carries grouping and hidden kinds to the next entity, but not expanded groups', () => {
    expect(
      openEntity({ id: 'a', collapse: 'package', open: ['pkg:x'], skip: ['dynamic'] }, 'b'),
    ).toEqual({ id: 'b', collapse: 'package', skip: ['dynamic'], trail: ['a'] });
  });

  it('toggles groups and edge kinds, and starts a new grouping folded', () => {
    const one = withControls({ id: 'a' }, { toggleOpen: 'pkg:x' });
    expect(one.open).toEqual(['pkg:x']);
    expect(withControls(one, { toggleOpen: 'pkg:x' })).toEqual({ id: 'a' });
    const hidden = withControls({ id: 'a' }, { toggleKind: 'type-only' });
    expect(hidden.skip).toEqual(['type-only']);
    expect(withControls(hidden, { toggleKind: 'dynamic' }).skip).toEqual(['dynamic', 'type-only']);
    expect(withControls(hidden, { toggleKind: 'type-only' })).toEqual({ id: 'a' });
    expect(withControls({ ...one, collapse: 'package' }, { collapse: 'directory' })).toEqual({
      id: 'a',
      collapse: 'directory',
    });
    expect(withControls({ id: 'a', collapse: 'package' }, { collapse: 'auto' })).toEqual({
      id: 'a',
    });
  });
});
