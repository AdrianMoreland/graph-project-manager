import { analyzeSnapshot } from '@gpm/analysis';
import type { EndpointEntity, NestModuleEntity, Snapshot } from '@gpm/model';
import { describe, expect, it } from 'vitest';
import { endpointGroups, endpointsHtml } from './endpoints.js';
import { renderReport } from './report.js';
import { snap } from './testing.js';

const mod = (name: string): NestModuleEntity => ({
  type: 'nest_module',
  id: `nest:src/${name}.ts#${name}`,
  name,
  path: `src/${name}.ts`,
  line: 3,
});
const endpoint = (
  controller: string,
  handler: string,
  method: string,
  path: string,
  module: string | null,
  line = 5,
): EndpointEntity => ({
  type: 'endpoint',
  id: `endpoint:src/${controller}.ts#${controller}.${handler}:${method} ${path}`,
  method,
  path,
  controller,
  handler,
  file: `src/${controller}.ts`,
  line,
  module: module ? mod(module).id : null,
});

const withApi = (): Snapshot => {
  const s = snap({ files: [['a.ts', 'app']] });
  return {
    ...s,
    entities: [
      ...s.entities,
      mod('Users'),
      mod('Orders'),
      endpoint('UsersController', 'list', 'GET', '/api/users', 'Users', 6),
      endpoint('UsersController', 'create', 'POST', '/api/users', 'Users', 9),
      endpoint('OrdersController', 'open', 'GET', '/api/orders/<script>', 'Orders'),
      endpoint('LooseController', 'health', 'GET', '/api/health', null),
    ],
  };
};

describe('API surface section', () => {
  it('is absent when there are no endpoints', () => {
    expect(endpointsHtml(snap({ files: [['a.ts', 'app']] }))).toBe('');
  });

  it('groups by module then controller and puts unassigned controllers last', () => {
    const groups = endpointGroups(withApi());
    expect(groups.map((g) => `${g.name}:${g.count}`)).toEqual([
      'Orders:1',
      'Users:2',
      'Not listed in any module:1',
    ]);
    expect([...(groups[1]?.controllers.keys() ?? [])]).toEqual(['UsersController']);
  });

  it('lists each endpoint with method, path, handler and line, and escapes text', () => {
    const html = endpointsHtml(withApi());
    expect(html).toContain('4 endpoints in 3 controllers');
    expect(html).toContain(
      '<td><span class="verb">POST</span></td><td class="mono">/api/users</td>',
    );
    expect(html).toContain('src/UsersController.ts:9');
    expect(html).toContain('/api/orders/&lt;script&gt;');
    expect(html).not.toContain('<script>');
  });
});

describe('report page', () => {
  const s = withApi();
  const html = renderReport({
    snapshot: s,
    findings: analyzeSnapshot(s).findings,
    excerpts: new Map(),
    generatedAt: '2026-10-24T12:00:00.000Z',
    toolVersion: '0.0.0',
  });

  it('links to the API surface section', () => {
    expect(html).toContain('<a href="#api">API surface</a>');
    expect(html).toContain('<h2 id="api">');
  });

  it('has a dark mode switch that works without scripts', () => {
    expect(html).toContain('<input type="checkbox" class="dark-mode" id="dark-mode">');
    expect(html).toContain('for="dark-mode"');
    expect(html).toContain('html:has(.dark-mode:checked)');
    expect(html).not.toContain('<script');
  });
});
