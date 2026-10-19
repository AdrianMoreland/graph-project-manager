import type { DbModelEntity, Edge, Snapshot } from '@gpm/model';
import { renderDiagram, type DiagramLink, type DiagramNode, type DiagramSpec } from './diagram.js';
import { esc } from './html.js';

/** Models drawn at once; the rest stay in the table. A page of boxes beyond this stops being readable. */
export const MODEL_BUDGET = 20;

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export interface DataModel {
  models: DbModelEntity[];
  relations: Edge[];
}

export function dataModelOf(snapshot: Snapshot): DataModel {
  return {
    models: snapshot.entities
      .filter((e): e is DbModelEntity => e.type === 'db_model')
      .sort((a, b) => cmp(a.name, b.name)),
    relations: snapshot.edges.filter((e) => e.type === 'relates_to'),
  };
}

/**
 * Entity-relationship diagram at model level. A model that holds a foreign key sits above the model
 * it references. Links that would close a loop are marked as such (drawn upward in the accent
 * colour); several relations between the same two models are one link. When there are more than
 * `MODEL_BUDGET` models, the most connected are drawn and the rest are named in the note.
 */
export function modelDiagramSpec(data: DataModel): { spec: DiagramSpec; omitted: string[] } | null {
  const links = new Map<string, { from: string; to: string }>();
  const degree = new Map<string, number>();
  for (const e of data.relations) {
    if (e.from === e.to) continue;
    links.set(`${e.from}\0${e.to}`, { from: e.from, to: e.to });
    degree.set(e.from, (degree.get(e.from) ?? 0) + 1);
    degree.set(e.to, (degree.get(e.to) ?? 0) + 1);
  }
  const connected = data.models.filter((m) => (degree.get(m.id) ?? 0) > 0);
  if (connected.length === 0) return null;

  const kept = [...connected]
    .sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0) || cmp(a.name, b.name))
    .slice(0, MODEL_BUDGET);
  const drawn = new Set(kept.map((m) => m.id));
  const omitted = data.models.filter((m) => !drawn.has(m.id)).map((m) => m.name);
  const edges = [...links.values()]
    .filter((l) => drawn.has(l.from) && drawn.has(l.to))
    .sort((a, b) => cmp(a.from, b.from) || cmp(a.to, b.to));

  // Back edges by depth-first search in a fixed order, then longest-path ranks on the rest.
  const out = new Map<string, string[]>();
  for (const l of edges) out.set(l.from, [...(out.get(l.from) ?? []), l.to]);
  const state = new Map<string, 'open' | 'done'>();
  const back = new Set<string>();
  const visit = (id: string) => {
    state.set(id, 'open');
    for (const next of out.get(id) ?? []) {
      if (state.get(next) === 'open') back.add(`${id}\0${next}`);
      else if (!state.has(next)) visit(next);
    }
    state.set(id, 'done');
  };
  for (const m of kept) if (!state.has(m.id)) visit(m.id);

  const forward = edges.filter((l) => !back.has(`${l.from}\0${l.to}`));
  const rank = new Map<string, number>(kept.map((m) => [m.id, 0]));
  for (let pass = 0; pass < kept.length; pass++) {
    let changed = false;
    for (const l of forward) {
      const want = (rank.get(l.from) ?? 0) + 1;
      if (want > (rank.get(l.to) ?? 0)) {
        rank.set(l.to, want);
        changed = true;
      }
    }
    if (!changed) break;
  }

  const nodes: DiagramNode[] = kept.map((m) => ({
    id: m.id,
    label: m.name,
    sub: plural(m.fields.length, 'field'),
    title: `${m.name} (${m.path}), ${plural(m.fields.length, 'field')}`,
    badge: `${[...links.values()].filter((l) => l.to === m.id).length} in`,
    kind: (out.get(m.id)?.length ?? 0) > 0 ? 'internal' : 'leaf',
    rank: rank.get(m.id) ?? 0,
  }));
  const diagramLinks: DiagramLink[] = edges.map((l) => ({
    from: l.from,
    to: l.to,
    back: back.has(`${l.from}\0${l.to}`),
    typeOnly: false,
  }));
  return {
    omitted,
    spec: {
      slug: 'models',
      title: 'Data model',
      desc: `Layered graph of ${plural(nodes.length, 'database model')} and the foreign keys between them; a model sits above the models it references${
        back.size > 0 ? ', and a dashed accent line marks a reference that closes a loop' : ''
      }.`,
      nodes,
      links: diagramLinks,
    },
  };
}

const CARDINALITY: Record<string, string> = {
  'many-to-one': 'many to one',
  'one-to-one': 'one to one',
  'many-to-many': 'many to many',
};

/** The data-model section: diagram, relation table and one collapsible field table per model. */
export function dataModelHtml(data: DataModel): string {
  const { models, relations } = data;
  if (models.length === 0) return '';
  const diagram = modelDiagramSpec(data);
  const drawing = diagram
    ? `<div class="diagram">${renderDiagram(diagram.spec).svg}</div>${
        diagram.omitted.length > 0
          ? `<p class="note">Showing the ${MODEL_BUDGET} most connected models. Not drawn: ${esc(diagram.omitted.join(', '))}; they are in the tables below.</p>`
          : ''
      }`
    : '<p class="note">No relations between models were found.</p>';

  const relationRows = relations
    .map((e) => {
      const at = e.evidence[0];
      return `<tr><td>${esc(e.from.slice(3))}</td><td>${esc(e.to.slice(3))}</td><td>${esc(e.attributes.field ?? '')}</td><td>${esc(CARDINALITY[e.attributes.cardinality ?? ''] ?? '')}${e.attributes.optional ? ', optional' : ''}</td><td class="mono">${at ? esc(`${at.file}:${at.startLine}`) : ''}</td></tr>`;
    })
    .join('');
  const relationTable =
    relations.length === 0
      ? ''
      : `<details><summary>${plural(relations.length, 'relation')}</summary><table><thead><tr><th>Model</th><th>References</th><th>Field</th><th>Kind</th><th>Where</th></tr></thead><tbody>${relationRows}</tbody></table></details>`;

  const modelTables = models
    .map((m) => {
      const rows = m.fields
        .map(
          (f) =>
            `<tr><td>${esc(f.name)}</td><td>${esc(f.type)}${f.list ? '[]' : ''}${f.optional ? '?' : ''}</td><td>${[f.id ? 'id' : '', f.unique ? 'unique' : ''].filter(Boolean).join(', ')}</td></tr>`,
        )
        .join('');
      return `<details><summary>${esc(m.name)} <span class="note">· ${plural(m.fields.length, 'field')} · ${esc(m.path)}</span></summary><table><thead><tr><th>Field</th><th>Type</th><th>Key</th></tr></thead><tbody>${rows}</tbody></table></details>`;
    })
    .join('\n');

  return `<h2 id="models">Data model</h2>
<p class="note">${plural(models.length, 'model')} declared in Prisma schemas, ${plural(relations.length, 'relation')}. Read from the schema files, not from a database.</p>
${drawing}
${relationTable}
${modelTables}`;
}
