import { describe, expect, it } from 'vitest';
import { fixtureIndex, fixtureResponse } from '../test-fixtures.js';
import { buildSearchItems, searchItems, type SearchItem } from './search.js';

const ids = (items: SearchItem[]) => items.map((i) => i.id);

describe('search', () => {
  const items = buildSearchItems(fixtureResponse(), fixtureIndex());

  it('builds one list from entities, findings and roadmap tasks', () => {
    const kinds = new Set(items.map((i) => i.kind));
    expect([...kinds].sort()).toEqual(['file', 'finding', 'other', 'package', 'task']);
    expect(items.find((i) => i.id === 'M0.1')).toMatchObject({ label: 'Workspace', detail: 'M0' });
  });

  it('works with the roadmap alone when there is no scan', () => {
    const only = buildSearchItems(fixtureResponse(), { state: 'not-run' });
    expect(only.every((i) => i.kind === 'task')).toBe(true);
    expect(ids(searchItems(only, 'workspace'))).toEqual(['M0.1']);
  });

  it('ranks exact, then prefix of the file name, then substring', () => {
    expect(ids(searchItems(items, 'orders.ts'))).toEqual(['file:apps/api/src/orders.ts']);
    expect(ids(searchItems(items, 'orders')).slice(0, 2)).toEqual([
      'file:apps/api/src/orders.ts',
      'file:apps/api/src/orders/orders.service.ts',
    ]);
    expect(ids(searchItems(items, 'api'))[0]).toBe('pkg:api');
    expect(ids(searchItems(items, 'db:order'))).toEqual(['db:Order']);
  });

  it('needs every word, ignores case, and returns nothing for an empty query', () => {
    expect(ids(searchItems(items, 'ORDERS service'))).toEqual([
      'file:apps/api/src/orders/orders.service.ts',
    ]);
    expect(ids(searchItems(items, 'orders error'))).toEqual(['find:cycle:orders']);
    expect(searchItems(items, '   ')).toEqual([]);
  });

  it('answers within 50 ms on a registry the size of a large repository', () => {
    const big: SearchItem[] = Array.from({ length: 3000 }, (_, i) => ({
      kind: 'file',
      id: `file:apps/pkg${i % 40}/src/module${i}/file${i}.ts`,
      label: `apps/pkg${i % 40}/src/module${i}/file${i}.ts`,
      detail: 'file',
    }));
    const start = performance.now();
    for (const q of ['f', 'fi', 'fil', 'file1', 'file12', 'module 3']) searchItems(big, q);
    expect((performance.now() - start) / 6).toBeLessThan(50);
  });
});
