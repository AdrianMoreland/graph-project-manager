import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { suppressionsFile, type SuppressionsFile } from '@gpm/model';
import type { Io } from './io.js';

export const SUPPRESSIONS_FILE = 'gpm.suppressions.json';

export type SuppressionsRead =
  | { kind: 'ok'; file: SuppressionsFile }
  | { kind: 'missing' }
  | { kind: 'invalid'; reason: string };

/** Today as `YYYY-MM-DD` in UTC; tests pass their own day through `io.today`. */
export function todayOf(io: Io): string {
  return io.today?.() ?? new Date().toISOString().slice(0, 10);
}

export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Reads `gpm.suppressions.json`. A damaged file is an error: guessing could hide or unhide findings. */
export function readSuppressionsFile(root: string): SuppressionsRead {
  const path = join(root, SUPPRESSIONS_FILE);
  if (!existsSync(path)) return { kind: 'missing' };
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return { kind: 'invalid', reason: `${SUPPRESSIONS_FILE} is not valid JSON` };
  }
  const parsed = suppressionsFile.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue ? issue.path.join('.') : '';
    return {
      kind: 'invalid',
      reason: `${SUPPRESSIONS_FILE} is invalid${where ? ` at ${where}` : ''}: ${issue?.message ?? 'unknown problem'}`,
    };
  }
  return { kind: 'ok', file: parsed.data };
}

/** Sorted by rule, then fingerprint, so the file diffs cleanly. */
export function writeSuppressionsFile(root: string, file: SuppressionsFile): void {
  const sorted: SuppressionsFile = {
    schemaVersion: 1,
    suppressions: [...file.suppressions].sort(
      (a, b) => a.ruleId.localeCompare(b.ruleId) || a.fingerprint.localeCompare(b.fingerprint),
    ),
  };
  const path = join(root, SUPPRESSIONS_FILE);
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(suppressionsFile.parse(sorted), null, 2)}\n`);
  renameSync(temp, path);
}
