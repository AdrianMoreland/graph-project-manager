import { RouterProvider } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { router } from './router.js';
import { fixtureResponse } from './test-fixtures.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('app', () => {
  it('loads the roadmap from the API and shows the overview', async () => {
    const fetchMock = vi.fn(async () => Response.json(fixtureResponse()));
    vi.stubGlobal('fetch', fetchMock);
    render(<RouterProvider router={router} />);
    expect(await screen.findByRole('heading', { name: 'Roadmap' })).toBeTruthy();
    expect((await screen.findAllByText(/Skeleton/)).length).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenCalledWith('/api/roadmap', expect.anything());
  });

  it('explains how to start the server when the API is unreachable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('nope', { status: 502 })),
    );
    render(<RouterProvider router={router} />);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('502');
    expect(alert.textContent).toContain('gpm serve');
  });

  it('rejects a response in an unexpected shape', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ hello: 'world' })),
    );
    render(<RouterProvider router={router} />);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('unexpected shape');
  });
});
