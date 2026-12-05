import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { analyzeSnapshot, ingestKnip, type Analysis } from '@gpm/analysis';
import {
  createSnapshot,
  contractsExtractor,
  extract,
  nestExtractor,
  prismaExtractor,
  prismaUsageExtractor,
  readSnapshot,
  withExtractors,
  writeSnapshot,
} from '@gpm/extractor-ts';
import {
  gpmConfig,
  knipReport,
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

/** `--out dir`: where `.gpm/` is written, so a repository can be analysed without being touched. */
export const OUT_OPTION = { out: { type: 'string' } } as const;

/** `--knip file`: a `knip --reporter json` result to add as `dead-code/*` findings. */
export const KNIP_OPTION = { knip: { type: 'string' } } as const;

/** Dead-code findings from a saved knip report, or the reason it cannot be used. */
export function readKnipFindings(
  path: string | undefined,
  snapshot: Snapshot,
): { findings: Finding[] } | { error: string } {
  if (path === undefined) return { findings: [] };
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return {
      error: `Cannot read knip report ${path} (expected the output of: knip --reporter json)`,
    };
  }
  const parsed = knipReport.safeParse(json);
  if (!parsed.success) return { error: `${path} is not a knip JSON report` };
  return { findings: ingestKnip(parsed.data, snapshot).findings };
}

type ConfigRead =
  | {
      ok: true;
      exclude: string[];
      boundaries?: Boundaries;
      contractModels: Record<string, string>;
      dtoFactories: string[];
    }
  | { ok: false; reason: string };

/** Reads `gpm.config.json` if there is one. A broken config is an error, never silently ignored. */
export function readConfig(root: string): ConfigRead {
  const path = join(root, 'gpm.config.json');
  if (!existsSync(path)) return { ok: true, exclude: [], contractModels: {}, dtoFactories: [] };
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
    contractModels: parsed.data.contracts?.models ?? {},
    dtoFactories: parsed.data.contracts?.factories ?? [],
    ...(parsed.data.boundaries ? { boundaries: parsed.data.boundaries } : {}),
  };
}

/** Findings of every detector, with the repository's own configuration applied. */
export function analyzeRepository(
  root: string,
  snapshot: Snapshot,
  extra: readonly Finding[] = [],
): Analysis | { error: string } {
  const config = readConfig(root);
  if (!config.ok) return { error: config.reason };
  const analysis = analyzeSnapshot(snapshot, config.boundaries);
  return { ...analysis, findings: mergeFindings(analysis.findings, extra) };
}

/** Detector findings plus imported ones, in the order the detectors use. */
export function mergeFindings(own: readonly Finding[], extra: readonly Finding[]): Finding[] {
  return [...own, ...extra].sort(
    (a, b) => a.ruleId.localeCompare(b.ruleId) || a.id.localeCompare(b.id),
  );
}

/** Loads the latest snapshot of a repository, or explains why it cannot. */
export function loadLatest(out: string): { snapshot: Snapshot } | { error: string } {
  const read = readSnapshot(join(out, LATEST));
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
  out: string = root,
): Promise<{ snapshot: Snapshot; started: number } | { error: string }> {
  if (!existsSync(root)) return { error: `Cannot find ${root}` };
  const config = readConfig(root);
  if (!config.ok) return { error: config.reason };

  const started = Date.now();
  const base = await extract({ root, exclude: config.exclude });
  const extraction = await withExtractors(
    base,
    [prismaExtractor, nestExtractor, prismaUsageExtractor, contractsExtractor],
    {
      root,
      exclude: config.exclude,
      contractModels: config.contractModels,
      dtoFactories: config.dtoFactories,
    },
  );
  const revision = await readRevision(root);
  const snapshot = createSnapshot(extraction, {
    commit: revision.commit,
    dirty: revision.dirty,
    createdAt: new Date().toISOString(),
    toolVersion: getVersion(),
  });
  const short = revision.commit.slice(0, 7);
  const named = `${SNAPSHOT_DIR}/${short}${revision.dirty ? '-dirty' : ''}.json`;
  writeSnapshot(join(out, LATEST), snapshot);
  writeSnapshot(join(out, named), snapshot);
  return { snapshot, started };
}

/** `gpm scan [path]`: read the repository once and write the snapshot. Exit 0 on success, 2 on bad input. */
export async function scanCommand(args: string[], io: Io): Promise<number> {
  let positionals: string[];
  let values;
  try {
    ({ positionals, values } = parseArgs({ args, allowPositionals: true, options: OUT_OPTION }));
  } catch (error) {
    io.err(
      `${error instanceof Error ? error.message : 'Bad arguments'}\nUsage: gpm scan [path] [--out dir]\n`,
    );
    return 2;
  }
  if (positionals.length > 1) {
    io.err('Usage: gpm scan [path] [--out dir]\n');
    return 2;
  }
  const root = resolve(io.cwd(), positionals[0] ?? '.');
  const out = resolve(io.cwd(), values.out ?? root);
  const scanned = await performScan(root, out);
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
  const rel = (p: string) => relative(io.cwd(), join(out, p)).split('\\').join('/') || p;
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
  let values;
  try {
    ({ positionals, values } = parseArgs({
      args,
      allowPositionals: true,
      options: { ...OUT_OPTION, ...KNIP_OPTION },
    }));
  } catch (error) {
    io.err(`${error instanceof Error ? error.message : 'Bad arguments'}\n`);
    return 2;
  }
  const root = resolve(io.cwd(), positionals[0] ?? '.');
  const loaded = loadLatest(resolve(io.cwd(), values.out ?? root));
  if ('error' in loaded) {
    io.err(`${loaded.error}\n`);
    return 2;
  }
  const knip = readKnipFindings(
    values.knip === undefined ? undefined : resolve(io.cwd(), values.knip),
    loaded.snapshot,
  );
  if ('error' in knip) {
    io.err(`${knip.error}\n`);
    return 2;
  }
  const analysis = analyzeRepository(root, loaded.snapshot, knip.findings);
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
