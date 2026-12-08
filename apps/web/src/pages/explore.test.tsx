import type { ExploreDetail, ExploreIndex } from '@gpm/model';
import { RouterProvider, createMemoryHistory, createRouter } from '@tanstack/react-router';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetExploreIndex } from '../explore-index.js';
import { routeTree } from '../router.js';
import { fixtureEgo, fixtureIndex, fixtureResponse } from '../test-fixtures.js';

vi.mock('cytoscape', () => ({
  default: () => ({ on: () => undefined, destroy: () => undefined }),
}));

const FILE = 'file:apps/api/src/orders.ts';

function detail(): ExploreDetail {
  const index = fixtureIndex();
  if (index.state !== 'ready') throw new Error('fixture');
  return {
    snapshot: index.snapshot,
    entity: { id: FILE, type: 'file', label: 'apps/api/src/orders.ts', package: 'pkg:api' },
    attributes: { path: 'apps/api/src/orders.ts', package: 'pkg:api' },
    edges: [
      {
        id: 'imports:a',
        type: 'imports',
        from: FILE,
        to: 'file:apps/api/src/pricing.ts',
        origin: 'observed',
        assurance: 'deterministic',
        typeOnly: false,
        direction: 'out',
        evidence: [
          {
            kind: 'source-range',
            file: 'apps/api/src/orders.ts',
            startLine: 3,
            startCol: 1,
            endLine: 3,
            endCol: 30,
          },
        ],
      },
      {
        id: 'imports:b',
        type: 'imports',
        from: 'file:apps/api/src/main.ts',
        to: FILE,
        origin: 'observed',
        assurance: 'deterministic',
        direction: 'in',
        evidence: [],
      },
    ],
    findings: index.findings,
  };
}

/** The first fixture task now names one file in the snapshot and one that is not. */
function withNamingTask(data: ReturnType<typeof fixtureResponse>) {
  const task = data.roadmap.milestones[0]!.tasks[0]!;
  task.accept = 'splits `apps/api/src/orders.ts` and `ghost/missing.ts`';
  task.verify = [{ kind: 'file', path: 'apps/api/src/orders.ts' }];
  task.title = `${task.title} for \`apps/api/src/orders.ts\``;
  return data;
}

function serve(index: ExploreIndex) {
  const fetchMock = vi.fn(async (url: string) => {
    if (url === '/api/roadmap') return Response.json(withNamingTask(fixtureResponse()));
    if (url === '/api/explore/entities') return Response.json(index);
    if (url === `/api/explore/entity?id=${encodeURIComponent(FILE)}`)
      return Response.json(detail());
    if (url.startsWith('/api/explore/ego?')) return Response.json(fixtureEgo());
    return Response.json({ error: 'Not found' }, { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function open(path: string) {
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(<RouterProvider router={router} />);
  return router;
}

beforeEach(() => resetExploreIndex());
afterEach(() => vi.unstubAllGlobals());

describe('explore page', () => {
  it('explains how to scan when there is no snapshot', async () => {
    serve({ state: 'not-run' });
    open('/explore');
    expect(await screen.findByText(/has not been scanned yet/)).toBeTruthy();
  });

  it('summarises the scan: counts, packages and findings, new first', async () => {
    serve(fixtureIndex());
    open('/explore');
    expect(await screen.findByText('2 file')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'api' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Import cycle/ })).toBeTruthy();
    expect(screen.getByText(/abc1234/)).toBeTruthy();
  });

  it('shows a finding with its explanation and evidence linked to the file', async () => {
    serve(fixtureIndex());
    open('/explore?id=find:cycle:orders');
    expect(await screen.findByRole('heading', { name: /Import cycle/ })).toBeTruthy();
    const evidence = screen.getByRole('link', { name: 'apps/api/src/orders.ts:3' });
    expect(evidence.getAttribute('href')).toContain(encodeURIComponent(FILE));
  });

  it('shows an entity with what it uses, what uses it and its findings', async () => {
    serve(fixtureIndex());
    open(`/explore?id=${encodeURIComponent(FILE)}`);
    expect(await screen.findByRole('heading', { name: 'apps/api/src/orders.ts' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Uses (1)' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Used by (1)' })).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'apps/api/src/pricing.ts' }).length).toBeGreaterThan(
      0,
    );
    expect(screen.getByText('line 3')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Findings (1)' })).toBeTruthy();
    expect(await screen.findByText(/3 entities, 2 relationships/)).toBeTruthy();
  });

  it('lists the roadmap tasks that name the entity', async () => {
    serve(fixtureIndex());
    open(`/explore?id=${encodeURIComponent(FILE)}`);
    expect(await screen.findByRole('heading', { name: 'Roadmap tasks (1)' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /M0\.1/ })).toBeTruthy();
  });

  it("links a task's known names to their pages and leaves unknown names as text", async () => {
    serve(fixtureIndex());
    open('/tasks/M0.1');
    const link = (await screen.findAllByRole('link', { name: 'apps/api/src/orders.ts' }))[0]!;
    expect(link.getAttribute('href')).toContain(encodeURIComponent(FILE));
    expect(screen.queryByRole('link', { name: 'ghost/missing.ts' })).toBeNull();
    expect(screen.getByText('ghost/missing.ts')).toBeTruthy();
  });

  it('links a backticked name in the task title and a verify file path', async () => {
    serve(fixtureIndex());
    open('/tasks/M0.1');
    const heading = await screen.findByRole('heading', { level: 1 });
    expect(
      (await within(heading).findByRole('link', { name: 'apps/api/src/orders.ts' })).getAttribute(
        'href',
      ),
    ).toContain(encodeURIComponent(FILE));
    const check = screen.getByText(/file exists:/).closest('li')!;
    expect(
      within(check).getByRole('link', { name: 'apps/api/src/orders.ts' }).getAttribute('href'),
    ).toContain(encodeURIComponent(FILE));
  });

  it('draws the graph on a finding and lists its evidence as file and lines', async () => {
    const fetchMock = serve(fixtureIndex());
    open('/explore?id=find:cycle:orders');
    await screen.findByRole('heading', { name: /Import cycle/ });
    expect(await screen.findByText(/3 entities, 2 relationships/)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining(`/api/explore/ego?id=${encodeURIComponent(FILE)}`),
      expect.anything(),
    );
    expect(screen.getByText(/Heavy accent lines mark the imports the finding names/)).toBeTruthy();
  });

  it('shows the path taken as breadcrumbs and extends it with each step', async () => {
    serve(fixtureIndex());
    const router = open(
      `/explore?id=${encodeURIComponent(FILE)}&trail=${encodeURIComponent(JSON.stringify(['pkg:api']))}`,
    );
    const crumbs = await screen.findByRole('navigation', { name: 'Breadcrumb' });
    expect(within(crumbs).getByRole('link', { name: 'Explore' })).toBeTruthy();
    expect(within(crumbs).getByRole('link', { name: 'api' })).toBeTruthy();
    expect(within(crumbs).getByText('apps/api/src/orders.ts').getAttribute('aria-current')).toBe(
      'page',
    );
    fireEvent.click(await screen.findByRole('link', { name: /Import cycle/ }));
    await screen.findByRole('heading', { name: /Import cycle/ });
    expect(router.state.location.search).toMatchObject({
      id: 'find:cycle:orders',
      trail: ['pkg:api', FILE],
    });
  });

  it('says so when an entity is not in the scan', async () => {
    serve(fixtureIndex());
    open('/explore?id=file:gone.ts');
    expect((await screen.findByRole('alert')).textContent).toContain('file:gone.ts');
  });
});

describe('search dialog', () => {
  it('opens with Ctrl+K, moves with the arrows and opens the chosen result', async () => {
    serve(fixtureIndex());
    const router = open('/');
    await screen.findByRole('heading', { name: 'Roadmap' });
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const dialog = await screen.findByRole('dialog', { name: 'Search' });
    const input = within(dialog).getByRole('combobox');
    fireEvent.change(input, { target: { value: 'orders' } });
    const options = await within(dialog).findAllByRole('option');
    expect(options[0]?.textContent).toContain('apps/api/src/orders.ts');
    expect(options[0]?.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByRole('heading', { name: 'apps/api/src/orders.ts' })).toBeTruthy();
    expect(router.state.location.search).toEqual({ id: FILE });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('finds roadmap tasks and opens the task page', async () => {
    serve({ state: 'not-run' });
    open('/');
    await screen.findByRole('heading', { name: 'Roadmap' });
    fireEvent.click(screen.getByRole('button', { name: /Search/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Search' });
    expect(await within(dialog).findByText(/No scan yet/)).toBeTruthy();
    const input = within(dialog).getByRole('combobox');
    fireEvent.change(input, { target: { value: 'M0.1' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByRole('heading', { name: /Workspace/ })).toBeTruthy();
  });

  it('closes with Escape', async () => {
    serve(fixtureIndex());
    open('/');
    await screen.findByRole('heading', { name: 'Roadmap' });
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    const dialog = await screen.findByRole('dialog', { name: 'Search' });
    fireEvent.keyDown(within(dialog).getByRole('combobox'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
