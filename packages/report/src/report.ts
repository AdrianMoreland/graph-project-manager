import {
  OTHERS_ID,
  analyzePackages,
  buildMatrix,
  collapsePackages,
  type PackageGraph,
} from '@gpm/analysis';
import type { Finding, Limitation, Snapshot } from '@gpm/model';
import { renderDiagram, type DiagramSpec } from './diagram.js';
import { excerptKey, type Excerpt } from './excerpt.js';
import { esc } from './html.js';
import { renderMatrix } from './matrix.js';
import { FONT_LINK, PAGE_CSS } from './theme.js';

export interface ReportInput {
  snapshot: Snapshot;
  findings: Finding[];
  /** Source lines around each evidence item, keyed by `excerptKey(file, line)`. */
  excerpts: ReadonlyMap<string, Excerpt>;
  /** Passed in so the renderer has no hidden clock. */
  generatedAt: string;
  toolVersion: string;
}

const MAX_LIMITATIONS_SHOWN = 25;
const NODE_BUDGET = 9;

const basename = (p: string) => p.slice(p.lastIndexOf('/') + 1);
const dirname = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '.');
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function packageDiagramSpec(graph: PackageGraph): DiagramSpec {
  const sources = new Set(graph.links.map((l) => l.from));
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
      rank: n.rank,
    })),
    links: graph.links.map((l) => ({ from: l.from, to: l.to, back: l.back, typeOnly: l.typeOnly })),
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
  const spec = cycleDiagramSpec(f, index);
  const drawing = spec ? renderDiagram(spec).svg : '';
  const shown = spec ? spec.nodes.length : 0;
  const more = f.affected.length - shown;
  const evidence = f.evidence
    .map((ev) => {
      const where = `${ev.file}:${ev.startLine}`;
      return `<li><span class="where">${esc(where)}</span>${excerptHtml(input.excerpts.get(excerptKey(ev.file, ev.startLine)))}</li>`;
    })
    .join('');
  return `<article class="finding" id="${esc(f.id)}">
<header><span class="tag ${f.severity}">${esc(f.severity.toUpperCase())}</span><span class="rule-id">${esc(f.ruleId)}</span><h3>${esc(f.title)}</h3></header>
<p>${esc(f.explanation)}</p>
${drawing ? `<div class="diagram">${drawing}</div>` : '<p class="note">This cycle is too large to draw; the path above lists it.</p>'}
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

/** One self-contained HTML document: inline CSS and SVG, readable without scripts or a server. */
export function renderReport(input: ReportInput): string {
  const { snapshot: s, findings } = input;
  const packages = s.entities.filter((e) => e.type === 'package');
  const files = s.entities.filter((e) => e.type === 'file');
  const fileEdges = s.edges.filter((e) => e.type === 'imports');
  const errors = findings.filter((f) => f.severity === 'error').length;
  const warnings = findings.filter((f) => f.severity === 'warning').length;

  const graph = collapsePackages(analyzePackages(s), NODE_BUDGET);
  const diagram = renderDiagram(packageDiagramSpec(graph));
  const matrix = renderMatrix(buildMatrix(graph), 'matrix');
  const c = s.coverage;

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
      ? `<p class="callout">No import cycles found among ${plural(files.length, 'file')} in ${plural(packages.length, 'package')}.${
          c.importsUnresolved > 0
            ? ` ${plural(c.importsUnresolved, 'import')} could not be resolved, and a cycle through one of them cannot be seen; see Coverage.`
            : ''
        }</p>`
      : findings.map((f, i) => findingHtml(f, i, input)).join('\n');

  const collapsedNote = graph.collapsed
    ? `<p class="note">Showing ${NODE_BUDGET} nodes: ${plural(graph.collapsed.count, 'package')} with the fewest connections are merged into <strong>+${graph.collapsed.count} packages</strong> (${esc(graph.collapsed.names.join(', '))}). Their dependencies are kept and point at the merged node.</p>`
    : '';

  return `${head}
<body>
<main>
<p class="eyebrow">Architecture report</p>
<h1>${esc(s.repository.name)}</h1>
<p class="meta">revision ${esc(s.revision.commit.slice(0, 7))}${s.revision.dirty ? ' + uncommitted changes' : ''} · scanned ${esc(s.createdAt)} · TypeScript ${esc(s.tool.typescript)}</p>
<nav class="jump" aria-label="Sections"><a href="#findings">Findings</a><a href="#packages">Package graph</a><a href="#matrix">Matrix</a><a href="#coverage">Coverage</a></nav>
<div class="cards">
<div class="card"><div class="n">${errors + warnings === 0 ? '0' : `${errors} / ${warnings}`}</div><div class="l">${errors + warnings === 0 ? 'Findings' : 'Errors / warnings'}</div></div>
<div class="card"><div class="n">${packages.length}</div><div class="l">Packages · ${files.length} source files</div></div>
<div class="card"><div class="n">${fileEdges.length}</div><div class="l">Import links between files and packages</div></div>
</div>

<h2 id="findings">Findings</h2>
${findingsBody}

<h2 id="packages">Package graph</h2>
<p class="note">Dependents sit above what they depend on. “N in” counts the packages that depend on a package. Third-party dependencies are not drawn.</p>
${collapsedNote}
<div class="diagram">${diagram.svg}</div>

<h2 id="matrix">Package matrix</h2>
<p class="note">Row imports from column. In this order every ordinary dependency lies above the diagonal; a cell below it closes a cycle.</p>
<div class="diagram">${matrix}</div>

<h2 id="coverage">Coverage and limits</h2>
<p>${plural(c.filesScanned, 'file')} read${c.filesSkipped > 0 ? `, ${c.filesSkipped} left out` : ''}. ${c.importsResolved} imports resolved${c.importsUnresolved > 0 ? `, <strong>${c.importsUnresolved} not resolved</strong>` : ''}. Edges come from static imports only: dynamic imports with computed names and runtime wiring are not seen.</p>
${limitationsHtml(s.limitations)}

<footer>Generated by gpm ${esc(input.toolVersion)} on ${esc(input.generatedAt)} from snapshot <span class="mono">${esc(s.contentHash.slice(0, 12))}</span>. Static file: no scripts, no network needed to read it. Contains short source excerpts.</footer>
</main>
</body>
</html>
`;
}
