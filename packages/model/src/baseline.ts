import { z } from 'zod';

export const baselineFinding = z.object({
  /** Identity: the finding's fingerprint, stable across edits elsewhere in a file. */
  fingerprint: z.string().min(1),
  /** Kept so a person reading the file can tell what was accepted. */
  ruleId: z.string().min(1),
  severity: z.enum(['error', 'warning', 'info']),
  title: z.string().min(1),
});

/**
 * `gpm.baseline.json`, tracked in git: the findings and package dependencies that were accepted at
 * one point in time. Findings absent from it are `new`; entries no longer found are `resolved`.
 * It holds no timestamps so that updating it produces a minimal diff.
 */
export const baselineFile = z.object({
  schemaVersion: z.literal(1),
  /** Commit the baseline was taken at, for people; never used to decide anything. */
  commit: z.string().min(1),
  findings: z.array(baselineFinding),
  /** Internal package dependencies as `pkg:from>pkg:to`, sorted. */
  dependencies: z.array(z.string().min(1)),
});

export type BaselineFinding = z.infer<typeof baselineFinding>;
export type BaselineFile = z.infer<typeof baselineFile>;
