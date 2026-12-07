import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { planPathsQuery, savePlanPaths } from '../../lib/queries';
import { FolderPicker } from './FolderPicker';

const button =
  'rounded-md border border-line px-2 py-0.5 text-fg hover:bg-surface focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50';

export const PLAN_PATHS_HELP =
  "By default, plans are read from the Downloads folder of the system where you started this app: Windows Downloads when started on Windows, your Linux home Downloads when started inside WSL or Linux. If you started the app on Windows by accident but work in WSL, use 'Use Linux default path'.";

/** What the folder picker was opened for: a new folder, or a replacement for one entry. */
type Target = { mode: 'add' } | { mode: 'replace'; index: number; start: string };

function HelpPopover() {
  const id = useId();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && open) {
      event.stopPropagation();
      setOpen(false);
      buttonRef.current?.focus();
    }
  };
  return (
    <span className="relative inline-block" onKeyDown={onKeyDown}>
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={`${id}-help`}
        aria-label="Where plans are read from"
        onClick={() => setOpen((o) => !o)}
        className={`${button} rounded-full px-2`}
      >
        ?
      </button>
      {open ? (
        <span
          id={`${id}-help`}
          role="note"
          className="absolute top-full left-0 z-10 mt-1 block w-80 max-w-[80vw] rounded-md border border-line bg-surface p-3 text-sm text-fg shadow-lg"
        >
          {PLAN_PATHS_HELP}
        </span>
      ) : null}
    </span>
  );
}

/** The folders plans are read from: missing ones can be re-pointed, and folders added or removed. */
export function PlanPathsPanel() {
  const queryClient = useQueryClient();
  const { data, error } = useQuery(planPathsQuery());
  const pickerRef = useRef<HTMLDialogElement>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const save = useMutation({
    mutationFn: savePlanPaths,
    onSuccess: async (next) => {
      queryClient.setQueryData(planPathsQuery().queryKey, next);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['plan-paths'] }),
        queryClient.invalidateQueries({ queryKey: ['plans'] }),
        queryClient.invalidateQueries({ queryKey: ['errors', 'summary'] }),
      ]);
    },
  });

  if (error) {
    return (
      <p role="alert" className="py-2 text-danger">
        Could not load the plan folders: {error.message}
      </p>
    );
  }
  if (!data) return <p className="py-2 text-muted">Loading the plan folders…</p>;

  const raws = data.paths.map((p) => p.raw);
  const openPicker = (next: Target) => {
    setTarget(next);
    pickerRef.current?.showModal();
  };
  const onSelect = (path: string) => {
    if (!target) return;
    const next =
      target.mode === 'add'
        ? raws.includes(path)
          ? raws
          : [...raws, path]
        : raws.map((r, i) => (i === target.index ? path : r));
    save.mutate(next);
  };

  return (
    <section aria-labelledby="plan-paths-title" className="flex flex-col gap-2 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="plan-paths-title" className="font-semibold text-fg">
          Plan folders
        </h3>
        <HelpPopover />
      </div>
      {data.paths.length === 0 ? (
        <p className="text-sm text-muted">
          Using the default folder: <code className="break-all text-fg">{data.defaultPath}</code>
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {data.paths.map((p, i) => (
            <li key={`${i}:${p.raw}`} className="flex flex-wrap items-center gap-2 text-sm">
              {p.exists ? (
                <code title={p.resolved} className="break-all text-fg">
                  {p.raw}
                </code>
              ) : (
                <>
                  <span className="text-danger">
                    Path not found: <code className="break-all">{p.raw}</code>
                  </span>
                  <button
                    type="button"
                    disabled={save.isPending}
                    aria-label={`Browse for a folder to replace ${p.raw}`}
                    onClick={() => openPicker({ mode: 'replace', index: i, start: p.resolved })}
                    className={button}
                  >
                    Browse…
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={save.isPending}
                aria-label={`Remove ${p.raw}`}
                onClick={() => save.mutate(raws.filter((_, j) => j !== i))}
                className={button}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={save.isPending}
          onClick={() => openPicker({ mode: 'add' })}
          className={button}
        >
          Add plan folder
        </button>
        {data.linuxDefaultPath ? (
          <button
            type="button"
            disabled={save.isPending}
            title={data.linuxDefaultPath}
            onClick={() => data.linuxDefaultPath && save.mutate([data.linuxDefaultPath])}
            className={button}
          >
            Use Linux default path
          </button>
        ) : null}
      </div>
      <p role="status" className="text-sm text-muted">
        {save.isPending ? 'Saving…' : save.isSuccess ? 'Plan folders saved.' : ''}
      </p>
      {save.error ? (
        <p role="alert" className="text-sm text-danger">
          Could not save the plan folders: {save.error.message}
        </p>
      ) : null}
      <FolderPicker
        dialogRef={pickerRef}
        start={target ? (target.mode === 'replace' ? parentOf(target.start) : null) : undefined}
        title={target?.mode === 'replace' ? 'Choose the plan folder' : 'Add a plan folder'}
        onSelect={onSelect}
        onClose={() => setTarget(null)}
      />
    </section>
  );
}

/** A missing folder cannot be listed: start the picker at its parent instead (the server falls back if that is missing too). */
function parentOf(path: string): string | null {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return cut > 0 ? path.slice(0, cut) : null;
}
