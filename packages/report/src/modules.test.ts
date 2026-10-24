import { analyzeSnapshot } from '@gpm/analysis';
import type { Edge, NestModuleEntity, Snapshot } from '@gpm/model';
import { describe, expect, it } from 'vitest';
import { MODULE_BUDGET, modulesHtml } from './modules.js';
import { renderReport } from './report.js';
import { snap } from './testing.js';

const mod = (name: string): NestModuleEntity => ({
  type: 'nest_module',
  id: `nest:src/${name}.ts#${name}`,
  name,
  path: `src/${name}.ts`,
  line: 3,
});
const imp = (from: string, to: string, attributes: Edge['attributes'] = {}): Edge => ({
  id: `imports_module:${from}->${to}`,
  type: 'imports_module',
  from: mod(from).id,
  to: mod(to).id,
  origin: 'inferred',
  assurance: 'deterministic',
  extractor: 'test',
  attributes,
  evidence: [
    {
      kind: 'source-range',
      file: `src/${from}.ts`,
      startLine: 5,
      startCol: 1,
      endLine: 5,
      endCol: 9,
    },
  ],
});
const withModules = (names: string[], edges: Edge[]): Snapshot => {
  const s = snap({ files: [['a.ts', 'app']] });
  return { ...s, entities: [...s.entities, ...names.map(mod)], edges: [...s.edges, ...edges] };
};

describe('module section', () => {
  it('is absent when the snapshot has no modules', () => {
    expect(modulesHtml(snap({ files: [['a.ts', 'app']] }))).toBe('');
  });

  it('draws the graph and matrix and lists forwardRef and dynamic imports with their line', () => {
    const s = withModules(
      ['App', 'Users', 'Orders'],
      [
        imp('App', 'Users'),
        imp('Users', 'Orders', { forwardRef: true }),
        imp('Orders', 'Users', { forwardRef: true }),
        imp('App', 'Orders', { dynamic: true }),
      ],
    );
    const html = modulesHtml(s);
    expect(html).toContain('id="modules"');
    expect(html).toContain('3 modules and 4 imports');
    expect(html).toContain('Module dependency matrix');
    expect(html).toContain('data-focal="true"'); // the loop closes against the layer order
    expect(html).toContain('3 imports written as');
    expect(html).toContain('<td>forwardRef</td><td class="mono">src/Users.ts:5</td>');
  });

  it('names modules it does not draw once past the budget', () => {
    const names = Array.from(
      { length: MODULE_BUDGET + 2 },
      (_, i) => `M${String(i).padStart(2, '0')}`,
    );
    const edges = names.slice(1).map((n) => imp('M00', n));
    const html = modulesHtml(withModules(names, edges));
    expect(html).toContain(`Showing the ${MODULE_BUDGET} best-connected modules`);
  });

  it('puts a switch on the links of a top-level module with many imports', () => {
    const names = ['App', 'A', 'B', 'C', 'D', 'E'];
    const html = modulesHtml(
      withModules(
        names,
        names.slice(1).map((n) => imp('App', n)),
      ),
    );
    expect(html).toContain('<input type="checkbox" class="root-links" id="root-links">');
    expect(html).toContain('Show the imports of App (5 links');
    expect(html.match(/class="root-link"/g)).toHaveLength(5);
    const small = modulesHtml(withModules(['App', 'A'], [imp('App', 'A')]));
    expect(small).not.toContain('root-links');
  });

  it('appears in the report with a navigation link', () => {
    const s = withModules(['App', 'Users'], [imp('App', 'Users')]);
    const html = renderReport({
      snapshot: s,
      findings: analyzeSnapshot(s).findings,
      excerpts: new Map(),
      generatedAt: '2026-10-24T12:00:00.000Z',
      toolVersion: '0.0.0',
    });
    expect(html).toContain('<a href="#modules">Modules</a>');
    expect(html).toContain('<h2 id="modules">');
  });
});
