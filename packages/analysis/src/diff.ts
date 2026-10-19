import type { Snapshot } from '@gpm/model';
import { packageDependencies } from './baseline.js';

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export interface ImportChange {
  /** Edge ID, the identity used to compare two snapshots. */
  id: string;
  from: string;
  to: string;
}

/** What differs between two snapshots, by ID. Path-based identity: a move is a remove plus an add. */
export interface SnapshotDiff {
  files: { added: string[]; removed: string[]; changed: string[] };
  imports: { added: ImportChange[]; removed: ImportChange[] };
  /** Internal package dependencies as `pkg:from>pkg:to`. */
  dependencies: { added: string[]; removed: string[] };
  /** Files in the head that import, directly or not, a file that was added or changed. */
  affectedFiles: string[];
}

function fileMap(snapshot: Snapshot): Map<string, { path: string; hash: string }> {
  const map = new Map<string, { path: string; hash: string }>();
  for (const e of snapshot.entities) if (e.type === 'file') map.set(e.id, e);
  return map;
}

function importMap(snapshot: Snapshot): Map<string, ImportChange> {
  const map = new Map<string, ImportChange>();
  for (const e of snapshot.edges) {
    if (e.type === 'imports') map.set(e.id, { id: e.id, from: e.from, to: e.to });
  }
  return map;
}

const byId = (a: ImportChange, b: ImportChange) => cmp(a.id, b.id);

/** Compares a base snapshot with a head snapshot. Pure: same inputs, same sorted output. */
export function diffSnapshots(base: Snapshot, head: Snapshot): SnapshotDiff {
  const before = fileMap(base);
  const after = fileMap(head);
  const added = [...after.values()].filter((f) => !before.has(`file:${f.path}`)).map((f) => f.path);
  const removed = [...before.values()]
    .filter((f) => !after.has(`file:${f.path}`))
    .map((f) => f.path);
  const changed = [...after.values()]
    .filter((f) => before.get(`file:${f.path}`)?.hash !== undefined)
    .filter((f) => before.get(`file:${f.path}`)?.hash !== f.hash)
    .map((f) => f.path);

  const importsBefore = importMap(base);
  const importsAfter = importMap(head);
  const depsBefore = new Set(packageDependencies(base));
  const depsAfter = new Set(packageDependencies(head));

  // Reverse reachability over file-to-file imports in the head.
  const importers = new Map<string, string[]>();
  for (const e of head.edges) {
    if (e.type !== 'imports' || !e.to.startsWith('file:')) continue;
    importers.set(e.to, [...(importers.get(e.to) ?? []), e.from]);
  }
  const seeds = [...added, ...changed].map((p) => `file:${p}`);
  const seen = new Set(seeds);
  const queue = [...seeds];
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    for (const from of importers.get(next) ?? []) {
      if (seen.has(from)) continue;
      seen.add(from);
      queue.push(from);
    }
  }
  const seedSet = new Set(seeds);

  return {
    files: { added: added.sort(cmp), removed: removed.sort(cmp), changed: changed.sort(cmp) },
    imports: {
      added: [...importsAfter.values()].filter((i) => !importsBefore.has(i.id)).sort(byId),
      removed: [...importsBefore.values()].filter((i) => !importsAfter.has(i.id)).sort(byId),
    },
    dependencies: {
      added: [...depsAfter].filter((d) => !depsBefore.has(d)).sort(cmp),
      removed: [...depsBefore].filter((d) => !depsAfter.has(d)).sort(cmp),
    },
    affectedFiles: [...seen]
      .filter((id) => !seedSet.has(id))
      .map((id) => id.slice('file:'.length))
      .sort(cmp),
  };
}

/** True when nothing differs. */
export function isEmptyDiff(diff: SnapshotDiff): boolean {
  return (
    diff.files.added.length === 0 &&
    diff.files.removed.length === 0 &&
    diff.files.changed.length === 0 &&
    diff.imports.added.length === 0 &&
    diff.imports.removed.length === 0 &&
    diff.dependencies.added.length === 0 &&
    diff.dependencies.removed.length === 0
  );
}
