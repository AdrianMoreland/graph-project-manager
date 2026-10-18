# Architecture overview

One shared, evidence-backed model of a codebase, explored through several connected views. This file is the entry point; details live in [graph-model](graph-model.md), [findings-model](findings-model.md) and [roadmap-integration](roadmap-integration.md). Scope and order of work: [roadmap.md](../../roadmap.md).

## Principles

1. **One model, many views.** Views never run their own analysis; they read the snapshot and the findings.
2. **Provenance on every fact.** Declared, inferred, observed, reported or unknown. Heuristics are labelled and never shown as proven.
3. **Honest coverage.** Anything not understood becomes a recorded limitation, with counts shown in the UI.
4. **Roadmap independent of analysis.** The roadmap viewer needs only `roadmap.md`.
5. **Smallest thing that works.** No database, plugin system or backend service until a milestone needs it.

## Components

| Component | Package | Responsibility |
|---|---|---|
| Model | `packages/model` | Zod schemas and inferred types: entities, relationships, evidence, snapshot, finding, roadmap, API shapes. Pure, no I/O |
| Roadmap | `packages/roadmap` | Parse and lint `roadmap.md`, run `verify:` checks, derive task state. No dependency on analysis |
| Extractor (TS) | `packages/extractor-ts` | Discover workspace, run the TypeScript compiler API, emit entities, edges, evidence and limitations |
| Analysis | `packages/analysis` | Graph operations (SCC, closure, DSM ordering, diff), detectors, rule engine, baseline lifecycle |
| Report | `packages/report` | Renders a snapshot and its findings into one self-contained HTML file: inline CSS, inline SVG diagrams (ranked package graph, package matrix, per-cycle diagrams), embedded source excerpts. Pure: same input, same bytes apart from the timestamp. See [ADR 0005](../adr/0005-static-report-first.md) |
| CLI | `packages/cli` | `gpm scan`, `report`, `hook install`, `findings`, `check`, `baseline`, `diff`, `verify`, `roadmap lint`, `serve` |
| Server | in `packages/cli` until it needs its own package | Loopback read-only JSON API, SSE reload, static SPA, source-evidence reads |
| Web | `apps/web` | React SPA: roadmap viewer and task graph. The analysis views are delivered by the static report first; an interactive explorer comes later (M13) |
| Fixtures | `fixtures/` | Small repos plus committed expected snapshots/findings (golden) |

Allowed dependency direction: `model` ← `roadmap`, `analysis`, `extractor-ts` ← `report` ← `cli`. `web` depends on `model` only and reaches data over HTTP. This is also the first rule set the tool enforces on itself (M5.3).

## Data flow and pipeline

```mermaid
flowchart TD
  A[discover workspace: packages, tsconfig, gitignore] --> B[parse + resolve with TS compiler API]
  B --> C[normalise: entities, edges, evidence, limitations]
  C --> D[(snapshot JSON in .gpm/snapshots)]
  D --> E[detectors: cycles, boundary rules]
  E --> F[findings with fingerprints]
  F --> G[lifecycle vs gpm.baseline.json]
  G --> H[API + UI]
  G --> I[gpm check exit code]
```

Stages are pure functions of their input where possible: the same revision and config give the same snapshot content and the same findings. Timestamps and tool versions are recorded in snapshot metadata and excluded from content hashing.

## Snapshot lifecycle

1. `gpm scan` resolves the git revision (and a dirty flag), runs the extractor, writes `.gpm/snapshots/<revision>-<n>.json`.
2. Detectors run on the snapshot and write findings next to it (`.gpm/findings/…`) or into the same file (decided in M3.4).
3. `gpm baseline update` copies finding fingerprints into the tracked `gpm.baseline.json`.
4. `gpm diff A B` and the compare view match entities by stable ID.
5. Snapshots are disposable cache; only `gpm.baseline.json` and `roadmap.md` are tracked. Retention is OD5.

## Roadmap ingestion

`roadmap.md` is parsed on request by the server (cheap, file is small) and re-sent when the file changes. Verification results are a separate file written only by `gpm verify`. See [roadmap-integration](roadmap-integration.md).

## Error handling

- Per-file extraction failures are limitations (file, reason, stage), never aborts; the scan still completes.
- A scan that cannot find a tsconfig or workspace fails with a clear message and exit code 2.
- The UI shows parse issues, limitations and stale evidence in place; it never shows a blank page.
- `gpm check` distinguishes "findings found" (1) from "analysis incomplete or failed" (2).

## Security and privacy

- Offline by default. No telemetry. No network in the default path.
- Server binds 127.0.0.1, serves GET only, and has no endpoint that executes commands.
- `gpm verify` runs commands written in `roadmap.md` and is therefore terminal-only; treat `roadmap.md` like a package.json script section.
- The extractor skips `.env*` and respects `.gitignore`; snapshots hold paths and ranges, not source. The evidence viewer reads source on demand from git or the working tree and refuses paths outside the repo root.

## Performance and caching

- Targets are proposed in the roadmap (OD2) and measured in M3 on Finally.
- Initial design: one TS program per tsconfig project, files processed once, edges deduplicated. Incremental scanning is not built until measurements demand it; snapshot content hashing leaves room for it.
- UI: ego graph and collapsed views by default; DSM for dense relationships.

## Deployment model

Developer machine only: `pnpm gpm …` inside the repo, or a built `gpm` binary from `packages/cli` later. CI runs `gpm check`. A hosted or multi-user mode is out of scope; the portable snapshot format keeps that door open.

## Target repository layout

Created as milestones need them (M0 creates the first three):

```
packages/model  packages/cli  apps/web
packages/roadmap  packages/extractor-ts  packages/analysis
fixtures/         # golden fixture repos
docs/             # architecture, adr, notes, examples
roadmap.md  gpm.config.json  gpm.baseline.json
.gpm/             # untracked: snapshots, verification results
```

## Alternatives considered

Graph database, ts-morph, dependency-cruiser as the extractor, YAML roadmap, hosted architecture: see roadmap section 2 and the [ADRs](../adr/).
