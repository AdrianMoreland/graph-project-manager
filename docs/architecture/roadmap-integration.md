# Roadmap integration

`roadmap.md` is the single source of truth for planning and progress ([ADR 0003](../adr/0003-roadmap-single-source-and-verification.md)). The product reads it, renders it, lints it and verifies it; in the MVP it never writes to it.

## Parsed sections

The parser reads only these two sections; everything else in the file is prose and ignored.

### `## Milestones`

```
### M<n>: Title
key: value                       (single-line fields, until the first task)
...
- [ ] **M<n>.<k>** Task title · P0 · S
  - depends: M1.2, OD3
  - accept: observable, testable statement
  - verify: cmd `command`            (zero or more verify lines)
  - verify: file path/to/file
  - docs: docs/architecture/overview.md
  - status: in-progress | blocked    (optional)
  - blocked: reason                  (required when status is blocked)
```

**Milestone fields:** `size` (S/M/L), `delivers`, `problem`, `observable`, `run`, `exit`, `limits`, `risks`, `stage` (optional: first executable version · first usable deliverable · self-hosting milestone · MVP), `detail` (`full` or `outline`).

**Task line:** checkbox `[ ]` or `[x]` is the **declared** state. In-progress and blocked are expressed with the `status:` key so the file renders correctly in any markdown viewer. Priority `P0..P3` and size `S/M/L` follow the title after `·` separators.

**IDs:** milestones `M<number>`, tasks `M<number>.<number>`, open decisions `OD<number>`. IDs are permanent: never renumber, never reuse. New work gets the next free number; retired work stays as a struck line with `status: dropped` rather than disappearing.

### `## Open decisions`

```
- [ ] **OD1** Title
  - blocks: M0.4, M6.4
```
A checked decision is resolved; its outcome is recorded in an ADR or the decisions log, and the line links to it with `docs:`.

## Derived state (never written)

| Item | Derived from |
|---|---|
| Milestone status | its tasks: not started, in progress, done (all tasks `[x]`) |
| Current milestone | first milestone (document order) with an unfinished task |
| Next actionable tasks | in the current milestone: not done, not dropped, not blocked, all `depends` done, no open decision holding it (via its `depends` or a decision's `blocks`), ordered by priority then document order (no priority sorts last) |
| Blockers | tasks with `status: blocked`, tasks held by an unresolved open decision (through `depends:` or the decision's `blocks:`); an explicit `status: blocked` takes precedence |
| Verification state | verification results (below) |

## Verification

`verify:` kinds:
- `cmd` + backticked command: passes when the exit code is 0 (timeout default 120 s).
- `file` + path (backticks around the path are optional): passes when the path exists.
- `finding-absent <ruleId>` and `check` (M6): pass when analysis shows no finding for the rule / `gpm check` exits 0.

`gpm verify [ids|--done|--all]` runs the checks (`--done`: ticked tasks only, what CI runs; `--all`: every task) and writes `.gpm/verification.json` (`{ schemaVersion: 1, results }`, latest result per task and check, sorted). Each result: `{ taskId, check, status, exitCode, timedOut, durationMs, outputTail, head, treeFingerprint, at }` with `status` one of `passed`, `failed` or `skipped`. `skipped` means the check kind cannot run yet (`finding-absent`, `check` before M6) and never counts as passed. `outputTail` keeps the last 4,000 characters; a `cmd` check that exceeds its timeout (default 120 s) is killed together with its child processes and recorded as failed with `timedOut: true`. Within one run an identical check (same kind and command or path) runs once and its outcome is recorded for every task that lists it.

When results exist, `gpm roadmap lint` and the viewer's lint also warn about ticked tasks whose state is Failed (`done-verify-failed`) or Stale (`done-verify-stale`).

**Task state shown in the UI**

| State | Rule |
|---|---|
| Declared only | no `verify:` lines, or at least one check has never run or was skipped in its latest run |
| Failed | the latest result of any check failed, however old (an old failure is not hidden by freshness) |
| Stale | every check passed, but at least one result's `head` or `treeFingerprint` differs from the current one (ticked or not) |
| Verified | ticked, every check passed, and every result's `head` and `treeFingerprint` equal the current ones |
| Verify-ready | as Verified but not ticked: a suggestion, never an automatic change |

The rules apply in that order. Only results whose check still appears in the task's `verify:` lines count; a result for an edited or removed line is ignored, so editing a check sends the task back to Declared only until it runs again. `deriveTaskState` in `@gpm/roadmap` implements this, with one test fixture per state.

`treeFingerprint` = SHA-256 over the HEAD sha, `git diff HEAD --binary`, and the path and content hash of every untracked, non-ignored file. The `.gpm/` directory is excluded so writing results never changes it. Outside a git repository `head` is `unknown`. The rule was settled in M12.1 (formerly M2.4): fresh means both values are equal to the current ones. A merged commit or a ticked box never counts as verification.

**Security.** Only `gpm verify`, run from a terminal, executes commands. `gpm serve` has no endpoint that executes anything. Treat `roadmap.md` like the scripts section of a package.json.

## Lint rules (`gpm roadmap lint`)

Errors: duplicate IDs · unknown or cyclic `depends` · task without `accept` in a `detail: full` milestone · `status: blocked` without `blocked:` · malformed `verify:` · `docs:` path that does not exist · decision `blocks` unknown task. Warnings: done task without `verify:` · done task with a failed or stale verification · task `depends` on an unresolved decision but not marked blocked.

## UI behaviour

- Overview: milestone progress, current milestone, next actionable, blockers, open decisions, verification summary.
- Task detail: fields, acceptance, checks with last result, dependencies and dependents, rendered linked docs; later (M4.6) links to graph entities, (M11) files and tests.
- Dependency view: small DAG of tasks.
- Parse issues are shown inline; the page renders whatever parsed.
- Works with no `.gpm/` directory, no snapshot and no network.

## After the MVP

M11 adds `files:`/`tests:` keys with link-rot lint, and decides whether the UI may write status back. Write-back must go through the same parser, lint the result before saving, and edit only the targeted line, so the file stays the only copy of state.
