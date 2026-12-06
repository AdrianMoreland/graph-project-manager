import { readFileSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import ts from 'typescript';
import {
  contractId,
  type ContractEntity,
  type ContractField,
  type DbModelEntity,
  type DtoEntity,
  type Limitation,
} from '@gpm/model';
import { discoverPackages, listSourceFiles, owningPackage } from './discover.js';
import type { Extractor } from './extractor.js';
import { packageNameOf } from './extract.js';

export const CONTRACTS_EXTRACTOR_ID = 'contracts@0.1.0';

/** A module path without its extension or a trailing `/index`, so `./a`, `./a.ts` and `./a/index.ts` compare equal. */
const bare = (path: string) =>
  posix
    .normalize(path)
    .replace(/\.[cm]?[jt]sx?$/, '')
    .replace(/\/index$/, '');

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** True for an expression such as `z.object({...}).extend(...)`: a call chain that starts at `z`. */
function startsAtZ(node: ts.Expression): boolean {
  let current: ts.Expression = node;
  for (;;) {
    if (ts.isCallExpression(current)) current = current.expression;
    else if (ts.isPropertyAccessExpression(current)) current = current.expression;
    else if (ts.isParenthesizedExpression(current) || ts.isNonNullExpression(current)) {
      current = current.expression;
    } else return ts.isIdentifier(current) && current.text === 'z';
  }
}

interface Step {
  name: string;
  args: readonly ts.Expression[];
}

/** `z.object({...}).extend(...).optional()` as the list of calls after `z`; undefined when it does not start at `z`. */
function chain(node: ts.Expression): Step[] | undefined {
  const steps: Step[] = [];
  let current: ts.Expression = node;
  for (;;) {
    if (ts.isCallExpression(current) && ts.isPropertyAccessExpression(current.expression)) {
      steps.unshift({ name: current.expression.name.text, args: current.arguments });
      current = current.expression.expression;
    } else if (ts.isPropertyAccessExpression(current)) {
      steps.unshift({ name: current.name.text, args: [] });
      current = current.expression;
    } else if (ts.isParenthesizedExpression(current)) {
      current = current.expression;
    } else return ts.isIdentifier(current) && current.text === 'z' ? steps : undefined;
  }
}

const KINDS = new Map<string, ContractField['kind']>([
  ['string', 'string'],
  ['number', 'number'],
  ['bigint', 'number'],
  ['boolean', 'boolean'],
  ['date', 'date'],
  ['enum', 'enum'],
  ['nativeEnum', 'enum'],
  ['array', 'array'],
  ['object', 'object'],
  ['literal', 'literal'],
  ['record', 'record'],
]);

/** The method names called on a named schema, as in `StatusEnum.nullable().optional()`; undefined otherwise. */
function refChain(node: ts.Expression): string[] | undefined {
  const names: string[] = [];
  let current: ts.Expression = node;
  for (;;) {
    if (ts.isCallExpression(current) && ts.isPropertyAccessExpression(current.expression)) {
      names.unshift(current.expression.name.text);
      current = current.expression.expression;
    } else if (ts.isParenthesizedExpression(current)) {
      current = current.expression;
    } else return ts.isIdentifier(current) && current.text !== 'z' ? names : undefined;
  }
}

function fieldOf(name: string, value: ts.Expression): ContractField {
  const ref = refChain(value);
  const steps = ref ? [] : (chain(value) ?? []);
  const names = ref ?? steps.map((s) => s.name);
  const first = names.find((n) => n !== 'coerce');
  return {
    name,
    kind: ref ? 'ref' : (first && KINDS.get(first)) || 'other',
    optional: names.some((n) => ['optional', 'default', 'nullish', 'catch'].includes(n)),
    nullable: names.some((n) => ['nullable', 'nullish'].includes(n)),
  };
}

/** Fields of an object literal; undefined for spreads, computed keys or anything but a literal. */
function literalFields(node: ts.Expression | undefined): Map<string, ts.Expression> | undefined {
  if (!node || !ts.isObjectLiteralExpression(node)) return undefined;
  const fields = new Map<string, ts.Expression>();
  for (const p of node.properties) {
    if (!ts.isPropertyAssignment(p)) return undefined;
    const key = ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) ? p.name.text : undefined;
    if (key === undefined) return undefined;
    fields.set(key, p.initializer);
  }
  return fields;
}

const IGNORED = new Set([
  'strict',
  'passthrough',
  'strip',
  'describe',
  'refine',
  'superRefine',
  'transform',
  'brand',
  'readonly',
  'optional',
  'nullable',
  'nullish',
  'default',
  'meta',
  'check',
  'openapi',
]);

/** The fields of a `z.object` schema, following `extend`, `pick`, `omit` and `partial`; undefined when it cannot be read. */
function shapeOf(init: ts.Expression): ContractField[] | undefined {
  const steps = chain(init);
  if (!steps || (steps[0]?.name !== 'object' && steps[0]?.name !== 'strictObject'))
    return undefined;
  let fields = literalFields(steps[0].args[0]);
  if (!fields) return undefined;
  let partial = false;
  for (const step of steps.slice(1)) {
    if (step.name === 'extend') {
      const more = literalFields(step.args[0]);
      if (!more) return undefined;
      fields = new Map([...fields, ...more]);
    } else if (step.name === 'pick' || step.name === 'omit') {
      const keys = literalFields(step.args[0]);
      if (!keys) return undefined;
      const kept: [string, ts.Expression][] = [...fields].filter(
        ([k]) => (step.name === 'pick') === keys.has(k),
      );
      fields = new Map(kept);
    } else if (step.name === 'partial') partial = true;
    else if (!IGNORED.has(step.name)) return undefined;
  }
  return [...fields]
    .map(([name, value]) => {
      const f = fieldOf(name, value);
      return partial ? { ...f, optional: true } : f;
    })
    .sort((a, b) => cmp(a.name, b.name));
}

/**
 * Finds the Zod schemas the DTOs wrap and who else uses them. A contract package is a package a
 * DTO imports the schema in its `createZodDto(...)` call from; every exported `z.`-rooted const
 * in it is a contract. A client is a package that imports a contract by name and holds no DTO.
 * Read from source only: no project code is run, so schemas built in other ways are not seen.
 */
export const contractsExtractor: Extractor = {
  id: CONTRACTS_EXTRACTOR_ID,
  async extract({ root: rawRoot, exclude, known = [], contractModels = {} }) {
    const dtos = known.filter((e): e is DtoEntity => e.type === 'dto');
    if (dtos.length === 0) return { entities: [], edges: [], limitations: [] };
    const root = resolve(rawRoot);
    const packages = discoverPackages(root);
    const { files } = await listSourceFiles(root, exclude);

    const parsed = new Map<string, { sf: ts.SourceFile; text: string }>();
    const read = (file: string) => {
      let hit = parsed.get(file);
      if (!hit) {
        const text = readFileSync(join(root, file), 'utf8');
        hit = { sf: ts.createSourceFile(file, text, ts.ScriptTarget.ESNext, true), text };
        parsed.set(file, hit);
      }
      return hit;
    };

    const exported: { file: string; name: string; line: number; init: ts.Expression }[] = [];
    for (const file of files) {
      let text: string;
      try {
        text = readFileSync(join(root, file), 'utf8');
      } catch {
        continue; // already reported by the import extractor
      }
      if (!text.includes('zod') && !text.includes('z.')) continue;
      const { sf } = read(file);
      for (const st of sf.statements) {
        if (
          !ts.isVariableStatement(st) ||
          !st.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
        ) {
          continue;
        }
        for (const d of st.declarationList.declarations) {
          if (ts.isIdentifier(d.name) && d.initializer && startsAtZ(d.initializer)) {
            exported.push({
              file,
              name: d.name.text,
              line: sf.getLineAndCharacterOfPosition(d.name.getStart(sf)).line + 1,
              init: d.initializer,
            });
          }
        }
      }
    }

    const packageOf = (file: string) => owningPackage(file, packages);
    const byName = new Map(packages.map((p) => [p.name, p.dir]));
    /**
     * The package that exports the schema a DTO wraps, read from the DTO file's import of it, so
     * a same-named schema in another package is not taken for it. A DTO whose import cannot be
     * read falls back to every package that exports a schema of that name.
     */
    const sourcesOf = (dto: DtoEntity): string[] => {
      const local = dto.schema!;
      for (const st of read(dto.file).sf.statements) {
        if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier)) continue;
        const bindings = st.importClause?.namedBindings;
        if (!bindings || !ts.isNamedImports(bindings)) continue;
        const el = bindings.elements.find((b) => b.name.text === local);
        if (!el) continue;
        const name = (el.propertyName ?? el.name).text;
        const spec = st.moduleSpecifier.text;
        if (spec.startsWith('.')) {
          const target = bare(posix.join(posix.dirname(dto.file), spec));
          const hit = exported.find((e) => e.name === name && bare(e.file) === target);
          const dir = hit && packageOf(hit.file)?.dir;
          if (dir !== undefined) return [dir];
        } else {
          const dir = byName.get(packageNameOf(spec));
          if (dir !== undefined) return [dir];
        }
        return exported.filter((e) => e.name === name).flatMap((e) => packageOf(e.file)?.dir ?? []);
      }
      if (exported.some((e) => e.file === dto.file && e.name === local)) {
        return packageOf(dto.file) ? [packageOf(dto.file)!.dir] : [];
      }
      return exported.filter((e) => e.name === local).flatMap((e) => packageOf(e.file)?.dir ?? []);
    };
    const contractPackages = new Set(dtos.filter((d) => d.schema).flatMap(sourcesOf));
    const dtoPackages = new Set(dtos.flatMap((d) => packageOf(d.file)?.dir ?? []));
    const contracts = exported.filter((e) => contractPackages.has(packageOf(e.file)?.dir ?? ''));

    // Which packages import which contract by name.
    const clients = new Map<string, Set<string>>();
    for (const cp of packages.filter((p) => contractPackages.has(p.dir))) {
      const names = new Set(
        contracts.filter((c) => packageOf(c.file)?.dir === cp.dir).map((c) => c.name),
      );
      for (const file of files) {
        const owner = packageOf(file);
        if (!owner || contractPackages.has(owner.dir) || dtoPackages.has(owner.dir)) continue;
        let text: string;
        try {
          text = readFileSync(join(root, file), 'utf8');
        } catch {
          continue;
        }
        if (!text.includes(cp.name)) continue;
        const { sf } = read(file);
        for (const st of sf.statements) {
          if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier)) continue;
          if (packageNameOf(st.moduleSpecifier.text) !== cp.name) continue;
          const bindings = st.importClause?.namedBindings;
          if (!bindings || !ts.isNamedImports(bindings)) continue;
          for (const el of bindings.elements) {
            const name = (el.propertyName ?? el.name).text;
            if (!names.has(name)) continue;
            const key = `${cp.dir}#${name}`;
            clients.set(key, (clients.get(key) ?? new Set()).add(owner.name));
          }
        }
      }
    }

    const models = new Map(
      known.filter((e): e is DbModelEntity => e.type === 'db_model').map((m) => [m.name, m]),
    );
    const limitations: Limitation[] = [];
    const entities: ContractEntity[] = contracts
      .map((c) => {
        const shape = shapeOf(c.init);
        const configured = contractModels[c.name];
        const conventional = /^(.+)Schema$/.exec(c.name)?.[1];
        const guess = conventional
          ? conventional.charAt(0).toUpperCase() + conventional.slice(1)
          : undefined;
        let model: string | null = null;
        let mapping: ContractEntity['mapping'];
        if (configured !== undefined) {
          if (models.has(configured)) {
            model = `db:${configured}`;
            mapping = 'configured';
          } else {
            limitations.push({
              stage: 'resolve',
              reason: `contract ${c.name} is mapped to ${configured}, which is not a Prisma model`,
              file: c.file,
              line: c.line,
            });
          }
        } else if (guess && models.has(guess)) {
          model = `db:${guess}`;
          mapping = 'convention';
        }
        if (model && !shape) {
          limitations.push({
            stage: 'parse',
            reason: `shape of ${c.name} could not be read; its fields are not compared with ${model.slice(3)}`,
            file: c.file,
            line: c.line,
          });
        }
        return { ...c, shape, model, mapping };
      })
      .map((c) => ({
        type: 'contract' as const,
        id: contractId(c.file, c.name),
        name: c.name,
        file: c.file,
        line: c.line,
        clients: [...(clients.get(`${packageOf(c.file)?.dir}#${c.name}`) ?? [])].sort(),
        ...(c.shape ? { shape: c.shape } : {}),
        ...(c.mapping ? { model: c.model, mapping: c.mapping } : {}),
      }))
      .sort((a, b) => cmp(a.id, b.id));
    return { entities, edges: [], limitations };
  },
};
