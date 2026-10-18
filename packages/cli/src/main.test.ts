import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { main, type Io } from './main.js';
import { getVersion } from './version.js';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'gpm-cli-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function run(argv: string[], overrides: Partial<Io> = {}) {
  let out = '';
  let err = '';
  const code = await main(argv, {
    out: (t) => (out += t),
    err: (t) => (err += t),
    cwd: () => dir,
    readFile: (p) => readFileSync(p, 'utf8'),
    fileExists: (p) => existsSync(p),
    waitForExit: () => Promise.resolve(),
    ...overrides,
  });
  return { code, out, err };
}

const GOOD = `## Milestones

### M1: Test
detail: full

- [ ] **M1.1** Good · P1 · S
  - accept: works
  - verify: file roadmap.md
`;

describe('gpm basics', () => {
  it('prints the package version for --version', async () => {
    const { code, out } = await run(['--version']);
    expect(code).toBe(0);
    expect(out).toBe(`${getVersion()}\n`);
    expect(out).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('prints usage with no arguments', async () => {
    const { code, out } = await run([]);
    expect(code).toBe(0);
    expect(out).toContain('Usage: gpm');
  });

  it('rejects unknown commands with exit code 2', async () => {
    const { code, err } = await run(['nope']);
    expect(code).toBe(2);
    expect(err).toContain('Unknown command: nope');
  });
});

describe('gpm roadmap lint', () => {
  it('exits 0 for a clean roadmap', async () => {
    writeFileSync(join(dir, 'roadmap.md'), GOOD);
    const { code, out } = await run(['roadmap', 'lint']);
    expect(code).toBe(0);
    expect(out).toContain('0 errors, 0 warnings');
  });

  it('exits 1 and prints file:line for errors', async () => {
    writeFileSync(join(dir, 'roadmap.md'), GOOD.replace('  - accept: works\n', ''));
    const { code, out } = await run(['roadmap', 'lint', 'roadmap.md']);
    expect(code).toBe(1);
    expect(out).toContain('roadmap.md:6: error missing-accept');
    expect(out).toContain('1 error, 0 warnings');
  });

  it('exits 0 with warnings only', async () => {
    writeFileSync(
      join(dir, 'roadmap.md'),
      GOOD.replace('[ ]', '[x]').replace(/ {2}- verify.*\n/, ''),
    );
    const { code, out } = await run(['roadmap', 'lint']);
    expect(code).toBe(0);
    expect(out).toContain('warning done-without-verify');
  });

  it('checks docs links relative to the roadmap file', async () => {
    mkdirSync(join(dir, 'sub'));
    writeFileSync(join(dir, 'sub', 'roadmap.md'), GOOD + '  - docs: here.md\n');
    expect((await run(['roadmap', 'lint', 'sub/roadmap.md'])).code).toBe(1);
    writeFileSync(join(dir, 'sub', 'here.md'), '#');
    expect((await run(['roadmap', 'lint', 'sub/roadmap.md'])).code).toBe(0);
  });

  it('exits 2 when the file cannot be read', async () => {
    const { code, err } = await run(['roadmap', 'lint', 'missing.md']);
    expect(code).toBe(2);
    expect(err).toContain('Cannot read');
  });

  it('exits 2 for an unknown roadmap subcommand', async () => {
    expect((await run(['roadmap', 'oops'])).code).toBe(2);
  });
});

describe('gpm serve argument handling', () => {
  it('rejects an invalid port', async () => {
    writeFileSync(join(dir, 'roadmap.md'), GOOD);
    const { code, err } = await run(['serve', '--port', '99999']);
    expect(code).toBe(2);
    expect(err).toContain('Invalid port');
  });

  it('rejects unknown flags', async () => {
    expect((await run(['serve', '--bogus'])).code).toBe(2);
  });

  it('exits 2 when the roadmap file is missing', async () => {
    expect((await run(['serve'])).code).toBe(2);
  });

  it('starts, prints the loopback URL and shuts down on exit', async () => {
    writeFileSync(join(dir, 'roadmap.md'), GOOD);
    const { code, out } = await run(['serve', '--port', '0']);
    expect(code).toBe(0);
    expect(out).toMatch(/gpm serve: http:\/\/127\.0\.0\.1:\d+/);
  });
});
