import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { extract } from './extract.js';

/**
 * Oracle: dependency-cruiser (a different parser and resolver) must agree with our file-to-file
 * import edges on the fixtures. Differences are listed per fixture with the reason; any other
 * difference fails the test. dependency-cruiser reads one tsconfig per run and resolves its `paths`
 * from the working directory, so a fixture lists the runs, each with its own working directory.
 */
const cruiseScript = fileURLToPath(new URL('../test-support/cruise.mjs', import.meta.url));
const fixture = (name: string) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));

interface Case {
  name: string;
  runs: { cwd?: string; dir: string; tsConfig?: string }[];
  /** Edges only the oracle reports, with the reason we do not. */
  oracleOnly: Record<string, string>;
  /** Shared edges expected at least, so an empty comparison cannot pass by accident. */
  minEdges: number;
}

const cases: Case[] = [
  {
    name: 'workspace-cycles',
    runs: [{ dir: 'packages/a' }, { cwd: 'packages/b', dir: 'src', tsConfig: 'tsconfig.json' }],
    oracleOnly: {
      'packages/b/src/bad.ts->packages/b/src/style.css':
        'a stylesheet is an asset, not a scanned source file',
    },
    minEdges: 5,
  },
  // Cross-package imports end at packages, not files, so there are no file edges to compare.
  { name: 'layered', runs: [{ dir: 'packages' }], oracleOnly: {}, minEdges: 0 },
  {
    name: 'solution-style',
    runs: [{ dir: 'src', tsConfig: 'tsconfig.app.json' }],
    oracleOnly: {},
    minEdges: 1,
  },
];

describe.each(cases)('oracle: $name', ({ name, runs, oracleOnly, minEdges }) => {
  it('agrees with dependency-cruiser on file-to-file imports and type-only flags', async () => {
    const root = fixture(name);
    const ours = await extract({ root });
    const files = new Set(ours.entities.flatMap((e) => (e.type === 'file' ? [e.path] : [])));

    // pair -> typeOnly, merged over the import kinds between the same two files
    const mine = new Map<string, boolean>();
    for (const e of ours.edges) {
      if (e.type !== 'imports' || !e.to.startsWith('file:')) continue;
      const key = `${e.from.slice(5)}->${e.to.slice(5)}`;
      mine.set(key, (mine.get(key) ?? true) && e.attributes.typeOnly === true);
    }

    const theirs = new Map<string, boolean>();
    for (const run of runs) {
      const args = [cruiseScript, run.dir, ...(run.tsConfig ? [run.tsConfig] : [])];
      const stdout = execFileSync(process.execPath, args, {
        cwd: join(root, run.cwd ?? ''),
        encoding: 'utf8',
      });
      const prefix = run.cwd ? `${run.cwd}/` : '';
      for (const d of JSON.parse(stdout) as { from: string; to: string; typeOnly: boolean }[]) {
        const key = `${prefix}${d.from}->${prefix}${d.to}`;
        theirs.set(key, (theirs.get(key) ?? true) && d.typeOnly);
      }
    }

    const onlyOracle = [...theirs.keys()].filter((k) => !mine.has(k)).sort();
    const onlyOurs = [...mine.keys()].filter((k) => !theirs.has(k)).sort();
    expect(onlyOracle).toEqual(Object.keys(oracleOnly).sort());
    expect(onlyOurs).toEqual([]);
    const flagDiffs = [...mine]
      .filter(([k, v]) => theirs.has(k) && theirs.get(k) !== v)
      .map(([k]) => k);
    expect(flagDiffs).toEqual([]);
    // every shared edge ends at a file we scanned
    for (const k of mine.keys()) expect(files.has(k.split('->')[1] ?? '')).toBe(true);
    expect(mine.size).toBeGreaterThanOrEqual(minEdges);
  }, 60_000);
});
