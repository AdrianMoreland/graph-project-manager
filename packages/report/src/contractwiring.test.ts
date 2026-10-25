import type { ContractEntity, DtoEntity, EndpointEntity } from '@gpm/model';
import { describe, expect, it } from 'vitest';
import { contractWiringHtml } from './contractwiring.js';
import { renderReport } from './report.js';
import { snap } from './testing.js';

const dto = (name: string, schema: string | null): DtoEntity => ({
  type: 'dto',
  id: `dto:src/dto.ts#${name}`,
  name,
  file: 'src/dto.ts',
  line: 3,
  schema,
});
const contract = (name: string, clients: string[] = []): ContractEntity => ({
  type: 'contract',
  id: `contract:c.ts#${name}`,
  name,
  file: 'c.ts',
  line: 1,
  clients,
});
const endpoint = (handler: string, extra: Partial<EndpointEntity> = {}): EndpointEntity => ({
  type: 'endpoint',
  id: `endpoint:src/c.ts#C.${handler}:GET /${handler}`,
  method: 'GET',
  path: `/${handler}`,
  controller: 'C',
  handler,
  file: 'src/c.ts',
  line: 5,
  module: null,
  ...extra,
});
const withAll = () => {
  const s = snap({ files: [['a.ts', 'app']] });
  return {
    ...s,
    entities: [
      ...s.entities,
      dto('UserDto', 'userSchema'),
      dto('IdleDto', 'userSchema'),
      dto('<X>', null),
      contract('userSchema', ['@fx/web']),
      contract('orphan'),
      endpoint('ok', { response: 'dto:src/dto.ts#UserDto' }),
      endpoint('bare'),
      endpoint('raw', { response: 'dto:src/dto.ts#UserDto', rawInputs: ['body'] }),
    ],
  };
};

describe('contract wiring section', () => {
  it('is absent without DTOs', () => {
    expect(contractWiringHtml(snap({ files: [['a.ts', 'app']] }))).toBe('');
  });

  it('counts validated endpoints per module', () => {
    const html = contractWiringHtml(withAll());
    expect(html).toContain(
      '<tr><td>Not listed in any module</td><td>3</td><td>1</td><td>33%</td></tr>',
    );
  });

  it('lists gaps as plain facts', () => {
    const html = contractWiringHtml(withAll());
    expect(html).toContain('Endpoints with no response DTO: 1');
    expect(html).toContain('Endpoints with a body or query that is not a DTO: 1');
    expect(html).toContain('DTO classes no endpoint uses: 2');
    expect(html).toContain('Contract schemas no DTO wraps: 1');
    expect(html).toContain('<em>not a DTO</em>');
  });

  it('shows how many endpoints share a schema and which clients import it', () => {
    const html = contractWiringHtml(withAll());
    expect(html).toContain(
      '<td class="mono">userSchema</td><td>UserDto, IdleDto</td><td>2</td><td>@fx/web</td>',
    );
    expect(html).toContain('<td class="mono">orphan</td><td>—</td><td>0</td><td>—</td>');
  });

  it('escapes names and appears in the report with a link', () => {
    const s = withAll();
    const html = renderReport({
      snapshot: s,
      findings: [],
      excerpts: new Map(),
      generatedAt: '2026-10-25T12:00:00.000Z',
      toolVersion: '0.0.0',
    });
    expect(html).toContain('&lt;X&gt;');
    expect(html).not.toContain('<X>');
    expect(html).toContain('<a href="#contracts">Contract wiring</a>');
  });
});
