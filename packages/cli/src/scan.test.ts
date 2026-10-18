import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { snapshot } from '@gpm/model';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { main } from './main.js';

const FIXTURE = fileURLToPath(
  new URL('../../extractor-ts/fixtures/workspace-cycles', import.meta.url),
);

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'gpm-scan-'));
});
afterEach(() => {
  // A hook started by a test may still be finishing in the background.
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
});

async function run(argv: string[], cliPath?: string) {
  let out = '';
  let err = '';
  const code = await main(argv, {
    out: (t) => (out += t),
    err: (t) => (err += t),
    cwd: () => dir,
    readFile: (p) => readFileSync(p, 'utf8'),
    fileExists: (p) => existsSync(p),
    waitForExit: () => Promise.resolve(),
    ...(cliPath ? { cliPath } : {}),
  });
  return { code, out, err };
}

const copyFixture = () =>
  cpSync(FIXTURE, dir, { recursive: true, filter: (src) => !src.includes('.gpm') });

describe('gpm scan', () => {
  it('writes a valid snapshot and reports what it found', async () => {
    copyFixture();
    const { code, out } = await run(['scan']);
    expect(code).toBe(0);
    expect(out).toContain('Scanned 7 files in 3 packages');
    expect(out).toContain('13 resolved, 2 not resolved');
    expect(out).toContain('2 errors, 0 warnings');
    const latest = join(dir, '.gpm', 'snapshots', 'latest.json');
    const parsed = snapshot.parse(JSON.parse(readFileSync(latest, 'utf8')));
    expect(parsed.coverage.filesScanned).toBe(7);
    expect(existsSync(join(dir, '.gpm', 'snapshots', 'unknown.json'))).toBe(true);
  });

  it('takes the path of the repository to scan', async () => {
    copyFixture();
    const { code } = await run(['scan', '.']);
    expect(code).toBe(0);
  });

  it('leaves out what gpm.config.json excludes', async () => {
    copyFixture();
    writeFileSync(join(dir, 'gpm.config.json'), '{ "exclude": ["packages/b"] }');
    const { out } = await run(['scan']);
    expect(out).toContain('Scanned 4 files');
    expect(out).toContain('1 error, 0 warnings'); // only the cycle inside package a is left
  });

  it.each([
    ['not JSON', 'nope'],
    ['a bad exclude', '{ "exclude": "packages/b" }'],
  ])('refuses a broken config (%s) instead of ignoring it', async (_label, content) => {
    copyFixture();
    writeFileSync(join(dir, 'gpm.config.json'), content);
    const { code, err } = await run(['scan']);
    expect(code).toBe(2);
    expect(err).toContain('gpm.config.json');
    expect(existsSync(join(dir, '.gpm'))).toBe(false);
  });

  it('exits 2 for a path that does not exist', async () => {
    const { code, err } = await run(['scan', 'nowhere']);
    expect(code).toBe(2);
    expect(err).toContain('Cannot find');
  });
});

describe('--out', () => {
  it('writes the snapshot and the report to another folder and leaves the repository untouched', async () => {
    copyFixture();
    const out = mkdtempSync(join(tmpdir(), 'gpm-out-'));
    try {
      const scanned = await run(['scan', '.', '--out', out]);
      expect(scanned.code).toBe(0);
      expect((await run(['findings', '.', '--out', out])).out).toContain('2 errors');
      expect((await run(['report', '.', '--out', out])).code).toBe(0);
      expect(existsSync(join(out, '.gpm', 'snapshots', 'latest.json'))).toBe(true);
      expect(existsSync(join(out, '.gpm', 'report', 'index.html'))).toBe(true);
      expect(existsSync(join(dir, '.gpm'))).toBe(false);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

  it('check can also write elsewhere', async () => {
    copyFixture();
    const out = mkdtempSync(join(tmpdir(), 'gpm-out-'));
    try {
      expect((await run(['check', '.', '--out', out])).code).toBe(1);
      expect(existsSync(join(out, '.gpm', 'snapshots', 'latest.json'))).toBe(true);
      expect(existsSync(join(dir, '.gpm'))).toBe(false);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});

describe('gpm findings and gpm report', () => {
  it('list the cycles with their evidence, and write the report page', async () => {
    copyFixture();
    await run(['scan']);
    const found = await run(['findings']);
    expect(found.out).toContain('ERROR   cycles/file');
    expect(found.out).toContain('packages/a/src/helper.ts:1');
    expect(found.out).toContain('2 errors, 0 warnings');

    const rep = await run(['report']);
    expect(rep.code).toBe(0);
    expect(rep.out).toContain('Report: .gpm/report/index.html');
    const html = readFileSync(join(dir, '.gpm', 'report', 'index.html'), 'utf8');
    expect(html).toContain('2 files import each other in a cycle');
    expect(html).toContain('<span class="hit"><i>1</i>import { a } from &#39;./index&#39;;</span>');
    expect(html).not.toContain('has changed since the scan');
  });

  it('flags source files that changed after the scan', async () => {
    copyFixture();
    await run(['scan']);
    const file = join(dir, 'packages', 'a', 'src', 'helper.ts');
    writeFileSync(file, `// edited\n${readFileSync(file, 'utf8')}`);
    await run(['report']);
    const html = readFileSync(join(dir, '.gpm', 'report', 'index.html'), 'utf8');
    expect(html).toContain('has changed since the scan');
  });

  it.each([['findings'], ['report']])(
    '%s exits 2 and says what to do without a snapshot',
    async (cmd) => {
      const { code, err } = await run([cmd]);
      expect(code).toBe(2);
      expect(err).toContain('Run: gpm scan');
    },
  );

  it('refuses a tampered snapshot', async () => {
    copyFixture();
    await run(['scan']);
    const latest = join(dir, '.gpm', 'snapshots', 'latest.json');
    const tampered = JSON.parse(readFileSync(latest, 'utf8')) as {
      coverage: { filesScanned: number };
    };
    tampered.coverage.filesScanned = 999;
    writeFileSync(latest, JSON.stringify(tampered));
    const { code, err } = await run(['report']);
    expect(code).toBe(2);
    expect(err).toContain('does not match its hash');
  });
});

describe('gpm hook', () => {
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=t',
        '-c',
        'user.email=t@example.com',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ],
      { cwd: dir, stdio: 'pipe' },
    );
  const hookFile = () => join(dir, '.git', 'hooks', 'post-commit');

  it('refuses to run outside a git repository', async () => {
    const { code, err } = await run(['hook', 'install']);
    expect(code).toBe(2);
    expect(err).toContain('not a git repository');
  });

  it('installs one managed block, idempotently, and removes only that block', async () => {
    git('init', '-q', '-b', 'main');
    const first = await run(['hook', 'install'], '/opt/gpm/dist/index.js');
    expect(first.code).toBe(0);
    await run(['hook', 'install'], '/opt/gpm/dist/index.js');
    const text = readFileSync(hookFile(), 'utf8');
    expect(text.startsWith('#!/bin/sh\n')).toBe(true);
    expect(text.match(/>>> gpm post-commit/g)).toHaveLength(1);
    expect(text).toContain('/opt/gpm/dist/index.js" scan . &&');
    expect(text).toContain('report . ) >/dev/null 2>&1 &');
    if (process.platform !== 'win32') expect(statSync(hookFile()).mode & 0o111).not.toBe(0);

    const removed = await run(['hook', 'uninstall']);
    expect(removed.code).toBe(0);
    expect(existsSync(hookFile())).toBe(false);
    expect((await run(['hook', 'uninstall'])).out).toContain('No gpm hook is installed');
  });

  it('keeps an existing hook and puts the block after its commands', async () => {
    git('init', '-q', '-b', 'main');
    writeFileSync(hookFile(), '#!/bin/sh\necho "my own hook"\n');
    await run(['hook', 'install'], '/opt/gpm/dist/index.js');
    const text = readFileSync(hookFile(), 'utf8');
    expect(text.indexOf('my own hook')).toBeLessThan(text.indexOf('>>> gpm'));
    await run(['hook', 'uninstall']);
    expect(readFileSync(hookFile(), 'utf8')).toBe('#!/bin/sh\necho "my own hook"\n');
  });

  it('rejects an unknown action', async () => {
    expect((await run(['hook', 'frobnicate'])).code).toBe(2);
  });

  const built = fileURLToPath(new URL('../dist/index.js', import.meta.url));
  it.skipIf(!existsSync(built))(
    'regenerates the report after a real commit',
    async () => {
      copyFixture();
      git('init', '-q', '-b', 'main');
      await run(['hook', 'install'], built);
      git('add', '-A');
      git('commit', '-q', '-m', 'first');
      const report = join(dir, '.gpm', 'report', 'index.html');
      for (let i = 0; i < 100 && !existsSync(report); i++)
        await new Promise((r) => setTimeout(r, 200));
      expect(existsSync(report)).toBe(true);
      // Let the background scan and report finish before the folder is removed.
      await new Promise((r) => setTimeout(r, 2000));
    },
    30_000,
  );
});

describe('boundary rules', () => {
  const rules = (extra: object) =>
    JSON.stringify({
      boundaries: {
        groups: { a: ['packages/a'], b: ['packages/b'] },
        rules: [{ kind: 'forbid', from: 'a', to: ['b'], reason: 'A must not use B.' }],
        ...extra,
      },
    });

  it('reports a broken rule in scan, findings and the report', async () => {
    copyFixture();
    writeFileSync(join(dir, 'gpm.config.json'), rules({}));
    const scanned = await run(['scan']);
    expect(scanned.out).toContain('3 errors, 0 warnings'); // two cycles and one forbidden import
    const found = await run(['findings']);
    expect(found.out).toContain('boundary/forbidden-dependency');
    expect(found.out).toContain('packages/a/src/index.ts:1');
    await run(['report']);
    const html = readFileSync(join(dir, '.gpm', 'report', 'index.html'), 'utf8');
    expect(html).toContain('A must not use B.');
    expect(html).toContain('BREAKS A RULE');
  });

  it('refuses a rule that names a group which does not exist', async () => {
    copyFixture();
    writeFileSync(
      join(dir, 'gpm.config.json'),
      rules({ rules: [{ kind: 'forbid', from: 'a', to: ['ghost'] }] }),
    );
    const { code, err } = await run(['scan']);
    expect(code).toBe(2);
    expect(err).toContain('names the group "ghost"');
    expect(existsSync(join(dir, '.gpm'))).toBe(false);
  });
});
