import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { exploreDetail, exploreIndex } from '@gpm/model';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { layeredPair, sandbox, type Sandbox } from '../diff-scenario.js';
import { startServer, type ServerHandle } from './server.js';

let box: Sandbox;
let handle: ServerHandle;

beforeEach(async () => {
  box = sandbox('gpm-explore-');
  box.copy('layered');
  box.write('roadmap.md', '## Milestones\n');
  handle = await startServer({
    roadmapFile: join(box.dir, 'roadmap.md'),
    repoRoot: box.dir,
    webDir: join(box.dir, 'no-web'),
    port: 0,
    today: () => '2026-12-06',
  });
});
afterEach(async () => {
  await handle.close();
  box.dispose();
});

const get = async (path: string) => {
  const res = await fetch(`${handle.url}${path}`);
  return { status: res.status, body: (await res.json()) as unknown };
};

const APP = 'packages/app/src/index.ts';
const UTIL = 'packages/util/src/index.ts';

describe('explorer API', () => {
  it('reports not-run before a scan, and never writes .gpm', async () => {
    const r = await get('/api/explore/entities');
    expect(r.status).toBe(200);
    expect(exploreIndex.parse(r.body)).toEqual({ state: 'not-run' });
    expect((await get(`/api/explore/entity?id=file:${APP}`)).status).toBe(409);
    expect(existsSync(join(box.dir, '.gpm'))).toBe(false);
  });

  it('lists every entity with a label, and the findings as gpm check sees them', async () => {
    await layeredPair(box); // core and util now import each other: cycle findings
    const index = exploreIndex.parse((await get('/api/explore/entities')).body);
    if (index.state !== 'ready') throw new Error('expected a ready index');
    expect(index.snapshot.stale).toBe(false);
    expect(index.entities).toContainEqual({
      id: 'pkg:@ly/util',
      type: 'package',
      label: '@ly/util',
      package: null,
    });
    expect(index.entities).toContainEqual({
      id: `file:${APP}`,
      type: 'file',
      label: APP,
      package: 'pkg:@ly/app',
    });
    const cycle = index.findings.find((f) => f.ruleId.includes('cycle'));
    expect(cycle?.affected.length).toBeGreaterThan(0);
    expect(cycle?.status).toBe('new');
  });

  it('answers one entity with both directions and the findings that touch it', async () => {
    await box.run(['scan']);
    const r = await get(`/api/explore/entity?id=${encodeURIComponent(`file:${UTIL}`)}`);
    expect(r.status).toBe(200);
    const detail = exploreDetail.parse(r.body);
    expect(detail.entity).toMatchObject({ id: `file:${UTIL}`, type: 'file', label: UTIL });
    expect(detail.attributes).toMatchObject({ path: UTIL, package: 'pkg:@ly/util' });
    expect(detail.edges.some((e) => e.direction === 'out')).toBe(true);
    expect(detail.edges.every((e) => e.evidence.length > 0 || e.type !== 'imports')).toBe(true);
    for (const f of detail.findings)
      expect(f.affected.includes(`file:${UTIL}`) || f.evidence.some((e) => e.file === UTIL)).toBe(
        true,
      );
  });

  it('answers 404 for an unknown ID', async () => {
    await box.run(['scan']);
    const r = await get('/api/explore/entity?id=file:nope.ts');
    expect(r.status).toBe(404);
    expect(JSON.stringify(r.body)).toContain('not in the snapshot');
  });
});
