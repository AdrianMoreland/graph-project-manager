import type { Edge, Snapshot } from '@gpm/model';
import type { Direction } from './queries.js';

/** Above this many nodes an ego graph is collapsed by package before it is drawn (ADR 0009). */
export const EGO_COLLAPSE_ABOVE = 300;
/** Distance between layers and between rows, in layout units (pixels at zoom 1). */
export const EGO_COLUMN = 280;
export const EGO_ROW = 36;
/** A layer with more nodes than this wraps into several side-by-side sub-columns. */
export const EGO_MAX_ROWS = 24;

export interface EgoOptions {
  /** How many hops to follow, 1 to 3. */
  depth: number;
  direction: Direction;
  /** Collapse by package above this many nodes; default EGO_COLLAPSE_ABOVE. */
  collapseAbove?: number;
}

export interface EgoNode {
  /** Entity ID, or `group:<package or type>@<layer>` for a collapsed group. */
  id: string;
  /** 0 for the focus; +n: n hops along what it uses; -n: n hops back along what uses it. */
  layer: number;
  x: number;
  y: number;
  /** Entities this node stands for: 1, or the size of a collapsed group. */
  members: number;
  /** For a group: the package ID (or the entity type when there is no package) it collapses. */
  group?: string;
}

export interface EgoEdge {
  from: string;
  to: string;
  /** Relationships this edge stands for: 1, or more between collapsed groups. */
  count: number;
  /** True only when every relationship behind the edge is type-only. */
  typeOnly: boolean;
}

export interface EgoGraph {
  focus: string;
  nodes: EgoNode[];
  edges: EgoEdge[];
  collapsed: boolean;
  /** Size before collapsing. */
  entities: number;
  relationships: number;
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** Signed hop distance from the focus: + along what it uses, - along what uses it. */
function layersAround(snapshot: Snapshot, focus: string, depth: number, direction: Direction) {
  const out = new Map<string, string[]>();
  const into = new Map<string, string[]>();
  for (const e of snapshot.edges) {
    if (e.from === e.to) continue;
    push(out, e.from, e.to);
    push(into, e.to, e.from);
  }
  const walk = (next: Map<string, string[]>) => {
    const dist = new Map<string, number>([[focus, 0]]);
    let frontier = [focus];
    for (let d = 1; d <= depth && frontier.length > 0; d += 1) {
      const reached: string[] = [];
      for (const node of frontier) {
        for (const n of next.get(node) ?? []) {
          if (dist.has(n)) continue;
          dist.set(n, d);
          reached.push(n);
        }
      }
      frontier = reached;
    }
    return dist;
  };
  const layer = new Map<string, number>([[focus, 0]]);
  const down = direction === 'in' ? new Map<string, number>() : walk(out);
  const up = direction === 'out' ? new Map<string, number>() : walk(into);
  for (const [id, d] of down) if (id !== focus) layer.set(id, d);
  // A node reached both ways sits on its nearer side; a tie goes to the "uses" side.
  for (const [id, d] of up) {
    if (id === focus) continue;
    const seen = layer.get(id);
    if (seen === undefined || d < seen) layer.set(id, -d);
  }
  return layer;
}

/**
 * Positions in ranked layers: the focus in the middle column, what it uses to the right, what uses it
 * to the left. Each column is ordered by the mean row of its neighbours in the column nearer the focus
 * (one sweep outward), ties by ID, so the same graph always gets the same picture.
 */
export function rankedLayout(
  nodes: readonly { id: string; layer: number }[],
  edges: readonly { from: string; to: string }[],
): Map<string, { x: number; y: number }> {
  const neighbours = new Map<string, string[]>();
  for (const e of edges) {
    push(neighbours, e.from, e.to);
    push(neighbours, e.to, e.from);
  }
  const columns = new Map<number, string[]>();
  for (const n of nodes) push(columns, n.layer, n.id);
  const layerOf = new Map(nodes.map((n) => [n.id, n.layer]));
  const row = new Map<string, number>();
  const place = (layer: number, inner: number | undefined) => {
    const ids = [...(columns.get(layer) ?? [])];
    const key = (id: string) => {
      if (inner === undefined) return 0;
      const rows = (neighbours.get(id) ?? [])
        .filter((n) => layerOf.get(n) === inner)
        .map((n) => row.get(n) ?? 0);
      return rows.length === 0
        ? Number.POSITIVE_INFINITY
        : rows.reduce((a, b) => a + b) / rows.length;
    };
    const keys = new Map(ids.map((id) => [id, key(id)]));
    ids.sort((a, b) => (keys.get(a) ?? 0) - (keys.get(b) ?? 0) || cmp(a, b));
    ids.forEach((id, i) => row.set(id, i - (ids.length - 1) / 2));
  };
  const layers = [...columns.keys()];
  place(0, undefined);
  for (let l = 1; l <= Math.max(0, ...layers); l += 1) place(l, l - 1);
  for (let l = -1; l >= Math.min(0, ...layers); l -= 1) place(l, l + 1);
  // Wrap tall layers: each takes as many sub-columns as it needs, side by side, in layer order,
  // so the focus stays at x 0 and a dense layer grows wider instead of thousands of pixels tall.
  const sorted = [...columns.keys()].sort((a, b) => a - b);
  const start = new Map<number, number>();
  let cursor = 0;
  for (const l of sorted) {
    start.set(l, cursor);
    cursor += Math.ceil((columns.get(l)?.length ?? 0) / EGO_MAX_ROWS);
  }
  const origin = start.get(0) ?? 0;
  const pos = new Map<string, { x: number; y: number }>();
  for (const l of sorted) {
    const ids = [...(columns.get(l) ?? [])].sort((a, b) => (row.get(a) ?? 0) - (row.get(b) ?? 0));
    for (let i = 0; i < ids.length; i += EGO_MAX_ROWS) {
      const chunk = ids.slice(i, i + EGO_MAX_ROWS);
      const sub = (start.get(l) ?? 0) + i / EGO_MAX_ROWS - origin;
      chunk.forEach((id, j) =>
        pos.set(id, { x: sub * EGO_COLUMN, y: (j - (chunk.length - 1) / 2) * EGO_ROW }),
      );
    }
  }
  return pos;
}

/** The neighbourhood of one entity up to `depth` hops, laid out in ranked layers, collapsed when large. */
export function egoGraph(snapshot: Snapshot, focus: string, options: EgoOptions): EgoGraph {
  const depth = Math.min(3, Math.max(1, Math.trunc(options.depth)));
  const layer = layersAround(snapshot, focus, depth, options.direction);
  const inside = (e: Edge) => e.from !== e.to && layer.has(e.from) && layer.has(e.to);
  const rels = snapshot.edges.filter(inside);
  const limit = options.collapseAbove ?? EGO_COLLAPSE_ABOVE;
  const collapsed = layer.size > limit;

  const owner = new Map<string, string>();
  for (const e of snapshot.entities) {
    owner.set(e.id, 'package' in e && typeof e.package === 'string' ? e.package : e.type);
  }
  const nodeOf = (id: string) =>
    !collapsed || id === focus ? id : `group:${owner.get(id) ?? 'unknown'}@${layer.get(id) ?? 0}`;

  const nodes = new Map<string, { id: string; layer: number; members: number; group?: string }>();
  for (const [id, l] of layer) {
    const key = nodeOf(id);
    const seen = nodes.get(key);
    if (seen) seen.members += 1;
    else
      nodes.set(key, {
        id: key,
        layer: l,
        members: 1,
        ...(key === id ? {} : { group: owner.get(id) ?? 'unknown' }),
      });
  }
  const edges = new Map<string, EgoEdge>();
  for (const e of rels) {
    const from = nodeOf(e.from);
    const to = nodeOf(e.to);
    if (from === to) continue;
    const key = `${from}\u0000${to}`;
    const typeOnly = e.attributes.typeOnly === true;
    const seen = edges.get(key);
    if (seen) {
      seen.count += 1;
      seen.typeOnly &&= typeOnly;
    } else edges.set(key, { from, to, count: 1, typeOnly });
  }

  const nodeList = [...nodes.values()].sort((a, b) => a.layer - b.layer || cmp(a.id, b.id));
  const edgeList = [...edges.values()].sort((a, b) => cmp(a.from, b.from) || cmp(a.to, b.to));
  const pos = rankedLayout(nodeList, edgeList);
  return {
    focus,
    nodes: nodeList.map((n) => ({ ...n, ...(pos.get(n.id) ?? { x: 0, y: 0 }) })),
    edges: edgeList,
    collapsed,
    entities: layer.size,
    relationships: rels.length,
  };
}
