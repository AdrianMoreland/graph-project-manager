import type { RoadmapDecision, RoadmapMilestone, RoadmapResponse, RoadmapTask } from '@gpm/model';

export interface RoadmapIndex {
  milestones: Map<string, RoadmapMilestone>;
  tasks: Map<string, RoadmapTask>;
  decisions: Map<string, RoadmapDecision>;
  /** Task ID -> IDs of tasks that list it in `depends:`. */
  dependents: Map<string, string[]>;
}

export function indexRoadmap(data: RoadmapResponse): RoadmapIndex {
  const milestones = new Map(data.roadmap.milestones.map((m) => [m.id, m]));
  const tasks = new Map<string, RoadmapTask>();
  const dependents = new Map<string, string[]>();
  for (const m of data.roadmap.milestones) {
    for (const t of m.tasks) {
      tasks.set(t.id, t);
      for (const dep of t.depends) dependents.set(dep, [...(dependents.get(dep) ?? []), t.id]);
    }
  }
  const decisions = new Map(data.roadmap.decisions.map((d) => [d.id, d]));
  return { milestones, tasks, decisions, dependents };
}
