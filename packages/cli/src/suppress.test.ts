import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { suppressionsFile } from '@gpm/model';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { main } from './main.js';

const fixture = fileURLToPath(
  new URL('../../extractor-ts/fixtures/workspace-cycles', import.meta.url),
);

let dir: string;
let today = '2026-12-06';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'gpm-suppress-'));
  cpSync(fixture, dir, { recursive: true, filter: (src) => !src.includes('.gpm') });
  today = '2026-12-06';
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
    today: () => today,
    waitForExit: () => Promise.resolve(),
  });
  return { code, out, err };
}

const fileOnDisk = () =>
  suppressionsFile.parse(JSON.parse(readFileSync(join(dir, 'gpm.suppressions.json'), 'utf8')));

/** Fingerprints of the fixture's two findings (a file cycle and a package cycle), via --json. */
async function findings() {
  const { out } = await run(['check', '--json']);
  const parsed = JSON.parse(out) as { new: { id: string; ruleId: string }[] };
  return parsed.new;
}

describe('gpm suppress', () => {
  it('writes an entry with a default 90-day expiry, and check then passes for it', async () => {
    const [fileCycle, packageCycle] = await findings();
    const a = await run(['suppress', fileCycle!.id, '--reason', 'split planned', '--by', 'Ada']);
    expect(a.code).toBe(0);
    expect(a.out).toContain('Suppressed cycles/file');
    const entry = fileOnDisk().suppressions[0]!;
    expect(entry).toMatchObject({
      ruleId: 'cycles/file',
      reason: 'split planned',
      by: 'Ada',
      since: '2026-12-06',
      expires: '2027-03-06',
    });

    const one = await run(['check']);
    expect(one.code).toBe(1); // the package cycle is still new
    expect(one.out).toContain('SUPP cycles/file');
    expect(one.out).toContain('1 suppressed');

    await run(['suppress', packageCycle!.id, '--reason', 'same split', '--by', 'Ada']);
    expect((await run(['check'])).code).toBe(0);
  });

  it('renews an entry in place instead of adding a second one', async () => {
    const [f] = await findings();
    await run(['suppress', f!.id, '--reason', 'first', '--by', 'A']);
    const again = await run([
      'suppress',
      f!.id,
      '--reason',
      'second',
      '--by',
      'A',
      '--expires',
      '2027-06-01',
    ]);
    expect(again.out).toContain('Renewed');
    expect(fileOnDisk().suppressions).toHaveLength(1);
    expect(fileOnDisk().suppressions[0]).toMatchObject({ reason: 'second', expires: '2027-06-01' });
  });

  it('refuses an unknown finding, a missing reason and an expiry beyond a year', async () => {
    const [f] = await findings();
    expect((await run(['suppress', 'find:nope', '--reason', 'x'])).code).toBe(2);
    expect((await run(['suppress', f!.id])).code).toBe(2);
    const far = await run(['suppress', f!.id, '--reason', 'x', '--expires', '2027-12-07']);
    expect(far.code).toBe(2);
    expect(far.err).toContain('at most 365 days');
    expect(existsSync(join(dir, 'gpm.suppressions.json'))).toBe(false);
  });
});

describe('gpm check with suppressions', () => {
  it('fails again once a suppression has expired, even for a baseline finding', async () => {
    await run(['scan']);
    await run(['baseline', 'update']);
    const { out } = await run(['check', '--json']);
    expect(JSON.parse(out).status).toBe('ok');
    const baseline = JSON.parse(readFileSync(join(dir, 'gpm.baseline.json'), 'utf8')) as {
      findings: { fingerprint: string }[];
    };
    const f = baseline.findings[0]?.fingerprint;
    expect(f).toBeDefined();
    await run(['suppress', f!, '--reason', 'temporary', '--by', 'A', '--expires', '2026-12-10']);

    today = '2026-12-08';
    const soon = await run(['check']);
    expect(soon.code).toBe(0);
    expect(soon.out).toContain('Expires soon');

    today = '2026-12-11';
    const late = await run(['check']);
    expect(late.code).toBe(1);
    expect(late.out).toContain('EXPD');
    expect(late.out).toContain('suppression expired 2026-12-10');
  });

  it('lists entries that match no finding', async () => {
    writeFileSync(
      join(dir, 'gpm.suppressions.json'),
      JSON.stringify({
        schemaVersion: 1,
        suppressions: [
          {
            fingerprint: 'gone',
            ruleId: 'cycles/file',
            reason: 'r',
            by: 'A',
            since: '2026-12-01',
            expires: '2027-01-01',
          },
        ],
      }),
    );
    const { out } = await run(['check']);
    expect(out).toContain('Unused suppression: cycles/file gone');
  });

  it('gives no verdict when the suppressions file is damaged', async () => {
    writeFileSync(
      join(dir, 'gpm.suppressions.json'),
      JSON.stringify({
        schemaVersion: 1,
        suppressions: [
          {
            fingerprint: 'x',
            ruleId: 'r',
            reason: 'r',
            by: 'A',
            since: '2026-01-01',
            expires: '2027-06-01',
          },
        ],
      }),
    );
    const { code, err } = await run(['check']);
    expect(code).toBe(2);
    expect(err).toContain('at most 365 days');
  });
});

describe('gpm check --sarif', () => {
  type SarifResult = {
    ruleId: string;
    ruleIndex: number;
    level: string;
    locations: {
      physicalLocation: { artifactLocation: { uri: string }; region: { startLine: number } };
    }[];
    partialFingerprints: Record<string, string>;
    baselineState?: string;
    suppressions?: { kind: string; status: string; justification: string }[];
  };
  type Sarif = {
    version: string;
    runs: { tool: { driver: { name: string; rules: { id: string }[] } }; results: SarifResult[] }[];
  };
  const sarif = () => JSON.parse(readFileSync(join(dir, 'out', 'gpm.sarif'), 'utf8')) as Sarif;

  it('writes SARIF 2.1.0 with rules, locations and fingerprints, even when the gate fails', async () => {
    const { code, out } = await run(['check', '--sarif', 'out/gpm.sarif']);
    expect(code).toBe(1);
    expect(out).toContain('SARIF written: out/gpm.sarif');
    const s = sarif();
    expect(s.version).toBe('2.1.0');
    const run0 = s.runs[0]!;
    expect(run0.tool.driver.name).toBe('gpm');
    expect(run0.tool.driver.rules.map((r) => r.id)).toEqual(['cycles/file', 'cycles/package']);
    expect(run0.results).toHaveLength(2);
    for (const r of run0.results) {
      expect(run0.tool.driver.rules[r.ruleIndex]!.id).toBe(r.ruleId);
      expect(r.level).toBe('error');
      expect(r.locations[0]!.physicalLocation.region.startLine).toBeGreaterThan(0);
      expect(r.locations[0]!.physicalLocation.artifactLocation.uri).not.toMatch(/^\//);
      expect(r.partialFingerprints['gpmFingerprint/v1']).toBeTruthy();
      expect(r.baselineState).toBeUndefined(); // no baseline yet
    }
  });

  it('marks baseline state and accepted suppressions', async () => {
    await run(['scan']);
    await run(['baseline', 'update']);
    const [first] = (
      JSON.parse(readFileSync(join(dir, 'gpm.baseline.json'), 'utf8')) as {
        findings: { fingerprint: string }[];
      }
    ).findings;
    await run(['suppress', first!.fingerprint, '--reason', 'planned split', '--by', 'Ada']);
    expect((await run(['check', '--sarif', 'out/gpm.sarif'])).code).toBe(0);
    const results = sarif().runs[0]!.results;
    expect(results.every((r) => r.baselineState === 'unchanged')).toBe(true);
    const suppressed = results.filter((r) => r.suppressions);
    expect(suppressed).toHaveLength(1);
    expect(suppressed[0]!.suppressions![0]).toMatchObject({ kind: 'external', status: 'accepted' });
    expect(suppressed[0]!.suppressions![0]!.justification).toContain('planned split');
  });
});
