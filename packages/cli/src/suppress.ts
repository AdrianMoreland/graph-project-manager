import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { MAX_SUPPRESSION_DAYS, daysBetween, isoDate, type Suppression } from '@gpm/model';
import type { Io } from './io.js';
import { KNIP_OPTION, analyzeRepository, readKnipFindings } from './scan.js';
import { scanForVerdict } from './baseline.js';
import {
  SUPPRESSIONS_FILE,
  addDays,
  readSuppressionsFile,
  todayOf,
  writeSuppressionsFile,
} from './suppressions-file.js';

const DEFAULT_DAYS = 90;

function gitUserName(cwd: string): Promise<string | undefined> {
  return new Promise((done) => {
    execFile(
      'git',
      ['config', 'user.name'],
      { cwd, encoding: 'utf8', windowsHide: true },
      (e, out) => done(e ? undefined : out.trim() || undefined),
    );
  });
}

const USAGE =
  'Usage: gpm suppress <finding-id|fingerprint> --reason <text> [--expires YYYY-MM-DD] [--by name] [--path dir] [--knip file]\n';

/**
 * `gpm suppress`: accept one current finding on purpose, with a reason and an expiry (default 90
 * days, at most 365). Running it again for the same finding renews the entry in place.
 * Exit 0 written, 2 bad usage, unknown finding or no verdict.
 */
export async function suppressCommand(args: string[], io: Io): Promise<number> {
  let values;
  let positionals: string[];
  try {
    ({ values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        reason: { type: 'string' },
        expires: { type: 'string' },
        by: { type: 'string' },
        path: { type: 'string' },
        ...KNIP_OPTION,
      },
    }));
  } catch (error) {
    io.err(`${error instanceof Error ? error.message : 'Bad arguments'}\n${USAGE}`);
    return 2;
  }
  const target = positionals[0];
  const reason = values.reason?.trim();
  if (positionals.length !== 1 || !target || !reason) {
    io.err(`Name one finding and give a --reason.\n${USAGE}`);
    return 2;
  }
  const today = todayOf(io);
  const expires = values.expires ?? addDays(today, DEFAULT_DAYS);
  if (!isoDate.safeParse(expires).success || daysBetween(today, expires) <= 0) {
    io.err(`--expires must be a future date as YYYY-MM-DD, not "${expires}"\n`);
    return 2;
  }
  if (daysBetween(today, expires) > MAX_SUPPRESSION_DAYS) {
    io.err(
      `--expires may be at most ${MAX_SUPPRESSION_DAYS} days from today (${addDays(today, MAX_SUPPRESSION_DAYS)})\n`,
    );
    return 2;
  }

  const root = resolve(io.cwd(), values.path ?? '.');
  const existing = readSuppressionsFile(root);
  if (existing.kind === 'invalid') {
    io.err(`${existing.reason}. Fix it first; it was not changed.\n`);
    return 2;
  }
  const scanned = await scanForVerdict(root);
  if ('error' in scanned) {
    io.err(`Cannot suppress: ${scanned.error}\n`);
    return 2;
  }
  const knip = readKnipFindings(
    values.knip === undefined ? undefined : resolve(io.cwd(), values.knip),
    scanned.snapshot,
  );
  if ('error' in knip) {
    io.err(`Cannot suppress: ${knip.error}\n`);
    return 2;
  }
  const analysis = analyzeRepository(root, scanned.snapshot, knip.findings);
  if ('error' in analysis) {
    io.err(`${analysis.error}\n`);
    return 2;
  }
  const finding = analysis.findings.find((f) => f.id === target || f.fingerprint === target);
  if (!finding) {
    io.err(
      `No current finding has the ID or fingerprint "${target}". List them with: gpm findings\n`,
    );
    return 2;
  }

  const by = values.by?.trim() || (await gitUserName(root)) || 'unknown';
  const entry: Suppression = {
    fingerprint: finding.fingerprint,
    ruleId: finding.ruleId,
    reason,
    by,
    since: today,
    expires,
  };
  const others = (existing.kind === 'ok' ? existing.file.suppressions : []).filter(
    (s) => s.fingerprint !== finding.fingerprint,
  );
  const renewed = others.length < (existing.kind === 'ok' ? existing.file.suppressions.length : 0);
  writeSuppressionsFile(root, { schemaVersion: 1, suppressions: [...others, entry] });
  io.out(
    `${renewed ? 'Renewed' : 'Suppressed'} ${finding.ruleId}: ${finding.title}\n` +
      `  until ${expires} (reason: ${reason}). Commit ${SUPPRESSIONS_FILE} to share the decision.\n`,
  );
  return 0;
}
