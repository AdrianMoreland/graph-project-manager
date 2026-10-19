import { describe, expect, it } from 'vitest';
import { diffSnapshots, isEmptyDiff } from './diff.js';
import { snap } from './testing.js';

const base = snap({
  files: [
    ['packages/a/src/x.ts', 'a'],
    ['packages/a/src/old.ts', 'a'],
    ['packages/b/src/y.ts', 'b'],
  ],
  imports: [
    ['packages/a/src/x.ts', 'packages/a/src/old.ts'],
    ['packages/b/src/y.ts', 'packages/a/src/x.ts'],
  ],
  deps: [['b', 'a']],
});

// One added file, one removed import (x -> old; old itself is gone) and one new package dependency.
const head = snap({
  files: [
    ['packages/a/src/x.ts', 'a'],
    ['packages/a/src/new.ts', 'a'],
    ['packages/b/src/y.ts', 'b'],
    ['packages/c/src/z.ts', 'c'],
  ],
  imports: [
    ['packages/b/src/y.ts', 'packages/a/src/x.ts'],
    ['packages/c/src/z.ts', 'packages/a/src/new.ts'],
  ],
  deps: [
    ['b', 'a'],
    ['c', 'a'],
  ],
});

describe('diffSnapshots', () => {
  it('lists exactly the added file, the removed file and import, and the new dependency', () => {
    const d = diffSnapshots(base, head);
    expect(d.files).toEqual({
      added: ['packages/a/src/new.ts', 'packages/c/src/z.ts'],
      removed: ['packages/a/src/old.ts'],
      changed: [],
    });
    expect(d.imports.added.map((i) => `${i.from} -> ${i.to}`)).toEqual([
      'file:packages/c/src/z.ts -> file:packages/a/src/new.ts',
    ]);
    expect(d.imports.removed.map((i) => `${i.from} -> ${i.to}`)).toEqual([
      'file:packages/a/src/x.ts -> file:packages/a/src/old.ts',
    ]);
    expect(d.dependencies).toEqual({ added: ['pkg:c>pkg:a'], removed: [] });
  });

  it('gives an empty diff for identical inputs', () => {
    const d = diffSnapshots(base, base);
    expect(isEmptyDiff(d)).toBe(true);
    expect(d.affectedFiles).toEqual([]);
  });

  it('reports a content change and the files that depend on it, transitively', () => {
    const edited = structuredClone(base);
    for (const e of edited.entities) {
      if (e.type === 'file' && e.path === 'packages/a/src/old.ts') e.hash = 'changed';
    }
    const d = diffSnapshots(base, edited);
    expect(d.files.changed).toEqual(['packages/a/src/old.ts']);
    expect(d.affectedFiles).toEqual(['packages/a/src/x.ts', 'packages/b/src/y.ts']);
    expect(isEmptyDiff(d)).toBe(false);
  });

  it('is deterministic whatever the entity order', () => {
    const shuffled = structuredClone(head);
    shuffled.entities.reverse();
    shuffled.edges.reverse();
    expect(diffSnapshots(base, shuffled)).toEqual(diffSnapshots(base, head));
  });
});
