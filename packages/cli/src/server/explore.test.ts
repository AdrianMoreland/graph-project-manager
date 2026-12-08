import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { exploreDetail, exploreEgo, exploreIndex } from '@gpm/model';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { layeredPair, sandbox, type Sandbox } from '../diff-scenario.js';
import { egoView } from './explore.js';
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

  it('answers an ego graph with positions, labels and the blast radius', async () => {
    await box.run(['scan']);
    const q = (extra: string) =>
      get(`/api/explore/ego?id=${encodeURIComponent('pkg:@ly/util')}${extra}`);
    const r = await q('&depth=2&direction=both');
    expect(r.status).toBe(200);
    const ego = exploreEgo.parse(r.body);
    expect(ego).toMatchObject({
      focus: 'pkg:@ly/util',
      depth: 2,
      direction: 'both',
      collapsed: false,
    });
    const focus = ego.nodes.find((n) => n.id === ego.focus);
    expect(focus).toMatchObject({ layer: 0, x: 0, label: '@ly/util', type: 'package' });
    expect(ego.nodes.some((n) => n.layer < 0)).toBe(true);
    expect(ego.blast?.files.map((f) => f.path)).toContain(APP);
    // Same request, same picture.
    expect(exploreEgo.parse((await q('&depth=2&direction=both')).body).nodes).toEqual(ego.nodes);
    // Depth is clamped, an unknown direction means both, an external package has no blast radius.
    expect(exploreEgo.parse((await q('&depth=9&direction=sideways')).body)).toMatchObject({
      depth: 3,
      direction: 'both',
    });
    const ext = ego.nodes.find((n) => n.type === 'external');
    if (ext) {
      const e = exploreEgo.parse(
        (await get(`/api/explore/ego?id=${encodeURIComponent(ext.id)}`)).body,
      );
      expect(e.blast).toBeNull();
    }
    expect((await get('/api/explore/ego?id=file:nope.ts')).status).toBe(404);
  });

  it('folds, expands and filters the ego graph on request', async () => {
    await box.run(['scan']);
    const q = async (extra: string) =>
      exploreEgo.parse(
        (await get(`/api/explore/ego?id=${encodeURIComponent('pkg:@ly/util')}&depth=2${extra}`))
          .body,
      );
    const plain = await q('');
    expect(plain.groupBy).toBe('none');
    const byPackage = await q('&group=package');
    expect(byPackage).toMatchObject({ groupBy: 'package', collapsed: true });
    const groups = byPackage.nodes.filter((n) => n.group !== undefined);
    expect(groups.length).toBeGreaterThan(0);
    expect(groups.every((n) => n.type === 'group' && n.label.includes('('))).toBe(true);
    const key = groups[0]!.group!;
    const opened = await q(`&group=package&open=${encodeURIComponent(key)}`);
    const box_ = opened.nodes.find((n) => n.id === `open:${key}`);
    expect(box_).toMatchObject({ type: 'group', group: key });
    expect(opened.nodes.filter((n) => n.parent === `open:${key}`).length).toBe(box_?.members);
    expect(opened.entities).toBe(byPackage.entities);
    const byDirectory = await q('&group=directory');
    expect(byDirectory.groupBy).toBe('directory');
    // Hiding every kind leaves the focus alone; the blast radius ignores the filter.
    const bare = await q('&hide=static,dynamic,reexport,type-only,framework');
    expect(bare.nodes.map((n) => n.id)).toEqual(['pkg:@ly/util']);
    expect(bare.blast?.files.length).toBe(plain.blast?.files.length);
    // Same request, same picture.
    expect((await q('&group=directory')).nodes).toEqual(byDirectory.nodes);
  });

  it('reads the view from query parameters and ignores what it does not know', () => {
    expect(egoView('directory', 'dir:a,,dir:b', 'type-only,bogus,framework')).toEqual({
      groupBy: 'directory',
      open: ['dir:a', 'dir:b'],
      hide: ['type-only', 'framework'],
    });
    expect(egoView('folder', undefined, 'bogus')).toEqual({});
  });
});
