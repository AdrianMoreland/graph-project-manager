import { fileURLToPath } from 'node:url';
import { snapshot } from '@gpm/model';
import { describe, expect, it } from 'vitest';
import { extract } from './extract.js';
import { withExtractors } from './extractor.js';
import { nestExtractor } from './nest.js';
import { prismaExtractor } from './prisma.js';
import { prismaUsageExtractor } from './prisma-usage.js';
import { createSnapshot } from './snapshot.js';

const fixture = fileURLToPath(new URL('../fixtures/crud-app', import.meta.url));
const context = { root: fixture, exclude: [] as string[] };

async function scan(exclude: string[] = []) {
  const base = await extract({ root: fixture, exclude });
  return withExtractors(base, [prismaExtractor, nestExtractor, prismaUsageExtractor], {
    ...context,
    exclude,
  });
}

describe('prisma usage extractor', () => {
  it('attributes each call to the module whose folder holds the file, with C, R, U and D', async () => {
    const { edges } = await scan();
    const summary = edges
      .filter((e) => e.type === 'accesses')
      .map((e) => `${e.from.split('#')[1]}->${e.to.slice(3)} ${(e.attributes.ops ?? []).join('')}`);
    expect(summary).toEqual([
      'PostsModule->Post D',
      'PostsModule->User R',
      'UsersModule->Post CU',
      'UsersModule->User CR',
    ]);
  });

  it('marks every edge inferred and heuristic and points at the call', async () => {
    const edge = (await scan()).edges.find((e) => e.id.endsWith('UsersModule->db:Post'));
    expect(edge).toMatchObject({ origin: 'inferred', assurance: 'heuristic' });
    expect(edge?.evidence[0]).toMatchObject({ file: 'src/users/users.service.ts', startLine: 16 });
    expect(edge?.evidence[0]?.text).toBe('this.db.post.upsert({})');
  });

  it('does not count the root module, lookalikes or raw SQL', async () => {
    const { edges, limitations } = await scan();
    expect(edges.some((e) => e.type === 'accesses' && e.from.includes('AppModule'))).toBe(false);
    const usage = limitations.filter((l) => /raw SQL|outside every module/.test(l.reason));
    expect(usage.map((l) => `${l.file}:${l.line ?? ''} ${l.reason.split(' ')[0]}`)).toEqual([
      'src/common/helper.ts: database',
      'src/users/users.service.ts:17 raw',
    ]);
  });

  it('does nothing without Prisma models or modules', async () => {
    const out = await prismaUsageExtractor.extract({ ...context, known: [] });
    expect(out).toEqual({ entities: [], edges: [], limitations: [] });
  });

  it('ends up in a valid snapshot with a stable content hash', async () => {
    const meta = { commit: 'c', dirty: false, createdAt: 't', toolVersion: '0' };
    const build = async () => createSnapshot(await scan(), meta);
    const a = await build();
    expect(snapshot.safeParse(a).success).toBe(true);
    expect((await build()).contentHash).toBe(a.contentHash);
  });
});
