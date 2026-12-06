import type { ExploreIndex } from '@gpm/model';
import { useEffect, useState } from 'react';
import { fetchExploreIndex } from './api.js';

export type ExploreIndexState =
  { kind: 'loading' } | { kind: 'ready'; index: ExploreIndex } | { kind: 'error'; message: string };

let cached: Promise<ExploreIndex> | undefined;

/** Loads the explorer index once per page load; search and the explore page share it. */
export function loadExploreIndex(): Promise<ExploreIndex> {
  cached ??= fetchExploreIndex().catch((error: unknown) => {
    cached = undefined;
    throw error;
  });
  return cached;
}

/** Tests start from an empty cache. */
export function resetExploreIndex(): void {
  cached = undefined;
}

export function useExploreIndex(enabled = true): ExploreIndexState {
  const [state, setState] = useState<ExploreIndexState>({ kind: 'loading' });
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    loadExploreIndex()
      .then((index) => live && setState({ kind: 'ready', index }))
      .catch(
        (error: unknown) =>
          live &&
          setState({
            kind: 'error',
            message: error instanceof Error ? error.message : 'Unknown error',
          }),
      );
    return () => {
      live = false;
    };
  }, [enabled]);
  return state;
}
