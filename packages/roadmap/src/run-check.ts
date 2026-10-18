import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CheckStatus, VerifySpec } from '@gpm/model';

export interface RunOptions {
  /** Directory commands run in and file paths are relative to (the repository root). */
  cwd: string;
  /** Default 120 000 ms. */
  timeoutMs?: number;
}

export interface CheckOutcome {
  status: CheckStatus;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  outputTail: string;
}

export const DEFAULT_TIMEOUT_MS = 120_000;
/** Characters of combined output kept; the rest is dropped from the front. */
export const OUTPUT_TAIL_CHARS = 4_000;

/** Runs one verify check. Never throws: every failure becomes a `failed` or `skipped` outcome. */
export async function runCheck(spec: VerifySpec, options: RunOptions): Promise<CheckOutcome> {
  const started = Date.now();
  switch (spec.kind) {
    case 'file': {
      const found = existsSync(resolve(options.cwd, spec.path));
      return {
        status: found ? 'passed' : 'failed',
        exitCode: null,
        timedOut: false,
        durationMs: Date.now() - started,
        outputTail: found ? `${spec.path} exists` : `${spec.path} does not exist`,
      };
    }
    case 'cmd':
      return runCommand(spec.command, options);
    case 'finding-absent':
    case 'check':
      return {
        status: 'skipped',
        exitCode: null,
        timedOut: false,
        durationMs: 0,
        outputTail: 'this check kind needs code analysis, which is not available yet',
      };
  }
}

function runCommand(command: string, options: RunOptions): Promise<CheckOutcome> {
  const started = Date.now();
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return new Promise((done) => {
    let tail = '';
    let timedOut = false;
    let settled = false;

    const finish = (exitCode: number | null, extra = '') => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const output = (tail + extra).slice(-OUTPUT_TAIL_CHARS);
      done({
        status: exitCode === 0 && !timedOut ? 'passed' : 'failed',
        exitCode,
        timedOut,
        durationMs: Date.now() - started,
        outputTail: timedOut
          ? `${output}\n[timed out after ${timeoutMs} ms]`.slice(-OUTPUT_TAIL_CHARS)
          : output,
      });
    };

    const child = spawn(command, {
      shell: true,
      cwd: options.cwd,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      // A separate process group lets us kill the whole tree on POSIX.
      detached: process.platform !== 'win32',
    });

    const collect = (chunk: string) => {
      tail += chunk;
      if (tail.length > OUTPUT_TAIL_CHARS * 2) tail = tail.slice(-OUTPUT_TAIL_CHARS);
    };
    child.stdout.setEncoding('utf8').on('data', collect);
    child.stderr.setEncoding('utf8').on('data', collect);

    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child.pid);
    }, timeoutMs);

    child.on('error', (error) => finish(null, `\n${error.message}`));
    child.on('close', (code) => finish(code));
  });
}

/** Kills a process and everything it started (the shell, then the real command, then its children). */
function killTree(pid: number | undefined): void {
  if (pid === undefined) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // Already gone.
  }
}
