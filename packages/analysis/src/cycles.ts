import { createHash } from 'node:crypto';
import type { Edge, Evidence, Finding, Snapshot } from '@gpm/model';
import { cyclicComponents, shortestCycleThrough } from './scc.js';

export const DETECTOR = { name: 'cycles', version: '0.1.0' } as const;

type Level = 'file' | 'package';

interface Graph {
  nodes: string[];
  successors: Map<string, string[]>;
  /** `from\0to` -> edges between that pair (one per import kind at file level). */
  edges: Map<string, Edge[]>;
}

const key = (from: string, to: string) => `${from}\0${to}`;

function buildGraph(snapshot: Snapshot, level: Level): Graph {
  const wantType = level === 'file' ? 'imports' : 'depends_on';
  const nodeType = level === 'file' ? 'file' : 'package';
  const ids = new Set(snapshot.entities.filter((e) => e.type === nodeType).map((e) => e.id));
  const successors = new Map<string, string[]>();
  const edges = new Map<string, Edge[]>();
  for (const e of snapshot.edges) {
    if (e.type !== wantType || !ids.has(e.from) || !ids.has(e.to)) continue;
    successors.set(e.from, [...(successors.get(e.from) ?? []), e.to]);
    edges.set(key(e.from, e.to), [...(edges.get(key(e.from, e.to)) ?? []), e]);
  }
  return { nodes: [...ids].sort(), successors, edges };
}

/** The same graph without type-only edges: what remains is the runtime dependency structure. */
function valueOnly(graph: Graph): Graph {
  const successors = new Map<string, string[]>();
  const edges = new Map<string, Edge[]>();
  for (const [k, list] of graph.edges) {
    const kept = list.filter((e) => !e.attributes.typeOnly);
    if (kept.length === 0) continue;
    edges.set(k, kept);
    const [from, to] = k.split('\0') as [string, string];
    successors.set(from, [...(successors.get(from) ?? []), to]);
  }
  return { nodes: graph.nodes, successors, edges };
}

function fingerprint(ruleId: string, members: readonly string[]): string {
  return createHash('sha256')
    .update(`${ruleId}\0${[...members].sort().join('\0')}`)
    .digest('hex')
    .slice(0, 16);
}

const label = (id: string) => id.replace(/^(file|pkg):/, '');

function makeFinding(
  level: Level,
  members: string[],
  graph: Graph,
  typeOnlyCycle: boolean,
  revision: string,
): Finding {
  const ruleId = `cycles/${level}`;
  const first = members[0] ?? '';
  const cycle = shortestCycleThrough(first, new Set(members), graph.successors);
  const relations = cycle.map((from, i) => {
    const to = cycle[(i + 1) % cycle.length] ?? first;
    const options = graph.edges.get(key(from, to)) ?? [];
    const chosen = options.find((e) => !e.attributes.typeOnly) ?? options[0];
    return { from, to, typeOnly: Boolean(chosen?.attributes.typeOnly), edge: chosen };
  });
  const evidence: Evidence[] = relations.flatMap((r) =>
    r.edge?.evidence[0] ? [r.edge.evidence[0]] : [],
  );
  const noun = level === 'file' ? 'files' : 'packages';
  const path = [...cycle, first].map(label).join(' -> ');
  const fp = fingerprint(ruleId, members);

  return {
    id: `find:${fp}`,
    fingerprint: fp,
    ruleId,
    detector: DETECTOR,
    severity: typeOnlyCycle ? 'warning' : 'error',
    confidence: 'proven',
    assurance: 'deterministic',
    title:
      members.length === 1
        ? `${label(first)} imports itself`
        : `${members.length} ${noun} import each other in a cycle${typeOnlyCycle ? ' (type-only)' : ''}`,
    explanation: `${path}. Every ${noun === 'files' ? 'file' : 'package'} in the cycle depends on the next, so none of them can be understood, tested or changed without the others.${
      typeOnlyCycle
        ? ' Every link that closes the cycle is a type-only import, which is erased at runtime, so it does not affect load order.'
        : ''
    } Scanned revision ${revision.slice(0, 7)}.`,
    recommendation:
      level === 'file'
        ? 'Move the shared declarations into a file both sides import, or invert one dependency so the cycle breaks.'
        : 'Extract what the packages share into a lower-level package, or invert one dependency so the cycle breaks.',
    validation: `Open each import in the evidence list and confirm it exists; the cycle is proven when every ${noun === 'files' ? 'file' : 'package'} on the path imports the next.`,
    affected: members,
    evidence,
    relations: relations.map(({ from, to, typeOnly }) => ({ from, to, typeOnly })),
  };
}

function detectLevel(snapshot: Snapshot, level: Level): Finding[] {
  const graph = buildGraph(snapshot, level);
  const value = valueOnly(graph);
  const revision = snapshot.revision.commit;
  const findings: Finding[] = [];

  const valueCycles = cyclicComponents(value.nodes, value.successors);
  for (const members of valueCycles)
    findings.push(makeFinding(level, members, graph, false, revision));

  // A cycle that exists only because of type-only imports: reported as a warning, once per component.
  const valueMembers = new Set(valueCycles.flat());
  for (const members of cyclicComponents(graph.nodes, graph.successors)) {
    if (members.some((m) => valueMembers.has(m))) continue;
    findings.push(makeFinding(level, members, graph, true, revision));
  }
  return findings.sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * `cycles/file` and `cycles/package`: strongly connected components of the resolved import graph.
 * Deterministic. Imports the extractor could not resolve are not edges (they are limitations), so a
 * cycle through one of them is not reported. Errors are cycles in the runtime (value) graph;
 * warnings are cycles that exist only through type-only imports.
 */
export function detectCycles(snapshot: Snapshot): Finding[] {
  return [...detectLevel(snapshot, 'file'), ...detectLevel(snapshot, 'package')];
}
