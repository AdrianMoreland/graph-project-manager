import { execFile } from 'node:child_process';

function git(cwd: string, args: string[]): Promise<string | undefined> {
  return new Promise((done) => {
    execFile('git', args, { cwd, encoding: 'utf8', windowsHide: true }, (error, stdout) =>
      done(error ? undefined : stdout),
    );
  });
}

export interface Revision {
  /** Full commit hash, or `unknown` outside a repository or before the first commit. */
  commit: string;
  /** Uncommitted changes exist (our own `.gpm/` output does not count). */
  dirty: boolean;
}

export async function readRevision(root: string): Promise<Revision> {
  const head = (await git(root, ['rev-parse', 'HEAD']))?.trim();
  const status = await git(root, [
    '--no-optional-locks',
    'status',
    '--porcelain',
    '--',
    '.',
    ':(exclude).gpm',
  ]);
  return { commit: head || 'unknown', dirty: (status ?? '').trim() !== '' };
}

/** Directory git runs hooks from for this repository, honouring `core.hooksPath`. */
export async function hooksDir(root: string): Promise<string | undefined> {
  const out = (await git(root, ['rev-parse', '--git-path', 'hooks']))?.trim();
  return out || undefined;
}
