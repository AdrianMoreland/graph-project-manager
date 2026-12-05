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
    const entities = (await run(fixture)).entities.filter((e) => e.type === 'nest_module');
    expect(entities.map((e) => e.id)).toEqual([
      'nest:src/app.module.ts#AppModule',
      'nest:src/auth.module.ts#AuthModule',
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
      'OrdersModule->CoreModule static @6',
      'OrdersModule->UsersModule forwardRef @6',
      'UsersModule->OrdersModule forwardRef @5',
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
      'src/orders.controller.ts:10 route path is computed; the endpoint shows (computed)',
      'src/users.controller.ts:14 endpoint is versioned; its path does not include the version',
    ]);
  });

  it('reads every route with its full path, handler, line and the module that lists the controller', async () => {
    const endpoints = (await run(fixture)).entities.filter((e) => e.type === 'endpoint');
    expect(
      endpoints.map(
        (e) =>
          `${e.method} ${e.path} ${e.controller}.${e.handler}:${e.line} ${e.module?.split('#')[1] ?? '-'}`,
      ),
    ).toEqual([
      'POST /api/guarded/admin GuardedController.admin:16 -',
      'GET /api/guarded/open GuardedController.open:12 -',
      'GET /api/health LooseController.health:6 -',
      'GET /api/orders/open OrdersController.open:8 OrdersModule',
      'PATCH /api/orders/(computed) OrdersController.update:11 OrdersModule',
      'POST /api/users/create UsersController.create:12 UsersModule',
      'POST /api/users/register UsersController.create:12 UsersModule',
      'GET /api/users UsersController.list:6 UsersModule',
      'GET /api/users/:id UsersController.one:9 UsersModule',
      'DELETE /api/users/:id UsersController.remove:16 UsersModule',
    ]);
  });

  it('collects global, class and method guards and the public opt-out', async () => {
    const byHandler = new Map(
      (await run(fixture)).entities.flatMap((e) =>
        e.type === 'endpoint' ? [[`${e.controller}.${e.handler}`, e] as const] : [],
      ),
    );
    expect(byHandler.get('GuardedController.open')).toMatchObject({
      guards: ['JwtGuard', 'RolesGuard'],
      public: true,
    });
    expect(byHandler.get('GuardedController.admin')).toMatchObject({
      guards: ['AdminGuard', 'JwtGuard', 'RolesGuard'],
    });
    expect(byHandler.get('GuardedController.admin')?.public).toBeUndefined();
    expect(byHandler.get('UsersController.list')?.guards).toEqual(['JwtGuard']);
  });

  it('shows a computed global prefix as a limitation and leaves the prefix out', async () => {
    const dir = project({
      'src/main.ts':
        'declare const p: string;\nconst app = { setGlobalPrefix(_: string) {} };\napp.setGlobalPrefix(p);\n',
      'src/a.controller.ts':
        "import { Controller, Get } from '@nestjs/common';\n@Controller('a')\nexport class A {\n  @Get('x')\n  x() {}\n}\n",
    });
    const out = await run(dir);
    expect(out.entities.map((e) => e.type === 'endpoint' && e.path)).toEqual(['/a/x']);
    expect(out.limitations).toMatchObject([{ file: 'src/main.ts', line: 3 }]);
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

  it('reads DTOs built with a configured wrapper around createZodDto', async () => {
    const root = project({
      'src/dto.ts': [
        "import { createDto } from './dto-generator';",
        "import { loginSchema } from './schemas';",
        "export class LoginDto extends createDto(loginSchema, 'LoginDto') {}",
      ].join('\n'),
      'src/auth.controller.ts': [
        "import { Body, Controller, Post } from '@nestjs/common';",
        "import { LoginDto } from './dto';",
        "@Controller('auth')",
        'export class AuthController {',
        "  @Post('login') login(@Body() body: LoginDto) { return body; }",
        '}',
      ].join('\n'),
      'src/app.module.ts': [
        "import { Module } from '@nestjs/common';",
        "import { AuthController } from './auth.controller';",
        '@Module({ controllers: [AuthController] })',
        'export class AppModule {}',
      ].join('\n'),
    });
    const dtos = async (dtoFactories?: string[]) =>
      (await nestExtractor.extract({ root, exclude: [], dtoFactories })).entities.filter(
        (e) => e.type === 'dto',
      );
    expect(await dtos()).toEqual([]);
    expect(await dtos(['createDto'])).toMatchObject([{ name: 'LoginDto', schema: 'loginSchema' }]);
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
    expect(a.entities.filter((e) => e.type === 'nest_module')).toHaveLength(6);
    expect(a.entities.filter((e) => e.type === 'endpoint')).toHaveLength(10);
    expect((await build()).contentHash).toBe(a.contentHash);
  });
});
