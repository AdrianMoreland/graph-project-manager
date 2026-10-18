import { getVersion } from './version.js';

export interface Io {
  out(text: string): void;
  err(text: string): void;
}

const USAGE = 'Usage: gpm [--version | --help]\n';

/** Runs the CLI and returns the process exit code. */
export function main(argv: readonly string[], io: Io): number {
  const [command] = argv;
  if (command === '--version' || command === '-v') {
    io.out(`${getVersion()}\n`);
    return 0;
  }
  if (command === undefined || command === '--help' || command === '-h') {
    io.out(USAGE);
    return 0;
  }
  io.err(`Unknown command: ${command}\n${USAGE}`);
  return 2;
}
