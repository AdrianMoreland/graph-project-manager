import { Link } from '@tanstack/react-router';
import { useEffect, type ReactNode } from 'react';
import { RoadmapProvider, useRoadmapLoader } from './roadmap-context.js';
import { APP_NAME, pageTitle } from './title.js';

export function Shell({ children }: { children: ReactNode }) {
  const state = useRoadmapLoader();
  useEffect(() => {
    document.title = pageTitle();
  }, []);

  return (
    <>
      <header className="bar">
        <span className="brand">{APP_NAME}</span>
        <nav aria-label="Main">
          <Link to="/">Roadmap</Link>
          <Link to="/graph">Dependencies</Link>
        </nav>
      </header>
      <main>
        {state.kind === 'loading' && <p role="status">Loading the roadmap…</p>}
        {state.kind === 'error' && (
          <p role="alert" className="callout">
            Cannot load the roadmap: {state.message}. Is <code>gpm serve</code> running?
          </p>
        )}
        {state.kind === 'ready' && (
          <RoadmapProvider data={state.data}>
            {state.staleReason ? (
              <p role="status" className="callout">
                Showing the last loaded roadmap; refreshing failed: {state.staleReason}.
              </p>
            ) : null}
            {children}
          </RoadmapProvider>
        )}
      </main>
    </>
  );
}
