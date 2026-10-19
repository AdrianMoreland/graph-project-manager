import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { diffSnapshots, isEmptyDiff, packageDependencies, type SnapshotDiff } from '@gpm/analysis';
import { readSnapshot } from '@gpm/extractor-ts';
import type { BaselineFile, Snapshot } from '@gpm/model';
import { readBaselineFile } from './baseline.js';
import type { Io } from './io.js';
import { OUT_OPTION, loadLatest } from './scan.js';

const USAGE = 'Usage: gpm diff [path] --base-snapshot <file> [--out dir] [--json]\n';

/** `pkg:a>pkg:b` as `a -> b`. */
export const showDependency = (d: string) => d.replaceAll('pkg:', '').replace('>', ' -> ');
/** `file:src/a.ts` as `src/a.ts`; other IDs lose their prefix the same way. */
export const showId = (id: string) => id.replace(/^(file|pkg|ext):/, '');

/** Base snapshot from a saved file, or the reason it cannot be used. */
export function loadBaseSnapshot(path: string): { snapshot: Snapshot } | { error: string } {
  const read = readSnapshot(path);
  if (read.kind === 'ok') return { snapshot: read.snapshot };
  return {
    error:
      read.kind === 'missing'
        ? `Base snapshot not found: ${path}`
        : `Base snapshot unusable: ${read.reason}`,
  };
}

export type Base =
  { kind: 'snapshot'; snapshot: Snapshot } | { kind: 'baseline'; baseline: BaselineFile };

/**
 * The thing to compare with: a saved snapshot when given, else the committed `gpm.baseline.json`.
 * A missing or damaged base is an error, never a silent empty comparison.
 */
export function loadBase(root: string, snapshotPath: string | undefined): Base | { error: string } {
  if (snapshotPath !== undefined) {
    const loaded = loadBaseSnapshot(snapshotPath);
    return 'error' in loaded ? loaded : { kind: 'snapshot', snapshot: loaded.snapshot };
  }
  const read = readBaselineFile(root);
  if (read.kind === 'ok') return { kind: 'baseline', baseline: read.baseline };
  return {
    error:
      read.kind === 'missing'
        ? 'No base to compare with: gpm.baseline.json is missing. Run: gpm baseline update, or pass --base-snapshot <file>'
        : `Base unusable: ${read.reason}. Fix it, run gpm baseline update, or pass --base-snapshot <file>`,
  };
}

/** The diff of the latest snapshot against a base. File and import detail needs a base snapshot; a baseline has none. */
export interface DiffResult {
  base: { kind: Base['kind']; commit: string };
  head: { commit: string; dirty: boolean };
  /** Null when the base is a baseline file, which records no files or imports. */
  detail: SnapshotDiff | null;
  dependencies: { added: string[]; removed: string[] };
}

export function computeDiff(base: Base, head: Snapshot): DiffResult {
  const headInfo = { commit: head.revision.commit, dirty: head.revision.dirty };
  if (base.kind === 'snapshot') {
    const detail = diffSnapshots(base.snapshot, head);
    return {
      base: { kind: 'snapshot', commit: base.snapshot.revision.commit },
      head: headInfo,
      detail,
      dependencies: detail.dependencies,
    };
  }
  const before = new Set(base.baseline.dependencies);
  const now = packageDependencies(head);
  return {
    base: { kind: 'baseline', commit: base.baseline.commit },
    head: headInfo,
    detail: null,
    dependencies: {
      added: now.filter((d) => !before.has(d)),
      removed: base.baseline.dependencies.filter((d) => !now.includes(d)),
    },
  };
}

const short = (commit: string, dirty = false) => `${commit.slice(0, 7)}${dirty ? '-dirty' : ''}`;

/** `gpm diff`: what changed between a base and the latest snapshot. Exit 0 whatever the diff; 2 when it cannot be computed. */
export function diffCommand(args: string[], io: Io): number {
  let positionals: string[];
  let values;
  try {
    ({ positionals, values } = parseArgs({
      args,
      allowPositionals: true,
      options: { 'base-snapshot': { type: 'string' }, json: { type: 'boolean' }, ...OUT_OPTION },
    }));
  } catch (error) {
    io.err(`${error instanceof Error ? error.message : 'Bad arguments'}\n${USAGE}`);
    return 2;
  }
  if (positionals.length > 1) {
    io.err(USAGE);
    return 2;
  }
  const root = resolve(io.cwd(), positionals[0] ?? '.');
  const head = loadLatest(resolve(io.cwd(), values.out ?? root));
  if ('error' in head) {
    io.err(`${head.error}\n`);
    return 2;
  }
  const snapshotPath = values['base-snapshot'];
  const base = loadBase(
    root,
    snapshotPath === undefined ? undefined : resolve(io.cwd(), snapshotPath),
  );
  if ('error' in base) {
    io.err(`${base.error}\n`);
    return 2;
  }
  const result = computeDiff(base, head.snapshot);
  if (values.json) {
    io.out(
      `${JSON.stringify(
        {
          base: result.base,
          head: result.head,
          files: result.detail?.files ?? null,
          imports: result.detail?.imports ?? null,
          dependencies: result.dependencies,
          affectedFiles: result.detail?.affectedFiles ?? null,
        },
        null,
        2,
      )}\n`,
    );
  } else {
    io.out(renderDiffText(result));
  }
  return 0;
}

export function renderDiffText(result: DiffResult): string {
  const { detail, dependencies } = result;
  const lines = [
    `Diff ${result.base.kind} ${short(result.base.commit)} -> ${short(result.head.commit, result.head.dirty)}`,
  ];
  for (const p of detail?.files.added ?? []) lines.push(`+ file    ${p}`);
  for (const p of detail?.files.removed ?? []) lines.push(`- file    ${p}`);
  for (const p of detail?.files.changed ?? []) lines.push(`~ file    ${p}`);
  for (const i of detail?.imports.added ?? [])
    lines.push(`+ import  ${showId(i.from)} -> ${showId(i.to)}`);
  for (const i of detail?.imports.removed ?? [])
    lines.push(`- import  ${showId(i.from)} -> ${showId(i.to)}`);
  for (const d of dependencies.added) lines.push(`+ package ${showDependency(d)}`);
  for (const d of dependencies.removed) lines.push(`- package ${showDependency(d)}`);
  const empty = detail
    ? isEmptyDiff(detail)
    : dependencies.added.length + dependencies.removed.length === 0;
  if (empty) lines.push('No differences.');
  else if (detail && detail.affectedFiles.length > 0)
    lines.push(`${detail.affectedFiles.length} other files depend on added or changed files.`);
  if (!detail)
    lines.push(
      'Base is the baseline file: no file or import detail. Use --base-snapshot <file> for that.',
    );
  return `${lines.join('\n')}\n`;
}
