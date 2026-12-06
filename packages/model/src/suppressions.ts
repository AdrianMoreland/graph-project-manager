import { z } from 'zod';

/** A calendar day in UTC, `YYYY-MM-DD`. */
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'expected a date as YYYY-MM-DD')
  .refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && toDate(d) === d, 'not a real date');

function toDate(d: string): string {
  return new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10);
}

/** Days from `a` to `b` (both `YYYY-MM-DD`). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** The longest an accepted risk may last before someone decides again (ADR 0007). */
export const MAX_SUPPRESSION_DAYS = 365;

export const suppression = z
  .object({
    /** The finding's identity, as in the baseline. */
    fingerprint: z.string().min(1),
    /** Kept for readers; must match the finding's rule when applied. */
    ruleId: z.string().min(1),
    reason: z.string().trim().min(1),
    by: z.string().trim().min(1),
    since: isoDate,
    expires: isoDate,
  })
  .refine((s) => daysBetween(s.since, s.expires) > 0, {
    message: 'expires must be after since',
    path: ['expires'],
  })
  .refine((s) => daysBetween(s.since, s.expires) <= MAX_SUPPRESSION_DAYS, {
    message: `expires must be at most ${MAX_SUPPRESSION_DAYS} days after since`,
    path: ['expires'],
  });

/** `gpm.suppressions.json`, tracked in git: findings accepted on purpose, each with an expiry. */
export const suppressionsFile = z
  .object({
    schemaVersion: z.literal(1),
    suppressions: z.array(suppression),
  })
  .refine((f) => new Set(f.suppressions.map((s) => s.fingerprint)).size === f.suppressions.length, {
    message: 'each fingerprint may appear only once',
    path: ['suppressions'],
  });

export type Suppression = z.infer<typeof suppression>;
export type SuppressionsFile = z.infer<typeof suppressionsFile>;
