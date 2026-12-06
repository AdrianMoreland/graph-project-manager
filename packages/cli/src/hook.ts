import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { hooksDir } from './git.js';
import type { Io } from './io.js';

const BEGIN = '# >>> gpm post-commit (managed block, remove with: gpm hook uninstall)';
const END = '# <<< gpm';

const posix = (p: string) => p.split('\\').join('/');

/** The block we own inside the hook file. It never fails or slows a commit: it runs in the background. */
export function hookBlock(nodePath: string, cliPath: string): string {
  const run = `"${posix(nodePath)}" "${posix(cliPath)}"`;
  return `${BEGIN}\n( ${run} scan . && ${run} report . ) >/dev/null 2>&1 &\n${END}\n`;
}

/**
 * Inserts or replaces our block, leaving every other line of an existing hook untouched. The block goes
 * before a final top-level `exit`, so a hook ending in `exit 0` still runs it.
 */
export function withBlock(existing: string | undefined, block: string): string {
  if (existing === undefined || existing.trim() === '') return `#!/bin/sh\n${block}`;
  const cleaned = withoutBlock(existing);
  if (cleaned.trim() === '') return `#!/bin/sh\n${block}`;
  const base = cleaned.endsWith('\n') ? cleaned : `${cleaned}\n`;
  // A hook that ends with a top-level `exit` would never reach a block appended after it.
  const lines = base.slice(0, -1).split('\n');
  let last = lines.length - 1;
  while (last > 0 && lines[last]!.trim() === '') last--;
  if (/^exit(\s|$)/.test(lines[last]!)) {
    const head = lines.slice(0, last).join('\n');
    return `${head}\n${block}${lines.slice(last).join('\n')}\n`;
  }
  return `${base}${block}`;
}

/** Removes our block. Returns an empty string when nothing but a shebang would remain. */
export function withoutBlock(existing: string): string {
  const start = existing.indexOf(BEGIN);
  if (start < 0) return existing;
  const endMarker = existing.indexOf(END, start);
  const end = endMarker < 0 ? existing.length : endMarker + END.length;
  const rest = `${existing.slice(0, start)}${existing.slice(end).replace(/^\n/, '')}`;
  return rest.replace(/^#!\/bin\/sh\s*$/m, '').trim() === '' ? '' : rest;
}

/** `gpm hook install|uninstall [path]`: keep the report current after every commit. */
export async function hookCommand(args: string[], io: Io): Promise<number> {
  const [action, ...rest] = args;
  if (action !== 'install' && action !== 'uninstall') {
    io.err('Usage: gpm hook install|uninstall [path]\n');
    return 2;
  }
  let positionals: string[];
  try {
    ({ positionals } = parseArgs({ args: rest, allowPositionals: true, options: {} }));
  } catch (error) {
    io.err(`${error instanceof Error ? error.message : 'Bad arguments'}\n`);
    return 2;
  }
  const root = resolve(io.cwd(), positionals[0] ?? '.');
  const dir = await hooksDir(root);
  if (!dir) {
    io.err(`${root} is not a git repository.\n`);
    return 2;
  }
  const hooks = resolve(root, dir);
  const file = join(hooks, 'post-commit');
  const existing = existsSync(file) ? readFileSync(file, 'utf8') : undefined;

  if (action === 'uninstall') {
    if (existing === undefined || !existing.includes(BEGIN)) {
      io.out('No gpm hook is installed.\n');
      return 0;
    }
    const remaining = withoutBlock(existing);
    if (remaining === '') rmSync(file);
    else writeFileSync(file, remaining);
    io.out(`Removed the gpm block from ${posix(file)}.\n`);
    return 0;
  }

  const cli = io.cliPath ?? process.argv[1];
  if (!cli) {
    io.err('Cannot tell where gpm is installed.\n');
    return 2;
  }
  mkdirSync(hooks, { recursive: true });
  writeFileSync(file, withBlock(existing, hookBlock(process.execPath, resolve(cli))));
  chmodSync(file, 0o755);
  io.out(
    `Installed ${posix(file)}: after each commit gpm rescans and regenerates .gpm/report/index.html.\n`,
  );
  return 0;
}
