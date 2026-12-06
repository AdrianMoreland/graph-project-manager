import type { RoadmapResponse, TaskVerification } from '@gpm/model';

/** Task ID to its derived verification; tasks the server did not report are absent. */
export function indexVerification(data: RoadmapResponse): Map<string, TaskVerification> {
  return new Map(data.verification.tasks.map((t) => [t.taskId, t]));
}
