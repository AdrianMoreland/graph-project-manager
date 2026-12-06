import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { compareToBaseline, createBaseline, reviewSuppressions } from '@gpm/analysis';
import { baselineFile, type BaselineFile, type Finding, type Snapshot } from '@gpm/model';
import type { Io } from './io.js';
import { toSarif } from './sarif.js';
import { SUPPRESSIONS_FILE, readSuppressionsFile, todayOf } from './suppressions-file.js';
import { getVersion } from './version.js';
import {
  KNIP_OPTION,
  OUT_OPTION,
  analyzeRepository,
  performScan,
  readKnipFindings,
} from './scan.js';

export const BASELINE_FILE = 'gpm.baseline.json';

export type BaselineRead =
  | { kind: 'ok'; baseline: BaselineFile }
  | { kind: 'missing' }
  | { kind: 'invalid'; reason: string };

/** Reads and validates `gpm.baseline.json`. A damaged baseline is an error: guessing would hide new findings. */
export function readBaselineFile(root: string): BaselineRead {
  const path = join(root, BASELINE_FILE);
  if (!existsSync(path)) return { kind: 'missing' };
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return { kind: 'invalid', reason: `${BASELINE_FILE} is not valid JSON` };
  }
  const parsed = baselineFile.safeParse(json);
  if (!parsed.success) {
    return { kind: 'invalid', reason: `${BASELINE_FILE} does not match baseline schema version 1` };
  }
  return { kind: 'ok', baseline: parsed.data };
}

export function writeBaselineFile(root: string, baseline: BaselineFile): void {
  const path = join(root, BASELINE_FILE);
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(baselineFile.parse(baseline), null, 2)}\n`);
  renameSync(temp, path);
}

/** Analysis of a snapshot compared with the repository's baseline, or the reason it cannot be done. */
export function compareRepository(
  root: string,
  snapshot: Snapshot,
  extra: readonly Finding[] = [],
):
  | { findings: Finding[]; comparison: ReturnType<typeof compareToBaseline>; hasBaseline: boolean }
  | { error: string } {
  const analysis = analyzeRepository(root, snapshot, extra);
  if ('error' in analysis) return analysis;
  const read = readBaselineFile(root);
  if (read.kind === 'invalid')
    return { error: `${read.reason}. Fix it or run: gpm baseline update` };
  const baseline = read.kind === 'ok' ? read.baseline : undefined;
  return {
    findings: analysis.findings,
    comparison: compareToBaseline(analysis.findings, snapshot, baseline),
    hasBaseline: baseline !== undefined,
  };
}

/** A fresh scan that is complete enough to give a verdict, or the reason it is not. */
export async function scanForVerdict(
  root: string,
  out: string = root,
): Promise<{ snapshot: Snapshot } | { error: string }> {
  const scanned = await performScan(root, out);
  if ('error' in scanned) return scanned;
  const { snapshot } = scanned;
  if (snapshot.coverage.filesScanned === 0) return { error: 'no source files were found' };
  const unreadable = snapshot.limitations.filter((l) => l.stage === 'discover');
  if (unreadable.length > 0) {
    return {
      error: `${unreadable.length} file${unreadable.length === 1 ? '' : 's'} could not be read (${unreadable[0]?.file ?? 'unknown'}${unreadable.length > 1 ? ', ...' : ''})`,
    };
  }
  return { snapshot };
}

/** `gpm baseline update [path]`: scan now and accept the current findings and dependencies as the baseline. */
export async function baselineCommand(args: string[], io: Io): Promise<number> {
  const [action, ...rest] = args;
  if (action !== 'update') {
    io.err('Usage: gpm baseline update [path] [--knip file]\n');
    return 2;
  }
  let positionals: string[];
  let values;
  try {
    ({ positionals, values } = parseArgs({
      args: rest,
      allowPositionals: true,
      options: KNIP_OPTION,
    }));
  } catch (error) {
    io.err(`${error instanceof Error ? error.message : 'Bad arguments'}\n`);
    return 2;
  }
  const root = resolve(io.cwd(), positionals[0] ?? '.');
  const loaded = await scanForVerdict(root);
  if ('error' in loaded) {
    io.err(`Cannot update the baseline: ${loaded.error}\n`);
    return 2;
  }
  const knip = readKnipFindings(
    values.knip === undefined ? undefined : resolve(io.cwd(), values.knip),
    loaded.snapshot,
  );
  if ('error' in knip) {
    io.err(`Cannot update the baseline: ${knip.error}\n`);
    return 2;
  }
  const analysis = analyzeRepository(root, loaded.snapshot, knip.findings);
  if ('error' in analysis) {
    io.err(`${analysis.error}\n`);
    return 2;
  }
  const before = readBaselineFile(root);
  if (before.kind === 'invalid') io.out(`Replacing a damaged baseline: ${before.reason}.\n`);
  const previous = before.kind === 'ok' ? before.baseline : undefined;
  const next = createBaseline(analysis.findings, loaded.snapshot);
  writeBaselineFile(root, next);

  const accepted = compareToBaseline(analysis.findings, loaded.snapshot, previous);
  io.out(
    `Baseline written: ${BASELINE_FILE} (${next.findings.length} finding${next.findings.length === 1 ? '' : 's'}, ${next.dependencies.length} package dependencies).\n`,
  );
  if (previous) {
    io.out(
      `Newly accepted: ${accepted.new.length}. Dropped as resolved: ${accepted.resolved.length}.\n`,
    );
  }
  if (loaded.snapshot.revision.dirty) {
    io.out(
      'Note: the working tree has uncommitted changes; commit the baseline together with them.\n',
    );
  }
  return 0;
}

const RANK = { info: 0, warning: 1, error: 2 } as const;

/**
 * `gpm check [path] [--fail-on error|warning] [--json]`: scan, compare with the baseline, and gate.
 * Exit 0: no new finding at or above the threshold. 1: there is one. 2: the analysis is incomplete
 * or failed, so no verdict is given.
 */
export async function checkCommand(args: string[], io: Io): Promise<number> {
  let values;
  let positionals: string[];
  try {
    ({ values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        'fail-on': { type: 'string' },
        json: { type: 'boolean' },
        sarif: { type: 'string' },
        ...OUT_OPTION,
        ...KNIP_OPTION,
      },
    }));
  } catch (error) {
    io.err(
      `${error instanceof Error ? error.message : 'Bad arguments'}\nUsage: gpm check [path] [--fail-on error|warning] [--json] [--sarif file]\n`,
    );
    return 2;
  }
  const failOn = values['fail-on'] ?? 'error';
  if (failOn !== 'error' && failOn !== 'warning') {
    io.err(`--fail-on must be "error" or "warning", not "${failOn}"\n`);
    return 2;
  }
  const root = resolve(io.cwd(), positionals[0] ?? '.');
  const out = resolve(io.cwd(), values.out ?? root);

  const incomplete = (reason: string): number => {
    if (values.json)
      io.out(`${JSON.stringify({ status: 'incomplete', exitCode: 2, reason }, null, 2)}\n`);
    else io.err(`Analysis incomplete: ${reason}. No verdict.\n`);
    return 2;
  };

  const scanned = await scanForVerdict(root, out);
  if ('error' in scanned) return incomplete(scanned.error);
  const { snapshot } = scanned;
  const knip = readKnipFindings(
    values.knip === undefined ? undefined : resolve(io.cwd(), values.knip),
    snapshot,
  );
  if ('error' in knip) return incomplete(knip.error);
  const compared = compareRepository(root, snapshot, knip.findings);
  if ('error' in compared) return incomplete(compared.error);
  const { comparison, hasBaseline } = compared;
  const suppressionsRead = readSuppressionsFile(root);
  if (suppressionsRead.kind === 'invalid') return incomplete(suppressionsRead.reason);
  const review = reviewSuppressions(
    comparison,
    suppressionsRead.kind === 'ok' ? suppressionsRead.file : undefined,
    todayOf(io),
  );

  // The gate: new findings without an active suppression, and every finding whose suppression expired.
  const failing = review.gate.filter((f) => RANK[f.severity] >= RANK[failOn]);
  const exitCode = failing.length > 0 ? 1 : 0;

  if (values.sarif) {
    const sarifPath = resolve(io.cwd(), values.sarif);
    const sarif = toSarif({
      version: getVersion(),
      findings: [...comparison.new, ...comparison.existing],
      newFingerprints: hasBaseline ? new Set(comparison.new.map((f) => f.fingerprint)) : undefined,
      active: new Map(review.active.map((a) => [a.finding.fingerprint, a.suppression])),
      expired: new Map(review.expired.map((e) => [e.finding.fingerprint, e.suppression])),
    });
    mkdirSync(dirname(sarifPath), { recursive: true });
    writeFileSync(sarifPath, `${JSON.stringify(sarif, null, 2)}\n`);
    if (!values.json) io.out(`SARIF written: ${values.sarif}\n`);
  }

  if (values.json) {
    const brief = (f: Finding) => ({
      id: f.id,
      ruleId: f.ruleId,
      severity: f.severity,
      title: f.title,
      evidence: f.evidence.map((e) => ({ file: e.file, line: e.startLine })),
    });
    io.out(
      `${JSON.stringify(
        {
          status: exitCode === 0 ? 'ok' : 'failed',
          exitCode,
          failOn,
          baseline: hasBaseline,
          summary: {
            new: comparison.new.length,
            existing: comparison.existing.length,
            resolved: comparison.resolved.length,
          },
          new: comparison.new.map(brief),
          suppressions: {
            file: suppressionsRead.kind === 'ok',
            active: review.active.map((a) => ({
              ...brief(a.finding),
              reason: a.suppression.reason,
              expires: a.suppression.expires,
            })),
            expired: review.expired.map((e) => ({
              ...brief(e.finding),
              reason: e.suppression.reason,
              expired: e.suppression.expires,
            })),
            expiringSoon: review.expiringSoon,
            unused: review.unused,
          },
          resolved: comparison.resolved,
          addedDependencies: comparison.addedDependencies,
          removedDependencies: comparison.removedDependencies,
          unresolvedImports: snapshot.coverage.importsUnresolved,
        },
        null,
        2,
      )}\n`,
    );
    return exitCode;
  }

  const activeBy = new Map(review.active.map((a) => [a.finding.fingerprint, a.suppression]));
  const expiredBy = new Map(review.expired.map((e) => [e.finding.fingerprint, e.suppression]));
  const printFinding = (tag: string, f: Finding, note = '') => {
    io.out(`${tag} ${f.severity.toUpperCase().padEnd(8)}${f.ruleId}  ${f.title}${note}\n`);
    for (const ev of f.evidence.slice(0, 5))
      io.out(`       ${ev.file}:${ev.startLine}  ${ev.text ?? ''}\n`);
  };
  for (const f of comparison.new) {
    const active = activeBy.get(f.fingerprint);
    if (active)
      io.out(`SUPP ${f.ruleId}  ${f.title} (until ${active.expires}: ${active.reason})\n`);
    else if (!expiredBy.has(f.fingerprint)) printFinding('NEW ', f);
  }
  for (const e of review.expired)
    printFinding(
      'EXPD',
      e.finding,
      ` (suppression expired ${e.suppression.expires}: ${e.suppression.reason})`,
    );
  for (const r of comparison.resolved)
    io.out(`GONE ${r.severity.toUpperCase().padEnd(8)}${r.ruleId}  ${r.title}\n`);
  for (const d of comparison.addedDependencies)
    io.out(`DEP+ ${d.replaceAll('pkg:', '').replace('>', ' -> ')}\n`);
  for (const d of comparison.removedDependencies)
    io.out(`DEP- ${d.replaceAll('pkg:', '').replace('>', ' -> ')}\n`);
  if (!hasBaseline)
    io.out(
      "No baseline file: every finding counts as new. Accept today's state with: gpm baseline update\n",
    );
  if (comparison.resolved.length > 0)
    io.out('Some baseline findings are fixed; run gpm baseline update to drop them.\n');
  for (const s of review.expiringSoon)
    io.out(
      `Expires soon: ${s.ruleId} ${s.fingerprint} on ${s.expires}; renew with gpm suppress or fix it.\n`,
    );
  for (const s of review.unused)
    io.out(
      `Unused suppression: ${s.ruleId} ${s.fingerprint} matches no current finding; remove it from ${SUPPRESSIONS_FILE}.\n`,
    );
  io.out(
    `${comparison.new.length} new, ${comparison.existing.length} existing, ${comparison.resolved.length} resolved. ` +
      (review.active.length > 0 ? `${review.active.length} suppressed. ` : '') +
      `${exitCode === 0 ? 'OK' : `FAIL: ${failing.length} new finding${failing.length === 1 ? '' : 's'} at ${failOn} or above`}\n`,
  );
  if (snapshot.coverage.importsUnresolved > 0) {
    io.out(
      `Note: ${snapshot.coverage.importsUnresolved} imports could not be resolved and are not checked.\n`,
    );
  }
  return exitCode;
}
