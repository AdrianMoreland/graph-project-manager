import { fileURLToPath } from 'node:url';
import { snapshot } from '@gpm/model';
import { describe, expect, it } from 'vitest';
import { contractsExtractor } from './contracts.js';
import { extract } from './extract.js';
import { withExtractors } from './extractor.js';
import { nestExtractor } from './nest.js';
import { prismaExtractor } from './prisma.js';
import { createSnapshot } from './snapshot.js';

const fixture = fileURLToPath(new URL('../fixtures/contract-app', import.meta.url));
const contractModels = { createUserBody: 'User', ghostSchema: 'Nope' };
const scan = async () =>
  withExtractors(
    await extract({ root: fixture }),
    [prismaExtractor, nestExtractor, contractsExtractor],
    { root: fixture, exclude: [], contractModels },
  );

describe('endpoint to contract wiring', () => {
  it('reads each DTO and the schema it wraps, and says when it cannot', async () => {
    const dtos = (await scan()).entities.filter((e) => e.type === 'dto');
    expect(dtos.map((d) => `${d.name}:${d.schema}:${d.line}`)).toEqual([
      'CreateUserDto:createUserBody:5',
      'IdleDto:userSchema:6',
      'OddDto:null:7',
      'UserDto:userSchema:4',
    ]);
  });

  it('records a DTO built any other way as a limitation', async () => {
    const { limitations } = await scan();
    expect(limitations.filter((l) => /createZodDto/.test(l.reason))).toMatchObject([
      { file: 'apps/api/src/dto.ts', line: 7 },
    ]);
  });

  it('gives each endpoint its response, body and query DTO and flags raw inputs', async () => {
    const endpoints = (await scan()).entities.filter((e) => e.type === 'endpoint');
    const brief = (id: string | null | undefined) => id?.split('#')[1] ?? '-';
    expect(
      endpoints.map(
        (e) =>
          `${e.method} ${e.path} r=${brief(e.response)} b=${brief(e.body)} q=${brief(e.query)} raw=${(e.rawInputs ?? []).join('+') || '-'}`,
      ),
    ).toEqual([
      'POST /users r=UserDto b=CreateUserDto q=- raw=-',
      'GET /users r=UserDto b=- q=- raw=query',
      'GET /users/named r=UserDto b=- q=- raw=-',
      'POST /users/raw r=- b=- q=- raw=body',
    ]);
  });

  it('lists the exported Zod schemas and the packages that import them', async () => {
    const contracts = (await scan()).entities.filter((e) => e.type === 'contract');
    expect(contracts.map((c) => `${c.name}:${c.clients.join('+') || '-'}`)).toEqual([
      'accountSchema:-',
      'createUserBody:-',
      'ghostSchema:-',
      'orphanSchema:-',
      'spreadSchema:-',
      'userSchema:@fx/web',
    ]);
  });

  it('reads each shape and maps contracts to models by config or by the fooSchema convention', async () => {
    const contracts = (await scan()).entities.filter((e) => e.type === 'contract');
    const by = (name: string) => contracts.find((c) => c.name === name);
    expect(by('accountSchema')).toMatchObject({ model: 'db:Account', mapping: 'convention' });
    expect(by('createUserBody')).toMatchObject({ model: 'db:User', mapping: 'configured' });
    expect(by('userSchema')).toMatchObject({ model: 'db:User', mapping: 'convention' });
    for (const none of ['ghostSchema', 'orphanSchema', 'spreadSchema']) {
      expect(by(none)?.mapping).toBeUndefined();
    }
    expect(
      by('accountSchema')?.shape?.map(
        (f) => `${f.name}:${f.kind}${f.optional ? '?' : ''}${f.nullable ? ' | null' : ''}`,
      ),
    ).toEqual([
      'active:boolean',
      'balance:string',
      'extra:string',
      'id:number',
      'nickname:string?',
      'owner:ref? | null',
    ]);
    expect(by('spreadSchema')?.shape).toBeUndefined();
  });

  it('records a mapping to a model that does not exist, and an unreadable mapped shape', async () => {
    const { limitations } = await scan();
    expect(limitations.filter((l) => /mapped to Nope/.test(l.reason))).toHaveLength(1);
    const odd = await contractsExtractor.extract({
      root: fixture,
      exclude: [],
      known: (await scan()).entities,
      contractModels: { spreadSchema: 'User' },
    });
    expect(odd.limitations.map((l) => l.reason)).toContain(
      'shape of spreadSchema could not be read; its fields are not compared with User',
    );
  });

  it('does nothing without DTOs and ends up in a valid snapshot with a stable hash', async () => {
    expect(await contractsExtractor.extract({ root: fixture, exclude: [], known: [] })).toEqual({
      entities: [],
      edges: [],
      limitations: [],
    });
    const meta = { commit: 'c', dirty: false, createdAt: 't', toolVersion: '0' };
    const a = createSnapshot(await scan(), meta);
    expect(snapshot.safeParse(a).success).toBe(true);
    expect(createSnapshot(await scan(), meta).contentHash).toBe(a.contentHash);
  });
});

describe('a schema name exported by more than one package', () => {
  const clash = fileURLToPath(new URL('../fixtures/contract-clash', import.meta.url));
  const scanClash = async () =>
    withExtractors(await extract({ root: clash }), [nestExtractor, contractsExtractor], {
      root: clash,
      exclude: [],
    });

  it('marks only the package each DTO imports its schema from as a contract package', async () => {
    const contracts = (await scanClash()).entities.filter((e) => e.type === 'contract');
    expect(contracts.map((c) => `${c.file}#${c.name}`)).toEqual([
      'apps/admin/src/schemas.ts#auditSchema',
      'packages/contracts/src/index.ts#roleSchema',
      'packages/contracts/src/index.ts#userSchema',
    ]);
  });
});
