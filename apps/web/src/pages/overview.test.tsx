import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { fixtureResponse } from '../test-fixtures.js';
import { OverviewView } from './overview.js';
import type { RoadmapResponse } from '@gpm/model';

/** Renders the view inside a memory router so its task links work. */
async function renderView(data: RoadmapResponse) {
  const rootRoute = createRootRoute({ component: () => <OverviewView data={data} /> });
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
  await screen.findByRole('heading', { name: 'Roadmap' });
}

const section = (name: string) => screen.getByRole('region', { name });

describe('OverviewView', () => {
  it('shows the current milestone with declared progress', async () => {
    await renderView(fixtureResponse());
    const current = section('Current milestone');
    expect(within(current).getByText('M0')).toBeTruthy();
    expect(within(current).getByText(/Skeleton/)).toBeTruthy();
    expect(
      within(current).getByText('1 of 2 tasks done (declared)', { exact: false }),
    ).toBeTruthy();
    expect(within(current).getByRole('progressbar', { name: 'M0 progress' })).toBeTruthy();
  });

  it('lists the next actionable tasks with priority and size', async () => {
    await renderView(fixtureResponse());
    const next = section('Next actionable tasks');
    const items = within(next).getAllByRole('listitem');
    expect(items).toHaveLength(1);
    expect(items[0]?.textContent).toContain('M0.2 Tooling');
    expect(items[0]?.textContent).toContain('P1');
    expect(items[0]?.textContent).toContain('size M');
  });

  it('lists blockers with their reason and open decisions with what they block', async () => {
    await renderView(fixtureResponse());
    const blocked = section('Blocked').textContent ?? '';
    expect(blocked).toContain('M1.1 Blocked thing');
    expect(blocked).toContain('waiting for OD1');
    const decisions = within(section('Open decisions'));
    expect(decisions.getByText('OD1')).toBeTruthy();
    expect(decisions.getByText(/blocks M1\.1/)).toBeTruthy();
  });

  it('lists every milestone and task with its declared state', async () => {
    await renderView(fixtureResponse());
    const milestones = section('Milestones');
    expect(within(milestones).getByText('Viewer')).toBeTruthy();
    expect(within(milestones).getByText('outline')).toBeTruthy();
    const states = within(milestones)
      .getAllByRole('listitem')
      .map((li) => li.textContent ?? '');
    expect(states.some((t) => t.includes('M0.1 Workspace') && t.includes('Done (declared)'))).toBe(
      true,
    );
    expect(states.some((t) => t.includes('M1.1 Blocked thing') && t.includes('Blocked'))).toBe(
      true,
    );
    expect(states.some((t) => t.includes('M1.2 Working on it') && t.includes('In progress'))).toBe(
      true,
    );
  });

  it('says so when nothing is ready or everything is done', async () => {
    const base = fixtureResponse();
    await renderView({
      ...base,
      overview: { ...base.overview, next: [], blockers: [], openDecisions: [] },
    });
    expect(screen.getByText(/Nothing is ready/)).toBeTruthy();
    expect(screen.getByText('No blockers.')).toBeTruthy();
    expect(screen.getByText('None.')).toBeTruthy();
  });

  it('explains an empty roadmap instead of rendering a blank or misleading page', async () => {
    const base = fixtureResponse();
    await renderView({
      ...base,
      roadmap: { milestones: [], decisions: [], issues: [] },
      overview: { milestones: [], next: [], blockers: [], openDecisions: [] },
      lint: [],
    });
    expect(screen.getByText(/No milestones were found/)).toBeTruthy();
    expect(screen.queryByText(/Every task is done/)).toBeNull();
  });

  it('shows roadmap problems instead of hiding them', async () => {
    await renderView(
      fixtureResponse({
        lint: [
          { severity: 'error', code: 'missing-accept', message: 'M1.1 has no accept', line: 18 },
          { severity: 'warning', code: 'done-without-verify', message: 'M0.1 unverified', line: 8 },
        ],
      }),
    );
    expect(screen.getByRole('heading', { name: /1 error, 1 warning in roadmap\.md/ })).toBeTruthy();
    expect(screen.getByText(/missing-accept/)).toBeTruthy();
  });
});
