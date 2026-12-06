# Engineering notes

Rules for everyone working in this repo. Planning lives in [roadmap.md](../roadmap.md); design in [docs/architecture](architecture/overview.md); decisions in [docs/adr](adr/).

## Commands

Available once M0 is done (the roadmap tracks this):

```bash
pnpm install
pnpm turbo run typecheck lint test build   # the full check; the quality gate for every change
pnpm --filter @gpm/<package> test          # one package
pnpm test:action                           # tests of the GitHub Action scripts in action/ (from M14.4)
pnpm test:e2e                              # Playwright against a fixture roadmap (from M1.9); set GPM_E2E_CHANNEL=chrome to use an installed browser, or run `pnpm --filter @gpm/e2e exec playwright install chromium` once
pnpm gpm roadmap lint roadmap.md           # roadmap format check (from M1)
pnpm gpm serve [--out dir]                 # local UI: roadmap (from M1) and explorer over the last saved scan (from M13)
pnpm gpm verify --done                     # run ticked tasks' verify checks (CI does this; --all adds open tasks)
pnpm gpm scan .                            # read this repo into .gpm/snapshots/latest.json (from M3)
pnpm gpm report .                          # write .gpm/report/index.html, a static page (from M3)
pnpm gpm scan <repo> --out <dir>           # analyse a repository without writing anything into it (also findings, report, check)
pnpm gpm findings --knip knip.json         # add knip's dead-code results (knip --reporter json > knip.json); also on check, report, baseline update (from M7.2)
pnpm gpm hook install                      # regenerate the report after every commit (from M3)
pnpm gpm baseline update                   # accept today's findings; commit gpm.baseline.json (from M6)
pnpm gpm check                             # CI gate: exit 1 on findings not in the baseline (from M6)
pnpm gpm diff [--base-snapshot <file>]       # what changed since the committed baseline (packages) or a saved snapshot (files too) (from M14)
pnpm gpm pr-comment                        # markdown impact summary on stdout; never posts (from M14)
pnpm gpm mcp [path] [--out dir]            # read-only MCP server over stdio for agents, over the last saved scan (from M15)
```

`gpm.config.json` at the repository root can list `exclude` path prefixes (for example intentionally broken fixtures); a broken config stops the scan instead of being ignored. `contracts.models` maps a contract schema name to a Prisma model name for the report's field comparison (`{ "contracts": { "models": { "categorySchema": "Category" } } }`); without it `fooSchema` is compared with `Foo` when that model exists.

## Rules that hold everywhere

1. TypeScript strict, no `any`, ESM source. Prefer `unknown` plus Zod parsing at boundaries.
2. Every shape that crosses a boundary (snapshot file, finding, roadmap model, config, API request/response) is a Zod schema in `packages/model`. Producers and consumers use the same schema. Never redefine a shape locally.
3. Analysis code is pure where possible: same input, same output, no clock, no randomness, sorted output. Timestamps and tool versions live in metadata excluded from content hashes.
4. Paths in the model are POSIX, repo-relative, NFC-normalised. Convert at the edge (filesystem), never inside the model.
5. No heuristic is presented as proven. Every fact has provenance (`origin`, `assurance`); every detector has a declaration; unknown input becomes a recorded limitation, not silence.
6. The roadmap view must work with no analysis data. Roadmap code never imports analysis code.
7. Offline by default: no network calls, no telemetry, no third-party keys. Server binds 127.0.0.1 and has no endpoint that executes commands.
8. Do not read `.env*`; respect `.gitignore` when scanning.
9. No premature abstraction: add an interface when the second real implementation exists. No plugin system, database or backend service before a milestone requires it.
10. The report is a pure function of snapshot and findings: no clock inside renderers (the timestamp is passed in), sorted output, escaped text everywhere, no network, no JavaScript needed to read it. Diagrams follow the editorial diagram conventions: ranked layers, orthogonal connectors with a gap between label and line, at most two accent elements, a node budget with collapsing instead of hairballs.
11. Read-only references: other repositories used as test corpora are never modified.

## Testing

- Unit tests next to the code. Every detector, parser rule and lint rule has a positive and a negative fixture.
- Golden fixtures live in `fixtures/<name>/` with committed `expected.snapshot.json` and `expected.findings.json`. Changing an expectation is a reviewed diff with a reason in the commit message.
- Oracle tests compare import edges with dependency-cruiser (devDependency only).
- Reproducibility test: two scans of one revision give the same content hash.
- A bug fix starts with a failing test.
- Full strategy: roadmap section 9.

## Workflow for a task

1. Read `roadmap.md`; find the current milestone and the task; check `depends:` and the open decisions that block it.
2. Read the docs the task names and inspect the existing code before changing it.
3. For anything non-trivial, write a short plan (approach, files, tests, risks) before editing. If it changes architecture, write or amend an ADR first.
4. Implement a small vertical slice end to end; keep the app working after each step.
5. Add or update tests with the code, then run the targeted tests, then the full check.
6. Review your own diff for correctness, regressions, security and scope. Remove unrelated changes.
7. Update docs and ADRs that the change affects.
8. Update `roadmap.md` with a focused edit: tick the task only when its acceptance criteria are met, add or correct `verify:` lines, record new work as new tasks, blockers as `status: blocked`, questions as open decisions. Do not rewrite sections.
9. Run `pnpm gpm verify <ids>` for the task (from M2) and `pnpm gpm roadmap lint roadmap.md` (from M1).
10. Commit in small logical commits with a message that says what and why.
11. Report: what changed, what was tested and how, what remains, what is next.

Do not tick a task when tests fail or acceptance criteria are unverified. Do not expand scope silently: new ideas become tasks or decisions.

## Definition of done (every task)

- Acceptance criteria met and demonstrated by a test or a `verify:` check.
- Typecheck, lint, tests and build pass.
- No new unexplained `any`, skipped test or lint suppression.
- Docs and ADRs current; roadmap updated.
- Limitations introduced are written down (roadmap milestone `limits:` or a limitation entry).
- Working tree contains no unrelated changes.

## Definition of done (milestone)

All its tasks done and verified, its `exit:` condition true, its `run:` commands working from a clean clone, remaining limitations recorded.

## Toolchain (recorded in M0.5, 2026-10-18)

| Tool | Version | Why / note |
|---|---|---|
| Node | engines `>=22.12.0` | the development machine runs 22.12.0; the newest tool majors need 22.13+ or 22.18+ (eslint 10, tsup 9). Raise the floor and upgrade those tools when Node is upgraded to the active LTS |
| pnpm | 10.30.3 (`packageManager`) | workspaces; `onlyBuiltDependencies: [esbuild]` |
| TypeScript | 6.0.3, exact | [ADR 0002](adr/0002-typescript-compiler-api-extractor.md); `ignoreDeprecations: "6.0"` is set because tsup's declaration build still injects `baseUrl`. Remove it when tsup stops doing that |
| turbo | ^2.11.9 | task pipeline |
| tsup | ^8.5.1 | build; v9 needs Node 22.18+ |
| Vitest | ^5.0.5 | tests |
| Vite | ^8.3.4 | web build |
| Zod | ^4.6.7 | contracts |
| ESLint | ^9.39.5 + typescript-eslint ^8.71.2 | ESLint 10 needs Node 22.13+. typescript-eslint is the first line that supports TS 6, but it pulls `eslint-visitor-keys` 5 (Node 22.13+), so `pnpm-workspace.yaml` overrides it to `^4.2.1` (same API). Remove the override after the Node upgrade |
| Prettier | ^3.9.10 | single quotes, trailing commas, width 100 |
| Server | Hono + @hono/node-server | small, typed, runs on Node; routing, SSE and a hand-written static handler are all it is used for |
| Web | React 19, Vite, @vitejs/plugin-react | |
| Router | TanStack Router (code-based routes) | as in Finally; selection will live in the URL (M4) |
| Markdown in the UI | react-markdown + remark-gfm | renders linked docs without raw HTML |
| Oracle (devDependency of extractor-ts) | dependency-cruiser 17.2.0, exact | 17.3+ and 18 pull `watskeburt` 5/6, which need Node 22.13+. It only parses TypeScript below 6, so `pnpm-workspace.yaml` `packageExtensions` gives it its own `typescript` 5.9.3. Move to 18.x with the Node upgrade |
| Prisma schema parser (extractor-ts) | @mrleebo/prisma-ast 0.16.0, exact | [ADR 0006](adr/0006-additional-extractors-and-prisma.md); parses `*.prisma` files, a schema it cannot read becomes a limitation |
| DOM tests | jsdom 28.1 + Testing Library | jsdom 29+ needs Node 22.13+; raise with the Node floor |
| E2E (from M1.9) | Playwright | |

Exact resolved versions are in `pnpm-lock.yaml`.

## Dependencies

Prefer mature libraries over custom code when they meet the need and the licence is permissive. Record non-trivial choices in an ADR. Pin the TypeScript compiler (see [ADR 0002](adr/0002-typescript-compiler-api-extractor.md)); other tools use the current stable release recorded in the lockfile and in the table added in M0.5. Review updates monthly; run the full check and the oracle tests before accepting any compiler or parser upgrade.

## Git

Default branch `main`. Short-lived feature branches named by task (`m1-roadmap-parser`). Conventional, descriptive commit messages. Line endings are LF (`.gitattributes`). Generated output (`dist/`, `.gpm/`) is never committed; `gpm.baseline.json` is.

## ADRs

Write one when a decision is hard to reverse, surprising without context and the result of a real trade-off. File `docs/adr/NNNN-slug.md`, status, context, decision, consequences. Superseded ADRs stay with a pointer to their replacement.
