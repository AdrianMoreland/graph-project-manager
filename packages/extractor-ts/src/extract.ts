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

interface ParsedConfig {
  options: ts.CompilerOptions;
  /** Source files the project includes, normalised for comparison. */
  files: Set<string>;
  /** tsconfig files this one references (a "solution" config lists its real projects here). */
  references: string[];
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

  // One resolution context per tsconfig. The nearest tsconfig.json is used unless it is a "solution"
  // file (it lists `references`), in which case the referenced project that includes the file wins:
  // that is where Vite-style projects keep their `paths` aliases.
  const contexts = new Map<string, ResolutionContext>();
  const parsedConfigs = new Map<string, ParsedConfig | undefined>();
  const comparable = (p: string) =>
    (process.platform === 'win32' ? p.toLowerCase() : p).split('\\').join('/');

  const parseConfig = (configPath: string): ParsedConfig | undefined => {
    if (parsedConfigs.has(configPath)) return parsedConfigs.get(configPath);
    let result: ParsedConfig | undefined;
    const read = ts.readConfigFile(configPath, ts.sys.readFile);
    if (!read.error) {
      const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, dirname(configPath));
      result = {
        options: { ...parsed.options, allowJs: true, resolveJsonModule: true },
        files: new Set(parsed.fileNames.map(comparable)),
        references: (parsed.projectReferences ?? []).map((r) => {
          const target = resolve(r.path);
          return existsSync(join(target, 'tsconfig.json')) ? join(target, 'tsconfig.json') : target;
        }),
      };
    }
    parsedConfigs.set(configPath, result);
    return result;
  };

  const configFor = (file: string): string | undefined => {
    let dir = dirname(join(root, file));
    for (;;) {
      const candidate = join(dir, 'tsconfig.json');
      if (existsSync(candidate)) return candidate;
      if (resolve(dir) === root || dirname(dir) === dir) return undefined;
      dir = dirname(dir);
    }
  };

  const contextFor = (file: string): ResolutionContext => {
    const nearest = configFor(file);
    const absolute = comparable(join(root, file));
    let chosen = nearest;
    if (nearest) {
      const own = parseConfig(nearest);
      if (own && !own.files.has(absolute)) {
        const hit = own.references.find((ref) => parseConfig(ref)?.files.has(absolute));
        if (hit) chosen = hit;
      }
    }
    const key = chosen ?? '<default>';
    let ctx = contexts.get(key);
    if (!ctx) {
      const options = (chosen && parseConfig(chosen)?.options) || DEFAULT_OPTIONS;
      ctx = { options, cache: ts.createModuleResolutionCache(root, (f) => f, options) };
      contexts.set(key, ctx);
    }
    return ctx;
  };

  const classify = (raw: string, containing: string, importer: WorkspacePackage): Target => {
    // Bundler suffixes such as `./notes.md?raw` or `./worker.ts?worker` name the same file.
    const specifier = raw.replace(/[?#].*$/, '');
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
      const onDisk = resolve(dirname(join(root, containing)), specifier);
      if (existsSync(onDisk)) {
        const rel = toPosix(relative(root, onDisk));
        return fileSet.has(rel) ? { kind: 'file', id: fileId(rel) } : { kind: 'none' };
      }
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
