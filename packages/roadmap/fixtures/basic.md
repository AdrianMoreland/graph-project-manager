# Fixture roadmap

Prose outside the parsed sections is ignored. Even a task-looking line:
- [ ] **M9.9** Not parsed because it is outside the Milestones section

## Milestones

### M0: Skeleton
size: S
stage: first executable version
delivers: a green monorepo
exit: full check passes
detail: full

- [x] **M0.1** Workspace · P0 · S
  - accept: install succeeds
  - verify: cmd `pnpm install --frozen-lockfile`
- [ ] **M0.2** Tooling with a · in the title · P1 · M
  - depends: M0.1
  - accept: lint and tests run
  - verify: cmd `pnpm turbo run lint test`
  - verify: file docs/ENGINEERING.md
  - docs: docs/ENGINEERING.md, docs/adr/0001.md

### M1: Viewer
size: L
detail: outline

- [ ] **M1.1** Plain title without priority or size
  - status: blocked
  - blocked: waiting for OD1
  - depends: M0.2, OD1
- [ ] **M1.2** Analysis-dependent checks · P2
  - verify: finding-absent cycles/file
  - verify: check
  - status: in-progress

## Notes

Ignored section.

## Open decisions

- [ ] **OD1** Pick a CI host
  - blocks: M0.2, M1.1
  - docs: docs/adr/0001.md
- [x] **OD2** Name the thing
