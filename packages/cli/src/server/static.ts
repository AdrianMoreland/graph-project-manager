import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

function file(path: string): Response {
  const type = TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream';
  return new Response(new Uint8Array(readFileSync(path)), {
    headers: { ...HEADERS, 'Content-Type': type },
  });
}

/**
 * Serves the built web app from `webDir`. Unknown paths without a file extension fall back to
 * index.html (client-side routing). Paths that escape `webDir` are rejected.
 */
export function staticResponse(webDir: string, urlPath: string): Response {
  const index = join(webDir, 'index.html');
  if (!existsSync(index)) {
    return new Response('The web UI is not built yet. Run: pnpm --filter @gpm/web build\n', {
      status: 503,
      headers: { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return new Response('Bad request', { status: 400 });
  }
  if (decoded.includes('\0') || decoded.includes('\\')) {
    return new Response('Bad request', { status: 400 });
  }

  const root = resolve(webDir);
  const target = resolve(root, `.${decoded}`);
  if (target !== root && !target.startsWith(root + sep)) {
    return new Response('Forbidden', { status: 403 });
  }

  if (existsSync(target) && statSync(target).isFile()) return file(target);
  // No real extension (an extension starts with a letter, so task IDs like M1.1 are routes).
  if (!/\.[A-Za-z][A-Za-z0-9]*$/.test(decoded)) return file(index);
  return new Response('Not found', { status: 404, headers: HEADERS });
}
