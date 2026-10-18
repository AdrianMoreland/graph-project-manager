import { describe, expect, it } from 'vitest';
import {
  decisionId,
  milestoneId,
  roadmap,
  roadmapRef,
  task,
  taskId,
  verifySpec,
} from './roadmap.js';

describe('roadmap ids', () => {
  it.each([
    [milestoneId, 'M0', true],
    [milestoneId, 'M12', true],
    [milestoneId, 'M1.2', false],
    [milestoneId, 'm1', false],
    [taskId, 'M1.2', true],
    [taskId, 'M1', false],
    [taskId, 'M1.2.3', false],
    [decisionId, 'OD3', true],
    [decisionId, 'D3', false],
    [roadmapRef, 'OD1', true],
    [roadmapRef, 'M3.1', true],
    [roadmapRef, 'X1', false],
  ])('%#: %s accepts %s -> %s', (schema, value, ok) => {
    expect(schema.safeParse(value).success).toBe(ok);
  });
});

describe('verifySpec', () => {
  it('accepts every check kind', () => {
    for (const spec of [
      { kind: 'cmd', command: 'pnpm test' },
      { kind: 'file', path: 'README.md' },
      { kind: 'finding-absent', ruleId: 'cycles/file' },
      { kind: 'check' },
    ]) {
      expect(verifySpec.safeParse(spec).success).toBe(true);
    }
  });

  it('rejects unknown kinds and empty commands', () => {
    expect(verifySpec.safeParse({ kind: 'magic' }).success).toBe(false);
    expect(verifySpec.safeParse({ kind: 'cmd', command: '' }).success).toBe(false);
  });
});

describe('task and roadmap', () => {
  const validTask = {
    id: 'M1.1',
    milestoneId: 'M1',
    title: 'Schemas',
    done: false,
    depends: ['M0.3'],
    verify: [],
    docs: [],
    line: 10,
  };

  it('accepts a minimal task', () => {
    expect(task.safeParse(validTask).success).toBe(true);
  });

  it('rejects a bad priority, a bad dependency and a zero line', () => {
    expect(task.safeParse({ ...validTask, priority: 'P9' }).success).toBe(false);
    expect(task.safeParse({ ...validTask, depends: ['nope'] }).success).toBe(false);
    expect(task.safeParse({ ...validTask, line: 0 }).success).toBe(false);
  });

  it('accepts an empty roadmap', () => {
    expect(roadmap.safeParse({ milestones: [], decisions: [], issues: [] }).success).toBe(true);
  });
});
