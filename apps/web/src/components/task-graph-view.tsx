import cytoscape from 'cytoscape';
import { useEffect, useRef } from 'react';
import type { GraphNodeState, TaskGraph } from '../lib/task-graph.js';

const STATE_VARS: Record<GraphNodeState, string> = {
  done: '--ok',
  open: '--muted',
  blocked: '--bad',
  'in-progress': '--accent',
  decided: '--ok',
  undecided: '--warn',
};

/** Reads a CSS custom property so the canvas follows the page theme at mount time. */
function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888888';
}

/** Draws a task graph with Cytoscape.js. Selecting a task node calls `onSelectTask`. */
export function TaskGraphView({
  graph,
  onSelectTask,
}: {
  graph: TaskGraph;
  onSelectTask: (taskId: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const select = useRef(onSelectTask);
  select.current = onSelectTask;

  useEffect(() => {
    if (!container.current) return;
    const text = cssVar('--fg');
    const line = cssVar('--line');
    const cy = cytoscape({
      container: container.current,
      elements: [
        ...graph.nodes.map((n) => ({
          data: { id: n.id, label: n.label, kind: n.kind, state: n.state },
        })),
        ...graph.edges.map((e) => ({ data: { id: e.id, source: e.source, target: e.target } })),
      ],
      style: [
        {
          selector: 'node',
          style: {
            label: 'data(label)',
            color: text,
            'font-size': 11,
            'text-valign': 'center',
            'text-halign': 'center',
            shape: 'round-rectangle',
            width: 'label',
            height: 24,
            padding: '6px',
            'background-color': cssVar('--bg'),
            'border-width': 2,
            'border-color': line,
          },
        },
        { selector: 'node[kind = "decision"]', style: { shape: 'diamond', height: 34 } },
        ...(Object.keys(STATE_VARS) as GraphNodeState[]).map((state) => ({
          selector: `node[state = "${state}"]`,
          style: {
            'border-color': cssVar(STATE_VARS[state]),
            'border-style':
              state === 'open' || state === 'undecided' ? ('dashed' as const) : ('solid' as const),
          },
        })),
        {
          selector: 'edge',
          style: {
            width: 1.5,
            'line-color': line,
            'target-arrow-color': line,
            'target-arrow-shape': 'triangle',
            'curve-style': 'bezier',
          },
        },
      ],
      layout: { name: 'breadthfirst', directed: true, padding: 12, spacingFactor: 1.1 },
      minZoom: 0.3,
      maxZoom: 2.5,
    });
    cy.on('tap', 'node[kind = "task"]', (event) => {
      select.current(String(event.target.id()));
    });
    return () => cy.destroy();
  }, [graph]);

  return (
    <div
      ref={container}
      className="graph"
      role="img"
      aria-label="Task dependency graph; a list follows"
    />
  );
}
