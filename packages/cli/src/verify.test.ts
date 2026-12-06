import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verificationFile } from '@gpm/model';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { main } from './main.js';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'gpm-verify-'));
  writeFileSync(join(dir, 'present.md'), '# here');
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const ROADMAP = `## Milestones

### M1: Test
detail: full

- [ ] **M1.1** Passes · P1 · S
  - accept: ok
  - verify: file present.md
  - verify: cmd \`node -e "process.exit(0)"\`
- [ ] **M1.2** Fails · P1 · S
  - accept: ok
  - verify: cmd \`node -e "console.log('boom'); process.exit(4)"\`
- [ ] **M1.3** Nothing to run · P2 · S
  - accept: ok
- [ ] **M1.4** Needs analysis · P2 · S
  - accept: ok
  - verify: check
`;

async function run(argv: string[]) {
  let out = '';
  let err = '';
  const code = await main(['verify', ...argv], {
    out: (t) => (out += t),
    err: (t) => (err += t),
    cwd: () => dir,
    readFile: (p) => readFileSync(p, 'utf8'),
    fileExists: (p) => existsSync(p),
    waitForExit: () => Promise.resolve(),
  });
  return { code, out, err };
}

const results = () =>
  verificationFile.parse(JSON.parse(readFileSync(join(dir, '.gpm', 'verification.json'), 'utf8')));

describe('gpm verify', () => {
  beforeEach(() => writeFileSync(join(dir, 'roadmap.md'), ROADMAP));

  it('runs a task, prints one line per check and records the results', async () => {
    const { code, out } = await run(['M1.1']);
    expect(code).toBe(0);
    expect(out).toMatch(/PASS\s+M1\.1\s+file present\.md/);
    expect(out).toMatch(/PASS\s+M1\.1\s+cmd node/);
    expect(out).toContain('2 passed, 0 failed, 0 skipped');
    expect(results().results.map((r) => [r.taskId, r.status])).toEqual([
      ['M1.1', 'passed'],
      ['M1.1', 'passed'],
    ]);
  });

  it('exits 1 on a failing check and shows its output', async () => {
    const { code, out } = await run(['M1.2']);
    expect(code).toBe(1);
    expect(out).toMatch(/FAIL\s+M1\.2/);
    expect(out).toContain('exit 4');
    expect(out).toContain('boom');
    expect(results().results[0]).toMatchObject({ status: 'failed', exitCode: 4 });
  });

  it('--all runs every task that has checks, and a failure fails the run', async () => {
    const { code, out } = await run(['--all']);
    expect(code).toBe(1);
    // M1.4's `check` now runs the real gate on a folder with no source files, which gives no verdict.
    expect(out).toContain('2 passed, 2 failed, 0 skipped');
    expect(out).not.toContain('M1.3'); // no checks: silent under --all
    const byTask = new Map(results().results.map((r) => [`${r.taskId}:${r.status}`, true]));
    expect(byTask.has('M1.4:failed')).toBe(true);
  });

  it('--done runs only ticked tasks', async () => {
    writeFileSync(join(dir, 'roadmap.md'), ROADMAP.replace('- [ ] **M1.1**', '- [x] **M1.1**'));
    const { code, out } = await run(['--done']);
    expect(code).toBe(0);
    expect(out).toMatch(/PASS\s+M1\.1/);
    expect(out).not.toMatch(/M1\.2/);
    expect(out).toContain('2 passed, 0 failed, 0 skipped');
  });

  it('runs a check shared by several tasks once and records it for each', async () => {
    const marker = join(dir, 'runs.txt');
    const cmd = `node -e "require('fs').appendFileSync('runs.txt', 'x')"`;
    writeFileSync(
      join(dir, 'roadmap.md'),
      `## Milestones\n\n### M1: T\ndetail: full\n\n- [x] **M1.1** A\n  - accept: ok\n  - verify: cmd \`${cmd}\`\n- [x] **M1.2** B\n  - accept: ok\n  - verify: cmd \`${cmd}\`\n`,
    );
    const { code, out } = await run(['--done']);
    expect(code).toBe(0);
    expect(readFileSync(marker, 'utf8')).toBe('x');
    expect(out).toContain('same check as above');
    expect(results().results.map((r) => r.taskId)).toEqual(['M1.1', 'M1.2']);
  });

  it('exits 2 when --done is combined with task IDs or --all', async () => {
    expect((await run(['--done', 'M1.1'])).code).toBe(2);
    expect((await run(['--done', '--all'])).code).toBe(2);
  });

  it('says so when a named task has no checks, and does not fail', async () => {
    const { code, out } = await run(['M1.3']);
    expect(code).toBe(0);
    expect(out).toContain('M1.3 has no verify checks');
    expect(existsSync(join(dir, '.gpm', 'verification.json'))).toBe(false);
  });

  it('replaces the earlier result for the same check and keeps the others', async () => {
    await run(['M1.2']);
    await run(['M1.1']);
    await run(['M1.2']);
    const r = results().results;
    expect(r.filter((x) => x.taskId === 'M1.2')).toHaveLength(1);
    expect(r.filter((x) => x.taskId === 'M1.1')).toHaveLength(2);
  });

  it('exits 2 for an unknown task and runs nothing', async () => {
    const { code, err } = await run(['M9.9']);
    expect(code).toBe(2);
    expect(err).toContain('Unknown task: M9.9');
    expect(existsSync(join(dir, '.gpm'))).toBe(false);
  });

  it('exits 2 without a task or --all', async () => {
    expect((await run([])).code).toBe(2);
  });

  it('exits 2 and does not overwrite a results file it cannot read', async () => {
    mkdirSyncSafe(join(dir, '.gpm'));
    writeFileSync(join(dir, '.gpm', 'verification.json'), 'not json');
    const { code, err } = await run(['M1.1']);
    expect(code).toBe(2);
    expect(err).toContain('was not overwritten');
    expect(readFileSync(join(dir, '.gpm', 'verification.json'), 'utf8')).toBe('not json');
  });

  it('refuses to run when the roadmap has unreadable checks', async () => {
    writeFileSync(
      join(dir, 'roadmap.md'),
      ROADMAP.replace('verify: file present.md', 'verify: shell ls'),
    );
    const { code, err, out } = await run(['--all']);
    expect(code).toBe(2);
    expect(err).toContain('bad-verify');
    expect(out).toBe('');
    expect(existsSync(join(dir, '.gpm'))).toBe(false);
  });

  it('applies --timeout to command checks', async () => {
    writeFileSync(
      join(dir, 'roadmap.md'),
      ROADMAP.replace(
        `node -e "console.log('boom'); process.exit(4)"`,
        `node -e "setTimeout(() => {}, 60000)"`,
      ),
    );
    const { code, out } = await run(['M1.2', '--timeout', '400']);
    expect(code).toBe(1);
    expect(out).toContain('timed out');
  });

  it('rejects an invalid timeout', async () => {
    expect((await run(['M1.1', '--timeout', 'soon'])).code).toBe(2);
  });
});

function mkdirSyncSafe(path: string) {
  mkdirSync(path, { recursive: true });
}
