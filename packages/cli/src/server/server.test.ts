import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { request, type IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { analysisStatus, docResponse, roadmapResponse } from '@gpm/model';
import { readRepoState } from '@gpm/roadmap';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer, type ServerHandle } from './server.js';

const ROADMAP = `## Milestones

### M1: Test
detail: full

- [ ] **M1.1** Good · P1 · S
  - accept: works
  - verify: file roadmap.md
  - docs: docs/guide.md
`;

let dir: string;
let handle: ServerHandle;
let bare: ServerHandle;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'gpm-server-'));
  mkdirSync(join(dir, 'web', 'assets'), { recursive: true });
  mkdirSync(join(dir, 'empty'));
  writeFileSync(join(dir, 'roadmap.md'), ROADMAP);
  writeFileSync(join(dir, 'secret.txt'), 'top secret');
  mkdirSync(join(dir, 'docs'));
  writeFileSync(join(dir, 'docs', 'guide.md'), '# Guide\n\nhello');
  writeFileSync(join(dir, 'docs', 'other.md'), '# Not linked');
  writeFileSync(join(dir, 'web', 'index.html'), '<!doctype html><title>app</title>');
  writeFileSync(join(dir, 'web', 'assets', 'app.js'), 'console.log(1)');
  handle = await startServer({
    roadmapFile: join(dir, 'roadmap.md'),
    repoRoot: dir,
    webDir: join(dir, 'web'),
    port: 0,
  });
  bare = await startServer({
    roadmapFile: join(dir, 'roadmap.md'),
    repoRoot: dir,
    webDir: join(dir, 'empty'),
    port: 0,
  });
});

afterAll(async () => {
  await handle.close();
  await bare.close();
  rmSync(dir, { recursive: true, force: true });
});

/** Low-level request so the Host header and raw path can be controlled. */
function raw(port: number, path: string, options: { host?: string; method?: string } = {}) {
  return new Promise<{ status: number; headers: IncomingMessage['headers']; body: string }>(
    (resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port,
          path,
          method: options.method ?? 'GET',
          headers: { host: options.host ?? `127.0.0.1:${port}` },
        },
        (res) => {
          let body = '';
          res.on('data', (chunk) => (body += chunk));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
        },
      );
      req.on('error', reject);
      req.end();
    },
  );
}

describe('API', () => {
  it('returns the parsed roadmap validated by the shared schema', async () => {
    const res = await raw(handle.port, '/api/roadmap');
    expect(res.status).toBe(200);
    const parsed = roadmapResponse.parse(JSON.parse(res.body));
    expect(parsed.file).toBe('roadmap.md');
    expect(parsed.roadmap.milestones[0]?.tasks[0]?.id).toBe('M1.1');
    expect(parsed.lint).toEqual([]);
  });

  it('re-reads the file on every request', async () => {
    writeFileSync(join(dir, 'roadmap.md'), ROADMAP.replace('Good', 'Renamed'));
    const res = await raw(handle.port, '/api/roadmap');
    expect(JSON.parse(res.body).roadmap.milestones[0].tasks[0].title).toBe('Renamed');
    writeFileSync(join(dir, 'roadmap.md'), ROADMAP);
  });

  it('answers unknown API paths with a JSON 404', async () => {
    const res = await raw(handle.port, '/api/nope');
    expect(res.status).toBe(404);
  });
});

describe('graceful states', () => {
  it('reports analysis as not run when there is no .gpm directory', async () => {
    const res = await raw(handle.port, '/api/analysis');
    expect(res.status).toBe(200);
    expect(analysisStatus.parse(JSON.parse(res.body))).toEqual({ state: 'not-run', snapshots: 0 });
  });

  it('reports available analysis once a snapshot exists', async () => {
    mkdirSync(join(dir, '.gpm', 'snapshots'), { recursive: true });
    writeFileSync(join(dir, '.gpm', 'snapshots', 'abc-1.json'), '{}');
    const res = await raw(handle.port, '/api/analysis');
    expect(analysisStatus.parse(JSON.parse(res.body))).toEqual({
      state: 'available',
      snapshots: 1,
    });
    rmSync(join(dir, '.gpm'), { recursive: true, force: true });
  });

  it('answers 200 with issues for a malformed roadmap instead of failing', async () => {
    writeFileSync(join(dir, 'roadmap.md'), '## Milestones\n- [ ] **M1.1** orphan\n  - bogus: x\n');
    const res = await raw(handle.port, '/api/roadmap');
    expect(res.status).toBe(200);
    const body = roadmapResponse.parse(JSON.parse(res.body));
    expect(body.lint.map((i) => i.code)).toContain('task-outside-milestone');
    writeFileSync(join(dir, 'roadmap.md'), ROADMAP);
  });

  it('answers 200 with an empty roadmap for an empty file', async () => {
    writeFileSync(join(dir, 'roadmap.md'), '');
    const res = await raw(handle.port, '/api/roadmap');
    expect(res.status).toBe(200);
    expect(roadmapResponse.parse(JSON.parse(res.body)).roadmap.milestones).toEqual([]);
    writeFileSync(join(dir, 'roadmap.md'), ROADMAP);
  });
});

describe('linked documents', () => {
  it('returns a markdown document the roadmap links', async () => {
    const res = await raw(handle.port, '/api/doc?path=docs/guide.md');
    expect(res.status).toBe(200);
    expect(docResponse.parse(JSON.parse(res.body))).toEqual({
      path: 'docs/guide.md',
      content: '# Guide\n\nhello',
    });
  });

  it.each([
    'docs/other.md', // exists but is not linked
    'secret.txt', // exists but is not linked and not markdown
    '../secret.txt',
    '..%2Fsecret.txt',
    '',
    'docs/missing.md',
  ])('refuses %j', async (path) => {
    const res = await raw(handle.port, `/api/doc?path=${path}`);
    expect(res.status).toBe(404);
    expect(res.body).not.toContain('top secret');
    expect(res.body).not.toContain('Not linked');
  });
});

describe('security', () => {
  it('accepts localhost and 127.0.0.1 Host headers only', async () => {
    expect(
      (await raw(handle.port, '/api/roadmap', { host: `localhost:${handle.port}` })).status,
    ).toBe(200);
    expect((await raw(handle.port, '/api/roadmap', { host: 'evil.example' })).status).toBe(403);
    expect(
      (await raw(handle.port, '/api/roadmap', { host: `evil.example:${handle.port}` })).status,
    ).toBe(403);
  });

  it('is read-only: non-GET methods are rejected', async () => {
    for (const method of ['POST', 'PUT', 'DELETE']) {
      expect((await raw(handle.port, '/api/roadmap', { method })).status).toBe(404);
    }
  });

  it('listens on IPv4 loopback only', async () => {
    expect(handle.url).toBe(`http://127.0.0.1:${handle.port}`);
    const reachable = await new Promise<boolean>((resolve) => {
      const req = request({ host: '::1', port: handle.port, path: '/', timeout: 1000 }, () =>
        resolve(true),
      );
      req.on('error', () => resolve(false));
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
      req.end();
    });
    expect(reachable).toBe(false);
  });

  it.each(['/..%2fsecret.txt', '/%2e%2e/secret.txt', '/..%5csecret.txt', '/%00', '/%E0%A4%A'])(
    'does not serve files outside the web dir via %s',
    async (path) => {
      const res = await raw(handle.port, path);
      expect(res.body).not.toContain('top secret');
      expect([400, 403, 404]).toContain(res.status);
    },
  );
});

describe('static files', () => {
  it('serves index.html at / and falls back to it for client routes', async () => {
    for (const path of ['/', '/roadmap', '/roadmap/M1.1']) {
      const res = await raw(handle.port, path);
      expect(res.status).toBe(200);
      expect(res.body).toContain('<title>app</title>');
    }
  });

  it('serves assets with a content type and 404s missing files', async () => {
    const js = await raw(handle.port, '/assets/app.js');
    expect(js.status).toBe(200);
    expect(js.headers['content-type']).toContain('text/javascript');
    expect((await raw(handle.port, '/assets/missing.js')).status).toBe(404);
  });

  it('explains how to build the UI when it is missing', async () => {
    const res = await raw(bare.port, '/');
    expect(res.status).toBe(503);
    expect(res.body).toContain('pnpm --filter @gpm/web build');
  });
});

describe('live reload', () => {
  it('announces a change to roadmap.md over server-sent events', async () => {
    const received = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('no roadmap-changed event within 5s')), 5000);
      const req = request(
        {
          host: '127.0.0.1',
          port: handle.port,
          path: '/api/events',
          headers: { host: `127.0.0.1:${handle.port}` },
        },
        (res) => {
          let buffer = '';
          res.setEncoding('utf8');
          res.on('data', (chunk: string) => {
            buffer += chunk;
            if (buffer.includes('event: hello') && !buffer.includes('roadmap-changed')) {
              writeFileSync(join(dir, 'roadmap.md'), ROADMAP + '\n');
            }
            if (buffer.includes('event: roadmap-changed')) {
              clearTimeout(timer);
              req.destroy();
              resolve(buffer);
            }
          });
        },
      );
      req.on('error', () => undefined);
      req.end();
    });
    expect(received).toContain('event: roadmap-changed');
    writeFileSync(join(dir, 'roadmap.md'), ROADMAP);
  });
});

describe('verification in the roadmap response', () => {
  const resultsPath = () => join(dir, '.gpm', 'verification.json');
  const fetchVerification = async () =>
    roadmapResponse.parse(JSON.parse((await raw(handle.port, '/api/roadmap')).body)).verification;

  it('reports verification as missing before gpm verify has run', async () => {
    rmSync(resultsPath(), { force: true });
    const v = await fetchVerification();
    expect(v.source).toBe('missing');
    expect(v.tasks).toEqual([
      {
        taskId: 'M1.1',
        state: 'declared',
        checks: [{ check: { kind: 'file', path: 'roadmap.md' }, fresh: false }],
      },
    ]);
  });

  it('derives the state from stored results and the current tree', async () => {
    const repo = await readRepoState(dir);
    mkdirSync(join(dir, '.gpm'), { recursive: true });
    writeFileSync(
      resultsPath(),
      JSON.stringify({
        schemaVersion: 1,
        results: [
          {
            taskId: 'M1.1',
            check: { kind: 'file', path: 'roadmap.md' },
            status: 'passed',
            exitCode: null,
            timedOut: false,
            durationMs: 1,
            outputTail: '',
            head: repo.head,
            treeFingerprint: repo.treeFingerprint,
            at: '2026-12-06T12:00:00.000Z',
          },
        ],
      }),
    );
    const v = await fetchVerification();
    expect(v.source).toBe('present');
    // M1.1 is not ticked, so passing checks make it a suggestion, not Verified.
    expect(v.tasks[0]?.state).toBe('verify-ready');
    expect(v.tasks[0]?.checks[0]?.fresh).toBe(true);
    rmSync(resultsPath());
  });

  it('reports an unusable results file instead of guessing', async () => {
    mkdirSync(join(dir, '.gpm'), { recursive: true });
    writeFileSync(resultsPath(), 'not json');
    const v = await fetchVerification();
    expect(v.source).toBe('invalid');
    expect(v.reason).toMatch(/not valid JSON/);
    expect(v.tasks[0]?.state).toBe('declared');
    rmSync(resultsPath());
  });
});
