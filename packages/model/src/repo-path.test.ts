import { describe, expect, it } from 'vitest';
import { repoPath } from './repo-path.js';

describe('repoPath', () => {
  it.each(['a.ts', 'apps/api/src/main.ts', 'dir/with space/f.ts', 'caf\u00e9/x.ts'])(
    'accepts %s',
    (p) => {
      expect(repoPath.safeParse(p).success).toBe(true);
    },
  );

  it.each([
    ['empty', ''],
    ['backslashes', 'a\\b.ts'],
    ['leading slash', '/a/b.ts'],
    ['drive letter', 'C:/a/b.ts'],
    ['dot segment', './a.ts'],
    ['parent segment', '../a.ts'],
    ['empty segment', 'a//b.ts'],
    ['trailing slash', 'a/'],
    ['decomposed unicode', 'cafe\u0301/x.ts'],
  ])('rejects %s', (_label, p) => {
    expect(repoPath.safeParse(p).success).toBe(false);
  });
});
