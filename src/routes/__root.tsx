import { useClaudeEvents } from '../lib/claude-events';
import type { QueryClient } from '@tanstack/react-query';
import { createRootRouteWithContext, Link, Outlet, type ErrorComponentProps } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { linkClass, PageHeader } from '../components/shared/PageHeader';

export type RouterContext = { queryClient: QueryClient };

/** A full page for a problem: the normal header (so every page link still works), a heading and what to do next. */
export function ProblemPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <title>{`${title} · My AI Manager`}</title>
      <PageHeader title={title} />
      <main className="px-6 py-4">
        <div role="alert" className="flex max-w-2xl flex-col gap-3 text-fg">
          {children}
        </div>
      </main>
    </>
  );
}

/** Shown when a page's loader or render fails: the reason, a retry and the way back. */
export function RouteError({ error, reset }: ErrorComponentProps) {
  const message = error instanceof Error ? error.message : String(error);
  return (
    <ProblemPage title="Something went wrong">
      <p>This page could not load: {message}</p>
      <p className="flex flex-wrap gap-4">
        <button
          type="button"
          onClick={reset}
          className="rounded-md border border-line px-3 py-1 text-fg hover:bg-surface focus-visible:outline-2 focus-visible:outline-accent"
        >
          Try again
        </button>
        <Link to="/" className={linkClass}>
          Back to the dashboard
        </Link>
        <Link to="/help" className={linkClass}>
          Help
        </Link>
      </p>
    </ProblemPage>
  );
}

/** The 404 page, inside the normal header. */
export function NotFoundPage() {
  return (
    <ProblemPage title="Page not found">
      <p>There is no page at this address. It may have moved, or the link may be mistyped.</p>
      <p className="flex flex-wrap gap-4">
        <Link to="/" className={linkClass}>
          Back to the dashboard
        </Link>
        <Link to="/help" className={linkClass}>
          Help: what each page does
        </Link>
      </p>
    </ProblemPage>
  );
}

/** Every page: listens to Claude transcript changes once, then the page itself. */
function Root() {
  useClaudeEvents();
  return <Outlet />;
}

/** The root route. Each page renders its own <main>, so the layout has one landmark (A11Y-1). */
export const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Root,
  errorComponent: RouteError,
  notFoundComponent: NotFoundPage,
});
