import { analyzeModules, buildMatrix, type PackageGraph } from '@gpm/analysis';
import type { Edge, Snapshot } from '@gpm/model';
import { renderDiagram, type DiagramSpec } from './diagram.js';
import { esc } from './html.js';
import { renderMatrix } from './matrix.js';

/** Modules drawn at once; the rest stay in the tables. Beyond this a page of boxes stops being readable. */
export const MODULE_BUDGET = 30;

/** A top-level module with at least this many imports gets a switch for its links. */
const ROOT_MIN_IMPORTS = 5;

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The module graph limited to the `MODULE_BUDGET` best-connected modules (cycle members first). */
export function visibleModules(graph: PackageGraph): { graph: PackageGraph; omitted: string[] } {
  if (graph.nodes.length <= MODULE_BUDGET) return { graph, omitted: [] };
  const degree = new Map<string, number>();
  for (const l of graph.links) {
    const bonus = l.back ? 1000 : 0;
    degree.set(l.from, (degree.get(l.from) ?? 0) + 1 + bonus);
    degree.set(l.to, (degree.get(l.to) ?? 0) + 1 + bonus);
  }
  const kept = new Set(
    [...graph.nodes]
      .sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0) || cmp(a.name, b.name))
      .slice(0, MODULE_BUDGET)
      .map((n) => n.id),
  );
  return {
    graph: {
      ...graph,
      nodes: graph.nodes.filter((n) => kept.has(n.id)),
      links: graph.links.filter((l) => kept.has(l.from) && kept.has(l.to)),
    },
    omitted: graph.nodes.filter((n) => !kept.has(n.id)).map((n) => n.name),
  };
}

/** Modules nothing imports (usually `AppModule`) that import several others: their links bury the rest. */
export function rootModules(graph: PackageGraph): PackageGraph['nodes'] {
  return graph.nodes.filter(
    (n) => n.fanIn === 0 && graph.links.filter((l) => l.from === n.id).length >= ROOT_MIN_IMPORTS,
  );
}

export function moduleDiagramSpec(graph: PackageGraph): DiagramSpec {
  const sources = new Set(graph.links.map((l) => l.from));
  const roots = new Set(rootModules(graph).map((n) => n.id));
  return {
    slug: 'modules',
    title: 'Module graph',
    desc: `Layered graph of ${plural(graph.nodes.length, 'NestJS module')} and the modules each one imports; a module sits above the modules it imports${
      graph.hasCycle ? ', and a dashed accent line marks the import that closes a loop' : ''
    }.`,
    nodes: graph.nodes.map((n) => ({
      id: n.id,
      label: n.name,
      sub: n.dir,
      title: `${n.name} (${n.dir})`,
      badge: `${n.fanIn} in`,
      kind: sources.has(n.id) ? 'internal' : 'leaf',
      rank: n.rank,
    })),
    links: graph.links.map((l) => ({
      from: l.from,
      to: l.to,
      back: l.back,
      typeOnly: false,
      ...(roots.has(l.from) ? { group: 'root-link' } : {}),
    })),
  };
}

const KIND = (e: Edge) =>
  e.attributes.forwardRef ? 'forwardRef' : e.attributes.dynamic ? 'dynamic' : 'plain';

/** A checkbox (CSS only, no script) that shows the links of the top-level modules; hidden by default. */
function rootSwitch(graph: PackageGraph): string {
  const roots = rootModules(graph);
  if (roots.length === 0) return '';
  const names = roots.map((n) => esc(n.name)).join(', ');
  const links = graph.links.filter((l) => roots.some((r) => r.id === l.from)).length;
  return `<input type="checkbox" class="root-links" id="root-links"> <label class="root-switch" for="root-links">Show the imports of ${names} (${plural(links, 'link')}; the matrix below always lists them)</label>`;
}

/** The module section: diagram, matrix and a table of the imports that are not plain references. */
export function modulesHtml(snapshot: Snapshot): string {
  const full = analyzeModules(snapshot);
  if (full.nodes.length === 0) return '';
  const names = new Map(full.nodes.map((n) => [n.id, n.name]));
  const edges = snapshot.edges.filter((e) => e.type === 'imports_module');
  const { graph, omitted } = visibleModules(full);

  const flagged = edges.filter((e) => KIND(e) !== 'plain');
  const rows = flagged
    .map((e) => {
      const at = e.evidence[0];
      return `<tr><td>${esc(names.get(e.from) ?? e.from)}</td><td>${esc(names.get(e.to) ?? e.to)}</td><td>${KIND(e)}</td><td class="mono">${at ? esc(`${at.file}:${at.startLine}`) : ''}</td></tr>`;
    })
    .join('');
  const table =
    flagged.length === 0
      ? ''
      : `<details><summary>${plural(flagged.length, 'import')} written as <code>forwardRef</code> or as a dynamic module</summary><table><thead><tr><th>Module</th><th>Imports</th><th>Kind</th><th>Where</th></tr></thead><tbody>${rows}</tbody></table><p class="note"><code>forwardRef</code> is how a module states a circular import on purpose. A dynamic module (<code>X.forRoot()</code>) is drawn as an import of <code>X</code>; the providers and imports it adds at run time are not seen.</p></details>`;

  return `<h2 id="modules">NestJS modules</h2>
<p class="note">${plural(full.nodes.length, 'module')} and ${plural(edges.length, 'import')} read from <code>@Module</code> decorators in the source. Modules outside the repository are not drawn.${
    omitted.length > 0
      ? ` Showing the ${MODULE_BUDGET} best-connected modules, loops first. Not drawn: ${esc(omitted.join(', '))}.`
      : ''
  }</p>
${
  graph.links.length > 0
    ? `${rootSwitch(graph)}<div class="diagram">${renderDiagram(moduleDiagramSpec(graph)).svg}</div>
<h3>Module matrix</h3>
<p class="note">Row imports column. A cell below the diagonal is an import that points against the layer order, which is where a loop closes.</p>
<div class="diagram">${renderMatrix(buildMatrix(graph), 'module-matrix', new Set(), 'module')}</div>`
    : '<p class="note">No module imports another module.</p>'
}
${table}`;
}
