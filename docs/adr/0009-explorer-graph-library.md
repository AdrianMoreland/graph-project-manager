# 0009 Cytoscape.js for the explorer, with positions computed by gpm

status: accepted · 2026-12-06 · resolves OD3 and OD2; serves M13; refines [0005](0005-static-report-first.md)

## Context

The interactive explorer (M13) draws dependency graphs in the web app: an ego graph around one entity, and larger graphs collapsed by package or directory. Two libraries were candidates: Cytoscape.js, already used for the roadmap task graph, and Sigma.js (WebGL, with graphology). The roadmap asked for a spike on a large snapshot before choosing.

What the static report cannot do (gap review, 2026-12-06): it covers findings, baseline, rules, the package graph and matrix, framework sections and coverage, all at package level. It has no file-level graph, no search over about 2,000 entities, no blast radius per file (only `gpm mcp` and `gpm diff` give that today), no filtering, and no link from a finding to the graph and its source. These gaps are the M13 tasks.

Spike, 2026-12-06, on the Goldilocks snapshot (2,024 entities, 5,879 edges between them; 1,116 files scanned in 4.1 s), headless Chromium with software rendering, 1200 × 760 canvas:

| Setup                                   | Full graph, first draw | Ego graph, depth 2 around the busiest file (885 nodes, 4,128 edges) | Highlight a node and its neighbours |
| --------------------------------------- | ---------------------- | ------------------------------------------------------------------- | ----------------------------------- |
| Cytoscape, built-in `cose` force layout | 36.6 s                 | 13.9 s                                                              | 130 to 245 ms                       |
| Cytoscape, positions given (`preset`)   | 0.6 s                  | 0.5 s                                                               | 125 to 165 ms                       |
| Sigma, ForceAtlas2 (100 iterations)     | 1.5 s                  | 0.9 s                                                               | 170 to 180 ms                       |

Drawing is not the bottleneck at this size; the layout is. With positions supplied, Cytoscape draws faster than Sigma with its layout. Software rendering makes every highlight time pessimistic; a real GPU is faster for both.

## Decision

- **Library.** The explorer uses Cytoscape.js. Sigma.js is the fallback, only if a view still shows more than 5,000 nodes after collapsing.
- **Layout is computed by gpm, not by the library.** Views pass positions to Cytoscape's `preset` layout. The ego graph uses ranked layers (dependents on one side, the focus in the middle, dependencies on the other), the same convention as the report's diagrams. Positions are a pure function of the snapshot and the view's inputs, so the same selection always draws the same picture. Cytoscape's force layouts are not used for graphs above 300 nodes.
- **Drawing rules found while building M13.2.** Connectors are orthogonal (`taxi`), as in the report; Cytoscape 3.34 hides the source nodes when `bezier` edges meet label-sized nodes. A layer with more than 24 nodes wraps into side-by-side sub-columns, so a busy file (about 170 direct users in Goldilocks) draws wide rather than thousands of pixels tall.
- **Collapse with compound nodes.** Collapsing by package or directory (M13.5) uses Cytoscape compound nodes, which Sigma does not have.
- **Performance targets (OD2).** Scan of Finally within 30 s cold on the owner's machine; within 100 ms response to a selection on graphs up to 5,000 nodes after collapsing; roadmap page within 1 s.

## Consequences

- One graph library in the web app, for both the task graph and the code graph.
- The layout code is testable without a browser and is shared by every explorer view.
- The 100 ms selection target is not yet met in headless software rendering (up to 165 ms with the full graph); views default to the ego graph and collapsed graphs, and M13.5 measures the target (see below).

## Dense graphs and the selection time (M13.5, 2026-12-08)

Grouping, expanding and filtering are done by gpm, so the browser still runs no layout:

- **Grouping.** `group=package` or `group=directory` folds the ego graph into one dashed node per group and layer (count in brackets); `none` never folds; with no choice a graph folds by package above 300 entities, as before. Selecting a folded group expands it into a compound node (a box) around its members, and selecting the box folds it again. The expanded groups, the grouping and the hidden edge kinds are URL search params (`collapse`, `open`, `skip`), next to M13.4's depth, direction and blast radius.
- **Edge kinds.** Static, dynamic, re-export, type-only and framework (module, model and access) edges can each be hidden. Hidden kinds are dropped before the graph is walked, so entities reachable only through them leave the graph. The blast radius follows every import whatever the filter says, and the page says so.
- **Deterministic layout.** Positions are a pure function of the snapshot and the view (grouping, expanded groups, hidden kinds, depth, direction). Tests check that the same view gives the same nodes whatever the order of the expanded groups, and the e2e suite checks that a reload draws the same positions.
- **Selection.** Tapping a node highlights it and its neighbourhood in one Cytoscape batch before the page moves on.

Measurement, `node e2e/measure-selection.mjs` (headless Chromium, software rendering, 1200 x 760 canvas, depth 2 around the most imported file, taps on the most connected nodes). The Goldilocks snapshot is not in this repository and the run was not allowed to touch Goldilocks, so the script generates a repository of the same order from a fixed seed: 1,152 files in 12 packages, 5,760 resolved imports, one file imported by about 170 others (Goldilocks: 1,116 files, 2,024 entities, 5,879 edges). Two runs agreed to within 15 ms on the medians:

| Grouping      | Nodes drawn | Edges drawn | Highlight applied, median | Highlight applied, slowest | Frame painted, median | Frame painted, slowest |
| ------------- | ----------- | ----------- | ------------------------- | -------------------------- | --------------------- | ---------------------- |
| by package    | 5           | 14          | 0 ms                      | 1 ms                       | 33 ms                 | 34 ms                  |
| by directory  | 154         | 1,554       | 1 ms                      | 2 to 10 ms                 | 80 to 82 ms           | 118 to 154 ms          |
| not collapsed | 716         | 2,428       | 1 ms                      | 2 to 3 ms                  | 76 to 78 ms           | 194 to 227 ms          |

"Highlight applied" is the time until the handler returns; "frame painted" adds the next two animation frames, which is the floor in software rendering (about 33 ms).

- Collapsed by package, selection is within 100 ms with a wide margin (34 ms slowest), but the generated repository has only 12 packages, so that view is small; the Goldilocks package graph is larger. The target is therefore **met on a stand-in, not yet confirmed on the Goldilocks snapshot**: run `node e2e/measure-selection.mjs --repo <scanned Goldilocks checkout>` and replace the table before ticking M13.5.
- By directory the slowest tap misses 100 ms (118 to 154 ms) and so does the uncollapsed graph (194 to 227 ms) in software rendering; the medians are within the target. Grouping by package stays the default for large graphs.
