import {
  roadmapResponse,
  type CheckResult,
  type ExploreEgo,
  type ExploreIndex,
  type RoadmapResponse,
  type TaskState,
} from '@gpm/model';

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

/** The fixture with results from `gpm verify`: M0.1's one check ran with `status`, fresh or not. */
export function fixtureWithResult(
  state: TaskState,
  status: CheckResult['status'],
  fresh: boolean,
  outputTail = '',
): RoadmapResponse {
  const check = { kind: 'cmd' as const, command: 'pnpm install --frozen-lockfile' };
  return fixtureResponse({
    verification: {
      source: 'present',
      tasks: [
        {
          taskId: 'M0.1',
          state,
          checks: [
            {
              check,
              fresh,
              result: {
                taskId: 'M0.1',
                check,
                status,
                exitCode: status === 'passed' ? 0 : 1,
                timedOut: false,
                durationMs: 1234,
                outputTail,
                head: 'abc',
                treeFingerprint: 'fp',
                at: '2026-12-06T12:00:00.000Z',
              },
            },
          ],
        },
        { taskId: 'M0.2', state: 'declared', checks: [] },
      ],
    },
  });
}

const snapshot = {
  commit: 'abc1234',
  dirty: false,
  contentHash: 'h',
  stale: false,
  changedFiles: [],
};

/** A small scan: one package, two files, a database model and one new cycle finding. */
export function fixtureIndex(): ExploreIndex {
  return {
    state: 'ready',
    snapshot,
    baseline: true,
    entities: [
      { id: 'pkg:api', type: 'package', label: 'api', package: null },
      {
        id: 'file:apps/api/src/orders/orders.service.ts',
        type: 'file',
        label: 'apps/api/src/orders/orders.service.ts',
        package: 'pkg:api',
      },
      {
        id: 'file:apps/api/src/orders.ts',
        type: 'file',
        label: 'apps/api/src/orders.ts',
        package: 'pkg:api',
      },
      { id: 'db:Order', type: 'db_model', label: 'Order', package: null },
    ],
    findings: [
      {
        id: 'find:cycle:orders',
        fingerprint: 'f1',
        ruleId: 'cycle/value',
        severity: 'error',
        confidence: 'proven',
        assurance: 'deterministic',
        status: 'new',
        title: 'Import cycle between orders and pricing',
        explanation: 'e',
        recommendation: 'r',
        validation: 'v',
        affected: ['file:apps/api/src/orders.ts'],
        evidence: [
          {
            kind: 'source-range',
            file: 'apps/api/src/orders.ts',
            startLine: 3,
            startCol: 1,
            endLine: 3,
            endCol: 30,
            text: "import { price } from './pricing';",
          },
        ],
      },
    ],
  };
}

/** The ego graph of apps/api/src/orders.ts at depth 1: main.ts uses it, it uses pricing.ts. */
export function fixtureEgo(overrides: Partial<ExploreEgo> = {}): ExploreEgo {
  return {
    snapshot: { commit: 'abc1234', dirty: false, contentHash: 'h', stale: false, changedFiles: [] },
    focus: 'file:apps/api/src/orders.ts',
    depth: 1,
    direction: 'both',
    collapsed: false,
    groupBy: 'none',
    entities: 3,
    relationships: 2,
    nodes: [
      {
        id: 'file:apps/api/src/main.ts',
        type: 'file',
        label: 'apps/api/src/main.ts',
        layer: -1,
        x: -280,
        y: 0,
        members: 1,
      },
      {
        id: 'file:apps/api/src/orders.ts',
        type: 'file',
        label: 'apps/api/src/orders.ts',
        layer: 0,
        x: 0,
        y: 0,
        members: 1,
      },
      {
        id: 'file:apps/api/src/pricing.ts',
        type: 'file',
        label: 'apps/api/src/pricing.ts',
        layer: 1,
        x: 280,
        y: 0,
        members: 1,
      },
    ],
    edges: [
      {
        from: 'file:apps/api/src/main.ts',
        to: 'file:apps/api/src/orders.ts',
        count: 1,
        typeOnly: false,
      },
      {
        from: 'file:apps/api/src/orders.ts',
        to: 'file:apps/api/src/pricing.ts',
        count: 1,
        typeOnly: true,
      },
    ],
    blast: {
      files: [{ path: 'apps/api/src/main.ts', distance: 1 }],
      packages: ['pkg:api'],
      endpoints: 0,
    },
    ...overrides,
  };
}
