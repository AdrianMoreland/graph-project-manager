# Graph Project Manager Roadmap

Single source of truth for what to build and in what order. The product's own roadmap viewer reads this file, so the `## Milestones` and `## Open decisions` sections follow the strict format in [roadmap-integration](docs/architecture/roadmap-integration.md). Everything else is free prose.

**Last consolidated:** 2026-12-05 · MVP scope reached · done and verified by running them: M0 to M3, M5, M6, M7.2, M10.1 to M10.3, M10.4 to M10.7, M14.1 to M14.3, M1 (M1.9 runs in CI), most of M2 · M14 done (the Action gates this repo's pull requests and diffs against the cached main snapshot) · Goldilocks runs the gate in CI · M16 done (fixes found on Goldilocks) · M12 done (verification states in the viewer and CI) · M9 done (suppressions with expiry, SARIF export and code-scanning upload) · M15.1 done (read-only MCP server `gpm mcp`, ADR 0008) · OD2 and OD3 decided (ADR 0009) · M13.1 and M13.2 done (explorer search, entity pages, ego graph with blast radius in `gpm serve`) · next: M13.4 URL-held selection and M13.5 dense graphs, then M13.3, M13.6 and M5.5; M15.2 waits on OD9 · open: M5.5 · deliberately deferred: M8, M11, M15.2 outline

## How to read this

- **Priority:** P0 blocks other work · P1 high value, next · P2 planned · P3 idea.
- **Size:** S (≤ 2 days) · M (3 to 5 days) · L (1+ week). A guess at 10 to 20 h/week, not a promise.
- **Checkbox** = declared progress only. **Verified** progress comes from the task's `verify:` checks run by `gpm verify` (M2). Until M2 exists, nothing is verified, and this file says so.
- `depends:` = do not start before that item. Task and decision IDs are stable labels, not a queue; work in milestone order.
- Milestone status is derived from its tasks and is never written down, so there is one copy of state.

---

## 1. Project overview

**Vision.** A graph-driven codebase intelligence platform: one shared, evidence-backed model of a codebase, explored through several connected views (roadmap, dependency graph, matrix, findings), from architecture down to file and line.

**Central principle.** One model, many views. Selecting a package, file, finding or task keeps its context in every other view. Every fact carries its provenance: declared, inferred from source, observed at runtime, reported by an external tool, or unknown. A heuristic is never presented as a proven defect.

**Working-software-first.** Small real vertical slices on real repositories; each milestone leaves a working, independently useful product.

**Goals**
1. Manage its own development: the roadmap is a first-class view, available before any analysis exists.
2. Analyse TypeScript/JavaScript monorepos (this repo, Finally, Goldilocks) and report deterministic architectural findings with source evidence.
3. Track findings over time with baselines and gate CI on new ones.
4. Grow incrementally into quality, history, contract, data and security analysis without reworking the model.

**Non-goals (for now)**
- Hosted or multi-user product, authentication, billing.
- Languages other than TS/JS. A Jira replacement. Editing the roadmap from the UI.
- Runtime/production instrumentation, security scanning, database introspection (all Later).
- Claiming a system is secure or well designed because no finding was reported.

**Users.** Initially one developer (the owner) on local repositories. The data formats stay portable so a team or hosted path is not blocked.

**Core use cases**
1. "Where am I in the build, what is next, what is blocked, and is it actually done?" (roadmap viewer, verification)
2. "How is this repo wired, and where are the cycles?" (graph, DSM, findings)
3. "Does a change break our intended boundaries, and what does it affect?" (rules, blast radius)
4. "What is new since the baseline?" (diff, CI gate)

**Success criteria** (measurable, see section 4)
- M1: the owner stops tracking progress anywhere except `roadmap.md`.
- M3: the tool scans its own repo and Finally; a known cycle in a fixture is found with correct file and line evidence.
- M6: CI fails on a newly introduced cycle or boundary violation and passes on the baseline.

---

## 2. Decisions log

### Confirmed (2026-10-18)
| # | Decision | Detail |
|---|---|---|
| CD1 | Audience | Personal tool, product-ready later; no auth/hosting in MVP |
| CD2 | Languages | TS/JS monorepos only; graph model is language-neutral |
| CD3 | Execution | Local CLI `gpm` + local web UI; file-backed JSON snapshots; no DB or hosted backend ([ADR 0001](docs/adr/0001-local-first-file-snapshots.md)) |
| CD4 | First slice | Roadmap viewer first, analysis on the same repo second |
| CD5 | Roadmap source | `roadmap.md`, strict format, parsed directly; viewer read-only in MVP, write-back is a later decision ([ADR 0003](docs/adr/0003-roadmap-single-source-and-verification.md)) |
| CD6 | Verified progress | Per-task `verify:` checks run by `gpm verify`; UI separates Declared from Verified |
| CD7 | First finding | Circular dependencies (file and package level), then boundary rules |
| CD8 | MVP scope | Roadmap viewer, verification, import + package graph, cycles, source evidence, ego graph + blast radius, package DSM, boundary rules incl. public-API/deep-import, snapshot diff + baseline, CI gate |
| CD9 | Compiler API | Own extractor on pinned TypeScript 6.x compiler API; no ts-morph; dependency-cruiser only as test oracle ([ADR 0002](docs/adr/0002-typescript-compiler-api-extractor.md)) |
| CD10 | Corpora | Finally and Goldilocks, read-only, plus committed fixtures |
| CD11 | Capacity | 10 to 20 h/week |
| CD12 | Name | "Graph Project Manager", CLI `gpm`; the name is easy to change |
| CD13 | Repo | Local git repo, no remote yet; no tool attribution in tracked files |
| CD14 | Report first (2026-10-18) | First analysis deliverable is a static HTML report generated after each commit, not an interactive app; roadmap tooling stays minimal; graph visuals follow the editorial diagram conventions ([ADR 0005](docs/adr/0005-static-report-first.md)) |
| CD15 | PR diff early (2026-10-19) | After the MVP the next milestone is the PR diff and impact comment (M14), ahead of new analysis. The committed `gpm.baseline.json` is the default diff base, so a PR run needs no snapshot download; a cached main snapshot is an optional base for file-level diffs |
| CD16 | Distribution (2026-10-19) | The tool repo holds the code, CLI and a thin composite GitHub Action. An app repo holds only `gpm.config.json`, `gpm.baseline.json` and a short workflow file; no tool code lives in it |
| CD17 | Framework order (2026-10-19) | Prisma schema first, then the NestJS module graph and DSM (M10), parsed with the compiler API already in use. Dead code ingests knip output as findings; no own detector (M7.2) |
| CD18 | Deterministic default path (2026-10-19) | Scan, diff, check and report are deterministic and never call a model. Any later annotation is opt-in, cached by input hash, tagged `provenance=llm`, and may only reference IDs that exist in the snapshot (M15) |

### Assumptions (not yet validated)
- AS1. Finally and Goldilocks scan in tens of seconds, not minutes. Checked in M3.
- AS2. The pinned TS 6.x compiler API resolves path aliases and workspace packages in these repos. Checked in M3.3 and M3.5.
- AS3. Cytoscape.js renders the package graph and an ego graph acceptably; the full file graph may need collapsing. Checked by the M13 spike (ADR 0009): drawing is fast when positions are given; the layout is the cost.

### Rejected alternatives
- Graph database (Neo4j and similar): query patterns are traversals over thousands of nodes; in-memory graphs over JSON snapshots suffice ([ADR 0001](docs/adr/0001-local-first-file-snapshots.md)).
- ts-morph / building on dependency-cruiser's output: TS 7 risk and no control over IDs and evidence ([ADR 0002](docs/adr/0002-typescript-compiler-api-extractor.md)).
- Markdown + YAML blocks, or YAML source with generated markdown: noisier or drift-prone.
- Heuristic linking of tasks to tests/commits as "verification": contradicts the no-heuristic-as-proof principle.
- Plugin system before a second real extractor exists; multi-language support before TS works well.
- SQLite or DuckDB snapshots (2026-10-19): JSON with a content hash is enough at this size; revisit only if queries get slow in M13.
- Supabase or any hosted store (2026-10-19): personal, local-first tool; a hosted phase would store full snapshots for main only and short-lived diffs for PRs, designed when it is needed.
- Interactive viewer shell before the PR diff (2026-10-19): conflicts with ADR 0005; it stays in M13.

---

## 3. Requirements

### Functional
- F-R1. Render the roadmap: phases/milestones, tasks, priority, dependencies, acceptance criteria, status, blockers, open decisions, current milestone, next actionable tasks.
- F-R2. Show declared vs verified progress per task and run verification on demand.
- F-R3. Scan a TS/JS monorepo into a typed snapshot of packages, directories, files and import edges, each edge with provenance and source evidence.
- F-R4. Detect circular dependencies; evaluate configured boundary rules; produce findings with the standard contract.
- F-R5. Navigate finding → graph/matrix → file → source lines without losing context.
- F-R6. Compare two snapshots and classify findings against a baseline; exit non-zero in CI on new errors.
- F-R7. Search entities (packages, files, findings, tasks).

### Non-functional
- Offline; source code never leaves the machine; server binds to 127.0.0.1 only.
- Deterministic: scanning the same revision twice yields identical snapshot content (timestamps excluded).
- Honest: unsupported or unresolved input produces explicit limitations and coverage numbers, never implied completeness.
- Roadmap view works with no analysis data and no database.
- Accessibility: keyboard-navigable lists and matrix, no colour-only encodings.
- **Performance targets (agreed in OD2, 2026-12-06, [ADR 0009](docs/adr/0009-explorer-graph-library.md)):** scan of Finally ≤ 30 s cold on the owner's machine; UI interactive (≤ 100 ms response to selection) on graphs up to 5,000 nodes after collapse; roadmap page ≤ 1 s.

### Supported environments
Windows 10 (primary), macOS/Linux expected to work; Node active LTS; git ≥ 2.x on PATH; a modern evergreen browser.

### Privacy and security
- No telemetry, no network calls in the default path, no third-party keys.
- `gpm serve` never executes commands; only `gpm verify` runs `verify:` commands, and only when invoked from the terminal ([roadmap-integration](docs/architecture/roadmap-integration.md)).
- Secrets and `.env` files are never read by the extractor; scanned paths respect `.gitignore`.
- Snapshots contain file paths and line ranges, not source text. The static report embeds a few lines of source per evidence item and is written to the untracked `.gpm/report/`; treat it as containing source ([ADR 0005](docs/adr/0005-static-report-first.md)).

### Explicit exclusions
Everything under "Later" and "Rejected" in section 5.

---

## 4. Delivery stages and demo

| Stage | Reached at | Meaning | Acceptance (distinct) |
|---|---|---|---|
| First executable version | **M1 exit** | App runs against real data: this repo's `roadmap.md` | `gpm serve` renders the real roadmap; `gpm roadmap lint` passes on it |
| First usable deliverable | **M3 exit** | End-to-end valuable workflow on real repos | Scan → cycle finding → static report with source evidence and a package dependency diagram, regenerated after each commit, on this repo (and Finally, read-only) |
| Self-hosting milestone | **M3 exit** (roadmap viewer from M1, `gpm verify` from M2, own-code report from M3) | Own roadmap and own code analysed by the product | `gpm report` of this repo; the roadmap viewer shows the roadmap |
| MVP | **M6 exit** | Reliable enough for daily use and CI | Report with boundary rules and baseline comparison, CI gate (`gpm check`): reached 2026-10-18 apart from M3.5 (oracle test) |
| Subsequent releases | M7+ | Quality, history, workflow, frameworks; interactive explorer (M13) | Per milestone |

Estimated calendar at 10 to 20 h/week (±40%): M1 exit ≈ week 3, M3 exit ≈ week 9, M6 exit ≈ week 14.

**Demonstration scenario (M3 exit)**
1. `pnpm gpm scan fixtures/cycles-basic && pnpm gpm report`; open `.gpm/report/index.html` from disk. The findings section lists one `cycles/file` finding; its evidence shows each import line with `file:line`; the cycle diagram shows the loop with one accent edge.
2. `pnpm gpm scan <path to Finally>` (read-only) then `pnpm gpm report`; the package diagram is ranked with fan-in badges; the coverage section shows scanned, skipped and unresolved counts.
3. `pnpm gpm scan . && pnpm gpm report` shows this tool's own package diagram.
4. `pnpm gpm hook install`, make a commit; the report is regenerated without further action.
5. `pnpm gpm serve` still shows the roadmap with the current milestone, next tasks and a blocker.

---

## 5. Feature inventory

Status is not repeated here: it is derived from the milestone tasks and shown in the viewer, so there is one copy of state. **Class:** MVP · V1 (after the core workflow is reliable) · Later (needs new data sources) · Deferred · Rejected. **Evidence kind** uses the model's provenance values (see [graph-model](docs/architecture/graph-model.md)).

### Roadmap and self-hosting
| ID | Feature | Class | Milestone | Data source | Validation |
|---|---|---|---|---|---|
| R1 | Roadmap parse + lint | MVP | M1 | `roadmap.md` (declared) | golden fixtures, lint on own file |
| R2 | Roadmap viewer: milestones, tasks, deps, blockers, decisions, current/next | MVP | M1 | declared | e2e smoke |
| R3 | Task dependency visualisation | MVP | M1 | declared | fixture DAG test |
| R4 | Doc links from tasks (render linked markdown) | MVP | M1 | declared | link-check in lint |
| R5 | Verification runner + Declared/Verified/Stale/Failed states | MVP | M2 | reported (own runner) | fixtures per state |
| R6 | Verify kind `finding-absent` / `check` | MVP | M6 | derived from analysis | integration test |
| R7 | Task → file/test evidence links, link-rot checks | V1 | M11 | declared + inferred | link-check |
| R8 | UI write-back of status | Deferred | n/a | n/a | needs validated write-back design |

### A. Overview and navigation
| ID | Feature | Class | Milestone | Data source | Validation |
|---|---|---|---|---|---|
| A1 | Findings section in the report (grouped by rule and severity; lifecycle from M6) | MVP | M3, M6 | findings | report tests |
| A2 | Entity registry + search | V1 | M13 | snapshot | unit + e2e |
| A3 | Cross-view selection, breadcrumbs, URL-held context | V1 | M13 | snapshot | e2e navigation |
| A4 | Source evidence embedded in the report | MVP | M3 | source at scan time | evidence-range tests |
| A5 | Coverage/limitations + freshness indicators | MVP | M3 | extractor report | fixtures with unresolved imports |
| A6 | Baseline comparison section in the report | MVP | M6 | snapshots | report tests |
| A7 | Metric overlays | V1 | M7 | metrics | n/a |
| A8 | Saved custom views | Deferred | n/a | n/a | revisit after daily use |

### B. Architecture and dependencies
| ID | Feature | Class | Milestone | Data source | Validation |
|---|---|---|---|---|---|
| B1 | Workspace package graph | MVP | M3 | package.json (declared) + imports (inferred) | fixtures + oracle |
| B2 | File-level import graph | MVP | M3 | source (inferred, deterministic) | oracle vs dependency-cruiser |
| B3 | Circular dependency explorer | MVP | M3 | derived | golden cycles |
| B4 | Ego graph + blast radius | V1 | M13 | derived | closure tests |
| B5 | Dependency Structure Matrix (packages), static in the report | MVP | M3 | derived | ordering/partition tests |
| B6 | Boundary/layer rules, public-API and deep-import checks | MVP | M5 | config (declared) + imports | pos/neg fixtures |
| B7 | Barrel/re-export analysis | V1 | M7 | source | fixtures |
| B8 | Instability/abstraction/coupling metrics | V1 | M7 | derived | justified per metric |
| B9 | C4 diagrams, ports-and-adapters, route/screen trees | Later | n/a | needs declared architecture + framework extractors | n/a |
| B10 | Symbol-level call graph | Later | n/a | type-aware extraction | n/a |

### C. API contracts and data lineage
| ID | Feature | Class | Milestone | Notes |
|---|---|---|---|---|
| C1 | Endpoint inventory (NestJS), client→endpoint matrix | V1 | M10 | framework extractor, second real extractor |
| C2 | Zod contract vs client drift | V1 | M10 | Finally-style shared contracts |
| C3 | Field lineage, versions skew, over-fetching | Later | n/a | needs C1/C2 and runtime data |

### D. Database and data ownership
| ID | Feature | Class | Milestone | Notes |
|---|---|---|---|---|
| D1 | Prisma schema entities, ER diagram | V1 | M10 | declared schema only; no live DB |
| D2 | Module→table CRUD matrix | V1 | M10 | inferred, heuristic; labelled so |
| D3 | RLS policy inventory | Later | n/a | declared ≠ enforced; needs migrations parsing |
| D4 | Live DB drift, query stats, sensitive data lineage | Later | n/a | needs DB connection and runtime data |

### E. Runtime observability
| ID | Feature | Class | Notes |
|---|---|---|---|
| E1 | Traces, latency, N+1, SLOs, Web Vitals | Later | optional capability after structural model proves reliable; needs OpenTelemetry ingestion |

### F. Code quality and design smells
| ID | Feature | Class | Milestone | Notes |
|---|---|---|---|---|
| F1 | Size/complexity metrics, treemap | V1 | M7 | deterministic metrics |
| F2 | Unused exports / dead code | V1 | M7 | heuristic around dynamic use; labelled |
| F3 | God module candidates, feature envy, SOLID review candidates | Later | n/a | heuristic only; every detector needs declared evidence, limits and a validation method before building |
| F4 | Clone detection | Deferred | n/a | existing tools exist; evaluate import instead |

### G. Security
| ID | Feature | Class | Notes |
|---|---|---|---|
| G1 | Guard matrix, IDOR candidates, taint paths, secret exposure | Later | needs framework extractors; findings must communicate uncertainty |
| G2 | Dependency vulnerabilities | Later | import from an existing scanner (reported), not reimplemented |

### H. Git history
| ID | Feature | Class | Milestone | Notes |
|---|---|---|---|---|
| H1 | Snapshot compare with stable layout | MVP | M6 | positions seeded from the baseline |
| H2 | Hotspots, change coupling | V1 | M8 | git log ingestion |
| H3 | PR impact report | V1 | M8 | diff + blast radius |
| H4 | Architecture drift trend | V1 | M8 | needs multiple retained snapshots |

### I. Testing and QA
| ID | Feature | Class | Notes |
|---|---|---|---|
| I1 | Coverage import, test-to-module matrix, patch coverage | V1 | not scheduled; imported (reported), never reimplemented |
| I2 | Mutation results, flaky analysis | Later | external tools |

### J. Third-party dependencies
| ID | Feature | Class | Notes |
|---|---|---|---|
| J1 | Direct/transitive graph, duplicate versions, dead dependencies | V1 | lockfile data is cheap once packages exist |
| J2 | Licence policy, bundle footprint, reachability | Later | |

### K. Delivery and workflow
| ID | Feature | Class | Milestone | Notes |
|---|---|---|---|---|
| K1 | CI gate | MVP | M6 | exit codes + JSON |
| K2 | Findings lifecycle (new/existing/resolved/regressed) | MVP | M6 | baseline file |
| K3 | Suppression, accepted risk with expiry, annotations | V1 | M9 | |
| K4 | SARIF export | V1 | M9 | export only; not the internal model |
| K5 | Issue tracker correlation, deployments | Later | n/a | |

### L. Future extensions
IaC/cloud mapping, cost, visual regression, accessibility analysis, documentation currency checks, natural-language queries and generated explanations: **Later**. Any generated content must be labelled and must never replace deterministic evidence.

---

## 6. Technology stack

Versions: use the current stable release at M0, pin in the lockfile, record in M0.5. No versions are asserted here before they are verified.

| Concern | Choice | Reason | Revisit when |
|---|---|---|---|
| Language | TypeScript strict, ESM, Node active LTS | same stack as the analysed repos; one language end to end | n/a |
| Import extraction | `typescript` 6.x compiler API, pinned, used directly | exact module resolution, line/col evidence; TS 7's programmatic API is not stable yet ([ADR 0002](docs/adr/0002-typescript-compiler-api-extractor.md)) | stable TS 7.1+ API |
| Schemas/contracts | Zod 4 in `@gpm/model` | single source of truth for snapshot, finding, roadmap, API shapes | n/a |
| Workspace | pnpm workspaces + turbo | matches Finally conventions | n/a |
| Build / test | tsup, Vitest; Playwright for e2e | | |
| Lint / format | ESLint + Prettier | | |
| Roadmap parser | custom line-based parser | the format is simple and strict; gives line numbers for lint | format outgrows lines |
| Server | small Node HTTP server (Hono is the default candidate, confirm in M0) | read-only JSON API + SSE + static SPA | |
| Web | React + Vite; router decided in M1 (TanStack Router as in Finally by default) | | |
| Report diagrams | Own SVG generator in `@gpm/report` following the editorial diagram conventions (ranked layers, orthogonal connectors, one accent, node budget) | static, no JavaScript, deterministic output; the conventions give the visual rules and a geometry check | package counts outgrow the node budget |
| Interactive graph (M13) | Cytoscape.js with positions computed by gpm (ranked layers, preset layout); Sigma.js is the fallback | spike on the Goldilocks snapshot: given positions draw 2,024 nodes in 0.6 s, the built-in force layout takes 36 s ([ADR 0009](docs/adr/0009-explorer-graph-library.md)) | a view above 5,000 nodes after collapsing |
| Storage | JSON snapshots in `.gpm/` + tracked `gpm.baseline.json` | no DB until a query pattern needs one ([ADR 0001](docs/adr/0001-local-first-file-snapshots.md)) | multi-snapshot queries too slow |
| Test oracle | dependency-cruiser (devDependency, tests only) | independent cross-check of import edges | |
| Cycles | own Tarjan SCC | tiny, deterministic, testable | |

---

## 7. System architecture

Full detail: [overview](docs/architecture/overview.md), [graph model](docs/architecture/graph-model.md), [findings model](docs/architecture/findings-model.md), [roadmap integration](docs/architecture/roadmap-integration.md).

```mermaid
flowchart LR
  subgraph Sources
    RM[roadmap.md]
    SRC[Source repo + git]
    CFG[gpm.config.json]
  end
  RM --> RP[roadmap parser + lint]
  SRC --> EX[TS extractor]
  EX --> SNAP[(Snapshot JSON)]
  CFG --> DET
  SNAP --> DET[Detectors: cycles, boundaries]
  DET --> FIND[Findings]
  SNAP --> REP[gpm report: static HTML]
  FIND --> REP
  SNAP --> API
  FIND --> API[gpm serve: read-only API]
  RP --> API
  VER[gpm verify] --> RES[(verification.json)]
  RES --> API
  API --> UI[Web UI: roadmap viewer]
  REP --> OUT[(.gpm/report/index.html)]
  HOOK[post-commit hook] --> EX
  FIND --> CI[gpm check: exit codes]
```

Dependency direction inside the repo (also the first boundary-rule config we dogfood in M5): `model` ← `roadmap`, `analysis`, `extractor-ts` ← `report` ← `cli` (and `server`); `web` depends on `model` only and talks to the server over HTTP.

---

## 8. Data model and interfaces

Documented in [graph-model](docs/architecture/graph-model.md) and [findings-model](docs/architecture/findings-model.md). Initial subset: Repository, Snapshot, Package, Directory, File, ExternalPackage; edges `contains`, `imports`, `depends_on`; findings with evidence. Roadmap entities (Milestone, Task, Decision) live in the same model as `declared` facts but are parsed separately and never require a snapshot. Interfaces: extractor → snapshot (file format), detector contract (`Detector.run(snapshot, config) → Finding[]`), server JSON API validated by the same Zod schemas on both ends.

---

## 9. Testing and quality strategy

| Level | What | Tools |
|---|---|---|
| Unit | pure functions: parser, lint rules, SCC, closure, DSM ordering, diff | Vitest |
| Golden fixtures | tiny repos in `fixtures/` with a committed `expected.snapshot.json` and `expected.findings.json`; any change to expectations is reviewed as a diff | Vitest + fixtures |
| Oracle | our import edges vs dependency-cruiser on fixtures and (manually, read-only) on Finally; every difference explained in a test or a limitation | Vitest |
| Reproducibility | scan the same revision twice → equal content hash (timestamps excluded) | Vitest |
| Evidence accuracy | every edge/finding evidence range, when resolved against the source, contains the claimed import text | Vitest over fixtures |
| Identity stability | rename/move fixtures: IDs defined by path are stable across unrelated commits; moves show as remove+add until rename tracking exists (documented) | Vitest |
| Baseline/diff | fixtures with added/removed/unchanged edges and findings → correct lifecycle classes | Vitest |
| Detector quality | each detector has positive and negative fixtures; valid imports under the configured rules yield zero findings (precision); known violations are all found (recall). Measured per detector in its declaration | Vitest |
| Failure handling | unparsable file, unresolved import, missing tsconfig → explicit limitation entries and non-zero `gpm check` code 2, never silent | Vitest |
| Roadmap | parse/lint goldens, derived-state fixtures, render smoke with and without analysis data | Vitest + Playwright |
| Performance | benchmark script on Finally recording scan time and node/edge counts; tracked in D2 | script, manual |
| E2E | open roadmap; open finding → evidence; DSM cell → edge → file | Playwright |

Quality gate for every milestone: `pnpm turbo run typecheck lint test build` plus the milestone's own `verify:` commands.

---

## 10. Engineering workflow

Defined in [docs/ENGINEERING.md](docs/ENGINEERING.md) (start a task, plan, implement in vertical slices, test, review the diff, update docs and ADRs, update this roadmap, commit). Roadmap changes are focused edits to the affected task lines, never a rewrite.

---

## 11. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| TS 7 replaces the compiler API (extractor breaks or pins to 6.x indefinitely) | high | pin 6.x, ADR 0002, `@typescript/typescript6` compat package as fallback, revisit trigger recorded; model is extractor-independent |
| Extraction misses edges (path aliases, project references, `require`, dynamic imports) | high | oracle tests, explicit unresolved/limitation entries, coverage panel |
| Unstable identities across commits | medium | path-based IDs in MVP; rename tracking deferred and documented |
| Large graphs unusable | medium | collapse by package/directory, ego graph default, DSM, spike M3.9, Sigma fallback |
| False positives from rules | medium | deterministic detectors only in MVP; fixtures pos/neg; configurable rules |
| Roadmap/docs drift | medium | lint (dangling links, unknown deps), verify checks, one source of state |
| `verify:` commands run arbitrary code from a markdown file | medium | only the terminal command runs them, never the server/UI; same trust level as package scripts; documented |
| Premature infrastructure/abstraction | medium | each milestone adds only what its slice needs; plugin system waits for the second extractor (M10) |
| Scope creep from the feature universe | medium | inventory classes; new work becomes a task or decision, not silent scope |
| Windows path/line-ending issues | low | normalise to POSIX paths and LF in the model; Windows is the primary dev machine so CI should also run a Windows job (D1) |

---

## Milestones

### M0: Workspace skeleton
size: S
delivers: an empty but green monorepo with CLI entry point and CI definition
problem: later milestones need a working build, test and lint loop before any feature code
observable: a clean clone passes the full check and prints the CLI version
run: `pnpm install && pnpm turbo run typecheck lint test build && pnpm gpm --version`
exit: all M0 tasks done and the full check green from a clean clone
limits: no product functionality
risks: tool version churn; keep to current stable releases and record them
detail: full

- [x] **M0.1** pnpm workspace, turbo pipeline, strict TS base config, Node engines field · P0 · S
  - accept: `pnpm install --frozen-lockfile` succeeds from a clean clone; `tsc --noEmit` passes in every package
  - verify: cmd `pnpm install --frozen-lockfile`
- [x] **M0.2** ESLint, Prettier, Vitest wired with one real passing test per package · P0 · S
  - depends: M0.1
  - accept: `pnpm turbo run typecheck lint test` passes; a deliberately failing test or lint error fails the run
  - verify: cmd `pnpm turbo run typecheck lint test`
- [x] **M0.3** `packages/model`, `packages/cli`, `apps/web` created as empty buildable packages; `gpm --version` works via tsup build · P0 · S
  - depends: M0.2
  - accept: `pnpm gpm --version` prints the package version
  - verify: cmd `pnpm gpm --version`
- [x] **M0.4** CI workflow running the full check on pull requests, including a Windows job · P1 · S
  - depends: M0.3, OD1
  - accept: workflow file exists and runs the same command as local
  - verify: file `.github/workflows/ci.yml`
- [x] **M0.5** Record verified versions (Node LTS, TypeScript 6.x patch, Zod, Vitest, Playwright, server and router choices) and the dependency-update policy in `docs/ENGINEERING.md` · P1 · S
  - depends: M0.1
  - accept: every pinned tool has a version and a one-line reason; server and router choices are final
  - verify: file `docs/ENGINEERING.md`

### M1: Roadmap viewer
size: M
stage: first executable version
delivers: `gpm serve` shows this roadmap with phases, tasks, dependencies, blockers and open decisions; `gpm roadmap lint` guards the format
problem: track the build in the product itself and stop maintaining a separate progress list
observable: open the local URL and see the current milestone, next actionable tasks and blockers from the real `roadmap.md`, updating when the file is saved
run: `pnpm gpm roadmap lint roadmap.md` and `pnpm gpm serve`
exit: M1 tasks done; the owner tracks progress only in `roadmap.md`
limits: read-only; progress is declared only (no verification until M2); no analysis data
risks: parser too strict or too loose for hand-edited markdown; mitigate with lint messages that say what to fix and where
detail: full

- [x] **M1.1** Roadmap Zod schemas in `@gpm/model`: Milestone, Task, Decision, VerifySpec, ParseIssue · P0 · S
  - depends: M0.3
  - accept: schemas export inferred types; invalid shapes are rejected in tests
  - verify: cmd `pnpm --filter @gpm/model test`
- [x] **M1.2** Line-based parser for the `## Milestones` and `## Open decisions` sections returning typed data with source line numbers · P0 · M
  - depends: M1.1
  - accept: golden fixtures parse to expected JSON; unknown keys, bad IDs and malformed tasks yield issues with line numbers, not exceptions
  - verify: cmd `pnpm --filter @gpm/roadmap test`
  - docs: docs/architecture/roadmap-integration.md
- [x] **M1.3** `gpm roadmap lint` rules: duplicate IDs, unknown or cyclic `depends`, missing `accept` on full-detail tasks, bad `verify` syntax, dangling `docs` links, done-without-verify warning · P0 · S
  - depends: M1.2
  - accept: each rule has a failing and a passing fixture; the real `roadmap.md` lints clean
  - verify: cmd `pnpm gpm roadmap lint roadmap.md`
- [x] **M1.4** `gpm serve`: loopback-only server, `GET /api/roadmap` (parsed on request), SSE reload when the file changes, serves the built SPA · P0 · M
  - depends: M1.2
  - accept: binds 127.0.0.1 only; response validates against the shared Zod schema; saving the file updates an open page without manual refresh
  - verify: cmd `pnpm --filter @gpm/cli test`
- [x] **M1.5** Web shell and roadmap overview: milestone progress, current milestone (first with unfinished tasks), next actionable tasks (open and all dependencies done), blocked tasks, open decisions · P0 · M
  - depends: M1.4
  - accept: against the fixture roadmap, current milestone and next-task lists match the expected values
  - verify: cmd `pnpm --filter @gpm/web test`
- [x] **M1.6** Task detail: description, acceptance criteria, verify checks (listed, not run), dependencies and dependents, linked docs rendered · P1 · M
  - depends: M1.5
  - accept: selecting a task shows all fields; a linked markdown doc renders in place
  - verify: cmd `pnpm --filter @gpm/web test`
- [x] **M1.7** Task dependency graph view (small DAG, Cytoscape.js) · P1 · S
  - depends: M1.5
  - accept: nodes are tasks, edges are `depends`, selecting a node opens the task detail
  - verify: cmd `pnpm --filter @gpm/web test`
- [x] **M1.8** Graceful states: works with no `.gpm/` directory; shows "analysis not run" panels instead of errors; shows parse issues instead of a blank page · P0 · S
  - depends: M1.5
  - accept: a fixture roadmap with errors renders with the issues listed; no `.gpm/` produces no console errors
  - verify: cmd `pnpm --filter @gpm/web test`
- [x] **M1.9** Playwright smoke test: serve the fixture roadmap and assert current milestone, a blocker and a task detail · P1 · S
  - depends: M1.6
  - accept: test passes locally and in CI
  - verify: cmd `pnpm test:e2e`

### M2: Verification (minimal)
size: S
delivers: `gpm verify` runs each task's `verify:` checks and records the results; the richer states and UI badges are deferred (M12)
problem: a ticked box is not proof; know at least from the terminal what actually passes
observable: `pnpm gpm verify --all` prints a PASS/FAIL line per check and writes `.gpm/verification.json`
run: `pnpm gpm verify M0.1` and `pnpm gpm verify --all`
exit: M2.1 to M2.3 done
limits: no Declared/Verified/Stale states and no UI yet (M12); only `cmd` and `file` checks run
risks: none worth designing for now; revisit when verification results are shown in the report
detail: full

- [x] **M2.1** Check runner for `cmd` (exit code 0, timeout, truncated output) and `file` (exists) · P0 · M
  - depends: M1.2
  - accept: pass, fail, timeout and missing-file fixtures behave as specified; output is truncated safely
  - verify: cmd `pnpm --filter @gpm/roadmap test`
- [x] **M2.2** Results file `.gpm/verification.json`: per check result, exit code, duration, HEAD commit, working-tree fingerprint · P0 · S
  - depends: M2.1
  - accept: schema validated; fingerprint changes when HEAD or the working-tree diff changes
  - verify: cmd `pnpm --filter @gpm/roadmap test`
- [x] **M2.3** `gpm verify [taskId...|--all]` CLI; terminal only, never triggered by the server · P1 · S
  - depends: M2.2
  - accept: prints one line per check, exits 1 when any requested check fails, 2 for an unknown task ID; the server exposes no execution endpoint
  - verify: cmd `pnpm --filter @gpm/cli test`
- [ ] **M2.4** Derived task state: declared-only, verified, failed, stale (moved to M12.1, done there) · P2 · M
  - depends: M2.2
  - accept: one fixture per state; precise freshness rule documented in the ADR
  - status: dropped
- [ ] **M2.5** UI: state badges, filter by state, per-check results (moved to M12.2) · P2 · S
  - depends: M2.4, M1.6
  - accept: all states render distinctly without relying on colour alone
  - status: dropped
- [ ] **M2.6** Add real `verify:` checks to all completed tasks and run them (moved to M12.3) · P2 · S
  - depends: M2.3
  - accept: `gpm verify --all` passes on a clean tree
  - status: dropped

### M3: Scan, cycles and static report
size: L
stage: first usable deliverable, self-hosting milestone
delivers: scan a TS monorepo into a snapshot and generate one self-contained HTML report (findings with source evidence, package dependency diagram, package matrix, coverage), automatically after each commit
problem: understand how a repo is wired and where its cycles are, without running an app
observable: the demonstration scenario in section 4
run: `pnpm gpm scan <path>` then `pnpm gpm report`, and open `.gpm/report/index.html`
exit: M3 tasks done; the report opens from disk with no server; self-scan works; the post-commit hook regenerates the report
limits: static imports only; solution-style tsconfig files are followed to the referenced project that includes a file; no rename tracking; no boundary rules or baseline yet; the report is read-only and not interactive beyond collapsible sections; M3.5 (oracle test) is still open
risks: resolution gaps (paths, project references); mitigate with oracle tests and limitation entries. Size may require splitting into M3a (M3.1 to M3.6) and M3b (M3.7 to M3.12)
detail: full

- [x] **M3.1** Model: Repository, Snapshot, Package, Directory, File, ExternalPackage; `contains`, `imports`, `depends_on`; provenance, assurance, evidence; stable ID rules; schema version · P0 · M
  - depends: M1.1
  - accept: schemas and ID builders tested; IDs are POSIX-normalised and path-based
  - verify: cmd `pnpm --filter @gpm/model test`
  - docs: docs/architecture/graph-model.md
- [x] **M3.2** Workspace and project discovery: pnpm/npm workspaces, package.json deps, tsconfig files, `paths`, project references; respects `.gitignore` · P0 · M
  - depends: M3.1
  - accept: fixtures with workspaces and aliases yield the right packages and file membership
  - verify: cmd `pnpm --filter @gpm/extractor-ts test`
- [x] **M3.3** Import extractor on the pinned TS compiler API: static import, `export … from`, literal dynamic `import()`, `require`, type-only flag, resolution including aliases and workspace packages; unresolved imports recorded with a reason; evidence line/column ranges · P0 · L
  - depends: M3.2
  - accept: every edge has evidence whose range contains the import text; non-literal dynamic imports become limitations, not edges
  - verify: cmd `pnpm --filter @gpm/extractor-ts test`
  - docs: docs/adr/0002-typescript-compiler-api-extractor.md
- [x] **M3.4** Snapshot writer and reader (deterministic ordering, schema version) and `gpm scan [path]` · P0 · M
  - depends: M3.3
  - accept: two scans of the same revision have equal content hash apart from timestamps
  - verify: cmd `pnpm --filter @gpm/cli test`
- [x] **M3.5** Oracle test against dependency-cruiser on fixtures; a read-only comparison on Finally is recorded, not blocking · P1 · M
  - depends: M3.4
  - accept: no unexplained edge differences on fixtures; Finally differences listed in `docs/notes/oracle-finally.md` when run
  - verify: cmd `pnpm --filter @gpm/extractor-ts test`
- [x] **M3.6** Cycle detector (Tarjan SCC) at file and package level, type-only-cycle distinction, finding contract v1, fingerprints, detector declaration · P0 · M
  - depends: M3.4
  - accept: fixtures: simple cycle, nested SCC, type-only cycle, barrel cycle, and a DAG with zero findings
  - verify: cmd `pnpm --filter @gpm/analysis test`
  - docs: docs/architecture/findings-model.md
- [x] **M3.7** `gpm report`: one self-contained HTML file (inline CSS and SVG, readable without JavaScript or a server) from the latest snapshot, using a fixed editorial colour and type palette; sections: overview, findings, package diagram, package matrix, coverage · P0 · M
  - depends: M3.6
  - accept: the file opens from disk and shows every section for a fixture and for this repo; the same snapshot always yields the same file apart from the timestamp
  - verify: cmd `pnpm --filter @gpm/report test`
  - docs: docs/adr/0005-static-report-first.md
- [x] **M3.8** Findings section with embedded source evidence: each finding lists its import edges as `file:line` with a few lines of source read at scan time · P0 · M
  - depends: M3.7
  - accept: the excerpt for each edge contains the import text; a missing file is reported, not hidden
  - verify: cmd `pnpm --filter @gpm/report test`
- [x] **M3.9** Diagrams in the report: package dependency graph (ranked layers, fan-in badges, one cycle back-edge in the accent colour, collapse over budget), package matrix (heatmap) and a small diagram per cycle, following the editorial dependency-graph and heatmap conventions · P1 · M
  - depends: M3.7
  - accept: a known layered fixture renders in ranked order with no upward edge except a marked cycle; the matrix is lower-triangular for it; no label overlaps (geometry check)
  - verify: cmd `pnpm --filter @gpm/report test`
- [x] **M3.10** Coverage and limitations section: scanned/skipped/unresolved counts with reasons, snapshot time and revision · P1 · S
  - depends: M3.7
  - accept: a fixture with unresolved imports shows nonzero counts and reasons
  - verify: cmd `pnpm --filter @gpm/report test`
- [x] **M3.11** Self-analysis: `gpm scan .` and `gpm report` of this repo work · P0 · S
  - depends: M3.9
  - accept: the package diagram of this repo matches the intended dependency direction in section 7
  - verify: cmd `pnpm gpm scan .`
- [x] **M3.12** `gpm hook install` / `uninstall`: a post-commit git hook that runs scan and report, never blocks or fails a commit, and never overwrites an existing hook · P1 · S
  - depends: M3.11
  - accept: after a commit in a fixture repo the report exists and is newer than the commit; uninstall restores the previous hook state
  - verify: cmd `pnpm --filter @gpm/cli test`

### M4: Interactive explorer (deferred to M13)
size: M
delivers: moved to M13; the static report (M3, M5) comes first
problem: only worth building once the static report has been used and its gaps are known
exit: not scheduled
limits: tasks below are dropped here and recreated in M13
detail: outline

- [ ] **M4.1** Entity registry and search (moved to M13.1) · P2 · M
  - status: dropped
- [ ] **M4.2** Ego graph with blast radius (moved to M13.2) · P2 · M
  - status: dropped
- [ ] **M4.3** Interactive package matrix (moved to M13.3) · P2 · M
  - status: dropped
- [ ] **M4.4** Selection held in the URL; cross-view navigation (moved to M13.4) · P2 · M
  - status: dropped
- [ ] **M4.5** Dense-graph handling (moved to M13.5) · P2 · M
  - status: dropped
- [ ] **M4.6** Roadmap tasks linked to graph context (moved to M13.6) · P2 · S
  - status: dropped

### M5: Boundary rules
size: M
delivers: configurable dependency rules, public-API and deep-import checks, shown as findings and overlays
problem: detect when real dependencies violate intended architecture
observable: a forbidden import in a fixture is reported with the rule and evidence; valid imports report nothing
run: `pnpm gpm scan . && pnpm gpm findings`
exit: M5 tasks done; this repo enforces its own layering
limits: package and folder rules only; no symbol-level or framework-aware rules
risks: rule semantics too complex; mitigate by shipping three rule kinds only
detail: full

- [x] **M5.1** `gpm.config.json` Zod schema: groups, `forbid`, `allow-only`, `public-api` · P0 · S
  - depends: M3.1
  - accept: invalid configs fail with path and message
  - verify: cmd `pnpm --filter @gpm/model test`
- [x] **M5.2** Rule engine and detectors `boundary/forbidden-dependency`, `boundary/deep-import` · P0 · M
  - depends: M5.1, M3.6
  - accept: each rule has positive and negative fixtures; valid imports produce zero findings
  - verify: cmd `pnpm --filter @gpm/analysis test`
- [x] **M5.3** Dogfood config for this repo's layering (CI enforcement follows in M6.4) · P1 · S
  - depends: M5.2
  - accept: the repo scans with zero boundary findings; introducing a forbidden import on a branch produces one
  - verify: cmd `pnpm gpm scan .`
- [x] **M5.4** Report: rules section; violating edges are marked in the package diagram and matrix · P1 · M
  - depends: M5.2, M3.9
  - accept: a violating edge is visually distinct and listed with its rule and evidence
  - verify: cmd `pnpm --filter @gpm/report test`
- [ ] **M5.5** Example config run against Finally (read-only), stored under `docs/examples/` · P2 · S
  - depends: M5.2
  - accept: findings reviewed manually and every one is either true or explained as a rule gap
  - verify: file `docs/examples/finally.gpm.config.json`

### M6: Baseline and CI gate (MVP)
size: M
stage: MVP
delivers: accept today's findings as a baseline, classify findings as new, existing or resolved, fail CI on new errors, show the comparison in the report
problem: adopt the tool on an imperfect repo and stop regressions
observable: introduce a cycle on a branch and `gpm check` exits 1; after `gpm baseline update` it exits 0
run: `pnpm gpm baseline update && pnpm gpm check`
exit: MVP acceptance in section 4; README quickstart written
limits: path-based identities; moves appear as remove+add; a fixed finding that returns after the baseline was updated is simply new (no separate "regressed" state); the diff covers package dependencies and findings, not a file-level snapshot diff; no suppression workflow yet (M9)
risks: noisy first baseline; mitigate with clear lifecycle statuses and the resolved list
detail: full

- [x] **M6.1** Package dependency diff against the baseline (file-level snapshot diff and `gpm diff` deferred) · P1 · M
  - depends: M3.4
  - accept: a baseline with one dependency removed and one added shows both, and unchanged dependencies are not listed
  - verify: cmd `pnpm --filter @gpm/analysis test`
- [x] **M6.2** Finding lifecycle against `gpm.baseline.json`: new, existing, resolved; `gpm baseline update` scans and writes a sorted baseline without timestamps · P0 · M
  - depends: M3.6
  - accept: lifecycle fixtures pass; the baseline stores fingerprints and package dependencies only; updating twice gives identical bytes
  - verify: cmd `pnpm --filter @gpm/analysis test`
- [x] **M6.3** `gpm check`: exit 0 clean, 1 new findings at or above `--fail-on` (default error), 2 analysis incomplete or failed; `--json` output · P0 · S
  - depends: M6.2
  - accept: exit codes covered by tests, including an empty repository, a damaged baseline and a broken config
  - verify: cmd `pnpm --filter @gpm/cli test`
- [x] **M6.4** CI workflow runs `gpm check` on this repo · P1 · S
  - depends: M6.3, M0.4
  - accept: workflow file runs `pnpm gpm check` after the build; the committed baseline makes it pass
  - verify: file `.github/workflows/ci.yml`
- [x] **M6.5** Report: baseline section (new, existing and resolved findings, added and removed package dependencies) and NEW/EXISTING tags · P1 · M
  - depends: M6.2, M3.9
  - accept: a fixture with one new, one existing and one resolved finding shows each correctly; without a baseline the report explains how to create one
  - verify: cmd `pnpm --filter @gpm/cli test`
- [x] **M6.6** Verify kinds `finding-absent <rule>` and `check` so tasks can depend on analysis results · P2 · S
  - depends: M6.3
  - accept: a task with `finding-absent cycles/file` verifies only when no such finding exists; `check` passes exactly when `gpm check` would
  - verify: cmd `pnpm --filter @gpm/cli test`
- [x] **M6.7** README quickstart for scan, report, hook, baseline and check · P1 · S
  - depends: M6.5
  - accept: the README lists the commands in the order a new project uses them
  - verify: file `README.md`

### M14: PR diff and CI action
size: M
stage: v1
delivers: a file-level diff between two states of a repo, a markdown impact summary for pull requests, and a thin GitHub Action that runs the gate and posts it
problem: make each pull request show what it added, removed or broke, so a CI run is more than regenerated pictures
observable: on a branch that adds an import and a cycle, `gpm diff` lists the added file and edge and `gpm pr-comment` prints a summary naming the new finding
run: `pnpm gpm diff && pnpm gpm pr-comment`
exit: the Action runs on a pull request in a real GitHub repo and the comment appears
limits: path-based identities, so moves show as remove plus add; the comment links to a report artifact, it does not embed diagrams
risks: needs the GitHub remote (OD1) and a CI run (M1.9) before the Action can be proven; mitigate by keeping diff and comment as plain CLI commands first
detail: full

- [x] **M14.1** `gpm diff`: file-level diff between the latest snapshot and a base (added and removed files, imports and package dependencies, by ID), text and `--json` · P0 · M
  - depends: M6.1
  - accept: a fixture pair with one added file, one removed import and one new package dependency lists exactly those; identical inputs give an empty diff
  - verify: cmd `pnpm --filter @gpm/analysis test`
- [x] **M14.2** Diff base selection: the committed `gpm.baseline.json` by default, or `--base-snapshot <file>` for a saved snapshot; clear exit 2 when the base is missing or damaged · P1 · S
  - depends: M14.1
  - accept: both bases are covered by tests, including a missing file
  - verify: cmd `pnpm --filter @gpm/cli test`
- [x] **M14.3** `gpm pr-comment`: markdown summary of new and resolved findings, added and removed package dependencies, count of files changed and files that depend on them; prints to stdout and never posts · P0 · M
  - depends: M14.1, M6.5
  - accept: output for the fixture pair matches a stored expected file; a clean diff says so in one line
  - verify: cmd `pnpm --filter @gpm/cli test`
- [x] **M14.4** Composite GitHub Action in the tool repo: install, scan, `gpm check`, post or update one pull request comment with `GITHUB_TOKEN`, upload the report as an artifact · P1 · M
  - depends: M14.3, M1.9
  - accept: the action runs on a pull request in a real repo and the comment appears once and is updated on later pushes
  - verify: file `action/action.yml`
  - verify: cmd `pnpm test:action`
- [x] **M14.5** Cache the main-branch snapshot in CI and use it as the diff base for the file-level diff · P2 · S
  - depends: M14.4
  - accept: a pull request run restores the main snapshot and `gpm diff` uses it; a cache miss falls back to the baseline
  - verify: file `.github/workflows/ci.yml`

### M16: Goldilocks hardening
size: M
stage: v1
delivers: fixes for the faults found by running gpm on Goldilocks in CI
problem: the first real outside repository showed crashes, missed imports, a hook that never runs and a wrong contract package
observable: on Goldilocks, `gpm diff --json | head` exits quietly, `?raw` imports resolve, knip unused files appear as findings and apps/web is no contract package
run: `pnpm gpm check ../goldilocks`
exit: all five tasks done; Goldilocks baseline regenerated and its pinned Action bumped
limits: one pull request per task; no new analysis
detail: full

- [x] **M16.1** A closed output pipe (`gpm diff --json | head`) ends the process quietly with exit code 0 instead of an unhandled EPIPE error · P1 · S
  - accept: a broken-pipe error on stdout exits 0; any other write error is rethrown
  - verify: cmd `pnpm --filter @gpm/cli test`
- [x] **M16.2** `gpm hook install` puts its block before a final `exit` in an existing post-commit hook, so the block runs · P1 · S
  - accept: a hook ending in `exit 0` gets the block before that line; reinstall and uninstall leave the rest unchanged
  - verify: cmd `pnpm --filter @gpm/cli test`
- [x] **M16.3** Import specifiers with a query or loader suffix (`./a.md?raw`, `./w.ts?worker`) resolve to their file instead of counting as unresolved · P1 · S
  - accept: a fixture importing `./a.md?raw` has no unresolved import; a missing `./b.md?raw` is still unresolved
  - verify: cmd `pnpm --filter @gpm/extractor-ts test`
- [x] **M16.4** Unused files from a knip 5 JSON report (a top-level `files` list; knip 6 nests them per issue and already worked) become `dead-code/unused-file` findings · P2 · S
  - depends: M7.2
  - accept: a report captured from knip 5.88 yields its unused file as a finding with file evidence; knip 6 reports are unchanged
  - verify: cmd `pnpm --filter @gpm/analysis test`
- [x] **M16.5** A schema name exported by two packages no longer makes both contract packages; the package the DTO imports the schema from wins · P2 · M
  - depends: M10.4
  - accept: a fixture where two packages export the same schema name marks only the imported one as the contract package
  - verify: cmd `pnpm --filter @gpm/extractor-ts test`

### M7: Quality metrics and dead code
size: L
delivers: size/complexity metrics, treemap, unused exports, barrel analysis, instability metrics
problem: spot maintainability risks beyond dependency structure
exit: M7.2 first; the rest is outline, break into tasks when M14 is done
limits: heuristic findings are labelled with assurance and limits
detail: outline

- [ ] **M7.1** Outline: deterministic metrics first, then dead-code heuristics · P2 · L
- [x] **M7.2** Ingest knip JSON output as findings (rule `dead-code/*`, assurance heuristic, evidence file and line); no own detector · P2 · M
  - depends: M6.1
  - accept: a real `knip --reporter json` result yields heuristic `dead-code/unused-file|unused-export|unused-type|unused-dependency` findings with file and line evidence; `--knip <file>` adds them to `findings`, `check`, `baseline update` and `report`; a missing or non-knip file exits 2
  - verify: cmd `pnpm --filter @gpm/analysis test`
  - verify: cmd `pnpm --filter @gpm/cli test`

### M8: Git history
size: L
delivers: hotspots (churn × complexity), change coupling, PR impact reports
problem: find where risk concentrates over time
exit: outline only
detail: outline

- [ ] **M8.1** Outline: git log ingestion, hotspot view, change coupling · P2 · L

### M9: Findings workflow and export
size: M
delivers: suppressions with a reason and a required expiry in `gpm.suppressions.json`, `gpm suppress`, SARIF 2.1.0 export and an opt-in code-scanning upload in the Action
problem: manage findings over time without losing evidence
observable: `gpm suppress <id> --reason ...` keeps a finding out of the gate until its expiry; `gpm check --sarif out.sarif` writes a file GitHub code scanning accepts
exit: M9.1 to M9.6 done
limits: no regressed state; annotations are the suppression reason only (model-written ones are M15)
detail: full

- [x] **M9.1** Design: suppression file, expiry rule, gate behaviour and SARIF mapping recorded in ADR 0007 · P1 · S
  - accept: ADR 0007 and the findings model describe the file, the gate, `gpm suppress` and the SARIF mapping
  - verify: file `docs/adr/0007-suppressions-and-sarif.md`
  - docs: docs/adr/0007-suppressions-and-sarif.md
- [x] **M9.2** Suppressions file schema and loader: required expiry at most 365 days after `since`, invalid file is an error · P1 · S
  - depends: M9.1
  - accept: schema rejects a missing or too-late expiry; a missing file is normal, a damaged one gives no verdict
  - verify: cmd `pnpm --filter @gpm/model test`
  - verify: cmd `pnpm --filter @gpm/analysis test`
- [x] **M9.3** Gate with suppressions: active ones never fail, expired ones count as new, list expiring within 14 days and unused entries, in text and `--json` · P1 · M
  - depends: M9.2
  - accept: fixtures for active, expired, expiring-soon and unused; the date is passed in
  - verify: cmd `pnpm --filter @gpm/analysis test`
  - verify: cmd `pnpm --filter @gpm/cli test`
- [x] **M9.4** `gpm suppress <finding-id|fingerprint> --reason --expires --by` adds or renews one entry and keeps the file sorted · P2 · S
  - depends: M9.2
  - accept: adding twice renews in place; an unknown finding exits 2; an expiry beyond a year is refused
  - verify: cmd `pnpm --filter @gpm/cli test`
- [x] **M9.5** `gpm check --sarif <file>`: SARIF 2.1.0 with rules, locations, partial fingerprints, baseline state and accepted suppressions · P1 · M
  - depends: M9.3
  - accept: output matches the mapping in ADR 0007 and passes a structural check of the SARIF 2.1.0 fields GitHub reads
  - verify: cmd `pnpm --filter @gpm/cli test`
- [x] **M9.6** Action input `sarif-upload` writes and uploads SARIF to code scanning; documented with the needed permission · P2 · S
  - depends: M9.5
  - accept: off by default; when on, the upload step runs even when the gate fails
  - verify: cmd `pnpm test:action`

### M10: Framework extractors
size: L
delivers: Prisma schema entities, NestJS module graph and DSM, then API surface, CRUD ownership and endpoint-by-guard matrices, Zod contract drift; the second real extractor triggers the extractor plugin interface
problem: relate code structure to APIs and data
exit: every task above is done and verified; a scan of a NestJS and Prisma repository (Finally, read-only) reports its module graph, endpoints, guards, data access, contract wiring and contract fields without running its code; each framework fact carries provenance and what could not be read is a limitation
detail: full

- [x] **M10.1** Prisma schema extractor and entity-relationship diagram in the report; extract the plugin interface only now · P2 · M
  - depends: M3.4
  - accept: on a fixture schema, models, fields and foreign-key relations (with cardinality and source line) are in the snapshot; the report gets a data-model section with a diagram, a relation table and a field table per model; a schema that cannot be parsed is a limitation; `Extractor` is a plain interface with the Prisma extractor as its second implementation
  - verify: cmd `pnpm --filter @gpm/extractor-ts test`
  - verify: cmd `pnpm --filter @gpm/report test`
  - verify: cmd `pnpm --filter @gpm/cli test`
  - docs: docs/adr/0006-additional-extractors-and-prisma.md
- [x] **M10.2** NestJS module graph and module DSM from `@Module` decorators via the compiler API; `forwardRef` edges flagged; dynamic modules listed as unresolved · P2 · L
  - depends: M10.1
  - accept: on a fixture, every `@Module` class is an entity and every module in an `imports` list is an `imports_module` edge with its source line, resolved through the type checker (re-exports and tsconfig path aliases included); `forwardRef(() => X)` edges are flagged, `X.forRoot()` imports are flagged dynamic and listed as limitations, anything else in `imports` is a limitation; the report gets a module graph, a module matrix and a table of flagged imports
  - verify: cmd `pnpm --filter @gpm/extractor-ts test`
  - verify: cmd `pnpm --filter @gpm/report test`
  - verify: cmd `pnpm --filter @gpm/cli test`
  - docs: docs/architecture/graph-model.md
- [x] **M10.3** API surface map: endpoints from `@Controller` and route decorators with full path, handler, line and effective guards, grouped by module · P2 · M
  - depends: M10.2
  - accept: on a fixture, every route-decorated method is an `endpoint` entity with HTTP method, path (global prefix read from a literal `setGlobalPrefix`, controller path and method path joined, params as written), handler name, source line and its module; a computed prefix or `@Version` is a limitation; the report gets a collapsed table grouped by module and controller with a count per module
  - verify: cmd `pnpm --filter @gpm/extractor-ts test`
  - verify: cmd `pnpm --filter @gpm/report test`
  - docs: docs/architecture/graph-model.md
- [x] **M10.4** Contract wiring report: the chain from each endpoint to its DTO class and contract schema (`createZodDto`, `@ZodSerializerDto`), read statically · P3 · M
  - depends: M10.3
  - accept: on a fixture, each endpoint lists the DTO and contract schema validating its response, body and query; endpoints with no response DTO, body or query parameters that are not a DTO class, contract schemas no DTO wraps and DTO classes no endpoint uses are listed as plain facts; coverage per module is the share of endpoints with all three validated; each contract schema shows which client packages import it and how many endpoints share it; anything built other than `createZodDto(x)` is a limitation; the report section appears only when `createZodDto` is found; no run-time import of project code, no finding is added
  - verify: cmd `pnpm --filter @gpm/extractor-ts test`
  - verify: cmd `pnpm --filter @gpm/report test`
  - docs: docs/architecture/graph-model.md
- [x] **M10.7** Contract fields against Prisma columns, with a configured contract-to-model mapping; heuristic, report only · P3 · L
  - depends: M10.4
  - accept: on a fixture, a contract maps to a Prisma model through `contracts.models` in `gpm.config.json` or the `fooSchema` to `Foo` convention (configured wins; a mapping to a model that does not exist is a limitation); the `z.object` shape is read statically with `extend`, `pick`, `omit` and `partial` followed, and a shape that cannot be read (spreads, `merge`) is a limitation when the contract is mapped; the report compares fields by name and says matches, not in the model, kind differs (Decimal may be a string, dates may be strings) and required here but optional in the model, lists model fields the contract omits, and states that this is a heuristic; no finding is added
  - verify: cmd `pnpm --filter @gpm/model test`
  - verify: cmd `pnpm --filter @gpm/extractor-ts test`
  - verify: cmd `pnpm --filter @gpm/report test`
  - docs: docs/architecture/graph-model.md
- [x] **M10.5** Module-by-table CRUD matrix: `db.<model>.<op>` calls attributed to the module whose directory holds the file · P2 · M
  - depends: M10.3
  - accept: on a fixture, each Prisma call becomes a module-to-`db_model` edge with C, R, U or D (`upsert` is C and U) and source evidence, marked inferred and heuristic; raw SQL is a limitation, not an access; the report gets a matrix (rows by module layer, columns by how many modules touch the table) and a note listing tables written by more than one module
  - verify: cmd `pnpm --filter @gpm/extractor-ts test`
  - verify: cmd `pnpm --filter @gpm/report test`
  - docs: docs/architecture/graph-model.md
- [x] **M10.6** Endpoint-by-guard view: effective guards per endpoint (global `APP_GUARD`, class and method `@UseGuards`, `@Public()` opt-out) · P3 · S
  - depends: M10.3
  - accept: on a fixture, each endpoint lists its effective guards; the report shows a grid only when guard sets differ and otherwise a list of exceptions (public endpoints, endpoints with extra guards), stated as facts and not as defects
  - verify: cmd `pnpm --filter @gpm/extractor-ts test`
  - verify: cmd `pnpm --filter @gpm/report test`

### M11: Roadmap evidence links and write-back
size: M
delivers: task → file/test links with link-rot checks; decision on validated write-back to `roadmap.md`
problem: connect declared work to its implementation evidence
exit: outline only
detail: outline

- [ ] **M11.1** Outline: `files:`/`tests:` keys, link-rot lint, write-back design · P2 · M

### M15: Agent access and annotations
size: M
delivers: a read-only MCP server over snapshots and findings; optional, opt-in annotations written by a model
problem: let coding agents and humans query the graph with evidence, without a model in the default path
observable: `gpm mcp` answers `neighbors`, `path`, `impact`, `findings` and `diff` over stdio from the last saved snapshot, with evidence locations on every item
exit: M15.1 done; M15.2 stays an outline until OD9 is answered
limits: read-only over the last saved snapshot (ADR 0008); annotations are never part of scan, diff, check or report; they only reference IDs present in the snapshot and are tagged `provenance=llm`
detail: outline

- [x] **M15.1** Read-only MCP server `gpm mcp` with tools `neighbors`, `path`, `impact`, `findings`, `diff`, each returning evidence locations (ADR 0008) · P2 · M
  - accept: the five tools answer from `.gpm/snapshots/latest.json` without scanning or writing; a missing snapshot is an error naming `gpm scan`; answers carry the content hash and a stale flag; lists are capped and say so; findings match `gpm check`
  - verify: cmd `pnpm --filter @gpm/cli test -- mcp`
- [ ] **M15.2** Outline: opt-in annotations (module summaries, plain-language finding explanations, PR narrative), cached by input hash, regenerated only for changed nodes · P3 · M
  - depends: M15.1
  - status: blocked
  - blocked: waiting on OD9

### M12: Verification states and display
size: M
delivers: Declared/Verified/Failed/Stale task states derived from `.gpm/verification.json`, shown in the roadmap viewer
problem: see at a glance which ticked tasks are actually proven
observable: the viewer shows a state badge per task, counts and filters by state, and each check's latest result; CI runs `gpm verify --done`
exit: M12.1 to M12.3 done
detail: full

- [x] **M12.1** Derived task state with the freshness rule from ADR 0003, one fixture per state · P2 · M
  - accept: `deriveTaskState` returns declared, failed, stale, verified and verify-ready from one fixture each; the rule is written in ADR 0003 and roadmap-integration
  - verify: cmd `pnpm --filter @gpm/roadmap test`
  - docs: docs/architecture/roadmap-integration.md
- [x] **M12.2** Roadmap viewer: state badges, filter by state, per-check results · P2 · S
  - depends: M12.1
  - accept: every state renders with its own word, symbol and border, not colour alone; the overview counts and filters tasks by state; the task page shows each check's latest result, its age and output; the server only reads `.gpm/verification.json`
  - verify: cmd `pnpm --filter @gpm/web test`
  - verify: cmd `pnpm --filter @gpm/cli test`
- [x] **M12.3** Add real `verify:` checks to completed tasks and run them in CI · P2 · S
  - depends: M12.1
  - accept: every ticked task has a `verify:` check (lint `done-without-verify` is clean); `gpm verify --done` runs in CI on Ubuntu and fails the build when a ticked task's check fails; identical checks run once per run; lint warns about ticked tasks that are Failed or Stale
  - verify: cmd `pnpm --filter @gpm/cli test`
  - verify: file `.github/workflows/ci.yml`

### M13: Interactive explorer
size: L
delivers: search, ego graph with blast radius, interactive package matrix, URL-held selection and dense-graph handling in the web app, on top of the snapshot and findings the report already uses
problem: the static report shows packages, not files, cannot search 2,000 entities, and cannot answer "what does this file touch" or follow a finding across views without the CLI or MCP server
observable: `gpm serve` has an Explore section: ⌘K finds any package, file, finding or task; an entity page shows its ego graph with depth control and blast radius; a finding opens on the graph and on its source lines; the URL restores every selection
exit: M13.1 to M13.6 done; the selection target from OD2 measured on the Goldilocks snapshot
detail: full

- [x] **M13.1** Entity registry and search (⌘K) over packages, files, findings, tasks · P2 · M
  - accept: the server answers `/api/explore/entities` from `.gpm/snapshots/latest.json` (read-only, never scans; snapshot hash and `stale` flag as in ADR 0008; a clear empty state when no scan exists); ⌘K or Ctrl+K opens a keyboard-only search dialog that ranks exact ID, then path or name prefix, then substring, over packages, files, findings and roadmap tasks; choosing a result opens its page (an entity page with kind, path, package, findings and direct imports in both directions, or the task page); under 50 ms per keystroke on the Goldilocks registry
  - verify: cmd `pnpm --filter @gpm/web test`
  - verify: cmd `pnpm --filter @gpm/cli test`
  - docs: docs/adr/0009-explorer-graph-library.md
- [x] **M13.2** Ego graph with direct dependencies, dependents and transitive blast radius, depth control · P2 · M
  - depends: M13.1
  - accept: the entity page draws a Cytoscape ego graph with positions from a pure ranked-layer layout (dependents left, focus, dependencies right; same input, same positions); depth 1 to 3 and direction (both, in, out) controls; a blast-radius toggle highlights `impactOf` and lists the affected files and packages; over 300 nodes the view collapses by package before drawing; every node is reachable from a list as well as the canvas
  - verify: cmd `pnpm --filter @gpm/analysis test`
  - verify: cmd `pnpm --filter @gpm/web test`
- [ ] **M13.3** Interactive package and folder matrix with drill-down to import evidence · P2 · M
  - depends: M13.1
  - accept: a matrix page with packages or top folders on both axes, counts per cell, keyboard navigation and no colour-only encoding; selecting a cell lists the import edges behind it with file, lines and import kind; a cycle cell is marked with a word and a symbol as well as the accent
  - verify: cmd `pnpm --filter @gpm/web test`
- [x] **M13.4** Selection held in the URL; breadcrumbs; finding to graph to file navigation · P2 · M
  - depends: M13.2
  - accept: entity, depth, direction, blast radius and matrix cell are URL search params, so reload and back restore the view; breadcrumbs show the path taken; a finding opens on the graph with its edges marked and lists its evidence as file and lines; the e2e suite covers search to entity to finding to back
  - verify: cmd `pnpm --filter @gpm/web test`
  - verify: cmd `pnpm test:e2e`
- [ ] **M13.5** Dense-graph handling: collapse by package or directory, edge filtering, stable layout seed · P2 · M
  - depends: M13.2
  - accept: compound nodes collapse and expand by package or directory; edges filter by kind (static, dynamic, re-export, type-only, framework edges); the layout is deterministic across reloads; selecting a node responds within 100 ms on the Goldilocks snapshot collapsed by package, measured and written into ADR 0009
  - verify: cmd `pnpm --filter @gpm/web test`
  - docs: docs/adr/0009-explorer-graph-library.md
- [x] **M13.6** Link roadmap tasks to graph context where a task names an entity · P2 · S
  - depends: M13.1
  - accept: a task whose text or `verify: file` names a path or ID in the snapshot links to that entity page; the entity page lists the tasks that name it; unknown names stay plain text
  - verify: cmd `pnpm --filter @gpm/web test`

## Open decisions

- [x] **OD1** CI host: GitHub Actions; the repository is on GitHub and becomes public once the Action is proven (blocks M0.4 and M6.4)
  - blocks: M0.4
- [x] **OD2** Agree performance targets (proposed values in section 3). Measured 2026-10-18: scanning Finally (351 files, 10 packages) takes about 4 to 5 s cold; this repo (113 files) under 1 s
  - blocks: M13.5
- [x] **OD3** Graph library: Cytoscape.js, with positions computed by gpm; Sigma.js only above 5,000 nodes after collapsing (spike on the Goldilocks snapshot, [ADR 0009](docs/adr/0009-explorer-graph-library.md), decided 2026-12-06)
  - blocks: M13.2
- [x] **OD4** Type-only cycles are warnings, value-level cycles are errors (implemented in the cycle detector, M3.6)
  - blocks: M3.6
- [x] **OD5** The baseline stores finding fingerprints and package dependencies only, no entity IDs and no timestamps; snapshots are untracked, one per commit plus `latest.json` (M6.2)
  - blocks: M6.2
- [x] **OD6** Licence: MIT (decided 2026-12-05)
  - blocks: M14.4
- [ ] **OD7** Trigger and plan for moving to TypeScript 7 once a stable programmatic API exists
- [x] **OD8** Name: keep "Graph Project Manager", CLI `gpm` (decided 2026-12-05)
  - blocks: M14.4
- [ ] **OD9** May tracked docs describe a model-based annotation feature as a product feature? The no-tool-traces rule is about development tooling, not product features; confirm before M15.2
  - blocks: M15.2
