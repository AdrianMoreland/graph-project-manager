import { z } from 'zod';
import { assurance, edge, evidence, origin } from './graph.js';

/** Shapes of the read-only agent access server (ADR 0008): tool inputs and answers. */

export const MCP_DEFAULT_LIMIT = 200;
export const MCP_MAX_LIMIT = 1000;

/** How many list items an answer may hold. */
export const mcpLimit = z.number().int().min(1).max(MCP_MAX_LIMIT).optional();

/** Which snapshot answered, and whether the files on disk still match it. */
export const mcpSnapshotInfo = z.object({
  commit: z.string(),
  dirty: z.boolean(),
  contentHash: z.string(),
  /** True when a scanned file changed on disk or is gone since the scan. Run `gpm scan` to refresh. */
  stale: z.boolean(),
  /** Up to 20 files that no longer match, sorted. */
  changedFiles: z.array(z.string()),
});

/** One relationship in an answer, with the source locations that prove it. */
export const mcpEdge = z.object({
  id: z.string(),
  type: edge.shape.type,
  from: z.string(),
  to: z.string(),
  origin,
  assurance,
  typeOnly: z.boolean().optional(),
  evidence: z.array(evidence),
});

const listMeta = { total: z.number().int().min(0), truncated: z.boolean() };

export const neighborsInput = {
  id: z
    .string()
    .min(1)
    .describe(
      'Entity ID from the snapshot (file:, pkg:, ext:, db:, nest:, endpoint:, dto:, contract:) or a repo-relative file path',
    ),
  direction: z
    .enum(['out', 'in', 'both'])
    .optional()
    .describe('out: what it uses; in: what uses it. Default both'),
  edgeTypes: z.array(edge.shape.type).optional().describe('Only these relationship types'),
  limit: mcpLimit,
};

export const neighborsOutput = z.object({
  snapshot: mcpSnapshotInfo,
  id: z.string(),
  entityType: z.string(),
  edges: z.array(mcpEdge.extend({ direction: z.enum(['out', 'in']) })),
  ...listMeta,
});

export const pathInput = {
  from: z.string().min(1).describe('Start entity ID or repo-relative file path'),
  to: z.string().min(1).describe('Target entity ID or repo-relative file path'),
  edgeTypes: z.array(edge.shape.type).optional().describe('Only follow these relationship types'),
};

export const pathOutput = z.object({
  snapshot: mcpSnapshotInfo,
  from: z.string(),
  to: z.string(),
  found: z.boolean(),
  /** The shortest chain of relationships from `from` to `to`, in order; empty when there is none. */
  hops: z.array(mcpEdge),
});

export const impactInput = {
  ids: z
    .array(z.string().min(1))
    .min(1)
    .describe('Changed files or packages: entity IDs or repo-relative file paths'),
  limit: mcpLimit,
};

export const impactOutput = z.object({
  snapshot: mcpSnapshotInfo,
  seeds: z.array(z.string()),
  /** Files that import a seed file, directly or not, nearest first. */
  files: z.array(
    z.object({
      path: z.string(),
      distance: z.number().int().min(1),
      /** `file`: the import names the file; `package`: it names the package that holds it (less certain). */
      through: z.enum(['file', 'package']),
      /** The import that brings the change one step closer to this file. */
      via: mcpEdge,
    }),
  ),
  /** Packages owning a seed or an affected file, sorted. */
  packages: z.array(z.string()),
  /** HTTP endpoints declared in a seed or an affected file, sorted; capped like `files`. */
  endpoints: z.array(z.string()),
  endpointsTotal: z.number().int().min(0),
  /** `total` counts files; `truncated` is true when files or endpoints were cut. */
  ...listMeta,
});

export const mcpFindingStatus = z.enum(['new', 'baselined', 'suppressed', 'expired']);

export const findingsInput = {
  ruleId: z.string().optional().describe('Only this rule'),
  severity: z.enum(['error', 'warning', 'info']).optional(),
  status: mcpFindingStatus
    .optional()
    .describe('new and expired fail the gate; baselined and suppressed do not'),
  path: z
    .string()
    .optional()
    .describe('Only findings with evidence in this file or under this directory'),
  limit: mcpLimit,
};

export const findingsOutput = z.object({
  snapshot: mcpSnapshotInfo,
  baseline: z.boolean(),
  findings: z.array(
    z.object({
      id: z.string(),
      fingerprint: z.string(),
      ruleId: z.string(),
      severity: z.enum(['error', 'warning', 'info']),
      confidence: z.enum(['proven', 'high', 'medium', 'low']),
      assurance,
      status: mcpFindingStatus,
      title: z.string(),
      explanation: z.string(),
      recommendation: z.string(),
      validation: z.string(),
      suppression: z.object({ reason: z.string(), expires: z.string() }).optional(),
      /** Entity IDs the finding is about. */
      affected: z.array(z.string()),
      evidence: z.array(evidence),
    }),
  ),
  ...listMeta,
});

export const diffInput = {
  baseSnapshot: z
    .string()
    .optional()
    .describe(
      'A saved snapshot inside the repository or output directory; default: gpm.baseline.json (packages only)',
    ),
  limit: mcpLimit,
};

export const diffOutput = z.object({
  snapshot: mcpSnapshotInfo,
  base: z.object({ kind: z.enum(['snapshot', 'baseline']), commit: z.string() }),
  /** Package dependencies as `pkg:from>pkg:to`. */
  dependencies: z.object({ added: z.array(z.string()), removed: z.array(z.string()) }),
  /** File and import detail; null when the base is the baseline file, which records neither. */
  detail: z
    .object({
      files: z.object({
        added: z.array(z.string()),
        removed: z.array(z.string()),
        changed: z.array(z.string()),
      }),
      imports: z.object({ added: z.array(mcpEdge), removed: z.array(mcpEdge) }),
      affectedFiles: z.array(z.string()),
    })
    .nullable(),
  /** True when any list above was cut to the limit. */
  truncated: z.boolean(),
});

export type McpSnapshotInfo = z.infer<typeof mcpSnapshotInfo>;
export type McpEdge = z.infer<typeof mcpEdge>;
export type NeighborsOutput = z.infer<typeof neighborsOutput>;
export type PathOutput = z.infer<typeof pathOutput>;
export type ImpactOutput = z.infer<typeof impactOutput>;
export type FindingsOutput = z.infer<typeof findingsOutput>;
export type McpFindingStatus = z.infer<typeof mcpFindingStatus>;
export type DiffOutput = z.infer<typeof diffOutput>;
