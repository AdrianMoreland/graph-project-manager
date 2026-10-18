import { fireEvent, render, screen, within } from '@testing-library/react';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fixtureResponse } from '../test-fixtures.js';
import { GraphView } from './graph.js';

type TapHandler = (event: { target: { id(): string } }) => void;
const created = vi.hoisted(() => ({
  options: [] as { elements: { data: Record<string, unknown> }[] }[],
  tap: undefined as TapHandler | undefined,
  destroyed: 0,
}));

// Cytoscape needs a real canvas; here only our use of it is checked.
vi.mock('cytoscape', () => ({
  default: (options: { elements: { data: Record<string, unknown> }[] }) => {
    created.options.push(options);
    return {
      on: (_type: string, _selector: string, handler: TapHandler) => {
        created.tap = handler;
      },
      destroy: () => {
        created.destroyed += 1;
      },
    };
  },
}));

beforeEach(() => {
  created.options.length = 0;
  created.tap = undefined;
  created.destroyed = 0;
});
afterEach(() => vi.restoreAllMocks());

async function renderGraph(onSelectTask = vi.fn()) {
  const data = fixtureResponse();
  const rootRoute = createRootRoute({
    component: () => <GraphView data={data} onSelectTask={onSelectTask} />,
  });
  const taskRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/tasks/$taskId',
    component: () => null,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([taskRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  render(<RouterProvider router={router} />);
  await screen.findByRole('heading', { name: 'Task dependencies' });
  return onSelectTask;
}

const elementIds = (i: number) =>
  (created.options[i]?.elements ?? []).map((e) => String(e.data['id'])).sort();

describe('GraphView', () => {
  it('draws every task, linked decision and dependency', async () => {
    await renderGraph();
    expect(elementIds(0)).toEqual(
      ['M0.1', 'M0.2', 'M1.1', 'M1.2', 'OD1', 'M0.1->M0.2', 'M0.2->M1.1', 'OD1->M1.1'].sort(),
    );
  });

  it('opens a task when its node is tapped', async () => {
    const onSelect = await renderGraph();
    created.tap?.({ target: { id: () => 'M0.2' } });
    expect(onSelect).toHaveBeenCalledWith('M0.2');
  });

  it('redraws for one milestone and destroys the previous drawing', async () => {
    await renderGraph();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'M1' } });
    expect(elementIds(created.options.length - 1)).toEqual(
      ['M0.2', 'M1.1', 'M1.2', 'OD1', 'M0.2->M1.1', 'OD1->M1.1'].sort(),
    );
    expect(created.destroyed).toBeGreaterThan(0);
  });

  it('offers the same information as a list', async () => {
    await renderGraph();
    const list = screen.getByText('Dependencies as a list').closest('details');
    if (!list) throw new Error('list missing');
    const rows = within(list)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(rows).toContain('M0.1 needs nothing');
    expect(rows).toContain('M1.1 needs M0.2, OD1');
  });
});
