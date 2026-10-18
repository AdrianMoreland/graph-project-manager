import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CheckResult } from '@gpm/model';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildResult,
  mergeResults,
  readVerification,
  writeVerification,
} from './verification-file.js';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'gpm-vf-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const result = (
  taskId: string,
  command: string,
  status: CheckResult['status'] = 'passed',
): CheckResult => ({
  taskId,
  check: { kind: 'cmd', command },
  status,
  exitCode: status === 'passed' ? 0 : 1,
  timedOut: false,
  durationMs: 10,
  outputTail: '',
  head: 'h1',
  treeFingerprint: 'f1',
  at: '2026-10-18T10:00:00.000Z',
});

describe('buildResult', () => {
  it('combines the outcome with the repository state and an ISO timestamp', () => {
    const r = buildResult({
      taskId: 'M0.1',
      spec: { kind: 'file', path: 'a' },
      outcome: {
        status: 'passed',
        exitCode: null,
        timedOut: false,
        durationMs: 12.4,
        outputTail: 'ok',
      },
      state: { head: 'abc', treeFingerprint: 'def' },
      at: new Date('2026-10-18T10:00:00Z'),
    });
    expect(r).toMatchObject({
      taskId: 'M0.1',
      head: 'abc',
      treeFingerprint: 'def',
      durationMs: 12,
    });
    expect(r.at).toBe('2026-10-18T10:00:00.000Z');
  });
});

describe('mergeResults', () => {
  it('replaces the previous result of the same task and check, keeps the others', () => {
    const first = mergeResults(undefined, [result('M1.1', 'a', 'failed'), result('M1.1', 'b')]);
    const second = mergeResults(first, [result('M1.1', 'a', 'passed')]);
    expect(second.results.map((r) => [r.check, r.status])).toEqual([
      [{ kind: 'cmd', command: 'a' }, 'passed'],
      [{ kind: 'cmd', command: 'b' }, 'passed'],
    ]);
  });

  it('sorts tasks numerically, not alphabetically', () => {
    const merged = mergeResults(undefined, [
      result('M1.10', 'x'),
      result('M1.2', 'x'),
      result('M0.5', 'x'),
      result('M1.1', 'x'),
    ]);
    expect(merged.results.map((r) => r.taskId)).toEqual(['M0.5', 'M1.1', 'M1.2', 'M1.10']);
  });
});

describe('write and read', () => {
  it('round-trips and creates the directory', () => {
    const path = join(dir, '.gpm', 'verification.json');
    const file = mergeResults(undefined, [result('M1.1', 'a')]);
    writeVerification(path, file);
    expect(readVerification(path)).toEqual({ kind: 'ok', file });
    expect(readFileSync(path, 'utf8').endsWith('\n')).toBe(true);
  });

  it('leaves no temporary files behind', () => {
    const path = join(dir, 'v.json');
    writeVerification(path, mergeResults(undefined, []));
    expect(readdirSync(dir)).toEqual(['v.json']);
  });

  it('treats a missing file as normal', () => {
    expect(readVerification(join(dir, 'nope.json'))).toEqual({ kind: 'missing' });
  });

  it.each([
    ['not JSON', 'not json'],
    ['wrong shape', '{"hello":1}'],
    ['future version', '{"schemaVersion":2,"results":[]}'],
  ])('reports %s instead of guessing', (_label, content) => {
    const path = join(dir, 'v.json');
    writeFileSync(path, content);
    const read = readVerification(path);
    expect(read.kind).toBe('invalid');
  });

  it('refuses to write data that does not match the schema', () => {
    expect(() =>
      writeVerification(join(dir, 'v.json'), {
        schemaVersion: 1,
        results: [{ nope: true } as never],
      }),
    ).toThrow();
  });
});
