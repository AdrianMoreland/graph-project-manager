import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { analyzeSnapshot, type Analysis } from '@gpm/analysis';
import { createSnapshot, extract, readSnapshot, writeSnapshot } from '@gpm/extractor-ts';
import {
  gpmConfig,
  validateBoundaries,
  type Boundaries,
  type Finding,
  type Snapshot,
} from '@gpm/model';
import { readRevision } from './git.js';
import type { Io } from './io.js';
import { getVersion } from './version.js';

export const SNAPSHOT_DIR = '.gpm/snapshots';
export const LATEST = `${SNAPSHOT_DIR}/latest.json`;

type ConfigRead =
  { ok: true; exclude: string[]; boundaries?: Boundaries } | { ok: false; reason: string };

/** Reads `gpm.config.json` if there is one. A broken config is an error, never silently ignored. */
export function readConfig(root: string): ConfigRead {
  const path = join(root, 'gpm.config.json');
  if (!existsSync(path)) return { ok: true, exclude: [] };
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return { ok: false, reason: `${path} is not valid JSON` };
  }
  const parsed = gpmConfig.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ok: false,
      reason: `${path}: ${issue?.path.join('.') || 'config'} ${issue?.message ?? 'is invalid'}`,
    };
  }
  const problems = parsed.data.boundaries ? validateBoundaries(parsed.data.boundaries) : [];
  if (problems.length > 0) return { ok: false, reason: `${path}: ${problems.join('; ')}` };
  return {
    ok: true,
    exclude: parsed.data.exclude,
    ...(parsed.data.boundaries ? { boundaries: parsed.data.boundaries } : {}),
  };
}

/** Findings of every detector, with the repository's own configuration applied. */
export function analyzeRepository(root: string, snapshot: Snapshot): Analysis | { error: string } {
  const config = readConfig(root);
  if (!config.ok) return { error: config.reason };
  return analyzeSnapshot(snapshot, config.boundaries);
}

/** Loads the latest snapshot of a repository, or explains why it cannot. */
export function loadLatest(root: string): { snapshot: Snapshot } | { error: string } {
  const read = readSnapshot(join(root, LATEST));
  if (read.kind === 'ok') return { snapshot: read.snapshot };
  return {
    error:
      read.kind === 'missing'
        ? `No snapshot found at ${LATEST}. Run: gpm scan`
        : `${read.reason}. Run gpm scan again.`,
  };
}

export function summarise(findings: Finding[]): string {
  const errors = findings.filter((f) => f.severity === 'error').length;
  const warnings = findings.filter((f) => f.severity === 'warning').length;
  return `${errors} error${errors === 1 ? '' : 's'}, ${warnings} warning${warnings === 1 ? '' : 's'}`;
}

/** Reads the repository and writes `latest.json` plus a snapshot named after the commit. */
export async function performScan(
  root: string,
): Promise<{ snapshot: Snapshot; started: number } | { error: string }> {
  if (!existsSync(root)) return { error: `Cannot find ${root}` };
  const config = readConfig(root);
  if (!config.ok) return { error: config.reason };

  const started = Date.now();
  const extraction = await extract({ root, exclude: config.exclude });
  const revision = await readRevision(root);
  const snapshot = createSnapshot(extraction, {
    commit: revision.commit,
    dirty: revision.dirty,
    createdAt: new Date().toISOString(),
    toolVersion: getVersion(),
  });
  const short = revision.commit.slice(0, 7);
  const named = `${SNAPSHOT_DIR}/${short}${revision.dirty ? '-dirty' : ''}.json`;
  writeSnapshot(join(root, LATEST), snapshot);
  writeSnapshot(join(root, named), snapshot);
  return { snapshot, started };
}

/** `gpm scan [path]`: read the repository once and write the snapshot. Exit 0 on success, 2 on bad input. */
export async function scanCommand(args: string[], io: Io): Promise<number> {
  let positionals: string[];
  try {
    ({ positionals } = parseArgs({ args, allowPositionals: true, options: {} }));
  } catch (error) {
    io.err(`${error instanceof Error ? error.message : 'Bad arguments'}\nUsage: gpm scan [path]\n`);
    return 2;
  }
  if (positionals.length > 1) {
    io.err('Usage: gpm scan [path]\n');
    return 2;
  }
  const root = resolve(io.cwd(), positionals[0] ?? '.');
  const scanned = await performScan(root);
  if ('error' in scanned) {
    io.err(`${scanned.error}\n`);
    return 2;
  }
  const { snapshot, started } = scanned;
  const analysis = analyzeRepository(root, snapshot);
  if ('error' in analysis) {
    io.err(`${analysis.error}\n`);
    return 2;
  }
  const findings = analysis.findings;
  const c = snapshot.coverage;
  const rel = (p: string) => relative(io.cwd(), join(root, p)).split('\\').join('/') || p;
  io.out(
    `Scanned ${c.filesScanned} files in ${snapshot.entities.filter((e) => e.type === 'package').length} packages in ${Date.now() - started} ms.\n` +
      `Imports: ${c.importsResolved} resolved, ${c.importsUnresolved} not resolved. Findings: ${summarise(findings)}.\n` +
      `Snapshot: ${rel(LATEST)}\n`,
  );
  return 0;
}

/** `gpm findings`: list the findings of the latest snapshot. Exit 0 whatever they are; `gpm check` is the gate. */
export function findingsCommand(args: string[], io: Io): number {
  let positionals: string[];
  try {
    ({ positionals } = parseArgs({ args, allowPositionals: true, options: {} }));
  } catch (error) {
    io.err(`${error instanceof Error ? error.message : 'Bad arguments'}\n`);
    return 2;
  }
  const root = resolve(io.cwd(), positionals[0] ?? '.');
  const loaded = loadLatest(root);
  if ('error' in loaded) {
    io.err(`${loaded.error}\n`);
    return 2;
  }
  const analysis = analyzeRepository(root, loaded.snapshot);
  if ('error' in analysis) {
    io.err(`${analysis.error}\n`);
    return 2;
  }
  const findings = analysis.findings;
  for (const f of findings) {
    io.out(`${f.severity.toUpperCase().padEnd(8)}${f.ruleId}  ${f.title}\n`);
    for (const ev of f.evidence) io.out(`        ${ev.file}:${ev.startLine}  ${ev.text ?? ''}\n`);
  }
  io.out(`${summarise(findings)}\n`);
  return 0;
}
