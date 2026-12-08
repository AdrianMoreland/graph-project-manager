import { EventEmitter } from 'node:events';
import { existsSync, readFileSync, readdirSync, statSync, watch } from 'node:fs';
import { basename, dirname, relative, resolve, sep } from 'node:path';
import { serve } from '@hono/node-server';
import {
  analysisStatus,
  docResponse,
  exploreDetail,
  exploreEgo,
  exploreIndex,
  roadmapResponse,
} from '@gpm/model';
import {
  VERIFICATION_PATH,
  deriveOverview,
  deriveVerification,
  lintRoadmap,
  parseRoadmap,
  readRepoState,
  readVerification,
} from '@gpm/roadmap';
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { egoView, exploreDetailOf, exploreEgoOf, exploreIndexOf } from './explore.js';
import { staticResponse } from './static.js';

export interface ServerOptions {
  roadmapFile: string;
  /** Directory that `docs:` links in the roadmap are relative to. */
  repoRoot: string;
  /** Built web app. May not exist yet. */
  webDir: string;
  /** 0 picks a free port. */
  port: number;
  /** The scanned repository and the directory holding its `.gpm/` (the `--out` of `gpm scan`); both default to `repoRoot`. */
  scan?: { root: string; out: string };
  /** Today as `YYYY-MM-DD` (UTC), for suppression expiry; injectable for tests. */
  today?: () => string;
}

export interface ServerHandle {
  port: number;
  url: string;
  close(): Promise<void>;
}

const HOST = '127.0.0.1';
const PING_MS = 25_000;
const DEBOUNCE_MS = 100;
const MAX_DOC_BYTES = 1_000_000;

/**
 * Loopback-only, read-only server: JSON API for the roadmap, an SSE stream that announces file
 * changes, and the built web app. It executes nothing and accepts only GET.
 */
export async function startServer(options: ServerOptions): Promise<ServerHandle> {
  const events = new EventEmitter();
  events.setMaxListeners(0);
  let boundPort = 0;

  const app = new Hono();

  // Reject requests whose Host is not the loopback address we bound (DNS-rebinding defence).
  app.use('*', async (c, next) => {
    const host = c.req.header('host') ?? '';
    if (host !== `${HOST}:${boundPort}` && host !== `localhost:${boundPort}`) {
      return c.text('Forbidden host', 403);
    }
    await next();
  });

  // Verification is read, never run: results come from `gpm verify` in a terminal.
  app.get('/api/roadmap', async (c) => {
    let text: string;
    try {
      text = readFileSync(options.roadmapFile, 'utf8');
    } catch {
      return c.json({ error: `Cannot read ${options.roadmapFile}` }, 404);
    }
    const parsed = parseRoadmap(text);
    const outcome = readVerification(resolve(options.repoRoot, VERIFICATION_PATH));
    const repo = outcome.kind === 'ok' ? await readRepoState(options.repoRoot) : undefined;
    const tasks = parsed.milestones.flatMap((m) => m.tasks);
    const verification = deriveVerification(tasks, outcome, repo);
    const lint = lintRoadmap(parsed, {
      fileExists: (p) => existsSync(resolve(options.repoRoot, p)),
      verification: new Map(verification.tasks.map((t) => [t.taskId, t.state])),
    });
    const file = relative(options.repoRoot, options.roadmapFile).split('\\').join('/');
    return c.json(
      roadmapResponse.parse({
        file,
        roadmap: parsed,
        overview: deriveOverview(parsed),
        lint,
        verification,
      }),
    );
  });

  // Whether `gpm scan` has produced snapshots. A missing .gpm directory is the normal first state.
  app.get('/api/analysis', (c) => {
    const dir = resolve(options.repoRoot, '.gpm', 'snapshots');
    let snapshots = 0;
    try {
      snapshots = readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'latest.json').length;
    } catch {
      snapshots = 0;
    }
    return c.json(
      analysisStatus.parse({ state: snapshots > 0 ? 'available' : 'not-run', snapshots }),
    );
  });

  // Only markdown files that the roadmap itself links with `docs:` can be read, and only from inside
  // the repository root: this is not a general file server.
  app.get('/api/doc', (c) => {
    const requested = c.req.query('path') ?? '';
    let text: string;
    try {
      text = readFileSync(options.roadmapFile, 'utf8');
    } catch {
      return c.json({ error: `Cannot read ${options.roadmapFile}` }, 404);
    }
    const parsed = parseRoadmap(text);
    const linked = new Set([
      ...parsed.milestones.flatMap((m) => m.tasks.flatMap((t) => t.docs)),
      ...parsed.decisions.flatMap((d) => d.docs),
    ]);
    const root = resolve(options.repoRoot);
    const full = resolve(root, requested);
    if (!linked.has(requested) || !requested.endsWith('.md') || !full.startsWith(root + sep)) {
      return c.json({ error: 'Not a document linked from the roadmap' }, 404);
    }
    if (!existsSync(full) || !statSync(full).isFile()) {
      return c.json({ error: 'Document not found' }, 404);
    }
    if (statSync(full).size > MAX_DOC_BYTES) return c.json({ error: 'Document too large' }, 413);
    return c.json(docResponse.parse({ path: requested, content: readFileSync(full, 'utf8') }));
  });

  app.get('/api/events', (c) =>
    streamSSE(c, async (stream) => {
      const onChange = () => {
        void stream.writeSSE({ event: 'roadmap-changed', data: String(Date.now()) });
      };
      events.on('roadmap-changed', onChange);
      await stream.writeSSE({ event: 'hello', data: 'ok' });
      await new Promise<void>((done) => {
        const timer = setInterval(() => {
          void stream.writeSSE({ event: 'ping', data: '' });
        }, PING_MS);
        stream.onAbort(() => {
          clearInterval(timer);
          events.off('roadmap-changed', onChange);
          done();
        });
      });
    }),
  );

  // The explorer reads the last saved scan, like `gpm mcp` (ADR 0008): it never scans or writes.
  const exploreCtx = {
    root: options.scan?.root ?? options.repoRoot,
    out: options.scan?.out ?? options.repoRoot,
    today: options.today ?? (() => new Date().toISOString().slice(0, 10)),
  };
  app.get('/api/explore/entities', (c) => {
    const index = exploreIndexOf(exploreCtx);
    if ('error' in index) return c.json({ error: index.error }, 500);
    return c.json(exploreIndex.parse(index));
  });
  app.get('/api/explore/entity', (c) => {
    const detail = exploreDetailOf(exploreCtx, c.req.query('id') ?? '');
    if ('error' in detail) return c.json({ error: detail.error }, detail.status);
    return c.json(exploreDetail.parse(detail));
  });
  app.get('/api/explore/ego', (c) => {
    const dir = c.req.query('direction');
    const direction = dir === 'in' || dir === 'out' ? dir : 'both';
    const ego = exploreEgoOf(
      exploreCtx,
      c.req.query('id') ?? '',
      Number(c.req.query('depth') ?? 1),
      direction,
      egoView(c.req.query('group'), c.req.query('open'), c.req.query('hide')),
    );
    if ('error' in ego) return c.json({ error: ego.error }, ego.status);
    return c.json(exploreEgo.parse(ego));
  });

  app.get('/api/*', (c) => c.json({ error: 'Not found' }, 404));
  app.get('*', (c) => staticResponse(options.webDir, new URL(c.req.url).pathname));

  // Editors often save by replacing the file, so watch the directory and filter by name.
  const target = basename(options.roadmapFile);
  let debounce: NodeJS.Timeout | undefined;
  const changed = () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => events.emit('roadmap-changed'), DEBOUNCE_MS);
  };
  const watcher = watch(dirname(options.roadmapFile), { persistent: false }, (_event, name) => {
    if (name === null || name === target) changed();
  });
  // A new `gpm verify` run changes task states; `.gpm/` may not exist yet, which is fine.
  const resultsName = basename(VERIFICATION_PATH);
  let resultsWatcher: ReturnType<typeof watch> | undefined;
  try {
    resultsWatcher = watch(
      resolve(options.repoRoot, dirname(VERIFICATION_PATH)),
      { persistent: false },
      (_event, name) => {
        if (name === null || name === resultsName) changed();
      },
    );
  } catch {
    resultsWatcher = undefined;
  }

  const server = serve({ fetch: app.fetch, port: options.port, hostname: HOST });
  try {
    await new Promise<void>((ok, fail) => {
      server.once('listening', ok);
      server.once('error', fail);
    });
  } catch (error) {
    watcher.close();
    resultsWatcher?.close();
    throw error;
  }
  const address = server.address();
  boundPort = typeof address === 'object' && address !== null ? address.port : options.port;

  return {
    port: boundPort,
    url: `http://${HOST}:${boundPort}`,
    close: async () => {
      clearTimeout(debounce);
      watcher.close();
      resultsWatcher?.close();
      if ('closeAllConnections' in server) server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
    },
  };
}
