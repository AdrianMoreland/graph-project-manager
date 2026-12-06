import { taskState, verificationView, type CheckResult, type VerifySpec } from '@gpm/model';
import { describe, expect, it } from 'vitest';
import type { RepoState } from './repo-state.js';
import { deriveTaskState, deriveVerification } from './task-state.js';

const NOW: RepoState = { head: 'abc123', treeFingerprint: 'fp-now' };
const OLD: RepoState = { head: 'abc123', treeFingerprint: 'fp-before-edit' };

const TEST: VerifySpec = { kind: 'cmd', command: 'pnpm test' };
const DOC: VerifySpec = { kind: 'file', path: 'docs/a.md' };

const result = (
  check: VerifySpec,
  status: CheckResult['status'],
  repo: RepoState = NOW,
  taskId = 'M1.1',
): CheckResult => ({
  taskId,
  check,
  status,
  exitCode: check.kind === 'cmd' ? (status === 'passed' ? 0 : 1) : null,
  timedOut: false,
  durationMs: 5,
  outputTail: '',
  head: repo.head,
  treeFingerprint: repo.treeFingerprint,
  at: '2026-12-06T12:00:00.000Z',
});

const task = (done: boolean, verify: VerifySpec[] = [TEST, DOC]) => ({ id: 'M1.1', done, verify });

describe('deriveTaskState: one fixture per state', () => {
  it('declared: a ticked task with no verify lines', () => {
    expect(deriveTaskState(task(true, []), [], NOW).state).toBe('declared');
  });

  it('verified: ticked, every check passed against the current HEAD and tree', () => {
    const v = deriveTaskState(task(true), [result(TEST, 'passed'), result(DOC, 'passed')], NOW);
    expect(v.state).toBe('verified');
    expect(v.checks.map((c) => c.fresh)).toEqual([true, true]);
  });

  it('failed: the latest run of one check failed', () => {
    const v = deriveTaskState(task(true), [result(TEST, 'failed'), result(DOC, 'passed')], NOW);
    expect(v.state).toBe('failed');
  });

  it('stale: every check passed, but one ran against another working tree', () => {
    const v = deriveTaskState(
      task(true),
      [result(TEST, 'passed', OLD), result(DOC, 'passed')],
      NOW,
    );
    expect(v.state).toBe('stale');
    expect(v.checks.map((c) => c.fresh)).toEqual([false, true]);
  });

  it('verify-ready: every check passes now but the box is not ticked', () => {
    const v = deriveTaskState(task(false), [result(TEST, 'passed'), result(DOC, 'passed')], NOW);
    expect(v.state).toBe('verify-ready');
  });
});

describe('deriveTaskState rules', () => {
  it('stays declared while any check has never run', () => {
    expect(deriveTaskState(task(true), [result(TEST, 'passed')], NOW).state).toBe('declared');
  });

  it('never counts a skipped check as passed', () => {
    const v = deriveTaskState(task(true), [result(TEST, 'passed'), result(DOC, 'skipped')], NOW);
    expect(v.state).toBe('declared');
  });

  it('keeps an old failure: failed is reported however stale the run is', () => {
    const v = deriveTaskState(
      task(true),
      [result(TEST, 'failed', OLD), result(DOC, 'passed')],
      NOW,
    );
    expect(v.state).toBe('failed');
  });

  it('marks a run against another HEAD stale even when the fingerprint matches', () => {
    const otherHead: RepoState = { head: 'def456', treeFingerprint: NOW.treeFingerprint };
    const v = deriveTaskState(
      task(true),
      [result(TEST, 'passed', otherHead), result(DOC, 'passed')],
      NOW,
    );
    expect(v.state).toBe('stale');
  });

  it('reports an unticked task with old passes as stale, not verify-ready', () => {
    const v = deriveTaskState(
      task(false),
      [result(TEST, 'passed', OLD), result(DOC, 'passed')],
      NOW,
    );
    expect(v.state).toBe('stale');
  });

  it('ignores results of other tasks and of checks no longer listed', () => {
    const removed: VerifySpec = { kind: 'cmd', command: 'pnpm old-test' };
    const v = deriveTaskState(
      task(true, [TEST]),
      [result(TEST, 'failed', NOW, 'M1.2'), result(removed, 'failed'), result(TEST, 'passed')],
      NOW,
    );
    expect(v.state).toBe('verified');
    expect(v.checks).toHaveLength(1);
  });

  it('lists every verify line in order, with no result for checks never run', () => {
    const v = deriveTaskState(task(false), [result(DOC, 'passed')], NOW);
    expect(v.checks.map((c) => c.check)).toEqual([TEST, DOC]);
    expect(v.checks[0]).toEqual({ check: TEST, fresh: false });
  });

  it('only returns states the model defines', () => {
    const v = deriveTaskState(task(true), [], NOW);
    expect(taskState.safeParse(v.state).success).toBe(true);
  });
});

describe('deriveVerification', () => {
  const tasks = [task(true), { id: 'M1.2', done: false, verify: [] }];

  it('leaves every task declared when gpm verify has not run', () => {
    const v = deriveVerification(tasks, { kind: 'missing' });
    expect(v.source).toBe('missing');
    expect(v.tasks.map((t) => t.state)).toEqual(['declared', 'declared']);
  });

  it('reports an unusable results file and does not guess', () => {
    const v = deriveVerification(tasks, { kind: 'invalid', reason: 'bad json' });
    expect(v).toMatchObject({ source: 'invalid', reason: 'bad json' });
    expect(v.tasks.every((t) => t.state === 'declared')).toBe(true);
  });

  it('derives each task from the results file and the current repository', () => {
    const file = {
      schemaVersion: 1 as const,
      results: [result(TEST, 'passed'), result(DOC, 'passed')],
    };
    const v = deriveVerification(tasks, { kind: 'ok', file }, NOW);
    expect(v.source).toBe('present');
    expect(v.tasks.map((t) => [t.taskId, t.state])).toEqual([
      ['M1.1', 'verified'],
      ['M1.2', 'declared'],
    ]);
    expect(verificationView.safeParse(v).success).toBe(true);
  });
});
