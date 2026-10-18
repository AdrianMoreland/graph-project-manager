import type { AnalysisStatus } from '@gpm/model';
import { useEffect, useState } from 'react';
import { fetchAnalysis } from '../api.js';

type State = { kind: 'loading' } | { kind: 'ready'; status: AnalysisStatus } | { kind: 'unknown' };

/** Tells whether code analysis has run. Its absence is a normal state, never an error. */
export function AnalysisPanel() {
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    const abort = new AbortController();
    fetchAnalysis(abort.signal)
      .then((status) => setState({ kind: 'ready', status }))
      .catch(() => {
        if (!abort.signal.aborted) setState({ kind: 'unknown' });
      });
    return () => abort.abort();
  }, []);

  return (
    <section aria-labelledby="analysis">
      <h2 id="analysis">Code analysis</h2>
      {state.kind === 'loading' && <p role="status">Checking for analysis results…</p>}
      {state.kind === 'unknown' && (
        <p>Analysis status is unavailable. The roadmap above is unaffected.</p>
      )}
      {state.kind === 'ready' && state.status.state === 'not-run' && (
        <p>
          Analysis has not run for this repository. The roadmap works without it; scanning code
          arrives with <code>gpm scan</code> in milestone M3.
        </p>
      )}
      {state.kind === 'ready' && state.status.state === 'available' && (
        <p>
          {state.status.snapshots} snapshot{state.status.snapshots === 1 ? '' : 's'} found. The
          graph and findings views arrive in milestone M3.
        </p>
      )}
    </section>
  );
}
