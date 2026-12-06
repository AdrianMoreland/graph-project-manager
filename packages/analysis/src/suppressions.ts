import { daysBetween, type Finding, type Suppression, type SuppressionsFile } from '@gpm/model';
import type { Comparison } from './baseline.js';

/** Days before expiry at which `gpm check` starts listing a suppression (ADR 0007). */
export const EXPIRY_NOTICE_DAYS = 14;

export interface SuppressedFinding {
  finding: Finding;
  suppression: Suppression;
}

export interface SuppressionReview {
  /** Suppressed until their expiry date (inclusive); never fail the gate. */
  active: SuppressedFinding[];
  /** Past their expiry date: these findings count as new for the gate, baseline or not. */
  expired: SuppressedFinding[];
  /** Active entries that expire within EXPIRY_NOTICE_DAYS days. */
  expiringSoon: Suppression[];
  /** Entries that match no current finding (fixed, or the rule changed): safe to remove. */
  unused: Suppression[];
  /** Findings the gate counts: new ones without an active suppression, plus every expired one. */
  gate: Finding[];
}

/**
 * Applies `gpm.suppressions.json` to a baseline comparison on a given day (`YYYY-MM-DD`, UTC).
 * An entry matches a finding by fingerprint and rule; a rule mismatch leaves it unused.
 */
export function reviewSuppressions(
  comparison: Pick<Comparison, 'new' | 'existing'>,
  file: SuppressionsFile | undefined,
  today: string,
): SuppressionReview {
  const entries = new Map((file?.suppressions ?? []).map((s) => [s.fingerprint, s]));
  const used = new Set<string>();
  const active: SuppressedFinding[] = [];
  const expired: SuppressedFinding[] = [];

  const classify = (finding: Finding): 'active' | 'expired' | 'none' => {
    const suppression = entries.get(finding.fingerprint);
    if (!suppression || suppression.ruleId !== finding.ruleId) return 'none';
    used.add(suppression.fingerprint);
    const isExpired = daysBetween(suppression.expires, today) > 0;
    (isExpired ? expired : active).push({ finding, suppression });
    return isExpired ? 'expired' : 'active';
  };

  const gate: Finding[] = [];
  for (const f of comparison.new) if (classify(f) !== 'active') gate.push(f);
  for (const f of comparison.existing) if (classify(f) === 'expired') gate.push(f);

  const all = [...entries.values()];
  return {
    active,
    expired,
    expiringSoon: active
      .map((a) => a.suppression)
      .filter((s) => daysBetween(today, s.expires) <= EXPIRY_NOTICE_DAYS),
    unused: all.filter((s) => !used.has(s.fingerprint)),
    gate,
  };
}
