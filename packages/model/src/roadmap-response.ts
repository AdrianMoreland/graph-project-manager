import { z } from 'zod';
import { parseIssue, roadmap, roadmapOverview } from './roadmap.js';
import { verificationView } from './verification.js';

/** Response of GET /api/roadmap: the parsed roadmap, its derived overview, issues and verification. */
export const roadmapResponse = z.object({
  /** Display path of the roadmap file, relative to the served repository root. */
  file: z.string(),
  roadmap,
  overview: roadmapOverview,
  lint: z.array(parseIssue),
  verification: verificationView.default({ source: 'missing', tasks: [] }),
});

export type RoadmapResponse = z.infer<typeof roadmapResponse>;
