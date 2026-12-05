import { z } from 'zod';

const severity = z.enum(['error', 'warning']);
const reason = z.string().min(1).optional();

/** A file may not import anything from the groups in `to`. */
export const forbidRule = z.object({
  kind: z.literal('forbid'),
  from: z.string().min(1),
  to: z.array(z.string().min(1)).min(1),
  reason,
  severity: severity.optional(),
});

/** A file may import only from its own group and the groups in `to` (an empty list: only its own). */
export const allowOnlyRule = z.object({
  kind: z.literal('allow-only'),
  from: z.string().min(1),
  to: z.array(z.string().min(1)),
  reason,
  severity: severity.optional(),
});

/**
 * Other packages may only import a package through its entry files. Entries default to
 * `src/index.*` or `index.*` of the package; `entries` overrides that per package name.
 */
export const publicApiRule = z.object({
  kind: z.literal('public-api'),
  entries: z.record(z.string(), z.array(z.string().min(1)).min(1)).optional(),
  reason,
  severity: severity.optional(),
});

export const boundaryRule = z.discriminatedUnion('kind', [
  forbidRule,
  allowOnlyRule,
  publicApiRule,
]);

export const boundaries = z.object({
  /** Group name to repo-relative path prefixes. The longest matching prefix decides a file's group. */
  groups: z.record(z.string().min(1), z.array(z.string().min(1)).min(1)),
  rules: z.array(boundaryRule).default([]),
});

/** `gpm.config.json` at the repository root. Unknown keys are kept so later milestones can add more. */
export const gpmConfig = z.looseObject({
  /** Repo-relative path prefixes the scan leaves out, for example intentionally broken fixtures. */
  exclude: z.array(z.string().min(1)).default([]),
  boundaries: boundaries.optional(),
  contracts: z
    .object({
      /** Contract schema name to Prisma model name, for contracts the `fooSchema` to `Foo` convention misses. */
      models: z.record(z.string().min(1), z.string().min(1)).default({}),
      /**
       * Names of the project's own wrappers around `createZodDto`, such as `createDto`: a DTO class
       * that extends `createDto(schema, ...)` is read like one that extends `createZodDto(schema)`.
       */
      factories: z.array(z.string().min(1)).default([]),
    })
    .optional(),
});

export type BoundaryRule = z.infer<typeof boundaryRule>;
export type Boundaries = z.infer<typeof boundaries>;
export type GpmConfig = z.infer<typeof gpmConfig>;

/** Problems a schema cannot see: rules that name groups which do not exist. Empty when the config is sound. */
export function validateBoundaries(b: Boundaries): string[] {
  const problems: string[] = [];
  const known = new Set(Object.keys(b.groups));
  b.rules.forEach((rule, i) => {
    const names = rule.kind === 'public-api' ? [] : [rule.from, ...rule.to];
    for (const name of names) {
      if (!known.has(name)) {
        problems.push(
          `boundaries.rules[${i}] (${rule.kind}) names the group "${name}", which is not defined in boundaries.groups`,
        );
      }
    }
  });
  return problems;
}
