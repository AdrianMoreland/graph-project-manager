import {
  OTHERS_ID,
  analyzePackages,
  buildMatrix,
  collapsePackages,
  type Comparison,
  type PackageGraph,
} from '@gpm/analysis';
import type { Boundaries, Finding, Limitation, Snapshot } from '@gpm/model';
import { contractFieldsHtml } from './contractfields.js';
import { contractWiringHtml } from './contractwiring.js';
import { dataAccessHtml } from './dataaccess.js';
import { dataModelHtml, dataModelOf } from './datamodel.js';
import { endpointsHtml } from './endpoints.js';
import { renderDiagram, type DiagramSpec } from './diagram.js';
import { excerptKey, type Excerpt } from './excerpt.js';
import { guardsHtml } from './guards.js';
import { esc } from './html.js';
import { renderMatrix } from './matrix.js';
import { modulesHtml } from './modules.js';
import { FONT_LINK, PAGE_CSS } from './theme.js';

export interface ReportInput {
  snapshot: Snapshot;
  findings: Finding[];
  /** Source lines around each evidence item, keyed by `excerptKey(file, line)`. */
  excerpts: ReadonlyMap<string, Excerpt>;
  /** The configured boundary rules and how many violations each has; absent when none are configured. */
  rules?: { boundaries: Boundaries; violationsPerRule: number[] };
  /** Findings and package dependencies compared with `gpm.baseline.json`. */
  baseline?: { present: boolean; comparison: Comparison };
  /** Passed in so the renderer has no hidden clock. */
  generatedAt: string;
  toolVersion: string;
}

const BOUNDARY_RULES = new Set(['boundary/forbidden-dependency', 'boundary/deep-import']);

/** Package-to-package links (`from>to`) that a boundary finding crosses, to mark them in the diagrams. */
export function flaggedPackageLinks(snapshot: Snapshot, findings: Finding[]): Set<string> {
  const packageOf = new Map<string, string>();
  for (const e of snapshot.entities) {
    if (e.type === 'file' && e.package) packageOf.set(e.id, e.package);
    if (e.type === 'package') packageOf.set(e.id, e.id);
  }
  const out = new Set<string>();
  for (const f of findings) {
    if (!BOUNDARY_RULES.has(f.ruleId)) continue;
    for (const r of f.relations) {
      const a = packageOf.get(r.from);
      const b = packageOf.get(r.to);
      if (a && b && a !== b) out.add(`${a}>${b}`);
    }
  }
  return out;
}

const MAX_LIMITATIONS_SHOWN = 25;
const NODE_BUDGET = 9;

const basename = (p: string) => p.slice(p.lastIndexOf('/') + 1);
const dirname = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '.');
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Packages everything depends on and that depend on nothing in the workspace (a shared config or
 * model package). Drawing every link into them buries the structure above, so the diagram shows
 * them as a base row without those links; the matrix still lists every one.
 */
export function foundationPackages(graph: PackageGraph): PackageGraph['nodes'] {
  const n = graph.nodes.length;
  if (n < 5) return [];
  const sources = new Set(graph.links.map((l) => l.from));
  return graph.nodes.filter((p) => !sources.has(p.id) && p.fanIn >= Math.ceil(0.6 * (n - 1)));
}

export function packageDiagramSpec(
  graph: PackageGraph,
  flagged: ReadonlySet<string> = new Set(),
): DiagramSpec {
  const sources = new Set(graph.links.map((l) => l.from));
  const foundation = new Set(foundationPackages(graph).map((p) => p.id));
  const others = graph.nodes.filter((p) => !foundation.has(p.id));
  const baseRank = foundation.size > 0 ? Math.max(0, ...others.map((p) => p.rank)) + 1 : 0;
  return {
    slug: 'packages',
    title: 'Package dependency graph',
    desc: `Layered graph of ${plural(graph.nodes.length, 'package')} and the dependencies between them; dependents sit above what they depend on${
      graph.hasCycle ? ', and a dashed accent line marks the dependency that closes a cycle' : ''
    }.`,
    nodes: graph.nodes.map((n) => ({
      id: n.id,
      label: n.name,
      sub:
        n.id === OTHERS_ID
          ? plural(n.files, 'file')
          : `${n.dir === '.' ? 'repository root' : n.dir} · ${n.files}f`,
      title:
        n.id === OTHERS_ID && graph.collapsed
          ? `${n.name}: ${graph.collapsed.names.join(', ')}`
          : `${n.name} (${n.dir}), ${plural(n.files, 'file')}, ${n.externals} external dependencies`,
      badge: `${n.fanIn} in`,
      kind: n.id === OTHERS_ID ? 'aggregate' : sources.has(n.id) ? 'internal' : 'leaf',
      rank: foundation.has(n.id) ? baseRank : n.rank,
    })),
    links: graph.links
      // Links into a foundation package are left out unless they break a rule or close a cycle.
      .filter((l) => !foundation.has(l.to) || l.back || flagged.has(`${l.from}>${l.to}`))
      .map((l) => ({
        from: l.from,
        to: l.to,
        back: l.back,
        typeOnly: l.typeOnly,
        flag: flagged.has(`${l.from}>${l.to}`),
      })),
  };
}

/** A broken rule as a two-box diagram: the importing side, the imported side and the link between them. */
export function relationDiagramSpec(finding: Finding, index: number): DiagramSpec | null {
  const r = finding.relations[0];
  if (!r || r.from === r.to) return null;
  const node = (id: string, rank: number) => {
    const bare = id.replace(/^(file|pkg):/, '');
    const isFile = id.startsWith('file:');
    return {
      id,
      label: isFile ? basename(bare) : bare,
      sub: isFile ? dirname(bare) : 'package',
      title: bare,
      kind: 'internal' as const,
      rank,
    };
  };
  return {
    slug: `rule-${index + 1}`,
    title: finding.title,
    desc: 'One import that a configured rule forbids: the importing side above, the imported side below.',
    nodes: [node(r.from, 0), node(r.to, 1)],
    links: [{ from: r.from, to: r.to, back: false, typeOnly: r.typeOnly, flag: true }],
  };
}

/** The shortest cycle of a finding as a diagram: a chain with one link closing it. Null when it would not fit. */
export function cycleDiagramSpec(finding: Finding, index: number): DiagramSpec | null {
  const path = finding.relations.map((r) => r.from);
  if (path.length < 2 || path.length > NODE_BUDGET) return null;
  const isFile = finding.ruleId === 'cycles/file';
  return {
    slug: `cycle-${index + 1}`,
    title: finding.title,
    desc: `Cycle of ${path.length} ${isFile ? 'files' : 'packages'}: each imports the next and the last imports the first.`,
    nodes: path.map((id, i) => {
      const bare = id.replace(/^(file|pkg):/, '');
      return {
        id,
        label: isFile ? basename(bare) : bare,
        sub: isFile ? dirname(bare) : 'package',
        title: bare,
        kind: 'internal' as const,
        rank: i,
      };
    }),
    links: finding.relations.map((r, i) => ({
      from: r.from,
      to: r.to,
      back: i === finding.relations.length - 1,
      typeOnly: r.typeOnly,
    })),
  };
}

function excerptHtml(e: Excerpt | undefined): string {
  if (!e) return '';
  if (e.status === 'missing')
    return '<p class="warnline">The file is no longer there, so its lines cannot be shown.</p>';
  const lines = e.lines
    .map((l) => `<span${l.hit ? ' class="hit"' : ''}><i>${l.n}</i>${esc(l.text)}</span>`)
    .join('');
  const warn =
    e.status === 'changed'
      ? '<p class="warnline">This file has changed since the scan; the lines shown may not match the evidence.</p>'
      : '';
  return `<pre class="src">${lines}</pre>${warn}`;
}

function findingHtml(f: Finding, index: number, input: ReportInput): string {
  const isCycle = f.ruleId.startsWith('cycles/');
  const baseline = input.baseline;
  const lifecycle =
    baseline && baseline.present
      ? baseline.comparison.new.some((n) => n.fingerprint === f.fingerprint)
        ? 'NEW'
        : 'EXISTING'
      : '';
  const spec = isCycle ? cycleDiagramSpec(f, index) : relationDiagramSpec(f, index);
  const drawing = spec ? renderDiagram(spec).svg : '';
  const shown = spec ? spec.nodes.length : 0;
  const more = isCycle ? f.affected.length - shown : 0;
  const evidence = f.evidence
    .map((ev) => {
      const where = `${ev.file}:${ev.startLine}`;
      return `<li><span class="where">${esc(where)}</span>${excerptHtml(input.excerpts.get(excerptKey(ev.file, ev.startLine)))}</li>`;
    })
    .join('');
  return `<article class="finding" id="${esc(f.id)}">
<header><span class="tag ${f.severity}">${esc(f.severity.toUpperCase())}</span>${lifecycle ? `<span class="tag life">${lifecycle}</span>` : ''}<span class="rule-id">${esc(f.ruleId)}</span><h3>${esc(f.title)}</h3></header>
<p>${esc(f.explanation)}</p>
${drawing ? `<div class="diagram">${drawing}</div>` : isCycle ? '<p class="note">This cycle is too large to draw; the path above lists it.</p>' : ''}
${more > 0 ? `<p class="note">The shortest cycle is shown. ${plural(more, 'more member')} of the same strongly connected group: ${esc(f.affected.map((a) => a.replace(/^(file|pkg):/, '')).join(', '))}.</p>` : ''}
<h4>Evidence</h4>
<ol class="evidence">${evidence}</ol>
<details><summary>What to do and how to check</summary><p>${esc(f.recommendation)}</p><p class="note">${esc(f.validation)}</p><p class="note">${esc(f.detector.name)} ${esc(f.detector.version)} · ${esc(f.assurance)} · confidence ${esc(f.confidence)}</p></details>
</article>`;
}

function limitationsHtml(limitations: Limitation[]): string {
  if (limitations.length === 0)
    return '<p>Nothing was left out: every file was read and every import resolved or accounted for.</p>';
  const byReason = new Map<string, number>();
  for (const l of limitations)
    byReason.set(`${l.stage}: ${l.reason}`, (byReason.get(`${l.stage}: ${l.reason}`) ?? 0) + 1);
  const summary = [...byReason]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([reason, n]) => `<tr><td>${n}</td><td>${esc(reason)}</td></tr>`)
    .join('');
  const rows = limitations
    .slice(0, MAX_LIMITATIONS_SHOWN)
    .map(
      (l) =>
        `<tr><td class="mono">${esc(l.file ?? '')}${l.line ? `:${l.line}` : ''}</td><td>${l.specifier ? `<code>${esc(l.specifier)}</code> ` : ''}${esc(l.reason)}</td></tr>`,
    )
    .join('');
  const rest = limitations.length - MAX_LIMITATIONS_SHOWN;
  return `<table><thead><tr><th>Count</th><th>What could not be understood</th></tr></thead><tbody>${summary}</tbody></table>
<details><summary>${limitations.length > MAX_LIMITATIONS_SHOWN ? `First ${MAX_LIMITATIONS_SHOWN} of ${limitations.length}` : `All ${limitations.length}`}</summary><table><thead><tr><th>Where</th><th>Why</th></tr></thead><tbody>${rows}</tbody></table>${rest > 0 ? `<p class="note">${rest} more are in the snapshot file.</p>` : ''}</details>`;
}

function baselineHtml(baseline: ReportInput['baseline']): string {
  if (!baseline) return '';
  if (!baseline.present) {
    return '<p class="note">There is no baseline file, so every finding counts as new. <code>gpm baseline update</code> accepts the current findings and package dependencies as the starting point; after that only new problems fail <code>gpm check</code>.</p>';
  }
  const c = baseline.comparison;
  const list = (items: string[]) =>
    items.length === 0 ? '' : `<ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`;
  const dep = (d: string) => `<code>${esc(d.replaceAll('pkg:', '').replace('>', ' → '))}</code>`;
  return `<p><strong>${c.new.length}</strong> new, <strong>${c.existing.length}</strong> existing (accepted), <strong>${c.resolved.length}</strong> resolved since the baseline.</p>
${c.resolved.length > 0 ? `<h4>Resolved</h4>${list(c.resolved.map((r) => `${esc(r.severity.toUpperCase())} <span class="rule-id">${esc(r.ruleId)}</span> ${esc(r.title)}`))}<p class="note">Run <code>gpm baseline update</code> to drop these from the baseline.</p>` : ''}
${c.addedDependencies.length > 0 ? `<h4>Package dependencies added</h4>${list(c.addedDependencies.map(dep))}` : ''}
${c.removedDependencies.length > 0 ? `<h4>Package dependencies removed</h4>${list(c.removedDependencies.map(dep))}` : ''}
${c.addedDependencies.length + c.removedDependencies.length === 0 ? '<p class="note">Package dependencies are unchanged since the baseline.</p>' : ''}`;
}

function rulesHtml(rules: ReportInput['rules']): string {
  if (!rules || rules.boundaries.rules.length === 0) {
    return `<p class="note">No boundary rules are configured. Add <code>boundaries</code> to <code>gpm.config.json</code> to state which parts of the code may depend on which: named groups of folders, then <code>forbid</code>, <code>allow-only</code> and <code>public-api</code> rules.</p>`;
  }
  const { boundaries, violationsPerRule } = rules;
  const rows = boundaries.rules
    .map((r, i) => {
      const n = violationsPerRule[i] ?? 0;
      const what =
        r.kind === 'public-api'
          ? 'Packages are imported through their entry files only'
          : r.kind === 'forbid'
            ? `<code>${esc(r.from)}</code> may not import from ${r.to.map((g) => `<code>${esc(g)}</code>`).join(', ')}`
            : `<code>${esc(r.from)}</code> may import only from itself${r.to.length > 0 ? ` and ${r.to.map((g) => `<code>${esc(g)}</code>`).join(', ')}` : ''}`;
      return `<tr><td>${i}</td><td>${esc(r.kind)}</td><td>${what}${r.reason ? `<br><span class="note">${esc(r.reason)}</span>` : ''}</td><td>${n === 0 ? 'none' : `<strong>${n}</strong>`}</td></tr>`;
    })
    .join('');
  const groups = Object.entries(boundaries.groups)
    .map(
      ([name, prefixes]) =>
        `<tr><td><code>${esc(name)}</code></td><td>${prefixes.map((p) => `<code>${esc(p)}</code>`).join(', ')}</td></tr>`,
    )
    .join('');
  return `<table><thead><tr><th>#</th><th>Kind</th><th>Rule</th><th>Violations</th></tr></thead><tbody>${rows}</tbody></table>
<details><summary>Groups</summary><table><thead><tr><th>Group</th><th>Folders</th></tr></thead><tbody>${groups}</tbody></table><p class="note">A file belongs to the group with the longest matching folder prefix; files in no group are not checked.</p></details>`;
}

/** One self-contained HTML document: inline CSS and SVG, readable without scripts or a server. */
export function renderReport(input: ReportInput): string {
  const { snapshot: s, findings } = input;
  const packages = s.entities.filter((e) => e.type === 'package');
  const files = s.entities.filter((e) => e.type === 'file');
  const fileEdges = s.edges.filter((e) => e.type === 'imports');
  const errors = findings.filter((f) => f.severity === 'error').length;
  const warnings = findings.filter((f) => f.severity === 'warning').length;

  const graph = collapsePackages(analyzePackages(s), NODE_BUDGET);
  const flagged = flaggedPackageLinks(s, findings);
  const diagram = renderDiagram(packageDiagramSpec(graph, flagged));
  const matrix = renderMatrix(buildMatrix(graph), 'matrix', flagged);
  const c = s.coverage;
  const dataModel = dataModelHtml(dataModelOf(s));
  const modules = modulesHtml(s);
  const api = endpointsHtml(s);
  const guards = guardsHtml(s);
  const wiring = contractWiringHtml(s);
  const fields = contractFieldsHtml(s);
  const access = dataAccessHtml(s);

  const head = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(s.repository.name)} · architecture report</title>
<link href="${FONT_LINK}" rel="stylesheet">
<style>${PAGE_CSS}</style>
</head>`;

  const findingsBody =
    findings.length === 0
      ? `<p class="callout">No import cycles${input.rules ? ' and no broken rules' : ''} found among ${plural(files.length, 'file')} in ${plural(packages.length, 'package')}.${
          c.importsUnresolved > 0
            ? ` ${plural(c.importsUnresolved, 'import')} could not be resolved, and a cycle through one of them cannot be seen; see Coverage.`
            : ''
        }</p>`
      : findings.map((f, i) => findingHtml(f, i, input)).join('\n');

  const foundationNote = foundationPackages(graph)
    .map(
      (p) =>
        `<strong>${esc(p.name)}</strong> is the base: ${plural(p.fanIn, 'package')} depend on it, and those links are not drawn so the rest stays readable. The matrix below lists each one.`,
    )
    .join(' ');

  const collapsedNote = graph.collapsed
    ? `<p class="note">Showing ${NODE_BUDGET} nodes: ${plural(graph.collapsed.count, 'package')} with the fewest connections are merged into <strong>+${graph.collapsed.count} packages</strong> (${esc(graph.collapsed.names.join(', '))}). Their dependencies are kept and point at the merged node.</p>`
    : '';

  return `${head}
<body>
<main>
<input type="checkbox" class="dark-mode" id="dark-mode"><label class="dark-toggle" for="dark-mode"><span class="to-dark">Dark mode</span><span class="to-light">Light mode</span></label>
<p class="eyebrow">Architecture report</p>
<h1>${esc(s.repository.name)}</h1>
<p class="meta">revision ${esc(s.revision.commit.slice(0, 7))}${s.revision.dirty ? ' + uncommitted changes' : ''} · scanned ${esc(s.createdAt)} · TypeScript ${esc(s.tool.typescript)}</p>
<nav class="jump" aria-label="Sections"><a href="#findings">Findings</a><a href="#baseline">Baseline</a><a href="#rules">Rules</a><a href="#packages">Package graph</a><a href="#matrix">Matrix</a>${modules ? '<a href="#modules">Modules</a>' : ''}${api ? '<a href="#api">API surface</a>' : ''}${guards ? '<a href="#guards">Guards</a>' : ''}${wiring ? '<a href="#contracts">Contract wiring</a>' : ''}${fields ? '<a href="#fields">Contract fields</a>' : ''}${access ? '<a href="#access">Data access</a>' : ''}${dataModel ? '<a href="#models">Data model</a>' : ''}<a href="#coverage">Coverage</a></nav>
<div class="cards">
<div class="card"><div class="n">${errors + warnings === 0 ? '0' : `${errors} / ${warnings}`}</div><div class="l">${errors + warnings === 0 ? 'Findings' : 'Errors / warnings'}</div></div>
<div class="card"><div class="n">${packages.length}</div><div class="l">Packages · ${files.length} source files</div></div>
<div class="card"><div class="n">${fileEdges.length}</div><div class="l">Import links between files and packages</div></div>
</div>

<h2 id="findings">Findings</h2>
${findingsBody}

<h2 id="baseline">Baseline</h2>
${baselineHtml(input.baseline)}

<h2 id="rules">Rules</h2>
${rulesHtml(input.rules)}

<h2 id="packages">Package graph</h2>
<p class="note">Dependents sit above what they depend on. “N in” counts the packages that depend on a package. Third-party dependencies are not drawn.</p>
${collapsedNote}
${foundationNote ? `<p class="note">${foundationNote}</p>` : ''}
<div class="diagram">${diagram.svg}</div>

<h2 id="matrix">Package matrix</h2>
<p class="note">Row imports from column. In this order every ordinary dependency lies above the diagonal; a cell below it closes a cycle.</p>
<div class="diagram">${matrix}</div>

${
  modules
    ? `${modules}

`
    : ''
}${
    api
      ? `${api}

`
      : ''
  }${fields ? `${fields}\n\n` : ''}${
    wiring
      ? `${wiring}

`
      : ''
  }${
    guards
      ? `${guards}

`
      : ''
  }${
    access
      ? `${access}

`
      : ''
  }${
    dataModel
      ? `${dataModel}

`
      : ''
  }<h2 id="coverage">Coverage and limits</h2>
<p>${plural(c.filesScanned, 'file')} read${c.filesSkipped > 0 ? `, ${c.filesSkipped} left out` : ''}. ${c.importsResolved} imports resolved${c.importsUnresolved > 0 ? `, <strong>${c.importsUnresolved} not resolved</strong>` : ''}. Edges come from static imports only: dynamic imports with computed names and runtime wiring are not seen.</p>
${limitationsHtml(s.limitations)}

<footer>Generated by gpm ${esc(input.toolVersion)} on ${esc(input.generatedAt)} from snapshot <span class="mono">${esc(s.contentHash.slice(0, 12))}</span>. Static file: no scripts, no network needed to read it. Contains short source excerpts.</footer>
</main>
</body>
</html>
`;
}
