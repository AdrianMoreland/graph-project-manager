import type { ContractEntity, DbModelEntity } from '@gpm/model';
import { describe, expect, it } from 'vitest';
import { contractFieldsHtml, pairings } from './contractfields.js';
import { renderReport } from './report.js';
import { snap } from './testing.js';

const model = (name: string, fields: [string, string, boolean?][]): DbModelEntity => ({
  type: 'db_model',
  id: `db:${name}`,
  name,
  path: 'schema.prisma',
  fields: fields.map(([n, type, optional]) => ({
    name: n,
    type,
    optional: Boolean(optional),
    list: false,
    id: false,
    unique: false,
  })),
});
const contract = (
  name: string,
  modelName: string | null,
  shape: ContractEntity['shape'],
): ContractEntity => ({
  type: 'contract',
  id: `contract:c.ts#${name}`,
  name,
  file: 'c.ts',
  line: 1,
  clients: [],
  shape,
  ...(modelName ? { model: `db:${modelName}`, mapping: 'convention' as const } : {}),
});
const f = (
  name: string,
  kind: 'string' | 'number' | 'boolean' | 'date' | 'other',
  optional = false,
) => ({
  name,
  kind,
  optional,
  nullable: false,
});

const withData = (entities: (ContractEntity | DbModelEntity)[]) => {
  const s = snap({ files: [['a.ts', 'app']] });
  return { ...s, entities: [...s.entities, ...entities] };
};
const user = model('User', [
  ['id', 'Int'],
  ['email', 'String'],
  ['name', 'String', true],
  ['balance', 'Decimal'],
  ['createdAt', 'DateTime'],
  ['secret', 'String'],
]);

describe('contract fields section', () => {
  it('is absent when nothing is mapped or no shape could be read', () => {
    expect(contractFieldsHtml(withData([user, contract('a', null, [f('id', 'number')])]))).toBe('');
    expect(contractFieldsHtml(withData([user, contract('userSchema', 'User', undefined)]))).toBe(
      '',
    );
  });

  it('classifies fields: matches, not in model, kind differs, required here and optional there', () => {
    const [p] = pairings(
      withData([
        user,
        contract('userSchema', 'User', [
          f('balance', 'string'),
          f('createdAt', 'string'),
          f('email', 'number'),
          f('extra', 'string'),
          f('id', 'number'),
          f('name', 'string'),
        ]),
      ]),
    );
    expect(p?.rows.map((r) => `${r.field.name}:${r.status}`)).toEqual([
      'balance:ok',
      'createdAt:ok',
      'email:kind',
      'extra:missing',
      'id:ok',
      'name:null',
    ]);
    expect(p?.modelOnly.map((m) => m.name)).toEqual(['secret']);
  });

  it('does not judge the nullability of a field whose schema it cannot read', () => {
    const [p] = pairings(withData([user, contract('userSchema', 'User', [f('name', 'other')])]));
    expect(p?.rows.map((r) => `${r.field.name}:${r.status}`)).toEqual(['name:ok']);
  });

  it('summarises the counts and lists only the differences', () => {
    const html = contractFieldsHtml(
      withData([user, contract('userSchema', 'User', [f('email', 'number'), f('id', 'number')])]),
    );
    expect(html).toContain(
      '<td class="mono">userSchema</td><td>User <span class="note">convention</span></td><td>2</td><td>0</td><td>1</td><td>0</td><td>4</td>',
    );
    expect(html).toContain(
      '<td class="mono">email</td><td>number</td><td>String</td><td>kind differs</td>',
    );
    expect(html).not.toContain('<td class="mono">id</td>');
    expect(html).toContain('In User but not in the contract: name, balance, createdAt, secret.');
  });

  it('escapes names and appears in the report with a link', () => {
    const s = withData([
      model('<M>', [['id', 'Int']]),
      contract('<M>Schema', '<M>', [f('id', 'string')]),
    ]);
    const html = renderReport({
      snapshot: s,
      findings: [],
      excerpts: new Map(),
      generatedAt: '2026-10-25T12:00:00.000Z',
      toolVersion: '0.0.0',
    });
    expect(html).toContain('&lt;M&gt;');
    expect(html).not.toContain('<M>');
    expect(html).toContain('<a href="#fields">Contract fields</a>');
  });
});
