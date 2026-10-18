import { describe, expect, it } from 'vitest';
import { checkKey, checkResult, verificationFile } from './verification.js';

const result = {
  taskId: 'M1.1',
  check: { kind: 'cmd', command: 'pnpm test' },
  status: 'passed',
  exitCode: 0,
  timedOut: false,
  durationMs: 1200,
  outputTail: 'ok',
  head: 'abc123',
  treeFingerprint: 'def456',
  at: '2026-10-18T10:00:00.000Z',
};

describe('checkKey', () => {
  it('separates check kinds and values', () => {
    const keys = [
      checkKey({ kind: 'cmd', command: 'a' }),
      checkKey({ kind: 'cmd', command: 'b' }),
      checkKey({ kind: 'file', path: 'a' }),
      checkKey({ kind: 'finding-absent', ruleId: 'a' }),
      checkKey({ kind: 'check' }),
    ];
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('checkResult', () => {
  it('accepts a complete result', () => {
    expect(checkResult.safeParse(result).success).toBe(true);
  });

  it('accepts a skipped result without an exit code', () => {
    expect(checkResult.safeParse({ ...result, status: 'skipped', exitCode: null }).success).toBe(
      true,
    );
  });

  it.each([
    ['unknown status', { status: 'maybe' }],
    ['negative duration', { durationMs: -1 }],
    ['empty head', { head: '' }],
    ['bad task id', { taskId: 'task' }],
    ['fractional exit code', { exitCode: 1.5 }],
  ])('rejects %s', (_label, patch) => {
    expect(checkResult.safeParse({ ...result, ...patch }).success).toBe(false);
  });
});

describe('verificationFile', () => {
  it('accepts version 1 and rejects other versions', () => {
    expect(verificationFile.safeParse({ schemaVersion: 1, results: [result] }).success).toBe(true);
    expect(verificationFile.safeParse({ schemaVersion: 2, results: [] }).success).toBe(false);
  });
});
