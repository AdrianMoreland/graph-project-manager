/** Direction of an ego graph: both ways, what uses the entity, or what it uses. */
export type EgoDirection = 'both' | 'in' | 'out';

/**
 * The explorer's view, held in the URL so reload and back restore it. Defaults are left out
 * (depth 1, both ways, blast radius off) to keep links short.
 */
export interface ExploreSearch {
  id?: string;
  depth?: 2 | 3;
  dir?: 'in' | 'out';
  blast?: true;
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
  change: { depth?: number; direction?: EgoDirection; blast?: boolean },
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
  return out;
}
