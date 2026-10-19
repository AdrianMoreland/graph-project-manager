# 0006 Additional extractors: a small interface, Prisma first

status: accepted · 2026-10-19 · refines [0004](0004-language-neutral-model-with-provenance.md)

## Context
Until now one extractor fed the graph: the TypeScript import graph. The framework milestone (M10) adds facts that do not come from imports, starting with the database models declared in a Prisma schema. Two real sources now exist, which is the point at which a shared shape is worth writing down; a plugin system is not.

## Decision
- `Extractor` is a plain interface in `packages/extractor-ts`: an `id` and `extract({ root, exclude })` returning entities, edges and limitations. The TypeScript import extraction stays the base because it also provides coverage and the compiler version. `withExtractors` appends the contributions. The CLI holds a fixed list; nothing is loaded at run time and nothing is configurable (rule 9 of the engineering notes still holds).
- A Prisma schema becomes `db_model` entities (`db:<Model>`, with fields) and `relates_to` edges, drawn from the model that holds the foreign key to the model it references, so they read like imports. Implicit many-to-many relations become one edge between the two models. Provenance is `declared` / `deterministic`: the schema states these facts.
- The schema is read with `@mrleebo/prisma-ast` (MIT), a parser for the Prisma schema language, instead of a hand-written parser or Prisma's own engine package (which downloads binaries). A schema it cannot parse is a recorded limitation, not an error.
- Enums are not entities; a field keeps its type name. Views, composite types and multi-file `prismaSchemaFolder` details beyond reading every `*.prisma` file are out of scope for now.

## Consequences
- Snapshots gain two new shapes, additive: old snapshots stay valid and `schemaVersion` stays 1. Code that walks entities by type already ignores types it does not know.
- The report gets a data-model section when a snapshot has models.
- A second extractor that needs configuration or run-time loading would be the moment to revisit a plugin mechanism, with its own ADR.
