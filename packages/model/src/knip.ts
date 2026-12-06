import { z } from 'zod';

/** One reported name in a knip issue list. Line and column are 1-based and absent for files and package.json entries. */
const knipItem = z.looseObject({
  name: z.string().min(1),
  line: z.number().int().min(1).optional(),
  col: z.number().int().min(1).optional(),
});

const knipIssue = z.looseObject({
  /** Path relative to the directory knip ran in. */
  file: z.string().min(1),
  files: z.array(knipItem).default([]),
  dependencies: z.array(knipItem).default([]),
  devDependencies: z.array(knipItem).default([]),
  exports: z.array(knipItem).default([]),
  types: z.array(knipItem).default([]),
});

/**
 * The part of `knip --reporter json` that gpm reads (checked against knip 5.88 and 6.42). Unknown keys are
 * kept out of the way, not rejected, so a newer knip with extra issue types still parses.
 */
export const knipReport = z.looseObject({
  /** knip 5 lists unused files here, as repo-relative paths; knip 6 puts them in `issues[].files`. */
  files: z.array(z.string().min(1)).default([]),
  issues: z.array(knipIssue),
});

export type KnipIssue = z.infer<typeof knipIssue>;
export type KnipReport = z.infer<typeof knipReport>;
