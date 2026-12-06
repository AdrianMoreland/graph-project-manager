import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { diffOutput, findingsOutput, impactOutput, neighborsOutput, pathOutput } from '@gpm/model';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { layeredPair, sandbox, type Sandbox } from '../diff-scenario.js';
import { createMcpServer } from './server.js';

let box: Sandbox;
let client: Client;
const today = '2026-12-06';

beforeEach(async () => {
  box = sandbox('gpm-mcp-');
  const server = createMcpServer({ root: box.dir, out: box.dir, today: () => today });
  const [a, b] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
});
afterEach(async () => {
  await client.close();
  box.dispose();
});

async function call(name: string, args: Record<string, unknown>) {
  const r = await client.callTool({ name, arguments: args });
  const text = (r.content as { type: string; text: string }[])[0]?.text ?? '';
  return { isError: r.isError === true, text, data: r.structuredContent };
}

const APP = 'packages/app/src/index.ts';
const CORE = 'packages/core/src/index.ts';
const UTIL = 'packages/util/src/index.ts';

describe('gpm mcp', () => {
  it('lists the five read-only tools', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      'diff',
      'findings',
      'impact',
      'neighbors',
      'path',
    ]);
    for (const t of tools) expect(t.annotations?.readOnlyHint).toBe(true);
  });

  it('asks for a scan when there is no snapshot, and never writes one', async () => {
    box.copy('layered');
    const r = await call('neighbors', { id: APP });
    expect(r.isError).toBe(true);
    expect(r.text).toContain('gpm scan');
    expect(existsSync(join(box.dir, '.gpm'))).toBe(false);
  });

  it('neighbors: who imports a package and what it depends on, with evidence lines', async () => {
    box.copy('layered');
    await box.run(['scan']);
    const r = await call('neighbors', { id: 'pkg:@ly/util' });
    expect(r.isError).toBe(false);
    const data = neighborsOutput.parse(r.data);
    expect(data).toMatchObject({ id: 'pkg:@ly/util', entityType: 'package' });
    expect(data.snapshot.stale).toBe(false);
    expect(data.edges.map((e) => [e.direction, e.type, e.from, e.to])).toEqual([
      ['out', 'depends_on', 'pkg:@ly/util', 'pkg:@ly/core'],
      ['in', 'depends_on', 'pkg:@ly/app', 'pkg:@ly/util'],
      ['in', 'imports', `file:${APP}`, 'pkg:@ly/util'],
    ]);
    expect(data.edges[2]?.evidence[0]).toMatchObject({ file: APP, startLine: 2 });

    const byPath = neighborsOutput.parse(
      (await call('neighbors', { id: UTIL, direction: 'out' })).data,
    );
    expect(byPath.id).toBe(`file:${UTIL}`);
    expect(byPath.edges.map((e) => e.to)).toEqual(['pkg:@ly/core']);
  });

  it('caps long lists and says so', async () => {
    box.copy('layered');
    await box.run(['scan']);
    const data = neighborsOutput.parse(
      (await call('neighbors', { id: `file:${APP}`, direction: 'out', limit: 1 })).data,
    );
    expect(data.edges).toHaveLength(1);
    expect(data.truncated).toBe(true);
    expect(data.total).toBeGreaterThan(1);
  });

  it('flags a stale snapshot when a scanned file changed on disk', async () => {
    box.copy('layered');
    await box.run(['scan']);
    box.write(CORE, 'export const core = 2;\n');
    const data = neighborsOutput.parse((await call('neighbors', { id: CORE })).data);
    expect(data.snapshot.stale).toBe(true);
    expect(data.snapshot.changedFiles).toEqual([CORE]);
  });

  it('rejects an ID that is not in the snapshot', async () => {
    box.copy('layered');
    await box.run(['scan']);
    const r = await call('neighbors', { id: 'packages/nope.ts' });
    expect(r.isError).toBe(true);
    expect(r.text).toContain('not in the snapshot');
  });

  it('path: the chain of relationships from a file to a package it reaches', async () => {
    box.copy('layered');
    await box.run(['scan']);
    const data = pathOutput.parse((await call('path', { from: UTIL, to: 'pkg:@ly/core' })).data);
    expect(data.found).toBe(true);
    expect(data.hops.map((h) => [h.from, h.to])).toEqual([[`file:${UTIL}`, 'pkg:@ly/core']]);
    expect(data.hops[0]?.evidence[0]?.file).toBe(UTIL);
    const none = pathOutput.parse((await call('path', { from: 'pkg:@ly/core', to: APP })).data);
    expect(none).toMatchObject({ found: false, hops: [] });
  });

  it('impact: files importing core, through its package, then onwards', async () => {
    box.copy('layered');
    await box.run(['scan']);
    const data = impactOutput.parse((await call('impact', { ids: [CORE] })).data);
    expect(data.files.map((f) => [f.path, f.distance, f.through])).toEqual([
      [APP, 1, 'package'],
      [UTIL, 1, 'package'],
    ]);
    expect(data.files[0]?.via.evidence[0]?.file).toBe(APP);
    expect(data.packages).toEqual(['pkg:@ly/app', 'pkg:@ly/core', 'pkg:@ly/util']);
    expect(data).toMatchObject({ endpoints: [], endpointsTotal: 0, total: 2, truncated: false });
  });

  it('findings: the gate view, with baselined, new and suppressed findings', async () => {
    await layeredPair(box); // core and util now import each other: cycle findings
    const all = findingsOutput.parse((await call('findings', {})).data);
    expect(all.baseline).toBe(false);
    expect(all.total).toBeGreaterThan(0);
    expect(all.findings.every((f) => f.status === 'new')).toBe(true);
    expect(all.findings.every((f) => f.evidence.length > 0)).toBe(true);

    const first = all.findings[0]!;
    await box.run(['suppress', first.id, '--reason', 'split planned', '--by', 'Ada']);
    await box.run(['baseline', 'update']);
    const after = findingsOutput.parse((await call('findings', {})).data);
    expect(after.baseline).toBe(true);
    const byFingerprint = new Map(after.findings.map((f) => [f.fingerprint, f]));
    expect(byFingerprint.get(first.fingerprint)).toMatchObject({
      status: 'suppressed',
      suppression: { reason: 'split planned' },
    });
    expect(
      after.findings.filter((f) => f.fingerprint !== first.fingerprint).map((f) => f.status),
    ).toSatisfy((s: string[]) => s.every((x) => x === 'baselined'));

    const filtered = findingsOutput.parse(
      (await call('findings', { status: 'suppressed', path: 'packages/core' })).data,
    );
    expect(filtered.findings.map((f) => f.fingerprint)).toEqual([first.fingerprint]);
  });

  it('diff: files and imports against a saved snapshot, with evidence', async () => {
    await layeredPair(box);
    const data = diffOutput.parse((await call('diff', { baseSnapshot: 'base.json' })).data);
    expect(data.base.kind).toBe('snapshot');
    expect(data.detail?.files.added).toEqual(['packages/core/src/extra.ts']);
    expect(data.detail?.imports.removed.map((e) => [e.from, e.to])).toContainEqual([
      `file:${APP}`,
      'pkg:@ly/util',
    ]);
    expect(data.detail?.imports.added.every((e) => e.evidence.length > 0)).toBe(true);
    expect(data.dependencies.added).toEqual(['pkg:@ly/core>pkg:@ly/util']);
  });

  it('diff: refuses a base snapshot outside the repository', async () => {
    await layeredPair(box);
    const r = await call('diff', { baseSnapshot: '../elsewhere.json' });
    expect(r.isError).toBe(true);
    expect(r.text).toContain('inside the repository');
  });

  it('diff: package dependencies only against the committed baseline', async () => {
    box.copy('layered');
    await box.run(['baseline', 'update']);
    const files = readdirSync(join(box.dir, '.gpm/snapshots')).length;
    const data = diffOutput.parse((await call('diff', {})).data);
    expect(data).toMatchObject({ base: { kind: 'baseline' }, detail: null });
    expect(readdirSync(join(box.dir, '.gpm/snapshots'))).toHaveLength(files);
  });
});
