import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { compareToBaseline, createBaseline, isEmptyDiff, type Comparison } from '@gpm/analysis';
import type { Finding, Snapshot } from '@gpm/model';
import { computeDiff, loadBase, showDependency, type Base, type DiffResult } from './diff.js';
import type { Io } from './io.js';
import {
  KNIP_OPTION,
  OUT_OPTION,
  analyzeRepository,
  loadLatest,
  readKnipFindings,
} from './scan.js';

const USAGE = 'Usage: gpm pr-comment [path] [--base-snapshot <file>] [--knip file] [--out dir]\n';
const FINDING_LIMIT = 10;
const FILE_LIMIT = 20;

/** Findings of the head against what the base accepted. A base snapshot is analysed with the same config. */
function compareFindings(
  root: string,
  base: Base,
  head: Snapshot,
  extra: readonly Finding[],
): Comparison | { error: string } {
  const headAnalysis = analyzeRepository(root, head, extra);
  if ('error' in headAnalysis) return headAnalysis;
  if (base.kind === 'baseline') {
    return compareToBaseline(headAnalysis.findings, head, base.baseline);
  }
  const baseAnalysis = analyzeRepository(root, base.snapshot);
  if ('error' in baseAnalysis) return baseAnalysis;
  return compareToBaseline(
    headAnalysis.findings,
    head,
    createBaseline(baseAnalysis.findings, base.snapshot),
  );
}

/** Text that is safe inside a markdown line: one line, no formatting characters. */
const md = (text: string) => text.replace(/\s+/g, ' ').replace(/[\\`*_[\]<>|#&]/g, (c) => `\\${c}`);
const code = (text: string) => `\`${text.replace(/`/g, "'")}\``;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function list(items: string[], limit: number): string[] {
  const shown = items.slice(0, limit);
  if (items.length > limit) shown.push(`- and ${items.length - limit} more`);
  return shown;
}

/** The markdown impact summary. Pure: the same inputs give the same text. */
export function renderPrComment(diff: DiffResult, comparison: Comparison): string {
  const { detail, dependencies } = diff;
  const depsChanged = dependencies.added.length + dependencies.removed.length > 0;
  const findingsChanged = comparison.new.length + comparison.resolved.length > 0;
  const filesChanged = detail ? !isEmptyDiff(detail) : false;

  if (!findingsChanged && !depsChanged && !filesChanged) {
    return detail
      ? 'gpm: no changes to files, imports, package dependencies or findings.\n'
      : 'gpm: no new or resolved findings and no package dependency changes since the baseline.\n';
  }

  const out: string[] = ['## gpm impact summary', ''];
  const headline = [
    `**${plural(comparison.new.length, 'new finding')}**`,
    `${comparison.resolved.length} resolved`,
  ];
  if (detail) {
    const changed =
      detail.files.added.length + detail.files.removed.length + detail.files.changed.length;
    headline.push(plural(changed, 'file') + ' changed');
    headline.push(`${detail.affectedFiles.length} other files depend on them`);
  }
  out.push(headline.join(' · '), '');

  if (comparison.new.length > 0) {
    out.push('### New findings', '');
    out.push(
      ...list(
        comparison.new.map((f) => {
          const where = f.evidence[0];
          const at = where ? ` at ${code(`${where.file}:${where.startLine}`)}` : '';
          return `- **${f.severity}** ${code(f.ruleId)}: ${md(f.title)}${at}`;
        }),
        FINDING_LIMIT,
      ),
      '',
    );
  }
  if (comparison.resolved.length > 0) {
    out.push('### Resolved findings', '');
    out.push(
      ...list(
        comparison.resolved.map((f) => `- ${code(f.ruleId)}: ${md(f.title)}`),
        FINDING_LIMIT,
      ),
      '',
    );
  }
  if (depsChanged) {
    out.push('### Package dependencies', '');
    for (const d of dependencies.added) out.push(`- added ${code(showDependency(d))}`);
    for (const d of dependencies.removed) out.push(`- removed ${code(showDependency(d))}`);
    out.push('');
  }
  if (detail && filesChanged) {
    const { files } = detail;
    out.push('### Files', '');
    out.push(
      `${files.added.length} added, ${files.removed.length} removed, ${files.changed.length} modified; ` +
        `${plural(detail.imports.added.length, 'import')} added, ${detail.imports.removed.length} removed.`,
      '',
    );
    const listed = [
      ...files.added.map((p) => `- added ${code(p)}`),
      ...files.removed.map((p) => `- removed ${code(p)}`),
      ...files.changed.map((p) => `- modified ${code(p)}`),
    ];
    if (listed.length > 0) out.push(...list(listed, FILE_LIMIT), '');
    if (detail.affectedFiles.length > 0) {
      out.push(
        `Files that depend on an added or modified file (${detail.affectedFiles.length}):`,
        '',
        ...list(
          detail.affectedFiles.map((p) => `- ${code(p)}`),
          FILE_LIMIT,
        ),
        '',
      );
    }
  }
  if (!detail) {
    out.push(
      '_File-level impact is not available: the base is the baseline file. Pass a base snapshot for it._',
      '',
    );
  }
  return `${out.join('\n').trimEnd()}\n`;
}

/** `gpm pr-comment`: print the markdown impact summary to stdout. It never posts anything. */
export function prCommentCommand(args: string[], io: Io): number {
  let positionals: string[];
  let values;
  try {
    ({ positionals, values } = parseArgs({
      args,
      allowPositionals: true,
      options: { 'base-snapshot': { type: 'string' }, ...OUT_OPTION, ...KNIP_OPTION },
    }));
  } catch (error) {
    io.err(`${error instanceof Error ? error.message : 'Bad arguments'}\n${USAGE}`);
    return 2;
  }
  if (positionals.length > 1) {
    io.err(USAGE);
    return 2;
  }
  const root = resolve(io.cwd(), positionals[0] ?? '.');
  const head = loadLatest(resolve(io.cwd(), values.out ?? root));
  if ('error' in head) {
    io.err(`${head.error}\n`);
    return 2;
  }
  const snapshotPath = values['base-snapshot'];
  const base = loadBase(
    root,
    snapshotPath === undefined ? undefined : resolve(io.cwd(), snapshotPath),
  );
  if ('error' in base) {
    io.err(`${base.error}\n`);
    return 2;
  }
  if (values.knip !== undefined && base.kind === 'snapshot') {
    io.err(
      '--knip applies to the baseline comparison; a base snapshot has no knip result to compare with.\n',
    );
    return 2;
  }
  const knip = readKnipFindings(
    values.knip === undefined ? undefined : resolve(io.cwd(), values.knip),
    head.snapshot,
  );
  if ('error' in knip) {
    io.err(`${knip.error}\n`);
    return 2;
  }
  const comparison = compareFindings(root, base, head.snapshot, knip.findings);
  if ('error' in comparison) {
    io.err(`${comparison.error}\n`);
    return 2;
  }
  io.out(renderPrComment(computeDiff(base, head.snapshot), comparison));
  return 0;
}
