import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OUTPUT_TAIL_CHARS, runCheck } from './run-check.js';

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'gpm-check-'));
  mkdirSync(join(dir, 'sub'));
  writeFileSync(join(dir, 'present.md'), '# hi');
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

// Commands use `node -e` so they behave the same in cmd.exe and POSIX shells.
const node = (code: string) => `node -e "${code}"`;
const cmd = (command: string, timeoutMs?: number) =>
  runCheck({ kind: 'cmd', command }, { cwd: dir, ...(timeoutMs ? { timeoutMs } : {}) });

describe('cmd checks', () => {
  it('passes on exit code 0 and keeps the output', async () => {
    const r = await cmd(node("console.log('hello')"));
    expect(r).toMatchObject({ status: 'passed', exitCode: 0, timedOut: false });
    expect(r.outputTail).toContain('hello');
  });

  it('fails on a non-zero exit code and reports it', async () => {
    const r = await cmd(node('process.exit(3)'));
    expect(r).toMatchObject({ status: 'failed', exitCode: 3, timedOut: false });
  });

  it('captures stderr as well as stdout', async () => {
    const r = await cmd(node("console.error('to-stderr'); console.log('to-stdout')"));
    expect(r.outputTail).toContain('to-stderr');
    expect(r.outputTail).toContain('to-stdout');
  });

  it('runs in the given directory', async () => {
    const r = await cmd(node("console.log(require('path').basename(process.cwd()))"));
    expect(r.outputTail).toContain(dir.split(/[\\/]/).at(-1) ?? '');
  });

  it('keeps only the tail of very long output', async () => {
    const r = await cmd(node("console.log('x'.repeat(200000)); console.log('THE-END')"));
    expect(r.status).toBe('passed');
    expect(r.outputTail.length).toBeLessThanOrEqual(OUTPUT_TAIL_CHARS);
    expect(r.outputTail).toContain('THE-END');
  });

  it('fails an unknown command instead of throwing', async () => {
    const r = await cmd('definitely-not-a-real-command-gpm');
    expect(r.status).toBe('failed');
    expect(r.exitCode).not.toBe(0);
    expect(r.outputTail.length).toBeGreaterThan(0);
  });

  it('times out, marks it, and returns promptly', async () => {
    const started = Date.now();
    const r = await cmd(node('setTimeout(() => {}, 60000)'), 400);
    expect(r).toMatchObject({ status: 'failed', timedOut: true });
    expect(r.outputTail).toContain('timed out');
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it('kills the whole process tree on timeout, not only the shell', async () => {
    // The grandchild inherits our pipes; if it survived, the check could not finish before 60 s.
    const grandchild =
      "require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'inherit' }); setTimeout(() => {}, 60000)";
    const started = Date.now();
    const r = await cmd(node(grandchild), 800);
    expect(r.timedOut).toBe(true);
    expect(Date.now() - started).toBeLessThan(15_000);
  }, 30_000);
});

describe('file checks', () => {
  it('passes when the path exists, relative to cwd', async () => {
    const r = await runCheck({ kind: 'file', path: 'present.md' }, { cwd: dir });
    expect(r).toMatchObject({ status: 'passed', exitCode: null });
    expect((await runCheck({ kind: 'file', path: 'sub' }, { cwd: dir })).status).toBe('passed');
  });

  it('fails when it does not', async () => {
    const r = await runCheck({ kind: 'file', path: 'missing.md' }, { cwd: dir });
    expect(r.status).toBe('failed');
    expect(r.outputTail).toContain('does not exist');
  });
});

describe('checks that need analysis', () => {
  it.each([{ kind: 'finding-absent', ruleId: 'cycles/file' } as const, { kind: 'check' } as const])(
    'are skipped, never passed: %o',
    async (spec) => {
      const r = await runCheck(spec, { cwd: dir });
      expect(r.status).toBe('skipped');
      expect(r.outputTail).toContain('not available yet');
    },
  );
});
