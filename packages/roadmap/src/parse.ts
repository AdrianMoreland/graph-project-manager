import {
  detailLevel,
  priority,
  taskSize,
  taskStatus,
  type ParseIssue,
  type Roadmap,
  type RoadmapDecision,
  type RoadmapMilestone,
  type RoadmapTask,
  type VerifySpec,
} from '@gpm/model';

type Section = 'none' | 'milestones' | 'decisions';

const MILESTONE_RE = /^### (M\d+): (.+)$/;
const TASK_RE = /^- \[( |x)\] \*\*(M\d+\.\d+)\*\* (.+)$/;
const DECISION_RE = /^- \[( |x)\] \*\*(OD\d+)\*\* (.+)$/;
const FIELD_RE = /^([a-z]+): (.*)$/;
const SUB_RE = /^ {2}- ([a-z]+): (.*)$/;
const REF_RE = /^(?:M\d+(?:\.\d+)?|OD\d+)$/;

const MILESTONE_TEXT_FIELDS = [
  'stage',
  'delivers',
  'problem',
  'observable',
  'run',
  'exit',
  'limits',
  'risks',
] as const;

/**
 * Parses the `## Milestones` and `## Open decisions` sections of roadmap.md.
 * Never throws: problems become `issues` with 1-based line numbers. Only syntax is
 * checked here; cross-reference rules (duplicate IDs, unknown dependencies) belong to lint.
 */
export function parseRoadmap(text: string): Roadmap {
  const lines = text.split('\n').map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l));
  const milestones: RoadmapMilestone[] = [];
  const decisions: RoadmapDecision[] = [];
  const issues: ParseIssue[] = [];

  const report = (severity: ParseIssue['severity'], code: string, message: string, line: number) =>
    issues.push({ severity, code, message, line });

  let section: Section = 'none';
  let milestone: RoadmapMilestone | undefined;
  let task: RoadmapTask | undefined;
  let decision: RoadmapDecision | undefined;

  for (let i = 0; i < lines.length; i++) {
    const n = i + 1;
    const line = lines[i] ?? '';

    if (line.startsWith('## ')) {
      section =
        line === '## Milestones'
          ? 'milestones'
          : line === '## Open decisions'
            ? 'decisions'
            : 'none';
      milestone = undefined;
      task = undefined;
      decision = undefined;
      continue;
    }
    if (section === 'none' || line.trim() === '' || line.trim() === '---') continue;

    if (section === 'decisions') {
      const m = DECISION_RE.exec(line);
      if (m) {
        decision = {
          id: m[2] ?? '',
          title: (m[3] ?? '').trim(),
          done: m[1] === 'x',
          blocks: [],
          docs: [],
          line: n,
        };
        decisions.push(decision);
        continue;
      }
      const sub = SUB_RE.exec(line);
      if (sub && decision) {
        const key = sub[1] ?? '';
        const value = (sub[2] ?? '').trim();
        if (key === 'blocks') decision.blocks.push(...refs(value, n, report));
        else if (key === 'docs') decision.docs.push(...list(value));
        else report('error', 'unknown-key', `unknown key "${key}" on a decision`, n);
        continue;
      }
      report('warning', 'unexpected-line', 'line is not a decision or one of its keys', n);
      continue;
    }

    // section === 'milestones'
    if (line.startsWith('### ')) {
      const m = MILESTONE_RE.exec(line);
      task = undefined;
      if (m) {
        milestone = {
          id: m[1] ?? '',
          title: (m[2] ?? '').trim(),
          detail: 'full',
          tasks: [],
          line: n,
        };
        milestones.push(milestone);
      } else {
        milestone = undefined;
        report('error', 'bad-milestone-heading', 'expected "### M<n>: Title"', n);
      }
      continue;
    }

    const taskMatch = TASK_RE.exec(line);
    if (taskMatch) {
      task = undefined;
      if (!milestone) {
        report('error', 'task-outside-milestone', 'task appears before any milestone heading', n);
        continue;
      }
      const id = taskMatch[2] ?? '';
      const parts = splitTitle(taskMatch[3] ?? '');
      if (!id.startsWith(`${milestone.id}.`)) {
        report(
          'error',
          'task-milestone-mismatch',
          `task ${id} is under milestone ${milestone.id}`,
          n,
        );
      }
      task = {
        id,
        milestoneId: milestone.id,
        title: parts.title,
        done: taskMatch[1] === 'x',
        depends: [],
        verify: [],
        docs: [],
        line: n,
        ...(parts.priority ? { priority: parts.priority } : {}),
        ...(parts.size ? { size: parts.size } : {}),
      };
      milestone.tasks.push(task);
      continue;
    }
    if (line.startsWith('- [')) {
      task = undefined;
      report('error', 'malformed-task', 'expected "- [ ] **M<n>.<k>** Title · P0 · S"', n);
      continue;
    }

    const sub = SUB_RE.exec(line);
    if (sub) {
      if (!task) {
        report('error', 'orphan-sub-bullet', 'sub-bullet is not under a task', n);
        continue;
      }
      applyTaskKey(task, sub[1] ?? '', (sub[2] ?? '').trim(), n, report);
      continue;
    }

    const field = FIELD_RE.exec(line);
    if (field && milestone) {
      if (milestone.tasks.length > 0) {
        report('warning', 'field-after-tasks', 'milestone fields must come before its tasks', n);
        continue;
      }
      applyMilestoneField(milestone, field[1] ?? '', (field[2] ?? '').trim(), n, report);
      continue;
    }

    report('warning', 'unexpected-line', 'line is not part of the roadmap format', n);
  }

  return { milestones, decisions, issues };
}

type Report = (
  severity: ParseIssue['severity'],
  code: string,
  message: string,
  line: number,
) => void;

function splitTitle(rest: string): {
  title: string;
  priority?: RoadmapTask['priority'];
  size?: RoadmapTask['size'];
} {
  const parts = rest.split(' · ');
  let size: RoadmapTask['size'];
  let prio: RoadmapTask['priority'];
  const last = parts.at(-1);
  if (parts.length > 1 && last !== undefined) {
    const parsed = taskSize.safeParse(last.trim());
    if (parsed.success) {
      size = parsed.data;
      parts.pop();
    }
  }
  const next = parts.at(-1);
  if (parts.length > 1 && next !== undefined) {
    const parsed = priority.safeParse(next.trim());
    if (parsed.success) {
      prio = parsed.data;
      parts.pop();
    }
  }
  return {
    title: parts.join(' · ').trim(),
    ...(prio ? { priority: prio } : {}),
    ...(size ? { size } : {}),
  };
}

function list(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '');
}

function refs(value: string, line: number, report: Report): string[] {
  const out: string[] = [];
  for (const item of list(value)) {
    if (REF_RE.test(item)) out.push(item);
    else
      report('error', 'bad-reference', `"${item}" is not a milestone, task or decision ID`, line);
  }
  return out;
}

function parseVerify(value: string): VerifySpec | undefined {
  let m = /^cmd `(.+)`$/.exec(value);
  if (m?.[1]) return { kind: 'cmd', command: m[1] };
  m = /^file (\S.*)$/.exec(value);
  if (m?.[1]) return { kind: 'file', path: m[1].trim().replace(/^`(.+)`$/, '$1') };
  m = /^finding-absent (\S+)$/.exec(value);
  if (m?.[1]) return { kind: 'finding-absent', ruleId: m[1] };
  if (value === 'check') return { kind: 'check' };
  return undefined;
}

function applyTaskKey(t: RoadmapTask, key: string, value: string, line: number, report: Report) {
  switch (key) {
    case 'depends':
      t.depends.push(...refs(value, line, report));
      return;
    case 'accept':
      if (t.accept !== undefined) report('warning', 'duplicate-key', 'accept given twice', line);
      t.accept = value;
      return;
    case 'verify': {
      const spec = parseVerify(value);
      if (spec) t.verify.push(spec);
      else
        report(
          'error',
          'bad-verify',
          'expected "cmd `command`", "file path", "finding-absent rule" or "check"',
          line,
        );
      return;
    }
    case 'docs':
      t.docs.push(...list(value));
      return;
    case 'status': {
      const parsed = taskStatus.safeParse(value);
      if (parsed.success) t.status = parsed.data;
      else report('error', 'bad-status', 'expected in-progress, blocked or dropped', line);
      return;
    }
    case 'blocked':
      t.blocked = value;
      return;
    default:
      report('error', 'unknown-key', `unknown task key "${key}"`, line);
  }
}

function applyMilestoneField(
  m: RoadmapMilestone,
  key: string,
  value: string,
  line: number,
  report: Report,
) {
  if (key === 'size') {
    const parsed = taskSize.safeParse(value);
    if (parsed.success) m.size = parsed.data;
    else report('error', 'bad-size', 'expected S, M or L', line);
    return;
  }
  if (key === 'detail') {
    const parsed = detailLevel.safeParse(value);
    if (parsed.success) m.detail = parsed.data;
    else report('error', 'bad-detail', 'expected full or outline', line);
    return;
  }
  const textKey = MILESTONE_TEXT_FIELDS.find((k) => k === key);
  if (textKey) {
    m[textKey] = value;
    return;
  }
  report('error', 'unknown-field', `unknown milestone field "${key}"`, line);
}
