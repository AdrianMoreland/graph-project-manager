import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  checkKey,
  verificationFile,
  type CheckResult,
  type VerificationFile,
  type VerifySpec,
} from '@gpm/model';
import type { CheckOutcome } from './run-check.js';
import type { RepoState } from './repo-state.js';

/** Where results live, relative to the repository root. Untracked: results are local evidence. */
export const VERIFICATION_PATH = '.gpm/verification.json';

export type ReadOutcome =
  | { kind: 'ok'; file: VerificationFile }
  | { kind: 'missing' }
  | { kind: 'invalid'; reason: string };

/** Reads and validates the results file. A missing file is normal; a bad one is reported, never guessed at. */
export function readVerification(path: string): ReadOutcome {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { kind: 'missing' };
    return { kind: 'invalid', reason: `cannot read ${path}` };
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { kind: 'invalid', reason: `${path} is not valid JSON` };
  }
  const parsed = verificationFile.safeParse(json);
  if (!parsed.success) {
    return {
      kind: 'invalid',
      reason: `${path} does not match the results format (schema version 1)`,
    };
  }
  return { kind: 'ok', file: parsed.data };
}

/** Builds the stored record for one finished check. */
export function buildResult(input: {
  taskId: string;
  spec: VerifySpec;
  outcome: CheckOutcome;
  state: RepoState;
  at: Date;
}): CheckResult {
  return {
    taskId: input.taskId,
    check: input.spec,
    status: input.outcome.status,
    exitCode: input.outcome.exitCode,
    timedOut: input.outcome.timedOut,
    durationMs: Math.round(input.outcome.durationMs),
    outputTail: input.outcome.outputTail,
    head: input.state.head,
    treeFingerprint: input.state.treeFingerprint,
    at: input.at.toISOString(),
  };
}

const idParts = (id: string) => id.match(/\d+/g)?.map(Number) ?? [];

function compareResults(a: CheckResult, b: CheckResult): number {
  const pa = idParts(a.taskId);
  const pb = idParts(b.taskId);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return checkKey(a.check).localeCompare(checkKey(b.check));
}

/** Newest result wins per (task, check); output is sorted so the file diffs cleanly. */
export function mergeResults(
  existing: VerificationFile | undefined,
  fresh: readonly CheckResult[],
): VerificationFile {
  const byKey = new Map<string, CheckResult>();
  for (const r of existing?.results ?? []) byKey.set(`${r.taskId}\0${checkKey(r.check)}`, r);
  for (const r of fresh) byKey.set(`${r.taskId}\0${checkKey(r.check)}`, r);
  return { schemaVersion: 1, results: [...byKey.values()].sort(compareResults) };
}

/** Writes via a temporary file and a rename so a crash never leaves half a results file. */
export function writeVerification(path: string, file: VerificationFile): void {
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(verificationFile.parse(file), null, 2)}\n`);
  renameSync(temp, path);
}
