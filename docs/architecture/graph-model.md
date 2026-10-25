# Graph model

The shared typed model behind every view. Language-neutral by design: nothing here is TypeScript-specific except the `extractor` field value. Zod schemas in `packages/model` are authoritative; this file explains intent. Only the **MVP subset** is implemented first; the rest is the reserved extension space.

## Provenance (on every entity, edge and metric)

| Field | Values | Meaning |
|---|---|---|
| `origin` | `declared` · `inferred` · `observed` · `reported` · `unknown` | declared in config/docs/manifests · derived from source · seen at runtime · imported from an external tool · not established |
| `assurance` | `deterministic` · `heuristic` | whether a re-run of the same input must give the same answer by construction, or the result is a judgement |
| `extractor` | string + version | e.g. `ts-imports@0.1.0` |
| `evidence[]` | see below | where the claim comes from |

An import statement resolved by the compiler is `origin: inferred`, `assurance: deterministic`. A `package.json` dependency is `origin: declared`. Runtime-derived edges (`observed`) and tool results (`reported`) are never merged into the same edge as static ones; they are separate edges that may reference the same pair of entities.

## Evidence

```
Evidence = {
  kind: 'source-range' | 'manifest-entry' | 'tool-output' | 'runtime-span',
  file: RepoPath,                 // POSIX, relative to repo root
  range?: { startLine, startCol, endLine, endCol },   // 1-based lines
  revision: string,               // git commit or 'working-tree'
  text?: string                   // short excerpt only (max 200 chars), optional
}
```

Snapshots keep ranges and at most a short excerpt. The static report embeds a few lines of source per evidence item, read at scan time, so it stays correct for the revision it describes ([ADR 0005](../adr/0005-static-report-first.md)); an interactive viewer would read the revision on demand and warn when the file has changed.

## Entities

| Entity | MVP | Identity (stable ID) | Notes |
|---|---|---|---|
| Repository | yes | `repo:<name>` | root path, VCS info |
| Snapshot | yes | `snap:<revision>:<n>` | revision, dirty flag, tool versions, schema version, limitations, counts |
| Package | yes | `pkg:<package name>` (fallback `pkg:<relative dir>`) | workspace package |
| Directory | no (reserved) | `dir:<repo-relative path>` | not emitted yet: a file's package is its `package` field |
| File | yes | `file:<repo-relative path>` | language, size, project (tsconfig) membership |
| ExternalPackage | yes | `ext:<package name>` | npm dependency, no internals |
| Symbol, Class, Function, Method | no (reserved) | `sym:<file path>#<qualified name>` | needs type-aware extraction |
| NestModule | yes (M10.2) | `nest:<file path>#<class name>` | a class decorated with `@Module`, with the line of the class |
| Endpoint | yes (M10.3) | `endpoint:<file>#<class>.<handler>:<METHOD> <path>` | a route handler of a `@Controller` class: method, full path (a literal global prefix, controller path and method path; parameters as written), handler, line, and the module that lists the controller (null when none does). `guards` lists the global (`APP_GUARD`), class and method `@UseGuards` names and `public` marks `@Public()`. A computed path shows as `(computed)` and a computed prefix, `@Version` or `enableVersioning` is a limitation |
| Dto, Contract | yes (M10.4) | `dto:<file>#<class>`, `contract:<file>#<name>` | a class built with `createZodDto(schema)` and the identifier it wraps (null when built another way: a limitation); a contract is an exported `z.`-rooted const in a package whose schemas some DTO wraps, with the client packages that import it by name. An endpoint carries the DTO ids of its response (`@ZodSerializerDto`), body and query, and `rawInputs` for a `@Body()` or `@Query()` typed otherwise. Read from source, nothing is run. A contract also carries its `z.object` fields (`shape`) when they can be read, and `model` with `mapping` (`configured` from `contracts.models` in `gpm.config.json`, or `convention`: `fooSchema` to `Foo`) for the report's heuristic field comparison |
| Route, ApiContract | no | | M10 |
| DbModel | yes (M10.1) | `db:<model name>` | a model declared in a Prisma schema, with its fields; the schema file is its `path` ([ADR 0006](../adr/0006-additional-extractors-and-prisma.md)) |
| Table, Column, Index, Constraint | no | | M10 |
| Test, TestSuite, CoverageRecord | no | | later |
| Commit, PullRequest, Deployment, WorkItem | no | `commit:<sha>` | M8 |
| Trace, Span, QueryObservation | no | | later (runtime) |
| RoadmapMilestone, RoadmapTask, RoadmapDecision | parsed separately in M1 | `M3`, `M3.4`, `OD1` | declared; do not need a snapshot |
| Finding, Rule, Metric | findings yes | see [findings-model](findings-model.md) | |

ID rules: POSIX separators, no leading `./`, case preserved, Unicode NFC. IDs are derived from content that the repo itself defines, never from counters, so two scans of the same tree give the same IDs. A moved file gets a new ID (remove + add) until rename tracking is added; this is a documented limitation, not a bug.

## Relationships

| Relation | Direction | MVP | Origin | Extraction | Notes |
|---|---|---|---|---|---|
| `contains` | Repository→Package→Directory→File | no (reserved) | inferred | filesystem + workspace config | tree, no cycles |
| `imports` | File→File or File→ExternalPackage | yes | inferred | TS compiler API | attributes: `kind` (static, reexport, dynamic-literal, require), `typeOnly`, evidence |
| `depends_on` (declared) | Package→Package or Package→ExternalPackage | yes | declared | package.json | `dev`, `peer`, `prod` kind |
| `depends_on` (derived) | Package→Package | yes | inferred | aggregate of `imports` | count + sample evidence; compared with declared one for drift (V1) |
| `relates_to` | DbModel→DbModel | yes (M10.1) | declared | Prisma schema | from the model holding the foreign key to the model it references; attributes: `field`, `cardinality` (`many-to-one`, `one-to-one`, `many-to-many`), `optional`; implicit many-to-many is one edge from the model that sorts first |
| `imports_module` | NestModule→NestModule | yes (M10.2) | inferred | TS compiler API, type checker | from a module to each module in its `imports` list; attributes: `forwardRef` (written as `forwardRef(() => X)`), `dynamic` (`X.forRoot(...)`: the base module is drawn, what the call adds at run time is a limitation); modules outside the repository are not drawn |
| `accesses` | NestModule→DbModel | yes (M10.5) | inferred, heuristic | `db.<model>.<operation>(...)` calls | attribute `ops`: C create, R read, U update, D delete (`upsert` is C and U); each call is evidence. A call belongs to the module whose folder holds the file (the deepest; a module whose folder contains other modules' folders, usually the root module, does not count), so this is a judgement and not a trace of who calls whom. Raw SQL, files outside every module folder and test files are not attributed |
| `exposes` | Package→File | M5 | declared | package.json `exports`/`main` or config `public-api` | defines public API for deep-import rule |
| `violates` | Finding→Entity | M3 | inferred | detector | |
| `supported_by` | Finding→Evidence | M3 | n/a | detector | embedded, not an edge in storage |
| `tests`, `reads`, `writes`, `owns`, `calls`, `implements`, `injects`, `consumes`, `observed_during`, `changed_by` | | no | | | reserved names; semantics written when the milestone starts |
| `requires`, `blocks`, `implements_feature`, `validated_by` | | M1 (as `depends`) / M11 | declared | roadmap | roadmap graph kept separate until M11 |

Every edge: `{ id, type, from, to, origin, assurance, extractor, attributes, evidence[] }`. Edge ID = hash of `(type, from, to, discriminator)` where the discriminator separates kinds of import between the same two files.

## Snapshot

```
Snapshot = {
  schemaVersion, id, repository, revision, dirty: boolean,
  createdAt, tool: { name, version, typescript: version },
  entities: Entity[], edges: Edge[],
  limitations: { file?, reason, stage, count }[],
  coverage: { filesScanned, filesSkipped, importsResolved, importsUnresolved },
  contentHash   // over entities/edges/limitations only
}
```

Ordering is deterministic (sorted by ID). Schema changes bump `schemaVersion`; readers reject unknown major versions with a clear message and never guess.

## Cross-snapshot matching

Entities match by stable ID; edges by edge ID. A finding matches by fingerprint ([findings-model](findings-model.md)). Moves and renames: not matched in MVP (see above). Layout stability in the compare view is achieved by seeding positions from the baseline, not by the model.

## Metrics

Deferred (M7). Reserved shape: `{ entityId, name, value, unit, origin, assurance, snapshot }`. A metric is never a finding by itself.

## Invariants (tested)

1. Every edge endpoint exists as an entity, or the edge is dropped and a limitation is recorded.
2. Every `imports` edge has at least one source-range evidence whose range, resolved against the revision, contains the specifier text.
3. `contains` forms a tree.
4. Re-scan of the same revision yields the same `contentHash`.
5. No edge mixes origins: static and runtime facts about the same pair are separate edges.
