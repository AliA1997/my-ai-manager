import { memo, useId, useState } from 'react';
import { scrollPanelToEnd } from '../../lib/scroll';
import { anchorLabel, type ChatEntry, type HistoryRound, type QueuedPrompt } from '../../lib/session';
import { AgentHtml } from './AgentHtml';
import { useSessionContext } from './useSession';

/** A stable ref callback: it runs once for each new node, and the node below is new each time the chat grows. */
const follow = (node: HTMLDivElement | null): void => scrollPanelToEnd(node);

const smallButton =
  'min-h-6 min-w-6 rounded px-2 text-fg hover:bg-page focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50';

/** One message. The agent's text is drawn from a whitelist (AgentHtml); the person's is a text node (SEC-4). */
const Bubble = memo(function Bubble({ entry }: { entry: ChatEntry }) {
  if (entry.role === 'agent') {
    return (
      <div
        title={entry.at ?? undefined}
        className="mr-6 rounded-lg border border-line bg-surface p-2 text-fg"
      >
        <span className="sr-only">Agent: </span>
        <AgentHtml html={String(entry.html ?? '')} />
      </div>
    );
  }
  return (
    <div title={entry.at ?? undefined} className="ml-6 rounded-lg bg-accent p-2 text-accent-fg">
      <span className="sr-only">You: </span>
      {entry.anchor ? <div className="mb-1 text-xs opacity-80">{String(entry.anchor)}</div> : null}
      <div className="break-words whitespace-pre-wrap">{String(entry.text ?? '')}</div>
    </div>
  );
});

/** The conversation: earlier rounds folded away, the first-run tip while it is empty, and the newest at the end. */
export const ChatPanel = memo(function ChatPanel() {
  const s = useSessionContext();
  const rounds: HistoryRound[] = s.page.history;
  return (
    <div
      id="chat-panel"
      role="tabpanel"
      aria-labelledby="tab-chat"
      hidden={s.ui.tab !== 'chat'}
      tabIndex={0}
      className="flex-1 max-h-[60vh] overflow-auto p-3 md:max-h-none focus-visible:outline-2 focus-visible:outline-accent"
    >
      {rounds.length ? (
        <details className="mb-3">
          <summary className="cursor-pointer text-muted">Previous rounds ({rounds.length})</summary>
          {rounds.map((round, i) => (
            <div key={`${round.ended_at ?? ''}-${i}`} className="mt-2 flex flex-col gap-2">
              <p className="text-xs text-muted">
                Round {i + 1}
                {round.ended_at ? ` · ended ${new Date(round.ended_at).toLocaleString()}` : ''}
              </p>
              {round.chat.map((entry, j) => (
                <Bubble key={`${i}-${j}`} entry={entry} />
              ))}
            </div>
          ))}
        </details>
      ) : null}
      {s.chat.length === 0 && !s.ended ? (
        <div className="mb-2 rounded-lg border border-dashed border-line p-3 text-muted">
          <p className="mb-2">
            Click any part of the plan to leave a note, or select text and press Comment. With the keyboard,
            Tab into the page and use the arrow keys to move between blocks, then press Enter.
          </p>
          <p>
            Notes wait above the tabs until you press Send to Agent. Ctrl+I switches between Annotate and
            Interact; in Interact, clicks reach the page and Alt-click takes a note.
          </p>
        </div>
      ) : null}
      {/* New messages are read out as they arrive (a polite log), so replies are heard without moving focus. */}
      <div
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-label="Conversation"
        className="flex flex-col gap-2"
      >
        {s.chat.map((entry, i) => (
          <Bubble key={entry.prompt_id ?? `${entry.role}-${i}`} entry={entry} />
        ))}
      </div>
      <div ref={follow} key={s.chat.length} />
    </div>
  );
});

const QueuedItem = memo(function QueuedItem({
  item,
  disabled,
  onRemove,
  onEdit,
}: {
  item: QueuedPrompt;
  disabled: boolean;
  onRemove: (id: string) => void;
  onEdit: (id: string, prompt: string) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const anchor = anchorLabel(item);
  const editing = draft !== null && !disabled;
  const save = (): void => {
    if (draft !== null && draft.trim()) onEdit(item.prompt_id, draft);
    setDraft(null);
  };
  return (
    <div className="rounded-lg border border-dashed border-accent bg-surface p-2 text-fg">
      <div className="mb-1 flex items-center justify-between gap-1 text-xs text-muted">
        <span className="mr-auto">Queued</span>
        {editing ? null : (
          <button
            type="button"
            title="Edit this note"
            aria-label="Edit note"
            disabled={disabled}
            onClick={() => setDraft(item.prompt)}
            className={smallButton}
          >
            Edit
          </button>
        )}
        <button
          type="button"
          title="Remove from queue"
          aria-label="Remove from queue"
          disabled={disabled}
          onClick={() => onRemove(item.prompt_id)}
          className={smallButton}
        >
          ×
        </button>
      </div>
      {anchor ? (
        <div className="mb-1 text-xs text-muted" title={item.selector || undefined}>
          {anchor}
        </div>
      ) : null}
      {item.tag === 'text' && item.text ? (
        <blockquote className="mb-1 border-l-4 border-line pl-2 text-muted">{item.text}</blockquote>
      ) : null}
      {editing ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-edit`} className="sr-only">
            Edit note
          </label>
          <textarea
            id={`${id}-edit`}
            rows={2}
            autoFocus
            value={draft ?? ''}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                save();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setDraft(null);
              }
            }}
            className="rounded-md border border-muted bg-page px-2 py-1 text-fg focus-visible:outline-2 focus-visible:outline-accent"
          />
          <div className="flex justify-end gap-2 text-sm">
            <button type="button" onClick={() => setDraft(null)} className={smallButton}>
              Cancel
            </button>
            <button
              type="button"
              disabled={!(draft ?? '').trim()}
              onClick={save}
              className={`${smallButton} border border-line font-medium`}
            >
              Save
            </button>
          </div>
        </div>
      ) : (
        <div className="break-words whitespace-pre-wrap">{item.prompt}</div>
      )}
    </div>
  );
});

/** The notes that have not been sent yet. They show on both tabs. */
export const QueuedNotes = memo(function QueuedNotes() {
  const s = useSessionContext();
  if (!s.queue.length) return null;
  return (
    <section
      aria-label="Queued notes"
      className="flex max-h-48 flex-col gap-2 overflow-auto border-b border-line p-3"
    >
      <p className="text-sm font-medium text-fg">
        {s.queue.length} {s.queue.length === 1 ? 'note' : 'notes'} not sent yet
      </p>
      {s.queue.map((item) => (
        <QueuedItem
          key={item.prompt_id}
          item={item}
          disabled={s.ui.sending || s.ended}
          onRemove={s.removeQueued}
          onEdit={s.editQueued}
        />
      ))}
    </section>
  );
});
