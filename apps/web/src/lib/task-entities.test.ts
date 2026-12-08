import type { ExploreEntity } from '@gpm/model';
import { describe, expect, it } from 'vitest';
import { entitiesNamedBy, namesIn } from './task-entities.js';

const entities: ExploreEntity[] = [
  { id: 'pkg:api', type: 'package', label: 'api', package: null },
  {
    id: 'file:apps/api/src/orders.ts',
    type: 'file',
    label: 'apps/api/src/orders.ts',
    package: 'pkg:api',
  },
];

const task = (over: object) => ({ title: 'T', accept: '', verify: [], ...over });

describe('task entity names', () => {
  it('collects backticked names and verify file paths', () => {
    const names = namesIn(
      task({
        title: 'Fix `a`',
        accept: 'see `b` and `c`',
        verify: [
          { kind: 'file', path: 'd.ts' },
          { kind: 'cmd', command: 'x' },
        ],
      }),
    );
    expect(names).toEqual(['a', 'b', 'c', 'd.ts']);
  });

  it('resolves by path, label or ID and drops unknown names', () => {
    const found = entitiesNamedBy(
      task({
        accept: 'touch `apps/api/src/orders.ts`, `file:apps/api/src/orders.ts`, `nope.ts`',
        verify: [{ kind: 'file', path: 'ghost.ts' }],
      }),
      entities,
    );
    expect(found.map((e) => e.id)).toEqual(['file:apps/api/src/orders.ts']);
  });
});
