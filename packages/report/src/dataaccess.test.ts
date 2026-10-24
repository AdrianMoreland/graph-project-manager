import { analyzeSnapshot } from '@gpm/analysis';
import type { DbModelEntity, Edge, NestModuleEntity, Snapshot } from '@gpm/model';
import { describe, expect, it } from 'vitest';
import { dataAccessHtml } from './dataaccess.js';
import { renderReport } from './report.js';
import { snap } from './testing.js';

const mod = (name: string): NestModuleEntity => ({
  type: 'nest_module',
  id: `nest:src/${name}.ts#${name}`,
  name,
  path: `src/${name}.ts`,
  line: 3,
});
const table = (name: string): DbModelEntity => ({
  type: 'db_model',
  id: `db:${name}`,
  name,
  path: 'prisma/schema.prisma',
  fields: [],
});
const access = (m: string, t: string, ops: ('C' | 'R' | 'U' | 'D')[], calls = 1): Edge => ({
  id: `accesses:${mod(m).id}->db:${t}`,
  type: 'accesses',
  from: mod(m).id,
  to: `db:${t}`,
  origin: 'inferred',
  assurance: 'heuristic',
  extractor: 'test',
  attributes: { ops },
  evidence: Array.from({ length: calls }, (_, i) => ({
    kind: 'source-range' as const,
    file: `src/${m}.ts`,
    startLine: i + 5,
    startCol: 1,
    endLine: i + 5,
    endCol: 9,
  })),
});
const withAccess = (edges: Edge[]): Snapshot => {
  const s = snap({ files: [['a.ts', 'app']] });
  return {
    ...s,
    entities: [
      ...s.entities,
      mod('Users'),
      mod('Posts'),
      table('User'),
      table('Post'),
      table('<b>'),
    ],
    edges: [...s.edges, ...edges],
  };
};

describe('data access section', () => {
  it('is absent without access edges', () => {
    expect(dataAccessHtml(snap({ files: [['a.ts', 'app']] }))).toBe('');
  });

  it('puts the letters in the cell, shades writes and counts calls in the tooltip', () => {
    const html = dataAccessHtml(
      withAccess([access('Users', 'User', ['C', 'R'], 2), access('Posts', 'User', ['R'])]),
    );
    expect(html).toContain('2 modules and 1 table');
    expect(html).toContain('<td class="w" title="Users CR User: 2 calls">CR</td>');
    expect(html).toContain('<td class="r" title="Posts R User: 1 call">R</td>');
  });

  it('orders columns by how many modules touch the table and names shared writes', () => {
    const html = dataAccessHtml(
      withAccess([
        access('Users', 'User', ['C']),
        access('Posts', 'User', ['U']),
        access('Posts', 'Post', ['R']),
      ]),
    );
    expect(html.indexOf('>User</th>')).toBeLessThan(html.indexOf('>Post</th>'));
    expect(html).toContain('<strong>User</strong>: Posts, Users');
  });

  it('collapses a long list of shared writes', () => {
    const names = Array.from({ length: 9 }, (_, i) => `T${i}`);
    const s = withAccess(
      names.flatMap((t) => [access('Users', t, ['C']), access('Posts', t, ['U'])]),
    );
    const html = dataAccessHtml({ ...s, entities: [...s.entities, ...names.map(table)] });
    expect(html).toContain('<summary>9 tables written by more than one module</summary>');
  });

  it('says so when no table is shared, and escapes names', () => {
    const html = dataAccessHtml(withAccess([access('Users', '<b>', ['R'])]));
    expect(html).toContain('No table is written by more than one module');
    expect(html).toContain('&lt;b&gt;');
    expect(html).not.toContain('<b>');
  });

  it('appears in the report with a navigation link', () => {
    const s = withAccess([access('Users', 'User', ['R'])]);
    const html = renderReport({
      snapshot: s,
      findings: analyzeSnapshot(s).findings,
      excerpts: new Map(),
      generatedAt: '2026-10-24T12:00:00.000Z',
      toolVersion: '0.0.0',
    });
    expect(html).toContain('<a href="#access">Data access</a>');
    expect(html).toContain('<h2 id="access">');
  });
});
