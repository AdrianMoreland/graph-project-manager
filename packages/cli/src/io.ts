export interface Io {
  out(text: string): void;
  err(text: string): void;
  cwd(): string;
  readFile(path: string): string;
  fileExists(path: string): boolean;
  /** Path of the running gpm entry point, written into git hooks. */
  cliPath?: string;
  /** Today as `YYYY-MM-DD` (UTC). Omitted: the system clock. Lets tests fix the date. */
  today?(): string;
  /** Resolves when the user interrupts the process (used by long-running commands). */
  waitForExit(): Promise<void>;
}

/**
 * A reader that stops early (`gpm diff --json | head`) closes the pipe; the next write then fails with
 * EPIPE. That is not an error of gpm, so the process ends quietly with exit code 0. Other write errors
 * are rethrown.
 */
export function exitQuietlyOnBrokenPipe(
  stream: { on(event: 'error', listener: (error: NodeJS.ErrnoException) => void): unknown },
  exit: (code: number) => void,
): void {
  stream.on('error', (error) => {
    if (error.code === 'EPIPE') exit(0);
    else throw error;
  });
}
