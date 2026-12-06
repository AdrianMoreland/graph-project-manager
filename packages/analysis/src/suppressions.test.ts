import type { Finding, Suppression } from '@gpm/model';
import { describe, expect, it } from 'vitest';
import { reviewSuppressions } from './suppressions.js';

const finding = (fingerprint: string, ruleId = 'cycles/file'): Finding => ({
  id: `find:${fingerprint}`,
  fingerprint,
  ruleId,
  detector: { name: 'd', version: '1' },
  severity: 'error',
  confidence: 'proven',
  assurance: 'deterministic',
  title: `title ${fingerprint}`,
  explanation: 'e',
  recommendation: 'r',
  validation: 'v',
  affected: [],
  evidence: [
    { kind: 'source-range', file: 'a.ts', startLine: 1, startCol: 1, endLine: 1, endCol: 2 },
  ],
  relations: [],
});

const entry = (fingerprint: string, expires: string, ruleId = 'cycles/file'): Suppression => ({
  fingerprint,
  ruleId,
  reason: 'accepted',
  by: 'A',
  since: '2026-12-01',
  expires,
});

const file = (...suppressions: Suppression[]) => ({ schemaVersion: 1 as const, suppressions });
const TODAY = '2026-12-06';
const ids = (fs: readonly Finding[]) => fs.map((f) => f.fingerprint);

describe('reviewSuppressions', () => {
  it('keeps an actively suppressed new finding out of the gate', () => {
    const r = reviewSuppressions(
      { new: [finding('a'), finding('b')], existing: [] },
      file(entry('a', '2027-01-31')),
      TODAY,
    );
    expect(ids(r.gate)).toEqual(['b']);
    expect(r.active.map((a) => a.finding.fingerprint)).toEqual(['a']);
  });

  it('treats the expiry day itself as still active', () => {
    const r = reviewSuppressions(
      { new: [finding('a')], existing: [] },
      file(entry('a', TODAY)),
      TODAY,
    );
    expect(r.gate).toEqual([]);
  });

  it('counts an expired suppression for the gate, even for a baseline finding', () => {
    const r = reviewSuppressions(
      { new: [finding('a')], existing: [finding('b'), finding('c')] },
      file(entry('a', '2026-12-05'), entry('b', '2026-12-05')),
      TODAY,
    );
    expect(ids(r.gate)).toEqual(['a', 'b']);
    expect(r.expired.map((e) => e.finding.fingerprint)).toEqual(['a', 'b']);
  });

  it('lists active suppressions that expire within 14 days', () => {
    const r = reviewSuppressions(
      { new: [], existing: [finding('a'), finding('b')] },
      file(entry('a', '2026-12-20'), entry('b', '2026-12-21')),
      TODAY,
    );
    expect(r.expiringSoon.map((s) => s.fingerprint)).toEqual(['a']);
  });

  it('reports entries that match no current finding, including a rule mismatch', () => {
    const r = reviewSuppressions(
      { new: [finding('a', 'boundary/forbid')], existing: [] },
      file(entry('a', '2027-01-01'), entry('gone', '2027-01-01')),
      TODAY,
    );
    expect(r.unused.map((s) => s.fingerprint)).toEqual(['a', 'gone']);
    expect(ids(r.gate)).toEqual(['a']);
  });

  it('without a file the gate is exactly the new findings', () => {
    const r = reviewSuppressions(
      { new: [finding('a')], existing: [finding('b')] },
      undefined,
      TODAY,
    );
    expect(ids(r.gate)).toEqual(['a']);
    expect(r.unused).toEqual([]);
  });
});
