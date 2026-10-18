import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { canonicalJson, snapshot, type Snapshot } from '@gpm/model';
import type { Extraction } from './extract.js';

export interface SnapshotMeta {
  commit: string;
  dirty: boolean;
  /** Passed in so the content never depends on a hidden clock. */
  createdAt: string;
  toolVersion: string;
}

export function contentHashOf(
  parts: Pick<Snapshot, 'entities' | 'edges' | 'limitations' | 'coverage'>,
): string {
  return createHash('sha256')
    .update(
      canonicalJson({
        entities: parts.entities,
        edges: parts.edges,
        limitations: parts.limitations,
        coverage: parts.coverage,
      }),
    )
    .digest('hex');
}

export function createSnapshot(extraction: Extraction, meta: SnapshotMeta): Snapshot {
  const parts = {
    entities: extraction.entities,
    edges: extraction.edges,
    limitations: extraction.limitations,
    coverage: extraction.coverage,
  };
  return snapshot.parse({
    schemaVersion: 1,
    repository: extraction.repository,
    revision: { commit: meta.commit, dirty: meta.dirty },
    createdAt: meta.createdAt,
    tool: { name: 'gpm', version: meta.toolVersion, typescript: extraction.typescriptVersion },
    ...parts,
    contentHash: contentHashOf(parts),
  });
}

export type SnapshotRead =
  { kind: 'ok'; snapshot: Snapshot } | { kind: 'missing' } | { kind: 'invalid'; reason: string };

/** Reads a snapshot and checks its content hash, so a hand-edited or truncated file is noticed. */
export function readSnapshot(path: string): SnapshotRead {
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
  const parsed = snapshot.safeParse(json);
  if (!parsed.success) {
    return { kind: 'invalid', reason: `${path} does not match snapshot schema version 1` };
  }
  if (contentHashOf(parsed.data) !== parsed.data.contentHash) {
    return { kind: 'invalid', reason: `${path} content does not match its hash` };
  }
  return { kind: 'ok', snapshot: parsed.data };
}

/** Atomic write: a temporary file, then a rename. */
export function writeSnapshot(path: string, value: Snapshot): void {
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(snapshot.parse(value), null, 2)}\n`);
  renameSync(temp, path);
}
