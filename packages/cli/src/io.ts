export interface Io {
  out(text: string): void;
  err(text: string): void;
  cwd(): string;
  readFile(path: string): string;
  fileExists(path: string): boolean;
  /** Path of the running gpm entry point, written into git hooks. */
  cliPath?: string;
  /** Resolves when the user interrupts the process (used by long-running commands). */
  waitForExit(): Promise<void>;
}
