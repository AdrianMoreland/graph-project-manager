import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { snapshot } from '@gpm/model';
import { afterEach, describe, expect, it } from 'vitest';
import { extract } from './extract.js';
import { withExtractors } from './extractor.js';
import { nestExtractor } from './nest.js';
import { createSnapshot } from './snapshot.js';

const fixture = fileURLToPath(new URL('../fixtures/nest-app', import.meta.url));
const run = (root: string, exclude: string[] = []) => nestExtractor.extract({ root, exclude });

const temp: string[] = [];
afterEach(() => {
  for (const d of temp.splice(0)) rmSync(d, { recursive: true, force: true });
});
function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'gpm-nest-'));
  temp.push(dir);
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), content);
  }
  return dir;
}

describe('nest module extractor', () => {
  it('finds every @Module class with its line', async () => {
    const { entities } = await run(fixture);
    expect(entities.map((e) => e.id)).toEqual([
      'nest:src/app.module.ts#AppModule',
      'nest:src/config.module.ts#ConfigModule',
      'nest:src/core/core.module.ts#CoreModule',
      'nest:src/orders.module.ts#OrdersModule',
      'nest:src/users.module.ts#UsersModule',
    ]);
    expect(entities[0]).toMatchObject({ type: 'nest_module', name: 'AppModule', line: 20 });
  });

  it('draws plain, re-exported, forwardRef and dynamic imports, each with its source line', async () => {
    const { edges } = await run(fixture);
    const summary = edges.map(
      (e) =>
        `${e.from.split('#')[1]}->${e.to.split('#')[1]} ${e.attributes.forwardRef ? 'forwardRef' : e.attributes.dynamic ? 'dynamic' : 'static'} @${e.evidence[0]?.startLine}`,
    );
    expect(summary).toEqual([
      'AppModule->ConfigModule dynamic @14',
      'AppModule->CoreModule static @13',
      'AppModule->OrdersModule forwardRef @16',
      'AppModule->UsersModule static @12',
      'OrdersModule->CoreModule static @5',
      'OrdersModule->UsersModule forwardRef @5',
      'UsersModule->OrdersModule forwardRef @4',
    ]);
    expect(edges[0]).toMatchObject({
      type: 'imports_module',
      origin: 'inferred',
      assurance: 'deterministic',
    });
    expect(edges[0]?.evidence[0]?.text).toBe('ConfigModule.forRoot({ debug: true })');
  });

  it('lists the dynamic module and the unreadable spread as limitations, and an uninstalled external one', async () => {
    const { limitations } = await run(fixture);
    expect(limitations.map((l) => `${l.file}:${l.line} ${l.reason.split(':')[0]}`)).toEqual([
      'src/app.module.ts:14 dynamic module ConfigModule.forRoot()',
      'src/app.module.ts:15 module import does not resolve to a class; not read',
      'src/app.module.ts:17 module import is not a class reference; not read',
    ]);
  });

  it('is empty without @Module and leaves out excluded paths', async () => {
    const dir = project({ 'src/a.ts': 'export class A {}\n' });
    expect(await run(dir)).toEqual({ entities: [], edges: [], limitations: [] });
    expect((await run(fixture, ['src'])).entities).toEqual([]);
  });

  it('reports imports that are not written as a list in place', async () => {
    const dir = project({
      'src/a.module.ts':
        "import { Module } from '@nestjs/common';\nconst list = [];\n@Module({ imports: list })\nexport class A {}\n",
    });
    const out = await run(dir);
    expect(out.entities).toHaveLength(1);
    expect(out.limitations).toMatchObject([{ file: 'src/a.module.ts', line: 3 }]);
  });

  it('follows a path alias from the nearest tsconfig', async () => {
    const dir = project({
      'tsconfig.json': JSON.stringify({
        compilerOptions: {
          experimentalDecorators: true,
          moduleResolution: 'bundler',
          module: 'esnext',
          baseUrl: '.',
          paths: { '@app/*': ['src/*'] },
        },
      }),
      'src/a.module.ts':
        "import { Module } from '@nestjs/common';\nimport { B } from '@app/b.module';\n@Module({ imports: [B] })\nexport class A {}\n",
      'src/b.module.ts':
        "import { Module } from '@nestjs/common';\n@Module({})\nexport class B {}\n",
    });
    const out = await run(dir);
    expect(out.edges.map((e) => `${e.from}->${e.to}`)).toEqual([
      'nest:src/a.module.ts#A->nest:src/b.module.ts#B',
    ]);
  });

  it('ends up in a valid snapshot with a stable content hash', async () => {
    const meta = { commit: 'c', dirty: false, createdAt: 't', toolVersion: '0' };
    const build = async () =>
      createSnapshot(
        await withExtractors(await extract({ root: fixture }), [nestExtractor], {
          root: fixture,
          exclude: [],
        }),
        meta,
      );
    const a = await build();
    expect(snapshot.safeParse(a).success).toBe(true);
    expect(a.entities.filter((e) => e.type === 'nest_module')).toHaveLength(5);
    expect((await build()).contentHash).toBe(a.contentHash);
  });
});
