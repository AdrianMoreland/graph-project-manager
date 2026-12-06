import { z } from 'zod';
import { findingsOutput, mcpEdge, mcpSnapshotInfo } from './mcp.js';

/** One searchable entity of the snapshot: enough to list, rank and link it. */
export const exploreEntity = z.object({
  id: z.string(),
  /** The snapshot's entity type: package, file, external, endpoint, ... */
  type: z.string(),
  /** What a person reads first: a path, a package or model name, `GET /orders`. */
  label: z.string(),
  /** The owning package ID, when the entity has one. */
  package: z.string().nullable(),
});

const exploreFinding = findingsOutput.shape.findings.element;

/** Everything the search dialog ranks, from the latest snapshot. Read-only; never scans. */
export const exploreIndex = z.discriminatedUnion('state', [
  z.object({ state: z.literal('not-run') }),
  z.object({
    state: z.literal('ready'),
    snapshot: mcpSnapshotInfo,
    baseline: z.boolean(),
    entities: z.array(exploreEntity),
    findings: z.array(exploreFinding),
  }),
]);

/** One entity with its direct relationships and the findings whose evidence touches it. */
export const exploreDetail = z.object({
  snapshot: mcpSnapshotInfo,
  entity: exploreEntity,
  /** Attributes as stored in the snapshot, for the detail table. */
  attributes: z.record(z.string(), z.unknown()),
  edges: z.array(mcpEdge.extend({ direction: z.enum(['out', 'in']) })),
  findings: z.array(exploreFinding),
});

export type ExploreEntity = z.infer<typeof exploreEntity>;
export type ExploreFinding = z.infer<typeof exploreFinding>;
export type ExploreIndex = z.infer<typeof exploreIndex>;
export type ExploreDetail = z.infer<typeof exploreDetail>;
