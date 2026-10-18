# 0001 Local-first execution with file-backed snapshots

status: accepted · 2026-10-18

## Context
The tool starts as a personal developer tool. Source code is confidential, analysis must work offline, and the expected query patterns are traversals (cycles, closures, matrix views) over thousands of nodes per snapshot, plus snapshot diffs.

## Decision
Run as a local CLI plus a local, loopback-only web server. Persist analysis as versioned JSON snapshots in an untracked `.gpm/` directory; keep only `gpm.baseline.json` and `roadmap.md` under version control. Load a snapshot into in-memory graph structures for queries. No database and no hosted backend in the MVP.

## Consequences
- Setup is `pnpm install`; nothing to run besides the CLI.
- Snapshot format is a public contract, so it carries a schema version and is validated by Zod.
- Querying across many historical snapshots will be slow; revisit (SQLite is the first candidate, graph databases are not warranted for traversals of this size) when history features (M8) or retained-snapshot counts demand it.
- A hosted or multi-user mode needs a new decision; the portable format keeps it possible.
