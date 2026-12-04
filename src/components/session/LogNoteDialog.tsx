import { useId, useState, type KeyboardEvent, type RefObject } from 'react';
import { clip, PREVIEW_CHARS, roleLabel } from '../../lib/logs';
import { REASON_REQUIRED, SEVERITY_TITLES, severityForKey } from '../../lib/severity';
import type { LogRow, Severity } from '../../lib/types';
import { SeverityFieldset } from '../shared/SeverityFieldset';

export type NoteChoice = { toAgent: boolean; asError: boolean };

type Props = {
  dialogRef: RefObject<HTMLDialogElement | null>;
  entry: LogRow | null;
  /** The entry was already sent to the agent. */
  alreadySent: boolean;
  /** The review session has ended, so nothing can be sent to the agent. */
  ended: boolean;
  /** A choice is being saved: the dialog stays open and says so. */
  saving?: boolean;
  /** Why the last choice failed, shown in the dialog. */
  error?: string;
  onCancel: () => void;
  onChoose: (choice: NoteChoice, severity: Severity | null, note: string) => void;
};

const button =
  'rounded-md px-3 py-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50';
const primary = `${button} bg-accent font-medium text-accent-fg! hover:opacity-90`;
const secondary = `${button} border border-line text-fg hover:bg-page`;

function NoteForm({
  entry,
  alreadySent,
  ended,
  saving = false,
  error = '',
  onCancel,
  onChoose,
}: Omit<Props, 'dialogRef' | 'entry'> & { entry: LogRow }) {
  const id = useId();
  const [severity, setSeverity] = useState<Severity | null>(null);
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const required = severity !== null && REASON_REQUIRED.includes(severity);
  const missingReason = required && !note.trim();
  const canSend = !ended && !alreadySent;
  const picked = severity !== null;
  const showReasonError = tried && missingReason;

  // 1-4 pick a severity unless the note is being typed.
  const onKeyDown = (event: KeyboardEvent): void => {
    const key = severityForKey(event.key);
    if (
      key &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !(event.target instanceof HTMLTextAreaElement)
    ) {
      event.preventDefault();
      setSeverity(key);
    }
  };

  /** Logging needs a severity, and High / Send to IT need a reason: say so in place rather than disable the button. */
  const choose = (choice: NoteChoice): void => {
    if (choice.asError && !picked) {
      setTried(true);
      document.querySelector<HTMLInputElement>(`input[name="${id}-severity"]`)?.focus();
      return;
    }
    if (choice.asError && missingReason) {
      setTried(true);
      document.getElementById(`${id}-note`)?.focus();
      return;
    }
    onChoose(choice, severity, note.trim());
  };

  const sendNote = ended
    ? 'This review session has ended, so nothing can be sent to the agent. You can still log the entry as an error.'
    : alreadySent
      ? 'That entry was already sent to the agent. You can still log it as an error.'
      : '';

  return (
    <form
      method="dialog"
      onKeyDown={onKeyDown}
      onSubmit={(e) => e.preventDefault()}
      aria-busy={saving}
      className="flex w-[34rem] max-w-full flex-col gap-3 p-5"
    >
      <h2 id={`${id}-title`} className="text-lg font-semibold text-fg">
        Send or log this entry
      </h2>
      <p className="text-xs text-muted">{roleLabel(entry)}</p>
      <blockquote className="max-h-32 overflow-auto border-l-4 border-line pl-3 whitespace-pre-wrap text-muted">
        {clip(entry.text, PREVIEW_CHARS)}
      </blockquote>
      <SeverityFieldset name={`${id}-severity`} value={severity} onChange={setSeverity} describe />
      <label htmlFor={`${id}-note`} className="font-medium text-fg">
        {required
          ? `Note to agent / reason (required for ${severity ? SEVERITY_TITLES[severity] : ''})`
          : 'Note to agent / reason (optional)'}
      </label>
      <textarea
        id={`${id}-note`}
        rows={3}
        value={note}
        placeholder="What went wrong here?"
        aria-invalid={showReasonError || undefined}
        aria-describedby={showReasonError ? `${id}-note-error` : undefined}
        onChange={(e) => setNote(e.target.value)}
        className="rounded-md border border-muted bg-surface px-2 py-1 text-fg focus-visible:outline-2 focus-visible:outline-accent aria-invalid:border-danger"
      />
      {tried && !picked ? (
        <p className="text-sm text-danger">Pick a severity first: logging an error needs one.</p>
      ) : null}
      {showReasonError ? (
        <p id={`${id}-note-error`} className="text-sm text-danger">
          Write a reason: {severity ? SEVERITY_TITLES[severity] : 'this severity'} errors need one before they
          can be logged.
        </p>
      ) : null}
      {sendNote ? <p className="text-sm text-muted">{sendNote}</p> : null}
      <p className="text-xs text-muted">
        {picked
          ? 'Log it as an error, or log it and send it to the agent. 1–4 changes the severity · Esc to cancel'
          : 'Pick a severity to log it as an error, or send it to the agent without logging. 1–4 picks one · Esc to cancel'}
      </p>
      <p role="alert" className="min-h-5 text-sm text-danger">
        {error}
      </p>
      <p role="status" aria-live="polite" className="sr-only">
        {saving ? 'Saving…' : ''}
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onCancel} className={`${button} text-link underline`}>
          Cancel
        </button>
        {canSend ? (
          <button
            type="button"
            disabled={saving}
            onClick={() => choose({ toAgent: true, asError: false })}
            className={picked ? secondary : primary}
          >
            {picked ? 'Send to agent only' : 'Send to agent'}
          </button>
        ) : null}
        {picked && canSend ? (
          <button
            type="button"
            disabled={saving}
            onClick={() => choose({ toAgent: true, asError: true })}
            className={secondary}
          >
            Log and send to agent
          </button>
        ) : null}
        <button
          type="button"
          disabled={saving}
          onClick={() => choose({ toAgent: false, asError: true })}
          className={picked || !canSend ? primary : secondary}
        >
          {saving ? 'Saving…' : 'Log as error'}
        </button>
      </div>
    </form>
  );
}

/** What to do with one Claude log entry: tell the agent, log it as an error, or both. A native <dialog> (A11Y-4). */
export function LogNoteDialog({ dialogRef, entry, ...rest }: Props) {
  return (
    <dialog
      ref={dialogRef}
      aria-label="Send or log this entry"
      onClose={rest.onCancel}
      className="m-auto rounded-lg border border-line bg-surface text-fg backdrop:bg-black/50"
    >
      {entry ? <NoteForm key={`${entry.uuid ?? ''}:${entry.seq}`} entry={entry} {...rest} /> : null}
    </dialog>
  );
}
