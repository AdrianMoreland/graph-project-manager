import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import ts from 'typescript';
import {
  nestModuleId,
  repoPath,
  type Edge,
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
  async extract({ root: rawRoot, exclude }) {
    const root = resolve(rawRoot);
    const { files } = await listSourceFiles(root, exclude);
    const fileSet = new Set(files);
    const entities = new Map<string, NestModuleEntity>();
    const edges = new Map<string, Edge>();
    const limitations: Limitation[] = [];

    // Files that mention `@Module(` are the only ones that can declare a module.
    const candidates = new Map<string, string[]>();
    for (const file of files) {
      let text: string;
      try {
        text = readFileSync(join(root, file), 'utf8');
      } catch {
        continue; // already reported by the import extractor
      }
      if (!text.includes('@Module(')) continue;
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
            if (decorator && from) readImports(decorator, from);
          }
          ts.forEachChild(node, visit);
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

    return {
      entities: [...entities.values()].sort((a, b) => cmp(a.id, b.id)) satisfies Entity[],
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
