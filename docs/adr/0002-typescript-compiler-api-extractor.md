# 0002 Own import extractor on the pinned TypeScript 6.x compiler API

status: accepted · 2026-10-18

## Context
The first language is TypeScript/JavaScript. The extractor needs exact module resolution (path aliases, project references, workspace packages) and source ranges for evidence. TypeScript 7 is the native (Go) compiler; as of the research for this decision (July 2026 reports) its stable programmatic API was not available and expected around 7.1, and wrappers built on the classic API such as ts-morph were reported not to work on 7.0. dependency-cruiser offers a ready import graph with its own rule engine but not our identity, provenance or evidence model.

## Decision
Write a small extractor that uses the `typescript` 6.x compiler API directly, pinned. Do not depend on ts-morph. Use dependency-cruiser only as a test oracle (devDependency). Keep the extractor behind the language-neutral snapshot format so another extractor can replace it.

## Consequences
- The repo pins TypeScript 6.x for tooling and for the extractor; the analysed repositories may use any TypeScript version.
- If a stable TS 7 API appears, migrating the extractor is a contained task; trigger and plan are tracked as OD7.
- `@typescript/typescript6` (the compatibility package) is the fallback if 6.x stops installing alongside 7 in the workspace.
- We own resolution edge cases; the oracle tests and recorded limitations are how we find them.
