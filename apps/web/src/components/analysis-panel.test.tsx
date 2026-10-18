import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnalysisPanel } from './analysis-panel.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const answer = (body: unknown, status = 200) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(body, { status })),
  );

describe('AnalysisPanel', () => {
  it('explains that analysis has not run, without any error', async () => {
    const consoleError = vi.spyOn(console, 'error');
    answer({ state: 'not-run', snapshots: 0 });
    render(<AnalysisPanel />);
    expect(await screen.findByText(/Analysis has not run/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('counts available snapshots', async () => {
    answer({ state: 'available', snapshots: 2 });
    render(<AnalysisPanel />);
    expect(await screen.findByText(/2 snapshots found/)).toBeTruthy();
  });

  it('degrades to a neutral note when the status cannot be fetched', async () => {
    answer({ error: 'nope' }, 500);
    render(<AnalysisPanel />);
    expect(await screen.findByText(/Analysis status is unavailable/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
