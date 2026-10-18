import { stronglyConnected } from './scc.js';

export interface LayerNode {
  id: string;
  name: string;
}

export interface LayerLink {
  from: string;
  to: string;
}

export interface Layering {
  /** Row per node: 0 is something nothing depends on; a dependency always sits in a deeper row. */
  rank: Map<string, number>;
  /** Links that close a cycle: they point against the order, so a diagram draws them upward. */
  back: Set<string>;
  /** Display order, dependents first. */
  position: Map<string, number>;
}

export const linkKey = (from: string, to: string) => `${from}\0${to}`;

/**
 * Layers a dependency graph (`from` depends on `to`). Components of a cycle get a fixed order by
 * name and the links against that order are marked `back`; every other link points downward.
 * Deterministic: input order does not matter.
 */
export function layerGraph(nodes: readonly LayerNode[], links: readonly LayerLink[]): Layering {
  const ids = nodes.map((n) => n.id);
  const nameOf = new Map(nodes.map((n) => [n.id, n.name]));
  const known = new Set(ids);
  const usable = links.filter((l) => known.has(l.from) && known.has(l.to) && l.from !== l.to);

  const successors = new Map<string, string[]>();
  for (const l of usable) successors.set(l.from, [...(successors.get(l.from) ?? []), l.to]);

  const components = stronglyConnected(ids, successors);
  const componentOf = new Map<string, number>();
  components.forEach((c, i) => c.forEach((id) => componentOf.set(id, i)));

  // Kahn's algorithm over the condensation, dependents first, names break ties.
  const waiting = new Map<number, Set<number>>();
  components.forEach((_c, i) => waiting.set(i, new Set()));
  for (const l of usable) {
    const a = componentOf.get(l.from);
    const b = componentOf.get(l.to);
    if (a !== undefined && b !== undefined && a !== b) waiting.get(b)?.add(a);
  }
  const label = (i: number) => components[i]?.map((id) => nameOf.get(id) ?? id).sort()[0] ?? '';
  const ready = [...waiting.keys()].filter((i) => waiting.get(i)?.size === 0);
  const order: number[] = [];
  while (ready.length > 0) {
    ready.sort((x, y) => label(x).localeCompare(label(y)));
    const next = ready.shift();
    if (next === undefined) break;
    order.push(next);
    for (const [i, s] of waiting) {
      if (s.delete(next) && s.size === 0) ready.push(i);
    }
  }

  const position = new Map<string, number>();
  let counter = 0;
  for (const ci of order) {
    const members = [...(components[ci] ?? [])].sort((a, b) =>
      (nameOf.get(a) ?? a).localeCompare(nameOf.get(b) ?? b),
    );
    for (const id of members) position.set(id, counter++);
  }

  const back = new Set<string>();
  for (const l of usable) {
    if (
      componentOf.get(l.from) === componentOf.get(l.to) &&
      (position.get(l.from) ?? 0) > (position.get(l.to) ?? 0)
    ) {
      back.add(linkKey(l.from, l.to));
    }
  }

  const rank = new Map<string, number>(ids.map((id) => [id, 0]));
  for (const id of [...ids].sort((a, b) => (position.get(a) ?? 0) - (position.get(b) ?? 0))) {
    const mine = rank.get(id) ?? 0;
    for (const l of usable) {
      if (l.from === id && !back.has(linkKey(l.from, l.to))) {
        rank.set(l.to, Math.max(rank.get(l.to) ?? 0, mine + 1));
      }
    }
  }
  return { rank, back, position };
}
