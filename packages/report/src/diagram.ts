import { clipText, esc } from './html.js';
import { COLOR, MONO, SANS } from './theme.js';

/*
 * Layered dependency diagram, following the editorial conventions: ranked rows (dependents above
 * what they depend on), orthogonal connectors with rounded corners, a separate attach point for
 * every connector on a box edge, long and cycle-closing connectors routed through side lanes so
 * they never pass behind a box, and labels only where they sit on open canvas.
 */

export const NODE_W = 160;
export const NODE_H = 56;
const COL_GAP = 40;
const LANE = 14;
const TRACK = 12;
const CORNER = 8;
const MIN_GAP = 56;

export interface DiagramNode {
  id: string;
  label: string;
  sub: string;
  /** Tooltip with the untruncated name. */
  title?: string;
  /** Text of the fan-in badge, for example `3 in`. */
  badge?: string;
  kind: 'internal' | 'aggregate' | 'leaf';
  rank: number;
}

export interface DiagramLink {
  from: string;
  to: string;
  /** Closes a cycle: drawn upward in the accent colour, dashed, around the outside. */
  back: boolean;
  typeOnly: boolean;
  /** Breaks a configured rule: drawn as a solid accent line. */
  flag?: boolean;
  /** Class name put on the link's group, so a page can show or hide a set of links with CSS. */
  group?: string;
}

export interface DiagramSpec {
  /** Prefix for element IDs; unique per diagram on a page. */
  slug: string;
  title: string;
  desc: string;
  nodes: DiagramNode[];
  links: DiagramLink[];
}

export interface Pt {
  x: number;
  y: number;
}
export interface Rect extends Pt {
  w: number;
  h: number;
}

export interface Layout {
  width: number;
  height: number;
  /** Bottom of the drawing; the legend strip starts below it. */
  contentBottom: number;
  nodes: { node: DiagramNode; rect: Rect }[];
  paths: { link: DiagramLink; points: Pt[]; label?: Rect }[];
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const key = (l: { from: string; to: string }) => `${l.from}\0${l.to}`;

/** Orders nodes inside each row to reduce crossings (barycentre sweeps, deterministic). */
function orderRows(spec: DiagramSpec): string[][] {
  const rows = Math.max(0, ...spec.nodes.map((n) => n.rank)) + 1;
  const byRank: string[][] = Array.from({ length: rows }, () => []);
  for (const n of [...spec.nodes].sort((a, b) => cmp(a.label, b.label) || cmp(a.id, b.id))) {
    byRank[n.rank]?.push(n.id);
  }
  const forward = spec.links.filter((l) => !l.back);
  const index = new Map<string, number>();
  const refresh = () => byRank.forEach((row) => row.forEach((id, i) => index.set(id, i)));
  refresh();
  const sweep = (r: number, neighbours: (id: string) => string[]) => {
    const row = byRank[r];
    if (!row) return;
    const score = new Map(
      row.map((id) => {
        const near = neighbours(id).map((n) => index.get(n) ?? 0);
        return [
          id,
          near.length ? near.reduce((a, b) => a + b, 0) / near.length : (index.get(id) ?? 0),
        ];
      }),
    );
    row.sort(
      (a, b) =>
        (score.get(a) ?? 0) - (score.get(b) ?? 0) || (index.get(a) ?? 0) - (index.get(b) ?? 0),
    );
    refresh();
  };
  for (let pass = 0; pass < 3; pass++) {
    for (let r = 1; r < rows; r++)
      sweep(r, (id) => forward.filter((l) => l.to === id).map((l) => l.from));
    for (let r = rows - 2; r >= 0; r--)
      sweep(r, (id) => forward.filter((l) => l.from === id).map((l) => l.to));
  }
  return byRank;
}

/** Greedy interval colouring: horizontal runs in one gap get separate tracks when they overlap. */
function assignTracks(runs: { id: string; a: number; b: number }[]): {
  tracks: Map<string, number>;
  count: number;
} {
  const sorted = [...runs].sort(
    (p, q) => Math.min(p.a, p.b) - Math.min(q.a, q.b) || cmp(p.id, q.id),
  );
  const ends: number[] = [];
  const tracks = new Map<string, number>();
  for (const r of sorted) {
    const lo = Math.min(r.a, r.b);
    const hi = Math.max(r.a, r.b);
    let t = ends.findIndex((end) => end + 10 < lo);
    if (t < 0) {
      t = ends.length;
      ends.push(hi);
    } else {
      ends[t] = hi;
    }
    tracks.set(r.id, t);
  }
  return { tracks, count: ends.length };
}

export function layoutDiagram(spec: DiagramSpec): Layout {
  if (spec.nodes.length === 0)
    return { width: 320, height: 96, contentBottom: 36, nodes: [], paths: [] };

  const rows = orderRows(spec);
  const rankOf = new Map(spec.nodes.map((n) => [n.id, n.rank]));
  const nodeOf = new Map(spec.nodes.map((n) => [n.id, n]));
  const links = spec.links.filter((l) => nodeOf.has(l.from) && nodeOf.has(l.to));

  // Local x positions (content starts at 0).
  const contentW = Math.max(
    ...rows.map((r) => r.length * NODE_W + Math.max(0, r.length - 1) * COL_GAP),
  );
  const cx = new Map<string, number>();
  const xOf = new Map<string, number>();
  for (const row of rows) {
    const rowW = row.length * NODE_W + Math.max(0, row.length - 1) * COL_GAP;
    const start = (contentW - rowW) / 2;
    row.forEach((id, i) => {
      const x = start + i * (NODE_W + COL_GAP);
      xOf.set(id, x);
      cx.set(id, x + NODE_W / 2);
    });
  }

  const forward = links.filter((l) => !l.back);
  const back = links.filter((l) => l.back);

  // Attach points: forward links use a node's bottom (out) and top (in); back links take the last
  // point on the opposite side so they never share a point with a forward link.
  const bottom = new Map<string, string[]>(); // node -> link keys, left to right
  const top = new Map<string, string[]>();
  const push = (m: Map<string, string[]>, id: string, k: string) =>
    m.set(id, [...(m.get(id) ?? []), k]);
  for (const id of spec.nodes.map((n) => n.id)) {
    const outs = forward
      .filter((l) => l.from === id)
      .sort((p, q) => (cx.get(p.to) ?? 0) - (cx.get(q.to) ?? 0));
    const ins = forward
      .filter((l) => l.to === id)
      .sort((p, q) => (cx.get(p.from) ?? 0) - (cx.get(q.from) ?? 0));
    outs.forEach((l) => push(bottom, id, key(l)));
    ins.forEach((l) => push(top, id, key(l)));
  }
  for (const l of back) {
    const same = rankOf.get(l.from) === rankOf.get(l.to);
    push(top, l.from, key(l)); // leaves the cycle's lower node through its top
    push(same ? top : bottom, l.to, key(l)); // and arrives at the upper node
  }
  const portX = (map: Map<string, string[]>, id: string, k: string): number => {
    const list = map.get(id) ?? [];
    const i = Math.max(0, list.indexOf(k));
    // Top points sit a little right of bottom points so that an out-point of one row never lands
    // on the same x as an in-point of the row below it (their stubs would overlap in the gap).
    const slot = (NODE_W * (i + 1)) / (list.length + 1);
    const nudge = map === top ? Math.min(5.5, (NODE_W - slot) / 2) : 0;
    return (xOf.get(id) ?? 0) + slot + nudge;
  };

  // Side lanes for connectors that skip rows, and for cycle-closing connectors.
  const long = forward
    .filter((l) => (rankOf.get(l.to) ?? 0) - (rankOf.get(l.from) ?? 0) > 1)
    .sort((p, q) => {
      const sp = (rankOf.get(p.to) ?? 0) - (rankOf.get(p.from) ?? 0);
      const sq = (rankOf.get(q.to) ?? 0) - (rankOf.get(q.from) ?? 0);
      return sp - sq || cmp(key(p), key(q));
    });
  const leftLane = new Map<string, number>();
  const rightLane = new Map<string, number>();
  let leftCount = 0;
  let rightCount = 0;
  for (const l of long) {
    const mid = ((cx.get(l.from) ?? 0) + (cx.get(l.to) ?? 0)) / 2;
    if (mid < contentW / 2) leftLane.set(key(l), leftCount++);
    else rightLane.set(key(l), rightCount++);
  }
  const backLane = new Map<string, number>();
  const sameRankBack = back.filter((l) => rankOf.get(l.from) === rankOf.get(l.to));
  const laneBack = back.filter((l) => !sameRankBack.includes(l));
  laneBack.forEach((l, i) => backLane.set(key(l), rightCount + i));

  const marginL = 24 + leftCount * LANE;
  const marginR = 24 + (rightCount + laneBack.length) * LANE + (laneBack.length > 0 ? 56 : 0);
  const laneLocalX = (k: string): number => {
    const l = leftLane.get(k);
    if (l !== undefined) return -12 - LANE * l;
    const r = rightLane.get(k);
    if (r !== undefined) return contentW + 12 + LANE * r;
    return contentW + 12 + LANE * (backLane.get(k) ?? 0);
  };

  // Horizontal runs per gap (gap g lies between row g and row g+1; gap -1 is above row 0).
  const runs = new Map<number, { id: string; a: number; b: number }[]>();
  const addRun = (gap: number, id: string, a: number, b: number) =>
    runs.set(gap, [...(runs.get(gap) ?? []), { id, a, b }]);
  for (const l of forward) {
    const k = key(l);
    const rf = rankOf.get(l.from) ?? 0;
    const rt = rankOf.get(l.to) ?? 0;
    const ux = portX(bottom, l.from, k);
    const vx = portX(top, l.to, k);
    if (rt - rf === 1) {
      if (ux !== vx) addRun(rf, k, ux, vx);
    } else {
      const lx = laneLocalX(k);
      addRun(rf, `${k}#a`, ux, lx);
      addRun(rt - 1, `${k}#b`, lx, vx);
    }
  }
  for (const l of back) {
    const k = key(l);
    const rb = rankOf.get(l.from) ?? 0;
    const ra = rankOf.get(l.to) ?? 0;
    const bx = portX(top, l.from, k);
    if (rb === ra) {
      addRun(rb - 1, `${k}#s`, bx, portX(top, l.to, k));
    } else {
      const lx = laneLocalX(k);
      addRun(rb - 1, `${k}#b`, bx, lx);
      addRun(ra, `${k}#a`, portX(bottom, l.to, k), lx);
    }
  }
  const trackOf = new Map<string, number>();
  const trackCount = new Map<number, number>();
  for (const [gap, list] of runs) {
    const { tracks, count } = assignTracks(list);
    tracks.forEach((t, id) => trackOf.set(id, t));
    trackCount.set(gap, count);
  }
  const gapHeight = (gap: number) => {
    const t = trackCount.get(gap) ?? 0;
    return gap < 0 ? (t > 0 ? 16 + TRACK * t : 0) : Math.max(MIN_GAP, 16 + TRACK * t);
  };

  // Vertical positions.
  const rowY: number[] = [];
  const gapTop = new Map<number, number>();
  let y = 16;
  gapTop.set(-1, y);
  y += gapHeight(-1);
  rows.forEach((_row, r) => {
    rowY[r] = y;
    y += NODE_H;
    gapTop.set(r, y);
    if (r < rows.length - 1) y += gapHeight(r);
  });
  const contentBottom = y + 16;
  const trackY = (gap: number, id: string) =>
    (gapTop.get(gap) ?? 0) + 14 + TRACK * (trackOf.get(id) ?? 0);

  const nodes = spec.nodes.map((node) => ({
    node,
    rect: { x: (xOf.get(node.id) ?? 0) + marginL, y: rowY[node.rank] ?? 0, w: NODE_W, h: NODE_H },
  }));
  const shift = (p: Pt): Pt => ({ x: p.x + marginL, y: p.y });
  const rowTop = (id: string) => rowY[rankOf.get(id) ?? 0] ?? 0;

  const paths: Layout['paths'] = [];
  for (const l of forward) {
    const k = key(l);
    const rf = rankOf.get(l.from) ?? 0;
    const rt = rankOf.get(l.to) ?? 0;
    const ux = portX(bottom, l.from, k);
    const vx = portX(top, l.to, k);
    const uBot = rowTop(l.from) + NODE_H;
    const vTop = rowTop(l.to);
    let pts: Pt[];
    if (rt - rf === 1) {
      const yt = trackY(rf, k);
      pts =
        ux === vx
          ? [
              { x: ux, y: uBot },
              { x: vx, y: vTop },
            ]
          : [
              { x: ux, y: uBot },
              { x: ux, y: yt },
              { x: vx, y: yt },
              { x: vx, y: vTop },
            ];
    } else {
      const lx = laneLocalX(k);
      const y1 = trackY(rf, `${k}#a`);
      const y2 = trackY(rt - 1, `${k}#b`);
      pts = [
        { x: ux, y: uBot },
        { x: ux, y: y1 },
        { x: lx, y: y1 },
        { x: lx, y: y2 },
        { x: vx, y: y2 },
        { x: vx, y: vTop },
      ];
    }
    paths.push({ link: l, points: pts.map(shift) });
  }
  for (const l of back) {
    const k = key(l);
    const rb = rankOf.get(l.from) ?? 0;
    const ra = rankOf.get(l.to) ?? 0;
    const bx = portX(top, l.from, k);
    const bTop = rowTop(l.from);
    let pts: Pt[];
    let label: Rect | undefined;
    if (rb === ra) {
      const ax = portX(top, l.to, k);
      const y1 = trackY(rb - 1, `${k}#s`);
      pts = [
        { x: bx, y: bTop },
        { x: bx, y: y1 },
        { x: ax, y: y1 },
        { x: ax, y: bTop },
      ];
    } else {
      const lx = laneLocalX(k);
      const y1 = trackY(rb - 1, `${k}#b`);
      const y2 = trackY(ra, `${k}#a`);
      const ax = portX(bottom, l.to, k);
      const aBot = rowTop(l.to) + NODE_H;
      pts = [
        { x: bx, y: bTop },
        { x: bx, y: y1 },
        { x: lx, y: y1 },
        { x: lx, y: y2 },
        { x: ax, y: y2 },
        { x: ax, y: aBot },
      ];
      const mid = (y1 + y2) / 2;
      label = { x: lx + marginL + 9, y: mid - 6, w: 40, h: 12 };
    }
    paths.push({ link: l, points: pts.map(shift), ...(label ? { label } : {}) });
  }

  return {
    width: contentW + marginL + marginR,
    height: contentBottom + 64,
    contentBottom,
    nodes,
    paths,
  };
}

/** SVG path with quarter-circle corners at every bend. */
export function roundedPath(points: readonly Pt[], radius = CORNER): string {
  const first = points[0];
  if (!first) return '';
  let d = `M${first.x} ${first.y}`;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1] as Pt;
    const cur = points[i] as Pt;
    const next = points[i + 1];
    if (!next) {
      d += ` L${cur.x} ${cur.y}`;
      continue;
    }
    const d1 = Math.abs(cur.x - prev.x) + Math.abs(cur.y - prev.y);
    const d2 = Math.abs(next.x - cur.x) + Math.abs(next.y - cur.y);
    const r = Math.min(radius, d1 / 2, d2 / 2);
    const ux = Math.sign(cur.x - prev.x);
    const uy = Math.sign(cur.y - prev.y);
    const vx = Math.sign(next.x - cur.x);
    const vy = Math.sign(next.y - cur.y);
    const sweep = ux * vy - uy * vx > 0 ? 1 : 0;
    d += ` L${cur.x - ux * r} ${cur.y - uy * r} A${r} ${r} 0 0 ${sweep} ${cur.x + vx * r} ${cur.y + vy * r}`;
  }
  return d;
}

export interface LegendOptions {
  fanIn: boolean;
  cycle: boolean;
  typeOnly: boolean;
  flag: boolean;
}

const text = (
  x: number,
  y: number,
  size: number,
  fill: string,
  family: string,
  content: string,
  extra = '',
) =>
  `<text x="${x}" y="${y}" fill="${fill}" font-size="${size}" font-family="${family}" ${extra}>${esc(content)}</text>`;

/** Renders a laid-out diagram as one accessible inline SVG. */
export function drawDiagram(spec: DiagramSpec, layout: Layout, legend: LegendOptions): string {
  const s = esc(spec.slug);
  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${layout.width} ${layout.height}" width="${layout.width}" height="${layout.height}" role="img" aria-labelledby="${s}-title ${s}-desc">`,
    `<title id="${s}-title">${esc(spec.title)}</title>`,
    `<desc id="${s}-desc">${esc(spec.desc)}</desc>`,
    '<defs>',
    `<marker id="${s}-arrow" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><polygon points="0 0, 8 3, 0 6" fill="${COLOR.muted}"/></marker>`,
    `<marker id="${s}-arrow-accent" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><polygon points="0 0, 8 3, 0 6" fill="${COLOR.accent}"/></marker>`,
    '</defs>',
    `<rect width="100%" height="100%" fill="${COLOR.paper}"/>`,
  );

  // Connectors first, so boxes paint over them. A paper-coloured halo under each line makes a
  // crossing read as one line passing over the other.
  for (const p of layout.paths) {
    const d = roundedPath(p.points);
    const accent = p.link.back || Boolean(p.link.flag);
    parts.push(
      `<g${p.link.group ? ` class="${esc(p.link.group)}"` : ''} data-from="${esc(p.link.from)}" data-to="${esc(p.link.to)}">`,
      `<path d="${d}" fill="none" stroke="${COLOR.paper}" stroke-width="5" stroke-linejoin="round"/>`,
      `<path d="${d}" fill="none" stroke="${accent ? COLOR.accent : COLOR.muted}" stroke-width="${accent ? 1.5 : 1.2}"${
        p.link.back ? ' stroke-dasharray="5,4"' : p.link.typeOnly ? ' stroke-dasharray="2,3"' : ''
      } stroke-linejoin="round" marker-end="url(#${s}-${accent ? 'arrow-accent' : 'arrow'})"/>`,
      '</g>',
    );
    if (p.label) {
      parts.push(
        `<rect x="${p.label.x}" y="${p.label.y}" width="${p.label.w}" height="${p.label.h}" rx="2" fill="${COLOR.paper}"/>`,
        text(
          p.label.x + p.label.w / 2,
          p.label.y + 9,
          8,
          COLOR.accent,
          MONO,
          'CYCLE',
          'text-anchor="middle" letter-spacing="0.06em"',
        ),
      );
    }
  }

  for (const { node, rect } of layout.nodes) {
    const fill =
      node.kind === 'aggregate'
        ? 'rgba(45,49,66,0.03)'
        : node.kind === 'leaf'
          ? 'rgba(45,49,66,0.05)'
          : COLOR.white;
    const stroke =
      node.kind === 'aggregate'
        ? 'rgba(45,49,66,0.30)'
        : node.kind === 'leaf'
          ? COLOR.muted
          : COLOR.ink;
    const cxm = rect.x + rect.w / 2;
    parts.push(
      `<g data-node="${esc(node.id)}">`,
      `<title>${esc(node.title ?? node.label)}</title>`,
      `<rect x="${rect.x}" y="${rect.y}" width="${rect.w}" height="${rect.h}" rx="6" fill="${COLOR.paper}"/>`,
      `<rect x="${rect.x}" y="${rect.y}" width="${rect.w}" height="${rect.h}" rx="6" fill="${fill}" stroke="${stroke}" stroke-width="1"/>`,
    );
    if (node.badge) {
      parts.push(
        `<rect x="${rect.x + rect.w - 44}" y="${rect.y + 6}" width="38" height="12" rx="2" fill="transparent" stroke="rgba(45,49,66,0.30)" stroke-width="0.8"/>`,
        text(
          rect.x + rect.w - 25,
          rect.y + 15,
          8,
          COLOR.muted,
          MONO,
          node.badge,
          'text-anchor="middle"',
        ),
      );
    }
    parts.push(
      text(
        cxm,
        rect.y + 34,
        12,
        COLOR.ink,
        SANS,
        clipText(node.label, 19),
        'font-weight="600" text-anchor="middle"',
      ),
      text(cxm, rect.y + 48, 9, COLOR.muted, MONO, clipText(node.sub, 24), 'text-anchor="middle"'),
      '</g>',
    );
  }

  // Legend: a horizontal strip below the diagram.
  const ly = layout.contentBottom + 24;
  parts.push(
    `<line x1="24" y1="${ly - 8}" x2="${layout.width - 24}" y2="${ly - 8}" stroke="${COLOR.rule}" stroke-width="0.8"/>`,
    text(24, ly + 12, 8, COLOR.muted, MONO, 'LEGEND', 'letter-spacing="0.14em"'),
  );
  let lx = 96;
  const item = (draw: string, label: string, width: number) => {
    parts.push(
      draw.replaceAll('{x}', String(lx)),
      text(lx + 36, ly + 12, 8, COLOR.muted, MONO, label, 'letter-spacing="0.06em"'),
    );
    lx += width;
  };
  item(
    `<line x1="{x}" y1="${ly + 9}" x2="${lx + 28}" y2="${ly + 9}" stroke="${COLOR.muted}" stroke-width="1.2" marker-end="url(#${s}-arrow)"/>`,
    'DEPENDS ON',
    150,
  );
  if (legend.typeOnly) {
    item(
      `<line x1="{x}" y1="${ly + 9}" x2="${lx + 28}" y2="${ly + 9}" stroke="${COLOR.muted}" stroke-width="1.2" stroke-dasharray="2,3" marker-end="url(#${s}-arrow)"/>`,
      'TYPE-ONLY',
      130,
    );
  }
  if (legend.flag) {
    item(
      `<line x1="{x}" y1="${ly + 9}" x2="${lx + 28}" y2="${ly + 9}" stroke="${COLOR.accent}" stroke-width="1.5" marker-end="url(#${s}-arrow-accent)"/>`,
      'BREAKS A RULE',
      160,
    );
  }
  if (legend.cycle) {
    item(
      `<line x1="{x}" y1="${ly + 9}" x2="${lx + 28}" y2="${ly + 9}" stroke="${COLOR.accent}" stroke-width="1.5" stroke-dasharray="5,4" marker-end="url(#${s}-arrow-accent)"/>`,
      'CLOSES A CYCLE',
      170,
    );
  }
  if (legend.fanIn) {
    item(
      `<rect x="{x}" y="${ly + 2}" width="30" height="12" rx="2" fill="transparent" stroke="rgba(45,49,66,0.30)" stroke-width="0.8"/>`,
      'N IN = DEPENDENTS',
      170,
    );
  }
  parts.push('</svg>');
  return parts.join('');
}

/** Lays out and draws a diagram in one step. */
export function renderDiagram(
  spec: DiagramSpec,
  legend: Partial<LegendOptions> = {},
): { svg: string; layout: Layout } {
  const layout = layoutDiagram(spec);
  const options: LegendOptions = {
    fanIn: legend.fanIn ?? spec.nodes.some((n) => n.badge),
    cycle: legend.cycle ?? spec.links.some((l) => l.back),
    typeOnly: legend.typeOnly ?? spec.links.some((l) => l.typeOnly),
    flag: legend.flag ?? spec.links.some((l) => l.flag),
  };
  // A narrow diagram still needs room for its legend strip.
  const legendWidth =
    96 +
    150 +
    (options.typeOnly ? 130 : 0) +
    (options.cycle ? 170 : 0) +
    (options.flag ? 160 : 0) +
    (options.fanIn ? 170 : 0) +
    24;
  layout.width = Math.max(layout.width, legendWidth);
  return { svg: drawDiagram(spec, layout, options), layout };
}
