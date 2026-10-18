import type { Edge, Entity, Snapshot } from '@gpm/model';

interface ImportOptions {
  typeOnly?: boolean;
  kind?: 'static' | 'reexport' | 'dynamic' | 'require';
  line?: number;
}

/** Builds a small snapshot by hand for tests: files per package, file imports, package dependencies. */
export function snap(input: {
  packages?: string[];
  files?: [path: string, pkg: string][];
  imports?: [from: string, to: string, options?: ImportOptions][];
  deps?: [from: string, to: string, options?: { imports?: number; typeOnly?: boolean }][];
  externals?: [pkg: string, name: string][];
}): Snapshot {
  const entities: Entity[] = [];
  const names = new Set(input.packages ?? []);
  for (const [, pkg] of input.files ?? []) names.add(pkg);
  for (const name of names) {
    entities.push({
      type: 'package',
      id: `pkg:${name}`,
      name,
      dir: name === 'root' ? '.' : `packages/${name}`,
    });
  }
  for (const [path, pkg] of input.files ?? []) {
    entities.push({ type: 'file', id: `file:${path}`, path, package: `pkg:${pkg}`, hash: 'h' });
  }
  const edges: Edge[] = [];
  const base = { origin: 'inferred', assurance: 'deterministic', extractor: 'test' } as const;
  for (const [from, to, o] of input.imports ?? []) {
    const kind = o?.kind ?? 'static';
    edges.push({
      ...base,
      id: `imports:file:${from}->file:${to}:${kind}`,
      type: 'imports',
      from: `file:${from}`,
      to: `file:${to}`,
      attributes: { kind, typeOnly: o?.typeOnly ?? false },
      evidence: [
        {
          kind: 'source-range',
          file: from,
          startLine: o?.line ?? 1,
          startCol: 1,
          endLine: o?.line ?? 1,
          endCol: 10,
          text: `import './${to}'`,
        },
      ],
    });
  }
  for (const [from, to, o] of input.deps ?? []) {
    edges.push({
      ...base,
      id: `depends_on:pkg:${from}->pkg:${to}`,
      type: 'depends_on',
      from: `pkg:${from}`,
      to: `pkg:${to}`,
      attributes: { imports: o?.imports ?? 1, typeOnly: o?.typeOnly ?? false },
      evidence: [
        {
          kind: 'source-range',
          file: `packages/${from}/src/x.ts`,
          startLine: 1,
          startCol: 1,
          endLine: 1,
          endCol: 5,
        },
      ],
    });
  }
  for (const [pkg, name] of input.externals ?? []) {
    if (!entities.some((e) => e.id === `ext:${name}`))
      entities.push({ type: 'external', id: `ext:${name}`, name });
    edges.push({
      ...base,
      id: `depends_on:pkg:${pkg}->ext:${name}`,
      type: 'depends_on',
      from: `pkg:${pkg}`,
      to: `ext:${name}`,
      attributes: { imports: 1, typeOnly: false },
      evidence: [],
    });
  }
  return {
    schemaVersion: 1,
    repository: { name: 'test' },
    revision: { commit: 'abcdef1234567', dirty: false },
    createdAt: '2026-10-18T10:00:00.000Z',
    tool: { name: 'gpm', version: '0.0.0', typescript: '6.0.3' },
    entities,
    edges,
    limitations: [],
    coverage: {
      filesScanned: input.files?.length ?? 0,
      filesSkipped: 0,
      importsResolved: 0,
      importsUnresolved: 0,
    },
    contentHash: 'test',
  };
}
