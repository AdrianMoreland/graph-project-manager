import { Link } from '@tanstack/react-router';
import { useEffect, useState, type ReactNode } from 'react';
import { SearchDialog } from './components/search-dialog.js';
import { RoadmapProvider, useRoadmapLoader } from './roadmap-context.js';
import { APP_NAME, pageTitle } from './title.js';

export function Shell({ children }: { children: ReactNode }) {
  const state = useRoadmapLoader();
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    document.title = pageTitle();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearching((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      <header className="bar">
        <span className="brand">{APP_NAME}</span>
        <nav aria-label="Main">
          <Link to="/">Roadmap</Link>
          <Link to="/graph">Dependencies</Link>
          <Link to="/explore">Explore</Link>
        </nav>
        <button type="button" className="search-button" onClick={() => setSearching(true)}>
          Search <kbd>Ctrl K</kbd>
        </button>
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
            {searching && <SearchDialog onClose={() => setSearching(false)} />}
          </RoadmapProvider>
        )}
      </main>
    </>
  );
}
