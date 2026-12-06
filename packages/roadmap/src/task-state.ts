import {
  checkKey,
  type CheckResult,
  type RoadmapTask,
  type TaskState,
  type VerifySpec,
} from '@gpm/model';
import type { RepoState } from './repo-state.js';

/** One `verify:` line of a task with its latest recorded result, if any. */
export interface CheckEvidence {
  spec: VerifySpec;
  /** Latest result for this exact check; undefined when it never ran. */
  result?: CheckResult;
  /** The result ran against the current HEAD and working tree. False when there is no result. */
  fresh: boolean;
}

export interface TaskVerification {
  taskId: string;
  state: TaskState;
  checks: CheckEvidence[];
}

const isFresh = (result: CheckResult, repo: RepoState) =>
  result.head === repo.head && result.treeFingerprint === repo.treeFingerprint;

/**
 * Derives a task's verification state (ADR 0003). Only results for the task's current `verify:`
 * lines count: a result for a check that was since removed or edited is ignored. `skipped`
 * never counts as passed. Failed wins over everything, then missing evidence, then freshness.
 */
export function deriveTaskState(
  task: Pick<RoadmapTask, 'id' | 'done' | 'verify'>,
  results: readonly CheckResult[],
  repo: RepoState,
): TaskVerification {
  const latest = new Map<string, CheckResult>();
  for (const r of results) {
    if (r.taskId === task.id) latest.set(checkKey(r.check), r);
  }

  const checks: CheckEvidence[] = task.verify.map((spec) => {
    const result = latest.get(checkKey(spec));
    return result ? { spec, result, fresh: isFresh(result, repo) } : { spec, fresh: false };
  });

  return { taskId: task.id, state: stateOf(task.done, checks), checks };
}

function stateOf(done: boolean, checks: readonly CheckEvidence[]): TaskState {
  if (checks.length === 0) return 'declared';
  if (checks.some((c) => c.result?.status === 'failed')) return 'failed';
  if (checks.some((c) => c.result?.status !== 'passed')) return 'declared';
  if (checks.some((c) => !c.fresh)) return 'stale';
  return done ? 'verified' : 'verify-ready';
}
