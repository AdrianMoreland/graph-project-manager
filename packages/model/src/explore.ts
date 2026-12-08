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

/** An ego graph around one entity, laid out by gpm (ADR 0009), with its blast radius when it has one. */
export const exploreEgo = z.object({
  snapshot: mcpSnapshotInfo,
  focus: z.string(),
  depth: z.number().int().min(1).max(3),
  direction: z.enum(['out', 'in', 'both']),
  collapsed: z.boolean(),
  /** How the graph was folded: by package, by directory, or not at all. */
  groupBy: z.enum(['package', 'directory', 'none']),
  /** Entities and relationships before collapsing. */
  entities: z.number().int().min(0),
  relationships: z.number().int().min(0),
  nodes: z.array(
    z.object({
      id: z.string(),
      /** Entity type, or `group` for a collapsed package. */
      type: z.string(),
      label: z.string(),
      layer: z.number().int(),
      x: z.number(),
      y: z.number(),
      members: z.number().int().min(1),
      /** A collapsed group: the key to pass back in `open` to expand it. */
      group: z.string().optional(),
      /** A member of an expanded group: the key of the compound node around it. */
      parent: z.string().optional(),
    }),
  ),
  edges: z.array(
    z.object({
      from: z.string(),
      to: z.string(),
      count: z.number().int().min(1),
      typeOnly: z.boolean(),
    }),
  ),
  /** Every file that imports the focus, directly or not (`impactOf`); null for entities that are not files or packages. */
  blast: z
    .object({
      files: z.array(z.object({ path: z.string(), distance: z.number().int().min(1) })),
      packages: z.array(z.string()),
      endpoints: z.number().int().min(0),
    })
    .nullable(),
});

export type ExploreEgo = z.infer<typeof exploreEgo>;
