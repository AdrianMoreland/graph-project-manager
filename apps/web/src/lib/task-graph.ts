import type { RoadmapResponse } from '@gpm/model';

export type GraphNodeState = 'done' | 'open' | 'blocked' | 'in-progress' | 'decided' | 'undecided';

export interface GraphNode {
  id: string;
  kind: 'task' | 'decision';
  /** Short text drawn on the node; carries state in text so colour is never the only signal. */
  label: string;
  state: GraphNodeState;
  /** Tasks only. */
  milestoneId?: string;
}

export interface GraphEdge {
  id: string;
  /** The prerequisite. */
  source: string;
  /** The task that needs it. */
  target: string;
}

export interface TaskGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

/**
 * Dependency graph of the planned work: tasks and decisions, with an edge from each prerequisite to
 * the task that needs it. `depends:` on a whole milestone is not drawn (it would add one edge per
 * task); dropped tasks are left out.
 */
export function buildTaskGraph(data: RoadmapResponse): TaskGraph {
  const tasks = data.roadmap.milestones
    .flatMap((m) => m.tasks)
    .filter((t) => t.status !== 'dropped');
  const taskIds = new Set(tasks.map((t) => t.id));
  const decisionIds = new Set(data.roadmap.decisions.map((d) => d.id));

  const edges = new Map<string, GraphEdge>();
  const connect = (source: string, target: string) => {
    if (source === target) return;
    const id = `${source}->${target}`;
    edges.set(id, { id, source, target });
  };
  for (const t of tasks) {
    for (const dep of t.depends) {
      if (taskIds.has(dep) || decisionIds.has(dep)) connect(dep, t.id);
    }
  }
  for (const d of data.roadmap.decisions) {
    for (const target of d.blocks) if (taskIds.has(target)) connect(d.id, target);
  }

  const linkedDecisions = new Set([...edges.values()].map((e) => e.source));
  const nodes: GraphNode[] = tasks.map((t) => {
    const state: GraphNodeState = t.done
      ? 'done'
      : t.status === 'blocked'
        ? 'blocked'
        : t.status === 'in-progress'
          ? 'in-progress'
          : 'open';
    return {
      id: t.id,
      kind: 'task',
      label: `${t.done ? '✓ ' : ''}${t.id}`,
      state,
      milestoneId: t.milestoneId,
    };
  });
  for (const d of data.roadmap.decisions) {
    if (!linkedDecisions.has(d.id)) continue;
    nodes.push({
      id: d.id,
      kind: 'decision',
      label: `${d.done ? '✓ ' : '? '}${d.id}`,
      state: d.done ? 'decided' : 'undecided',
    });
  }

  return { nodes, edges: [...edges.values()] };
}

/** One milestone's tasks plus their direct prerequisites (one step upstream). */
export function filterGraph(graph: TaskGraph, milestoneId: string): TaskGraph {
  const inside = new Set(graph.nodes.filter((n) => n.milestoneId === milestoneId).map((n) => n.id));
  const keep = new Set(inside);
  for (const e of graph.edges) if (inside.has(e.target)) keep.add(e.source);
  return {
    nodes: graph.nodes.filter((n) => keep.has(n.id)),
    edges: graph.edges.filter((e) => keep.has(e.source) && keep.has(e.target)),
  };
}
