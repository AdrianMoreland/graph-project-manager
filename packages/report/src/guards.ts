import type { EndpointEntity, Snapshot } from '@gpm/model';
import { esc } from './html.js';

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** More deviating endpoints than this go into a collapsed table. */
const MANY_ROWS = 15;

const keyOf = (e: EndpointEntity) => `${(e.guards ?? []).join(',')}|${e.public ? 'public' : ''}`;
const label = (guards: readonly string[]) => (guards.length > 0 ? guards.join(', ') : 'none');

/**
 * Effective guards per endpoint: global (`APP_GUARD`), class and method `@UseGuards`, and the
 * `@Public()` opt-out. When every endpoint has the same set, one sentence says so. Otherwise a grid
 * lists the endpoints that differ from the most common set, one column per guard. Facts only: a
 * public endpoint is stated, not judged. Guards written as middleware or inside handlers are not seen.
 */
export function guardsHtml(snapshot: Snapshot): string {
  const endpoints = snapshot.entities.filter((e): e is EndpointEntity => e.type === 'endpoint');
  if (endpoints.length === 0) return '';

  const counts = new Map<string, EndpointEntity[]>();
  for (const e of endpoints) counts.set(keyOf(e), [...(counts.get(keyOf(e)) ?? []), e]);
  const [usual] = [...counts].sort((a, b) => b[1].length - a[1].length || cmp(a[0], b[0]));
  const usualEndpoint = usual?.[1][0];
  const usualGuards = usualEndpoint?.guards ?? [];
  const usualPublic = Boolean(usualEndpoint?.public);

  const intro = `<h2 id="guards">Guards</h2>
<p class="note">Guards that apply to each endpoint: global ones (<code>APP_GUARD</code>), <code>@UseGuards</code> on the controller and on the method, and the <code>@Public()</code> opt-out. Guards written as middleware or checked inside a handler are not seen.</p>`;

  if (counts.size === 1) {
    return `${intro}
<p>All ${plural(endpoints.length, 'endpoint')} have the same guards: <strong>${esc(label(usualGuards))}</strong>${usualPublic ? ', and all are public' : ''}.</p>`;
  }

  const deviating = endpoints
    .filter((e) => keyOf(e) !== usual?.[0])
    .sort((a, b) => cmp(a.path, b.path) || cmp(a.method, b.method));
  const columns = [...new Set(endpoints.flatMap((e) => e.guards ?? []))].sort();
  const head = [...columns, 'Public']
    .map((c) => `<th class="col" scope="col">${esc(c)}</th>`)
    .join('');
  const rows = deviating
    .map((e) => {
      const cells = [
        ...columns.map((g) =>
          (e.guards ?? []).includes(g) ? '<td class="r">●</td>' : '<td></td>',
        ),
        e.public ? '<td class="w">●</td>' : '<td></td>',
      ].join('');
      return `<tr><th scope="row"><span class="verb">${esc(e.method)}</span> <span class="mono">${esc(e.path)}</span></th>${cells}</tr>`;
    })
    .join('');
  const table = `<div class="diagram crud-wrap"><table class="crud"><thead><tr><th></th>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
  return `${intro}
<p>${plural(usual?.[1].length ?? 0, 'endpoint')} have the most common set: <strong>${esc(label(usualGuards))}</strong>${usualPublic ? ', public' : ''}. The ${plural(deviating.length, 'endpoint')} below differ from it; a shaded dot marks <code>@Public()</code>.</p>
${deviating.length > MANY_ROWS ? `<details><summary>${plural(deviating.length, 'endpoint')} that differ</summary>${table}</details>` : table}`;
}
