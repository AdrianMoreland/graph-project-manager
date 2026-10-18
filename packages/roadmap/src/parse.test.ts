import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { roadmap as roadmapSchema } from '@gpm/model';
import { describe, expect, it } from 'vitest';
import { parseRoadmap } from './parse.js';

const read = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

describe('parseRoadmap golden fixtures', () => {
  it('parses a well-formed roadmap', async () => {
    const result = parseRoadmap(read('../fixtures/basic.md'));
    expect(result.issues).toEqual([]);
    await expect(JSON.stringify(result, null, 2) + '\n').toMatchFileSnapshot(
      '../fixtures/basic.expected.json',
    );
  });

  it('reports every kind of problem with line numbers instead of throwing', async () => {
    const result = parseRoadmap(read('../fixtures/malformed.md'));
    await expect(JSON.stringify(result.issues, null, 2) + '\n').toMatchFileSnapshot(
      '../fixtures/malformed.expected.json',
    );
  });
});

describe('parseRoadmap behaviour', () => {
  const basic = parseRoadmap(read('../fixtures/basic.md'));

  it('ignores task-looking lines outside the parsed sections', () => {
    const ids = basic.milestones.flatMap((m) => m.tasks.map((t) => t.id));
    expect(ids).toEqual(['M0.1', 'M0.2', 'M1.1', 'M1.2']);
  });

  it('keeps a · inside a title and still reads priority and size', () => {
    const t = basic.milestones[0]?.tasks[1];
    expect(t?.title).toBe('Tooling with a · in the title');
    expect(t?.priority).toBe('P1');
    expect(t?.size).toBe('M');
  });

  it('reads declared state, status and blocked reason', () => {
    const [m01, , m11, m12] = basic.milestones.flatMap((m) => m.tasks);
    expect(m01?.done).toBe(true);
    expect(m11?.status).toBe('blocked');
    expect(m11?.blocked).toBe('waiting for OD1');
    expect(m12?.status).toBe('in-progress');
  });

  it('parses all verify kinds', () => {
    const all = basic.milestones.flatMap((m) =>
      m.tasks.flatMap((t) => t.verify.map((v) => v.kind)),
    );
    expect(new Set(all)).toEqual(new Set(['cmd', 'file', 'finding-absent', 'check']));
  });

  it('accepts backticks around a file path', () => {
    const r = parseRoadmap(
      ['## Milestones', '### M1: x', '- [ ] **M1.1** t', '  - verify: file `a/b.md`', ''].join(
        '\n',
      ),
    );
    expect(r.issues).toEqual([]);
    expect(r.milestones[0]?.tasks[0]?.verify).toEqual([{ kind: 'file', path: 'a/b.md' }]);
  });

  it('records source line numbers', () => {
    expect(basic.milestones[0]?.line).toBe(8);
    expect(basic.milestones[0]?.tasks[0]?.line).toBe(15);
  });

  it('output validates against the shared schema', () => {
    expect(roadmapSchema.safeParse(basic).success).toBe(true);
  });

  it('gives CRLF input the same result as LF input', () => {
    const lf = read('../fixtures/basic.md');
    expect(parseRoadmap(lf.replace(/\n/g, '\r\n'))).toEqual(parseRoadmap(lf));
  });

  it.each([
    '',
    '\n\n',
    '## Milestones',
    '## Milestones\n- [',
    '### M1: x\n  - depends:',
    '\u0000\u0001 junk',
  ])('never throws on odd input %#', (input) => {
    expect(() => parseRoadmap(input)).not.toThrow();
  });
});

describe('the repository roadmap.md', () => {
  it('parses without issues', () => {
    const result = parseRoadmap(read('../../../roadmap.md'));
    expect(result.issues).toEqual([]);
    expect(result.milestones.length).toBeGreaterThan(0);
    expect(roadmapSchema.safeParse(result).success).toBe(true);
  });
});
