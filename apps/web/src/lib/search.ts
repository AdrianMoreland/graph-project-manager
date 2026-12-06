import type { ExploreIndex, RoadmapResponse } from '@gpm/model';

export type SearchKind = 'package' | 'file' | 'finding' | 'task' | 'other';

export interface SearchItem {
  kind: SearchKind;
  /** Entity, finding or task ID. */
  id: string;
  /** Main text: a path, a name, a finding or task title. */
  label: string;
  /** Second line: entity type, package, rule. */
  detail: string;
}

const KIND_ORDER: Record<SearchKind, number> = {
  package: 0,
  file: 1,
  finding: 2,
  task: 3,
  other: 4,
};

/** Packages, files, findings and roadmap tasks as one list. The explorer index is optional: the roadmap works without a scan. */
export function buildSearchItems(
  roadmap: RoadmapResponse | undefined,
  index: ExploreIndex | undefined,
): SearchItem[] {
  const items: SearchItem[] = [];
  if (index?.state === 'ready') {
    for (const e of index.entities) {
      const kind: SearchKind = e.type === 'package' || e.type === 'file' ? e.type : 'other';
      items.push({
        kind,
        id: e.id,
        label: e.label,
        detail: e.package && kind !== 'package' ? `${e.type} · ${e.package}` : e.type,
      });
    }
    for (const f of index.findings) {
      items.push({
        kind: 'finding',
        id: f.id,
        label: f.title,
        detail: `${f.severity} · ${f.ruleId} · ${f.status}`,
      });
    }
  }
  for (const m of roadmap?.roadmap.milestones ?? []) {
    for (const t of m.tasks) items.push({ kind: 'task', id: t.id, label: t.title, detail: m.id });
  }
  return items;
}

/** 0 exact, 1 prefix (of the label, its last path segment or the ID), 2 substring; undefined: no match. */
function score(item: SearchItem, q: string): number | undefined {
  const label = item.label.toLowerCase();
  const id = item.id.toLowerCase();
  const base = label.slice(label.lastIndexOf('/') + 1);
  if (label === q || id === q || base === q) return 0;
  if (label.startsWith(q) || base.startsWith(q) || id.startsWith(q)) return 1;
  if (label.includes(q) || id.includes(q)) return 2;
  return undefined;
}

/**
 * Ranks items for a query: exact, then prefix, then substring; every further word must also
 * appear. Ties: packages, files, findings, tasks, other; then shorter labels; then A to Z.
 */
export function searchItems(items: readonly SearchItem[], query: string, limit = 50): SearchItem[] {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const [first, ...rest] = words;
  if (first === undefined) return [];
  const hits: { item: SearchItem; s: number }[] = [];
  for (const item of items) {
    const s = score(item, first);
    if (s === undefined) continue;
    const text = `${item.id} ${item.label} ${item.detail}`.toLowerCase();
    if (rest.every((w) => text.includes(w))) hits.push({ item, s });
  }
  hits.sort(
    (a, b) =>
      a.s - b.s ||
      KIND_ORDER[a.item.kind] - KIND_ORDER[b.item.kind] ||
      a.item.label.length - b.item.label.length ||
      a.item.label.localeCompare(b.item.label),
  );
  return hits.slice(0, limit).map((h) => h.item);
}
