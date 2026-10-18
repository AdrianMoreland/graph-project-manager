import type { BaselineFile, BaselineFinding, Finding, Snapshot } from '@gpm/model';

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Internal package dependencies of a snapshot as sorted `from>to` strings. */
export function packageDependencies(snapshot: Snapshot): string[] {
  const packages = new Set(snapshot.entities.filter((e) => e.type === 'package').map((e) => e.id));
  return snapshot.edges
    .filter((e) => e.type === 'depends_on' && packages.has(e.from) && packages.has(e.to))
    .map((e) => `${e.from}>${e.to}`)
    .sort(cmp);
}

/** What `gpm baseline update` writes: today's findings and dependencies, sorted and free of timestamps. */
export function createBaseline(findings: readonly Finding[], snapshot: Snapshot): BaselineFile {
  const seen = new Set<string>();
  const entries: BaselineFinding[] = [];
  for (const f of findings) {
    if (seen.has(f.fingerprint)) continue;
    seen.add(f.fingerprint);
    entries.push({
      fingerprint: f.fingerprint,
      ruleId: f.ruleId,
      severity: f.severity,
      title: f.title,
    });
  }
  entries.sort((a, b) => cmp(a.ruleId, b.ruleId) || cmp(a.fingerprint, b.fingerprint));
  return {
    schemaVersion: 1,
    commit: snapshot.revision.commit,
    findings: entries,
    dependencies: packageDependencies(snapshot),
  };
}

export interface Comparison {
  /** Not in the baseline: introduced since it was taken. */
  new: Finding[];
  /** In the baseline and still present: accepted. */
  existing: Finding[];
  /** In the baseline but gone: fixed since. */
  resolved: BaselineFinding[];
  addedDependencies: string[];
  removedDependencies: string[];
}

/**
 * Classifies findings against a baseline by fingerprint. A finding that was fixed and later
 * returns is `new` again, because the baseline no longer lists it once it has been updated.
 * Without a baseline everything is new.
 */
export function compareToBaseline(
  findings: readonly Finding[],
  snapshot: Snapshot,
  baseline: BaselineFile | undefined,
): Comparison {
  const accepted = new Map((baseline?.findings ?? []).map((f) => [f.fingerprint, f]));
  const current = new Set(findings.map((f) => f.fingerprint));
  const deps = packageDependencies(snapshot);
  const before = new Set(baseline?.dependencies ?? []);
  const now = new Set(deps);
  return {
    new: findings.filter((f) => !accepted.has(f.fingerprint)),
    existing: findings.filter((f) => accepted.has(f.fingerprint)),
    resolved: [...accepted.values()].filter((f) => !current.has(f.fingerprint)),
    addedDependencies: baseline ? deps.filter((d) => !before.has(d)) : [],
    removedDependencies: baseline ? [...before].filter((d) => !now.has(d)).sort(cmp) : [],
  };
}
