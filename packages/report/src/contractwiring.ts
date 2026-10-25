import type { ContractEntity, DtoEntity, EndpointEntity, Snapshot } from '@gpm/model';
import { endpointGroups } from './endpoints.js';
import { esc } from './html.js';

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const validated = (e: EndpointEntity) => Boolean(e.response) && (e.rawInputs ?? []).length === 0;
const where = (e: EndpointEntity) => `${e.file}:${e.line}`;

/** A collapsed list of facts, or a plain "none" when there are no gaps. */
function gap(title: string, items: string[]): string {
  return items.length === 0
    ? `<p class="note">${esc(title)}: none.</p>`
    : `<details><summary>${esc(title)}: ${items.length}</summary><ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul></details>`;
}

/**
 * Contract wiring: for each endpoint, the DTO classes that validate its response, body and query,
 * and the contract schema each DTO wraps. Everything is read from source (`createZodDto(schema)`,
 * `@ZodSerializerDto(Dto)`, `@Body()` and `@Query()` parameter types) and stated as fact: a gap is
 * not a defect. Shown only when the project has DTOs.
 */
export function contractWiringHtml(snapshot: Snapshot): string {
  const dtos = snapshot.entities.filter((e): e is DtoEntity => e.type === 'dto');
  if (dtos.length === 0) return '';
  const endpoints = snapshot.entities.filter((e): e is EndpointEntity => e.type === 'endpoint');
  const contracts = snapshot.entities.filter((e): e is ContractEntity => e.type === 'contract');
  const dtoName = new Map(dtos.map((d) => [d.id, d.name]));
  const show = (id: string | null | undefined) => (id ? esc(dtoName.get(id) ?? id) : '—');

  const groups = endpointGroups(snapshot);
  const coverage = groups
    .map((g) => {
      const all = [...g.controllers.values()].flat();
      const ok = all.filter(validated).length;
      return `<tr><td>${esc(g.name)}</td><td>${all.length}</td><td>${ok}</td><td>${Math.round((100 * ok) / all.length)}%</td></tr>`;
    })
    .join('');

  const wiring = groups
    .map((g) => {
      const rows = [...g.controllers.values()]
        .flat()
        .sort((a, b) => cmp(a.path, b.path) || cmp(a.method, b.method))
        .map((e) => {
          const raw = e.rawInputs ?? [];
          return `<tr><td><span class="verb">${esc(e.method)}</span> <span class="mono">${esc(e.path)}</span></td><td>${show(e.response)}</td><td>${raw.includes('body') ? '<em>not a DTO</em>' : show(e.body)}</td><td>${raw.includes('query') ? '<em>not a DTO</em>' : show(e.query)}</td></tr>`;
        })
        .join('');
      return `<details><summary>${esc(g.name)} <span class="note">· ${plural(g.count, 'endpoint')}</span></summary><table><thead><tr><th>Endpoint</th><th>Response</th><th>Body</th><th>Query</th></tr></thead><tbody>${rows}</tbody></table></details>`;
    })
    .join('\n');

  const usedDtos = new Set(endpoints.flatMap((e) => [e.response, e.body, e.query]).filter(Boolean));
  const schemas = new Set(dtos.flatMap((d) => (d.schema ? [d.schema] : [])));
  const gaps = [
    gap(
      'Endpoints with no response DTO',
      endpoints
        .filter((e) => !e.response)
        .map((e) => `${esc(e.method)} <span class="mono">${esc(e.path)}</span> · ${esc(where(e))}`),
    ),
    gap(
      'Endpoints with a body or query that is not a DTO',
      endpoints
        .filter((e) => (e.rawInputs ?? []).length > 0)
        .map(
          (e) =>
            `${esc(e.method)} <span class="mono">${esc(e.path)}</span> (${(e.rawInputs ?? []).join(', ')}) · ${esc(where(e))}`,
        ),
    ),
    gap(
      'DTO classes no endpoint uses',
      dtos
        .filter((d) => !usedDtos.has(d.id))
        .map((d) => `${esc(d.name)} · ${esc(`${d.file}:${d.line}`)}`),
    ),
    gap(
      'Contract schemas no DTO wraps',
      contracts
        .filter((c) => !schemas.has(c.name))
        .map((c) => `${esc(c.name)} · ${esc(`${c.file}:${c.line}`)}`),
    ),
  ].join('\n');

  const contractRows = contracts
    .map((c) => {
      const wrapping = dtos.filter((d) => d.schema === c.name);
      const used = endpoints.filter((e) =>
        wrapping.some((d) => [e.response, e.body, e.query].includes(d.id)),
      ).length;
      return `<tr><td class="mono">${esc(c.name)}</td><td>${wrapping.map((d) => esc(d.name)).join(', ') || '—'}</td><td>${used}</td><td>${c.clients.map(esc).join(', ') || '—'}</td></tr>`;
    })
    .join('');
  const contractTable =
    contracts.length === 0
      ? ''
      : `<details><summary>${plural(contracts.length, 'contract schema')}: DTOs, endpoints and client packages</summary><table><thead><tr><th>Schema</th><th>Wrapped by</th><th>Endpoints</th><th>Client packages</th></tr></thead><tbody>${contractRows}</tbody></table><p class="note">Endpoints counts every endpoint whose response, body or query is a DTO wrapping the schema, so it shows how far a change reaches. Client packages import the schema by name and hold no DTO.</p></details>`;

  return `<h2 id="contracts">Contract wiring</h2>
<p class="note">${plural(dtos.length, 'DTO class', 'DTO classes')} built with <code>createZodDto</code>. An endpoint counts as validated when its response has a DTO and every <code>@Body()</code> or <code>@Query()</code> parameter is a DTO class. Read from source; nothing is run, and a DTO built any other way is listed under Coverage.</p>
<table><thead><tr><th>Module</th><th>Endpoints</th><th>Validated</th><th>Share</th></tr></thead><tbody>${coverage}</tbody></table>
${gaps}
${contractTable}
${wiring}`;
}
