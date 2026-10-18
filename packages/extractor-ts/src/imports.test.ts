import { describe, expect, it } from 'vitest';
import { scanImports } from './imports.js';

const scan = (code: string, path = 'a.ts') => scanImports(path, code);
const only = (code: string, path?: string) => {
  const { imports } = scan(code, path);
  expect(imports).toHaveLength(1);
  return imports[0]!;
};

describe('scanImports', () => {
  it('finds a static import with its exact range and statement text', () => {
    const found = only("import { x } from './x';\n");
    expect(found).toMatchObject({
      specifier: './x',
      kind: 'static',
      typeOnly: false,
      startLine: 1,
      startCol: 19,
      endLine: 1,
      endCol: 24,
      text: "import { x } from './x';",
    });
  });

  it('reports positions on later lines and multi-line statements', () => {
    const found = only("\n\nimport {\n  a,\n  b,\n} from './ab';\n");
    expect(found.startLine).toBe(6);
    expect(found.text).toBe("import { a, b, } from './ab';");
  });

  it('treats side-effect imports as value imports', () => {
    expect(only("import './polyfill';")).toMatchObject({ kind: 'static', typeOnly: false });
  });

  it.each([
    ["import type { A } from './a';", true],
    ["import type A from './a';", true],
    ["import { type A, type B } from './a';", true],
    ["import { type A, b } from './a';", false],
    ["import A, { type B } from './a';", false],
    ["import { a } from './a';", false],
  ])('type-only detection: %s -> %s', (code, typeOnly) => {
    expect(only(code).typeOnly).toBe(typeOnly);
  });

  it('finds re-exports and their type-only form', () => {
    expect(only("export * from './a';")).toMatchObject({ kind: 'reexport', typeOnly: false });
    expect(only("export { a } from './a';")).toMatchObject({ kind: 'reexport', typeOnly: false });
    expect(only("export type { A } from './a';")).toMatchObject({
      kind: 'reexport',
      typeOnly: true,
    });
    expect(only("export { type A } from './a';")).toMatchObject({ typeOnly: true });
  });

  it('ignores exports without a module specifier', () => {
    expect(scan('export const a = 1; export { a as b };').imports).toEqual([]);
  });

  it('finds literal dynamic imports and require calls anywhere in the file', () => {
    const { imports } = scan(
      "async function f() { const m = await import('./m'); const r = require('./r'); }",
    );
    expect(imports.map((i) => [i.specifier, i.kind])).toEqual([
      ['./m', 'dynamic'],
      ['./r', 'require'],
    ]);
  });

  it('finds import-equals require and type-position import()', () => {
    expect(only("import fs = require('fs');")).toMatchObject({ specifier: 'fs', kind: 'require' });
    expect(only("type T = typeof import('./t');")).toMatchObject({
      specifier: './t',
      kind: 'dynamic',
      typeOnly: true,
    });
  });

  it('reports non-literal dynamic imports and requires instead of guessing', () => {
    const result = scan('const a = await import(name);\nconst b = require(`./x/${y}`);\n');
    expect(result.imports).toEqual([]);
    expect(result.dynamic.map((d) => d.line)).toEqual([1, 2]);
    expect(result.dynamic[0]?.reason).toContain('import()');
    expect(result.dynamic[1]?.reason).toContain('require()');
  });

  it('accepts a template literal without substitutions', () => {
    expect(only('const m = await import(`./plain`);').specifier).toBe('./plain');
  });

  it('ignores import-looking text in strings and comments', () => {
    expect(
      scan("const s = \"import x from './nope'\"; // import y from './nope2'").imports,
    ).toEqual([]);
  });

  it('parses JSX and plain JavaScript files', () => {
    expect(
      only("import React from 'react'; export const A = () => <div />;", 'a.tsx').specifier,
    ).toBe('react');
    expect(only("const x = require('./x');", 'a.cjs').kind).toBe('require');
  });

  it('truncates very long statements in the stored text', () => {
    const names = Array.from({ length: 80 }, (_, i) => `name${i}`).join(', ');
    expect(only(`import { ${names} } from './big';`).text.length).toBeLessThanOrEqual(200);
  });

  it('does not throw on broken syntax', () => {
    expect(() => scan("import { from './x'; const = ;")).not.toThrow();
  });
});
