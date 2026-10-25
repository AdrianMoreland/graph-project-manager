import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import { contractId, type ContractEntity, type DtoEntity } from '@gpm/model';
import { discoverPackages, listSourceFiles, owningPackage } from './discover.js';
import type { Extractor } from './extractor.js';
import { packageNameOf } from './extract.js';

export const CONTRACTS_EXTRACTOR_ID = 'contracts@0.1.0';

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

/**
 * Finds the Zod schemas the DTOs wrap and who else uses them. A contract package is any package
 * that exports a Zod schema named in a `createZodDto(...)` call; every exported `z.`-rooted const
 * in it is a contract. A client is a package that imports a contract by name and holds no DTO.
 * Read from source only: no project code is run, so schemas built in other ways are not seen.
 */
export const contractsExtractor: Extractor = {
  id: CONTRACTS_EXTRACTOR_ID,
  async extract({ root: rawRoot, exclude, known = [] }) {
    const dtos = known.filter((e): e is DtoEntity => e.type === 'dto');
    if (dtos.length === 0) return { entities: [], edges: [], limitations: [] };
    const root = resolve(rawRoot);
    const wanted = new Set(dtos.flatMap((d) => (d.schema ? [d.schema] : [])));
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

    const exported: { file: string; name: string; line: number }[] = [];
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
            });
          }
        }
      }
    }

    const packageOf = (file: string) => owningPackage(file, packages);
    const contractPackages = new Set(
      exported.filter((e) => wanted.has(e.name)).flatMap((e) => packageOf(e.file)?.dir ?? []),
    );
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

    const entities: ContractEntity[] = contracts
      .map((c) => ({
        type: 'contract' as const,
        id: contractId(c.file, c.name),
        name: c.name,
        file: c.file,
        line: c.line,
        clients: [...(clients.get(`${packageOf(c.file)?.dir}#${c.name}`) ?? [])].sort(),
      }))
      .sort((a, b) => cmp(a.id, b.id));
    return { entities, edges: [], limitations: [] };
  },
};
