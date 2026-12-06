import { repoPath, type Evidence, type Finding, type KnipReport, type Snapshot } from '@gpm/model';
import { fingerprint } from './fingerprint.js';

export const DEAD_CODE_DETECTOR = { name: 'knip-import', version: '0.1.0' } as const;

type Kind = 'unused-file' | 'unused-export' | 'unused-type' | 'unused-dependency';

const COPY: Record<
  Kind,
  { severity: Finding['severity']; noun: string; recommendation: string; validation: string }
> = {
  'unused-file': {
    severity: 'warning',
    noun: 'file',
    recommendation:
      'Delete the file, or add it as an entry point in the knip configuration if something outside the code base loads it.',
    validation:
      'Search the repository, build configuration and scripts for the file name; if nothing loads it, it is dead.',
  },
  'unused-export': {
    severity: 'info',
    noun: 'export',
    recommendation:
      'Remove the export, or keep it and add it to the knip configuration if it is public API.',
    validation:
      'Search for the exported name across the repository, including dynamic and string-based uses.',
  },
  'unused-type': {
    severity: 'info',
    noun: 'exported type',
    recommendation: 'Remove the type, or keep it if it is part of a published API.',
    validation: 'Search for the type name across the repository, including declaration files.',
  },
  'unused-dependency': {
    severity: 'warning',
    noun: 'dependency',
    recommendation:
      'Remove the dependency from package.json after checking that nothing loads it by name.',
    validation: 'Search the repository and its configuration files for the package name.',
  },
};

export interface KnipIngest {
  findings: Finding[];
  /** Entries left out because their path is not a repo-relative POSIX path. */
  skipped: number;
}

/**
 * Turns a knip report into findings (`dead-code/*`). gpm has no dead-code detector of its own: these
 * are another tool's claims, so every finding is `heuristic` with `medium` confidence, and knip's
 * known blind spots (dynamic loading, string-based references, framework conventions) apply.
 */
export function ingestKnip(report: KnipReport, snapshot: Snapshot): KnipIngest {
  const files = new Set(snapshot.entities.flatMap((e) => (e.type === 'file' ? [e.path] : [])));
  const byFingerprint = new Map<string, Finding>();
  let skipped = 0;

  const add = (
    kind: Kind,
    file: string,
    name: string,
    line: number | undefined,
    col: number | undefined,
  ) => {
    if (!repoPath.safeParse(file).success) {
      skipped++;
      return;
    }
    const ruleId = `dead-code/${kind}`;
    const copy = COPY[kind];
    const fp = fingerprint(ruleId, [`file:${file}`, name]);
    if (byFingerprint.has(fp)) return;
    const startLine = line ?? 1;
    const startCol = col ?? 1;
    const evidence: Evidence = {
      kind: 'source-range',
      file,
      startLine,
      startCol,
      endLine: startLine,
      endCol: startCol + (kind === 'unused-file' ? 1 : name.length),
    };
    const what = kind === 'unused-file' ? file : `${name} in ${file}`;
    const outside = kind !== 'unused-file' && !files.has(file) && !file.endsWith('package.json');
    byFingerprint.set(fp, {
      id: `find:${fp}`,
      fingerprint: fp,
      ruleId,
      detector: DEAD_CODE_DETECTOR,
      severity: copy.severity,
      confidence: 'medium',
      assurance: 'heuristic',
      title: `Unused ${copy.noun}: ${what}`,
      explanation: `knip reports ${what} as unused. This comes from a static reachability analysis by another tool, not from gpm, so code loaded dynamically or by convention can be reported wrongly.${
        outside ? ' The file is not in the scanned snapshot.' : ''
      }`,
      recommendation: copy.recommendation,
      validation: copy.validation,
      affected: [`file:${file}`],
      evidence: [evidence],
      relations: [],
    });
  };

  for (const file of report.files) add('unused-file', file, file, undefined, undefined);
  for (const issue of report.issues) {
    for (const item of issue.files) add('unused-file', issue.file, item.name, undefined, undefined);
    for (const item of issue.exports)
      add('unused-export', issue.file, item.name, item.line, item.col);
    for (const item of issue.types) add('unused-type', issue.file, item.name, item.line, item.col);
    for (const item of [...issue.dependencies, ...issue.devDependencies])
      add('unused-dependency', issue.file, item.name, item.line, item.col);
  }
  return {
    findings: [...byFingerprint.values()].sort(
      (a, b) => a.ruleId.localeCompare(b.ruleId) || a.id.localeCompare(b.id),
    ),
    skipped,
  };
}
