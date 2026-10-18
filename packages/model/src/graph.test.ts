import { describe, expect, it } from 'vitest';
import { canonicalJson, edge, entity, externalId, fileId, packageId, snapshot } from './graph.js';
import { finding } from './finding.js';

const ev = {
  kind: 'source-range',
  file: 'a.ts',
  startLine: 1,
  startCol: 1,
  endLine: 1,
  endCol: 20,
};

describe('ids', () => {
  it('prefix by entity kind', () => {
    expect(fileId('a/b.ts')).toBe('file:a/b.ts');
    expect(packageId('@gpm/model')).toBe('pkg:@gpm/model');
    expect(externalId('zod')).toBe('ext:zod');
  });
});

describe('canonicalJson', () => {
  it('is independent of key order, at any depth', () => {
    expect(canonicalJson({ b: 1, a: { d: 1, c: [{ y: 1, x: 2 }] } })).toBe(
      canonicalJson({ a: { c: [{ x: 2, y: 1 }], d: 1 }, b: 1 }),
    );
  });

  it('keeps array order', () => {
    expect(canonicalJson([1, 2])).not.toBe(canonicalJson([2, 1]));
  });
});

describe('entity', () => {
  it('accepts the three entity kinds and rejects mismatched ids and bad paths', () => {
    expect(entity.safeParse({ type: 'package', id: 'pkg:a', name: 'a', dir: '.' }).success).toBe(
      true,
    );
    expect(
      entity.safeParse({ type: 'file', id: 'file:a.ts', path: 'a.ts', package: null, hash: 'h' })
        .success,
    ).toBe(true);
    expect(entity.safeParse({ type: 'external', id: 'ext:zod', name: 'zod' }).success).toBe(true);
    expect(entity.safeParse({ type: 'package', id: 'a', name: 'a', dir: '.' }).success).toBe(false);
    expect(
      entity.safeParse({ type: 'file', id: 'file:x', path: '../x.ts', package: null, hash: 'h' })
        .success,
    ).toBe(false);
  });
});

describe('edge', () => {
  const base = {
    id: 'imports:file:a.ts->file:b.ts:static',
    type: 'imports',
    from: 'file:a.ts',
    to: 'file:b.ts',
    origin: 'inferred',
    assurance: 'deterministic',
    extractor: 'ts-imports@0.0.0',
    attributes: { kind: 'static', typeOnly: false },
    evidence: [ev],
  };

  it('accepts a resolved import with evidence', () => {
    expect(edge.safeParse(base).success).toBe(true);
  });

  it('rejects an unknown origin and an evidence range starting before line 1', () => {
    expect(edge.safeParse({ ...base, origin: 'guessed' }).success).toBe(false);
    expect(edge.safeParse({ ...base, evidence: [{ ...ev, startLine: 0 }] }).success).toBe(false);
  });
});

describe('snapshot and finding', () => {
  it('rejects other schema versions', () => {
    expect(snapshot.safeParse({ schemaVersion: 2 }).success).toBe(false);
  });

  it('a finding needs at least one piece of evidence', () => {
    const f = {
      id: 'find:abc',
      fingerprint: 'abc',
      ruleId: 'cycles/file',
      detector: { name: 'cycles', version: '0.0.0' },
      severity: 'error',
      confidence: 'proven',
      assurance: 'deterministic',
      title: 't',
      explanation: 'e',
      recommendation: 'r',
      validation: 'v',
      affected: ['file:a.ts'],
      evidence: [ev],
      relations: [{ from: 'file:a.ts', to: 'file:b.ts', typeOnly: false }],
    };
    expect(finding.safeParse(f).success).toBe(true);
    expect(finding.safeParse({ ...f, evidence: [] }).success).toBe(false);
  });
});
