import type { ExploreEgo } from '@gpm/model';
import { Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { fetchExploreEgo } from '../api.js';
import { EgoGraphView } from './ego-graph-view.js';

type Direction = 'both' | 'in' | 'out';
type State =
  { kind: 'loading' } | { kind: 'ready'; ego: ExploreEgo } | { kind: 'error'; message: string };

const DIRECTION_LABEL: Record<Direction, string> = {
  both: 'both ways',
  in: 'what uses it',
  out: 'what it uses',
};

function sideOf(layer: number): string {
  if (layer === 0) return 'Focus';
  const hops = Math.abs(layer);
  return `${layer < 0 ? 'Uses it' : 'It uses'}, ${hops} ${hops === 1 ? 'hop' : 'hops'}`;
}

/** Ego graph with depth, direction and blast-radius controls; the same nodes as a list for keyboards and screen readers. */
export function EgoPanel({ id }: { id: string }) {
  const navigate = useNavigate();
  const [depth, setDepth] = useState(1);
  const [direction, setDirection] = useState<Direction>('both');
  const [showBlast, setShowBlast] = useState(false);
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    const abort = new AbortController();
    setState({ kind: 'loading' });
    fetchExploreEgo(id, depth, direction, abort.signal)
      .then((ego) => setState({ kind: 'ready', ego }))
      .catch((error: unknown) => {
        if (abort.signal.aborted) return;
        setState({
          kind: 'error',
          message: error instanceof Error ? error.message : 'Unknown error',
        });
      });
    return () => abort.abort();
  }, [id, depth, direction]);

  const blast = state.kind === 'ready' ? state.ego.blast : null;
  const layers =
    state.kind === 'ready'
      ? [...new Set(state.ego.nodes.map((n) => n.layer))].sort((a, b) => a - b)
      : [];

  return (
    <section aria-labelledby="ego">
      <h2 id="ego">Graph</h2>
      <p className="filters">
        <label>
          Depth{' '}
          <select value={depth} onChange={(e) => setDepth(Number(e.target.value))}>
            {[1, 2, 3].map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>{' '}
        <label>
          Show{' '}
          <select value={direction} onChange={(e) => setDirection(e.target.value as Direction)}>
            {(Object.keys(DIRECTION_LABEL) as Direction[]).map((d) => (
              <option key={d} value={d}>
                {DIRECTION_LABEL[d]}
              </option>
            ))}
          </select>
        </label>{' '}
        {blast !== null && (
          <label>
            <input
              type="checkbox"
              checked={showBlast}
              onChange={(e) => setShowBlast(e.target.checked)}
            />{' '}
            Blast radius
          </label>
        )}
      </p>
      {state.kind === 'loading' && <p role="status">Drawing the graph…</p>}
      {state.kind === 'error' && (
        <p role="alert" className="callout">
          Cannot draw the graph: {state.message}.
        </p>
      )}
      {state.kind === 'ready' && (
        <>
          <p className="note">
            {state.ego.entities} entities, {state.ego.relationships} relationships within{' '}
            {state.ego.depth} {state.ego.depth === 1 ? 'hop' : 'hops'}. What uses it is on the left,
            what it uses on the right; dashed lines are type-only imports.
            {state.ego.collapsed
              ? ' Over 300 entities: collapsed by package (dashed boxes, count in brackets).'
              : ''}
            {showBlast ? ' Double borders mark files in the blast radius.' : ''}
          </p>
          <EgoGraphView
            ego={state.ego}
            showBlast={showBlast}
            onSelect={(next) => void navigate({ to: '/explore', search: { id: next } })}
          />
          <details>
            <summary>The graph as a list ({state.ego.nodes.length})</summary>
            {layers.map((layer) => (
              <div key={layer}>
                <h3>{sideOf(layer)}</h3>
                <ul className="plain">
                  {state.ego.nodes
                    .filter((n) => n.layer === layer)
                    .map((n) => (
                      <li key={n.id}>
                        {n.type === 'group' || n.id === state.ego.focus ? (
                          <code>{n.label}</code>
                        ) : (
                          <Link to="/explore" search={{ id: n.id }}>
                            <code>{n.label}</code>
                          </Link>
                        )}{' '}
                        <span className="tag">{n.type}</span>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </details>
          {showBlast && blast && (
            <>
              <h3>Blast radius</h3>
              <p>
                A change here can reach {blast.files.length}{' '}
                {blast.files.length === 1 ? 'file' : 'files'} in {blast.packages.length}{' '}
                {blast.packages.length === 1 ? 'package' : 'packages'}
                {blast.endpoints > 0 ? ` and ${blast.endpoints} endpoints` : ''}.
              </p>
              <ul className="plain">
                {blast.files.map((f) => (
                  <li key={f.path}>
                    <Link to="/explore" search={{ id: `file:${f.path}` }}>
                      <code>{f.path}</code>
                    </Link>{' '}
                    <span className="muted">
                      {f.distance} {f.distance === 1 ? 'hop' : 'hops'}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}
