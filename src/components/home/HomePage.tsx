import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { memo, useCallback, useMemo, useRef } from 'react';
import { defaultDir, sortWorkflows, splitSessions } from '../../lib/home';
import { useHomePush } from '../../lib/home-socket';
import { homeQuery } from '../../lib/queries';
import { action } from '../../routes/home';
import { linkClass, PageHeader } from '../shared/PageHeader';
import { StatusLine } from '../shared/StatusLine';
import { AgentStrip } from './AgentStrip';
import { ConnectClaudeDialog } from './ConnectClaudeDialog';
import { FeatureCard } from './FeatureCard';
import { Overview } from './Overview';
import { NewFeatureDialog } from './NewFeatureDialog';
import { SessionCard } from './SessionCard';

/** The one first-run message: nothing exists yet, so it explains the two ways work starts. */
const Onboarding = memo(function Onboarding({ onNewFeature }: { onNewFeature: () => void }) {
  return (
    <section
      aria-labelledby="onboarding-title"
      className="mx-6 mb-6 flex flex-col gap-2 rounded-lg border border-accent bg-surface p-4"
    >
      <h2 id="onboarding-title" className="text-lg font-semibold text-fg">
        Start your first piece of work
      </h2>
      <p className="text-fg">There are two ways to start, and both show up on this dashboard:</p>
      <ol className="list-decimal pl-5 text-fg">
        <li>
          <strong>Start a feature here.</strong> Describe what you want and Claude runs it through Plan,
          Interrogation, Implementation and Verification.{' '}
          <button
            type="button"
            onClick={onNewFeature}
            className="rounded-md bg-accent px-3 py-0.5 font-medium text-accent-fg hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            + New feature
          </button>
        </li>
        <li>
          <strong>Review a plan from Claude Code.</strong> Ask Claude to run <code>see &lt;plan file&gt;</code>
          ; the plan opens here as a session you can comment on.
        </li>
      </ol>
      <p className="text-muted">
        <Link to="/help" className={linkClass}>
          Read the Help page
        </Link>{' '}
        for what each page does.
      </p>
    </section>
  );
});

/**
 * The dashboard at `/`: features with their stage tracker (left), open sessions (middle), finished sessions
 * (right), and the Overview folded away below.
 */
export function HomePage() {
  const queryClient = useQueryClient();
  const { data: loaded } = useSuspenseQuery(homeQuery());
  const pushed = useHomePush(); // live updates win over the loader's data
  const data = pushed ?? loaded;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const connectRef = useRef<HTMLDialogElement>(null);

  const archive = useMutation({
    mutationFn: action,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['home'] }),
  });
  const create = useMutation({
    mutationFn: action,
    onSuccess: (result) => {
      if (result.url) window.location.assign(result.url);
    },
  });

  const workflows = useMemo(() => sortWorkflows(data.workflows), [data.workflows]);
  const { live, done } = useMemo(() => splitSessions(data.sessions), [data.sessions]);
  const byKey = useMemo(() => new Map(data.sessions.map((s) => [s.key, s])), [data.sessions]);
  const initialDir = useMemo(() => defaultDir(data), [data]);

  const onArchive = useCallback((key: string) => archive.mutate({ intent: 'archive', key }), [archive]);
  const onOpen = useCallback(() => {
    create.reset();
    dialogRef.current?.showModal();
  }, [create]);
  const onCancel = useCallback(() => dialogRef.current?.close(), []);
  const onCreate = useCallback(
    (input: { name: string; dir: string; requirements: string; startClaude: boolean }) =>
      create.mutate({ intent: 'create-feature', ...input }),
    [create],
  );

  const empty = workflows.length === 0 && data.sessions.length === 0;
  const agentConnected = data.sessions.some((s) => s.status !== 'ended' && Boolean(s.agent));
  const message = archive.error?.message ?? (archive.isSuccess ? 'Archived.' : '');

  return (
    <>
      <title>My AI Manager</title>
      <PageHeader
        title="My AI Manager"
        agentConnected={agentConnected}
        links={
          <>
            <button
              type="button"
              onClick={onOpen}
              className="rounded-md bg-accent px-3 py-1 font-medium text-accent-fg hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              + New feature
            </button>
          </>
        }
      />
      <StatusLine message={message} isError={Boolean(archive.error)} />
      <AgentStrip connected={agentConnected} onConnect={() => connectRef.current?.showModal()} />
      {empty ? <Onboarding onNewFeature={onOpen} /> : null}
      <div className="grid gap-6 px-6 pb-8 lg:grid-cols-[2fr_1fr_1fr]">
        <main aria-labelledby="features-title" className="flex flex-col gap-3">
          <h2 id="features-title" className="text-lg font-semibold text-fg">
            Features
          </h2>
          <p className="text-muted">
            Each feature runs four stages, each with its own Claude session: Plan → Interrogation →
            Implementation → Verification. A stage opens when the one before it is approved or skipped.
          </p>
          {workflows.length === 0 ? (
            <p className="text-muted">
              No features yet. Press + New feature to start one from your requirements; it shows up here with
              its stages.
            </p>
          ) : (
            workflows.map((wf) => <FeatureCard key={wf.id} workflow={wf} sessions={byKey} />)
          )}
        </main>
        <aside aria-labelledby="sessions-title" className="flex flex-col gap-3">
          <h2 id="sessions-title" className="text-lg font-semibold text-fg">
            Sessions {live.length ? <span className="text-muted">{live.length}</span> : null}
          </h2>
          <p className="text-muted">Everything open now, including each feature&apos;s stages.</p>
          {live.length === 0 ? (
            <p className="text-muted">
              Nothing open. A session opens when a feature stage starts, or when your agent runs{' '}
              <code>see &lt;plan file&gt;</code>.
            </p>
          ) : null}
          {live.map((s) => (
            <SessionCard
              key={s.key}
              session={s}
              workflows={workflows}
              history={false}
              busy={archive.isPending}
              onArchive={onArchive}
            />
          ))}
        </aside>
        <aside aria-labelledby="history-title" className="flex flex-col gap-3">
          <h2 id="history-title" className="text-lg font-semibold text-fg">
            History {done.length ? <span className="text-muted">{done.length}</span> : null}
          </h2>
          <p className="text-muted">Finished sessions, newest first. Open one to read it or resume it.</p>
          {done.length === 0 ? (
            <p className="text-muted">
              Nothing finished yet. A session moves here when it is approved or ended.
            </p>
          ) : null}
          {done.map((s) => (
            <SessionCard
              key={s.key}
              session={s}
              workflows={workflows}
              history
              busy={false}
              onArchive={onArchive}
            />
          ))}
        </aside>
      </div>
      <Overview />
      {agentConnected ? null : <ConnectClaudeDialog dialogRef={connectRef} />}
      <NewFeatureDialog
        dialogRef={dialogRef}
        initialDir={initialDir}
        error={create.error?.message ?? ''}
        saving={create.isPending}
        onCancel={onCancel}
        onCreate={onCreate}
      />
    </>
  );
}
