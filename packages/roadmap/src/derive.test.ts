import { roadmapOverview } from '@gpm/model';
import { describe, expect, it } from 'vitest';
import { deriveOverview } from './derive.js';
import { parseRoadmap } from './parse.js';

const overviewOf = (text: string) => deriveOverview(parseRoadmap(text));

describe('deriveOverview on the fixture roadmap', () => {
  // fixtures/basic.md: M0 has M0.1 done, M0.2 open (needs M0.1); M1 has a blocked and an in-progress task.
  it('picks the current milestone, next tasks, blockers and open decisions', async () => {
    const { readFileSync } = await import('node:fs');
    const { fileURLToPath } = await import('node:url');
    const text = readFileSync(
      fileURLToPath(new URL('../fixtures/basic.md', import.meta.url)),
      'utf8',
    );
    const overview = overviewOf(text);
    expect(overview.currentMilestoneId).toBe('M0');
    expect(overview.next).toEqual([]); // M0.2 is held back by OD1's blocks list
    expect(overview.milestones).toEqual([
      { id: 'M0', status: 'in-progress', done: 1, total: 2 },
      { id: 'M1', status: 'in-progress', done: 0, total: 2 },
    ]);
    expect(overview.blockers).toEqual([
      { taskId: 'M0.2', reason: 'waiting for open decision OD1', source: 'decision' },
      { taskId: 'M1.1', reason: 'waiting for OD1', source: 'status' },
    ]);
    expect(overview.openDecisions).toEqual(['OD1']);
    expect(roadmapOverview.safeParse(overview).success).toBe(true);
  });
});

const wrap = (tasks: string, decisions = '') =>
  `## Milestones\n\n### M1: A\n\n${tasks}\n\n### M2: B\n\n- [ ] **M2.1** later · P0\n\n## Open decisions\n\n${decisions}\n`;

describe('deriveOverview rules', () => {
  it('orders next tasks by priority, then document order; unprioritised last', () => {
    const o = overviewOf(
      wrap('- [ ] **M1.1** a · P2\n- [ ] **M1.2** b\n- [ ] **M1.3** c · P0\n- [ ] **M1.4** d · P2'),
    );
    expect(o.next).toEqual(['M1.3', 'M1.1', 'M1.4', 'M1.2']);
  });

  it("holds back tasks in an open decision's blocks list until it is resolved", () => {
    const decision = (mark: string) => `- [${mark}] **OD1** q\n  - blocks: M1.1`;
    const open = overviewOf(wrap('- [ ] **M1.1** a\n- [ ] **M1.2** b', decision(' ')));
    expect(open.next).toEqual(['M1.2']);
    expect(open.blockers).toEqual([
      { taskId: 'M1.1', reason: 'waiting for open decision OD1', source: 'decision' },
    ]);
    const resolved = overviewOf(wrap('- [ ] **M1.1** a', decision('x')));
    expect(resolved.next).toEqual(['M1.1']);
  });

  it('keeps tasks whose dependencies are unmet out of next', () => {
    const o = overviewOf(wrap('- [ ] **M1.1** a\n- [ ] **M1.2** b\n  - depends: M1.1'));
    expect(o.next).toEqual(['M1.1']);
  });

  it('treats a dependency on a milestone as met only when it is done', () => {
    const o = overviewOf(wrap('- [x] **M1.1** a\n- [ ] **M1.2** b', ''));
    // M2.1 depends on nothing here; check milestone dependency via a custom roadmap
    expect(o.currentMilestoneId).toBe('M1');
    const dep = overviewOf(
      '## Milestones\n### M1: A\n- [ ] **M1.1** a\n### M2: B\n- [ ] **M2.1** b\n  - depends: M1\n',
    );
    expect(dep.next).toEqual(['M1.1']);
    const done = overviewOf(
      '## Milestones\n### M1: A\n- [x] **M1.1** a\n### M2: B\n- [ ] **M2.1** b\n  - depends: M1\n',
    );
    expect(done.currentMilestoneId).toBe('M2');
    expect(done.next).toEqual(['M2.1']);
  });

  it('treats a dependency on a resolved decision as met and on an unknown ID as unmet', () => {
    const met = overviewOf(wrap('- [ ] **M1.1** a\n  - depends: OD1', '- [x] **OD1** done'));
    expect(met.next).toEqual(['M1.1']);
    const unknown = overviewOf(wrap('- [ ] **M1.1** a\n  - depends: M9.9'));
    expect(unknown.next).toEqual([]);
  });

  it('excludes dropped tasks from counts and from next, and treats them as met dependencies', () => {
    const o = overviewOf(
      wrap('- [ ] **M1.1** a\n  - status: dropped\n- [ ] **M1.2** b\n  - depends: M1.1'),
    );
    expect(o.milestones[0]).toEqual({ id: 'M1', status: 'not-started', done: 0, total: 1 });
    expect(o.next).toEqual(['M1.2']);
  });

  it('reports no current milestone when everything is done', () => {
    const o = overviewOf('## Milestones\n### M1: A\n- [x] **M1.1** a\n');
    expect(o.currentMilestoneId).toBeUndefined();
    expect(o.milestones).toEqual([{ id: 'M1', status: 'done', done: 1, total: 1 }]);
    expect(o.next).toEqual([]);
  });

  it('handles an empty roadmap', () => {
    expect(deriveOverview(parseRoadmap(''))).toEqual({
      milestones: [],
      next: [],
      blockers: [],
      openDecisions: [],
    });
  });

  it('counts a milestone with only in-progress work as in progress', () => {
    const o = overviewOf('## Milestones\n### M1: A\n- [ ] **M1.1** a\n  - status: in-progress\n');
    expect(o.milestones[0]?.status).toBe('in-progress');
  });
});
