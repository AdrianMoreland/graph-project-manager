import { EventEmitter } from 'node:events';
import { existsSync, readFileSync, watch } from 'node:fs';
import { basename, dirname, relative, resolve } from 'node:path';
import { serve } from '@hono/node-server';
import { roadmapResponse } from '@gpm/model';
import { lintRoadmap, parseRoadmap } from '@gpm/roadmap';
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { staticResponse } from './static.js';

export interface ServerOptions {
  roadmapFile: string;
  /** Directory that `docs:` links in the roadmap are relative to. */
  repoRoot: string;
  /** Built web app. May not exist yet. */
  webDir: string;
  /** 0 picks a free port. */
  port: number;
}

export interface ServerHandle {
  port: number;
  url: string;
  close(): Promise<void>;
}

const HOST = '127.0.0.1';
const PING_MS = 25_000;
const DEBOUNCE_MS = 100;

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

  app.get('/api/roadmap', (c) => {
    let text: string;
    try {
      text = readFileSync(options.roadmapFile, 'utf8');
    } catch {
      return c.json({ error: `Cannot read ${options.roadmapFile}` }, 404);
    }
    const parsed = parseRoadmap(text);
    const lint = lintRoadmap(parsed, {
      fileExists: (p) => existsSync(resolve(options.repoRoot, p)),
    });
    const file = relative(options.repoRoot, options.roadmapFile).split('\\').join('/');
    return c.json(roadmapResponse.parse({ file, roadmap: parsed, lint }));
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

  app.get('/api/*', (c) => c.json({ error: 'Not found' }, 404));
  app.get('*', (c) => staticResponse(options.webDir, new URL(c.req.url).pathname));

  // Editors often save by replacing the file, so watch the directory and filter by name.
  const target = basename(options.roadmapFile);
  let debounce: NodeJS.Timeout | undefined;
  const watcher = watch(dirname(options.roadmapFile), { persistent: false }, (_event, name) => {
    if (name !== null && name !== target) return;
    clearTimeout(debounce);
    debounce = setTimeout(() => events.emit('roadmap-changed'), DEBOUNCE_MS);
  });

  const server = serve({ fetch: app.fetch, port: options.port, hostname: HOST });
  try {
    await new Promise<void>((ok, fail) => {
      server.once('listening', ok);
      server.once('error', fail);
    });
  } catch (error) {
    watcher.close();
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
      if ('closeAllConnections' in server) server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
    },
  };
}
