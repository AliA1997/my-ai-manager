import type { QueryClient } from '@tanstack/react-query';
import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import { HomeSkeleton } from '../components/home/HomeSkeleton';
import { sendJson } from '../lib/api';
import {
  errorsQuery,
  homeQuery,
  OVERVIEW_PROJECTS,
  plansQuery,
  projectsQuery,
  recentNotificationsQuery,
} from '../lib/queries';
import { rootRoute } from './__root';

const SESSION_KEY = /^[0-9a-f]{16}$/;

/**
 * The route loader: waits only for the features and sessions (FE-11, UX-2). The overview panels (errors, plans,
 * notifications) start loading alongside and fill in later; one that fails only leaves its own panel empty.
 */
export async function loader(queryClient: QueryClient): Promise<void> {
  // Asked again on each visit: an old answer could open the Connect Claude dialog while Claude is connected.
  // With no answer now (a lost connection), the last one is kept.
  const home = queryClient.fetchQuery({ ...homeQuery(), staleTime: 0 }).catch((error: unknown) => {
    if (queryClient.getQueryData(homeQuery().queryKey) === undefined) throw error;
  });
  void Promise.all([
    queryClient.prefetchQuery(errorsQuery('session', {})),
    queryClient.prefetchQuery(recentNotificationsQuery()),
    queryClient.prefetchQuery(projectsQuery()).then(async () => {
      const projects = queryClient.getQueryData(projectsQuery().queryKey)?.projects ?? [];
      await Promise.all(
        projects.slice(0, OVERVIEW_PROJECTS).map((p) => queryClient.prefetchQuery(plansQuery(p.key))),
      );
    }),
  ]).catch(() => undefined); // each panel shows its own error
  await home;
}

export type HomeAction = { intent: 'archive'; key: string };

/** The route action: archives a session (FE-11). */
export async function action(input: HomeAction): Promise<void> {
  if (!SESSION_KEY.test(input.key)) throw new Error('unexpected session key');
  await sendJson(`/api/${input.key}/archive`, 'POST', { archived: true });
}

export const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  loader: ({ context }) => loader(context.queryClient),
  pendingComponent: HomeSkeleton, // UX-1
  component: lazyRouteComponent(() => import('../components/home/HomePage'), 'HomePage'), // PERF-3
});
