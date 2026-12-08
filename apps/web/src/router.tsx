import { createRootRoute, createRoute, createRouter, Outlet } from '@tanstack/react-router';
import { parseExploreSearch } from './lib/explore-search.js';
import { ExplorePage } from './pages/explore.js';
import { GraphPage } from './pages/graph.js';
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

const graphRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/graph',
  component: GraphPage,
});

const exploreRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/explore',
  validateSearch: parseExploreSearch,
  component: ExplorePage,
});

export const routeTree = rootRoute.addChildren([
  overviewRoute,
  graphRoute,
  exploreRoute,
  taskRoute,
]);
export const router = createRouter({ routeTree });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
