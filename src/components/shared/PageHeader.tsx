import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { memo, useCallback, useRef, type FormEvent, type ReactNode } from 'react';
import { homeQuery } from '../../lib/queries';
import { ConfirmDialog } from './ConfirmDialog';

type Props = {
  title: string;
  /** Page actions shown after the page links (for example a "New feature" button). */
  links?: ReactNode;
  /** A project filter the "Claude logs" and "Error logs" links carry, so the page you land on stays filtered. */
  claudeProject?: string;
  errorsProject?: string;
  /** Whether a Claude agent is connected. When left out, the dashboard's cached data answers it. */
  agentConnected?: boolean;
  /** Show the visible h1 row under the bar. A page with its own h1 (the session review page) passes false (A11Y-9). */
  showTitle?: boolean;
};

export const linkClass =
  'text-link underline underline-offset-2 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-accent';

const tab =
  'inline-flex items-center min-h-10 px-4 py-1.5 text-[15px] font-semibold whitespace-nowrap text-white rounded-full hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white aria-[current=page]:bg-white/25';

/**
 * The router marks a link aria-current="page" when it is active. A tab is active when the path is its route
 * or below it, whatever the search params, so filtered URLs (/errors?tab=plans) keep their tab marked.
 */
const prefix = { includeSearch: false } as const;
const exact = { exact: true, includeSearch: false } as const;

/** The page banner: product name, one h1 (A11Y-9), the page links (the current one marked) and, apart on the right, sign-out. */
export const PageHeader = memo(function PageHeader({
  title,
  links,
  claudeProject,
  errorsProject,
  agentConnected,
  showTitle = true,
}: Props) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const formRef = useRef<HTMLFormElement>(null);
  const confirmRef = useRef<HTMLDialogElement>(null);

  const onSignOut = useCallback(
    (event: FormEvent) => {
      const cached = queryClient.getQueryData(homeQuery().queryKey);
      const connected =
        agentConnected ?? Boolean(cached?.sessions.some((s) => s.status !== 'ended' && Boolean(s.agent)));
      if (!connected) return; // nothing to lose: sign out straight away
      event.preventDefault();
      confirmRef.current?.showModal();
    },
    [agentConnected, queryClient],
  );

  return (
    <header className="sticky top-0 z-20">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 min-h-16 px-6 py-2.5 text-white bg-[linear-gradient(100deg,var(--color-grad-a),var(--color-grad-b)_55%,var(--color-grad-c))] shadow-[0_2px_10px_rgba(30,22,38,.18)]">
        {/* Not a <Link>: the router would mark it current too, and only the Dashboard tab should be. */}
        <a
          href="/"
          onClick={(event) => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            void navigate({ to: '/' });
          }}
          className="flex flex-none items-center gap-2.5 text-lg font-bold whitespace-nowrap text-white"
        >
          My AI Manager
        </a>
        <nav
          aria-label="Pages"
          className="order-last flex basis-full items-center gap-1 min-w-0 overflow-x-auto [scrollbar-width:none] md:order-none md:basis-auto md:flex-1"
        >
          <Link to="/" activeOptions={exact} preload="intent" className={tab}>
            Dashboard
          </Link>
          <Link
            to="/claude"
            search={claudeProject ? { project: claudeProject } : {}}
            activeOptions={prefix}
            preload="intent"
            className={tab}
          >
            Claude logs
          </Link>
          <Link
            to="/errors"
            search={errorsProject ? { project: errorsProject } : {}}
            activeOptions={prefix}
            preload="intent"
            className={tab}
          >
            Error logs
          </Link>
          <Link to="/notifications" activeOptions={prefix} preload="intent" className={tab}>
            Notifications
          </Link>
          <Link to="/help" activeOptions={prefix} preload="intent" className={tab}>
            Help
          </Link>
          {links ? <span className="flex items-center gap-3 ml-2">{links}</span> : null}
        </nav>
        <form
          ref={formRef}
          method="post"
          action="/api/auth/signout"
          onSubmit={onSignOut}
          className="relative ml-auto flex-none border-l border-white/30 pl-4"
        >
          <button
            type="submit"
            title="Signs this browser out and disconnects Claude from this dashboard"
            aria-describedby="signout-desc"
            className="min-h-10 px-4 font-semibold whitespace-nowrap text-white bg-black/20 rounded-full hover:bg-black/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Sign out this browser
          </button>
          <span id="signout-desc" className="sr-only">
            Signing out also disconnects Claude from this dashboard.
          </span>
        </form>
      </div>
      {showTitle ? (
        <div className="px-6 pt-6">
          <h1 className="text-2xl font-semibold text-fg">{title}</h1>
        </div>
      ) : null}
      <ConfirmDialog
        dialogRef={confirmRef}
        title="Sign out this browser?"
        text="Claude is connected. Signing out this browser also disconnects Claude, and any work it is doing for this dashboard stops."
        okLabel="Sign out and disconnect"
        cancelLabel="Stay signed in"
        onOk={() => formRef.current?.submit()}
      />
    </header>
  );
});

/** In-app navigation (no reload) between the pages that are already React routes. */
export function PageLink({
  to,
  children,
}: {
  to: '/' | '/claude' | '/errors' | '/notifications' | '/help';
  children: ReactNode;
}) {
  return (
    <Link to={to} preload="intent" className={linkClass}>
      {children}
    </Link>
  );
}
