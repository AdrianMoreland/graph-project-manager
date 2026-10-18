# 0004 Language-neutral graph model with provenance on every fact

status: accepted · 2026-10-18

## Context
The first extractor targets TypeScript, but the product will add frameworks, data sources and possibly languages, and must never present a heuristic as a proven defect. Declared, inferred, observed and reported facts about the same entities must not be conflated.

## Decision
Define entities and relationships independent of any language. Every entity, edge, metric and finding carries `origin` (declared, inferred, observed, reported, unknown), `assurance` (deterministic, heuristic), the producing extractor and evidence. Static and runtime facts are separate edges. Implement only the subset the current milestone needs; reserve names for the rest.

## Consequences
- Each extractor and detector must fill provenance honestly; tests check it.
- Views can filter and label by origin and assurance.
- Adding a second language or a runtime source adds extractors, not new core types.
- Stable IDs are path-based in the MVP, so moves appear as remove + add until rename tracking is designed.
