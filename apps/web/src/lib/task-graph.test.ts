import { describe, expect, it } from 'vitest';
import { fixtureResponse } from '../test-fixtures.js';
import { buildTaskGraph, filterGraph } from './task-graph.js';

describe('buildTaskGraph', () => {
  const graph = buildTaskGraph(fixtureResponse());

  it('has one node per task and one per linked decision, with state in the label', () => {
    expect(graph.nodes.map((n) => [n.id, n.kind, n.state, n.label])).toEqual([
      ['M0.1', 'task', 'done', '✓ M0.1'],
      ['M0.2', 'task', 'open', 'M0.2'],
      ['M1.1', 'task', 'blocked', 'M1.1'],
      ['M1.2', 'task', 'in-progress', 'M1.2'],
      ['OD1', 'decision', 'undecided', '? OD1'],
    ]);
  });

  it('draws edges from prerequisite to dependent, without duplicates', () => {
    // M1.1 depends on M0.2 and OD1; OD1 also lists M1.1 in blocks (same edge).
    expect(graph.edges.map((e) => e.id).sort()).toEqual(['M0.1->M0.2', 'M0.2->M1.1', 'OD1->M1.1']);
  });

  it('leaves out dropped tasks, unknown references and milestone-level dependencies', () => {
    const data = fixtureResponse();
    const first = data.roadmap.milestones[0]?.tasks[1];
    const other = data.roadmap.milestones[1]?.tasks[1];
    if (!first || !other) throw new Error('fixture changed');
    first.status = 'dropped';
    other.depends = ['M9.9', 'M0'];
    const g = buildTaskGraph(data);
    expect(g.nodes.some((n) => n.id === 'M0.2')).toBe(false);
    expect(g.edges.some((e) => e.target === 'M1.2')).toBe(false);
    expect(g.edges.some((e) => e.source === 'M0.2')).toBe(false);
  });

  it('omits decisions that nothing depends on', () => {
    const data = fixtureResponse();
    data.roadmap.decisions.push({
      id: 'OD2',
      title: 'Unrelated',
      done: false,
      blocks: [],
      docs: [],
      line: 40,
    });
    expect(buildTaskGraph(data).nodes.some((n) => n.id === 'OD2')).toBe(false);
  });
});

describe('filterGraph', () => {
  it('keeps one milestone plus its direct prerequisites', () => {
    const g = filterGraph(buildTaskGraph(fixtureResponse()), 'M1');
    expect(g.nodes.map((n) => n.id).sort()).toEqual(['M0.2', 'M1.1', 'M1.2', 'OD1']);
    expect(g.edges.map((e) => e.id).sort()).toEqual(['M0.2->M1.1', 'OD1->M1.1']);
  });

  it('returns nothing for an unknown milestone', () => {
    expect(filterGraph(buildTaskGraph(fixtureResponse()), 'M9')).toEqual({ nodes: [], edges: [] });
  });
});
