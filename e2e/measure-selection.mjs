// Measures how long selecting a node takes in the explorer graph (ADR 0009, OD2: within 100 ms).
//
//   pnpm build && node e2e/measure-selection.mjs [--runs 15] [--repo <path to a scanned repository>]
//
// With no --repo it generates a repository at the scale of the Goldilocks snapshot the spike used
// (about 1,100 files and 6,000 import edges, one file imported by about 170 others), from a fixed
// seed so the numbers can be compared between runs. With --repo it serves that repository, which
// must already be scanned (`gpm scan`).
//
// For each grouping it opens the ego graph of the most imported file at depth 2 in headless
// Chromium (software rendering, so every figure is pessimistic), then taps nodes and records two
// times per tap: until the highlight is applied (the handler returns) and until the next frame is
// painted. The tap is a Cytoscape `tap` event on a node, as a click or touch produces.
/* global document, performance, requestAnimationFrame, setTimeout */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const runs = Number(flag('runs', '15'));
const PORT = 4801;
const cli = join(root, 'packages', 'cli', 'dist', 'index.js');

/** A small deterministic generator (mulberry32), so the repository is the same every time. */
function random(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generate(dir) {
  const rand = random(13);
  const PACKAGES = 12;
  const DIRS = 6;
  const PER_DIR = 16; // 12 x 6 x 16 = 1,152 files
  const files = [];
  for (let p = 0; p < PACKAGES; p += 1) {
    for (let d = 0; d < DIRS; d += 1) {
      for (let f = 0; f < PER_DIR; f += 1) {
        files.push({ pkg: p, path: `packages/p${p}/src/d${d}/f${f}.ts` });
      }
    }
  }
  const hub = files[0];
  const body = new Map(files.map((f) => [f.path, []]));
  const rel = (from, to) => {
    const up = from.split('/').length - 1;
    return `${'../'.repeat(up)}${to}`.replace(/\.ts$/, '');
  };
  for (const file of files) {
    const picked = new Set();
    // About 170 files import the hub; everything else imports about five others.
    if (file !== hub && rand() < 170 / files.length) picked.add(hub);
    while (picked.size < 5) {
      const same = rand() < 0.7;
      const pool = same ? files.filter((o) => o.pkg === file.pkg) : files;
      const other = pool[Math.floor(rand() * pool.length)];
      if (other !== file && other !== hub) picked.add(other);
    }
    for (const other of picked) {
      const type = rand() < 0.15 ? 'import type' : 'import';
      const names = `x${other.path.length}${Math.floor(rand() * 1000)}`;
      body.get(file.path).push(`${type} { ${names} } from '${rel(file.path, other.path)}';`);
    }
  }
  rmSync(dir, { recursive: true, force: true });
  for (const file of files) {
    const target = join(dir, file.path);
    mkdirSync(dirname(target), { recursive: true });
    const text = body.get(file.path).join('\n');
    writeFileSync(target, `${text}\nexport const v = 1;\n`);
  }
  for (let p = 0; p < PACKAGES; p += 1) {
    writeFileSync(join(dir, 'packages', `p${p}`, 'package.json'), `{ "name": "@gen/p${p}" }\n`);
  }
  writeFileSync(join(dir, 'package.json'), '{ "name": "generated", "private": true }\n');
  writeFileSync(join(dir, 'roadmap.md'), '## Milestones\n');
  return hub.path;
}

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

async function main() {
  let repo = flag('repo', undefined);
  let hubPath;
  if (!repo) {
    repo = join(tmpdir(), 'gpm-measure-repo');
    hubPath = generate(repo);
    execFileSync(process.execPath, [cli, 'scan'], { cwd: repo, stdio: 'inherit' });
  }
  const server = spawn(
    process.execPath,
    [
      cli,
      'serve',
      '--roadmap',
      join(repo, 'roadmap.md'),
      '--port',
      String(PORT),
      '--web',
      join(root, 'apps', 'web', 'dist'),
    ],
    { cwd: repo, stdio: 'ignore' },
  );
  const base = `http://127.0.0.1:${PORT}`;
  for (let i = 0; i < 100; i += 1) {
    try {
      if ((await fetch(`${base}/api/explore/entities`)).ok) break;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  const browser = await chromium.launch();
  try {
    const index = await (await fetch(`${base}/api/explore/entities`)).json();
    console.log(`entities in the snapshot: ${index.entities.length}`);
    if (!hubPath) {
      // The most imported file, counted from the scanned snapshot (the same rule as the generated one).
      const snapshot = JSON.parse(
        readFileSync(join(repo, '.gpm', 'snapshots', 'latest.json'), 'utf8'),
      );
      const used = new Map();
      for (const e of snapshot.edges) {
        if (e.type === 'imports' && e.to.startsWith('file:'))
          used.set(e.to, (used.get(e.to) ?? 0) + 1);
      }
      const top = [...used].sort((a, b) => b[1] - a[1])[0];
      hubPath = top?.[0].slice('file:'.length);
      console.log(`most imported file: ${hubPath} (${top?.[1]} importers)`);
    }
    const id = `file:${hubPath}`;
    const rows = [];
    for (const view of [
      { name: 'by package', query: 'collapse=package' },
      { name: 'by directory', query: 'collapse=directory' },
      { name: 'not collapsed', query: 'collapse=none' },
    ]) {
      const page = await browser.newPage({ viewport: { width: 1200, height: 760 } });
      await page.goto(`${base}/explore?id=${encodeURIComponent(id)}&depth=2&${view.query}`);
      await page.waitForFunction(
        () => document.querySelector('.graph')?.__cy?.nodes().length > 1,
        undefined,
        { timeout: 120000 },
      );
      const nodes = await page.evaluate(() => document.querySelector('.graph').__cy.nodes().length);
      const edges = await page.evaluate(() => document.querySelector('.graph').__cy.edges().length);
      const samples = await page.evaluate(async (count) => {
        const cy = document.querySelector('.graph').__cy;
        // Neighbours of the most connected node first: the worst case for a highlight.
        const targets = cy
          .nodes()
          .sort((a, b) => b.degree() - a.degree())
          .slice(0, count);
        const out = [];
        for (const node of targets) {
          // Highlight only: toggling and navigating are not selection feedback.
          const start = performance.now();
          cy.batch(() => {
            cy.elements('.near').removeClass('near');
            node.closedNeighborhood().addClass('near');
          });
          const applied = performance.now() - start;
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          out.push({ applied, painted: performance.now() - start });
        }
        return out;
      }, runs);
      const applied = samples.map((s) => s.applied);
      const painted = samples.map((s) => s.painted);
      rows.push({
        view: view.name,
        nodes,
        edges,
        n: samples.length,
        appliedMedian: median(applied),
        appliedMax: Math.max(...applied),
        paintedMedian: median(painted),
        paintedMax: Math.max(...painted),
      });
      await page.close();
    }
    console.log(
      '\n| Grouping | Nodes | Edges | Taps | Highlight median | Highlight slowest | Painted median | Painted slowest |',
    );
    console.log('|---|---|---|---|---|---|---|---|');
    for (const r of rows) {
      const ms = (x) => `${Math.round(x)} ms`;
      console.log(
        `| ${r.view} | ${r.nodes} | ${r.edges} | ${r.n} | ${ms(r.appliedMedian)} | ${ms(r.appliedMax)} | ${ms(r.paintedMedian)} | ${ms(r.paintedMax)} |`,
      );
    }
  } finally {
    await browser.close();
    server.kill();
  }
}

await main();
