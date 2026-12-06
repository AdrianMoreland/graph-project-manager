// Entry point of the composite action: gate, summarise, report, comment. Configuration comes from
// environment variables set by action.yml. Exit code: the gate's (0 pass, 1 new findings, 2 no verdict).
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { upsertComment } from './post-comment.mjs';

const env = process.env;
const cli = fileURLToPath(new URL('../packages/cli/dist/index.js', import.meta.url));
const target = resolve(env.GPM_PATH || '.');
const out = resolve(env.GPM_OUT || join(env.RUNNER_TEMP || tmpdir(), 'gpm'));
const failOn = env.GPM_FAIL_ON || 'error';
const knip = env.GPM_KNIP ? ['--knip', resolve(env.GPM_KNIP)] : [];
// Opt-in: the gate also writes SARIF for the code-scanning upload step.
const sarifFile = env.GPM_SARIF === 'true' ? join(out, 'gpm.sarif') : '';
const sarif = sarifFile ? ['--sarif', sarifFile] : [];
// A main-branch snapshot restored from the CI cache gives a file-level diff. Missing, or combined with
// knip (which compares with the baseline only): the committed baseline is the base.
const baseFile = env.GPM_BASE_SNAPSHOT ? resolve(env.GPM_BASE_SNAPSHOT) : '';
const base =
  baseFile && existsSync(baseFile) && knip.length === 0 ? ['--base-snapshot', baseFile] : [];
mkdirSync(out, { recursive: true });

function gpm(args, { quiet = false } = {}) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  if (!quiet) {
    process.stdout.write(result.stdout ?? '');
    process.stderr.write(result.stderr ?? '');
  }
  return { code: result.status ?? 2, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

// 1. The gate. It scans, so the snapshot the next steps read is written here.
const check = gpm(['check', target, '--out', out, '--fail-on', failOn, ...knip, ...sarif]);

// 2. The report is useful even when the gate fails.
const report = gpm(['report', target, '--out', out, ...knip]);
if (report.code !== 0) console.log('::warning::gpm could not write the report.');

// 3. The summary.
let markdown;
if (check.code === 2) {
  markdown = `**gpm could not give a verdict.**\n\n${check.stderr.trim() || check.stdout.trim()}\n`;
} else {
  let summary = gpm(['pr-comment', target, '--out', out, ...knip, ...base], { quiet: true });
  if (base.length > 0 && summary.code !== 0) {
    console.log(
      '::warning::gpm could not use the cached main snapshot; compared with the baseline.',
    );
    summary = gpm(['pr-comment', target, '--out', out, ...knip], { quiet: true });
  } else if (base.length > 0) {
    console.log('gpm compared with the cached main-branch snapshot.');
  }
  markdown =
    summary.code === 0
      ? summary.stdout
      : `**gpm could not compare with the baseline.**\n\n${summary.stderr.trim()}\n`;
}
writeFileSync(join(out, 'comment.md'), markdown);
if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
if (env.GITHUB_OUTPUT) {
  appendFileSync(env.GITHUB_OUTPUT, `report=${join(out, '.gpm', 'report', 'index.html')}\n`);
  appendFileSync(env.GITHUB_OUTPUT, `exit-code=${check.code}\n`);
  if (sarifFile && existsSync(sarifFile)) appendFileSync(env.GITHUB_OUTPUT, `sarif=${sarifFile}\n`);
}

// 4. Keep this run's snapshot for the cache, so pull requests can diff against it.
const latest = join(out, '.gpm', 'snapshots', 'latest.json');
if (env.GPM_SAVE_SNAPSHOT && existsSync(latest)) {
  mkdirSync(dirname(resolve(env.GPM_SAVE_SNAPSHOT)), { recursive: true });
  copyFileSync(latest, resolve(env.GPM_SAVE_SNAPSHOT));
}

// 5. The pull request comment, only on pull requests and only when asked for.
if (
  env.GPM_COMMENT !== 'false' &&
  env.GITHUB_EVENT_NAME?.startsWith('pull_request') &&
  env.GITHUB_EVENT_PATH
) {
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  const number = event.pull_request?.number ?? event.number;
  if (number && env.GITHUB_TOKEN && env.GITHUB_REPOSITORY) {
    try {
      const done = await upsertComment({
        apiUrl: env.GITHUB_API_URL || 'https://api.github.com',
        repository: env.GITHUB_REPOSITORY,
        number,
        token: env.GITHUB_TOKEN,
        markdown,
      });
      console.log(`gpm comment ${done} on pull request #${number}`);
    } catch (error) {
      // Pull requests from forks get a read-only token; the job summary above still has the text.
      console.log(
        `::warning::gpm could not post the comment (${error.message}). The summary is in the job summary.`,
      );
    }
  }
}

process.exit(check.code);
