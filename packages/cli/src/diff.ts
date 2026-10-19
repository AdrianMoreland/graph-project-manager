import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { diffSnapshots, isEmptyDiff, type SnapshotDiff } from '@gpm/analysis';
import { readSnapshot } from '@gpm/extractor-ts';
import type { Snapshot } from '@gpm/model';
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

function commitOf(s: Snapshot): string {
  return `${s.revision.commit.slice(0, 7)}${s.revision.dirty ? '-dirty' : ''}`;
}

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
  if (positionals.length > 1 || values['base-snapshot'] === undefined) {
    io.err(USAGE);
    return 2;
  }
  const root = resolve(io.cwd(), positionals[0] ?? '.');
  const head = loadLatest(resolve(io.cwd(), values.out ?? root));
  if ('error' in head) {
    io.err(`${head.error}\n`);
    return 2;
  }
  const base = loadBaseSnapshot(resolve(io.cwd(), values['base-snapshot']));
  if ('error' in base) {
    io.err(`${base.error}\n`);
    return 2;
  }
  const diff = diffSnapshots(base.snapshot, head.snapshot);
  if (values.json) {
    io.out(
      `${JSON.stringify({ base: { commit: base.snapshot.revision.commit }, head: { commit: head.snapshot.revision.commit }, ...diff }, null, 2)}\n`,
    );
  } else {
    io.out(renderDiffText(commitOf(base.snapshot), commitOf(head.snapshot), diff));
  }
  return 0;
}

export function renderDiffText(base: string, head: string, diff: SnapshotDiff): string {
  const lines = [`Diff ${base} -> ${head}`];
  for (const p of diff.files.added) lines.push(`+ file    ${p}`);
  for (const p of diff.files.removed) lines.push(`- file    ${p}`);
  for (const p of diff.files.changed) lines.push(`~ file    ${p}`);
  for (const i of diff.imports.added) lines.push(`+ import  ${showId(i.from)} -> ${showId(i.to)}`);
  for (const i of diff.imports.removed)
    lines.push(`- import  ${showId(i.from)} -> ${showId(i.to)}`);
  for (const d of diff.dependencies.added) lines.push(`+ package ${showDependency(d)}`);
  for (const d of diff.dependencies.removed) lines.push(`- package ${showDependency(d)}`);
  if (isEmptyDiff(diff)) lines.push('No differences.');
  else if (diff.affectedFiles.length > 0)
    lines.push(`${diff.affectedFiles.length} other files depend on added or changed files.`);
  return `${lines.join('\n')}\n`;
}
