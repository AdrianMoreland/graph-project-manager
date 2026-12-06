import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { finding, knipReport } from '@gpm/model';
import { describe, expect, it } from 'vitest';
import { ingestKnip } from './dead-code.js';
import { snap } from './testing.js';

/** Real output of `knip --reporter json` (knip 6.42.1) on a three-file project. */
const demo = knipReport.parse(
  JSON.parse(
    readFileSync(fileURLToPath(new URL('../test-data/knip-demo.json', import.meta.url)), 'utf8'),
  ),
);
const snapshot = snap({
  files: [
    ['src/orphan.ts', 'root'],
    ['src/lib.ts', 'root'],
    ['src/index.ts', 'root'],
  ],
});

describe('ingestKnip with a knip 5 report', () => {
  /** Real output of `knip --reporter json` (knip 5.88.1): unused files sit in a top-level `files` list. */
  const knip5 = knipReport.parse(
    JSON.parse(
      readFileSync(fileURLToPath(new URL('../test-data/knip5-demo.json', import.meta.url)), 'utf8'),
    ),
  );

  it('reads the unused files from the top-level list as well as the unused export', () => {
    const { findings, skipped } = ingestKnip(knip5, snapshot);
    expect(skipped).toBe(0);
    expect(findings.map((f) => `${f.ruleId} ${f.evidence[0]?.file}`)).toEqual([
      'dead-code/unused-export src/lib.ts',
      'dead-code/unused-file src/orphan.ts',
    ]);
  });
});

describe('ingestKnip', () => {
  it('turns the unused file, export and dependency into heuristic findings with evidence', () => {
    const { findings, skipped } = ingestKnip(demo, snapshot);
    expect(skipped).toBe(0);
    expect(findings.map((f) => f.ruleId)).toEqual([
      'dead-code/unused-dependency',
      'dead-code/unused-export',
      'dead-code/unused-file',
    ]);
    for (const f of findings) {
      expect(finding.safeParse(f).success).toBe(true);
      expect(f.assurance).toBe('heuristic');
      expect(f.confidence).toBe('medium');
    }
    const exp = findings.find((f) => f.ruleId === 'dead-code/unused-export');
    expect(exp?.title).toBe('Unused export: dead in src/lib.ts');
    expect(exp?.evidence[0]).toMatchObject({
      file: 'src/lib.ts',
      startLine: 2,
      startCol: 14,
      endCol: 18,
    });
    const file = findings.find((f) => f.ruleId === 'dead-code/unused-file');
    expect(file?.evidence[0]).toMatchObject({ file: 'src/orphan.ts', startLine: 1 });
    expect(findings.find((f) => f.ruleId === 'dead-code/unused-dependency')?.title).toContain(
      'left-pad',
    );
  });

  it('reports nothing for an empty report', () => {
    expect(ingestKnip(knipReport.parse({ issues: [] }), snapshot).findings).toEqual([]);
  });

  it('is stable: same report, same fingerprints, whatever the order', () => {
    const reversed = knipReport.parse({ issues: [...demo.issues].reverse() });
    expect(ingestKnip(reversed, snapshot).findings.map((f) => f.fingerprint)).toEqual(
      ingestKnip(demo, snapshot).findings.map((f) => f.fingerprint),
    );
  });

  it('skips entries whose path is not repo-relative and counts them', () => {
    const report = knipReport.parse({
      issues: [{ file: '../outside.ts', exports: [{ name: 'x', line: 1, col: 1 }] }],
    });
    expect(ingestKnip(report, snapshot)).toEqual({ findings: [], skipped: 1 });
  });

  it('accepts a report with extra keys and missing lists', () => {
    const report = knipReport.parse({
      issues: [{ file: 'src/a.ts', somethingNew: [1], types: [{ name: 'T', line: 3, col: 1 }] }],
    });
    const { findings } = ingestKnip(report, snapshot);
    expect(findings.map((f) => f.ruleId)).toEqual(['dead-code/unused-type']);
  });
});
