/** Direction of an ego graph: both ways, what uses the entity, or what it uses. */
export type EgoDirection = 'both' | 'in' | 'out';

/** How the graph folds into groups; unset means "by package once the graph is large". */
export type Collapse = 'package' | 'directory' | 'none';

/** Edge kinds the filter can hide (the order is the order of the checkboxes). */
export const EDGE_KINDS = ['static', 'dynamic', 'reexport', 'type-only', 'framework'] as const;
export type EdgeKind = (typeof EDGE_KINDS)[number];

/**
 * The explorer's view, held in the URL so reload and back restore it. Defaults are left out
 * (depth 1, both ways, blast radius off) to keep links short.
 */
export interface ExploreSearch {
  id?: string;
  depth?: 2 | 3;
  dir?: 'in' | 'out';
  blast?: true;
  /** Group the graph by package or directory (`none`: never). */
  collapse?: Collapse;
  /** Keys of the groups shown expanded. */
  open?: string[];
  /** Edge kinds left out of the graph. */
  skip?: EdgeKind[];
  /** Matrix cell `row|column`; read here so the M13.3 matrix can hold its selection in the same place. */
  cell?: string;
  /** Entities visited before this one, oldest first: the breadcrumbs. */
  trail?: string[];
}

export const MAX_TRAIL = 5;

const isText = (v: unknown): v is string => typeof v === 'string' && v !== '';

export function parseExploreSearch(raw: Record<string, unknown>): ExploreSearch {
  const out: ExploreSearch = {};
  if (isText(raw.id)) out.id = raw.id;
  const depth = Number(raw.depth);
  if (depth === 2 || depth === 3) out.depth = depth;
  if (raw.dir === 'in' || raw.dir === 'out') out.dir = raw.dir;
  if (raw.blast === true || raw.blast === 'true') out.blast = true;
  if (raw.collapse === 'package' || raw.collapse === 'directory' || raw.collapse === 'none')
    out.collapse = raw.collapse;
  if (Array.isArray(raw.open)) {
    const open = [...new Set(raw.open.filter(isText))].sort();
    if (open.length > 0) out.open = open;
  }
  if (Array.isArray(raw.skip)) {
    const skip = EDGE_KINDS.filter((k) => (raw.skip as unknown[]).includes(k));
    if (skip.length > 0) out.skip = skip;
  }
  if (isText(raw.cell)) out.cell = raw.cell;
  if (Array.isArray(raw.trail)) {
    const trail = raw.trail.filter(isText).slice(-MAX_TRAIL);
    if (trail.length > 0) out.trail = trail;
  }
  return out;
}

/** Search for opening `next` from `current`: the graph controls carry over and the current entity joins the trail. */
export function openEntity(current: ExploreSearch, next: string): ExploreSearch {
  const out: ExploreSearch = { id: next };
  if (current.depth) out.depth = current.depth;
  if (current.dir) out.dir = current.dir;
  if (current.blast) out.blast = true;
  if (current.collapse) out.collapse = current.collapse;
  if (current.skip) out.skip = current.skip;
  if (current.id && current.id !== next) {
    const trail = [...(current.trail ?? []).filter((t) => t !== next), current.id].slice(
      -MAX_TRAIL,
    );
    out.trail = trail;
  } else if (current.trail) out.trail = current.trail;
  return out;
}

/** The same view with some graph controls changed; unchanged keys keep their value, defaults drop out. */
export function withControls(
  current: ExploreSearch,
  change: {
    depth?: number;
    direction?: EgoDirection;
    blast?: boolean;
    collapse?: Collapse | 'auto';
    /** Expand this group if it is folded, fold it if it is expanded. */
    toggleOpen?: string;
    /** Hide this edge kind if it is shown, show it if it is hidden. */
    toggleKind?: EdgeKind;
  },
): ExploreSearch {
  const out: ExploreSearch = { ...current };
  if (change.depth !== undefined) {
    if (change.depth === 2 || change.depth === 3) out.depth = change.depth;
    else delete out.depth;
  }
  if (change.direction !== undefined) {
    if (change.direction === 'both') delete out.dir;
    else out.dir = change.direction;
  }
  if (change.blast !== undefined) {
    if (change.blast) out.blast = true;
    else delete out.blast;
  }
  if (change.collapse !== undefined) {
    if (change.collapse === 'auto') delete out.collapse;
    else out.collapse = change.collapse;
    // Group keys mean different things per grouping, so a new grouping starts folded.
    delete out.open;
  }
  if (change.toggleOpen !== undefined) {
    const open = new Set(out.open ?? []);
    if (!open.delete(change.toggleOpen)) open.add(change.toggleOpen);
    if (open.size > 0) out.open = [...open].sort();
    else delete out.open;
  }
  if (change.toggleKind !== undefined) {
    const skip = new Set(out.skip ?? []);
    if (!skip.delete(change.toggleKind)) skip.add(change.toggleKind);
    const kinds = EDGE_KINDS.filter((k) => skip.has(k));
    if (kinds.length > 0) out.skip = kinds;
    else delete out.skip;
  }
  return out;
}
