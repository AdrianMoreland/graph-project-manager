import type { EndpointEntity } from '@gpm/model';
import { describe, expect, it } from 'vitest';
import { guardsHtml } from './guards.js';
import { renderReport } from './report.js';
import { snap } from './testing.js';

const endpoint = (
  handler: string,
  guards: string[],
  isPublic = false,
  path = `/${handler}`,
): EndpointEntity => ({
  type: 'endpoint',
  id: `endpoint:src/c.ts#C.${handler}:GET ${path}`,
  method: 'GET',
  path,
  controller: 'C',
  handler,
  file: 'src/c.ts',
  line: 5,
  module: null,
  guards,
  ...(isPublic ? { public: true } : {}),
});
const withEndpoints = (list: EndpointEntity[]) => {
  const s = snap({ files: [['a.ts', 'app']] });
  return { ...s, entities: [...s.entities, ...list] };
};

describe('guards section', () => {
  it('is absent without endpoints', () => {
    expect(guardsHtml(snap({ files: [['a.ts', 'app']] }))).toBe('');
  });

  it('says so in one sentence when every endpoint has the same guards', () => {
    const html = guardsHtml(withEndpoints([endpoint('a', ['Jwt']), endpoint('b', ['Jwt'])]));
    expect(html).toContain('All 2 endpoints have the same guards: <strong>Jwt</strong>.');
    expect(html).not.toContain('<table');
  });

  it('says none when there are no guards at all', () => {
    expect(guardsHtml(withEndpoints([endpoint('a', [])]))).toContain('<strong>none</strong>');
  });

  it('lists only the endpoints that differ, one column per guard, public shaded', () => {
    const html = guardsHtml(
      withEndpoints([
        endpoint('a', ['Jwt']),
        endpoint('b', ['Jwt']),
        endpoint('c', ['Jwt'], true, '/open'),
        endpoint('d', ['Admin', 'Jwt'], false, '/admin'),
      ]),
    );
    expect(html).toContain('2 endpoints have the most common set: <strong>Jwt</strong>');
    expect(html).toContain(
      '<span class="mono">/open</span></th><td></td><td class="r">●</td><td class="w">●</td>',
    );
    expect(html).toContain(
      '<span class="mono">/admin</span></th><td class="r">●</td><td class="r">●</td><td></td>',
    );
    expect(html).not.toContain('>/a<');
  });

  it('escapes names and appears in the report with a link', () => {
    const s = withEndpoints([endpoint('a', ['<G>']), endpoint('b', [])]);
    const html = renderReport({
      snapshot: s,
      findings: [],
      excerpts: new Map(),
      generatedAt: '2026-10-25T12:00:00.000Z',
      toolVersion: '0.0.0',
    });
    expect(html).toContain('&lt;G&gt;');
    expect(html).toContain('<a href="#guards">Guards</a>');
  });
});
