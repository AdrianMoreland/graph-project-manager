import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  useSearch,
} from '@tanstack/react-router';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseExploreSearch } from '../lib/explore-search.js';
import { fixtureEgo } from '../test-fixtures.js';
import { EgoPanel } from './ego-panel.js';
import { shortLabel } from './ego-graph-view.js';

type Element = { data: Record<string, unknown>; position?: { x: number; y: number } };
type TapHandler = (event: { target: { id(): string } }) => void;
const created = vi.hoisted(() => ({
  options: [] as { elements: Element[]; layout: { name: string } }[],
  tap: undefined as TapHandler | undefined,
}));

// Cytoscape needs a real canvas; here only our use of it is checked.
vi.mock('cytoscape', () => ({
  default: (options: { elements: Element[]; layout: { name: string } }) => {
    created.options.push(options);
    return {
      on: (_type: string, _selector: string, handler: TapHandler) => {
        created.tap = handler;
      },
      destroy: () => undefined,
    };
  },
}));

const FOCUS = 'file:apps/api/src/orders.ts';
let calls: string[] = [];

beforeEach(() => {
  created.options.length = 0;
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      const q = new URL(url, 'http://x').searchParams;
      return Response.json(fixtureEgo({ depth: Number(q.get('depth')) }));
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

function Host() {
  const search = useSearch({ from: '/explore' });
  return <EgoPanel id={FOCUS} search={search} />;
}

function renderPanel(url = `/explore?id=${encodeURIComponent(FOCUS)}`) {
  const rootRoute = createRootRoute();
  const explore = createRoute({
    getParentRoute: () => rootRoute,
    path: '/explore',
    validateSearch: parseExploreSearch,
    component: Host,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([explore]),
    history: createMemoryHistory({ initialEntries: [url] }),
  });
  render(<RouterProvider router={router} />);
  return router;
}

const last = () => created.options[created.options.length - 1];

describe('EgoPanel', () => {
  it('draws the nodes at the positions the server computed, with no layout in the browser', async () => {
    renderPanel();
    await screen.findByText(/3 entities, 2 relationships/);
    expect(last()?.layout.name).toBe('preset');
    const pricing = last()?.elements.find((e) => e.data['id'] === 'file:apps/api/src/pricing.ts');
    expect(pricing?.position).toEqual({ x: 280, y: 0 });
    expect(pricing?.data['label']).toBe('pricing.ts');
    const typeOnly = last()?.elements.find(
      (e) => e.data['id'] === `${FOCUS}->file:apps/api/src/pricing.ts`,
    );
    expect(typeOnly?.data['typeOnly']).toBe('yes');
    expect(calls[0]).toBe(
      `/api/explore/ego?id=${encodeURIComponent(FOCUS)}&depth=1&direction=both`,
    );
  });

  it('asks again with the chosen depth and direction', async () => {
    renderPanel();
    await screen.findByText(/within 1 hop\b/);
    fireEvent.change(screen.getByLabelText('Depth'), { target: { value: '3' } });
    await screen.findByText(/within 3 hops/);
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'in' } });
    await vi.waitFor(() => expect(calls.at(-1)).toContain('depth=3&direction=in'));
  });

  it('holds depth, direction and blast radius in the URL and restores them', async () => {
    const router = renderPanel();
    await screen.findByText(/3 entities/);
    fireEvent.change(screen.getByLabelText('Depth'), { target: { value: '2' } });
    await vi.waitFor(() => expect(router.state.location.search).toMatchObject({ depth: 2 }));
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'out' } });
    await vi.waitFor(() => expect(router.state.location.search).toMatchObject({ dir: 'out' }));
    fireEvent.click(await screen.findByLabelText('Blast radius'));
    await vi.waitFor(() =>
      expect(router.state.location.search).toEqual({
        id: FOCUS,
        depth: 2,
        dir: 'out',
        blast: true,
      }),
    );
    router.history.back();
    await vi.waitFor(() => expect(router.state.location.search).not.toHaveProperty('blast'));
  });

  it('starts from the controls in the URL', async () => {
    renderPanel(`/explore?id=${encodeURIComponent(FOCUS)}&depth=3&dir=in&blast=true`);
    await vi.waitFor(() => expect(calls[0]).toContain('depth=3&direction=in'));
    expect(((await screen.findByLabelText('Blast radius')) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('Depth') as HTMLSelectElement).value).toBe('3');
  });

  it('marks the edges a finding names, in the graph and the list', async () => {
    const rootRoute = createRootRoute();
    const explore = createRoute({
      getParentRoute: () => rootRoute,
      path: '/explore',
      validateSearch: parseExploreSearch,
      component: () => (
        <EgoPanel
          id={FOCUS}
          search={{ id: FOCUS }}
          marked={new Set([FOCUS, 'file:apps/api/src/pricing.ts'])}
        />
      ),
    });
    render(
      <RouterProvider
        router={createRouter({
          routeTree: rootRoute.addChildren([explore]),
          history: createMemoryHistory({ initialEntries: ['/explore'] }),
        })}
      />,
    );
    await screen.findByText(/3 entities/);
    const edge = last()?.elements.find(
      (e) => e.data['id'] === `${FOCUS}->file:apps/api/src/pricing.ts`,
    );
    expect(edge?.data['marked']).toBe('yes');
    expect(screen.getAllByText('in this finding')).toHaveLength(2);
  });

  it('marks and lists the blast radius when asked', async () => {
    renderPanel();
    await screen.findByText(/3 entities/);
    const marked = () =>
      last()
        ?.elements.filter((e) => e.data['blast'] === 'yes')
        .map((e) => e.data['id']);
    expect(marked()).toEqual([]);
    fireEvent.click(screen.getByLabelText('Blast radius'));
    await vi.waitFor(() => expect(marked()).toEqual(['file:apps/api/src/main.ts']));
    expect(screen.getByText(/can reach 1 file in 1 package/)).toBeTruthy();
  });

  it('lists every node by side, and opens a node tapped on the canvas', async () => {
    const router = renderPanel();
    await screen.findByText(/3 entities/);
    const list = screen.getByText(/The graph as a list/).closest('details');
    if (!list) throw new Error('list missing');
    expect(within(list).getByRole('heading', { name: 'Uses it, 1 hop' })).toBeTruthy();
    expect(within(list).getByRole('link', { name: 'apps/api/src/pricing.ts' })).toBeTruthy();
    created.tap?.({ target: { id: () => 'file:apps/api/src/pricing.ts' } });
    await vi.waitFor(() =>
      expect(router.state.location.search).toEqual({
        id: 'file:apps/api/src/pricing.ts',
        trail: [FOCUS],
      }),
    );
  });

  it('shows the file name on the canvas and the full path elsewhere', () => {
    expect(shortLabel('file', 'apps/api/src/orders.ts')).toBe('orders.ts');
    expect(shortLabel('package', '@scope/ui')).toBe('@scope/ui');
  });
});
