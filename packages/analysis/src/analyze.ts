import type { Boundaries, Finding, Snapshot } from '@gpm/model';
import { detectBoundaries } from './boundaries.js';
import { detectCycles } from './cycles.js';

export interface Analysis {
  findings: Finding[];
  /** Violations per configured boundary rule, in rule order. */
  violationsPerRule: number[];
}

/** Runs every detector. The one place the CLI and the report get their findings from. */
export function analyzeSnapshot(snapshot: Snapshot, boundaries?: Boundaries): Analysis {
  const boundary = detectBoundaries(snapshot, boundaries);
  const findings = [...detectCycles(snapshot), ...boundary.findings].sort(
    (a, b) => a.ruleId.localeCompare(b.ruleId) || a.id.localeCompare(b.id),
  );
  return { findings, violationsPerRule: boundary.violationsPerRule };
}
