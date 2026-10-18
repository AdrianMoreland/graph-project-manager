import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { baselineFile } from '@gpm/model';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { main } from './main.js';

const fixture = (name: string) =>
  fileURLToPath(new URL(`../../extractor-ts/fixtures/${name}`, import.meta.url));

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'gpm-baseline-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
});

async function run(argv: string[]) {
  let out = '';
  let err = '';
  const code = await main(argv, {
    out: (t) => (out += t),
    err: (t) => (err += t),
    cwd: () => dir,
    readFile: (p) => readFileSync(p, 'utf8'),
    fileExists: (p) => existsSync(p),
    waitForExit: () => Promise.resolve(),
  });
  return { code, out, err };
}

const copy = (name: string) =>
  cpSync(fixture(name), dir, { recursive: true, filter: (src) => !src.includes('.gpm') });
const write = (path: string, content: string) => {
  mkdirSync(join(dir, path, '..'), { recursive: true });
  writeFileSync(join(dir, path), content);
};
const baseline = () =>
  baselineFile.parse(JSON.parse(readFileSync(join(dir, 'gpm.baseline.json'), 'utf8')));

describe('gpm check without a baseline', () => {
  it('counts every finding as new and fails, telling how to accept them', async () => {
    copy('workspace-cycles');
    const { code, out } = await run(['check']);
    expect(code).toBe(1);
    expect(out).toContain('NEW  ERROR   cycles/file');
    expect(out).toContain('No baseline file');
    expect(out).toContain('2 new, 0 existing, 0 resolved. FAIL');
  });

  it('passes on a repository without findings', async () => {
    copy('layered');
    const { code, out } = await run(['check']);
    expect(code).toBe(0);
    expect(out).toContain('0 new, 0 existing, 0 resolved. OK');
  });
});

describe('gpm baseline update', () => {
  it('writes a sorted file with no timestamps, then check passes with the findings as existing', async () => {
    copy('workspace-cycles');
    await run(['scan']);
    const updated = await run(['baseline', 'update']);
    expect(updated.code).toBe(0);
    expect(updated.out).toContain('Baseline written: gpm.baseline.json (2 findings');
    const b = baseline();
    expect(b.findings.map((f) => f.ruleId)).toEqual(['cycles/file', 'cycles/package']);
    expect(b.dependencies).toEqual(['pkg:@fx/a>pkg:@fx/b', 'pkg:@fx/b>pkg:@fx/a']);
    expect(readFileSync(join(dir, 'gpm.baseline.json'), 'utf8')).not.toMatch(/20\d\d-\d\d-\d\d/);

    const checked = await run(['check']);
    expect(checked.code).toBe(0);
    expect(checked.out).toContain('0 new, 2 existing, 0 resolved. OK');
  });

  it('needs source files and a known action', async () => {
    expect((await run(['baseline', 'update'])).code).toBe(2);
    expect((await run(['baseline', 'wipe'])).code).toBe(2);
  });

  it('is stable: updating twice gives the same bytes', async () => {
    copy('workspace-cycles');
    await run(['scan']);
    await run(['baseline', 'update']);
    const first = readFileSync(join(dir, 'gpm.baseline.json'), 'utf8');
    await run(['scan']);
    await run(['baseline', 'update']);
    expect(readFileSync(join(dir, 'gpm.baseline.json'), 'utf8')).toBe(first);
  });
});

describe('gpm check against a baseline', () => {
  beforeEach(async () => {
    copy('workspace-cycles');
    await run(['scan']);
    await run(['baseline', 'update']);
  });

  it('fails on a cycle introduced after the baseline and names it', async () => {
    write('packages/a/src/x.ts', "import './y';\nexport const x = 1;\n");
    write('packages/a/src/y.ts', "import './x';\nexport const y = 1;\n");
    const { code, out } = await run(['check']);
    expect(code).toBe(1);
    expect(out).toContain('NEW  ERROR   cycles/file');
    expect(out).toContain('packages/a/src/x.ts:1');
    expect(out).toContain('1 new, 2 existing, 0 resolved. FAIL: 1 new finding at error or above');
  });

  it('accepts the new cycle once the baseline is updated', async () => {
    write('packages/a/src/x.ts', "import './y';\n");
    write('packages/a/src/y.ts', "import './x';\n");
    expect((await run(['check'])).code).toBe(1);
    await run(['baseline', 'update']);
    expect((await run(['check'])).code).toBe(0);
  });

  it('reports a fixed finding as resolved without failing, and says how to drop it', async () => {
    write('packages/a/src/helper.ts', 'export const helper = () => 1;\n');
    const { code, out } = await run(['check']);
    expect(code).toBe(0);
    expect(out).toContain('GONE ERROR   cycles/file');
    expect(out).toContain('run gpm baseline update to drop them');
    expect(out).toContain('0 new, 1 existing, 1 resolved. OK');
  });

  it('a resolved finding that comes back after the baseline was updated is new again', async () => {
    write('packages/a/src/helper.ts', 'export const helper = () => 1;\n');
    await run(['baseline', 'update']);
    write(
      'packages/a/src/helper.ts',
      "import { a } from './index';\nexport const helper = () => a;\n",
    );
    const { code, out } = await run(['check']);
    expect(code).toBe(1);
    expect(out).toContain('1 new');
  });

  it('shows package dependencies added and removed since the baseline', async () => {
    write('packages/b/package.json', '{ "name": "@fx/b", "dependencies": {} }');
    write('packages/b/src/index.ts', 'export const b = 1;\n');
    const { out } = await run(['check']);
    expect(out).toContain('DEP- @fx/b -> @fx/a');
  });

  it('only fails on warnings when asked to', async () => {
    write('packages/a/src/p.ts', "import type { Q } from './q';\nexport type P = Q;\n");
    write('packages/a/src/q.ts', "import { P } from './p';\nexport type Q = P;\n");
    const lenient = await run(['check']);
    expect(lenient.code).toBe(0);
    expect(lenient.out).toContain('NEW  WARNING');
    expect((await run(['check', '--fail-on', 'warning'])).code).toBe(1);
    expect((await run(['check', '--fail-on', 'nonsense'])).code).toBe(2);
  });

  it('prints machine-readable results with --json', async () => {
    write('packages/a/src/x.ts', "import './y';\n");
    write('packages/a/src/y.ts', "import './x';\n");
    const { code, out } = await run(['check', '--json']);
    const json = JSON.parse(out) as {
      status: string;
      exitCode: number;
      summary: Record<string, number>;
      new: { ruleId: string; evidence: { file: string; line: number }[] }[];
    };
    expect(code).toBe(1);
    expect(json).toMatchObject({
      status: 'failed',
      exitCode: 1,
      summary: { new: 1, existing: 2, resolved: 0 },
    });
    expect(json.new[0]?.evidence[0]).toEqual({ file: 'packages/a/src/x.ts', line: 1 });
  });
});

describe('gpm check refuses to give a verdict when the analysis is incomplete', () => {
  it('for a directory with no source files', async () => {
    write('README.md', 'nothing here');
    const { code, err } = await run(['check']);
    expect(code).toBe(2);
    expect(err).toContain('no source files were found');
  });

  it('for a damaged baseline, without overwriting it', async () => {
    copy('layered');
    write('gpm.baseline.json', '{ nope');
    const { code, err } = await run(['check']);
    expect(code).toBe(2);
    expect(err).toContain('gpm.baseline.json is not valid JSON');
    expect(readFileSync(join(dir, 'gpm.baseline.json'), 'utf8')).toBe('{ nope');
  });

  it('for a broken config, also as JSON', async () => {
    copy('layered');
    write('gpm.config.json', '{ "exclude": 3 }');
    const { code, out } = await run(['check', '--json']);
    expect(code).toBe(2);
    expect(JSON.parse(out)).toMatchObject({ status: 'incomplete', exitCode: 2 });
  });
});

describe('the report with a baseline', () => {
  it('tags findings NEW or EXISTING and lists resolved findings and dependency changes', async () => {
    copy('workspace-cycles');
    await run(['scan']);
    await run(['baseline', 'update']);
    write('packages/a/src/x.ts', "import './y';\n");
    write('packages/a/src/y.ts', "import './x';\n");
    write('packages/a/src/helper.ts', 'export const helper = () => 1;\n');
    await run(['scan']);
    await run(['report']);
    const html = readFileSync(join(dir, '.gpm', 'report', 'index.html'), 'utf8');
    expect(html).toContain('<span class="tag life">NEW</span>');
    expect(html).toContain('<span class="tag life">EXISTING</span>');
    expect(html).toContain(
      '<strong>1</strong> new, <strong>1</strong> existing (accepted), <strong>1</strong> resolved',
    );
    expect(html).toContain('Run <code>gpm baseline update</code>');
  });

  it('tells a project without a baseline how to start one', async () => {
    copy('layered');
    await run(['scan']);
    await run(['report']);
    expect(readFileSync(join(dir, '.gpm', 'report', 'index.html'), 'utf8')).toContain(
      'There is no baseline file',
    );
  });
});

describe('verify checks that need analysis', () => {
  const roadmap = (verify: string) =>
    `## Milestones\n\n### M1: T\ndetail: full\n\n- [ ] **M1.1** Task · P1 · S\n  - accept: ok\n  - verify: ${verify}\n`;

  it('finding-absent fails while the rule has findings and passes when it has none', async () => {
    copy('workspace-cycles');
    write('roadmap.md', roadmap('finding-absent cycles/file'));
    const failing = await run(['verify', 'M1.1']);
    expect(failing.code).toBe(1);
    expect(failing.out).toContain('FAIL');
    expect(failing.out).toContain('2 files import each other');
    write('packages/a/src/helper.ts', 'export const helper = () => 1;\n');
    expect((await run(['verify', 'M1.1'])).code).toBe(0);
  });

  it('check passes exactly when gpm check would', async () => {
    copy('workspace-cycles');
    write('roadmap.md', roadmap('check'));
    expect((await run(['verify', 'M1.1'])).code).toBe(1);
    await run(['scan']);
    await run(['baseline', 'update']);
    expect((await run(['verify', 'M1.1'])).code).toBe(0);
  });
});
