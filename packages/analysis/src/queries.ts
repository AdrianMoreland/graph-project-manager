import type { Edge, Snapshot } from '@gpm/model';

/** Read-only questions over one snapshot (ADR 0008). Pure: same snapshot and input, same sorted answer. */

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const byId = (a: Edge, b: Edge) => cmp(a.id, b.id);

/** An entity ID present in the snapshot, or a repo-relative file path turned into its file ID. */
export function resolveId(snapshot: Snapshot, idOrPath: string): string | undefined {
  const has = (id: string) => snapshot.entities.some((e) => e.id === id);
  if (has(idOrPath)) return idOrPath;
  const path = idOrPath.replaceAll('\\', '/').replace(/^\.\//, '');
  return has(`file:${path}`) ? `file:${path}` : undefined;
}

export type Direction = 'out' | 'in' | 'both';

/** Relationships that start (`out`) or end (`in`) at an entity; outgoing first, each sorted by ID. */
export function neighborsOf(
  snapshot: Snapshot,
  id: string,
  direction: Direction,
  types?: readonly Edge['type'][],
): (Edge & { direction: 'out' | 'in' })[] {
  const keep = (e: Edge) => types === undefined || types.includes(e.type);
  const out =
    direction === 'in' ? [] : snapshot.edges.filter((e) => e.from === id && keep(e)).sort(byId);
  const incoming =
    direction === 'out' ? [] : snapshot.edges.filter((e) => e.to === id && keep(e)).sort(byId);
  return [
    ...out.map((e) => ({ ...e, direction: 'out' as const })),
    ...incoming.map((e) => ({ ...e, direction: 'in' as const })),
  ];
}

/** The shortest chain of relationships from one entity to another, or undefined when none exists. */
export function shortestPath(
  snapshot: Snapshot,
  from: string,
  to: string,
  types?: readonly Edge['type'][],
): Edge[] | undefined {
  if (from === to) return [];
  const outgoing = new Map<string, Edge[]>();
  for (const e of [...snapshot.edges].sort(byId)) {
    if (types !== undefined && !types.includes(e.type)) continue;
    outgoing.set(e.from, [...(outgoing.get(e.from) ?? []), e]);
  }
  const reachedBy = new Map<string, Edge>();
  const queue = [from];
  const seen = new Set([from]);
  for (let node = queue.shift(); node !== undefined; node = queue.shift()) {
    for (const e of outgoing.get(node) ?? []) {
      if (seen.has(e.to)) continue;
      seen.add(e.to);
      reachedBy.set(e.to, e);
      if (e.to === to) {
        const hops: Edge[] = [];
        for (let at = to; at !== from;) {
          const hop = reachedBy.get(at);
          if (!hop) break;
          hops.unshift(hop);
          at = hop.from;
        }
        return hops;
      }
      queue.push(e.to);
    }
  }
  return undefined;
}

export interface Impact {
  /** The files the walk started from, sorted. */
  seeds: string[];
  /**
   * Files that import a seed, directly or not: nearest first, then by path. `through` is `file` when the
   * import names the file itself, `package` when it names the package holding it (the package entry may
   * or may not re-export the changed file).
   */
  files: { path: string; distance: number; through: 'file' | 'package'; via: Edge }[];
  packages: string[];
  endpoints: string[];
}

/** What a change to these files or packages can reach: every file importing them, directly or not. */
export function impactOf(snapshot: Snapshot, ids: readonly string[]): Impact {
  const owner = new Map<string, string | null>();
  for (const e of snapshot.entities) if (e.type === 'file') owner.set(e.id, e.package);
  const seeds = new Set<string>();
  for (const id of ids) {
    if (id.startsWith('pkg:')) {
      for (const [file, pkg] of owner) if (pkg === id) seeds.add(file);
    } else if (owner.has(id)) seeds.add(id);
  }

  // Importers of a file, and of a package (a workspace import names the package, not the file).
  const importers = new Map<string, Edge[]>();
  for (const e of [...snapshot.edges].sort(byId)) {
    if (e.type !== 'imports' || !e.from.startsWith('file:')) continue;
    if (!e.to.startsWith('file:') && !e.to.startsWith('pkg:')) continue;
    importers.set(e.to, [...(importers.get(e.to) ?? []), e]);
  }
  const reached = new Map<string, { distance: number; through: 'file' | 'package'; via: Edge }>();
  const expandedPackages = new Set<string>();
  let frontier = [...seeds].sort(cmp);
  for (let distance = 1; frontier.length > 0; distance += 1) {
    const next: string[] = [];
    const visit = (e: Edge, through: 'file' | 'package') => {
      if (seeds.has(e.from) || reached.has(e.from)) return;
      reached.set(e.from, { distance, through, via: e });
      next.push(e.from);
    };
    for (const node of frontier) {
      for (const e of importers.get(node) ?? []) visit(e, 'file');
      const pkg = owner.get(node);
      if (pkg && !expandedPackages.has(pkg)) {
        expandedPackages.add(pkg);
        for (const e of importers.get(pkg) ?? []) {
          // An import from inside the package itself is not a way in from outside.
          if (owner.get(e.from) !== pkg) visit(e, 'package');
        }
      }
    }
    frontier = next.sort(cmp);
  }

  const files = [...reached]
    .map(([id, r]) => ({ path: id.slice('file:'.length), ...r }))
    .sort((a, b) => a.distance - b.distance || cmp(a.path, b.path));
  const touched = new Set([...seeds, ...reached.keys()]);
  const packages = new Set<string>();
  for (const id of touched) {
    const pkg = owner.get(id);
    if (pkg) packages.add(pkg);
  }
  const endpoints = snapshot.entities
    .filter((e) => e.type === 'endpoint' && touched.has(`file:${e.file}`))
    .map((e) => e.id);
  return {
    seeds: [...seeds].sort(cmp),
    files,
    packages: [...packages].sort(cmp),
    endpoints: endpoints.sort(cmp),
  };
}
