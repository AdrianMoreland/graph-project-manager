import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { impactOf, neighborsOf, resolveId, reviewSuppressions, shortestPath } from '@gpm/analysis';
import {
  MCP_DEFAULT_LIMIT,
  type DiffOutput,
  type Edge,
  type Finding,
  type FindingsOutput,
  type ImpactOutput,
  type McpEdge,
  type McpFindingStatus,
  type McpSnapshotInfo,
  type NeighborsOutput,
  type PathOutput,
  type Snapshot,
} from '@gpm/model';
import { compareRepository } from '../baseline.js';
import { computeDiff, loadBase } from '../diff.js';
import { loadLatest, readKnipFindings } from '../scan.js';
import { readSuppressionsFile } from '../suppressions-file.js';

/** Where the server reads from. Nothing here is ever written. */
export interface McpContext {
  root: string;
  /** Directory holding `.gpm/` (the `--out` of `gpm scan`). */
  out: string;
  /** A saved `knip --reporter json` result to add as findings, as on `gpm check --knip`. */
  knip?: string;
  /** Today as `YYYY-MM-DD` (UTC), for suppression expiry. */
  today(): string;
}

/** A tool's answer, or a message for the caller (no snapshot, unknown ID, bad input). */
export type ToolResult<T> = { ok: true; value: T } | { ok: false; error: string };

const fail = (error: string) => ({ ok: false as const, error });
const STALE_LIST = 20;

/** The latest snapshot and whether the files on disk still match it. Read on every call, so a rescan is picked up. */
export function loadSnapshot(
  ctx: McpContext,
): { snapshot: Snapshot; info: McpSnapshotInfo } | { error: string } {
  const loaded = loadLatest(ctx.out);
  if ('error' in loaded) return loaded;
  const { snapshot } = loaded;
  const changed: string[] = [];
  for (const e of snapshot.entities) {
    if (e.type !== 'file') continue;
    let hash: string | undefined;
    try {
      hash = createHash('sha1')
        .update(readFileSync(join(ctx.root, e.path), 'utf8'))
        .digest('hex');
    } catch {
      hash = undefined;
    }
    if (hash !== e.hash) changed.push(e.path);
  }
  changed.sort();
  return {
    snapshot,
    info: {
      commit: snapshot.revision.commit,
      dirty: snapshot.revision.dirty,
      contentHash: snapshot.contentHash,
      stale: changed.length > 0,
      changedFiles: changed.slice(0, STALE_LIST),
    },
  };
}

export function toMcpEdge(e: Edge): McpEdge {
  return {
    id: e.id,
    type: e.type,
    from: e.from,
    to: e.to,
    origin: e.origin,
    assurance: e.assurance,
    ...(e.attributes.typeOnly !== undefined ? { typeOnly: e.attributes.typeOnly } : {}),
    evidence: e.evidence,
  };
}

function cap<T>(items: readonly T[], limit: number | undefined) {
  const n = limit ?? MCP_DEFAULT_LIMIT;
  return { items: items.slice(0, n), total: items.length, truncated: items.length > n };
}

const unknownId = (id: string) =>
  fail(
    `${id} is not in the snapshot. Use an entity ID (file:, pkg:, ...) or a repo-relative file path.`,
  );

export function neighborsTool(
  ctx: McpContext,
  input: {
    id: string;
    direction?: 'out' | 'in' | 'both';
    edgeTypes?: Edge['type'][];
    limit?: number;
  },
): ToolResult<NeighborsOutput> {
  const loaded = loadSnapshot(ctx);
  if ('error' in loaded) return fail(loaded.error);
  const id = resolveId(loaded.snapshot, input.id);
  if (id === undefined) return unknownId(input.id);
  const entity = loaded.snapshot.entities.find((e) => e.id === id);
  const edges = neighborsOf(loaded.snapshot, id, input.direction ?? 'both', input.edgeTypes);
  const capped = cap(edges, input.limit);
  return {
    ok: true,
    value: {
      snapshot: loaded.info,
      id,
      entityType: entity?.type ?? 'unknown',
      edges: capped.items.map((e) => ({ ...toMcpEdge(e), direction: e.direction })),
      total: capped.total,
      truncated: capped.truncated,
    },
  };
}

export function pathTool(
  ctx: McpContext,
  input: { from: string; to: string; edgeTypes?: Edge['type'][] },
): ToolResult<PathOutput> {
  const loaded = loadSnapshot(ctx);
  if ('error' in loaded) return fail(loaded.error);
  const from = resolveId(loaded.snapshot, input.from);
  if (from === undefined) return unknownId(input.from);
  const to = resolveId(loaded.snapshot, input.to);
  if (to === undefined) return unknownId(input.to);
  const hops = shortestPath(loaded.snapshot, from, to, input.edgeTypes);
  return {
    ok: true,
    value: {
      snapshot: loaded.info,
      from,
      to,
      found: hops !== undefined,
      hops: (hops ?? []).map(toMcpEdge),
    },
  };
}

export function impactTool(
  ctx: McpContext,
  input: { ids: string[]; limit?: number },
): ToolResult<ImpactOutput> {
  const loaded = loadSnapshot(ctx);
  if ('error' in loaded) return fail(loaded.error);
  const ids: string[] = [];
  for (const raw of input.ids) {
    const id = resolveId(loaded.snapshot, raw);
    if (id === undefined) return unknownId(raw);
    if (!id.startsWith('file:') && !id.startsWith('pkg:'))
      return fail(`${id} is neither a file nor a package; impact follows file imports.`);
    ids.push(id);
  }
  const impact = impactOf(loaded.snapshot, ids);
  const capped = cap(impact.files, input.limit);
  const endpoints = cap(impact.endpoints, input.limit);
  return {
    ok: true,
    value: {
      snapshot: loaded.info,
      seeds: impact.seeds,
      files: capped.items.map((f) => ({
        path: f.path,
        distance: f.distance,
        through: f.through,
        via: toMcpEdge(f.via),
      })),
      packages: impact.packages,
      endpoints: endpoints.items,
      endpointsTotal: endpoints.total,
      total: capped.total,
      truncated: capped.truncated || endpoints.truncated,
    },
  };
}

/** Within `dir` or one of its subdirectories. */
function inside(dir: string, path: string): boolean {
  const rel = relative(dir, path);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

export function touches(f: { evidence: Finding['evidence'] }, path: string): boolean {
  const prefix = path.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/$/, '');
  return f.evidence.some((e) => e.file === prefix || e.file.startsWith(`${prefix}/`));
}

/** Findings as `gpm check` sees them: the baseline and suppressions applied. */
export function findingsTool(
  ctx: McpContext,
  input: {
    ruleId?: string;
    severity?: 'error' | 'warning' | 'info';
    status?: McpFindingStatus;
    path?: string;
    limit?: number;
  },
): ToolResult<FindingsOutput> {
  const loaded = loadSnapshot(ctx);
  if ('error' in loaded) return fail(loaded.error);
  const knip = readKnipFindings(ctx.knip, loaded.snapshot);
  if ('error' in knip) return fail(knip.error);
  const compared = compareRepository(ctx.root, loaded.snapshot, knip.findings);
  if ('error' in compared) return fail(compared.error);
  const suppressions = readSuppressionsFile(ctx.root);
  if (suppressions.kind === 'invalid') return fail(suppressions.reason);
  const review = reviewSuppressions(
    compared.comparison,
    suppressions.kind === 'ok' ? suppressions.file : undefined,
    ctx.today(),
  );
  const active = new Map(review.active.map((a) => [a.finding.fingerprint, a.suppression]));
  const expired = new Map(review.expired.map((e) => [e.finding.fingerprint, e.suppression]));
  const isNew = new Set(compared.comparison.new.map((f) => f.fingerprint));

  const all = compared.findings.map((f) => {
    const suppression = active.get(f.fingerprint) ?? expired.get(f.fingerprint);
    const status: McpFindingStatus = active.has(f.fingerprint)
      ? 'suppressed'
      : expired.has(f.fingerprint)
        ? 'expired'
        : isNew.has(f.fingerprint)
          ? 'new'
          : 'baselined';
    return {
      id: f.id,
      fingerprint: f.fingerprint,
      ruleId: f.ruleId,
      severity: f.severity,
      confidence: f.confidence,
      assurance: f.assurance,
      status,
      title: f.title,
      explanation: f.explanation,
      recommendation: f.recommendation,
      validation: f.validation,
      ...(suppression
        ? { suppression: { reason: suppression.reason, expires: suppression.expires } }
        : {}),
      affected: f.affected,
      evidence: f.evidence,
    };
  });
  const kept = all
    .filter((f) => input.ruleId === undefined || f.ruleId === input.ruleId)
    .filter((f) => input.severity === undefined || f.severity === input.severity)
    .filter((f) => input.status === undefined || f.status === input.status)
    .filter((f) => input.path === undefined || touches(f, input.path));
  const capped = cap(kept, input.limit);
  return {
    ok: true,
    value: {
      snapshot: loaded.info,
      baseline: compared.hasBaseline,
      findings: capped.items,
      total: capped.total,
      truncated: capped.truncated,
    },
  };
}

/** The latest snapshot compared with a saved snapshot, or with `gpm.baseline.json` (packages only). */
export function diffTool(
  ctx: McpContext,
  input: { baseSnapshot?: string; limit?: number },
): ToolResult<DiffOutput> {
  const loaded = loadSnapshot(ctx);
  if ('error' in loaded) return fail(loaded.error);
  let basePath: string | undefined;
  if (input.baseSnapshot !== undefined) {
    basePath = resolve(ctx.root, input.baseSnapshot);
    if (!inside(ctx.root, basePath) && !inside(ctx.out, basePath))
      return fail('baseSnapshot must be inside the repository or the output directory.');
  }
  const base = loadBase(ctx.root, basePath);
  if ('error' in base) return fail(base.error);
  const diff = computeDiff(base, loaded.snapshot);
  const n = input.limit ?? MCP_DEFAULT_LIMIT;
  let truncated = false;
  const take = <T>(items: readonly T[]): T[] => {
    if (items.length > n) truncated = true;
    return items.slice(0, n);
  };
  const edgesOf = (s: Snapshot) => new Map(s.edges.map((e) => [e.id, e]));
  const headEdges = edgesOf(loaded.snapshot);
  const baseEdges = base.kind === 'snapshot' ? edgesOf(base.snapshot) : new Map<string, Edge>();
  const detail = diff.detail
    ? {
        files: {
          added: take(diff.detail.files.added),
          removed: take(diff.detail.files.removed),
          changed: take(diff.detail.files.changed),
        },
        imports: {
          added: take(diff.detail.imports.added).flatMap((i) => {
            const e = headEdges.get(i.id);
            return e ? [toMcpEdge(e)] : [];
          }),
          removed: take(diff.detail.imports.removed).flatMap((i) => {
            const e = baseEdges.get(i.id);
            return e ? [toMcpEdge(e)] : [];
          }),
        },
        affectedFiles: take(diff.detail.affectedFiles),
      }
    : null;
  return {
    ok: true,
    value: {
      snapshot: loaded.info,
      base: diff.base,
      dependencies: {
        added: take(diff.dependencies.added),
        removed: take(diff.dependencies.removed),
      },
      detail,
      truncated,
    },
  };
}
