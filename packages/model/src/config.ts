import { z } from 'zod';

/** `gpm.config.json` at the repository root. Unknown keys are kept so later milestones can add rules. */
export const gpmConfig = z.looseObject({
  /** Repo-relative path prefixes the scan leaves out, for example intentionally broken fixtures. */
  exclude: z.array(z.string().min(1)).default([]),
});

export type GpmConfig = z.infer<typeof gpmConfig>;
