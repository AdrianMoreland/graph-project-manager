import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { lintRoadmap } from './lint.js';
import { parseRoadmap } from './parse.js';

/** Builds a one-milestone roadmap text from task bodies. */
function roadmapOf(body: string, decisions = '', detail = 'full'): string {
  return `## Milestones\n\n### M1: Test\ndetail: ${detail}\n\n${body}\n\n## Open decisions\n\n${decisions}\n`;
}

const codes = (text: string, fileExists?: (p: string) => boolean) =>
  lintRoadmap(parseRoadmap(text), fileExists ? { fileExists } : {}).map((i) => i.code);

const GOOD_TASK = '- [ ] **M1.1** Good · P1 · S\n  - accept: works\n  - verify: file a.md';

describe('lintRoadmap', () => {
  it('is clean for a well-formed roadmap', () => {
    expect(codes(roadmapOf(GOOD_TASK))).toEqual([]);
  });

  it('flags duplicate IDs across milestones, tasks and decisions', () => {
    const text = roadmapOf(`${GOOD_TASK}\n${GOOD_TASK}`, '- [ ] **OD1** A\n- [ ] **OD1** B');
    expect(codes(text).sort()).toEqual(['duplicate-id', 'duplicate-id']);
  });

  it('flags unknown dependencies but accepts milestones, tasks and decisions', () => {
    const ok = roadmapOf(
      `${GOOD_TASK}\n- [ ] **M1.2** B\n  - accept: x\n  - verify: file a.md\n  - depends: M1.1, M1, OD1`,
      '- [ ] **OD1** A',
    );
    expect(codes(ok)).toEqual(['unmarked-blocker']);
    const bad = roadmapOf(`${GOOD_TASK}\n  - depends: M9.9`);
    expect(codes(bad)).toEqual(['unknown-dependency']);
  });

  it('flags dependency cycles once per cycle, including self-dependency', () => {
    const two = roadmapOf(
      '- [ ] **M1.1** A\n  - accept: x\n  - depends: M1.2\n- [ ] **M1.2** B\n  - accept: x\n  - depends: M1.1',
    );
    expect(codes(two)).toEqual(['dependency-cycle']);
    const self = roadmapOf('- [ ] **M1.1** A\n  - accept: x\n  - depends: M1.1');
    expect(codes(self)).toEqual(['dependency-cycle']);
  });

  it('requires accept on full-detail milestones only, and never on dropped tasks', () => {
    expect(codes(roadmapOf('- [ ] **M1.1** A'))).toEqual(['missing-accept']);
    expect(codes(roadmapOf('- [ ] **M1.1** A', '', 'outline'))).toEqual([]);
    expect(codes(roadmapOf('- [ ] **M1.1** A\n  - status: dropped'))).toEqual([]);
  });

  it('requires a reason for blocked tasks and warns about a stray reason', () => {
    expect(codes(roadmapOf('- [ ] **M1.1** A\n  - accept: x\n  - status: blocked'))).toEqual([
      'blocked-without-reason',
    ]);
    expect(codes(roadmapOf('- [ ] **M1.1** A\n  - accept: x\n  - blocked: why'))).toEqual([
      'reason-without-status',
    ]);
  });

  it('warns when a ticked task has no verify check', () => {
    expect(codes(roadmapOf('- [x] **M1.1** A\n  - accept: x'))).toEqual(['done-without-verify']);
  });

  it('warns when a ticked task failed or went stale, given verification states', () => {
    const text = roadmapOf(
      '- [x] **M1.1** A\n  - accept: x\n  - verify: file a.md\n- [x] **M1.2** B\n  - accept: x\n  - verify: file b.md\n- [x] **M1.3** C\n  - accept: x\n  - verify: file c.md',
    );
    const verification = new Map([
      ['M1.1', 'failed' as const],
      ['M1.2', 'stale' as const],
      ['M1.3', 'verified' as const],
    ]);
    const issues = lintRoadmap(parseRoadmap(text), { verification });
    expect(issues.map((i) => i.code)).toEqual(['done-verify-failed', 'done-verify-stale']);
  });

  it('does not warn about verification of open tasks', () => {
    const text = roadmapOf('- [ ] **M1.1** A\n  - accept: x\n  - verify: file a.md');
    const issues = lintRoadmap(parseRoadmap(text), { verification: new Map([['M1.1', 'failed']]) });
    expect(issues).toEqual([]);
  });

  it('does not warn about an open decision when the task is marked blocked', () => {
    const text = roadmapOf(
      '- [ ] **M1.1** A\n  - accept: x\n  - depends: OD1\n  - status: blocked\n  - blocked: OD1',
      '- [ ] **OD1** A',
    );
    expect(codes(text)).toEqual([]);
  });

  it('flags decisions that block unknown items', () => {
    expect(codes(roadmapOf(GOOD_TASK, '- [ ] **OD1** A\n  - blocks: M7.7'))).toEqual([
      'unknown-blocked-item',
    ]);
  });

  it('checks docs links only when fileExists is provided', () => {
    const text = roadmapOf(`${GOOD_TASK}\n  - docs: nope.md`, '- [ ] **OD1** A\n  - docs: gone.md');
    expect(codes(text)).toEqual([]);
    expect(codes(text, () => false)).toEqual(['missing-doc', 'missing-doc']);
    expect(codes(text, () => true)).toEqual([]);
  });

  it('carries parse issues through, ordered by line', () => {
    const issues = lintRoadmap(parseRoadmap('## Milestones\n- [ ] **M1.1** orphan\n'));
    expect(issues.map((i) => i.code)).toEqual(['task-outside-milestone']);
  });
});

describe('the repository roadmap.md', () => {
  it('lints without errors or warnings', () => {
    const root = fileURLToPath(new URL('../../../', import.meta.url));
    const text = readFileSync(`${root}roadmap.md`, 'utf8');
    const issues = lintRoadmap(parseRoadmap(text), {
      fileExists: (p) => existsSync(`${root}${p}`),
    });
    expect(issues).toEqual([]);
  });
});
