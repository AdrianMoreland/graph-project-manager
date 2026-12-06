# 0003 `roadmap.md` is the single source of progress; verification is separate evidence

status: accepted · 2026-10-18

## Context
The product must manage its own development. State kept in several places (markdown, a database, an app store) drifts. A ticked checkbox or a merged commit does not prove a feature works.

## Decision
- `roadmap.md`, in a strict line-based format ([roadmap-integration](../architecture/roadmap-integration.md)), is the only copy of plan and declared progress. The product parses it directly; milestone status and "current/next" are derived.
- The viewer is read-only in the MVP. Any later write-back must edit the single targeted line through the same parser and lint the result.
- Verified progress is evidence, not state: tasks list `verify:` checks; `gpm verify` runs them from the terminal and stores results in untracked `.gpm/verification.json` with the git HEAD and a working-tree fingerprint. The UI shows Declared only, Verified, Failed, Stale.
- Heuristic linking of tasks to tests or commits is not used as verification.

## Consequences
- Writing good `accept:` and `verify:` lines is part of every task.
- Running `verify:` commands executes text from the repo; only the terminal command does so, the server never.
- Verification results are local, so a fresh clone starts as Declared only until `gpm verify` runs.
- The freshness rule (HEAD plus working-tree fingerprint) was finalised in M12.1 (formerly M2.4) with one fixture per state: a result is fresh only when both equal the current values; Failed outranks freshness; a result for an edited or removed `verify:` line is ignored ([roadmap-integration](../architecture/roadmap-integration.md), "Task state shown in the UI").
