import {
  checkKey,
  type CheckEvidence,
  type CheckResult,
  type RoadmapTask,
  type TaskState,
  type TaskVerification,
  type VerificationView,
} from '@gpm/model';
import type { RepoState } from './repo-state.js';
import type { ReadOutcome } from './verification-file.js';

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

  const checks: CheckEvidence[] = task.verify.map((check) => {
    const result = latest.get(checkKey(check));
    return result ? { check, result, fresh: isFresh(result, repo) } : { check, fresh: false };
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

/** Stands in for the repository when there are no results to compare against. */
const NO_RESULTS_REPO: RepoState = { head: 'unknown', treeFingerprint: 'none' };

/**
 * Derives every task's state from the outcome of reading `.gpm/verification.json`. A missing or
 * invalid file leaves every task Declared only; `repo` is only consulted when results exist.
 */
export function deriveVerification(
  tasks: readonly Pick<RoadmapTask, 'id' | 'done' | 'verify'>[],
  outcome: ReadOutcome,
  repo: RepoState = NO_RESULTS_REPO,
): VerificationView {
  const results = outcome.kind === 'ok' ? outcome.file.results : [];
  const derived = tasks.map((t) => deriveTaskState(t, results, repo));
  if (outcome.kind === 'ok') return { source: 'present', tasks: derived };
  if (outcome.kind === 'missing') return { source: 'missing', tasks: derived };
  return { source: 'invalid', reason: outcome.reason, tasks: derived };
}
