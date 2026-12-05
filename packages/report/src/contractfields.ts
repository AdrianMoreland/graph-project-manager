import type { ContractEntity, ContractField, DbField, DbModelEntity, Snapshot } from '@gpm/model';
import { esc } from './html.js';

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

type Kind = ContractField['kind'];
const LOOSE: Kind[] = ['other', 'ref'];

/** Which contract kinds can carry each Prisma scalar. Money often travels as a string, dates as ISO strings. */
const FITS: Record<string, Kind[]> = {
  String: ['string', 'enum', 'literal', ...LOOSE],
  Int: ['number', ...LOOSE],
  Float: ['number', ...LOOSE],
  BigInt: ['number', 'string', ...LOOSE],
  Decimal: ['string', 'number', ...LOOSE],
  Boolean: ['boolean', ...LOOSE],
  DateTime: ['date', 'string', ...LOOSE],
  Bytes: ['string', ...LOOSE],
};
const ANY: Kind[] = [
  'string',
  'number',
  'boolean',
  'date',
  'enum',
  'array',
  'object',
  'literal',
  'record',
  ...LOOSE,
];

export type FieldStatus = 'ok' | 'missing' | 'kind' | 'null';

export interface FieldRow {
  field: ContractField;
  model?: DbField;
  status: FieldStatus;
}

export interface Pairing {
  contract: ContractEntity;
  model: DbModelEntity;
  rows: FieldRow[];
  /** Model fields (not relations) the contract does not mention. */
  modelOnly: DbField[];
}

/**
 * Compares each mapped contract with its Prisma model, field by field and by name. Kinds are
 * compared coarsely (a `Decimal` may be a string or a number in a contract). This is a heuristic:
 * contracts are views of the data, so a field that is not in the model is often computed, and a
 * model field that is not in the contract is often private. Both are stated, neither is judged.
 */
export function pairings(snapshot: Snapshot): Pairing[] {
  const models = new Map(
    snapshot.entities.flatMap((e) => (e.type === 'db_model' ? [[e.id, e] as const] : [])),
  );
  const modelNames = new Set([...models.values()].map((m) => m.name));
  const out: Pairing[] = [];
  for (const c of snapshot.entities) {
    if (c.type !== 'contract' || !c.model || !c.shape) continue;
    const model = models.get(c.model);
    if (!model) continue;
    const byName = new Map(model.fields.map((f) => [f.name, f]));
    const rows: FieldRow[] = c.shape.map((field) => {
      const m = byName.get(field.name);
      if (!m) return { field, status: 'missing' };
      const relation = modelNames.has(m.type);
      const allowed = relation ? ANY : (FITS[m.type] ?? (m.type === 'Json' ? ANY : [...ANY]));
      if (!relation && FITS[m.type] && !allowed.includes(field.kind))
        return { field, model: m, status: 'kind' };
      // A field built by a helper call (kind `other`) may well be nullable: not judged.
      if (m.optional && field.kind !== 'other' && !field.optional && !field.nullable)
        return { field, model: m, status: 'null' };
      return { field, model: m, status: 'ok' };
    });
    const named = new Set(c.shape.map((f) => f.name));
    out.push({
      contract: c,
      model,
      rows,
      modelOnly: model.fields.filter((f) => !named.has(f.name) && !modelNames.has(f.type)),
    });
  }
  return out.sort((a, b) => cmp(a.contract.name, b.contract.name));
}

const LABEL: Record<FieldStatus, string> = {
  ok: 'matches',
  missing: 'not in the model',
  kind: 'kind differs',
  null: 'required here, optional in the model',
};

/** The contract fields section; absent when no contract is mapped to a model. */
export function contractFieldsHtml(snapshot: Snapshot): string {
  const list = pairings(snapshot);
  if (list.length === 0) return '';
  const count = (p: Pairing, s: FieldStatus) => p.rows.filter((r) => r.status === s).length;
  const summary = list
    .map(
      (p) =>
        `<tr><td class="mono">${esc(p.contract.name)}</td><td>${esc(p.model.name)} <span class="note">${esc(p.contract.mapping ?? '')}</span></td><td>${p.rows.length}</td><td>${count(p, 'missing')}</td><td>${count(p, 'kind')}</td><td>${count(p, 'null')}</td><td>${p.modelOnly.length}</td></tr>`,
    )
    .join('');
  const details = list
    .filter((p) => p.rows.some((r) => r.status !== 'ok') || p.modelOnly.length > 0)
    .map((p) => {
      const rows = p.rows
        .filter((r) => r.status !== 'ok')
        .map(
          (r) =>
            `<tr><td class="mono">${esc(r.field.name)}</td><td>${esc(r.field.kind)}${r.field.optional ? '?' : ''}${r.field.nullable ? ' | null' : ''}</td><td>${r.model ? esc(`${r.model.type}${r.model.list ? '[]' : ''}${r.model.optional ? '?' : ''}`) : '—'}</td><td>${LABEL[r.status]}</td></tr>`,
        )
        .join('');
      const only =
        p.modelOnly.length > 0
          ? `<p class="note">In ${esc(p.model.name)} but not in the contract: ${p.modelOnly.map((f) => esc(f.name)).join(', ')}.</p>`
          : '';
      return `<details><summary>${esc(p.contract.name)} <span class="note">→ ${esc(p.model.name)}</span></summary>${rows ? `<table><thead><tr><th>Field</th><th>Contract</th><th>Model</th><th>Difference</th></tr></thead><tbody>${rows}</tbody></table>` : ''}${only}</details>`;
    })
    .join('\n');
  return `<h2 id="fields">Contract fields and Prisma models</h2>
<p class="note">${plural(list.length, 'contract')} compared with the model it is mapped to, by field name (<code>contracts.models</code> in <code>gpm.config.json</code>, or <code>fooSchema</code> to <code>Foo</code>). A heuristic: contracts are views, so a field missing from the model is often computed and a model field missing from the contract is often private. Kinds are compared coarsely; a Decimal may travel as a string.</p>
<table><thead><tr><th>Contract</th><th>Model</th><th>Fields</th><th>Not in model</th><th>Kind differs</th><th>Null</th><th>Model only</th></tr></thead><tbody>${summary}</tbody></table>
${details}`;
}
