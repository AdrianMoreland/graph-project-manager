# Graph Project Manager

A graph-driven codebase intelligence tool: one evidence-backed model of a codebase, explored through connected views (roadmap, dependency graph, matrix, findings), from architecture down to the import line.

**Status:** the scanner, cycle detector and static report work (milestone M3, see [roadmap.md](roadmap.md)).

- Plan, scope and milestones: [roadmap.md](roadmap.md)
- Architecture: [docs/architecture/overview.md](docs/architecture/overview.md)
- Engineering rules and workflow: [docs/ENGINEERING.md](docs/ENGINEERING.md)
- Decisions: [docs/adr](docs/adr/)

The tool manages its own development: its roadmap viewer reads `roadmap.md`, and it analyses its own repository once the scanner exists.

## Try it

```bash
pnpm install
pnpm turbo run build
pnpm gpm scan .          # read the repository
pnpm gpm report .        # write .gpm/report/index.html (open it in a browser)
pnpm gpm hook install    # keep the report current after every commit
pnpm gpm baseline update # accept today's findings (commit gpm.baseline.json)
pnpm gpm check           # exit 1 on findings that are not in the baseline (use in CI)
pnpm gpm serve           # roadmap viewer at http://127.0.0.1:4747
```
