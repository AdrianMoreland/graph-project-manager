import { finding, gpmConfig, type Boundaries } from '@gpm/model';
import { describe, expect, it } from 'vitest';
import { analyzeSnapshot } from './analyze.js';
import { detectBoundaries, groupOf } from './boundaries.js';
import { snap } from './testing.js';

const config = (rules: unknown[], groups?: Record<string, string[]>): Boundaries => {
  const parsed = gpmConfig.parse({
    boundaries: {
      groups: groups ?? { web: ['packages/web'], core: ['packages/core'], util: ['packages/util'] },
      rules,
    },
  }).boundaries;
  if (!parsed) throw new Error('config');
  return parsed;
};

const W = 'packages/web/src/page.ts';
const C = 'packages/core/src/index.ts';
const U = 'packages/util/src/index.ts';
const files: [string, string][] = [
  [W, 'web'],
  [C, 'core'],
  [U, 'util'],
];

describe('groupOf', () => {
  const groups = { all: ['packages'], core: ['packages/core'], docs: ['docs/'] };
  it('uses the longest matching prefix and respects directory boundaries', () => {
    expect(groupOf('packages/core/src/a.ts', groups)).toBe('core');
    expect(groupOf('packages/web/src/a.ts', groups)).toBe('all');
    expect(groupOf('packages/core-extra/a.ts', groups)).toBe('all');
    expect(groupOf('docs/a.md', groups)).toBe('docs');
    expect(groupOf('other/a.ts', groups)).toBeUndefined();
  });
});

describe('forbid', () => {
  const rule = { kind: 'forbid', from: 'web', to: ['core'], reason: 'The web app talks HTTP.' };

  it('reports a forbidden import with the rule, the reason and the import line as evidence', () => {
    const s = snap({ files, imports: [[W, C, { line: 4 }]] });
    const { findings, violationsPerRule } = detectBoundaries(s, config([rule]));
    expect(violationsPerRule).toEqual([1]);
    const [f] = findings;
    expect(f).toMatchObject({
      ruleId: 'boundary/forbidden-dependency',
      severity: 'error',
      confidence: 'proven',
      assurance: 'deterministic',
      affected: [`file:${W}`, `file:${C}`],
    });
    expect(f?.explanation).toContain('The web app talks HTTP.');
    expect(f?.explanation).toContain('boundaries.rules[0] (forbid)');
    expect(f?.evidence[0]).toMatchObject({ file: W, startLine: 4 });
  });

  it('is silent for imports the rule does not cover', () => {
    const s = snap({
      files,
      imports: [
        [W, U],
        [C, W],
        [U, C],
      ],
    });
    expect(detectBoundaries(s, config([rule])).findings).toEqual([]);
  });

  it('catches a package-level import of a forbidden group', () => {
    const s = snap({ files, packages: ['core'] });
    s.edges.push({
      id: 'imports:web->pkg:core:static',
      type: 'imports',
      from: `file:${W}`,
      to: 'pkg:core',
      origin: 'inferred',
      assurance: 'deterministic',
      extractor: 't',
      attributes: { kind: 'static', typeOnly: false },
      evidence: [
        { kind: 'source-range', file: W, startLine: 2, startCol: 1, endLine: 2, endCol: 9 },
      ],
    });
    expect(detectBoundaries(s, config([rule])).findings).toHaveLength(1);
  });

  it('merges several imports between the same two files into one finding', () => {
    const s = snap({
      files,
      imports: [
        [W, C, { line: 1 }],
        [W, C, { line: 9, kind: 'dynamic' }],
      ],
    });
    const { findings } = detectBoundaries(s, config([rule]));
    expect(findings).toHaveLength(1);
    expect(findings[0]?.evidence.map((e) => e.startLine)).toEqual([1, 9]);
  });

  it('honours a lower severity and mentions type-only imports', () => {
    const s = snap({ files, imports: [[W, C, { typeOnly: true }]] });
    const [f] = detectBoundaries(s, config([{ ...rule, severity: 'warning' }])).findings;
    expect(f?.severity).toBe('warning');
    expect(f?.explanation).toContain('type-only');
  });
});

describe('allow-only', () => {
  const rule = { kind: 'allow-only', from: 'core', to: [] };

  it('allows the own group and flags every other group', () => {
    const s = snap({
      files: [...files, ['packages/core/src/other.ts', 'core']],
      imports: [
        [C, 'packages/core/src/other.ts'],
        [C, U, { line: 2 }],
        [C, W, { line: 3 }],
      ],
    });
    const { findings } = detectBoundaries(s, config([rule]));
    expect(findings.map((f) => f.affected[1]).sort()).toEqual([`file:${U}`, `file:${W}`].sort());
    expect(findings[0]?.explanation).toContain('may only import from "core"');
  });

  it('allows the listed groups', () => {
    const s = snap({
      files,
      imports: [
        [W, C],
        [W, U],
      ],
    });
    expect(
      detectBoundaries(s, config([{ kind: 'allow-only', from: 'web', to: ['core', 'util'] }]))
        .findings,
    ).toEqual([]);
    expect(
      detectBoundaries(s, config([{ kind: 'allow-only', from: 'web', to: ['core'] }])).findings,
    ).toHaveLength(1);
  });

  it('ignores imports of files outside every group', () => {
    const s = snap({
      files: [...files, ['scripts/tool.ts', 'web']],
      imports: [[C, 'scripts/tool.ts']],
    });
    expect(detectBoundaries(s, config([rule])).findings).toEqual([]);
  });
});

describe('public-api', () => {
  const rule = { kind: 'public-api' };
  const pk = (name: string, ...paths: string[]): [string, string][] =>
    paths.map((p) => [`packages/${name}/${p}`, name]);

  it('flags an import that reaches past the entry file of another package', () => {
    const s = snap({
      files: [...pk('app', 'src/main.ts'), ...pk('core', 'src/index.ts', 'src/internal.ts')],
      imports: [
        ['packages/app/src/main.ts', 'packages/core/src/index.ts'],
        ['packages/app/src/main.ts', 'packages/core/src/internal.ts', { line: 7 }],
      ],
    });
    const { findings } = detectBoundaries(
      s,
      config([rule], { app: ['packages/app'], core: ['packages/core'] }),
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      ruleId: 'boundary/deep-import',
      title: expect.stringContaining('internal.ts'),
    });
    expect(findings[0]?.explanation).toContain('packages/core/src/index.ts');
  });

  it('does not flag imports inside one package', () => {
    const s = snap({
      files: pk('core', 'src/index.ts', 'src/a.ts', 'src/b.ts'),
      imports: [['packages/core/src/a.ts', 'packages/core/src/b.ts']],
    });
    expect(detectBoundaries(s, config([rule], { core: ['packages/core'] })).findings).toEqual([]);
  });

  it('skips packages that have no entry file, and honours configured entries', () => {
    const noEntry = snap({
      files: [...pk('app', 'src/main.ts'), ...pk('lib', 'src/a.ts')],
      imports: [['packages/app/src/main.ts', 'packages/lib/src/a.ts']],
    });
    expect(detectBoundaries(noEntry, config([rule], { app: ['packages/app'] })).findings).toEqual(
      [],
    );
    const configured = detectBoundaries(
      noEntry,
      config([{ kind: 'public-api', entries: { lib: ['packages/lib/src/main.ts'] } }], {
        app: ['packages/app'],
      }),
    );
    expect(configured.findings).toHaveLength(1);
  });
});

describe('analysis as a whole', () => {
  it('returns nothing without boundaries and reports counts per rule', () => {
    const s = snap({ files, imports: [[W, C]] });
    expect(detectBoundaries(s, undefined)).toEqual({ findings: [], violationsPerRule: [] });
    const result = analyzeSnapshot(
      s,
      config([
        { kind: 'forbid', from: 'web', to: ['core'] },
        { kind: 'forbid', from: 'util', to: ['web'] },
      ]),
    );
    expect(result.violationsPerRule).toEqual([1, 0]);
  });

  it('combines cycles and boundary findings in a stable order, all valid against the contract', () => {
    const s = snap({
      files,
      imports: [
        [W, C],
        [C, W],
      ],
    });
    const { findings } = analyzeSnapshot(
      s,
      config([{ kind: 'forbid', from: 'web', to: ['core'] }]),
    );
    expect(findings.map((f) => f.ruleId)).toEqual(['boundary/forbidden-dependency', 'cycles/file']);
    for (const f of findings) expect(finding.safeParse(f).success).toBe(true);
  });

  it('keeps a boundary finding stable when the import moves within its file', () => {
    const a = detectBoundaries(
      snap({ files, imports: [[W, C, { line: 1 }]] }),
      config([{ kind: 'forbid', from: 'web', to: ['core'] }]),
    );
    const b = detectBoundaries(
      snap({ files, imports: [[W, C, { line: 30 }]] }),
      config([{ kind: 'forbid', from: 'web', to: ['core'] }]),
    );
    expect(a.findings[0]?.fingerprint).toBe(b.findings[0]?.fingerprint);
  });
});
