import type { MilestoneProgress, RoadmapTask } from '@gpm/model';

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
