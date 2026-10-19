import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { analyzeSnapshot } from '@gpm/analysis';
import type { Snapshot } from '@gpm/model';
import { excerptKey, makeExcerpt, renderReport, type Excerpt } from '@gpm/report';
import type { Io } from './io.js';
import { compareRepository } from './baseline.js';
import {
  KNIP_OPTION,
  OUT_OPTION,
  loadLatest,
  mergeFindings,
  readConfig,
  readKnipFindings,
  summarise,
} from './scan.js';
import { getVersion } from './version.js';

export const REPORT_PATH = '.gpm/report/index.html';

/** Reads the source lines each finding points at, from the working tree, and flags files that changed since the scan. */
function collectExcerpts(
  root: string,
  snapshot: Snapshot,
  evidence: { file: string; startLine: number }[],
) {
  const hashes = new Map(
    snapshot.entities.flatMap((e) => (e.type === 'file' ? [[e.path, e.hash] as const] : [])),
  );
  const excerpts = new Map<string, Excerpt>();
  for (const { file, startLine } of evidence) {
    const key = excerptKey(file, startLine);
    if (excerpts.has(key)) continue;
    let content: string | undefined;
    try {
      content = readFileSync(join(root, file), 'utf8');
    } catch {
      content = undefined;
    }
    const changed =
      content !== undefined &&
      createHash('sha1').update(content).digest('hex') !== hashes.get(file);
    excerpts.set(key, makeExcerpt(file, content, startLine, changed));
  }
  return excerpts;
}

/** `gpm report [path]`: render the latest snapshot into `.gpm/report/index.html`. Exit 0, or 2 without a usable snapshot. */
export function reportCommand(args: string[], io: Io): number {
  let positionals: string[];
  let values;
  try {
    ({ positionals, values } = parseArgs({
      args,
      allowPositionals: true,
      options: { ...OUT_OPTION, ...KNIP_OPTION },
    }));
  } catch (error) {
    io.err(
      `${error instanceof Error ? error.message : 'Bad arguments'}\nUsage: gpm report [path] [--out dir]\n`,
    );
    return 2;
  }
  const root = resolve(io.cwd(), positionals[0] ?? '.');
  const out = resolve(io.cwd(), values.out ?? root);
  const loaded = loadLatest(out);
  if ('error' in loaded) {
    io.err(`${loaded.error}\n`);
    return 2;
  }
  const config = readConfig(root);
  if (!config.ok) {
    io.err(`${config.reason}\n`);
    return 2;
  }
  const knip = readKnipFindings(
    values.knip === undefined ? undefined : resolve(io.cwd(), values.knip),
    loaded.snapshot,
  );
  if ('error' in knip) {
    io.err(`${knip.error}\n`);
    return 2;
  }
  const analysis = analyzeSnapshot(loaded.snapshot, config.boundaries);
  const { violationsPerRule } = analysis;
  const findings = mergeFindings(analysis.findings, knip.findings);
  const compared = compareRepository(root, loaded.snapshot, knip.findings);
  if ('error' in compared) {
    io.err(`${compared.error}
`);
    return 2;
  }
  const html = renderReport({
    snapshot: loaded.snapshot,
    findings,
    baseline: { present: compared.hasBaseline, comparison: compared.comparison },
    ...(config.boundaries ? { rules: { boundaries: config.boundaries, violationsPerRule } } : {}),
    excerpts: collectExcerpts(
      root,
      loaded.snapshot,
      findings.flatMap((f) => f.evidence),
    ),
    generatedAt: new Date().toISOString(),
    toolVersion: getVersion(),
  });

  const target = join(out, REPORT_PATH);
  mkdirSync(join(out, '.gpm', 'report'), { recursive: true });
  const temp = `${target}.${process.pid}.tmp`;
  writeFileSync(temp, html);
  renameSync(temp, target);

  const shown = relative(io.cwd(), target).split('\\').join('/') || REPORT_PATH;
  io.out(`Report: ${shown} (${summarise(findings)})\n`);
  return 0;
}
