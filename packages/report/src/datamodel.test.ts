import { analyzeSnapshot } from '@gpm/analysis';
import type { DbModelEntity, Edge, Snapshot } from '@gpm/model';
import { describe, expect, it } from 'vitest';
import { MODEL_BUDGET, dataModelHtml, dataModelOf, modelDiagramSpec } from './datamodel.js';
import { renderReport } from './report.js';
import { snap } from './testing.js';

const model = (name: string, fields: DbModelEntity['fields'] = []): DbModelEntity => ({
  type: 'db_model',
  id: `db:${name}`,
  name,
  path: 'prisma/schema.prisma',
  fields,
});
const relation = (from: string, to: string, field = to.toLowerCase()): Edge => ({
  id: `relates_to:db:${from}->db:${to}:${field}`,
  type: 'relates_to',
  from: `db:${from}`,
  to: `db:${to}`,
  origin: 'declared',
  assurance: 'deterministic',
  extractor: 'test',
  attributes: { field, cardinality: 'many-to-one', optional: false },
  evidence: [
    {
      kind: 'source-range',
      file: 'prisma/schema.prisma',
      startLine: 7,
      startCol: 1,
      endLine: 7,
      endCol: 9,
    },
  ],
});

const withModels = (models: DbModelEntity[], relations: Edge[]): Snapshot => {
  const s = snap({ files: [['a.ts', 'app']] });
  return { ...s, entities: [...s.entities, ...models], edges: [...s.edges, ...relations] };
};

const render = (s: Snapshot) =>
  renderReport({
    snapshot: s,
    findings: analyzeSnapshot(s).findings,
    excerpts: new Map(),
    generatedAt: '2026-10-19T12:00:00.000Z',
    toolVersion: '0.0.0',
  });

describe('data model section', () => {
  const s = withModels(
    [
      model('Post', [
        { name: 'id', type: 'Int', optional: false, list: false, id: true, unique: false },
      ]),
      model('User'),
      model('Alone'),
    ],
    [relation('Post', 'User', 'author')],
  );

  it('appears with a diagram, the relation and the field tables when the snapshot has models', () => {
    const html = render(s);
    expect(html).toContain('id="models"');
    expect(html).toContain('href="#models"');
    expect(html).toContain('3 models declared in Prisma schemas, 1 relation');
    expect(html).toContain('<svg');
    expect(html).toContain('prisma/schema.prisma:7');
    expect(html).toContain('<summary>Post');
    expect(html).not.toMatch(/<script/i);
  });

  it('is absent when there are no models', () => {
    const html = render(snap({ files: [['a.ts', 'app']] }));
    expect(html).not.toContain('id="models"');
    expect(html).not.toContain('Data model');
  });

  it('puts the model that holds the key above the one it references, and leaves unrelated models out of the drawing', () => {
    const out = modelDiagramSpec(dataModelOf(s));
    const rank = Object.fromEntries((out?.spec.nodes ?? []).map((n) => [n.label, n.rank]));
    expect(rank).toEqual({ Post: 0, User: 1 });
    expect(out?.omitted).toEqual(['Alone']);
  });

  it('marks a reference that closes a loop as a back link', () => {
    const loop = withModels([model('A'), model('B')], [relation('A', 'B'), relation('B', 'A')]);
    const links = modelDiagramSpec(dataModelOf(loop))?.spec.links ?? [];
    expect(links.map((l) => l.back)).toEqual([false, true]);
  });

  it('draws only the most connected models beyond the budget and names the rest', () => {
    const names = Array.from(
      { length: MODEL_BUDGET + 3 },
      (_, i) => `M${String(i).padStart(2, '0')}`,
    );
    const hub = model('Hub');
    const many = withModels(
      [hub, ...names.map((n) => model(n))],
      names.map((n) => relation(n, 'Hub')),
    );
    const out = modelDiagramSpec(dataModelOf(many));
    expect(out?.spec.nodes).toHaveLength(MODEL_BUDGET);
    expect(out?.omitted).toHaveLength(4);
    expect(dataModelHtml(dataModelOf(many))).toContain(
      `Showing the ${MODEL_BUDGET} most connected models`,
    );
  });

  it('escapes names from the schema', () => {
    const html = dataModelHtml(dataModelOf(withModels([model('<b>x</b>')], [])));
    expect(html).not.toContain('<b>x</b>');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
  });

  it('renders identically for identical input', () => {
    expect(render(s)).toBe(render(s));
  });
});
