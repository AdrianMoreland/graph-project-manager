import { dirname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { checkKey, type CheckResult, type RoadmapTask, type VerifySpec } from '@gpm/model';
import {
  VERIFICATION_PATH,
  buildResult,
  type CheckOutcome,
  mergeResults,
  parseRoadmap,
  readRepoState,
  readVerification,
  runCheck,
  writeVerification,
} from '@gpm/roadmap';
import { checkCommand } from './baseline.js';
import type { Io } from './io.js';
import { analyzeRepository, performScan } from './scan.js';

const USAGE = 'Usage: gpm verify <task-id...|--done|--all> [--roadmap file] [--timeout ms]\n';

const LABEL = { passed: 'PASS', failed: 'FAIL', skipped: 'SKIP' } as const;

function describe(spec: VerifySpec): string {
  const text =
    spec.kind === 'cmd'
      ? `cmd ${spec.command}`
      : spec.kind === 'file'
        ? `file ${spec.path}`
        : checkKey(spec).replace(':', ' ');
  return text.length > 90 ? `${text.slice(0, 87)}...` : text;
}

/**
 * `finding-absent <rule>` and `check` need analysis, so they scan the repository first (the same
 * scan `gpm check` does). `finding-absent` passes when no finding of the rule exists at all;
 * `check` passes when `gpm check` would exit 0.
 */
async function analysisCheck(
  spec: Extract<VerifySpec, { kind: 'finding-absent' | 'check' }>,
  root: string,
  io: Io,
): Promise<CheckOutcome> {
  const started = Date.now();
  const done = (
    status: 'passed' | 'failed',
    outputTail: string,
    exitCode: number | null = null,
  ): CheckOutcome => ({
    status,
    exitCode,
    timedOut: false,
    durationMs: Date.now() - started,
    outputTail,
  });

  if (spec.kind === 'check') {
    let out = '';
    const code = await checkCommand([root], {
      ...io,
      out: (t) => (out += t),
      err: (t) => (out += t),
    });
    return done(code === 0 ? 'passed' : 'failed', out.trim(), code);
  }
  const scanned = await performScan(root);
  if ('error' in scanned) return done('failed', scanned.error);
  const analysis = analyzeRepository(root, scanned.snapshot);
  if ('error' in analysis) return done('failed', analysis.error);
  const hits = analysis.findings.filter((f) => f.ruleId === spec.ruleId);
  return hits.length === 0
    ? done('passed', `no ${spec.ruleId} findings`)
    : done(
        'failed',
        hits
          .map((f) => `${f.severity}: ${f.title}`)
          .slice(0, 10)
          .join('\n'),
      );
}

/**
 * Runs the `verify:` checks of the chosen tasks and records the results. This is the only place
 * checks are executed, and only from the terminal: the server never runs anything.
 * Exit codes: 0 all passed (or skipped), 1 a check failed, 2 bad usage or unreadable input.
 */
export async function verifyCommand(args: string[], io: Io): Promise<number> {
  let values;
  let positionals: string[];
  try {
    ({ values, positionals } = parseArgs({
      args,
      options: {
        all: { type: 'boolean' },
        done: { type: 'boolean' },
        roadmap: { type: 'string' },
        timeout: { type: 'string' },
      },
      allowPositionals: true,
    }));
  } catch (error) {
    io.err(`${error instanceof Error ? error.message : 'Bad arguments'}\n${USAGE}`);
    return 2;
  }
  const selectors = [positionals.length > 0, values.all, values.done].filter(Boolean).length;
  if (selectors !== 1) {
    io.err(`Name tasks, or use exactly one of --done and --all.\n${USAGE}`);
    return 2;
  }
  const timeoutMs = values.timeout === undefined ? undefined : Number(values.timeout);
  if (timeoutMs !== undefined && (!Number.isInteger(timeoutMs) || timeoutMs < 1)) {
    io.err(`Invalid timeout: ${values.timeout}\n${USAGE}`);
    return 2;
  }

  const roadmapFile = resolve(io.cwd(), values.roadmap ?? 'roadmap.md');
  let text: string;
  try {
    text = io.readFile(roadmapFile);
  } catch {
    io.err(`Cannot read ${roadmapFile}\n`);
    return 2;
  }
  const root = dirname(roadmapFile);
  const parsed = parseRoadmap(text);
  // A check the parser could not read would silently weaken verification, so refuse to run.
  const broken = parsed.issues.filter((i) => i.severity === 'error');
  if (broken.length > 0) {
    for (const i of broken) io.err(`${roadmapFile}:${i.line}: ${i.code}: ${i.message}\n`);
    io.err('Fix the roadmap first (gpm roadmap lint); nothing was run.\n');
    return 2;
  }
  const allTasks: RoadmapTask[] = parsed.milestones.flatMap((m) => m.tasks);

  // --done: ticked tasks only, the set whose checks must hold (what CI runs).
  const wanted = values.all
    ? allTasks
    : values.done
      ? allTasks.filter((t) => t.done && t.status !== 'dropped')
      : positionals.map((id) => allTasks.find((t) => t.id === id));
  const unknown = positionals.filter((id) => !allTasks.some((t) => t.id === id));
  if (unknown.length > 0) {
    io.err(`Unknown task${unknown.length === 1 ? '' : 's'}: ${unknown.join(', ')}\n`);
    return 2;
  }
  const tasks = wanted.filter((t): t is RoadmapTask => t !== undefined);

  const resultsPath = join(root, VERIFICATION_PATH);
  const existing = readVerification(resultsPath);
  if (existing.kind === 'invalid') {
    io.err(`${existing.reason}. Fix or delete it; it was not overwritten.\n`);
    return 2;
  }

  const state = await readRepoState(root);
  const fresh: CheckResult[] = [];
  const counts = { passed: 0, failed: 0, skipped: 0 };
  const bulk = Boolean(values.all || values.done);
  // Many tasks share a check (often the same test command). Within one run the tree is the same,
  // so each distinct check runs once and its outcome is recorded for every task that lists it.
  const ran = new Map<string, CheckOutcome>();

  for (const task of tasks) {
    if (task.verify.length === 0) {
      if (!bulk) io.out(`NONE ${task.id} has no verify checks\n`);
      continue;
    }
    for (const spec of task.verify) {
      const key = checkKey(spec);
      const earlier = ran.get(key);
      const outcome =
        earlier ??
        (spec.kind === 'finding-absent' || spec.kind === 'check'
          ? await analysisCheck(spec, root, io)
          : await runCheck(spec, {
              cwd: root,
              ...(timeoutMs ? { timeoutMs } : {}),
            }));
      ran.set(key, outcome);
      counts[outcome.status] += 1;
      const detail =
        outcome.status === 'failed'
          ? outcome.timedOut
            ? `timed out, ${outcome.durationMs} ms`
            : `exit ${outcome.exitCode ?? 'n/a'}, ${outcome.durationMs} ms`
          : `${outcome.durationMs} ms`;
      const reused = earlier ? ', same check as above' : '';
      io.out(
        `${LABEL[outcome.status].padEnd(6)}${task.id}  ${describe(spec)} (${detail}${reused})\n`,
      );
      if (!earlier && outcome.status !== 'passed' && outcome.outputTail.trim() !== '') {
        const lines = outcome.outputTail.trimEnd().split('\n').slice(-12);
        for (const line of lines) io.out(`        ${line}\n`);
      }
      fresh.push(buildResult({ taskId: task.id, spec, outcome, state, at: new Date() }));
    }
  }

  if (fresh.length > 0) {
    writeVerification(
      resultsPath,
      mergeResults(existing.kind === 'ok' ? existing.file : undefined, fresh),
    );
  }
  io.out(
    `${counts.passed} passed, ${counts.failed} failed, ${counts.skipped} skipped` +
      (fresh.length > 0
        ? ` (results in ${relative(io.cwd(), resultsPath).split('\\').join('/')})`
        : '') +
      '\n',
  );
  return counts.failed > 0 ? 1 : 0;
}
