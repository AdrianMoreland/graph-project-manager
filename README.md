# Graph Project Manager

A graph-driven codebase intelligence tool: one evidence-backed model of a codebase, explored through connected views (roadmap, dependency graph, matrix, findings), from architecture down to the import line.

**Status:** usable. It scans a TypeScript monorepo, finds import cycles and rule violations, writes a static report, keeps a baseline and gates CI with `gpm check`. Next steps and open items are in [roadmap.md](roadmap.md).

- Plan, scope and milestones: [roadmap.md](roadmap.md)
- Architecture: [docs/architecture/overview.md](docs/architecture/overview.md)
- Engineering rules and workflow: [docs/ENGINEERING.md](docs/ENGINEERING.md)
- Decisions: [docs/adr](docs/adr/)

The tool manages its own development: its roadmap viewer reads `roadmap.md`, and it analyses its own repository (`gpm check` runs in CI).

## Try it

```bash
pnpm install
pnpm turbo run build
pnpm gpm scan .          # read the repository
pnpm gpm report .        # write .gpm/report/index.html (open it in a browser)
pnpm gpm hook install    # keep the report current after every commit
pnpm gpm baseline update # accept today's findings (commit gpm.baseline.json)
pnpm gpm check           # exit 1 on findings that are not in the baseline (use in CI)
pnpm gpm suppress <finding-id> --reason "..." --expires 2027-03-01
                         # accept one finding on purpose until a date (commit gpm.suppressions.json)
pnpm gpm check --sarif gpm.sarif  # also write SARIF 2.1.0 for code scanning
pnpm gpm serve           # roadmap viewer and code explorer at http://127.0.0.1:4747 (Ctrl+K searches)
pnpm gpm mcp             # read-only MCP server over stdio (neighbors, path, impact, findings, diff)
```

### Agent access (MCP)

`gpm mcp [path] [--out dir] [--knip file]` answers questions about the last saved scan over the Model Context Protocol: `neighbors`, `path`, `impact`, `findings` and `diff`. Every edge and finding carries the file and lines that prove it. It never scans or writes; run `gpm scan` first, and each answer says `stale: true` when files changed since. Register it with an MCP client as the command `node <gpm>/packages/cli/dist/index.js mcp <repo>`. See [ADR 0008](docs/adr/0008-read-only-mcp-server.md).

## In GitHub Actions

```yaml
permissions:
  contents: read
  pull-requests: write    # the summary comment
  security-events: write  # only with sarif-upload
steps:
  - uses: actions/checkout@v4
  - uses: AdrianMoreland/graph-project-manager/action@main
    with:
      sarif-upload: 'true'  # optional: findings in code scanning; private repos need GitHub Advanced Security
```

## Licence

MIT, see [LICENSE](LICENSE).
