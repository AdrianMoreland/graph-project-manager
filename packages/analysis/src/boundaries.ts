import type { Boundaries, BoundaryRule, Edge, Evidence, Finding, Snapshot } from '@gpm/model';
import { fingerprint } from './fingerprint.js';

export const BOUNDARY_DETECTOR = { name: 'boundaries', version: '0.1.0' } as const;
export const FORBIDDEN_RULE = 'boundary/forbidden-dependency';
export const DEEP_IMPORT_RULE = 'boundary/deep-import';

const ENTRY = /(^|\/)(src\/)?index\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const MAX_EVIDENCE = 5;

export interface BoundaryResult {
  findings: Finding[];
  /** Number of distinct violations per configured rule, in rule order. */
  violationsPerRule: number[];
}

const inside = (path: string, prefix: string) => {
  const p = prefix.replace(/\/+$/, '');
  return path === p || path.startsWith(`${p}/`);
};

/** The group whose longest path prefix contains the path, if any. */
export function groupOf(path: string, groups: Boundaries['groups']): string | undefined {
  let best: { name: string; length: number } | undefined;
  for (const [name, prefixes] of Object.entries(groups)) {
    for (const prefix of prefixes) {
      const length = prefix.replace(/\/+$/, '').length;
      if (inside(path, prefix) && (!best || length > best.length)) best = { name, length };
    }
  }
  return best?.name;
}

const label = (id: string) => id.replace(/^(file|pkg):/, '');

interface Violation {
  ruleIndex: number;
  rule: BoundaryRule;
  from: string;
  to: string;
  edges: Edge[];
  detail: string;
}

/**
 * Evaluates the configured boundary rules over the file-level import graph.
 * `forbid` and `allow-only` compare the groups of the importing and imported side;
 * `public-api` flags imports that reach a package's files other than through its entry files.
 * Deterministic: every finding is a resolved import edge matched against configuration.
 */
export function detectBoundaries(
  snapshot: Snapshot,
  boundaries: Boundaries | undefined,
): BoundaryResult {
  const rules = boundaries?.rules ?? [];
  const violationsPerRule = rules.map(() => 0);
  if (!boundaries || rules.length === 0) return { findings: [], violationsPerRule };

  const files = new Map(
    snapshot.entities.flatMap((e) => (e.type === 'file' ? [[e.id, e] as const] : [])),
  );
  const packages = new Map(
    snapshot.entities.flatMap((e) => (e.type === 'package' ? [[e.id, e] as const] : [])),
  );

  // Entry files per package, from configuration or the usual index file.
  const entries = new Map<string, Set<string>>();
  const publicRule = rules.find((r) => r.kind === 'public-api');
  for (const pkg of packages.values()) {
    const configured =
      publicRule?.kind === 'public-api' ? publicRule.entries?.[pkg.name] : undefined;
    const found =
      configured ??
      [...files.values()]
        .filter(
          (f) =>
            f.package === pkg.id &&
            ENTRY.test(f.path) &&
            f.path.split('/').length - pkg.dir.split('/').length <= 2,
        )
        .map((f) => f.path);
    if (found.length > 0) entries.set(pkg.id, new Set(found));
  }

  const found = new Map<string, Violation>();
  const record = (v: Omit<Violation, 'edges'>, edge: Edge) => {
    const key = `${v.ruleIndex}\0${v.from}\0${v.to}`;
    const existing = found.get(key);
    if (existing) existing.edges.push(edge);
    else found.set(key, { ...v, edges: [edge] });
  };

  for (const edge of snapshot.edges) {
    if (edge.type !== 'imports') continue;
    const from = files.get(edge.from);
    if (!from) continue;
    const fromGroup = groupOf(from.path, boundaries.groups);
    const toFile = files.get(edge.to);
    const toPackage = packages.get(edge.to);
    const toPath = toFile?.path ?? toPackage?.dir;
    const toGroup = toPath === undefined ? undefined : groupOf(toPath, boundaries.groups);

    rules.forEach((rule, ruleIndex) => {
      if (rule.kind === 'forbid') {
        if (fromGroup === rule.from && toGroup !== undefined && rule.to.includes(toGroup)) {
          record(
            {
              ruleIndex,
              rule,
              from: edge.from,
              to: edge.to,
              detail: `"${rule.from}" may not import from "${toGroup}"`,
            },
            edge,
          );
        }
      } else if (rule.kind === 'allow-only') {
        if (
          fromGroup === rule.from &&
          toGroup !== undefined &&
          toGroup !== rule.from &&
          !rule.to.includes(toGroup)
        ) {
          const allowed = [rule.from, ...rule.to].map((g) => `"${g}"`).join(', ');
          record(
            {
              ruleIndex,
              rule,
              from: edge.from,
              to: edge.to,
              detail: `"${rule.from}" may only import from ${allowed}, not from "${toGroup}"`,
            },
            edge,
          );
        }
      } else if (toFile && toFile.package && from.package && toFile.package !== from.package) {
        const api = entries.get(toFile.package);
        if (api && !api.has(toFile.path)) {
          const target = packages.get(toFile.package)?.name ?? toFile.package;
          record(
            {
              ruleIndex,
              rule,
              from: edge.from,
              to: edge.to,
              detail: `${target} is imported through ${[...api].join(' or ')} only`,
            },
            edge,
          );
        }
      }
    });
  }

  const findings: Finding[] = [...found.values()].map((v) => {
    violationsPerRule[v.ruleIndex] = (violationsPerRule[v.ruleIndex] ?? 0) + 1;
    const deep = v.rule.kind === 'public-api';
    const ruleId = deep ? DEEP_IMPORT_RULE : FORBIDDEN_RULE;
    const fp = fingerprint(ruleId, [
      v.from,
      v.to,
      `${v.rule.kind}:${v.rule.kind === 'public-api' ? '' : v.rule.from}`,
    ]);
    const evidence: Evidence[] = v.edges.flatMap((e) => e.evidence).slice(0, MAX_EVIDENCE);
    const typeOnly = v.edges.every((e) => Boolean(e.attributes.typeOnly));
    return {
      id: `find:${fp}`,
      fingerprint: fp,
      ruleId,
      detector: BOUNDARY_DETECTOR,
      severity: v.rule.severity ?? 'error',
      confidence: 'proven',
      assurance: 'deterministic',
      title: deep
        ? `${label(v.from)} reaches into ${label(v.to)}`
        : `${label(v.from)} depends on ${label(v.to)}`,
      explanation: `${v.rule.reason ? `${v.rule.reason} ` : ''}Rule boundaries.rules[${v.ruleIndex}] (${v.rule.kind}): ${v.detail}.${typeOnly ? ' The import is type-only, so it adds no runtime coupling but still crosses the boundary.' : ''}`,
      recommendation: deep
        ? 'Import through the package entry file instead, or export what is needed from it.'
        : 'Remove the import, or move what both sides need into a package both are allowed to use. If the dependency is intended, change the rule in gpm.config.json.',
      validation: `Open the evidence line and confirm the import. The rule is boundaries.rules[${v.ruleIndex}] in gpm.config.json; the group of each side is decided by the longest matching path prefix in boundaries.groups.`,
      affected: [v.from, v.to],
      evidence:
        evidence.length > 0
          ? evidence
          : [
              {
                kind: 'source-range',
                file: label(v.from),
                startLine: 1,
                startCol: 1,
                endLine: 1,
                endCol: 1,
              },
            ],
      relations: [{ from: v.from, to: v.to, typeOnly }],
    };
  });

  findings.sort((a, b) => a.ruleId.localeCompare(b.ruleId) || a.id.localeCompare(b.id));
  return { findings, violationsPerRule };
}
