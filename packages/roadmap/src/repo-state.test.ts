import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readRepoState } from './repo-state.js';

let dir: string;
const git = (...args: string[]) =>
  execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args],
    { cwd: dir, stdio: 'pipe' },
  );

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'gpm-repo-'));
  git('init', '-q', '-b', 'main');
  writeFileSync(join(dir, 'a.txt'), 'one\n');
  writeFileSync(join(dir, '.gitignore'), 'ignored.txt\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'first');
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('readRepoState', () => {
  it('is stable while nothing changes', async () => {
    const a = await readRepoState(dir);
    const b = await readRepoState(dir);
    expect(a).toEqual(b);
    expect(a.head).toMatch(/^[0-9a-f]{40}$/);
  });

  it('changes with an edit to a tracked file and returns when it is reverted', async () => {
    const clean = await readRepoState(dir);
    writeFileSync(join(dir, 'a.txt'), 'two\n');
    const edited = await readRepoState(dir);
    expect(edited.head).toBe(clean.head);
    expect(edited.treeFingerprint).not.toBe(clean.treeFingerprint);
    writeFileSync(join(dir, 'a.txt'), 'one\n');
    expect((await readRepoState(dir)).treeFingerprint).toBe(clean.treeFingerprint);
  });

  it('changes when an untracked file appears or its content changes', async () => {
    const clean = await readRepoState(dir);
    writeFileSync(join(dir, 'new.txt'), 'x');
    const added = await readRepoState(dir);
    expect(added.treeFingerprint).not.toBe(clean.treeFingerprint);
    writeFileSync(join(dir, 'new.txt'), 'y');
    const edited = await readRepoState(dir);
    expect(edited.treeFingerprint).not.toBe(added.treeFingerprint);
    rmSync(join(dir, 'new.txt'));
    expect((await readRepoState(dir)).treeFingerprint).toBe(clean.treeFingerprint);
  });

  it('ignores gitignored files and our own .gpm directory', async () => {
    const clean = await readRepoState(dir);
    writeFileSync(join(dir, 'ignored.txt'), 'noise');
    mkdirSync(join(dir, '.gpm'));
    writeFileSync(join(dir, '.gpm', 'verification.json'), '{}');
    expect((await readRepoState(dir)).treeFingerprint).toBe(clean.treeFingerprint);
    rmSync(join(dir, 'ignored.txt'));
    rmSync(join(dir, '.gpm'), { recursive: true });
  });

  it('changes head and fingerprint after a commit', async () => {
    const before = await readRepoState(dir);
    writeFileSync(join(dir, 'b.txt'), 'b');
    git('add', '-A');
    git('commit', '-q', '-m', 'second');
    const after = await readRepoState(dir);
    expect(after.head).not.toBe(before.head);
    expect(after.treeFingerprint).not.toBe(before.treeFingerprint);
  });

  it('does not throw outside a git repository', async () => {
    const plain = mkdtempSync(join(tmpdir(), 'gpm-nogit-'));
    try {
      const state = await readRepoState(plain);
      expect(state.head).toBe('unknown');
      expect(state.treeFingerprint).toMatch(/^[0-9a-f]{64}$/);
    } finally {
      rmSync(plain, { recursive: true, force: true });
    }
  });
});
