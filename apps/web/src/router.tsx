import { createRootRoute, createRoute, createRouter, Outlet } from '@tanstack/react-router';
import { OverviewPage } from './pages/overview.js';
import { TaskPage } from './pages/task.js';
import { Shell } from './shell.js';

const rootRoute = createRootRoute({
  component: () => (
    <Shell>
      <Outlet />
    </Shell>
  ),
});

const overviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: OverviewPage,
});
const taskRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/tasks/$taskId',
  component: TaskPage,
});

export const routeTree = rootRoute.addChildren([overviewRoute, taskRoute]);
export const router = createRouter({ routeTree });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
