import { z } from 'zod';
import { repoPath } from './repo-path.js';

/** Provenance carried by every fact (docs/architecture/graph-model.md, ADR 0004). */
export const origin = z.enum(['declared', 'inferred', 'observed', 'reported', 'unknown']);
export const assurance = z.enum(['deterministic', 'heuristic']);

export const evidence = z.object({
  kind: z.literal('source-range'),
  file: repoPath,
  /** 1-based lines and columns. */
  startLine: z.number().int().min(1),
  startCol: z.number().int().min(1),
  endLine: z.number().int().min(1),
  endCol: z.number().int().min(1),
  /** The import statement as written, trimmed and cut to 200 characters. */
  text: z.string().max(200).optional(),
});

export const packageEntity = z.object({
  type: z.literal('package'),
  id: z.string().regex(/^pkg:/),
  name: z.string().min(1),
  /** Directory relative to the repository root, `.` for the root package. */
  dir: z.string().min(1),
});

export const fileEntity = z.object({
  type: z.literal('file'),
  id: z.string().regex(/^file:/),
  path: repoPath,
  /** Owning package ID, or null for files outside every package. */
  package: z.string().nullable(),
  /** SHA-1 of the file content at scan time, so a report can tell when a file has changed since. */
  hash: z.string().min(1),
});

export const externalEntity = z.object({
  type: z.literal('external'),
  id: z.string().regex(/^ext:/),
  name: z.string().min(1),
});

export const dbField = z.object({
  name: z.string().min(1),
  /** The type as written in the schema: a scalar, an enum or another model. */
  type: z.string().min(1),
  optional: z.boolean(),
  list: z.boolean(),
  id: z.boolean(),
  unique: z.boolean(),
});

/** A database model declared in a Prisma schema (`db:` + model name). */
export const dbModelEntity = z.object({
  type: z.literal('db_model'),
  id: z.string().regex(/^db:/),
  name: z.string().min(1),
  /** The schema file that declares it. */
  path: repoPath,
  fields: z.array(dbField),
});

/** A class decorated with `@Module(...)` (`nest:` + file + `#` + class name). */
export const nestModuleEntity = z.object({
  type: z.literal('nest_module'),
  id: z.string().regex(/^nest:/),
  name: z.string().min(1),
  /** The file that declares the class. */
  path: repoPath,
  /** 1-based line of the class. */
  line: z.number().int().min(1),
});

/** A route handler of a NestJS controller (`endpoint:` + file + `#` + class + `.` + handler + `:` + method + path). */
export const endpointEntity = z.object({
  type: z.literal('endpoint'),
  id: z.string().regex(/^endpoint:/),
  /** `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS` or `ALL`. */
  method: z.string().min(1),
  /** Global prefix, controller path and method path joined; parameters as written (`:id`). */
  path: z.string().min(1),
  controller: z.string().min(1),
  handler: z.string().min(1),
  file: repoPath,
  /** 1-based line of the handler. */
  line: z.number().int().min(1),
  /** The module that lists the controller in `controllers`, or null when none does. */
  module: z.string().nullable(),
  /** Guards that apply: global (`APP_GUARD`), on the class and on the method, sorted. Absent in older snapshots. */
  guards: z.array(z.string()).optional(),
  /** Marked `@Public()`, on the class or the method: the usual way to opt out of a global auth guard. */
  public: z.boolean().optional(),
  /** DTO IDs validating the response, body and query; null when there is none. Absent in older snapshots. */
  response: z.string().nullable().optional(),
  body: z.string().nullable().optional(),
  query: z.string().nullable().optional(),
  /** `@Body()` or `@Query()` parameters typed by something other than a DTO class. */
  rawInputs: z.array(z.enum(['body', 'query'])).optional(),
});

/** A class built with `createZodDto(schema)` (`dto:` + file + `#` + class name). */
export const dtoEntity = z.object({
  type: z.literal('dto'),
  id: z.string().regex(/^dto:/),
  name: z.string().min(1),
  file: repoPath,
  line: z.number().int().min(1),
  /** The identifier passed to `createZodDto`, or null when it is anything else. */
  schema: z.string().nullable(),
});

export const contractKind = z.enum([
  'string',
  'number',
  'boolean',
  'date',
  'enum',
  'array',
  'object',
  'literal',
  'record',
  'ref',
  'other',
]);

/** One field of a contract's `z.object` shape, read from source. */
export const contractField = z.object({
  name: z.string().min(1),
  kind: contractKind,
  optional: z.boolean(),
  nullable: z.boolean(),
});

/** An exported Zod schema in a package whose schemas the DTOs wrap (`contract:` + file + `#` + name). */
export const contractEntity = z.object({
  type: z.literal('contract'),
  id: z.string().regex(/^contract:/),
  name: z.string().min(1),
  file: repoPath,
  line: z.number().int().min(1),
  /** Packages that import it and hold no DTO (the web and phone clients), sorted. */
  clients: z.array(z.string()),
  /** Fields of the `z.object` shape, when it could be read (literal fields, `extend`, `pick`, `omit`, `partial`). */
  shape: z.array(contractField).optional(),
  /** The Prisma model it is compared with: from `gpm.config.json` or the `fooSchema` to `Foo` convention. */
  model: z.string().nullable().optional(),
  mapping: z.enum(['configured', 'convention']).optional(),
});

export const entity = z.discriminatedUnion('type', [
  packageEntity,
  fileEntity,
  externalEntity,
  dbModelEntity,
  nestModuleEntity,
  endpointEntity,
  dtoEntity,
  contractEntity,
]);

export const importKind = z.enum(['static', 'reexport', 'dynamic', 'require']);

export const edge = z.object({
  id: z.string().min(1),
  /**
   * `imports`: file to file, package or external. `depends_on`: package to package or external,
   * derived from imports. `relates_to`: database model to the model it references (foreign-key side).
   * `imports_module`: NestJS module to a module listed in its `imports`.
   * `accesses`: NestJS module to the database model its code reads or writes (heuristic).
   */
  type: z.enum(['imports', 'depends_on', 'relates_to', 'imports_module', 'accesses']),
  from: z.string().min(1),
  to: z.string().min(1),
  origin,
  assurance,
  extractor: z.string().min(1),
  attributes: z.object({
    kind: importKind.optional(),
    /** True when every import of this pair is type-only (erased at runtime). */
    typeOnly: z.boolean().optional(),
    /** `depends_on` only: number of file-level imports it is derived from. */
    imports: z.number().int().min(1).optional(),
    /** `relates_to` only: the relation field in the declaring model. */
    field: z.string().optional(),
    cardinality: z.enum(['many-to-one', 'one-to-one', 'many-to-many']).optional(),
    /** `relates_to` only: the foreign key may be null. */
    optional: z.boolean().optional(),
    /** `imports_module` only: written as `forwardRef(() => X)`, a deliberate circular reference. */
    forwardRef: z.boolean().optional(),
    /** `accesses` only: C create, R read, U update, D delete (`upsert` is C and U), sorted. */
    ops: z.array(z.enum(['C', 'R', 'U', 'D'])).optional(),
    /** `imports_module` only: a dynamic module (`X.forRoot(...)`); what it adds at run time is not seen. */
    dynamic: z.boolean().optional(),
  }),
  evidence: z.array(evidence),
});

/** Something the extractor could not understand. Reported, never hidden. */
export const limitation = z.object({
  stage: z.enum(['discover', 'parse', 'resolve']),
  reason: z.string().min(1),
  file: z.string().optional(),
  line: z.number().int().min(1).optional(),
  specifier: z.string().optional(),
});

export const coverage = z.object({
  filesScanned: z.number().int().min(0),
  filesSkipped: z.number().int().min(0),
  importsResolved: z.number().int().min(0),
  importsUnresolved: z.number().int().min(0),
});

export const snapshot = z.object({
  schemaVersion: z.literal(1),
  repository: z.object({ name: z.string().min(1) }),
  revision: z.object({ commit: z.string().min(1), dirty: z.boolean() }),
  /** Metadata: excluded from `contentHash`. */
  createdAt: z.string().min(1),
  tool: z.object({ name: z.string(), version: z.string(), typescript: z.string() }),
  entities: z.array(entity),
  edges: z.array(edge),
  limitations: z.array(limitation),
  coverage,
  /** SHA-256 over entities, edges, limitations and coverage: equal for equal scans of one revision. */
  contentHash: z.string().min(1),
});

export type Origin = z.infer<typeof origin>;
export type Evidence = z.infer<typeof evidence>;
export type PackageEntity = z.infer<typeof packageEntity>;
export type FileEntity = z.infer<typeof fileEntity>;
export type ExternalEntity = z.infer<typeof externalEntity>;
export type DbField = z.infer<typeof dbField>;
export type DbModelEntity = z.infer<typeof dbModelEntity>;
export type NestModuleEntity = z.infer<typeof nestModuleEntity>;
export type EndpointEntity = z.infer<typeof endpointEntity>;
export type ContractField = z.infer<typeof contractField>;
export type DtoEntity = z.infer<typeof dtoEntity>;
export type ContractEntity = z.infer<typeof contractEntity>;
export type Entity = z.infer<typeof entity>;
export type ImportKind = z.infer<typeof importKind>;
export type Edge = z.infer<typeof edge>;
export type Limitation = z.infer<typeof limitation>;
export type Coverage = z.infer<typeof coverage>;
export type Snapshot = z.infer<typeof snapshot>;

export const packageId = (name: string) => `pkg:${name}`;
export const fileId = (path: string) => `file:${path}`;
export const externalId = (name: string) => `ext:${name}`;
export const dbModelId = (name: string) => `db:${name}`;
export const endpointId = (
  file: string,
  controller: string,
  handler: string,
  method: string,
  path: string,
) => `endpoint:${file}#${controller}.${handler}:${method} ${path}`;
export const dtoId = (file: string, name: string) => `dto:${file}#${name}`;
export const contractId = (file: string, name: string) => `contract:${file}#${name}`;
export const nestModuleId = (path: string, name: string) => `nest:${path}#${name}`;

/** Stable JSON: object keys sorted, so equal data hashes equally. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v !== null && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}
