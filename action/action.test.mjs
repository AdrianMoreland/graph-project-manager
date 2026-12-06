// Run with: node --test action/action.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MARKER, commentBody, upsertComment } from './post-comment.mjs';

/** A fake GitHub issues API holding one pull request's comments. */
function fakeApi(initial = []) {
  const comments = [...initial];
  const calls = [];
  const fetchImpl = async (url, init) => {
    const method = init.method;
    calls.push(`${method} ${new URL(url).pathname}`);
    const ok = (data) => ({ ok: true, status: 200, json: async () => data });
    if (method === 'GET') return ok(comments);
    if (method === 'POST') {
      const created = { id: 100 + comments.length, body: JSON.parse(init.body).body };
      comments.push(created);
      return ok(created);
    }
    const target = comments.find((c) => url.endsWith(`/${c.id}`));
    target.body = JSON.parse(init.body).body;
    return ok(target);
  };
  return { comments, calls, fetchImpl };
}

const args = (api, markdown) => ({
  apiUrl: 'https://api.test',
  repository: 'o/r',
  number: 7,
  token: 't',
  markdown,
  fetchImpl: api.fetchImpl,
});

describe('upsertComment', () => {
  it('creates the comment once, with the marker first', async () => {
    const api = fakeApi([{ id: 1, body: 'someone else' }]);
    assert.equal(await upsertComment(args(api, 'first')), 'created');
    assert.equal(api.comments.length, 2);
    assert.ok(api.comments[1].body.startsWith(`${MARKER}\n`));
  });

  it('edits the same comment on a later push instead of adding another', async () => {
    const api = fakeApi();
    await upsertComment(args(api, 'first'));
    assert.equal(await upsertComment(args(api, 'second')), 'updated');
    assert.equal(api.comments.length, 1);
    assert.ok(api.comments[0].body.endsWith('second'));
  });

  it('does nothing when the text is the same', async () => {
    const api = fakeApi();
    await upsertComment(args(api, 'same'));
    assert.equal(await upsertComment(args(api, 'same')), 'unchanged');
    assert.equal(api.calls.filter((c) => !c.startsWith('GET')).length, 1);
  });

  it('reports an API refusal with its status', async () => {
    const refuse = async () => ({ ok: false, status: 403, json: async () => ({}) });
    await assert.rejects(
      upsertComment({ ...args(fakeApi(), 'x'), fetchImpl: refuse }),
      (error) => error.status === 403,
    );
  });

  it('cuts a body that is too long for GitHub', () => {
    const body = commentBody('x'.repeat(70000));
    assert.ok(body.length < 65536);
    assert.ok(body.includes('the comment was too long'));
  });
});

describe('run.mjs', () => {
  const dirs = [];
  after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

  const run = (setup, extraEnv = {}) => {
    const dir = mkdtempSync(join(tmpdir(), 'gpm-action-'));
    dirs.push(dir);
    const repo = join(dir, 'repo');
    cpSync(
      fileURLToPath(new URL('../packages/extractor-ts/fixtures/layered', import.meta.url)),
      repo,
      { recursive: true, filter: (src) => !src.includes('.gpm') },
    );
    setup?.(repo);
    const result = spawnSync(
      process.execPath,
      [fileURLToPath(new URL('./run.mjs', import.meta.url))],
      {
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH,
          SystemRoot: process.env.SystemRoot,
          GPM_PATH: repo,
          GPM_OUT: join(dir, 'out'),
          GITHUB_OUTPUT: join(dir, 'github-output'),
          GITHUB_STEP_SUMMARY: join(dir, 'summary'),
          ...extraEnv,
        },
      },
    );
    return { dir, repo, result };
  };

  it('without a baseline: fails the gate on new findings and says the comparison could not be made', () => {
    const { dir, result } = run((repo) => {
      writeFileSync(join(repo, 'packages/app/src/index.ts'), "import './x';\n");
      writeFileSync(join(repo, 'packages/app/src/x.ts'), "import './index';\n");
    });
    assert.equal(result.status, 1);
    const markdown = readFileSync(join(dir, 'out', 'comment.md'), 'utf8');
    assert.match(markdown, /could not compare with the baseline/);
  });

  it('writes SARIF and names it as an output only when sarif-upload is on', () => {
    const on = run(undefined, { GPM_SARIF: 'true' });
    const outputs = readFileSync(join(on.dir, 'github-output'), 'utf8');
    const file = join(on.dir, 'out', 'gpm.sarif');
    assert.ok(outputs.includes(`sarif=${file}`));
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).version, '2.1.0');

    const off = run();
    assert.ok(!readFileSync(join(off.dir, 'github-output'), 'utf8').includes('sarif='));
    assert.ok(!existsSync(join(off.dir, 'out', 'gpm.sarif')));
  });

  it('passes on a clean repository, writes the report path and a one-line comment', () => {
    const { dir, repo, result } = run();
    // Give it a baseline: accept the clean state.
    const accept = spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL('../packages/cli/dist/index.js', import.meta.url)),
        'baseline',
        'update',
        repo,
      ],
      { encoding: 'utf8' },
    );
    assert.equal(accept.status, 0);
    const second = spawnSync(
      process.execPath,
      [fileURLToPath(new URL('./run.mjs', import.meta.url))],
      {
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH,
          SystemRoot: process.env.SystemRoot,
          GPM_PATH: repo,
          GPM_OUT: join(dir, 'out2'),
          GITHUB_OUTPUT: join(dir, 'go2'),
        },
      },
    );
    assert.equal(second.status, 0, second.stderr);
    assert.match(
      readFileSync(join(dir, 'out2', 'comment.md'), 'utf8'),
      /no new or resolved findings/,
    );
    assert.match(readFileSync(join(dir, 'go2'), 'utf8'), /exit-code=0/);
    assert.equal(result.status, 0);
  });
});

describe('run.mjs with a cached base snapshot', () => {
  const dirs = [];
  after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
  const cli = fileURLToPath(new URL('../packages/cli/dist/index.js', import.meta.url));
  const runJs = fileURLToPath(new URL('./run.mjs', import.meta.url));
  const go = (repo, out, extra) =>
    spawnSync(process.execPath, [runJs], {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        GPM_PATH: repo,
        GPM_OUT: out,
        ...extra,
      },
    });

  it('saves the snapshot on main, and a later run diffs against it; a missing file falls back to the baseline', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gpm-action-cache-'));
    dirs.push(dir);
    const repo = join(dir, 'repo');
    cpSync(
      fileURLToPath(new URL('../packages/extractor-ts/fixtures/layered', import.meta.url)),
      repo,
      { recursive: true, filter: (src) => !src.includes('.gpm') },
    );
    assert.equal(spawnSync(process.execPath, [cli, 'baseline', 'update', repo]).status, 0);
    const saved = join(dir, 'cache', 'latest.json');

    const main = go(repo, join(dir, 'out-main'), { GPM_SAVE_SNAPSHOT: saved });
    assert.equal(main.status, 0, main.stderr);
    assert.ok(existsSync(saved));

    const pr = go(repo, join(dir, 'out-pr'), { GPM_BASE_SNAPSHOT: saved });
    assert.equal(pr.status, 0, pr.stderr);
    assert.match(pr.stdout, /cached main-branch snapshot/);

    const miss = go(repo, join(dir, 'out-miss'), {
      GPM_BASE_SNAPSHOT: join(dir, 'cache', 'absent.json'),
    });
    assert.equal(miss.status, 0, miss.stderr);
    assert.doesNotMatch(miss.stdout, /cached main-branch snapshot/);
    assert.match(readFileSync(join(dir, 'out-miss', 'comment.md'), 'utf8'), /no new or resolved/);
  });
});
