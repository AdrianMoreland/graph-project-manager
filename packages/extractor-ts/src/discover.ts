import { execFile } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join, posix, resolve, sep } from 'node:path';

export const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];
const ALWAYS_SKIPPED_DIRS = new Set(['node_modules', '.git', 'dist', '.gpm', '.turbo']);

export interface WorkspacePackage {
  name: string;
  /** POSIX directory relative to the root; `.` for the root package. */
  dir: string;
  /** Names listed in dependencies, devDependencies, peerDependencies and optionalDependencies. */
  declaredDependencies: Set<string>;
}

const toPosix = (p: string) => p.split(sep).join('/');

function git(cwd: string, args: string[]): Promise<string | undefined> {
  return new Promise((done) => {
    execFile(
      'git',
      args,
      { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, windowsHide: true },
      (error, stdout) => done(error ? undefined : stdout),
    );
  });
}

function isSourceFile(path: string): boolean {
  if (path.endsWith('.d.ts') || path.endsWith('.d.mts') || path.endsWith('.d.cts')) return false;
  return SOURCE_EXTENSIONS.some((ext) => path.endsWith(ext));
}

function walk(root: string, dir: string, out: string[]): void {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!ALWAYS_SKIPPED_DIRS.has(entry.name)) walk(root, posix.join(dir, entry.name), out);
    } else if (entry.isFile()) {
      out.push(posix.join(dir, entry.name));
    }
  }
}

/**
 * Source files of the repository, repo-relative with `/` separators. Uses git so `.gitignore` is
 * respected exactly; outside a git repository it walks the tree. Well-known output dirs are skipped
 * either way, so build output a repository commits on purpose is not read as source.
 */
export function listSourceFiles(
  root: string,
  exclude: readonly string[],
): Promise<{ files: string[]; excluded: number }> {
  return listFiles(root, exclude, isSourceFile);
}

/** Same rules as `listSourceFiles`, for any kind of file: git's view of the tree, `exclude` prefixes applied. */
export async function listFiles(
  root: string,
  exclude: readonly string[],
  wanted: (path: string) => boolean,
): Promise<{ files: string[]; excluded: number }> {
  let all: string[];
  const listed = await git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']);
  if (listed !== undefined) {
    all = listed.split('\0').filter((p) => p !== '');
  } else {
    all = [];
    walk(root, '', all);
  }
  const candidates = [...new Set(all)].filter(
    (p) =>
      wanted(p) &&
      existsSync(join(root, p)) &&
      !p.split('/').some((segment) => ALWAYS_SKIPPED_DIRS.has(segment)),
  );
  const prefixes = exclude.map((e) => e.replace(/\/+$/, ''));
  const files = candidates.filter((p) => !prefixes.some((e) => p === e || p.startsWith(`${e}/`)));
  return { files: files.sort(), excluded: candidates.length - files.length };
}

function readJson(path: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

function packageFromJson(
  dir: string,
  json: Record<string, unknown>,
  fallback: string,
): WorkspacePackage {
  const names = new Set<string>();
  for (const field of [
    'dependencies',
    'devDependencies',
    'peerDependencies',
    'optionalDependencies',
  ]) {
    const deps = json[field];
    if (typeof deps === 'object' && deps !== null)
      for (const name of Object.keys(deps)) names.add(name);
  }
  return {
    name: typeof json['name'] === 'string' && json['name'] !== '' ? json['name'] : fallback,
    dir,
    declaredDependencies: names,
  };
}

/** Patterns from `pnpm-workspace.yaml` (`packages:` list) or package.json `workspaces`. */
function workspacePatterns(root: string, rootJson: Record<string, unknown> | undefined): string[] {
  const yamlPath = join(root, 'pnpm-workspace.yaml');
  if (existsSync(yamlPath)) {
    const patterns: string[] = [];
    let inPackages = false;
    for (const line of readFileSync(yamlPath, 'utf8').split(/\r?\n/)) {
      if (/^packages:\s*$/.test(line)) inPackages = true;
      else if (/^\S/.test(line)) inPackages = false;
      else if (inPackages) {
        const m = /^\s*-\s*['"]?([^'"#]+?)['"]?\s*(#.*)?$/.exec(line);
        if (m?.[1]) patterns.push(m[1]);
      }
    }
    return patterns;
  }
  const ws = rootJson?.['workspaces'];
  if (Array.isArray(ws)) return ws.filter((w): w is string => typeof w === 'string');
  if (typeof ws === 'object' && ws !== null && 'packages' in ws && Array.isArray(ws.packages)) {
    return ws.packages.filter((w: unknown): w is string => typeof w === 'string');
  }
  return [];
}

/** Expands `dir/*` and plain `dir` patterns (the forms real workspaces use); `!` patterns are ignored. */
function expandPattern(root: string, pattern: string): string[] {
  if (pattern.startsWith('!')) return [];
  const clean = pattern.replace(/^\.\//, '').replace(/\/+$/, '');
  if (clean.endsWith('/*') || clean.endsWith('/**')) {
    const base = clean.replace(/\/\*+$/, '');
    const abs = resolve(root, base);
    if (!existsSync(abs) || !statSync(abs).isDirectory()) return [];
    return readdirSync(abs, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !ALWAYS_SKIPPED_DIRS.has(e.name))
      .map((e) => posix.join(base, e.name));
  }
  return clean.includes('*') ? [] : [clean];
}

/** The root package plus every workspace package that has a package.json. */
export function discoverPackages(root: string): WorkspacePackage[] {
  const rootJson = readJson(join(root, 'package.json'));
  const packages: WorkspacePackage[] = [
    rootJson
      ? packageFromJson('.', rootJson, basename(root))
      : { name: basename(root), dir: '.', declaredDependencies: new Set() },
  ];
  const seen = new Set<string>(['.']);
  for (const pattern of workspacePatterns(root, rootJson)) {
    for (const dir of expandPattern(root, pattern)) {
      if (seen.has(dir)) continue;
      const json = readJson(join(root, dir, 'package.json'));
      if (!json) continue;
      seen.add(dir);
      packages.push(packageFromJson(dir, json, dir));
    }
  }
  return packages.sort((a, b) => (a.dir < b.dir ? -1 : a.dir > b.dir ? 1 : 0));
}

/** Longest-prefix owner of a repo-relative path. The root package owns whatever is left. */
export function owningPackage(
  path: string,
  packages: readonly WorkspacePackage[],
): WorkspacePackage | undefined {
  let best: WorkspacePackage | undefined;
  for (const pkg of packages) {
    const inside = pkg.dir === '.' || path === pkg.dir || path.startsWith(`${pkg.dir}/`);
    if (inside && (!best || pkg.dir.length > best.dir.length)) best = pkg;
  }
  return best;
}

export { toPosix };
