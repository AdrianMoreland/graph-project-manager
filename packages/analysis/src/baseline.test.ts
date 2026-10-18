import { baselineFile, type Finding } from '@gpm/model';
import { describe, expect, it } from 'vitest';
import { compareToBaseline, createBaseline, packageDependencies } from './baseline.js';
import { snap } from './testing.js';

const finding = (
  fingerprint: string,
  severity: Finding['severity'] = 'error',
  ruleId = 'cycles/file',
): Finding => ({
  id: `find:${fingerprint}`,
  fingerprint,
  ruleId,
  detector: { name: 'd', version: '1' },
  severity,
  confidence: 'proven',
  assurance: 'deterministic',
  title: `title ${fingerprint}`,
  explanation: 'e',
  recommendation: 'r',
  validation: 'v',
  affected: [],
  evidence: [
    { kind: 'source-range', file: 'a.ts', startLine: 1, startCol: 1, endLine: 1, endCol: 2 },
  ],
  relations: [],
});

const s = snap({
  packages: ['a', 'b', 'c'],
  deps: [
    ['a', 'b'],
    ['b', 'c'],
  ],
  externals: [['a', 'zod']],
});

describe('packageDependencies', () => {
  it('lists internal dependencies only, sorted', () => {
    expect(packageDependencies(s)).toEqual(['pkg:a>pkg:b', 'pkg:b>pkg:c']);
  });
});

describe('createBaseline', () => {
  it('is valid, sorted, deduplicated and free of timestamps', () => {
    const b = createBaseline(
      [finding('b'), finding('a'), finding('a'), finding('c', 'warning', 'boundary/x')],
      s,
    );
    expect(baselineFile.safeParse(b).success).toBe(true);
    expect(b.findings.map((f) => f.fingerprint)).toEqual(['c', 'a', 'b']);
    expect(b.commit).toBe('abcdef1234567');
    expect(JSON.stringify(b)).not.toMatch(/20\d\d-\d\d-\d\d/);
  });

  it('gives the same file for the same input in any order', () => {
    expect(createBaseline([finding('x'), finding('y')], s)).toEqual(
      createBaseline([finding('y'), finding('x')], s),
    );
  });
});

describe('compareToBaseline', () => {
  const baseline = createBaseline([finding('old-kept'), finding('old-fixed')], s);

  it('splits findings into new, existing and resolved by fingerprint', () => {
    const c = compareToBaseline([finding('old-kept'), finding('fresh')], s, baseline);
    expect(c.new.map((f) => f.fingerprint)).toEqual(['fresh']);
    expect(c.existing.map((f) => f.fingerprint)).toEqual(['old-kept']);
    expect(c.resolved.map((f) => f.fingerprint)).toEqual(['old-fixed']);
  });

  it('treats everything as new without a baseline and reports no dependency changes', () => {
    const c = compareToBaseline([finding('a')], s, undefined);
    expect(c.new).toHaveLength(1);
    expect(c.existing).toEqual([]);
    expect(c.resolved).toEqual([]);
    expect(c.addedDependencies).toEqual([]);
  });

  it('shows an added and a removed package dependency, and ignores unchanged ones', () => {
    const later = snap({
      packages: ['a', 'b', 'c'],
      deps: [
        ['a', 'b'],
        ['a', 'c'],
      ],
    });
    const c = compareToBaseline([], later, baseline);
    expect(c.addedDependencies).toEqual(['pkg:a>pkg:c']);
    expect(c.removedDependencies).toEqual(['pkg:b>pkg:c']);
  });

  it('a finding that was fixed, dropped from the baseline and then returns is new again', () => {
    const updated = createBaseline([finding('old-kept')], s);
    const c = compareToBaseline([finding('old-kept'), finding('old-fixed')], s, updated);
    expect(c.new.map((f) => f.fingerprint)).toEqual(['old-fixed']);
  });
});
