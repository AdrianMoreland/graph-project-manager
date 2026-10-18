import { z } from 'zod';
import { repoPath } from './repo-path.js';

/** Provenance carried by every fact (docs/architecture/graph-model.md, ADR 0004). */
export const origin = z.enum(['declared', 'inferred', 'observed', 'reported', 'unknown']);
export const assurance = z.enum(['deterministic', 'heuristic']);

export const evidence = z.object({
  kind: z.literal('source-range'),
  file: repoPath,
  /** 1-based lines and columns. */
  startLine: z.number().int().min(1),
  startCol: z.number().int().min(1),
  endLine: z.number().int().min(1),
  endCol: z.number().int().min(1),
  /** The import statement as written, trimmed and cut to 200 characters. */
  text: z.string().max(200).optional(),
});

export const packageEntity = z.object({
  type: z.literal('package'),
  id: z.string().regex(/^pkg:/),
  name: z.string().min(1),
  /** Directory relative to the repository root, `.` for the root package. */
  dir: z.string().min(1),
});

export const fileEntity = z.object({
  type: z.literal('file'),
  id: z.string().regex(/^file:/),
  path: repoPath,
  /** Owning package ID, or null for files outside every package. */
  package: z.string().nullable(),
  /** SHA-1 of the file content at scan time, so a report can tell when a file has changed since. */
  hash: z.string().min(1),
});

export const externalEntity = z.object({
  type: z.literal('external'),
  id: z.string().regex(/^ext:/),
  name: z.string().min(1),
});

export const entity = z.discriminatedUnion('type', [packageEntity, fileEntity, externalEntity]);

export const importKind = z.enum(['static', 'reexport', 'dynamic', 'require']);

export const edge = z.object({
  id: z.string().min(1),
  /** `imports`: file to file, package or external. `depends_on`: package to package or external, derived from imports. */
  type: z.enum(['imports', 'depends_on']),
  from: z.string().min(1),
  to: z.string().min(1),
  origin,
  assurance,
  extractor: z.string().min(1),
  attributes: z.object({
    kind: importKind.optional(),
    /** True when every import of this pair is type-only (erased at runtime). */
    typeOnly: z.boolean().optional(),
    /** `depends_on` only: number of file-level imports it is derived from. */
    imports: z.number().int().min(1).optional(),
  }),
  evidence: z.array(evidence),
});

/** Something the extractor could not understand. Reported, never hidden. */
export const limitation = z.object({
  stage: z.enum(['discover', 'parse', 'resolve']),
  reason: z.string().min(1),
  file: z.string().optional(),
  line: z.number().int().min(1).optional(),
  specifier: z.string().optional(),
});

export const coverage = z.object({
  filesScanned: z.number().int().min(0),
  filesSkipped: z.number().int().min(0),
  importsResolved: z.number().int().min(0),
  importsUnresolved: z.number().int().min(0),
});

export const snapshot = z.object({
  schemaVersion: z.literal(1),
  repository: z.object({ name: z.string().min(1) }),
  revision: z.object({ commit: z.string().min(1), dirty: z.boolean() }),
  /** Metadata: excluded from `contentHash`. */
  createdAt: z.string().min(1),
  tool: z.object({ name: z.string(), version: z.string(), typescript: z.string() }),
  entities: z.array(entity),
  edges: z.array(edge),
  limitations: z.array(limitation),
  coverage,
  /** SHA-256 over entities, edges, limitations and coverage: equal for equal scans of one revision. */
  contentHash: z.string().min(1),
});

export type Origin = z.infer<typeof origin>;
export type Evidence = z.infer<typeof evidence>;
export type PackageEntity = z.infer<typeof packageEntity>;
export type FileEntity = z.infer<typeof fileEntity>;
export type ExternalEntity = z.infer<typeof externalEntity>;
export type Entity = z.infer<typeof entity>;
export type ImportKind = z.infer<typeof importKind>;
export type Edge = z.infer<typeof edge>;
export type Limitation = z.infer<typeof limitation>;
export type Coverage = z.infer<typeof coverage>;
export type Snapshot = z.infer<typeof snapshot>;

export const packageId = (name: string) => `pkg:${name}`;
export const fileId = (path: string) => `file:${path}`;
export const externalId = (name: string) => `ext:${name}`;

/** Stable JSON: object keys sorted, so equal data hashes equally. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v !== null && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}
