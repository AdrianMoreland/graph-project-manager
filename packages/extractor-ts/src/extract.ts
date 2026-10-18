import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import ts from 'typescript';
import {
  externalId,
  fileId,
  packageId,
  type Coverage,
  type Edge,
  type Entity,
  type Evidence,
  type ImportKind,
  type Limitation,
} from '@gpm/model';
import {
  discoverPackages,
  listSourceFiles,
  owningPackage,
  toPosix,
  type WorkspacePackage,
} from './discover.js';
import { scanImports } from './imports.js';

export const EXTRACTOR_ID = 'ts-imports@0.1.0';

export interface ExtractOptions {
  root: string;
  /** Repo-relative path prefixes to leave out (for example intentionally broken fixtures). */
  exclude?: readonly string[];
}

export interface Extraction {
  repository: { name: string };
  entities: Entity[];
  edges: Edge[];
  limitations: Limitation[];
  coverage: Coverage;
  typescriptVersion: string;
}

const BUILTINS = new Set(builtinModules);
const DEFAULT_OPTIONS: ts.CompilerOptions = {
  allowJs: true,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  module: ts.ModuleKind.ESNext,
  target: ts.ScriptTarget.ESNext,
  resolveJsonModule: true,
};

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** `@scope/name/sub` -> `@scope/name`, `name/sub` -> `name`. */
export function packageNameOf(specifier: string): string {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? specifier);
}

interface ResolutionContext {
  options: ts.CompilerOptions;
  cache: ts.ModuleResolutionCache;
}

type Target =
  | { kind: 'file'; id: string }
  | { kind: 'package'; id: string }
  | { kind: 'external'; id: string }
  | { kind: 'none' } // resolved, but nothing to draw (built-in module, asset, own package output)
  | { kind: 'unresolved'; reason: string };

/** Reads the whole repository once and returns entities, edges, limitations and coverage. */
export async function extract(options: ExtractOptions): Promise<Extraction> {
  const root = resolve(options.root);
  const packages = discoverPackages(root);
  const { files, excluded } = await listSourceFiles(root, options.exclude ?? []);
  const fileSet = new Set(files);
  const packageByName = new Map(packages.map((p) => [p.name, p]));

  const limitations: Limitation[] = [];
  const entities = new Map<string, Entity>();
  const edges = new Map<string, Edge>();
  const coverage: Coverage = {
    filesScanned: 0,
    filesSkipped: excluded,
    importsResolved: 0,
    importsUnresolved: 0,
  };

  for (const pkg of packages) {
    entities.set(packageId(pkg.name), {
      type: 'package',
      id: packageId(pkg.name),
      name: pkg.name,
      dir: pkg.dir,
    });
  }

  // One resolution context per tsconfig, found by walking up from the file.
  const contexts = new Map<string, ResolutionContext>();
  const contextFor = (file: string): ResolutionContext => {
    let dir = dirname(join(root, file));
    let configPath: string | undefined;
    for (;;) {
      const candidate = join(dir, 'tsconfig.json');
      if (existsSync(candidate)) {
        configPath = candidate;
        break;
      }
      if (resolve(dir) === root || dirname(dir) === dir) break;
      dir = dirname(dir);
    }
    const key = configPath ?? '<default>';
    let ctx = contexts.get(key);
    if (!ctx) {
      let compilerOptions = DEFAULT_OPTIONS;
      if (configPath) {
        const read = ts.readConfigFile(configPath, ts.sys.readFile);
        if (!read.error) {
          const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, dirname(configPath));
          compilerOptions = { ...parsed.options, allowJs: true, resolveJsonModule: true };
        }
      }
      ctx = {
        options: compilerOptions,
        cache: ts.createModuleResolutionCache(root, (f) => f, compilerOptions),
      };
      contexts.set(key, ctx);
    }
    return ctx;
  };

  const classify = (specifier: string, containing: string, importer: WorkspacePackage): Target => {
    const name = packageNameOf(specifier);
    if (specifier.startsWith('node:') || BUILTINS.has(name)) return { kind: 'none' };

    const ctx = contextFor(containing);
    const resolved = ts.resolveModuleName(
      specifier,
      join(root, containing),
      ctx.options,
      ts.sys,
      ctx.cache,
    ).resolvedModule;

    if (resolved) {
      const rel = toPosix(relative(root, resolved.resolvedFileName));
      const outside = rel.startsWith('..') || isAbsolute(rel);
      if (!outside && fileSet.has(rel)) return { kind: 'file', id: fileId(rel) };
      if (outside || rel.split('/').includes('node_modules')) {
        return { kind: 'external', id: externalId(name) };
      }
      const owner = owningPackage(rel, packages);
      if (owner && owner.dir !== '.' && owner.name !== importer.name) {
        return { kind: 'package', id: packageId(owner.name) };
      }
      return { kind: 'none' }; // JSON, declaration files or build output inside the repo
    }

    const relativeSpec = specifier.startsWith('.') || isAbsolute(specifier);
    if (relativeSpec) {
      // Assets such as CSS or images are not code; they exist but TypeScript cannot resolve them.
      if (existsSync(resolve(dirname(join(root, containing)), specifier))) return { kind: 'none' };
      return { kind: 'unresolved', reason: 'relative import does not resolve to a file' };
    }
    const workspace = packageByName.get(name);
    if (workspace) {
      return workspace.name === importer.name
        ? { kind: 'none' }
        : { kind: 'package', id: packageId(workspace.name) };
    }
    const declared =
      importer.declaredDependencies.has(name) ||
      packages.some((p) => p.declaredDependencies.has(name));
    if (declared) return { kind: 'external', id: externalId(name) };
    return {
      kind: 'unresolved',
      reason: 'package is neither installed nor declared in a package.json',
    };
  };

  const addImport = (
    from: string,
    to: string,
    kind: ImportKind,
    typeOnly: boolean,
    evidence: Evidence,
  ) => {
    const id = `imports:${from}->${to}:${kind}`;
    const existing = edges.get(id);
    if (existing) {
      existing.evidence.push(evidence);
      existing.attributes.typeOnly = Boolean(existing.attributes.typeOnly) && typeOnly;
      return;
    }
    edges.set(id, {
      id,
      type: 'imports',
      from,
      to,
      origin: 'inferred',
      assurance: 'deterministic',
      extractor: EXTRACTOR_ID,
      attributes: { kind, typeOnly },
      evidence: [evidence],
    });
  };

  for (const file of files) {
    let text: string;
    try {
      text = readFileSync(join(root, file), 'utf8');
    } catch {
      coverage.filesSkipped += 1;
      limitations.push({ stage: 'discover', reason: 'file could not be read', file });
      continue;
    }
    coverage.filesScanned += 1;
    const owner = owningPackage(file, packages) ?? packages[0];
    if (!owner) continue;

    entities.set(fileId(file), {
      type: 'file',
      id: fileId(file),
      path: file,
      package: packageId(owner.name),
      hash: createHash('sha1').update(text).digest('hex'),
    });

    const scan = scanImports(file, text);
    for (const d of scan.dynamic) {
      limitations.push({ stage: 'parse', reason: d.reason, file, line: d.line });
    }
    for (const found of scan.imports) {
      const target = classify(found.specifier, file, owner);
      if (target.kind === 'unresolved') {
        coverage.importsUnresolved += 1;
        limitations.push({
          stage: 'resolve',
          reason: target.reason,
          file,
          line: found.startLine,
          specifier: found.specifier,
        });
        continue;
      }
      coverage.importsResolved += 1;
      if (target.kind === 'none') continue;
      if (target.kind === 'external') {
        entities.set(target.id, { type: 'external', id: target.id, name: target.id.slice(4) });
      }
      addImport(fileId(file), target.id, found.kind, found.typeOnly, {
        kind: 'source-range',
        file,
        startLine: found.startLine,
        startCol: found.startCol,
        endLine: found.endLine,
        endCol: found.endCol,
        text: found.text,
      });
    }
  }

  deriveDependencies(entities, edges);

  const evidenceOrder = (a: Evidence, b: Evidence) =>
    cmp(a.file, b.file) || a.startLine - b.startLine || a.startCol - b.startCol;
  const sortedEdges = [...edges.values()].sort((a, b) => cmp(a.id, b.id));
  for (const e of sortedEdges) e.evidence.sort(evidenceOrder);

  return {
    repository: { name: basename(root) },
    entities: [...entities.values()].sort((a, b) => cmp(a.id, b.id)),
    edges: sortedEdges,
    limitations: limitations.sort(
      (a, b) =>
        cmp(a.file ?? '', b.file ?? '') || (a.line ?? 0) - (b.line ?? 0) || cmp(a.reason, b.reason),
    ),
    coverage,
    typescriptVersion: ts.version,
  };
}

/** Package-level `depends_on` edges, aggregated from file-level imports that cross a package boundary. */
function deriveDependencies(entities: Map<string, Entity>, edges: Map<string, Edge>): void {
  const packageOf = (id: string): string | undefined => {
    const e = entities.get(id);
    if (e?.type === 'file') return e.package ?? undefined;
    return e?.type === 'package' ? e.id : undefined;
  };
  const derived = new Map<string, Edge>();
  for (const e of [...edges.values()]) {
    if (e.type !== 'imports') continue;
    const from = packageOf(e.from);
    const target = entities.get(e.to);
    const to = target?.type === 'external' ? target.id : packageOf(e.to);
    if (!from || !to || from === to) continue;
    const id = `depends_on:${from}->${to}`;
    let d = derived.get(id);
    if (!d) {
      d = {
        id,
        type: 'depends_on',
        from,
        to,
        origin: 'inferred',
        assurance: 'deterministic',
        extractor: EXTRACTOR_ID,
        attributes: { imports: 0, typeOnly: true },
        evidence: [],
      };
      derived.set(id, d);
    }
    d.attributes.imports = (d.attributes.imports ?? 0) + e.evidence.length;
    d.attributes.typeOnly = Boolean(d.attributes.typeOnly) && Boolean(e.attributes.typeOnly);
    d.evidence.push(...e.evidence);
  }
  for (const d of derived.values()) {
    d.evidence.sort((a, b) => cmp(a.file, b.file) || a.startLine - b.startLine);
    d.evidence = d.evidence.slice(0, 3); // samples; the file-level edges hold the full list
    edges.set(d.id, d);
  }
}
