import type { RoadmapResponse } from '@gpm/model';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fixtureResponse, fixtureWithResult } from '../test-fixtures.js';
import { TaskView } from './task.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

async function renderTask(data: RoadmapResponse, taskId: string) {
  const rootRoute = createRootRoute({ component: () => <TaskView data={data} taskId={taskId} /> });
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => null,
  });
  const taskRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/tasks/$taskId',
    component: () => null,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, taskRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  render(<RouterProvider router={router} />);
  await screen.findByRole('heading', { level: 1 });
}

const section = (name: string) => within(screen.getByRole('region', { name }));

describe('TaskView', () => {
  it('shows title, declared state, priority, size and milestone', async () => {
    await renderTask(fixtureResponse(), 'M0.2');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('M0.2 Tooling');
    expect(screen.getByText('Open')).toBeTruthy();
    expect(screen.getByText('P1')).toBeTruthy();
    expect(screen.getByText('size M')).toBeTruthy();
    expect(screen.getByText(/M0 Skeleton/)).toBeTruthy();
  });

  it('shows acceptance criteria and says checks have no results yet', async () => {
    await renderTask(fixtureResponse(), 'M0.1');
    expect(section('Acceptance criteria').getByText('install succeeds')).toBeTruthy();
    const checks = section('Verification checks');
    expect(checks.getByText('pnpm install --frozen-lockfile')).toBeTruthy();
    expect(checks.getByText(/No results yet/)).toBeTruthy();
  });

  it('says a task without checks cannot be verified', async () => {
    await renderTask(fixtureResponse(), 'M0.2');
    expect(section('Verification checks').getByText(/can only be declared done/)).toBeTruthy();
  });

  it('shows dependencies with their state, including decisions', async () => {
    await renderTask(fixtureResponse(), 'M1.1');
    const depends = section('Depends on');
    const rows = depends.getAllByRole('listitem').map((li) => li.textContent ?? '');
    expect(rows.some((r) => r.includes('M0.2 Tooling') && r.includes('Open'))).toBe(true);
    expect(rows.some((r) => r.includes('OD1 Pick a CI host') && r.includes('Open decision'))).toBe(
      true,
    );
  });

  it('shows which tasks need this one', async () => {
    await renderTask(fixtureResponse(), 'M0.2');
    const needed = section('Needed by').getAllByRole('listitem');
    expect(needed).toHaveLength(1);
    expect(needed[0]?.textContent).toContain('M1.1 Blocked thing');
  });

  it('shows the blocked reason and the decision holding the task back', async () => {
    await renderTask(fixtureResponse(), 'M1.1');
    expect(screen.getByText('Blocked: waiting for OD1')).toBeTruthy();
    expect(screen.getByText(/Held by open decision OD1/)).toBeTruthy();
  });

  it('marks unknown references instead of hiding them', async () => {
    const base = fixtureResponse();
    const milestone = base.roadmap.milestones[0];
    const first = milestone?.tasks[0];
    if (!milestone || !first) throw new Error('fixture changed');
    first.depends = ['M9.9'];
    await renderTask(base, 'M0.1');
    expect(screen.getByText('Unknown reference')).toBeTruthy();
  });

  it('explains when the task does not exist', async () => {
    await renderTask(fixtureResponse(), 'M7.7');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Task not found');
  });

  it('renders a linked document in place when opened', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          path: 'docs/ENGINEERING.md',
          content: '# Rules\n\n| a | b |\n|---|---|\n| 1 | 2 |',
        }),
      ),
    );
    await renderTask(fixtureResponse(), 'M0.2');
    const summary = screen.getByText('docs/ENGINEERING.md');
    const details = summary.closest('details');
    if (!details) throw new Error('doc panel missing');
    details.open = true;
    fireEvent(details, new Event('toggle'));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Rules' })).toBeTruthy());
    expect(screen.getByRole('table')).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith('/api/doc?path=docs%2FENGINEERING.md', expect.anything());
  });

  it('shows an error when the document cannot be loaded', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('nope', { status: 404 })),
    );
    await renderTask(fixtureResponse(), 'M0.2');
    const details = screen.getByText('docs/ENGINEERING.md').closest('details');
    if (!details) throw new Error('doc panel missing');
    details.open = true;
    fireEvent(details, new Event('toggle'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('404'));
  });

  it('shows a failed check with its exit code and output', async () => {
    await renderTask(
      fixtureWithResult('failed', 'failed', true, 'ERR_PNPM_OUTDATED_LOCKFILE'),
      'M0.1',
    );
    expect(screen.getAllByText('Failed').length).toBeGreaterThan(0);
    const checks = section('Verification checks');
    expect(checks.getByText(/Last run failed, exit code 1, 1234 ms/)).toBeTruthy();
    expect(checks.getByText('ERR_PNPM_OUTDATED_LOCKFILE')).toBeTruthy();
  });

  it('marks a passing check that ran against an older tree as out of date', async () => {
    await renderTask(fixtureWithResult('stale', 'passed', false), 'M0.1');
    expect(screen.getByText('Stale')).toBeTruthy();
    expect(section('Verification checks').getByText(/Out of date/)).toBeTruthy();
  });

  it('shows Verified when every check passed against the current tree', async () => {
    await renderTask(fixtureWithResult('verified', 'passed', true), 'M0.1');
    expect(screen.getByText('Verified')).toBeTruthy();
    expect(
      section('Verification checks').getByText(/current commit and working tree/),
    ).toBeTruthy();
  });
});
