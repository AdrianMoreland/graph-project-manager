import { roadmapResponse, type RoadmapResponse } from '@gpm/model';

/**
 * Mirrors what the server derives for a small two-milestone roadmap:
 * M0 (M0.1 done, M0.2 open) and M1 (M1.1 blocked on OD1, M1.2 in progress).
 */
export function fixtureResponse(overrides: Partial<RoadmapResponse> = {}): RoadmapResponse {
  return roadmapResponse.parse({
    file: 'roadmap.md',
    roadmap: {
      milestones: [
        {
          id: 'M0',
          title: 'Skeleton',
          detail: 'full',
          stage: 'first executable version',
          delivers: 'a green monorepo',
          line: 3,
          tasks: [
            {
              id: 'M0.1',
              milestoneId: 'M0',
              title: 'Workspace',
              done: true,
              priority: 'P0',
              size: 'S',
              depends: [],
              accept: 'install succeeds',
              verify: [{ kind: 'cmd', command: 'pnpm install --frozen-lockfile' }],
              docs: [],
              line: 8,
            },
            {
              id: 'M0.2',
              milestoneId: 'M0',
              title: 'Tooling',
              done: false,
              priority: 'P1',
              size: 'M',
              depends: ['M0.1'],
              accept: 'lint and tests run',
              verify: [],
              docs: ['docs/ENGINEERING.md'],
              line: 11,
            },
          ],
        },
        {
          id: 'M1',
          title: 'Viewer',
          detail: 'outline',
          line: 15,
          tasks: [
            {
              id: 'M1.1',
              milestoneId: 'M1',
              title: 'Blocked thing',
              done: false,
              depends: ['M0.2', 'OD1'],
              verify: [],
              docs: [],
              status: 'blocked',
              blocked: 'waiting for OD1',
              line: 18,
            },
            {
              id: 'M1.2',
              milestoneId: 'M1',
              title: 'Working on it',
              done: false,
              depends: [],
              verify: [],
              docs: [],
              status: 'in-progress',
              line: 22,
            },
          ],
        },
      ],
      decisions: [
        { id: 'OD1', title: 'Pick a CI host', done: false, blocks: ['M1.1'], docs: [], line: 30 },
      ],
      issues: [],
    },
    overview: {
      currentMilestoneId: 'M0',
      milestones: [
        { id: 'M0', status: 'in-progress', done: 1, total: 2 },
        { id: 'M1', status: 'in-progress', done: 0, total: 2 },
      ],
      next: ['M0.2'],
      blockers: [{ taskId: 'M1.1', reason: 'waiting for OD1', source: 'status' }],
      openDecisions: ['OD1'],
    },
    lint: [],
    ...overrides,
  });
}
