import type { ExploreEgo } from '@gpm/model';
import { Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import {
  EDGE_KINDS,
  openEntity,
  withControls,
  type Collapse,
  type EgoDirection,
  type ExploreSearch,
} from '../lib/explore-search.js';
import { fetchExploreEgo } from '../api.js';
import { EgoGraphView } from './ego-graph-view.js';

type Direction = EgoDirection;
type State =
  { kind: 'loading' } | { kind: 'ready'; ego: ExploreEgo } | { kind: 'error'; message: string };

const DIRECTION_LABEL: Record<Direction, string> = {
  both: 'both ways',
  in: 'what uses it',
  out: 'what it uses',
};

const COLLAPSE_LABEL: Record<Collapse | 'auto', string> = {
  auto: 'by package when large',
  package: 'by package',
  directory: 'by directory',
  none: 'not at all',
};

const KIND_LABEL: Record<(typeof EDGE_KINDS)[number], string> = {
  static: 'static',
  dynamic: 'dynamic',
  reexport: 're-export',
  'type-only': 'type-only',
  framework: 'framework',
};

function sideOf(layer: number): string {
  if (layer === 0) return 'Focus';
  const hops = Math.abs(layer);
  return `${layer < 0 ? 'Uses it' : 'It uses'}, ${hops} ${hops === 1 ? 'hop' : 'hops'}`;
}

/** Ego graph with depth, direction and blast-radius controls; the same nodes as a list for keyboards and screen readers. */
export function EgoPanel({
  id,
  search,
  marked,
}: {
  id: string;
  /** The page's URL state: depth, direction and blast radius live there, so reload and back restore them. */
  search: ExploreSearch;
  /** Entities a finding names; their edges are marked on the graph and in the list. */
  marked?: ReadonlySet<string>;
}) {
  const navigate = useNavigate();
  const depth = search.depth ?? 1;
  const direction: Direction = search.dir ?? 'both';
  const showBlast = search.blast === true;
  const skip = search.skip ?? [];
  const openKey = (search.open ?? []).join(',');
  const skipKey = skip.join(',');
  const setControls = (change: Parameters<typeof withControls>[1]) =>
    void navigate({
      to: '/explore',
      search: (prev: ExploreSearch) => withControls(prev, change),
    });
  const linkTo = (next: string) => openEntity(search, next);
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    const abort = new AbortController();
    setState({ kind: 'loading' });
    fetchExploreEgo(id, depth, direction, abort.signal, {
      ...(search.collapse ? { collapse: search.collapse } : {}),
      ...(openKey ? { open: openKey.split(',') } : {}),
      ...(skipKey ? { skip: skipKey.split(',') } : {}),
    })
      .then((ego) => setState({ kind: 'ready', ego }))
      .catch((error: unknown) => {
        if (abort.signal.aborted) return;
        setState({
          kind: 'error',
          message: error instanceof Error ? error.message : 'Unknown error',
        });
      });
    return () => abort.abort();
  }, [id, depth, direction, search.collapse, openKey, skipKey]);

  const blast = state.kind === 'ready' ? state.ego.blast : null;
  // The `open:` boxes drawn around an expanded group are scaffolding, not entities: keep them out of the list.
  const listed =
    state.kind === 'ready' ? state.ego.nodes.filter((n) => !n.id.startsWith('open:')) : [];
  const layers = [...new Set(listed.map((n) => n.layer))].sort((a, b) => a - b);

  return (
    <section aria-labelledby="ego">
      <h2 id="ego">Graph</h2>
      <div className="filters">
        <label>
          Depth{' '}
          <select value={depth} onChange={(e) => setControls({ depth: Number(e.target.value) })}>
            {[1, 2, 3].map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>{' '}
        <label>
          Show{' '}
          <select
            value={direction}
            onChange={(e) => setControls({ direction: e.target.value as Direction })}
          >
            {(Object.keys(DIRECTION_LABEL) as Direction[]).map((d) => (
              <option key={d} value={d}>
                {DIRECTION_LABEL[d]}
              </option>
            ))}
          </select>
        </label>{' '}
        <label>
          Group{' '}
          <select
            value={search.collapse ?? 'auto'}
            onChange={(e) => setControls({ collapse: e.target.value as Collapse | 'auto' })}
          >
            {(Object.keys(COLLAPSE_LABEL) as (Collapse | 'auto')[]).map((c) => (
              <option key={c} value={c}>
                {COLLAPSE_LABEL[c]}
              </option>
            ))}
          </select>
        </label>{' '}
        <fieldset className="kinds">
          <legend>Edges shown</legend>
          {EDGE_KINDS.map((k) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={!skip.includes(k)}
                onChange={() => setControls({ toggleKind: k })}
              />{' '}
              {KIND_LABEL[k]}{' '}
            </label>
          ))}
        </fieldset>{' '}
        {blast !== null && (
          <label>
            <input
              type="checkbox"
              checked={showBlast}
              onChange={(e) => setControls({ blast: e.target.checked })}
            />{' '}
            Blast radius
          </label>
        )}
      </div>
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
              ? ` Grouped ${state.ego.groupBy === 'directory' ? 'by directory' : 'by package'} (dashed boxes, count in brackets); select a group to expand it, and the box around an expanded group to fold it.`
              : ''}
            {skip.length > 0
              ? ` Hidden edge kinds: ${skip.map((k) => KIND_LABEL[k]).join(', ')}.`
              : ''}
            {showBlast ? ' Double borders mark files in the blast radius.' : ''}
            {marked ? ' Heavy accent lines mark the imports the finding names.' : ''}
          </p>
          <EgoGraphView
            ego={state.ego}
            showBlast={showBlast}
            {...(marked ? { marked } : {})}
            onSelect={(next) => void navigate({ to: '/explore', search: linkTo(next) })}
            onToggleGroup={(group) => setControls({ toggleOpen: group })}
          />
          <details>
            <summary>The graph as a list ({listed.length})</summary>
            {layers.map((layer) => (
              <div key={layer}>
                <h3>{sideOf(layer)}</h3>
                <ul className="plain">
                  {listed
                    .filter((n) => n.layer === layer)
                    .map((n) => (
                      <li key={n.id}>
                        {n.group !== undefined || n.id === state.ego.focus ? (
                          <code>{n.label}</code>
                        ) : (
                          <Link to="/explore" search={linkTo(n.id)}>
                            <code>{n.label}</code>
                          </Link>
                        )}{' '}
                        <span className="tag">{n.type}</span>
                        {marked?.has(n.id) ? <span className="tag">in this finding</span> : null}
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </details>
          {showBlast && blast && (
            <>
              <h3>Blast radius</h3>
              {skip.length > 0 && (
                <p className="note">
                  The blast radius follows every import, whatever edge filter is set.
                </p>
              )}
              <p>
                A change here can reach {blast.files.length}{' '}
                {blast.files.length === 1 ? 'file' : 'files'} in {blast.packages.length}{' '}
                {blast.packages.length === 1 ? 'package' : 'packages'}
                {blast.endpoints > 0 ? ` and ${blast.endpoints} endpoints` : ''}.
              </p>
              <ul className="plain">
                {blast.files.map((f) => (
                  <li key={f.path}>
                    <Link to="/explore" search={linkTo(`file:${f.path}`)}>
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
