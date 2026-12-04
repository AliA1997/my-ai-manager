import { useSuspenseQuery } from '@tanstack/react-query';
import { getRouteApi } from '@tanstack/react-router';
import { memo, useRef, useState, type KeyboardEvent } from 'react';
import { basename } from '../../lib/format';
import { sessionPageQuery } from '../../lib/queries';
import { lostConnectionText } from '../../lib/session-ui';
import { PageHeader } from '../shared/PageHeader';
import { ArtifactFrame } from './ArtifactFrame';
import { ChatPanel, QueuedNotes } from './ChatPanel';
import { ClaudeLogTab } from './ClaudeLogTab';
import { Composer } from './Composer';
import { ConfirmDialog } from './ConfirmDialog';
import { ConnectionCard } from './ConnectionCard';
import { UsageCard } from './UsageCard';
import { DecisionBar } from './DecisionBar';
import { FeedbackDialog } from './FeedbackDialog';
import { PanelHeader } from './PanelHeader';
import { SessionContext, useSession, useSessionContext } from './useSession';
import { NextStageNotice, WorkflowBar } from './WorkflowBar';

const route = getRouteApi('/session/$key');

const tab = (selected: boolean): string =>
  `border-b-2 px-3 py-1 focus-visible:outline-2 focus-visible:outline-accent ${
    selected ? 'border-accent font-medium text-fg' : 'border-transparent text-muted hover:text-fg'
  }`;

/** Chat and Claude log. Arrow keys, Home and End move between the two. */
const Tabs = memo(function Tabs() {
  const s = useSessionContext();
  const log = s.ui.tab === 'log';
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const next =
      event.key === 'ArrowRight' || event.key === 'ArrowLeft'
        ? !log
        : event.key === 'Home'
          ? false
          : event.key === 'End'
            ? true
            : null;
    if (next === null) return;
    event.preventDefault();
    s.selectTab(next ? 'log' : 'chat');
    document.getElementById(next ? 'tab-log' : 'tab-chat')?.focus();
  };
  return (
    <div
      role="tablist"
      aria-label="Panel views"
      onKeyDown={onKeyDown}
      className="flex border-b border-line px-2"
    >
      <button
        id="tab-chat"
        type="button"
        role="tab"
        aria-selected={!log}
        aria-controls="chat-panel"
        tabIndex={log ? -1 : 0}
        onClick={() => s.selectTab('chat')}
        className={tab(!log)}
      >
        Chat
      </button>
      <button
        id="tab-log"
        type="button"
        role="tab"
        aria-selected={log}
        aria-controls="claude-log-panel"
        tabIndex={log ? 0 : -1}
        onClick={() => s.selectTab('log')}
        className={tab(log)}
      >
        Claude log
      </button>
    </div>
  );
});

/** Shown once the session has ended: resume it with its history, or start a fresh round. */
const EndedBanner = memo(function EndedBanner() {
  const s = useSessionContext();
  const freshRef = useRef<HTMLDialogElement>(null);
  if (!s.ended) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-3 py-2 text-fg"
    >
      <span>{s.endedBy === 'approved' ? 'Approved ✓ Session ended' : 'Session ended'}</span>
      <button
        type="button"
        onClick={() => void s.restart('reopen')}
        className="rounded-md border border-line px-3 py-1 hover:bg-page focus-visible:outline-2 focus-visible:outline-accent"
      >
        Resume (keep history)
      </button>
      <button
        type="button"
        onClick={() => freshRef.current?.showModal()}
        className="rounded-md border border-line px-3 py-1 hover:bg-page focus-visible:outline-2 focus-visible:outline-accent"
      >
        Start fresh
      </button>
      <ConfirmDialog
        dialogRef={freshRef}
        variant="danger"
        title="Start a fresh session?"
        text="The conversation and any unsent notes are cleared from this page, and the agent starts without them. Choose Resume instead to keep the history."
        okLabel="Start fresh"
        onOk={() => void s.restart('new-session')}
      />
    </div>
  );
});

/** After the live connection has been closed for a few seconds: say so, offer Retry, and tell when the last update came. */
const LostConnectionBanner = memo(function LostConnectionBanner() {
  const s = useSessionContext();
  if (s.live.status !== 'lost') return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-3 py-2 text-fg"
    >
      <span>{lostConnectionText(s.live.lastMessageAt)}</span>
      <button
        type="button"
        onClick={s.retryLive}
        className="rounded-md border border-line px-3 py-1 hover:bg-page focus-visible:outline-2 focus-visible:outline-accent"
      >
        Retry now
      </button>
    </div>
  );
});

function Review({ baseUrl }: { baseUrl: string }) {
  const { key } = route.useParams();
  const { data: page } = useSuspenseQuery(sessionPageQuery(key));
  const s = useSession(page, baseUrl);
  const feedbackRef = useRef<HTMLDialogElement>(null);
  const [feedbackOpened, setFeedbackOpened] = useState(0);

  const openFeedback = (): void => {
    setFeedbackOpened(feedbackOpened + 1);
    feedbackRef.current?.showModal();
  };
  const copy = (text: string, label: string): void => {
    if (!navigator.clipboard) return s.hint('Copy is not available here; select the text and copy it.', true);
    navigator.clipboard.writeText(text).then(
      () => s.hint(`${label}.`),
      () => s.hint('Copy failed; select the text and copy it.', true),
    );
  };

  return (
    <SessionContext value={s}>
      <h1 className="sr-only">Review of {basename(page.file) || 'the artifact'}</h1>
      {/* Below md the plan sits above the panel and the page scrolls; from md up they share one screen. */}
      <div className="flex flex-col min-h-screen bg-page md:h-screen">
        <PageHeader title={`Review of ${basename(page.file) || 'the artifact'}`} showTitle={false} />
        <div className="flex flex-1 flex-col md:flex-row md:min-h-0">
          <ArtifactFrame />
          <aside
            aria-label="Review panel"
            className="flex w-full flex-col border-t border-line bg-page md:w-96 md:max-w-[45vw] md:min-w-72 md:border-t-0 md:border-l"
          >
            <PanelHeader />
            <LostConnectionBanner />
            <ConnectionCard onViewLog={() => s.selectTab('log')} onFeedback={openFeedback} copy={copy} />
            <UsageCard />
            <WorkflowBar />
            <NextStageNotice />
            <EndedBanner />
            <QueuedNotes />
            <Tabs />
            <ChatPanel />
            <ClaudeLogTab />
            <DecisionBar />
            <Composer />
          </aside>
        </div>
      </div>
      <FeedbackDialog dialogRef={feedbackRef} opened={feedbackOpened} />
    </SessionContext>
  );
}

/** The review page: the artifact on the left, the conversation and controls on the right. */
export function SessionPage() {
  const baseUrl = typeof document === 'undefined' ? '' : (document.body?.dataset.baseUrl ?? '');
  return <Review baseUrl={baseUrl} />;
}
