# Fixture roadmap for the end-to-end tests

## Milestones

### M0: Foundation
size: S
delivers: a working base
detail: full

- [x] **M0.1** Set up the workspace · P0 · S
  - accept: the workspace builds
  - verify: file roadmap.md
- [ ] **M0.2** Write the guide · P1 · M
  - depends: M0.1
  - accept: the guide explains how to start
  - docs: docs/guide.md
- [ ] **M0.3** Polish the tooling · P2 · S
  - depends: M0.1
  - accept: tooling is polished

### M1: Later work
size: M
detail: full

- [ ] **M1.1** Choose a host · P1 · S
  - accept: a host is chosen
  - status: blocked
  - blocked: waiting for OD1
- [ ] **M1.2** Deploy · P2 · S
  - depends: M0.2, M1.1
  - accept: it is deployed

## Open decisions

- [ ] **OD1** Which host to use
  - blocks: M1.1
