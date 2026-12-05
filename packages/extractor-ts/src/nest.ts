import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import ts from 'typescript';
import {
  dtoId,
  endpointId,
  nestModuleId,
  repoPath,
  type DtoEntity,
  type Edge,
  type EndpointEntity,
  type Entity,
  type Limitation,
  type NestModuleEntity,
} from '@gpm/model';
import { listSourceFiles, toPosix } from './discover.js';
import type { Extractor } from './extractor.js';

export const NEST_EXTRACTOR_ID = 'nest-modules@0.1.0';

const DEFAULT_OPTIONS: ts.CompilerOptions = {
  allowJs: true,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  module: ts.ModuleKind.ESNext,
  target: ts.ScriptTarget.ESNext,
};

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Name of the decorator call, `Module` in `@Module({...})`. */
function moduleDecorator(node: ts.ClassDeclaration): ts.CallExpression | undefined {
  if (!ts.canHaveDecorators(node)) return undefined;
  for (const d of ts.getDecorators(node) ?? []) {
    const e = d.expression;
    if (ts.isCallExpression(e) && ts.isIdentifier(e.expression) && e.expression.text === 'Module') {
      return e;
    }
  }
  return undefined;
}

const ROUTE_METHODS = new Map([
  ['Get', 'GET'],
  ['Post', 'POST'],
  ['Put', 'PUT'],
  ['Patch', 'PATCH'],
  ['Delete', 'DELETE'],
  ['Head', 'HEAD'],
  ['Options', 'OPTIONS'],
  ['All', 'ALL'],
]);
const COMPUTED = '(computed)';

/** Decorators written as calls, `@Name(...)`, by name. */
function callDecorators(node: ts.Node): { name: string; call: ts.CallExpression }[] {
  if (!ts.canHaveDecorators(node)) return [];
  const out: { name: string; call: ts.CallExpression }[] = [];
  for (const d of ts.getDecorators(node) ?? []) {
    const e = d.expression;
    if (ts.isCallExpression(e) && ts.isIdentifier(e.expression)) {
      out.push({ name: e.expression.text, call: e });
    }
  }
  return out;
}

/** The paths a route or controller decorator names: none, one string, or a list of strings. Undefined when computed. */
function literalPaths(arg: ts.Expression | undefined): string[] | undefined {
  if (!arg) return [''];
  if (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg)) return [arg.text];
  if (ts.isArrayLiteralExpression(arg)) {
    const texts = arg.elements.map((e) =>
      ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e) ? e.text : undefined,
    );
    return texts.every((t) => t !== undefined) ? (texts as string[]) : undefined;
  }
  return undefined;
}

const joinPath = (...parts: string[]) =>
  `/${parts
    .map((p) => p.replace(/^\/+|\/+$/g, ''))
    .filter((p) => p !== '')
    .join('/')}`;

/** The nearest `tsconfig.json` at or above the file, so path aliases of each app resolve. */
function nearestConfig(root: string, file: string): string | undefined {
  let dir = dirname(join(root, file));
  for (;;) {
    const candidate = join(dir, 'tsconfig.json');
    if (existsSync(candidate)) return candidate;
    if (resolve(dir) === root || dirname(dir) === dir) return undefined;
    dir = dirname(dir);
  }
}

function optionsOf(configPath: string | undefined): ts.CompilerOptions {
  let options = DEFAULT_OPTIONS;
  if (configPath) {
    const read = ts.readConfigFile(configPath, ts.sys.readFile);
    if (!read.error) {
      options = ts.parseJsonConfigFileContent(read.config, ts.sys, dirname(configPath)).options;
    }
  }
  return {
    ...options,
    allowJs: true,
    experimentalDecorators: true,
    noEmit: true,
    types: [],
    skipLibCheck: true,
  };
}

/**
 * Reads NestJS modules: classes decorated with `@Module`, and the modules listed in each one's
 * `imports`. Names are resolved with the type checker, so aliased and re-exported modules are found.
 * `forwardRef(() => X)` is an edge flagged `forwardRef`. A dynamic module (`X.forRoot(...)`) is an
 * edge flagged `dynamic` plus a limitation, because what it adds at run time is not visible.
 * Anything else in `imports` is a limitation. Modules from outside the repository are not drawn.
 */
export const nestExtractor: Extractor = {
  id: NEST_EXTRACTOR_ID,
  async extract({ root: rawRoot, exclude, dtoFactories = [] }) {
    const factories = new Set(['createZodDto', ...dtoFactories]);
    const root = resolve(rawRoot);
    const { files } = await listSourceFiles(root, exclude);
    const fileSet = new Set(files);
    const entities = new Map<string, NestModuleEntity>();
    const edges = new Map<string, Edge>();
    /** `file#Class` of a controller to the module that lists it. */
    const moduleOfController = new Map<string, string>();
    /** Guards registered for the whole app: `{ provide: APP_GUARD, useClass: X }` in any module. */
    const globalGuards = new Set<string>();
    const endpoints: EndpointEntity[] = [];
    const dtos = new Map<string, DtoEntity>();
    const limitations: Limitation[] = [];

    // Files that mention `@Module(` or `@Controller(` are the only ones that can declare either.
    // Every file is also checked for the global route prefix (`setGlobalPrefix('api')`).
    const candidates = new Map<string, string[]>();
    let globalPrefix = '';
    let prefixSeen = false;
    for (const file of files) {
      let text: string;
      try {
        text = readFileSync(join(root, file), 'utf8');
      } catch {
        continue; // already reported by the import extractor
      }
      const prefixCall = /\.setGlobalPrefix\(\s*(?:(['"`])([^'"`$]*)\1)?/.exec(text);
      if (prefixCall) {
        const line = text.slice(0, prefixCall.index).split('\n').length;
        if (prefixCall[2] !== undefined && !prefixSeen) {
          globalPrefix = prefixCall[2];
          prefixSeen = true;
        } else if (prefixCall[2] === undefined) {
          limitations.push({
            stage: 'resolve',
            reason: 'global route prefix is computed; endpoint paths are shown without it',
            file,
            line,
          });
        }
      }
      const versioning = /\.enableVersioning\(/.exec(text);
      if (versioning) {
        limitations.push({
          stage: 'resolve',
          reason: 'API versioning is enabled; endpoint paths do not include the version',
          file,
          line: text.slice(0, versioning.index).split('\n').length,
        });
      }
      if (
        !text.includes('@Module(') &&
        !text.includes('@Controller(') &&
        ![...factories].some((f) => text.includes(`${f}(`))
      ) {
        continue;
      }
      const key = nearestConfig(root, file) ?? '';
      candidates.set(key, [...(candidates.get(key) ?? []), file]);
    }

    const repoFile = (sf: ts.SourceFile): string | undefined => {
      const rel = toPosix(relative(root, sf.fileName));
      if (rel.startsWith('..') || isAbsolute(rel) || rel.split('/').includes('node_modules')) {
        return undefined;
      }
      return repoPath.safeParse(rel).success ? rel : undefined;
    };
    const entityOf = (cls: ts.ClassDeclaration): NestModuleEntity | undefined => {
      const sf = cls.getSourceFile();
      const file = repoFile(sf);
      if (!file || !cls.name || !fileSet.has(file)) return undefined;
      const id = nestModuleId(file, cls.name.text);
      const entity = entities.get(id) ?? {
        type: 'nest_module' as const,
        id,
        name: cls.name.text,
        path: file,
        line: sf.getLineAndCharacterOfPosition(cls.name.getStart(sf)).line + 1,
      };
      entities.set(id, entity);
      return entity;
    };

    for (const [configPath, group] of [...candidates].sort((a, b) => cmp(a[0], b[0]))) {
      const program = ts.createProgram(
        group.map((f) => join(root, f)),
        optionsOf(configPath === '' ? undefined : configPath),
      );
      const checker = program.getTypeChecker();

      /** The class a reference names, following imports and re-exports. */
      const classOf = (node: ts.Expression): ts.ClassDeclaration | undefined => {
        let symbol = checker.getSymbolAtLocation(node);
        if (symbol && symbol.flags & ts.SymbolFlags.Alias)
          symbol = checker.getAliasedSymbol(symbol);
        return symbol?.declarations?.find(ts.isClassDeclaration);
      };

      for (const file of group) {
        const sf = program.getSourceFile(join(root, file));
        if (!sf) continue;
        const where = (node: ts.Node) => {
          const start = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          const end = sf.getLineAndCharacterOfPosition(node.getEnd());
          return {
            kind: 'source-range' as const,
            file,
            startLine: start.line + 1,
            startCol: start.character + 1,
            endLine: end.line + 1,
            endCol: end.character + 1,
            text: node.getText(sf).replace(/\s+/g, ' ').slice(0, 200),
          };
        };
        const unread = (node: ts.Node, reason: string) =>
          limitations.push({
            stage: 'resolve',
            reason,
            file,
            line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
          });

        const visit = (node: ts.Node): void => {
          if (ts.isClassDeclaration(node)) {
            const decorator = moduleDecorator(node);
            const from = decorator ? entityOf(node) : undefined;
            if (decorator && from) {
              readControllers(decorator, from);
              readGlobalGuards(decorator);
              readImports(decorator, from);
            }
            readController(node);
            const dto = dtoFromClass(node);
            if (dto && dtos.get(dto)?.schema === null) {
              unread(node, 'DTO is not built as createZodDto(name); its schema is not tracked');
            }
          }
          ts.forEachChild(node, visit);
        };

        const lineOf = (node: ts.Node) =>
          sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;

        /** `controllers: [A, B]` of a module: which module each controller belongs to. */
        const readControllers = (decorator: ts.CallExpression, from: NestModuleEntity) => {
          const options = decorator.arguments[0];
          if (!options || !ts.isObjectLiteralExpression(options)) return;
          const prop = options.properties.find(
            (p): p is ts.PropertyAssignment =>
              ts.isPropertyAssignment(p) && p.name.getText(sf) === 'controllers',
          );
          if (!prop || !ts.isArrayLiteralExpression(prop.initializer)) return;
          for (const item of prop.initializer.elements) {
            const cls = ts.isIdentifier(item) ? classOf(item) : undefined;
            const target = cls ? repoFile(cls.getSourceFile()) : undefined;
            if (!cls || !target) continue;
            const id = `${target}#${cls.name?.text ?? ''}`;
            if (!moduleOfController.has(id)) moduleOfController.set(id, from.id);
          }
        };

        /** `providers: [{ provide: APP_GUARD, useClass: X }]`: a guard that runs for every endpoint. */
        const readGlobalGuards = (decorator: ts.CallExpression) => {
          const options = decorator.arguments[0];
          if (!options || !ts.isObjectLiteralExpression(options)) return;
          for (const prop of options.properties) {
            if (
              !ts.isPropertyAssignment(prop) ||
              prop.name.getText(sf) !== 'providers' ||
              !ts.isArrayLiteralExpression(prop.initializer)
            ) {
              continue;
            }
            for (const item of prop.initializer.elements) {
              if (!ts.isObjectLiteralExpression(item)) continue;
              const field = (name: string) =>
                item.properties.find(
                  (p): p is ts.PropertyAssignment =>
                    ts.isPropertyAssignment(p) && p.name.getText(sf) === name,
                )?.initializer;
              const provide = field('provide');
              const use = field('useClass') ?? field('useExisting');
              if (provide && ts.isIdentifier(provide) && provide.text === 'APP_GUARD') {
                if (use && ts.isIdentifier(use)) globalGuards.add(use.text);
                else unread(item, 'global guard is not a class reference; not read');
              }
            }
          }
        };

        /** The DTO class a name refers to: a class that extends `createZodDto(schema)` or a configured wrapper. */
        const dtoFromClass = (cls: ts.ClassDeclaration): string | undefined => {
          const target = repoFile(cls.getSourceFile());
          if (!cls.name || !target || !fileSet.has(target)) return undefined;
          const extendsCall = cls.heritageClauses?.find(
            (h) => h.token === ts.SyntaxKind.ExtendsKeyword,
          )?.types[0]?.expression;
          if (
            !extendsCall ||
            !ts.isCallExpression(extendsCall) ||
            !ts.isIdentifier(extendsCall.expression) ||
            !factories.has(extendsCall.expression.text)
          ) {
            return undefined;
          }
          const id = dtoId(target, cls.name.text);
          const arg = extendsCall.arguments[0];
          const csf = cls.getSourceFile();
          if (!dtos.has(id)) {
            dtos.set(id, {
              type: 'dto',
              id,
              name: cls.name.text,
              file: target,
              line: csf.getLineAndCharacterOfPosition(cls.name.getStart(csf)).line + 1,
              schema: arg && ts.isIdentifier(arg) ? arg.text : null,
            });
          }
          return id;
        };
        const dtoOf = (name: ts.Expression): string | undefined => {
          const cls = classOf(name);
          return cls ? dtoFromClass(cls) : undefined;
        };

        /** `@ZodSerializerDto(X)`: the DTO that validates the response. */
        const responseOf = (decorators: { name: string; call: ts.CallExpression }[]) => {
          const arg = decorators.find((d) => d.name === 'ZodSerializerDto')?.call.arguments[0];
          return arg && ts.isIdentifier(arg) ? (dtoOf(arg) ?? null) : null;
        };

        /** `@UseGuards(A, B)` names and whether `@Public()` is present. */
        const guardsOf = (decorators: { name: string; call: ts.CallExpression }[]) => ({
          guards: decorators
            .filter((d) => d.name === 'UseGuards')
            .flatMap((d) =>
              d.call.arguments.map((a) => (ts.isIdentifier(a) ? a.text : a.getText(sf))),
            ),
          isPublic: decorators.some((d) => d.name === 'Public'),
        });

        /** A `@Controller` class: one endpoint per route decorator on its methods. */
        const readController = (cls: ts.ClassDeclaration) => {
          const controller = callDecorators(cls).find((d) => d.name === 'Controller');
          if (!controller || !cls.name) return;
          let arg = controller.call.arguments[0];
          if (arg && ts.isObjectLiteralExpression(arg)) {
            const names = arg.properties.map((p) => p.name?.getText(sf));
            if (names.includes('version') || names.includes('host')) {
              unread(arg, 'controller declares a version or host; the endpoint paths ignore it');
            }
            const pathProp = arg.properties.find(
              (p): p is ts.PropertyAssignment =>
                ts.isPropertyAssignment(p) && p.name.getText(sf) === 'path',
            );
            arg = pathProp?.initializer;
          }
          const classDecorators = callDecorators(cls);
          const onClass = guardsOf(classDecorators);
          const classResponse = responseOf(classDecorators);
          let controllerPaths = literalPaths(arg);
          if (!controllerPaths) {
            unread(controller.call, 'controller path is computed; endpoints show (computed)');
            controllerPaths = [COMPUTED];
          }
          for (const member of cls.members) {
            if (!ts.isMethodDeclaration(member) || !ts.isIdentifier(member.name)) continue;
            const decorators = callDecorators(member);
            const onMethod = guardsOf(decorators);
            const response = responseOf(decorators) ?? classResponse;
            let body: string | null = null;
            let query: string | null = null;
            const rawInputs: ('body' | 'query')[] = [];
            for (const param of member.parameters) {
              const input = callDecorators(param).find(
                (d) => (d.name === 'Body' || d.name === 'Query') && d.call.arguments.length === 0,
              );
              if (!input) continue;
              const slot = input.name === 'Body' ? 'body' : 'query';
              const type = param.type;
              const dto =
                type && ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName)
                  ? dtoOf(type.typeName)
                  : undefined;
              if (!dto) rawInputs.push(slot);
              else if (slot === 'body') body = dto;
              else query = dto;
            }
            for (const v of decorators.filter((d) => d.name === 'Version')) {
              unread(v.call, 'endpoint is versioned; its path does not include the version');
            }
            for (const route of decorators) {
              const method = ROUTE_METHODS.get(route.name);
              if (!method) continue;
              let methodPaths = literalPaths(route.call.arguments[0]);
              if (!methodPaths) {
                unread(route.call, 'route path is computed; the endpoint shows (computed)');
                methodPaths = [COMPUTED];
              }
              for (const cp of controllerPaths) {
                for (const mp of methodPaths) {
                  const path = joinPath(globalPrefix, cp, mp);
                  endpoints.push({
                    type: 'endpoint',
                    id: endpointId(file, cls.name.text, member.name.text, method, path),
                    method,
                    path,
                    controller: cls.name.text,
                    handler: member.name.text,
                    file,
                    line: lineOf(member.name),
                    module: null,
                    guards: [...onClass.guards, ...onMethod.guards],
                    response,
                    body,
                    query,
                    ...(rawInputs.length > 0 ? { rawInputs } : {}),
                    ...(onClass.isPublic || onMethod.isPublic ? { public: true } : {}),
                  });
                }
              }
            }
          }
        };

        const readImports = (decorator: ts.CallExpression, from: NestModuleEntity) => {
          const options = decorator.arguments[0];
          if (!options || !ts.isObjectLiteralExpression(options)) return;
          const prop = options.properties.find(
            (p): p is ts.PropertyAssignment =>
              ts.isPropertyAssignment(p) && p.name.getText(sf) === 'imports',
          );
          if (!prop) return;
          if (!ts.isArrayLiteralExpression(prop.initializer)) {
            unread(prop.initializer, 'module imports are not a list written in place; not read');
            return;
          }
          for (const item of prop.initializer.elements) {
            let target: ts.Expression = item;
            let forwardRef = false;
            let dynamic = false;
            if (ts.isCallExpression(item)) {
              const callee = item.expression;
              const arrow = item.arguments[0];
              if (ts.isIdentifier(callee) && callee.text === 'forwardRef') {
                const body = arrow && ts.isArrowFunction(arrow) ? arrow.body : undefined;
                if (!body || !ts.isIdentifier(body)) {
                  unread(
                    item,
                    'forwardRef module import is not of the form () => Module; not read',
                  );
                  continue;
                }
                target = body;
                forwardRef = true;
              } else if (
                ts.isPropertyAccessExpression(callee) &&
                ts.isIdentifier(callee.expression)
              ) {
                target = callee.expression;
                dynamic = true;
              } else {
                unread(item, 'module import is not a class reference; not read');
                continue;
              }
            } else if (!ts.isIdentifier(item)) {
              unread(item, 'module import is not a class reference; not read');
              continue;
            }
            const cls = classOf(target);
            if (!cls) {
              unread(item, 'module import does not resolve to a class; not read');
              continue;
            }
            if (!cls.getSourceFile().fileName || !repoFile(cls.getSourceFile())) continue; // outside the repo
            const to = moduleDecorator(cls) ? entityOf(cls) : undefined;
            if (!to) {
              unread(item, 'imported class is not a module in the scanned files; not drawn');
              continue;
            }
            if (dynamic) {
              limitations.push({
                stage: 'resolve',
                reason: `dynamic module ${to.name}.${(item as ts.CallExpression).expression.getText(sf).split('.').pop()}(): what it adds at run time is not in the graph`,
                file,
                line: sf.getLineAndCharacterOfPosition(item.getStart(sf)).line + 1,
              });
            }
            const kind = dynamic ? 'dynamic' : forwardRef ? 'forwardRef' : 'static';
            const id = `imports_module:${from.id}->${to.id}:${kind}`;
            const existing = edges.get(id);
            if (existing) {
              existing.evidence.push(where(item));
              continue;
            }
            edges.set(id, {
              id,
              type: 'imports_module',
              from: from.id,
              to: to.id,
              origin: 'inferred',
              assurance: 'deterministic',
              extractor: NEST_EXTRACTOR_ID,
              attributes: {
                ...(forwardRef ? { forwardRef: true } : {}),
                ...(dynamic ? { dynamic: true } : {}),
              },
              evidence: [where(item)],
            });
          }
        };

        visit(sf);
      }
    }

    const found: Entity[] = [...entities.values(), ...dtos.values()];
    for (const e of endpoints) {
      const module = moduleOfController.get(`${e.file}#${e.controller}`) ?? null;
      found.push({
        ...e,
        module,
        guards: [...new Set([...globalGuards, ...(e.guards ?? [])])].sort(),
      });
    }
    return {
      entities: found.sort((a, b) => cmp(a.id, b.id)),
      edges: [...edges.values()].sort((a, b) => cmp(a.id, b.id)),
      limitations: limitations.sort(
        (a, b) =>
          cmp(a.file ?? '', b.file ?? '') ||
          (a.line ?? 0) - (b.line ?? 0) ||
          cmp(a.reason, b.reason),
      ),
    };
  },
};
