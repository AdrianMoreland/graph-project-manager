import { z } from 'zod';
import { taskId, verifySpec, type VerifySpec } from './roadmap.js';

/** Stable identity of a check inside one task, used to replace its previous result. */
export function checkKey(spec: VerifySpec): string {
  switch (spec.kind) {
    case 'cmd':
      return `cmd:${spec.command}`;
    case 'file':
      return `file:${spec.path}`;
    case 'finding-absent':
      return `finding-absent:${spec.ruleId}`;
    case 'check':
      return 'check';
  }
}

export const checkStatus = z.enum(['passed', 'failed', 'skipped']);

/**
 * One run of one check. `head` and `treeFingerprint` say which state of the repository it ran
 * against (docs/architecture/roadmap-integration.md); they decide later whether it is still fresh.
 */
export const checkResult = z.object({
  taskId,
  check: verifySpec,
  /** `skipped`: the check kind cannot run yet (needs analysis); never counts as passed. */
  status: checkStatus,
  /** Null when the process did not exit normally (timeout, spawn failure) or for non-command checks. */
  exitCode: z.number().int().nullable(),
  timedOut: z.boolean(),
  durationMs: z.number().int().min(0),
  /** Last part of combined stdout and stderr, or the reason for a skip or failure. */
  outputTail: z.string(),
  head: z.string().min(1),
  treeFingerprint: z.string().min(1),
  /** ISO 8601 UTC time the check finished. */
  at: z.string().min(1),
});

/** `.gpm/verification.json`: the latest result for each (task, check). Local, never committed. */
export const verificationFile = z.object({
  schemaVersion: z.literal(1),
  results: z.array(checkResult),
});

export type CheckStatus = z.infer<typeof checkStatus>;
export type CheckResult = z.infer<typeof checkResult>;
export type VerificationFile = z.infer<typeof verificationFile>;

/**
 * A task's verification state, derived from its `verify:` checks, the latest result of each and
 * the current repository state (docs/architecture/roadmap-integration.md, "Task state").
 * - `declared`: no checks, or at least one check has no passing or failing result yet.
 * - `failed`: the latest result of any check failed, however old.
 * - `stale`: every check passed, but at least one ran against another HEAD or working tree.
 * - `verified`: ticked, every check passed against the current HEAD and working tree.
 * - `verify-ready`: as verified but not ticked; a suggestion, never an automatic change.
 */
export const taskState = z.enum(['declared', 'failed', 'stale', 'verified', 'verify-ready']);

export type TaskState = z.infer<typeof taskState>;

/** One `verify:` line of a task with its latest result; `fresh` when it ran against the current tree. */
export const checkEvidence = z.object({
  check: verifySpec,
  result: checkResult.optional(),
  fresh: z.boolean(),
});

/** A task's derived state and the evidence behind it. */
export const taskVerification = z.object({
  taskId,
  state: taskState,
  checks: z.array(checkEvidence),
});

/**
 * Verification as the viewer gets it. `missing`: `gpm verify` has not run here (every task is
 * Declared only). `invalid`: the results file exists but cannot be used; `reason` says why.
 */
export const verificationView = z.object({
  source: z.enum(['present', 'missing', 'invalid']),
  reason: z.string().optional(),
  tasks: z.array(taskVerification),
});

export type CheckEvidence = z.infer<typeof checkEvidence>;
export type TaskVerification = z.infer<typeof taskVerification>;
export type VerificationView = z.infer<typeof verificationView>;
