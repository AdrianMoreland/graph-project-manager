import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface RepoState {
  /** Current commit, or `unknown` outside a git repository or before the first commit. */
  head: string;
  /**
   * Hash of HEAD, every uncommitted change to tracked files and the content of every untracked,
   * non-ignored file. Equal fingerprints mean the files a check ran against are the same.
   * Our own `.gpm/` directory is excluded so writing results never changes the fingerprint.
   */
  treeFingerprint: string;
}

const MAX_BUFFER = 512 * 1024 * 1024;

function git(cwd: string, args: string[]): Promise<Buffer | undefined> {
  return new Promise((done) => {
    execFile(
      'git',
      args,
      { cwd, encoding: 'buffer', maxBuffer: MAX_BUFFER, windowsHide: true },
      (error, stdout) => done(error ? undefined : stdout),
    );
  });
}

/** Reads the repository state a verification result belongs to. Never throws. */
export async function readRepoState(cwd: string): Promise<RepoState> {
  const headOut = await git(cwd, ['rev-parse', 'HEAD']);
  const head = headOut?.toString('utf8').trim() || 'unknown';

  const diff =
    (await git(cwd, [
      'diff',
      'HEAD',
      '--binary',
      '--no-color',
      '--no-ext-diff',
      '--',
      '.',
      ':(exclude).gpm',
    ])) ?? Buffer.alloc(0);

  const listed = await git(cwd, ['ls-files', '--others', '--exclude-standard', '-z']);
  const untracked = (listed?.toString('utf8') ?? '')
    .split('\0')
    .filter((p) => p !== '' && !p.startsWith('.gpm/'))
    .sort();

  const hash = createHash('sha256');
  hash.update(`head:${head}\0diff:`);
  hash.update(diff);
  for (const path of untracked) {
    let content: Buffer;
    try {
      content = await readFile(join(cwd, path));
    } catch {
      content = Buffer.from('<unreadable>');
    }
    hash.update(`\0untracked:${path}\0`);
    hash.update(createHash('sha256').update(content).digest());
  }

  return { head, treeFingerprint: hash.digest('hex') };
}
