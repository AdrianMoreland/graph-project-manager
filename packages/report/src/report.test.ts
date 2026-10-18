import { analyzeSnapshot, detectCycles } from '@gpm/analysis';
import { gpmConfig, type Boundaries, type Snapshot } from '@gpm/model';
import { describe, expect, it } from 'vitest';
import { layoutDiagram } from './diagram.js';
import { excerptKey, makeExcerpt, type Excerpt } from './excerpt.js';
import { rampOpacity } from './matrix.js';
import { analyzePackages } from '@gpm/analysis';
import {
  flaggedPackageLinks,
  foundationPackages,
  packageDiagramSpec,
  renderReport,
} from './report.js';
import { snap } from './testing.js';

const render = (s: Snapshot, excerpts: Map<string, Excerpt> = new Map()) =>
  renderReport({
    snapshot: s,
    findings: detectCycles(s),
    excerpts,
    generatedAt: '2026-10-18T12:00:00.000Z',
    toolVersion: '0.0.0',
  });

const cyclic = () =>
  snap({
    files: [
      ['packages/a/src/a.ts', 'a'],
      ['packages/a/src/b.ts', 'a'],
    ],
    imports: [
      ['packages/a/src/a.ts', 'packages/a/src/b.ts', { line: 3 }],
      ['packages/a/src/b.ts', 'packages/a/src/a.ts', { line: 1 }],
    ],
    deps: [],
  });

const acyclic = () =>
  snap({
    files: [
      ['a.ts', 'app'],
      ['b.ts', 'app'],
    ],
    imports: [['a.ts', 'b.ts']],
    packages: ['app', 'core'],
    deps: [['app', 'core']],
  });

describe('renderReport', () => {
  it('is a complete static page: every section, no scripts, no external resources but fonts', () => {
    const html = render(acyclic());
    for (const id of ['findings', 'packages', 'matrix', 'coverage'])
      expect(html).toContain(`id="${id}"`);
    expect(html).toContain('<!doctype html>');
    expect(html).not.toMatch(/<script/i);
    const external = [...html.matchAll(/(?:src|href)="(https?:[^"]+)"/g)].map((m) => m[1] ?? '');
    expect(external.every((u) => u.startsWith('https://fonts.googleapis.com/'))).toBe(true);
  });

  it('says plainly when no cycle was found, and what that cannot cover', () => {
    const s = acyclic();
    s.coverage.importsUnresolved = 3;
    const html = render(s);
    expect(html).toContain('No import cycles found among 2 files in 2 packages.');
    expect(html).toContain('3 imports could not be resolved');
  });

  it('lists a finding with its diagram, its evidence lines and the way to verify it', () => {
    const s = cyclic();
    const excerpts = new Map([
      [
        excerptKey('packages/a/src/a.ts', 3),
        makeExcerpt(
          'packages/a/src/a.ts',
          'one\ntwo\nimport { b } from "./b";\nfour\nfive',
          3,
          false,
        ),
      ],
    ]);
    const html = render(s, excerpts);
    expect(html).toContain('class="finding"');
    expect(html).toContain('cycles/file');
    expect(html).toContain('packages/a/src/a.ts:3');
    expect(html).toContain('<span class="hit"><i>3</i>import { b } from &quot;./b&quot;;</span>');
    expect(html).toContain('role="img" aria-labelledby="cycle-1-title cycle-1-desc"');
    expect(html).toContain('What to do and how to check');
  });

  it('warns when a file changed since the scan and when it is gone', () => {
    const s = cyclic();
    const changed = new Map([
      [excerptKey('packages/a/src/a.ts', 3), makeExcerpt('packages/a/src/a.ts', 'x', 3, true)],
      [
        excerptKey('packages/a/src/b.ts', 1),
        makeExcerpt('packages/a/src/b.ts', undefined, 1, false),
      ],
    ]);
    const html = render(s, changed);
    expect(html).toContain('has changed since the scan');
    expect(html).toContain('no longer there');
  });

  it('escapes everything that comes from the repository', () => {
    const s = snap({
      files: [['src/<b>&x.ts', 'a"b']],
      imports: [['src/<b>&x.ts', 'src/<b>&x.ts']],
      packages: ['<img src=x onerror=alert(1)>'],
    });
    const html = render(
      s,
      new Map([
        [
          excerptKey('src/<b>&x.ts', 1),
          makeExcerpt('src/<b>&x.ts', '<script>alert(1)</script>', 1, false),
        ],
      ]),
    );
    expect(html).not.toContain('<img src=x');
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('produces identical output for identical input', () => {
    const s = cyclic();
    expect(render(s)).toBe(render(s));
  });

  it('keeps every element id unique across all diagrams on the page', () => {
    const html = render(cyclic());
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1] ?? '');
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('shows which packages were merged when the graph exceeds the node budget', () => {
    const names = Array.from({ length: 12 }, (_, i) => `p${i}`);
    const s = snap({
      packages: names,
      deps: names.slice(1).map((n) => ['p0', n] as [string, string]),
    });
    const html = render(s);
    expect(html).toContain('Showing 9 nodes');
    expect(html).toContain('+4 packages');
  });

  it('summarises limitations and truncates a long list honestly', () => {
    const s = acyclic();
    s.limitations = Array.from({ length: 40 }, (_, i) => ({
      stage: 'resolve' as const,
      reason: 'relative import does not resolve to a file',
      file: `f${i}.ts`,
      line: 1,
      specifier: `./m${i}`,
    }));
    s.coverage.importsUnresolved = 40;
    const html = render(s);
    expect(html).toContain(
      '<td>40</td><td>resolve: relative import does not resolve to a file</td>',
    );
    expect(html).toContain('First 25 of 40');
    expect(html).toContain('15 more are in the snapshot file');
  });

  it('states when nothing was left out', () => {
    expect(render(acyclic())).toContain('Nothing was left out');
  });
});

describe('matrix', () => {
  it('has one data cell per dependency, bound to its row, column and value, and one accent for a cycle', () => {
    const s = snap({
      packages: ['a', 'b'],
      deps: [
        ['a', 'b', { imports: 4 }],
        ['b', 'a', { imports: 1 }],
      ],
    });
    const html = render(s);
    const cells = [
      ...html.matchAll(/<rect data-row="([^"]+)" data-col="([^"]+)" data-value="(\d+)"/g),
    ];
    expect(cells.map((m) => `${m[1]}>${m[2]}=${m[3]}`).sort()).toEqual(['a>b=4', 'b>a=1']);
    expect(html.match(/data-focal="true"/g)).toHaveLength(1);
  });

  it('never lowers the fill when the value grows', () => {
    let last = 0;
    for (let v = 0; v <= 50; v++) {
      const o = rampOpacity(v, 50);
      expect(o).toBeGreaterThanOrEqual(last);
      expect(o).toBeGreaterThanOrEqual(0.07);
      expect(o).toBeLessThanOrEqual(0.65);
      last = o;
    }
  });
});

describe('makeExcerpt', () => {
  it('returns the surrounding lines and marks the evidence line', () => {
    const e = makeExcerpt('a.ts', 'l1\nl2\nl3\nl4\nl5\nl6', 3, false);
    expect(e.lines.map((l) => [l.n, l.hit])).toEqual([
      [1, false],
      [2, false],
      [3, true],
      [4, false],
      [5, false],
    ]);
    expect(e.status).toBe('ok');
  });

  it('stays inside the file at its edges, handles CRLF, tabs and long lines', () => {
    expect(makeExcerpt('a.ts', 'only', 1, false).lines).toHaveLength(1);
    expect(makeExcerpt('a.ts', 'a\r\nb\r\n', 1, false).lines[0]?.text).toBe('a');
    expect(makeExcerpt('a.ts', '\tx', 1, false).lines[0]?.text).toBe('  x');
    expect(makeExcerpt('a.ts', 'y'.repeat(500), 1, false).lines[0]?.text.length).toBe(160);
  });

  it('reports a missing file and a changed file', () => {
    expect(makeExcerpt('a.ts', undefined, 1, false).status).toBe('missing');
    expect(makeExcerpt('a.ts', 'x', 1, true).status).toBe('changed');
  });
});

describe('boundary rules in the report', () => {
  const boundaries = gpmConfig.parse({
    boundaries: {
      groups: { web: ['packages/web'], core: ['packages/core'] },
      rules: [{ kind: 'forbid', from: 'web', to: ['core'], reason: 'Web talks HTTP.' }],
    },
  }).boundaries as Boundaries;

  const violating = () =>
    snap({
      files: [
        ['packages/web/src/page.ts', 'web'],
        ['packages/core/src/index.ts', 'core'],
      ],
      imports: [['packages/web/src/page.ts', 'packages/core/src/index.ts', { line: 5 }]],
      deps: [['web', 'core']],
    });

  const renderWith = (s: Snapshot) => {
    const { findings, violationsPerRule } = analyzeSnapshot(s, boundaries);
    return renderReport({
      snapshot: s,
      findings,
      rules: { boundaries, violationsPerRule },
      excerpts: new Map(),
      generatedAt: '2026-10-18T12:00:00.000Z',
      toolVersion: '0.0.0',
    });
  };

  it('tells a project without rules how to add them', () => {
    expect(render(acyclic())).toContain('No boundary rules are configured');
  });

  it('lists the rules with their reason and violation counts, and the groups', () => {
    const html = renderWith(violating());
    expect(html).toContain('id="rules"');
    expect(html).toContain('Web talks HTTP.');
    expect(html).toContain('<td><strong>1</strong></td>');
    expect(html).toContain('<code>packages/web</code>');
  });

  it('shows a clean run as no violations', () => {
    const s = snap({ files: [['packages/web/src/page.ts', 'web']], packages: ['web', 'core'] });
    const html = renderWith(s);
    expect(html).toContain('<td>none</td>');
    expect(html).toContain('No import cycles and no broken rules found');
  });

  it('draws the broken import and marks the link in the package diagram and matrix', () => {
    const html = renderWith(violating());
    expect(html).toContain('boundary/forbidden-dependency');
    expect(html).toContain('aria-labelledby="rule-1-title rule-1-desc"');
    expect(html).toContain('BREAKS A RULE');
    expect(html).toContain('data-flag="true"');
    expect(html).toContain('packages/web/src/page.ts:5');
  });

  it('flaggedPackageLinks maps file-level findings to package links', () => {
    const s = violating();
    const { findings } = analyzeSnapshot(s, boundaries);
    expect([...flaggedPackageLinks(s, findings)]).toEqual(['pkg:web>pkg:core']);
  });
});

describe('foundation package in the package graph', () => {
  const names = ['app', 'api', 'web', 'lib', 'core'];
  const withCore = () =>
    snap({
      packages: names,
      deps: [
        ['app', 'api'],
        ['app', 'web'],
        ['api', 'lib'],
        ['web', 'lib'],
        ['app', 'core'],
        ['api', 'core'],
        ['web', 'core'],
        ['lib', 'core'],
      ],
    });

  it('names the package everything depends on and leaves its links out of the drawing', () => {
    const html = render(withCore());
    expect(html).toContain('<strong>core</strong> is the base: 4 packages depend on it');
    const drawn = [...html.matchAll(/data-from="([^"]+)" data-to="([^"]+)"/g)].map(
      (m) => `${m[1]}>${m[2]}`,
    );
    expect(drawn.some((l) => l.endsWith('>pkg:core'))).toBe(false);
    expect(drawn).toContain('pkg:app>pkg:api');
    // The matrix keeps every dependency.
    expect(html.match(/data-col="core"/g)).toHaveLength(4);
  });

  it('puts the foundation on the bottom row and keeps it in the picture', () => {
    const s = withCore();
    expect(render(s)).toContain('data-node="pkg:core"');
    const layout = layoutDiagram(packageDiagramSpec(analyzePackages(s)));
    const y = (id: string) => layout.nodes.find((n) => n.node.id === id)?.rect.y ?? -1;
    expect(y('pkg:core')).toBeGreaterThan(y('pkg:lib'));
  });

  it('keeps a link into the foundation when it breaks a rule', () => {
    const s = withCore();
    const spec = packageDiagramSpec(analyzePackages(s), new Set(['pkg:web>pkg:core']));
    const into = spec.links.filter((l) => l.to === 'pkg:core');
    expect(into.map((l) => l.from)).toEqual(['pkg:web']);
    expect(into[0]?.flag).toBe(true);
  });

  it('does not apply to small workspaces', () => {
    const s = snap({ packages: ['a', 'core'], deps: [['a', 'core']] });
    expect(foundationPackages(analyzePackages(s))).toEqual([]);
    expect(render(s)).not.toContain('is the base');
  });
});
