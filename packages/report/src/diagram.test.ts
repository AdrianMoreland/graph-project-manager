import { layerGraph } from '@gpm/analysis';
import { describe, expect, it } from 'vitest';
import { layoutDiagram, renderDiagram, roundedPath, type DiagramSpec } from './diagram.js';
import { checkGeometry } from './geometry.js';

/** Builds a spec from node names and `[from, to]` dependencies, ranking with the shared layering. */
function spec(names: string[], deps: [string, string, boolean?][], slug = 't'): DiagramSpec {
  const nodes = names.map((id) => ({ id, name: id }));
  const { rank, back } = layerGraph(
    nodes,
    deps.map(([from, to]) => ({ from, to })),
  );
  return {
    slug,
    title: 'Test diagram',
    desc: 'A test.',
    nodes: names.map((id) => ({
      id,
      label: id,
      sub: `packages/${id}`,
      badge: '1 in',
      kind: 'internal' as const,
      rank: rank.get(id) ?? 0,
    })),
    links: deps.map(([from, to, typeOnly]) => ({
      from,
      to,
      back: back.has(`${from}\0${to}`),
      typeOnly: Boolean(typeOnly),
    })),
  };
}

const violations = (s: DiagramSpec) => checkGeometry(layoutDiagram(s));

describe('roundedPath', () => {
  it('rounds each bend with a quarter circle and keeps straight runs', () => {
    const d = roundedPath([
      { x: 0, y: 0 },
      { x: 0, y: 40 },
      { x: 40, y: 40 },
      { x: 40, y: 80 },
    ]);
    expect(d).toBe('M0 0 L0 32 A8 8 0 0 0 8 40 L32 40 A8 8 0 0 1 40 48 L40 80');
  });

  it('shrinks the radius on short segments and handles two points', () => {
    expect(
      roundedPath([
        { x: 0, y: 0 },
        { x: 0, y: 12 },
        { x: 12, y: 12 },
      ]),
    ).toContain('A6 6');
    expect(
      roundedPath([
        { x: 5, y: 0 },
        { x: 5, y: 9 },
      ]),
    ).toBe('M5 0 L5 9');
    expect(roundedPath([])).toBe('');
  });
});

describe('layout rules', () => {
  const cases: Record<string, DiagramSpec> = {
    'a straight chain': spec(
      ['a', 'b', 'c'],
      [
        ['a', 'b'],
        ['b', 'c'],
      ],
    ),
    'a layered workspace': spec(
      ['app', 'util', 'core'],
      [
        ['app', 'util'],
        ['app', 'core'],
        ['util', 'core'],
      ],
    ),
    'a two-package cycle': spec(
      ['a', 'b'],
      [
        ['a', 'b'],
        ['b', 'a'],
      ],
    ),
    'a ring of five': spec(
      ['a', 'b', 'c', 'd', 'e'],
      [
        ['a', 'b'],
        ['b', 'c'],
        ['c', 'd'],
        ['d', 'e'],
        ['e', 'a'],
      ],
    ),
    'eight dependents of one package': spec(
      ['core', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'],
      ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((n) => [n, 'core'] as [string, string]),
    ),
    'a cycle under an app with a long edge': spec(
      ['app', 'a', 'b', 'core'],
      [
        ['app', 'a'],
        ['a', 'b'],
        ['b', 'a'],
        ['b', 'core'],
        ['app', 'core'],
      ],
    ),
    'a node that depends on a node three rows down': spec(
      ['a', 'b', 'c', 'd'],
      [
        ['a', 'b'],
        ['b', 'c'],
        ['c', 'd'],
        ['a', 'd'],
      ],
    ),
    'a self-contained pair of cycles': spec(
      ['a', 'b', 'x', 'y'],
      [
        ['a', 'b'],
        ['b', 'a'],
        ['x', 'y'],
        ['y', 'x'],
      ],
    ),
  };

  for (const [name, s] of Object.entries(cases)) {
    it(`obeys the connector rules for ${name}`, () => {
      expect(violations(s)).toEqual([]);
    });
  }

  it('obeys the connector rules on 300 pseudo-random graphs within the node budget', () => {
    let seed = 20261018;
    const next = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const bad: string[] = [];
    for (let i = 0; i < 300; i++) {
      const n = 2 + Math.floor(next() * 8);
      const names = Array.from({ length: n }, (_, k) => `n${k}`);
      const deps: [string, string][] = [];
      for (let a = 0; a < n; a++) {
        for (let b = 0; b < n; b++) {
          if (a !== b && next() < 0.22) deps.push([names[a] as string, names[b] as string]);
        }
      }
      if (deps.length > 14) deps.length = 14; // the diagram's edge budget
      const v = violations(spec(names, deps));
      if (v.length > 0)
        bad.push(`case ${i} (${n} nodes, ${deps.length} links): ${v[0]?.rule} ${v[0]?.detail}`);
    }
    expect(bad).toEqual([]);
  });

  it('puts dependents above their dependencies', () => {
    const layout = layoutDiagram(spec(['app', 'core'], [['app', 'core']]));
    const y = (id: string) => layout.nodes.find((n) => n.node.id === id)?.rect.y ?? 0;
    expect(y('app')).toBeLessThan(y('core'));
  });

  it('draws the cycle-closing link last, upward, with a CYCLE label', () => {
    const layout = layoutDiagram(
      spec(
        ['a', 'b'],
        [
          ['a', 'b'],
          ['b', 'a'],
        ],
      ),
    );
    const back = layout.paths.find((p) => p.link.back);
    expect(back?.label).toBeDefined();
    const first = back?.points[0];
    const last = back?.points.at(-1);
    expect(last?.y ?? 0).toBeLessThan(first?.y ?? 0);
  });

  it('is deterministic', () => {
    const s = spec(
      ['app', 'a', 'b', 'core'],
      [
        ['app', 'a'],
        ['a', 'b'],
        ['b', 'a'],
        ['b', 'core'],
      ],
    );
    expect(renderDiagram(s).svg).toBe(renderDiagram(s).svg);
  });

  it('handles an empty diagram', () => {
    const { svg } = renderDiagram({
      slug: 'e',
      title: 'Empty',
      desc: 'Nothing.',
      nodes: [],
      links: [],
    });
    expect(svg).toContain('<svg');
  });
});

describe('svg output', () => {
  const s = spec(
    ['app', 'a', 'b'],
    [
      ['app', 'a'],
      ['a', 'b'],
      ['b', 'a', true],
    ],
    'pk',
  );
  const { svg } = renderDiagram(s);

  it('is an accessible figure with a title first and unique ids', () => {
    expect(svg).toMatch(/role="img" aria-labelledby="pk-title pk-desc"/);
    expect(svg.indexOf('<title id="pk-title">')).toBeLessThan(svg.indexOf('<defs>'));
    expect(svg).toContain('<desc id="pk-desc">');
    expect(svg).toContain('id="pk-arrow"');
    expect(svg).toContain('id="pk-arrow-accent"');
  });

  it('draws connectors before boxes and uses the accent only for the cycle', () => {
    expect(svg.indexOf('data-from=')).toBeLessThan(svg.indexOf('data-node='));
    expect(svg.match(/#eb6c36/g)?.length).toBeGreaterThan(0);
    expect(svg).toContain('stroke-dasharray="5,4"');
  });

  it('has a legend strip that names every kind of line it uses', () => {
    expect(svg).toContain('LEGEND');
    expect(svg).toContain('DEPENDS ON');
    expect(svg).toContain('CLOSES A CYCLE');
  });

  it('escapes text from the repository', () => {
    const evil = spec(['x'], []);
    evil.nodes[0] = {
      ...evil.nodes[0]!,
      label: '<script>alert(1)</script>',
      sub: '"quoted" & <b>',
      title: '</title><script>',
    };
    const out = renderDiagram(evil).svg;
    expect(out).not.toContain('<script>');
    expect(out).toContain('&lt;script&gt;');
  });

  it('keeps long names inside the box by clipping them', () => {
    const long = spec(['x'], []);
    long.nodes[0] = { ...long.nodes[0]!, label: '@organisation/an-extremely-long-package-name' };
    expect(renderDiagram(long).svg).toContain('…');
  });
});
