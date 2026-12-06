import type { Entity, ExploreDetail, ExploreEntity, ExploreIndex } from '@gpm/model';
import { neighborsOf } from '@gpm/analysis';
import { findingsTool, loadSnapshot, toMcpEdge, touches, type McpContext } from '../mcp/tools.js';

/** What a person reads first for each kind of entity. */
export function entityLabel(e: Entity): string {
  switch (e.type) {
    case 'package':
      return e.name;
    case 'file':
      return e.path;
    case 'endpoint':
      return `${e.method} ${e.path}`;
    default:
      return 'name' in e && typeof e.name === 'string' ? e.name : e.id;
  }
}

export function toExploreEntity(e: Entity): ExploreEntity {
  return {
    id: e.id,
    type: e.type,
    label: entityLabel(e),
    package: 'package' in e && typeof e.package === 'string' ? e.package : null,
  };
}

/** The explorer lists everything; the MCP caps exist for model context, not for a browser. */
const ALL = Number.MAX_SAFE_INTEGER;

/** The search registry: every entity and every finding as `gpm check` sees it. */
export function exploreIndexOf(ctx: McpContext): ExploreIndex | { error: string } {
  const loaded = loadSnapshot(ctx);
  if ('error' in loaded) return { state: 'not-run' };
  const findings = findingsTool(ctx, { limit: ALL });
  if (!findings.ok) return { error: findings.error };
  return {
    state: 'ready',
    snapshot: loaded.info,
    baseline: findings.value.baseline,
    entities: loaded.snapshot.entities.map(toExploreEntity),
    findings: findings.value.findings,
  };
}

/** One entity, its direct relationships both ways, and the findings that touch it. */
export function exploreDetailOf(
  ctx: McpContext,
  id: string,
): ExploreDetail | { error: string; status: 404 | 409 | 500 } {
  const loaded = loadSnapshot(ctx);
  if ('error' in loaded) return { error: loaded.error, status: 409 };
  const entity = loaded.snapshot.entities.find((e) => e.id === id);
  if (!entity) return { error: `${id} is not in the snapshot`, status: 404 };
  const findings = findingsTool(ctx, { limit: ALL });
  if (!findings.ok) return { error: findings.error, status: 500 };
  const path = entity.type === 'file' ? entity.path : undefined;
  const attributes = Object.fromEntries(
    Object.entries(entity).filter(([key]) => key !== 'type' && key !== 'id'),
  );
  return {
    snapshot: loaded.info,
    entity: toExploreEntity(entity),
    attributes,
    edges: neighborsOf(loaded.snapshot, id, 'both').map((e) => ({
      ...toMcpEdge(e),
      direction: e.direction,
    })),
    findings: findings.value.findings.filter(
      (f) => f.affected.includes(id) || (path !== undefined && touches(f, path)),
    ),
  };
}
