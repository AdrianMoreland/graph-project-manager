import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  VERIFICATION_PATH,
  deriveVerification,
  lintRoadmap,
  parseRoadmap,
  readRepoState,
  readVerification,
} from '@gpm/roadmap';
import type { Io } from './io.js';
import { startServer } from './server/server.js';
import { baselineCommand, checkCommand } from './baseline.js';
import { diffCommand } from './diff.js';
import { hookCommand } from './hook.js';
import { prCommentCommand } from './pr-comment.js';
import { reportCommand } from './report-command.js';
import { findingsCommand, scanCommand } from './scan.js';
import { suppressCommand } from './suppress.js';
import { verifyCommand } from './verify.js';
import { getVersion } from './version.js';

export type { Io } from './io.js';

const USAGE = `Usage: gpm <command>

Commands:
  scan [path] [--out dir]                                        read the repository into .gpm/snapshots/latest.json
  report [path] [--out dir] [--knip file]                        write the static report to .gpm/report/index.html
  findings [path] [--knip file]                                  list the findings of the latest snapshot
  check [path] [--fail-on error|warning] [--json] [--sarif file] scan and fail on new or expired-suppression findings
  diff [path] [--base-snapshot file] [--json]                    what changed against the baseline or a saved snapshot
  pr-comment [path] [--base-snapshot file] [--knip file]                     markdown impact summary on stdout (never posts)
  baseline update [path] [--knip file]                           accept today's findings as the baseline (gpm.baseline.json)
  suppress <finding> --reason text [--expires date] [--by name]  accept one finding on purpose until a date (gpm.suppressions.json)
  hook install|uninstall [path]                                  regenerate the report after every commit
  roadmap lint [file]                                            check roadmap.md (default: ./roadmap.md)
  verify <task-id...|--done|--all> [--roadmap file]              run the tasks' verify checks, record results in .gpm/verification.json
  serve [--roadmap file] [--port n] [--web dir] [--out dir]       local roadmap viewer and explorer on 127.0.0.1 (default port 4747)
  mcp [path] [--out dir] [--knip file]                           read-only MCP server over stdio for agents (latest snapshot)
  --version, --help
`;

const DEFAULT_PORT = 4747;
/** apps/web/dist relative to this file (packages/cli/src or packages/cli/dist). */
const DEFAULT_WEB_DIR = fileURLToPath(new URL('../../../apps/web/dist', import.meta.url));

/** Runs the CLI and returns the process exit code. */
export async function main(argv: readonly string[], io: Io): Promise<number> {
  const [command, ...rest] = argv;
  switch (command) {
    case '--version':
    case '-v':
      io.out(`${getVersion()}\n`);
      return 0;
    case undefined:
    case '--help':
    case '-h':
      io.out(USAGE);
      return 0;
    case 'roadmap':
      return rest[0] === 'lint'
        ? roadmapLint(rest.slice(1), io)
        : usageError(io, `Unknown roadmap command: ${rest[0] ?? ''}`);
    case 'scan':
      return scanCommand(rest, io);
    case 'findings':
      return findingsCommand(rest, io);
    case 'report':
      return reportCommand(rest, io);
    case 'check':
      return checkCommand(rest, io);
    case 'diff':
      return diffCommand(rest, io);
    case 'pr-comment':
      return prCommentCommand(rest, io);
    case 'baseline':
      return baselineCommand(rest, io);
    case 'hook':
      return hookCommand(rest, io);
    case 'suppress':
      return suppressCommand(rest, io);
    case 'verify':
      return verifyCommand(rest, io);
    case 'serve':
      return serveCommand(rest, io);
    case 'mcp':
      // Loaded on demand: the protocol SDK is only needed by this command.
      return (await import('./mcp/server.js')).mcpCommand(rest, io);
    default:
      return usageError(io, `Unknown command: ${command}`);
  }
}

function usageError(io: Io, message: string): number {
  io.err(`${message}\n${USAGE}`);
  return 2;
}

function display(io: Io, path: string): string {
  return relative(io.cwd(), path).split('\\').join('/') || path;
}

/** Exit codes: 0 clean (warnings allowed), 1 errors found, 2 file unreadable or bad usage. */
async function roadmapLint(args: string[], io: Io): Promise<number> {
  if (args.length > 1) return usageError(io, 'Usage: gpm roadmap lint [file]');
  const file = resolve(io.cwd(), args[0] ?? 'roadmap.md');
  let text: string;
  try {
    text = io.readFile(file);
  } catch {
    io.err(`Cannot read ${file}\n`);
    return 2;
  }
  const root = dirname(file);
  const parsed = parseRoadmap(text);
  // Results from `gpm verify`, when present, add warnings for ticked tasks that failed or went stale.
  const outcome = readVerification(resolve(root, VERIFICATION_PATH));
  const verification =
    outcome.kind === 'ok'
      ? deriveVerification(
          parsed.milestones.flatMap((m) => m.tasks),
          outcome,
          await readRepoState(root),
        )
      : undefined;
  const issues = lintRoadmap(parsed, {
    fileExists: (p) => io.fileExists(resolve(root, p)),
    ...(verification
      ? { verification: new Map(verification.tasks.map((t) => [t.taskId, t.state])) }
      : {}),
  });
  for (const i of issues) {
    io.out(`${display(io, file)}:${i.line}: ${i.severity} ${i.code}: ${i.message}\n`);
  }
  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.length - errors;
  io.out(
    `${errors} error${errors === 1 ? '' : 's'}, ${warnings} warning${warnings === 1 ? '' : 's'}\n`,
  );
  return errors > 0 ? 1 : 0;
}

async function serveCommand(args: string[], io: Io): Promise<number> {
  let values;
  try {
    ({ values } = parseArgs({
      args,
      options: {
        roadmap: { type: 'string' },
        port: { type: 'string' },
        web: { type: 'string' },
        out: { type: 'string' },
      },
      allowPositionals: false,
    }));
  } catch (error) {
    return usageError(io, error instanceof Error ? error.message : 'Bad arguments');
  }

  const port = values.port === undefined ? DEFAULT_PORT : Number(values.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    return usageError(io, `Invalid port: ${values.port}`);
  }
  const roadmapFile = resolve(io.cwd(), values.roadmap ?? 'roadmap.md');
  if (!io.fileExists(roadmapFile)) {
    io.err(`Cannot find ${roadmapFile}\n`);
    return 2;
  }

  let handle;
  try {
    handle = await startServer({
      roadmapFile,
      repoRoot: dirname(roadmapFile),
      webDir: values.web ? resolve(io.cwd(), values.web) : DEFAULT_WEB_DIR,
      port,
      scan: { root: io.cwd(), out: values.out ? resolve(io.cwd(), values.out) : io.cwd() },
    });
  } catch (error) {
    io.err(`Cannot start server: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
  io.out(`gpm serve: ${handle.url}  (roadmap: ${display(io, roadmapFile)}, Ctrl+C to stop)\n`);
  await io.waitForExit();
  await handle.close();
  return 0;
}
