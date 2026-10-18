# Graph Project Manager

A graph-driven codebase intelligence tool: one evidence-backed model of a codebase, explored through connected views (roadmap, dependency graph, matrix, findings), from architecture down to the import line.

**Status:** M0 (workspace skeleton) done; next is M1, see [roadmap.md](roadmap.md).

- Plan, scope and milestones: [roadmap.md](roadmap.md)
- Architecture: [docs/architecture/overview.md](docs/architecture/overview.md)
- Engineering rules and workflow: [docs/ENGINEERING.md](docs/ENGINEERING.md)
- Decisions: [docs/adr](docs/adr/)

The tool manages its own development: its roadmap viewer reads `roadmap.md`, and it analyses its own repository once the scanner exists.
