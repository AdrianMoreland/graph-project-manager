import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sandbox, type Sandbox } from './diff-scenario.js';

let box: Sandbox;
beforeEach(() => {
  box = sandbox('gpm-prisma-');
});
afterEach(() => box.dispose());

describe('gpm scan with a Prisma schema', () => {
  it('puts the models in the snapshot and a data-model section in the report', async () => {
    box.copy('prisma-app');
    expect((await box.run(['scan'])).code).toBe(0);
    const snapshot = JSON.parse(
      readFileSync(join(box.dir, '.gpm/snapshots/latest.json'), 'utf8'),
    ) as {
      entities: { type: string }[];
      edges: { type: string }[];
    };
    expect(snapshot.entities.filter((e) => e.type === 'db_model')).toHaveLength(7);
    expect(snapshot.edges.filter((e) => e.type === 'relates_to')).toHaveLength(6);

    expect((await box.run(['report'])).code).toBe(0);
    const html = readFileSync(join(box.dir, '.gpm/report/index.html'), 'utf8');
    expect(html).toContain('id="models"');
    expect(html).toContain('7 models declared in Prisma schemas, 6 relations');
  });

  it('leaves a repository without a schema unchanged', async () => {
    box.copy('layered');
    await box.run(['scan']);
    await box.run(['report']);
    const html = readFileSync(join(box.dir, '.gpm/report/index.html'), 'utf8');
    expect(html).not.toContain('id="models"');
  });
});
