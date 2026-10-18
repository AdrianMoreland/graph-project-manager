import type { Layout, Pt, Rect } from './diagram.js';

/** Geometry checks for the connector rules; used by the tests and available to a self-check. */

interface Seg {
  a: Pt;
  b: Pt;
  path: number;
}

const horizontal = (s: Seg) => s.a.y === s.b.y;

function segments(layout: Layout): Seg[] {
  const out: Seg[] = [];
  layout.paths.forEach((p, path) => {
    for (let i = 1; i < p.points.length; i++) {
      out.push({ a: p.points[i - 1] as Pt, b: p.points[i] as Pt, path });
    }
  });
  return out;
}

const inside = (r: Rect, p: Pt) => p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h;

/** True when an axis-aligned segment passes through the interior of a rectangle. */
function crosses(s: Seg, r: Rect): boolean {
  const x1 = Math.min(s.a.x, s.b.x);
  const x2 = Math.max(s.a.x, s.b.x);
  const y1 = Math.min(s.a.y, s.b.y);
  const y2 = Math.max(s.a.y, s.b.y);
  return (
    x2 > r.x &&
    x1 < r.x + r.w &&
    y2 > r.y &&
    y1 < r.y + r.h &&
    !(x1 === x2 && (x1 <= r.x || x1 >= r.x + r.w)) &&
    !(y1 === y2 && (y1 <= r.y || y1 >= r.y + r.h))
  );
}

export interface Violation {
  rule: string;
  detail: string;
}

export function checkGeometry(layout: Layout): Violation[] {
  const found: Violation[] = [];
  const rects = new Map(layout.nodes.map((n) => [n.node.id, n.rect]));

  layout.paths.forEach((p, i) => {
    const name = `${p.link.from} -> ${p.link.to}`;
    // Rule 1: orthogonal only.
    for (let k = 1; k < p.points.length; k++) {
      const a = p.points[k - 1] as Pt;
      const b = p.points[k] as Pt;
      if (a.x !== b.x && a.y !== b.y)
        found.push({ rule: '1 orthogonal', detail: `${name} has a diagonal segment` });
    }
    // Rule 5: no transit behind a box that is not an endpoint.
    for (let k = 1; k < p.points.length; k++) {
      const seg: Seg = { a: p.points[k - 1] as Pt, b: p.points[k] as Pt, path: i };
      for (const [id, rect] of rects) {
        if (id === p.link.from || id === p.link.to) continue;
        if (crosses(seg, rect))
          found.push({ rule: '5 transit', detail: `${name} passes behind ${id}` });
      }
    }
    // A connector must not run through the interior of its own endpoints either.
    for (let k = 2; k < p.points.length - 1; k++) {
      const mid = p.points[k] as Pt;
      for (const id of [p.link.from, p.link.to]) {
        const r = rects.get(id);
        if (r && inside(r, mid))
          found.push({ rule: '5 transit', detail: `${name} bends inside ${id}` });
      }
    }
  });

  // Rule 3: no two connectors share a stretch of line.
  const segs = segments(layout);
  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 1; j < segs.length; j++) {
      const s = segs[i] as Seg;
      const t = segs[j] as Seg;
      if (s.path === t.path) continue;
      if (horizontal(s) && horizontal(t) && s.a.y === t.a.y) {
        const overlap =
          Math.min(Math.max(s.a.x, s.b.x), Math.max(t.a.x, t.b.x)) -
          Math.max(Math.min(s.a.x, s.b.x), Math.min(t.a.x, t.b.x));
        if (overlap > 0)
          found.push({ rule: '3 overlap', detail: `horizontal overlap at y=${s.a.y}` });
      } else if (!horizontal(s) && !horizontal(t) && s.a.x === t.a.x) {
        const overlap =
          Math.min(Math.max(s.a.y, s.b.y), Math.max(t.a.y, t.b.y)) -
          Math.max(Math.min(s.a.y, s.b.y), Math.min(t.a.y, t.b.y));
        if (overlap > 0)
          found.push({ rule: '3 overlap', detail: `vertical overlap at x=${s.a.x}` });
      } else if (horizontal(s) !== horizontal(t)) {
        continue;
      } else {
        // Parallel runs closer than 8px but not identical would read as one thick line.
        if (horizontal(s) && Math.abs(s.a.y - t.a.y) < 8) {
          const overlap =
            Math.min(Math.max(s.a.x, s.b.x), Math.max(t.a.x, t.b.x)) -
            Math.max(Math.min(s.a.x, s.b.x), Math.min(t.a.x, t.b.x));
          if (overlap > 0)
            found.push({
              rule: '3 overlap',
              detail: `parallel runs ${Math.abs(s.a.y - t.a.y)}px apart at y=${s.a.y}`,
            });
        }
      }
    }
  }

  // Rule 4: every connector has its own attach point, at least 12px from the next one.
  for (const { node, rect } of layout.nodes) {
    for (const edgeY of [rect.y, rect.y + rect.h]) {
      const xs: number[] = [];
      layout.paths.forEach((p) => {
        for (const pt of [p.points[0] as Pt, p.points[p.points.length - 1] as Pt]) {
          if (pt.y === edgeY && pt.x >= rect.x && pt.x <= rect.x + rect.w) xs.push(pt.x);
        }
      });
      xs.sort((a, b) => a - b);
      for (let k = 1; k < xs.length; k++) {
        const gap = (xs[k] as number) - (xs[k - 1] as number);
        if (gap < 12)
          found.push({
            rule: '4 attach points',
            detail: `${node.id} has attach points ${gap}px apart`,
          });
      }
    }
  }

  // Rule 6: a label mask must not overlap a node.
  for (const p of layout.paths) {
    if (!p.label) continue;
    for (const { node, rect } of layout.nodes) {
      const l = p.label;
      if (
        l.x < rect.x + rect.w &&
        l.x + l.w > rect.x &&
        l.y < rect.y + rect.h &&
        l.y + l.h > rect.y
      ) {
        found.push({ rule: '6 label mask', detail: `label overlaps ${node.id}` });
      }
    }
  }

  // Everything must lie inside the canvas.
  for (const p of layout.paths) {
    for (const pt of p.points) {
      if (pt.x < 0 || pt.x > layout.width || pt.y < 0 || pt.y > layout.height) {
        found.push({ rule: 'canvas', detail: `${p.link.from} -> ${p.link.to} leaves the canvas` });
      }
    }
    if (p.label && (p.label.x + p.label.w > layout.width || p.label.x < 0)) {
      found.push({ rule: 'canvas', detail: 'label leaves the canvas' });
    }
  }
  return found;
}
