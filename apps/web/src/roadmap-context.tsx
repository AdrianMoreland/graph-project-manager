import type { RoadmapResponse } from '@gpm/model';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { fetchRoadmap } from './api.js';
import { indexRoadmap, type RoadmapIndex } from './lib/index-roadmap.js';

export type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; data: RoadmapResponse; staleReason?: string }
  | { kind: 'error'; message: string };

/** Loads the roadmap and reloads it when the server reports that roadmap.md changed. */
export function useRoadmapLoader(): LoadState {
  const [state, setState] = useState<LoadState>({ kind: 'loading' });

  useEffect(() => {
    const abort = new AbortController();
    const load = async () => {
      try {
        const data = await fetchRoadmap(abort.signal);
        setState({ kind: 'ready', data });
      } catch (error) {
        if (abort.signal.aborted) return;
        const message = error instanceof Error ? error.message : 'Unknown error';
        setState((prev) =>
          prev.kind === 'ready' ? { ...prev, staleReason: message } : { kind: 'error', message },
        );
      }
    };
    void load();

    let events: EventSource | undefined;
    if (typeof EventSource !== 'undefined') {
      events = new EventSource('/api/events');
      events.addEventListener('roadmap-changed', () => void load());
    }
    return () => {
      abort.abort();
      events?.close();
    };
  }, []);

  return state;
}

interface RoadmapValue {
  data: RoadmapResponse;
  index: RoadmapIndex;
}

const RoadmapContext = createContext<RoadmapValue | undefined>(undefined);

export function RoadmapProvider({
  data,
  children,
}: {
  data: RoadmapResponse;
  children: ReactNode;
}) {
  const value = useMemo(() => ({ data, index: indexRoadmap(data) }), [data]);
  return <RoadmapContext.Provider value={value}>{children}</RoadmapContext.Provider>;
}

export function useRoadmap(): RoadmapValue {
  const value = useContext(RoadmapContext);
  if (!value) throw new Error('useRoadmap must be used inside RoadmapProvider');
  return value;
}
