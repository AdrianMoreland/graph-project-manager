import ts from 'typescript';
import type { ImportKind } from '@gpm/model';

export interface FoundImport {
  specifier: string;
  kind: ImportKind;
  typeOnly: boolean;
  /** 1-based range of the module specifier string. */
  startLine: number;
  startCol: number;
  endLine: number;
  endCol: number;
  /** The enclosing statement as written, trimmed and cut to 200 characters. */
  text: string;
}

export interface UnresolvableImport {
  line: number;
  reason: string;
}

export interface ImportScan {
  imports: FoundImport[];
  /** Dynamic imports and requires whose argument is not a string literal. */
  dynamic: UnresolvableImport[];
}

function scriptKindOf(path: string): ts.ScriptKind {
  if (path.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (path.endsWith('.jsx')) return ts.ScriptKind.JSX;
  if (/\.(js|mjs|cjs)$/.test(path)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

const clip = (text: string) => {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length > 200 ? `${oneLine.slice(0, 197)}...` : oneLine;
};

/** Syntactic scan of one file: no program, no type information, so it is fast and deterministic. */
export function scanImports(path: string, text: string): ImportScan {
  const sf = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, scriptKindOf(path));
  const imports: FoundImport[] = [];
  const dynamic: UnresolvableImport[] = [];

  const add = (
    literal: ts.StringLiteralLike,
    kind: ImportKind,
    typeOnly: boolean,
    statement: ts.Node,
  ) => {
    const start = sf.getLineAndCharacterOfPosition(literal.getStart(sf));
    const end = sf.getLineAndCharacterOfPosition(literal.getEnd());
    imports.push({
      specifier: literal.text,
      kind,
      typeOnly,
      startLine: start.line + 1,
      startCol: start.character + 1,
      endLine: end.line + 1,
      endCol: end.character + 1,
      text: clip(statement.getText(sf)),
    });
  };

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause;
      const named = clause?.namedBindings;
      const allNamedTypeOnly =
        clause !== undefined &&
        clause.name === undefined &&
        named !== undefined &&
        ts.isNamedImports(named) &&
        named.elements.length > 0 &&
        named.elements.every((e) => e.isTypeOnly);
      add(node.moduleSpecifier, 'static', Boolean(clause?.isTypeOnly) || allNamedTypeOnly, node);
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const clause = node.exportClause;
      const allNamedTypeOnly =
        clause !== undefined &&
        ts.isNamedExports(clause) &&
        clause.elements.length > 0 &&
        clause.elements.every((e) => e.isTypeOnly);
      add(node.moduleSpecifier, 'reexport', node.isTypeOnly || allNamedTypeOnly, node);
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference) &&
      ts.isStringLiteral(node.moduleReference.expression)
    ) {
      add(node.moduleReference.expression, 'require', node.isTypeOnly, node);
    } else if (ts.isCallExpression(node)) {
      const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      const isRequire = ts.isIdentifier(node.expression) && node.expression.text === 'require';
      if ((isDynamicImport || isRequire) && node.arguments.length >= 1) {
        const arg = node.arguments[0];
        if (arg && ts.isStringLiteralLike(arg)) {
          add(arg, isDynamicImport ? 'dynamic' : 'require', false, node);
        } else {
          dynamic.push({
            line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
            reason: `${isDynamicImport ? 'import()' : 'require()'} with a non-literal argument`,
          });
        }
      }
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    ) {
      add(node.argument.literal, 'dynamic', true, node);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);

  return { imports, dynamic };
}
