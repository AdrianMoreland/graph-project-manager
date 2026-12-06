import type { MilestoneProgress, RoadmapTask, TaskState } from '@gpm/model';

export const MILESTONE_STATUS_LABEL: Record<MilestoneProgress['status'], string> = {
  'not-started': 'Not started',
  'in-progress': 'In progress',
  done: 'Done (declared)',
};

/** Declared state only: the checkbox plus the optional status key. Verification comes later. */
export function taskStateLabel(task: RoadmapTask): string {
  if (task.status === 'dropped') return 'Dropped';
  if (task.done) return 'Done (declared)';
  if (task.status === 'blocked') return 'Blocked';
  if (task.status === 'in-progress') return 'In progress';
  return 'Open';
}

/**
 * Verification state labels. Each state has its own word and symbol, so the badge never relies
 * on colour alone.
 */
export const VERIFICATION_LABEL: Record<TaskState, { text: string; symbol: string }> = {
  verified: { text: 'Verified', symbol: '✓' },
  failed: { text: 'Failed', symbol: '✗' },
  stale: { text: 'Stale', symbol: '↻' },
  'verify-ready': { text: 'Verify-ready', symbol: '☐' },
  declared: { text: 'Declared only', symbol: '·' },
};

/** Display order: what needs attention first. */
export const VERIFICATION_ORDER: TaskState[] = [
  'failed',
  'stale',
  'verify-ready',
  'verified',
  'declared',
];
