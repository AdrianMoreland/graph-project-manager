import type { ExploreEgo } from '@gpm/model';
import cytoscape from 'cytoscape';
import { useEffect, useRef } from 'react';

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888888';
}

/** A file shows its name on the canvas; the full path is in the list next to it. */
export function shortLabel(type: string, label: string): string {
  return type === 'file' ? label.slice(label.lastIndexOf('/') + 1) : label;
}

/**
 * Draws an ego graph at the positions gpm computed (`preset`, ADR 0009): no layout runs in the
 * browser. Files in the blast radius get a double accent border; selecting a node calls `onSelect`.
 */
export function EgoGraphView({
  ego,
  showBlast,
  marked,
  onSelect,
  onToggleGroup,
}: {
  ego: ExploreEgo;
  showBlast: boolean;
  /** Entities a finding names: they and the edges between them are drawn heavier, in the accent. */
  marked?: ReadonlySet<string>;
  onSelect: (id: string) => void;
  /** A folded group was tapped (expand it) or the box around an expanded group (fold it). */
  onToggleGroup: (group: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const select = useRef(onSelect);
  select.current = onSelect;
  const toggle = useRef(onToggleGroup);
  toggle.current = onToggleGroup;

  useEffect(() => {
    if (!container.current) return;
    const text = cssVar('--fg');
    const line = cssVar('--line');
    const accent = cssVar('--accent');
    const blast = new Set(showBlast ? (ego.blast?.files ?? []).map((f) => `file:${f.path}`) : []);
    const cy = cytoscape({
      container: container.current,
      elements: [
        ...ego.nodes.map((n) => ({
          data: {
            id: n.id,
            label: shortLabel(n.type, n.label),
            type: n.type,
            focus: n.id === ego.focus ? 'yes' : 'no',
            blast: blast.has(n.id) ? 'yes' : 'no',
            marked: marked?.has(n.id) ? 'yes' : 'no',
            ...(n.group !== undefined ? { group: n.group } : {}),
            ...(n.parent !== undefined ? { parent: n.parent } : {}),
          },
          // The box around an expanded group takes its size from its members.
          ...(n.id.startsWith('open:') ? {} : { position: { x: n.x, y: n.y } }),
        })),
        ...ego.edges.map((e) => ({
          data: {
            id: `${e.from}->${e.to}`,
            source: e.from,
            target: e.to,
            typeOnly: e.typeOnly ? 'yes' : 'no',
            marked: marked?.has(e.from) && marked.has(e.to) ? 'yes' : 'no',
            weight: Math.min(6, 1 + Math.log2(e.count)),
          },
        })),
      ],
      style: [
        {
          selector: 'node',
          style: {
            label: 'data(label)',
            color: text,
            'font-size': 11,
            'text-valign': 'center',
            'text-halign': 'center',
            shape: 'round-rectangle',
            width: 'label',
            height: 22,
            padding: '6px',
            'background-color': cssVar('--bg'),
            'border-width': 1.5,
            'border-color': line,
          },
        },
        { selector: 'node[type = "group"]', style: { 'border-style': 'dashed' } },
        {
          selector: ':parent',
          style: {
            'text-valign': 'top',
            'background-opacity': 0.06,
            'background-color': line,
            padding: '14px',
            width: 'auto',
            height: 'auto',
          },
        },
        { selector: 'node.near', style: { 'border-color': accent, 'border-width': 3 } },
        { selector: 'edge.near', style: { 'line-color': accent, 'target-arrow-color': accent } },
        {
          selector: 'node[blast = "yes"]',
          style: { 'border-color': accent, 'border-style': 'double', 'border-width': 4 },
        },
        {
          selector: 'node[marked = "yes"]',
          style: { 'border-color': accent, 'border-width': 3 },
        },
        {
          selector: 'node[focus = "yes"]',
          style: { 'border-color': accent, 'border-width': 3, 'font-weight': 'bold' },
        },
        {
          selector: 'edge',
          style: {
            width: 'data(weight)',
            'line-color': line,
            'target-arrow-color': line,
            'target-arrow-shape': 'triangle',
            // Orthogonal connectors, as in the report's diagrams. 'bezier' together with
            // label-sized nodes hides the source nodes in Cytoscape 3.34.
            'curve-style': 'taxi',
            'taxi-direction': 'horizontal',
          },
        },
        { selector: 'edge[typeOnly = "yes"]', style: { 'line-style': 'dashed' } },
        {
          selector: 'edge[marked = "yes"]',
          style: { 'line-color': accent, 'target-arrow-color': accent, width: 4 },
        },
      ],
      layout: { name: 'preset', fit: true, padding: 16 },
      minZoom: 0.1,
      maxZoom: 2.5,
    });
    // Selection feedback comes first and is synchronous: the node and its neighbourhood are
    // highlighted before the router moves to the next entity (the 100 ms target in ADR 0009).
    cy.on('tap', 'node', (event) => {
      const node = event.target;
      const id = String(node.id());
      cy.batch(() => {
        cy.elements('.near').removeClass('near');
        node.closedNeighborhood().addClass('near');
      });
      const group = node.data('group');
      if (typeof group === 'string') toggle.current(group);
      else if (id !== ego.focus) select.current(id);
    });
    // The instance is kept on the element so tests and the selection measurement can drive it.
    const element = container.current as HTMLDivElement & { __cy?: cytoscape.Core };
    element.__cy = cy;
    return () => {
      delete element.__cy;
      cy.destroy();
    };
  }, [ego, showBlast, marked]);

  return (
    <div
      ref={container}
      className="graph"
      role="img"
      aria-label={`Ego graph of ${ego.focus}: what uses it on the left, what it uses on the right; a list follows`}
    />
  );
}
