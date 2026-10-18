export interface Io {
  out(text: string): void;
  err(text: string): void;
  cwd(): string;
  readFile(path: string): string;
  fileExists(path: string): boolean;
  /** Resolves when the user interrupts the process (used by long-running commands). */
  waitForExit(): Promise<void>;
}
