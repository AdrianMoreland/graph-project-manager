import type { PackageMatrix } from '@gpm/analysis';
import { clipText, esc } from './html.js';
import { COLOR, MONO } from './theme.js';

const CELL_W = 52;
const CELL_H = 36;
const GAP = 4;
const LEFT = 220;
const TOP = 44;

/** Ink ramp: opacity never decreases with the value (0.07 to 0.65). */
export function rampOpacity(value: number, max: number): number {
  return max <= 0 ? 0.07 : Math.max(0.07, (value / max) * 0.65);
}

/**
 * Package dependency matrix as a heatmap: row depends on column. Rows and columns are the same
 * packages in layer order, so ordinary dependencies sit above the diagonal; anything below it
 * closes a cycle and is drawn in the accent colour. Every package is named; nothing is dropped.
 */
export function renderMatrix(
  matrix: PackageMatrix,
  slug: string,
  flagged: ReadonlySet<string> = new Set(),
  noun = 'package',
): string {
  const n = matrix.order.length;
  const s = esc(slug);
  const width = LEFT + n * (CELL_W + GAP) + 32;
  const bodyBottom = TOP + n * (CELL_H + GAP);
  const height = bodyBottom + 72;
  const values = matrix.cells.flat().flatMap((c) => (c && !c.back ? [c.imports] : []));
  const max = Math.max(0, ...values);

  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-labelledby="${s}-title ${s}-desc">`,
    `<title id="${s}-title">${esc(noun.charAt(0).toUpperCase() + noun.slice(1))} dependency matrix</title>`,
    `<desc id="${s}-desc">Matrix of ${n} ${esc(noun)}s. A filled cell means the row ${esc(noun)} imports from the column ${esc(noun)}; the number is how many imports. Cells below the diagonal close a dependency cycle.</desc>`,
    `<rect width="100%" height="100%" fill="${COLOR.paper}"/>`,
  ];
  matrix.order.forEach((p, i) => {
    const y = TOP + i * (CELL_H + GAP);
    const x = LEFT + i * (CELL_W + GAP);
    out.push(
      `<text x="${LEFT - 12}" y="${y + CELL_H / 2 + 3}" text-anchor="end" font-size="9" fill="${COLOR.ink}" font-family="${MONO}"><title>${esc(p.name)}</title>${i + 1}  ${esc(clipText(p.name, 24))}</text>`,
      `<text x="${x + CELL_W / 2}" y="${TOP - 14}" text-anchor="middle" font-size="9" fill="${COLOR.muted}" font-family="${MONO}">${i + 1}</text>`,
    );
  });
  matrix.cells.forEach((row, r) =>
    row.forEach((cell, c) => {
      const x = LEFT + c * (CELL_W + GAP);
      const y = TOP + r * (CELL_H + GAP);
      const rowName = matrix.order[r]?.name ?? '';
      const colName = matrix.order[c]?.name ?? '';
      out.push(
        `<rect x="${x}" y="${y}" width="${CELL_W}" height="${CELL_H}" fill="${COLOR.paper}"/>`,
      );
      if (r === c) {
        out.push(
          `<rect x="${x}" y="${y}" width="${CELL_W}" height="${CELL_H}" fill="${COLOR.paper2}"/>`,
        );
      } else if (cell) {
        const fill = cell.back
          ? 'rgba(235,108,54,0.85)'
          : `rgba(45,49,66,${rampOpacity(cell.imports, max).toFixed(2)})`;
        const flag = flagged.has(`${cell.from}>${cell.to}`);
        const ink = cell.back || rampOpacity(cell.imports, max) >= 0.4 ? COLOR.paper : COLOR.ink;
        out.push(
          `<rect data-row="${esc(rowName)}" data-col="${esc(colName)}" data-value="${cell.imports}"${cell.back ? ' data-focal="true"' : ''}${flag ? ' data-flag="true"' : ''} x="${x}" y="${y}" width="${CELL_W}" height="${CELL_H}" fill="${fill}"${cell.back ? ` stroke="${COLOR.accent}" stroke-width="1.2"` : flag ? ` stroke="${COLOR.accent}" stroke-width="2.4"` : ''}><title>${esc(rowName)} imports from ${esc(colName)}: ${cell.imports}${cell.typeOnly ? ' (type-only)' : ''}${flag ? ' (breaks a rule)' : ''}</title></rect>`,
          `<text x="${x + CELL_W / 2}" y="${y + CELL_H / 2 + 3}" text-anchor="middle" font-size="9" fill="${ink}" font-family="${MONO}">${cell.imports}${cell.typeOnly ? '*' : ''}</text>`,
        );
      } else {
        out.push(
          `<rect x="${x}" y="${y}" width="${CELL_W}" height="${CELL_H}" fill="none" stroke="${COLOR.rule}" stroke-width="0.8"/>`,
        );
      }
    }),
  );

  // Legend: a ramp strip, the accent cell and the type-only mark.
  const ly = bodyBottom + 24;
  out.push(
    `<line x1="24" y1="${ly - 8}" x2="${width - 24}" y2="${ly - 8}" stroke="${COLOR.rule}" stroke-width="0.8"/>`,
    `<text x="24" y="${ly + 12}" font-size="8" fill="${COLOR.muted}" font-family="${MONO}" letter-spacing="0.14em">LEGEND</text>`,
  );
  let x = 96;
  out.push(
    `<text x="${x}" y="${ly + 12}" font-size="8" fill="${COLOR.muted}" font-family="${MONO}">FEW IMPORTS</text>`,
  );
  x += 76;
  for (const o of [0.07, 0.2, 0.35, 0.5, 0.65]) {
    out.push(`<rect x="${x}" y="${ly + 2}" width="16" height="12" fill="rgba(45,49,66,${o})"/>`);
    x += 18;
  }
  out.push(
    `<text x="${x + 6}" y="${ly + 12}" font-size="8" fill="${COLOR.muted}" font-family="${MONO}">MANY</text>`,
  );
  x += 60;
  out.push(
    `<rect x="${x}" y="${ly + 2}" width="16" height="12" fill="rgba(235,108,54,0.85)" stroke="${COLOR.accent}"/>`,
    `<text x="${x + 22}" y="${ly + 12}" font-size="8" fill="${COLOR.muted}" font-family="${MONO}">CLOSES A CYCLE</text>`,
    `<text x="${x + 130}" y="${ly + 12}" font-size="8" fill="${COLOR.muted}" font-family="${MONO}">* TYPE-ONLY</text>`,
    ...(flagged.size > 0
      ? [
          `<rect x="${x + 220}" y="${ly + 2}" width="16" height="12" fill="none" stroke="${COLOR.accent}" stroke-width="2.4"/>`,
          `<text x="${x + 242}" y="${ly + 12}" font-size="8" fill="${COLOR.muted}" font-family="${MONO}">BREAKS A RULE</text>`,
        ]
      : []),
    '</svg>',
  );
  return out.join('');
}
