# 0005 Static report first, interactive app later

status: accepted · 2026-10-18 · refines [0001](0001-local-first-file-snapshots.md)

## Context
The first analysis milestone planned an interactive explorer (search, ego graph, selection held in the URL) on top of a local server. That is a lot of application before anyone knows which views are actually useful. A project using the tool wants an up-to-date picture of its structure after each commit, not another app to run.

## Decision
The first analysis deliverable is `gpm report`: one self-contained HTML file with inline CSS and SVG, generated from the latest snapshot and regenerated automatically by a post-commit hook (`gpm hook install`). It is readable from disk with no server and no JavaScript. Its diagrams (ranked package dependency graph, package matrix, per-cycle diagrams) follow the editorial diagram conventions: ranked layers, orthogonal connectors, one accent for the cycle, a node budget with collapsing. The interactive explorer (milestone M13) is deferred until the report has been used and its gaps are known. The roadmap viewer (`gpm serve`) stays as built and is not extended for now.

## Consequences
- The report embeds short source excerpts (a few lines per evidence item) read at scan time, because a static file cannot read the repository later. It is written to the untracked `.gpm/report/` by default; committing it or publishing it is the user's choice and should consider that it contains source lines.
- A static page cannot filter or navigate across views; large graphs must be collapsed by package or directory, and detail is reached through anchors and collapsible sections.
- The graph library decision (OD3) moves to M13: the report draws its own SVG and needs no graph library.
- Interactive features move from M4 to M13; the roadmap viewer is unaffected.
