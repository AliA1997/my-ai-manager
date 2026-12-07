import { useQuery } from '@tanstack/react-query';
import { useId, useState, type RefObject } from 'react';
import { foldersQuery } from '../../lib/queries';

const button =
  'rounded-md px-3 py-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50';
const link =
  'text-left text-link underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-accent break-all';

type Props = {
  /** The parent opens the dialog with ref.current.showModal() from its click handler. */
  dialogRef: RefObject<HTMLDialogElement | null>;
  /** Mounted while the dialog is wanted; null keeps it empty (no folder listing is asked for). */
  start: string | null | undefined;
  title: string;
  onSelect: (path: string) => void;
  onClose: () => void;
};

function Browser({
  start,
  onSelect,
  onCancel,
}: {
  start: string | null;
  onSelect: (path: string) => void;
  onCancel: () => void;
}) {
  const [path, setPath] = useState<string | null>(start);
  const { data, error, isPending } = useQuery(foldersQuery(path));
  const current = data?.path ?? path ?? '';
  return (
    <>
      <p className="text-sm text-muted">
        Current folder:{' '}
        <code aria-live="polite" className="break-all text-fg">
          {current || '…'}
        </code>
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!data?.parent}
          onClick={() => data?.parent && setPath(data.parent)}
          className={`${button} border border-line text-fg hover:bg-page`}
        >
          ↑ Up
        </button>
      </div>
      {data?.roots.length ? (
        <nav aria-label="Places">
          <ul className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
            {data.roots.map((r) => (
              <li key={r.path}>
                <button type="button" title={r.path} onClick={() => setPath(r.path)} className={link}>
                  {r.label}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
      <div className="max-h-72 min-h-32 overflow-auto rounded-md border border-line bg-page p-2">
        {isPending ? <p className="text-muted">Loading folders…</p> : null}
        {error ? (
          <p role="alert" className="text-danger">
            Could not open this folder: {error.message}
          </p>
        ) : null}
        {data && data.folders.length === 0 ? <p className="text-muted">No folders inside.</p> : null}
        {data?.folders.length ? (
          <ul aria-label={`Folders in ${current}`} className="flex flex-col gap-1">
            {data.folders.map((f) => (
              <li key={f.path}>
                <button type="button" onClick={() => setPath(f.path)} className={link}>
                  📁 {f.name}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className="flex justify-end gap-3">
        <button
          type="button"
          onClick={onCancel}
          className={`${button} border border-line text-fg hover:bg-page`}
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={!data}
          onClick={() => data && onSelect(data.path)}
          className={`${button} bg-accent font-medium text-accent-fg hover:opacity-90`}
        >
          Select this folder
        </button>
      </div>
    </>
  );
}

/**
 * A folder picker in a native modal <dialog>: focus stays inside, Esc closes, and the title labels it.
 * Browses the server's file system through /api/folders.
 */
export function FolderPicker({ dialogRef, start, title, onSelect, onClose }: Props) {
  const id = useId();
  const close = (): void => dialogRef.current?.close();
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={`${id}-title`}
      onClose={onClose}
      className="m-auto w-[36rem] max-w-full rounded-lg border border-line bg-surface p-5 text-fg backdrop:bg-black/50"
    >
      <div className="flex flex-col gap-3">
        <h2 id={`${id}-title`} className="text-lg font-semibold">
          {title}
        </h2>
        {start !== undefined ? (
          <Browser
            key={start ?? ''}
            start={start}
            onCancel={close}
            onSelect={(path) => {
              close();
              onSelect(path);
            }}
          />
        ) : null}
      </div>
    </dialog>
  );
}
