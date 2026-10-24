import { analyzeModules } from '@gpm/analysis';
import type { Edge, Snapshot } from '@gpm/model';
import { esc } from './html.js';

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** More shared tables than this go into a collapsed list: a long list stops saying anything. */
const MANY_SHARED = 8;

const isWrite = (e: Edge) => (e.attributes.ops ?? []).some((op) => op !== 'R');

/**
 * Module-by-table access matrix. Rows are modules in layer order (importers above what they
 * import), columns are tables with the most-touched first. A cell holds the letters C, R, U, D;
 * cells that write are shaded with the accent tint. Below it, tables that more than one module
 * writes to are named as a fact, not as a defect.
 */
export function dataAccessHtml(snapshot: Snapshot): string {
  const accesses = snapshot.edges.filter((e) => e.type === 'accesses');
  if (accesses.length === 0) return '';
  const moduleNames = new Map(
    snapshot.entities.flatMap((e) => (e.type === 'nest_module' ? [[e.id, e.name] as const] : [])),
  );
  const tableNames = new Map(
    snapshot.entities.flatMap((e) => (e.type === 'db_model' ? [[e.id, e.name] as const] : [])),
  );

  const touching = new Map<string, Set<string>>();
  const writing = new Map<string, Set<string>>();
  for (const e of accesses) {
    touching.set(e.to, (touching.get(e.to) ?? new Set()).add(e.from));
    if (isWrite(e)) writing.set(e.to, (writing.get(e.to) ?? new Set()).add(e.from));
  }
  const columns = [...touching.keys()].sort(
    (a, b) =>
      (touching.get(b)?.size ?? 0) - (touching.get(a)?.size ?? 0) ||
      cmp(tableNames.get(a) ?? a, tableNames.get(b) ?? b),
  );
  const used = new Set(accesses.map((e) => e.from));
  const layered = analyzeModules(snapshot).nodes.map((n) => n.id);
  const rows = [
    ...layered.filter((id) => used.has(id)),
    ...[...used].filter((id) => !layered.includes(id)),
  ];
  const cell = new Map(accesses.map((e) => [`${e.from}|${e.to}`, e]));

  const head = columns
    .map((c) => `<th class="col" scope="col">${esc(tableNames.get(c) ?? c)}</th>`)
    .join('');
  const body = rows
    .map((r) => {
      const cells = columns
        .map((c) => {
          const e = cell.get(`${r}|${c}`);
          if (!e) return '<td></td>';
          const ops = (e.attributes.ops ?? []).join('');
          const tip = `${moduleNames.get(r) ?? r} ${ops} ${tableNames.get(c) ?? c}: ${plural(e.evidence.length, 'call')}`;
          return `<td class="${isWrite(e) ? 'w' : 'r'}" title="${esc(tip)}">${esc(ops)}</td>`;
        })
        .join('');
      return `<tr><th scope="row">${esc(moduleNames.get(r) ?? r)}</th>${cells}</tr>`;
    })
    .join('');

  const shared = [...writing]
    .filter(([, mods]) => mods.size > 1)
    .map(
      ([table, mods]) =>
        `<li><strong>${esc(tableNames.get(table) ?? table)}</strong>: ${[...mods]
          .map((m) => moduleNames.get(m) ?? m)
          .sort()
          .map(esc)
          .join(', ')}</li>`,
    )
    .sort();

  return `<h2 id="access">Data access</h2>
<p class="note">${plural(rows.length, 'module')} and ${plural(columns.length, 'table')}. <strong>C</strong> create, <strong>R</strong> read, <strong>U</strong> update, <strong>D</strong> delete; shaded cells write. Found by reading Prisma calls (<code>db.user.findMany(...)</code>) and giving each call to the module whose folder holds the file. This is a judgement, not a trace of who calls whom; raw SQL and files outside every module folder are listed under Coverage.</p>
<div class="diagram crud-wrap"><table class="crud"><thead><tr><th></th>${head}</tr></thead><tbody>${body}</tbody></table></div>
${
  shared.length > 0
    ? shared.length > MANY_SHARED
      ? `<details><summary>${plural(shared.length, 'table')} written by more than one module</summary><ul>${shared.join('')}</ul></details>`
      : `<h4>Tables written by more than one module</h4><ul>${shared.join('')}</ul>`
    : '<p class="note">No table is written by more than one module.</p>'
}`;
}
