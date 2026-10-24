import type { Snapshot } from '@gpm/model';
import { layerGraph, linkKey } from './layers.js';

export interface PackageNode {
  id: string;
  name: string;
  dir: string;
  files: number;
  /** Row in the layered diagram: 0 is a package nothing depends on, deeper rows are depended upon. */
  rank: number;
  /** Number of other packages that depend on this one. */
  fanIn: number;
  /** Number of external (third-party) packages it depends on. */
  externals: number;
}

export interface PackageLink {
  from: string;
  to: string;
  /** File-level imports this dependency is made of. */
  imports: number;
  typeOnly: boolean;
  /** True for the dependency that closes a cycle: it points against the layer order. */
  back: boolean;
}

export interface PackageGraph {
  nodes: PackageNode[];
  links: PackageLink[];
  /** Package IDs per rank, in display order. */
  layers: string[][];
  hasCycle: boolean;
  /** Set when packages were merged into one node to stay within a diagram's node budget. */
  collapsed?: { count: number; names: string[] };
}

type RawNode = Omit<PackageNode, 'rank' | 'fanIn'>;
type RawLink = Omit<PackageLink, 'back'>;

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function build(rawNodes: RawNode[], rawLinks: RawLink[]): PackageGraph {
  const layering = layerGraph(rawNodes, rawLinks);
  const links: PackageLink[] = rawLinks
    .filter((l) => l.from !== l.to)
    .map((l) => ({ ...l, back: layering.back.has(linkKey(l.from, l.to)) }))
    .sort((a, b) => cmp(a.from, b.from) || cmp(a.to, b.to));

  const fanIn = new Map<string, number>();
  for (const l of links) fanIn.set(l.to, (fanIn.get(l.to) ?? 0) + 1);

  const nodes: PackageNode[] = rawNodes
    .map((n) => ({ ...n, rank: layering.rank.get(n.id) ?? 0, fanIn: fanIn.get(n.id) ?? 0 }))
    .sort((a, b) => a.rank - b.rank || cmp(a.name, b.name));

  const layers: string[][] = [];
  for (const n of nodes) (layers[n.rank] ??= []).push(n.id);

  return {
    nodes,
    links,
    layers: layers.map((l) => l ?? []),
    hasCycle: links.some((l) => l.back),
  };
}

/**
 * Layers the workspace packages for drawing. Dependents sit above what they depend on. Inside a
 * cycle the members get a fixed order and the links against that order are marked `back`, so a
 * diagram can show exactly one upward edge per cycle instead of a hairball.
 */
export function analyzePackages(snapshot: Snapshot): PackageGraph {
  const packages = snapshot.entities.filter((e) => e.type === 'package');
  const ids = new Set(packages.map((p) => p.id));
  const fileCounts = new Map<string, number>();
  for (const e of snapshot.entities) {
    if (e.type === 'file' && e.package)
      fileCounts.set(e.package, (fileCounts.get(e.package) ?? 0) + 1);
  }

  const raw = snapshot.edges.filter((e) => e.type === 'depends_on' && e.from !== e.to);
  const externalCount = new Map<string, number>();
  for (const e of raw) {
    if (ids.has(e.from) && e.to.startsWith('ext:')) {
      externalCount.set(e.from, (externalCount.get(e.from) ?? 0) + 1);
    }
  }

  const rawNodes: RawNode[] = packages.map((p) => ({
    id: p.id,
    name: p.name,
    dir: p.dir,
    files: fileCounts.get(p.id) ?? 0,
    externals: externalCount.get(p.id) ?? 0,
  }));
  const rawLinks: RawLink[] = raw
    .filter((e) => ids.has(e.from) && ids.has(e.to))
    .map((e) => ({
      from: e.from,
      to: e.to,
      imports: e.attributes.imports ?? e.evidence.length,
      typeOnly: Boolean(e.attributes.typeOnly),
    }));
  return build(rawNodes, rawLinks);
}

/**
 * NestJS modules and the `imports` between them in the same shape as the package graph, so the
 * layering, the cycle (back) marking and the matrix are shared. A module that imports another sits
 * above it; a `forwardRef` loop shows as the one link against the layer order.
 */
export function analyzeModules(snapshot: Snapshot): PackageGraph {
  const modules = snapshot.entities.filter((e) => e.type === 'nest_module');
  const ids = new Set(modules.map((m) => m.id));
  const rawNodes: RawNode[] = modules.map((m) => ({
    id: m.id,
    name: m.name,
    dir: m.path,
    files: 0,
    externals: 0,
  }));
  const merged = new Map<string, RawLink>();
  for (const e of snapshot.edges) {
    if (e.type !== 'imports_module' || e.from === e.to || !ids.has(e.from) || !ids.has(e.to))
      continue;
    const key = linkKey(e.from, e.to);
    const link = merged.get(key) ?? { from: e.from, to: e.to, imports: 0, typeOnly: false };
    link.imports += e.evidence.length || 1;
    merged.set(key, link);
  }
  const rawLinks = [...merged.values()];
  return build(rawNodes, rawLinks);
}

export const OTHERS_ID = 'pkg:+others';

/**
 * Keeps a diagram within its node budget: packages in a cycle and the best-connected ones stay,
 * the rest are merged into one `+N packages` node. The merge is declared in `collapsed`, so the
 * reader is told, and no dependency disappears: links to merged packages point at the merged node.
 */
export function collapsePackages(graph: PackageGraph, budget = 9): PackageGraph {
  if (graph.nodes.length <= budget) return graph;

  const inCycle = new Set<string>();
  for (const l of graph.links) {
    if (l.back) {
      inCycle.add(l.from);
      inCycle.add(l.to);
    }
  }
  const degree = new Map<string, number>();
  for (const l of graph.links) {
    degree.set(l.from, (degree.get(l.from) ?? 0) + 1);
    degree.set(l.to, (degree.get(l.to) ?? 0) + 1);
  }
  const score = (id: string) => (inCycle.has(id) ? 1000 : 0) + (degree.get(id) ?? 0);
  const ranked = [...graph.nodes].sort((a, b) => score(b.id) - score(a.id) || cmp(a.name, b.name));
  const kept = new Set(ranked.slice(0, budget - 1).map((n) => n.id));
  const merged = graph.nodes.filter((n) => !kept.has(n.id));
  const target = (id: string) => (kept.has(id) ? id : OTHERS_ID);

  const rawNodes: RawNode[] = [
    ...graph.nodes
      .filter((n) => kept.has(n.id))
      .map(({ id, name, dir, files, externals }) => ({ id, name, dir, files, externals })),
    {
      id: OTHERS_ID,
      name: `+${merged.length} packages`,
      dir: '',
      files: merged.reduce((sum, n) => sum + n.files, 0),
      externals: merged.reduce((sum, n) => sum + n.externals, 0),
    },
  ];
  const combined = new Map<string, RawLink>();
  for (const l of graph.links) {
    const from = target(l.from);
    const to = target(l.to);
    if (from === to) continue;
    const key = linkKey(from, to);
    const existing = combined.get(key);
    if (existing) {
      existing.imports += l.imports;
      existing.typeOnly = existing.typeOnly && l.typeOnly;
    } else {
      combined.set(key, { from, to, imports: l.imports, typeOnly: l.typeOnly });
    }
  }
  const result = build(rawNodes, [...combined.values()]);
  return {
    ...result,
    collapsed: { count: merged.length, names: merged.map((n) => n.name).sort() },
  };
}

export interface PackageMatrix {
  /** Row and column order: dependents first. */
  order: PackageNode[];
  /** `cells[row][col]`: row depends on col. Undefined when it does not. */
  cells: (PackageLink | undefined)[][];
}

/** Dependency structure matrix: with this order every dependency lies above the diagonal except cycle back-links. */
export function buildMatrix(graph: PackageGraph): PackageMatrix {
  const order = graph.nodes;
  const at = new Map(order.map((n, i) => [n.id, i]));
  const cells: (PackageLink | undefined)[][] = order.map(() => order.map(() => undefined));
  for (const l of graph.links) {
    const r = at.get(l.from);
    const c = at.get(l.to);
    if (r !== undefined && c !== undefined) (cells[r] as (PackageLink | undefined)[])[c] = l;
  }
  return { order, cells };
}
