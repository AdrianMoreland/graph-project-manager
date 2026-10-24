import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';
import type { DbModelEntity, Edge, Evidence, Limitation, NestModuleEntity } from '@gpm/model';
import { listSourceFiles } from './discover.js';
import type { Extractor } from './extractor.js';

export const PRISMA_USAGE_EXTRACTOR_ID = 'prisma-usage@0.1.0';

type Op = 'C' | 'R' | 'U' | 'D';

const OPERATIONS = new Map<string, Op[]>([
  ['findMany', ['R']],
  ['findFirst', ['R']],
  ['findFirstOrThrow', ['R']],
  ['findUnique', ['R']],
  ['findUniqueOrThrow', ['R']],
  ['count', ['R']],
  ['aggregate', ['R']],
  ['groupBy', ['R']],
  ['create', ['C']],
  ['createMany', ['C']],
  ['createManyAndReturn', ['C']],
  ['update', ['U']],
  ['updateMany', ['U']],
  ['upsert', ['C', 'U']],
  ['delete', ['D']],
  ['deleteMany', ['D']],
]);
const RAW_SQL = new Set(['$queryRaw', '$executeRaw', '$queryRawUnsafe', '$executeRawUnsafe']);
/** The last name of the expression a model is read from: `db`, `this.prisma`, `tx`. */
const CLIENT_NAME = /^(db|prisma|tx|trx|client)$/i;
const TEST_FILE = /(^|\/)(test|tests|__tests__)\/|\.(spec|test|e2e-spec|e2e)\.[cm]?[tj]sx?$/;
const MIGHT_CALL = new RegExp(
  `${[...OPERATIONS.keys(), ...RAW_SQL].join('|').replaceAll('$', '\\$')}`,
);

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** `db`, `tx` or the `prisma` of `this.prisma`. */
function clientName(node: ts.Expression): string | undefined {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  return undefined;
}

/**
 * Finds `db.<model>.<operation>(...)` calls, with `db` meaning an expression named db, prisma, tx,
 * trx or client, and the model one of the Prisma models in the snapshot. Each call is attributed to
 * the NestJS module whose folder holds the file (the deepest one; a module whose folder contains
 * other modules' folders, usually the root module, does not count). That is a judgement, not a
 * trace of who calls whom, so every edge is `inferred` and `heuristic`. Raw SQL cannot be tied to a
 * table and is a limitation. Test files are left out.
 */
export const prismaUsageExtractor: Extractor = {
  id: PRISMA_USAGE_EXTRACTOR_ID,
  async extract({ root: rawRoot, exclude, known = [] }) {
    const root = resolve(rawRoot);
    const models = new Map(
      known
        .filter((e): e is DbModelEntity => e.type === 'db_model')
        .map((m) => [lowerFirst(m.name), m]),
    );
    const modules = known.filter((e): e is NestModuleEntity => e.type === 'nest_module');
    if (models.size === 0 || modules.length === 0)
      return { entities: [], edges: [], limitations: [] };

    const folders = new Map<string, NestModuleEntity[]>();
    for (const m of modules) {
      const dir = dirname(m.path) === '.' ? '' : dirname(m.path).split('\\').join('/');
      folders.set(dir, [...(folders.get(dir) ?? []), m]);
    }
    const dirs = [...folders.keys()];
    const leaves = dirs.filter(
      (d) => !dirs.some((o) => o !== d && (d === '' || o.startsWith(`${d}/`))),
    );
    const ownerOf = (file: string): NestModuleEntity[] | undefined => {
      let best: string | undefined;
      for (const d of leaves) {
        if (
          (d === '' || file.startsWith(`${d}/`)) &&
          (best === undefined || d.length > best.length)
        )
          best = d;
      }
      return best === undefined ? undefined : folders.get(best);
    };

    const { files } = await listSourceFiles(root, exclude);
    const limitations: Limitation[] = [];
    const found = new Map<
      string,
      { from: string; to: string; ops: Set<Op>; evidence: Evidence[] }
    >();

    for (const file of files) {
      if (TEST_FILE.test(file)) continue;
      let text: string;
      try {
        text = readFileSync(join(root, file), 'utf8');
      } catch {
        continue; // already reported by the import extractor
      }
      if (!MIGHT_CALL.test(text)) continue;
      const sf = ts.createSourceFile(file, text, ts.ScriptTarget.ESNext, true);
      const owners = ownerOf(file);
      const owner = owners?.length === 1 ? owners[0] : undefined;
      let unattributed = false;

      const lineOf = (node: ts.Node) => sf.getLineAndCharacterOfPosition(node.getStart(sf));
      const visit = (node: ts.Node): void => {
        const callee = ts.isCallExpression(node)
          ? node.expression
          : ts.isTaggedTemplateExpression(node)
            ? node.tag
            : undefined;
        if (callee && ts.isPropertyAccessExpression(callee)) {
          const name = callee.name.text;
          const receiver = clientName(callee.expression);
          if (RAW_SQL.has(name) && receiver && CLIENT_NAME.test(receiver)) {
            limitations.push({
              stage: 'resolve',
              reason: 'raw SQL cannot be tied to a table; it is not in the access matrix',
              file,
              line: lineOf(node).line + 1,
            });
          } else if (OPERATIONS.has(name) && ts.isPropertyAccessExpression(callee.expression)) {
            const model = models.get(callee.expression.name.text);
            const client = clientName(callee.expression.expression);
            if (model && client && CLIENT_NAME.test(client)) {
              if (owner) {
                const id = `accesses:${owner.id}->${model.id}`;
                const entry = found.get(id) ?? {
                  from: owner.id,
                  to: model.id,
                  ops: new Set(),
                  evidence: [],
                };
                for (const op of OPERATIONS.get(name) ?? []) entry.ops.add(op);
                const start = lineOf(node);
                const end = sf.getLineAndCharacterOfPosition(node.getEnd());
                entry.evidence.push({
                  kind: 'source-range',
                  file,
                  startLine: start.line + 1,
                  startCol: start.character + 1,
                  endLine: end.line + 1,
                  endCol: end.character + 1,
                  text: node.getText(sf).split('\n')[0]?.trim().slice(0, 200) ?? '',
                });
                found.set(id, entry);
              } else {
                unattributed = true;
              }
            }
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);

      if (unattributed) {
        limitations.push({
          stage: 'resolve',
          reason:
            owners && owners.length > 1
              ? 'database calls in a folder that holds more than one module; not attributed to a module'
              : 'database calls in a file outside every module folder; not in the access matrix',
          file,
        });
      }
    }

    const edges: Edge[] = [...found.entries()]
      .map(([id, e]) => ({
        id,
        type: 'accesses' as const,
        from: e.from,
        to: e.to,
        origin: 'inferred' as const,
        assurance: 'heuristic' as const,
        extractor: PRISMA_USAGE_EXTRACTOR_ID,
        attributes: { ops: (['C', 'R', 'U', 'D'] as const).filter((op) => e.ops.has(op)) },
        evidence: e.evidence.sort((a, b) => cmp(a.file, b.file) || a.startLine - b.startLine),
      }))
      .sort((a, b) => cmp(a.id, b.id));
    return {
      entities: [],
      edges,
      limitations: limitations.sort(
        (a, b) => cmp(a.file ?? '', b.file ?? '') || (a.line ?? 0) - (b.line ?? 0),
      ),
    };
  },
};
