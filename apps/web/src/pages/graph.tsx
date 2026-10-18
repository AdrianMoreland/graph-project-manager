import type { RoadmapResponse } from '@gpm/model';
import { Link, useNavigate } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { TaskGraphView } from '../components/task-graph-view.js';
import { buildTaskGraph, filterGraph } from '../lib/task-graph.js';
import { useRoadmap } from '../roadmap-context.js';

/** Pure view of the task dependency graph; the page below supplies data and navigation. */
export function GraphView({
  data,
  onSelectTask,
}: {
  data: RoadmapResponse;
  onSelectTask: (taskId: string) => void;
}) {
  const [milestone, setMilestone] = useState('all');
  const full = useMemo(() => buildTaskGraph(data), [data]);
  const graph = useMemo(
    () => (milestone === 'all' ? full : filterGraph(full, milestone)),
    [full, milestone],
  );
  const needs = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const e of graph.edges) map.set(e.target, [...(map.get(e.target) ?? []), e.source]);
    return map;
  }, [graph]);

  return (
    <>
      <h1>Task dependencies</h1>
      <p className="note">
        An arrow points from a prerequisite to the task that needs it. Dashed borders are open, ✓
        marks done (declared), ? marks an undecided decision. Select a task to open it.
      </p>
      <p>
        <label>
          Show{' '}
          <select value={milestone} onChange={(e) => setMilestone(e.target.value)}>
            <option value="all">all milestones</option>
            {data.roadmap.milestones.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id} (with direct prerequisites)
              </option>
            ))}
          </select>
        </label>
      </p>
      {graph.nodes.length === 0 ? (
        <p>No tasks to draw.</p>
      ) : (
        <TaskGraphView graph={graph} onSelectTask={onSelectTask} />
      )}
      <details>
        <summary>Dependencies as a list</summary>
        <ul>
          {graph.nodes
            .filter((n) => n.kind === 'task')
            .map((n) => (
              <li key={n.id}>
                <Link to="/tasks/$taskId" params={{ taskId: n.id }}>
                  {n.id}
                </Link>{' '}
                {needs.get(n.id)?.length ? `needs ${needs.get(n.id)?.join(', ')}` : 'needs nothing'}
              </li>
            ))}
        </ul>
      </details>
    </>
  );
}

export function GraphPage() {
  const navigate = useNavigate();
  return (
    <GraphView
      data={useRoadmap().data}
      onSelectTask={(taskId) => void navigate({ to: '/tasks/$taskId', params: { taskId } })}
    />
  );
}
