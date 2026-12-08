import type { ExploreEntity, RoadmapTask as Task } from '@gpm/model';

/** Names a task spells out: backticked spans of its title and accept text, and `verify: file` paths. */
export function namesIn(task: Pick<Task, 'title' | 'accept' | 'verify'>): string[] {
  const names = new Set<string>();
  for (const text of [task.title, task.accept ?? '']) {
    for (const m of text.matchAll(/`([^`]+)`/g)) names.add(m[1]!.trim());
  }
  for (const spec of task.verify) if (spec.kind === 'file') names.add(spec.path);
  return [...names];
}

/** Resolves a name to one snapshot entity by ID or by label; undefined keeps it plain text. */
export function resolveEntity(
  name: string,
  entities: readonly ExploreEntity[],
): ExploreEntity | undefined {
  return entities.find((e) => e.id === name) ?? entities.find((e) => e.label === name);
}

/** The entities of the snapshot that a task names. */
export function entitiesNamedBy(
  task: Pick<Task, 'title' | 'accept' | 'verify'>,
  entities: readonly ExploreEntity[],
): ExploreEntity[] {
  const found = new Map<string, ExploreEntity>();
  for (const name of namesIn(task)) {
    const entity = resolveEntity(name, entities);
    if (entity) found.set(entity.id, entity);
  }
  return [...found.values()];
}
