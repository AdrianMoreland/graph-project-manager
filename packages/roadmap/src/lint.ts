import type { ParseIssue, Roadmap, RoadmapTask, TaskState } from '@gpm/model';

export interface LintOptions {
  /** Whether a repo-relative path from a `docs:` key exists. Omit to skip link checking. */
  fileExists?: (repoRelativePath: string) => boolean;
  /** Derived verification state per task ID. Omit when no results exist; nothing is then warned. */
  verification?: ReadonlyMap<string, TaskState>;
}

/**
 * Cross-reference and completeness rules over a parsed roadmap (docs/architecture/roadmap-integration.md).
 * Returns the parse issues plus lint issues, ordered by line. Pure: no I/O besides `fileExists`.
 */
export function lintRoadmap(roadmap: Roadmap, options: LintOptions = {}): ParseIssue[] {
  const issues: ParseIssue[] = [...roadmap.issues];
  const add = (severity: ParseIssue['severity'], code: string, message: string, line: number) =>
    issues.push({ severity, code, message, line });

  const tasks = roadmap.milestones.flatMap((m) => m.tasks);
  const taskById = new Map<string, RoadmapTask>();
  const decisionById = new Map(roadmap.decisions.map((d) => [d.id, d]));
  const known = new Set<string>();

  const claim = (id: string, kind: string, line: number) => {
    if (known.has(id))
      add('error', 'duplicate-id', `${kind} ID ${id} is used more than once`, line);
    known.add(id);
  };
  for (const m of roadmap.milestones) claim(m.id, 'milestone', m.line);
  for (const t of tasks) {
    claim(t.id, 'task', t.line);
    if (!taskById.has(t.id)) taskById.set(t.id, t);
  }
  for (const d of roadmap.decisions) claim(d.id, 'decision', d.line);

  const milestoneDetail = new Map(roadmap.milestones.map((m) => [m.id, m.detail]));

  for (const t of tasks) {
    for (const dep of t.depends) {
      if (!known.has(dep))
        add('error', 'unknown-dependency', `${t.id} depends on unknown ${dep}`, t.line);
    }

    if (t.status !== 'dropped' && milestoneDetail.get(t.milestoneId) === 'full' && !t.accept) {
      add('error', 'missing-accept', `${t.id} has no "accept:" line`, t.line);
    }
    if (t.status === 'blocked' && !t.blocked) {
      add(
        'error',
        'blocked-without-reason',
        `${t.id} is blocked but has no "blocked:" reason`,
        t.line,
      );
    }
    if (t.status !== 'blocked' && t.blocked) {
      add(
        'warning',
        'reason-without-status',
        `${t.id} has "blocked:" but status is not blocked`,
        t.line,
      );
    }

    if (options.fileExists) {
      for (const doc of t.docs) {
        if (!options.fileExists(doc))
          add('error', 'missing-doc', `${t.id} links ${doc}, which does not exist`, t.line);
      }
      for (const v of t.verify) {
        if (v.kind === 'file' && t.done && !options.fileExists(v.path)) {
          add(
            'warning',
            'verify-file-missing',
            `${t.id} is done but ${v.path} does not exist`,
            t.line,
          );
        }
      }
    }

    if (t.done && t.verify.length === 0 && t.status !== 'dropped') {
      add(
        'warning',
        'done-without-verify',
        `${t.id} is ticked (declared) but has no "verify:" check`,
        t.line,
      );
    }

    const verified = options.verification?.get(t.id);
    if (t.done && t.status !== 'dropped' && verified === 'failed') {
      add(
        'warning',
        'done-verify-failed',
        `${t.id} is ticked but its last verification failed`,
        t.line,
      );
    }
    if (t.done && t.status !== 'dropped' && verified === 'stale') {
      add(
        'warning',
        'done-verify-stale',
        `${t.id} is ticked but its checks last passed against an older tree; run gpm verify`,
        t.line,
      );
    }

    if (t.status !== 'blocked' && !t.done) {
      const open = t.depends.filter((d) => decisionById.get(d)?.done === false);
      if (open.length > 0) {
        add(
          'warning',
          'unmarked-blocker',
          `${t.id} depends on open decision ${open.join(', ')} but is not marked blocked`,
          t.line,
        );
      }
    }
  }

  if (options.fileExists) {
    for (const d of roadmap.decisions) {
      for (const doc of d.docs) {
        if (!options.fileExists(doc))
          add('error', 'missing-doc', `${d.id} links ${doc}, which does not exist`, d.line);
      }
    }
  }
  for (const d of roadmap.decisions) {
    for (const ref of d.blocks) {
      if (!known.has(ref))
        add('error', 'unknown-blocked-item', `${d.id} blocks unknown ${ref}`, d.line);
    }
  }

  for (const cycle of findTaskCycles(taskById)) {
    const first = taskById.get(cycle[0] ?? '');
    add(
      'error',
      'dependency-cycle',
      `dependency cycle: ${[...cycle, cycle[0]].join(' -> ')}`,
      first?.line ?? 1,
    );
  }

  return issues.sort((a, b) => a.line - b.line || a.code.localeCompare(b.code));
}

/** Returns one representative cycle (list of task IDs) per strongly connected component with a cycle. */
function findTaskCycles(tasks: Map<string, RoadmapTask>): string[][] {
  const WHITE = 0;
  const GREY = 1;
  const BLACK = 2;
  const colour = new Map<string, number>();
  const stack: string[] = [];
  const cycles: string[][] = [];
  const seenMembers = new Set<string>();

  const visit = (id: string) => {
    colour.set(id, GREY);
    stack.push(id);
    for (const dep of tasks.get(id)?.depends ?? []) {
      if (!tasks.has(dep)) continue;
      const c = colour.get(dep) ?? WHITE;
      if (c === GREY) {
        const cycle = stack.slice(stack.indexOf(dep));
        if (!cycle.some((m) => seenMembers.has(m))) {
          cycle.forEach((m) => seenMembers.add(m));
          cycles.push(cycle);
        }
      } else if (c === WHITE) {
        visit(dep);
      }
    }
    stack.pop();
    colour.set(id, BLACK);
  };

  for (const id of tasks.keys()) if ((colour.get(id) ?? WHITE) === WHITE) visit(id);
  return cycles;
}
