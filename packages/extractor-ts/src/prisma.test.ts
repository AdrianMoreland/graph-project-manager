import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { snapshot } from '@gpm/model';
import { afterEach, describe, expect, it } from 'vitest';
import { extract } from './extract.js';
import { withExtractors } from './extractor.js';
import { prismaExtractor } from './prisma.js';
import { createSnapshot } from './snapshot.js';

const fixture = fileURLToPath(new URL('../fixtures/prisma-app', import.meta.url));
const run = (root: string, exclude: string[] = []) => prismaExtractor.extract({ root, exclude });

const temp: string[] = [];
afterEach(() => {
  for (const d of temp.splice(0)) rmSync(d, { recursive: true, force: true });
});
function schemaDir(content: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'gpm-prisma-'));
  temp.push(dir);
  mkdirSync(join(dir, 'prisma'));
  writeFileSync(join(dir, 'prisma', 'schema.prisma'), content);
  return dir;
}

describe('prisma extractor', () => {
  it('reads every model with its fields and flags', async () => {
    const { entities } = await run(fixture);
    expect(entities.map((e) => e.id)).toEqual([
      'db:Membership',
      'db:Post',
      'db:Profile',
      'db:Review',
      'db:Tag',
      'db:Team',
      'db:User',
    ]);
    const user = entities.find((e) => e.id === 'db:User');
    expect(user).toMatchObject({ type: 'db_model', path: 'prisma/schema.prisma' });
    expect(
      user?.type === 'db_model' &&
        user.fields.map((f) => [f.name, f.type, f.id, f.unique, f.list, f.optional]),
    ).toEqual([
      ['id', 'Int', true, false, false, false],
      ['email', 'String', false, true, false, false],
      ['role', 'Role', false, false, false, false],
      ['posts', 'Post', false, false, true, false],
      ['profile', 'Profile', false, false, false, true],
    ]);
  });

  it('draws one edge per relation, from the foreign-key holder, with cardinality and source line', async () => {
    const { edges } = await run(fixture);
    const summary = edges.map(
      (e) =>
        `${e.from}->${e.to} ${e.attributes.field} ${e.attributes.cardinality}${e.attributes.optional ? ' optional' : ''}`,
    );
    expect(summary).toEqual([
      'db:Membership->db:Team team many-to-one',
      'db:Membership->db:User user many-to-one',
      'db:Post->db:Review review many-to-one optional',
      'db:Post->db:Tag tags many-to-many',
      'db:Post->db:User author many-to-one',
      'db:Profile->db:User user one-to-one',
    ]);
    const author = edges.find((e) => e.attributes.field === 'author');
    expect(author).toMatchObject({
      type: 'relates_to',
      origin: 'declared',
      assurance: 'deterministic',
    });
    expect(author?.evidence[0]).toMatchObject({ file: 'prisma/schema.prisma', startLine: 27 });
    expect(author?.evidence[0]?.text).toContain('@relation("Authored"');
  });

  it('records a schema it cannot parse as a limitation and keeps going', async () => {
    const dir = schemaDir('model Broken {\n  id Int @id\n  name\n}\n');
    const out = await run(dir);
    expect(out.entities).toEqual([]);
    expect(out.limitations).toMatchObject([{ stage: 'parse', file: 'prisma/schema.prisma' }]);
  });

  it('keeps the first of two models with the same name and says so', async () => {
    const dir = schemaDir('model A {\n  id Int @id\n}\nmodel A {\n  id Int @id\n}\n');
    const out = await run(dir);
    expect(out.entities).toHaveLength(1);
    expect(out.limitations.some((l) => l.stage === 'resolve')).toBe(true);
  });

  it('leaves out excluded paths', async () => {
    expect((await run(fixture, ['prisma'])).entities).toEqual([]);
  });

  it('ends up in a valid snapshot with a stable content hash', async () => {
    const meta = { commit: 'c', dirty: false, createdAt: 't', toolVersion: '0' };
    const build = async () =>
      createSnapshot(
        await withExtractors(await extract({ root: fixture }), [prismaExtractor], {
          root: fixture,
          exclude: [],
        }),
        meta,
      );
    const a = await build();
    expect(snapshot.safeParse(a).success).toBe(true);
    expect(a.entities.filter((e) => e.type === 'db_model')).toHaveLength(7);
    expect((await build()).contentHash).toBe(a.contentHash);
  });
});
