import type { EndpointEntity, NestModuleEntity, Snapshot } from '@gpm/model';
import { esc } from './html.js';

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const NO_MODULE = 'Not listed in any module';

interface Group {
  name: string;
  controllers: Map<string, EndpointEntity[]>;
  count: number;
}

/** Endpoints grouped by the module that lists their controller, then by controller. */
export function endpointGroups(snapshot: Snapshot): Group[] {
  const names = new Map(
    snapshot.entities
      .filter((e): e is NestModuleEntity => e.type === 'nest_module')
      .map((m) => [m.id, m.name]),
  );
  const groups = new Map<string, Group>();
  const endpoints = snapshot.entities.filter((e): e is EndpointEntity => e.type === 'endpoint');
  for (const e of endpoints) {
    const name = (e.module && names.get(e.module)) ?? NO_MODULE;
    const group = groups.get(name) ?? { name, controllers: new Map(), count: 0 };
    group.controllers.set(e.controller, [...(group.controllers.get(e.controller) ?? []), e]);
    group.count += 1;
    groups.set(name, group);
  }
  return [...groups.values()].sort((a, b) =>
    a.name === NO_MODULE ? 1 : b.name === NO_MODULE ? -1 : cmp(a.name, b.name),
  );
}

/** The API surface section: a count per module and one collapsed table per controller. */
export function endpointsHtml(snapshot: Snapshot): string {
  const groups = endpointGroups(snapshot);
  if (groups.length === 0) return '';
  const total = groups.reduce((n, g) => n + g.count, 0);
  const controllers = groups.reduce((n, g) => n + g.controllers.size, 0);

  const summary = groups
    .map((g) => `<tr><td>${esc(g.name)}</td><td>${g.controllers.size}</td><td>${g.count}</td></tr>`)
    .join('');
  const details = groups
    .map((g) => {
      const tables = [...g.controllers]
        .sort((a, b) => cmp(a[0], b[0]))
        .map(([controller, list]) => {
          const rows = [...list]
            .sort((a, b) => a.line - b.line || cmp(a.path, b.path))
            .map(
              (e) =>
                `<tr><td><span class="verb">${esc(e.method)}</span></td><td class="mono">${esc(e.path)}</td><td class="mono">${esc(e.handler)}</td><td class="mono">${esc(`${e.file}:${e.line}`)}</td></tr>`,
            )
            .join('');
          return `<h4>${esc(controller)}</h4><table><thead><tr><th>Method</th><th>Path</th><th>Handler</th><th>Where</th></tr></thead><tbody>${rows}</tbody></table>`;
        })
        .join('');
      return `<details><summary>${esc(g.name)} <span class="note">· ${plural(g.count, 'endpoint')}</span></summary>${tables}</details>`;
    })
    .join('\n');

  return `<h2 id="api">API surface</h2>
<p class="note">${plural(total, 'endpoint')} in ${plural(controllers, 'controller')}, read from route decorators in the source. A global prefix is included when it is written as a string in the code; computed paths show as <code>(computed)</code> and are listed under Coverage. Each endpoint belongs to the module that lists its controller.</p>
<table><thead><tr><th>Module</th><th>Controllers</th><th>Endpoints</th></tr></thead><tbody>${summary}</tbody></table>
${details}`;
}
