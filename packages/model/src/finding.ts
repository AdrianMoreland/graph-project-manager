import { z } from 'zod';
import { assurance, evidence } from './graph.js';

/** Finding contract v1 (docs/architecture/findings-model.md). Lifecycle is derived later, not stored. */
export const finding = z.object({
  id: z.string().regex(/^find:/),
  /** Stable across edits elsewhere: built only from the rule and entity IDs. */
  fingerprint: z.string().min(1),
  ruleId: z.string().min(1),
  detector: z.object({ name: z.string(), version: z.string() }),
  severity: z.enum(['error', 'warning', 'info']),
  confidence: z.enum(['proven', 'high', 'medium', 'low']),
  assurance,
  title: z.string().min(1),
  explanation: z.string().min(1),
  recommendation: z.string().min(1),
  /** How a person can confirm or refute the finding by hand. */
  validation: z.string().min(1),
  affected: z.array(z.string()),
  /** At least one item: every finding points at the source that caused it. */
  evidence: z.array(evidence).min(1),
  /** One entry per relationship involved, for diagrams and the evidence list. */
  relations: z.array(z.object({ from: z.string(), to: z.string(), typeOnly: z.boolean() })),
});

export type Finding = z.infer<typeof finding>;
