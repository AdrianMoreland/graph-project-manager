import type { Blocker, MilestoneProgress, Roadmap, RoadmapOverview, RoadmapTask } from '@gpm/model';

const PRIORITY_RANK: Record<string, number> = { P0: 0, P1: 1, P2: 2, P3: 3 };
const NO_PRIORITY = 4;

/**
 * Derives the overview from declared state (checkboxes and status keys). Nothing here is
 * verified progress. Rules: docs/architecture/roadmap-integration.md, "Derived state".
 */
export function deriveOverview(roadmap: Roadmap): RoadmapOverview {
  const progress: MilestoneProgress[] = roadmap.milestones.map((m) => {
    const live = m.tasks.filter((t) => t.status !== 'dropped');
    const done = live.filter((t) => t.done).length;
    const started = done > 0 || live.some((t) => t.status === 'in-progress');
    return {
      id: m.id,
      done,
      total: live.length,
      status:
        live.length > 0 && done === live.length ? 'done' : started ? 'in-progress' : 'not-started',
    };
  });

  const statusOf = new Map(progress.map((p) => [p.id, p.status]));
  const taskById = new Map<string, RoadmapTask>();
  for (const m of roadmap.milestones) for (const t of m.tasks) taskById.set(t.id, t);
  const decisionById = new Map(roadmap.decisions.map((d) => [d.id, d]));

  const satisfied = (ref: string): boolean => {
    const t = taskById.get(ref);
    if (t) return t.done || t.status === 'dropped';
    const m = statusOf.get(ref);
    if (m !== undefined) return m === 'done';
    return decisionById.get(ref)?.done === true;
  };

  const current = roadmap.milestones.find((m) =>
    m.tasks.some((t) => !t.done && t.status !== 'dropped'),
  );

  const open = (t: RoadmapTask) => !t.done && t.status !== 'dropped';

  /** Open decisions holding a task back: via its own `depends:` or a decision's `blocks:` list. */
  const openDecisionsFor = (t: RoadmapTask): string[] => {
    const ids = new Set(t.depends.filter((d) => decisionById.get(d)?.done === false));
    for (const d of roadmap.decisions) {
      if (!d.done && (d.blocks.includes(t.id) || d.blocks.includes(t.milestoneId))) ids.add(d.id);
    }
    return [...ids];
  };

  const next = (current?.tasks ?? [])
    .map((t, index) => ({ t, index }))
    .filter(
      ({ t }) =>
        open(t) &&
        t.status !== 'blocked' &&
        t.depends.every(satisfied) &&
        openDecisionsFor(t).length === 0,
    )
    .sort(
      (a, b) =>
        (PRIORITY_RANK[a.t.priority ?? ''] ?? NO_PRIORITY) -
          (PRIORITY_RANK[b.t.priority ?? ''] ?? NO_PRIORITY) || a.index - b.index,
    )
    .map(({ t }) => t.id);

  const blockers: Blocker[] = [];
  for (const m of roadmap.milestones) {
    for (const t of m.tasks) {
      if (!open(t)) continue;
      if (t.status === 'blocked') {
        blockers.push({ taskId: t.id, reason: t.blocked ?? 'blocked', source: 'status' });
        continue;
      }
      const waiting = openDecisionsFor(t);
      if (waiting.length > 0) {
        blockers.push({
          taskId: t.id,
          reason: `waiting for open decision ${waiting.join(', ')}`,
          source: 'decision',
        });
      }
    }
  }

  return {
    ...(current ? { currentMilestoneId: current.id } : {}),
    milestones: progress,
    next,
    blockers,
    openDecisions: roadmap.decisions.filter((d) => !d.done).map((d) => d.id),
  };
}
