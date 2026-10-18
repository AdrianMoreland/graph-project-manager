import { z } from 'zod';

export const milestoneId = z.string().regex(/^M\d+$/, 'expected M<n>');
export const taskId = z.string().regex(/^M\d+\.\d+$/, 'expected M<n>.<k>');
export const decisionId = z.string().regex(/^OD\d+$/, 'expected OD<n>');
/** Anything a task can depend on or a decision can block. */
export const roadmapRef = z.union([milestoneId, taskId, decisionId]);

export const priority = z.enum(['P0', 'P1', 'P2', 'P3']);
export const taskSize = z.enum(['S', 'M', 'L']);
export const taskStatus = z.enum(['in-progress', 'blocked', 'dropped']);
export const detailLevel = z.enum(['full', 'outline']);

export const verifySpec = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('cmd'), command: z.string().min(1) }),
  z.object({ kind: z.literal('file'), path: z.string().min(1) }),
  z.object({ kind: z.literal('finding-absent'), ruleId: z.string().min(1) }),
  z.object({ kind: z.literal('check') }),
]);

const line = z.number().int().min(1);

export const task = z.object({
  id: taskId,
  milestoneId,
  title: z.string().min(1),
  /** Declared state only: the checkbox. Verified state is separate evidence. */
  done: z.boolean(),
  priority: priority.optional(),
  size: taskSize.optional(),
  depends: z.array(roadmapRef),
  accept: z.string().optional(),
  verify: z.array(verifySpec),
  docs: z.array(z.string().min(1)),
  status: taskStatus.optional(),
  blocked: z.string().optional(),
  line,
});

export const milestone = z.object({
  id: milestoneId,
  title: z.string().min(1),
  size: taskSize.optional(),
  stage: z.string().optional(),
  detail: detailLevel,
  delivers: z.string().optional(),
  problem: z.string().optional(),
  observable: z.string().optional(),
  run: z.string().optional(),
  exit: z.string().optional(),
  limits: z.string().optional(),
  risks: z.string().optional(),
  tasks: z.array(task),
  line,
});

export const decision = z.object({
  id: decisionId,
  title: z.string().min(1),
  done: z.boolean(),
  blocks: z.array(roadmapRef),
  docs: z.array(z.string().min(1)),
  line,
});

export const parseIssue = z.object({
  severity: z.enum(['error', 'warning']),
  code: z.string().min(1),
  message: z.string().min(1),
  line,
});

export const roadmap = z.object({
  milestones: z.array(milestone),
  decisions: z.array(decision),
  issues: z.array(parseIssue),
});

export type VerifySpec = z.infer<typeof verifySpec>;
export type RoadmapTask = z.infer<typeof task>;
export type RoadmapMilestone = z.infer<typeof milestone>;
export type RoadmapDecision = z.infer<typeof decision>;
export type ParseIssue = z.infer<typeof parseIssue>;
export type Roadmap = z.infer<typeof roadmap>;

/** Derived, never written: see docs/architecture/roadmap-integration.md. */
export const milestoneStatus = z.enum(['not-started', 'in-progress', 'done']);

export const milestoneProgress = z.object({
  id: milestoneId,
  status: milestoneStatus,
  /** Ticked (declared) tasks, excluding dropped ones. */
  done: z.number().int().min(0),
  /** All tasks, excluding dropped ones. */
  total: z.number().int().min(0),
});

export const blocker = z.object({
  taskId: taskId,
  reason: z.string().min(1),
  /** `status`: task marked blocked. `decision`: depends on an unresolved open decision. */
  source: z.enum(['status', 'decision']),
});

export const roadmapOverview = z.object({
  /** First milestone, in document order, with an unfinished task. Absent when everything is done. */
  currentMilestoneId: milestoneId.optional(),
  milestones: z.array(milestoneProgress),
  /** Open tasks of the current milestone whose dependencies are all done, by priority then order. */
  next: z.array(taskId),
  blockers: z.array(blocker),
  openDecisions: z.array(decisionId),
});

/** Response of GET /api/roadmap: the parsed roadmap, its derived overview and issues. */
export const roadmapResponse = z.object({
  /** Display path of the roadmap file, relative to the served repository root. */
  file: z.string(),
  roadmap,
  overview: roadmapOverview,
  lint: z.array(parseIssue),
});

export type MilestoneProgress = z.infer<typeof milestoneProgress>;
export type Blocker = z.infer<typeof blocker>;
export type RoadmapOverview = z.infer<typeof roadmapOverview>;
export type RoadmapResponse = z.infer<typeof roadmapResponse>;

/** Response of GET /api/doc?path=...: a markdown document the roadmap links with `docs:`. */
export const docResponse = z.object({ path: z.string().min(1), content: z.string() });
export type DocResponse = z.infer<typeof docResponse>;

/** Response of GET /api/analysis: whether code analysis has produced any snapshot yet. */
export const analysisStatus = z.object({
  state: z.enum(['not-run', 'available']),
  snapshots: z.number().int().min(0),
});
export type AnalysisStatus = z.infer<typeof analysisStatus>;
