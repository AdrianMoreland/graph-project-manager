import { z } from 'zod';

/**
 * Repo-relative path as stored in the model: POSIX separators, NFC-normalised,
 * no absolute prefix, no empty, `.` or `..` segments (see docs/architecture/graph-model.md).
 */
export const repoPath = z
  .string()
  .min(1)
  .refine((p) => p === p.normalize('NFC'), 'must be NFC-normalised')
  .refine((p) => !p.includes('\\'), 'must use / separators')
  .refine((p) => !p.startsWith('/') && !/^[A-Za-z]:/.test(p), 'must be relative')
  .refine(
    (p) => p.split('/').every((s) => s !== '' && s !== '.' && s !== '..'),
    'must not contain empty, . or .. segments',
  );

export type RepoPath = z.infer<typeof repoPath>;
