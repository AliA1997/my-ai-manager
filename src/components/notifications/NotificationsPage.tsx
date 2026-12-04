import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { getRouteApi } from '@tanstack/react-router';
import { memo, useCallback, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { dataConfigQuery, notificationsQuery } from '../../lib/queries';
import { action } from '../../routes/notifications';
import type { DeletionRule, NotificationItem } from '../../lib/types';
import { formatDate } from '../../lib/format';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { DataFilter, type FilterOption } from '../shared/DataFilter';
import { EmptyStatus } from '../shared/EmptyStatus';
import { PageHeader } from '../shared/PageHeader';
import { Pager } from '../shared/Pager';
import { StatusLine } from '../shared/StatusLine';

const route = getRouteApi('/notifications');

export const KIND_TITLES: Record<string, string> = {
  error: 'New error',
  deleted: 'Deleted',
  'pending-download': 'Waiting for download',
  size: 'Size warning',
};

/** The server's default for "Delete this many at a time" (helpers/data-config.js). */
export const DEFAULT_DELETE_COUNT = 1000;

const KIND_OPTIONS: readonly FilterOption[] = Object.entries(KIND_TITLES).map(([value, label]) => ({
  value,
  label,
}));

const field =
  'rounded-md border border-muted bg-surface px-2 py-1 text-fg focus-visible:outline-2 focus-visible:outline-accent';
const smallButton =
  'rounded-md border border-line px-2 py-0.5 text-fg hover:bg-surface focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50';

const NotificationRow = memo(function NotificationRow({
  item,
  onRead,
  onDownload,
  busy,
}: {
  item: NotificationItem;
  onRead: (id: string) => void;
  onDownload: (domain: string) => void;
  busy: boolean;
}) {
  return (
    <li
      className={`border-b border-line py-3 ${item.read ? 'text-muted' : 'border-l-4 border-l-accent pl-3 text-fg'}`}
    >
      <strong className="font-semibold">{item.title}</strong>{' '}
      <span className="text-xs text-muted">{KIND_TITLES[item.kind] ?? item.kind}</span>
      {item.read ? null : <span className="sr-only"> (unread)</span>}
      <p>{item.message}</p>
      <time className="text-xs text-muted">{formatDate(item.at)}</time>
      {item.kind === 'pending-download' && item.domain ? (
        <>
          {' '}
          <button type="button" onClick={() => onDownload(item.domain ?? '')} className={smallButton}>
            Download {item.domain} and delete them…
          </button>
        </>
      ) : null}
      {item.read ? null : (
        <>
          {' '}
          <button type="button" disabled={busy} onClick={() => onRead(item.id)} className={smallButton}>
            Mark as read
          </button>
        </>
      )}
    </li>
  );
});

function SettingsForm({ rule, dir, onSaved }: { rule: DeletionRule; dir: string; onSaved: () => void }) {
  const id = useId();
  const [type, setType] = useState(rule.type);
  const [threshold, setThreshold] = useState(String(rule.threshold));
  const [deleteCount, setDeleteCount] = useState(String(rule.deleteCount ?? DEFAULT_DELETE_COUNT));
  const [saved, setSaved] = useState(false);
  const confirmRef = useRef<HTMLDialogElement>(null);
  const save = useMutation({
    mutationFn: action,
    onSuccess: () => {
      setSaved(true);
      onSaved();
    },
  });

  const count = Number(deleteCount) || DEFAULT_DELETE_COUNT;
  const doSave = () =>
    save.mutate({
      intent: 'save-settings',
      rule: { type, threshold: Number(threshold), deleteCount: count },
    });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setSaved(false);
    // Deleting without a download cannot be undone, so the rule is confirmed with its numbers first.
    if (type === 'delete-oldest' && rule.type !== 'delete-oldest') confirmRef.current?.showModal();
    else if (type === 'delete-oldest' && count !== (rule.deleteCount ?? DEFAULT_DELETE_COUNT))
      confirmRef.current?.showModal();
    else doSave();
  };

  return (
    <section aria-labelledby={`${id}-title`} className="mt-8 border-t border-line pt-6">
      <h2 id={`${id}-title`} className="mb-2 text-lg font-semibold text-fg">
        Data settings
      </h2>
      <p className="mb-4 text-muted">
        Data lives in <code>{dir}</code>. These settings are read from <code>config.json</code> there.
      </p>
      <form onSubmit={onSubmit} className="flex max-w-md flex-col gap-4">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-type`} className="font-medium text-fg">
            When a data set reaches the threshold
          </label>
          <select
            id={`${id}-type`}
            value={type}
            onChange={(e) => {
              setType(e.target.value);
              setSaved(false);
            }}
            className={field}
          >
            <option value="download-then-delete">Wait for a download, then delete</option>
            <option value="delete-oldest">Delete the oldest records, no download</option>
            <option value="notify-only">Delete nothing, only notify me</option>
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-threshold`} className="font-medium text-fg">
            Threshold (records)
          </label>
          <input
            id={`${id}-threshold`}
            type="number"
            min={1}
            max={10000000}
            step={1}
            required
            value={threshold}
            onChange={(e) => {
              setThreshold(e.target.value);
              setSaved(false);
            }}
            className={field}
          />
        </div>
        {type === 'delete-oldest' ? (
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-count`} className="font-medium text-fg">
              Delete this many at a time
            </label>
            <input
              id={`${id}-count`}
              type="number"
              min={1}
              max={Number(threshold) || undefined}
              step={1}
              required
              value={deleteCount}
              aria-describedby={`${id}-count-hint`}
              onChange={(e) => {
                setDeleteCount(e.target.value);
                setSaved(false);
              }}
              className={field}
            />
            <p id={`${id}-count-hint`} className="text-xs text-muted">
              The default is {DEFAULT_DELETE_COUNT.toLocaleString()}. It must not be more than the threshold.
            </p>
          </div>
        ) : null}
        <p role="alert" className="min-h-6 text-danger">
          {save.error?.message ?? ''}
        </p>
        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={save.isPending}
            className="rounded-md bg-accent px-4 py-2 font-medium text-accent-fg hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
          >
            {save.isPending ? 'Saving…' : 'Save settings'}
          </button>
          <p role="status" aria-live="polite" className="text-muted">
            {saved && !save.isPending ? 'Saved.' : ''}
          </p>
        </div>
      </form>
      <ConfirmDialog
        dialogRef={confirmRef}
        title="Delete records without a download?"
        text={`With this rule, each time a data set reaches ${Number(threshold).toLocaleString()} records, the ${count.toLocaleString()} oldest are deleted for good, with no download first. This cannot be undone.`}
        okLabel={`Save: delete ${count.toLocaleString()} at a time`}
        onOk={doSave}
      />
    </section>
  );
}

/** The /notifications page: the reusable filter and pager over the notifications, and the deletion-rule settings. */
export function NotificationsPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const queryClient = useQueryClient();
  const { data } = useSuspenseQuery(notificationsQuery(search));
  const { data: settings } = useSuspenseQuery(dataConfigQuery());
  const [status, setStatus] = useState({ text: '', isError: false });
  const [download, setDownload] = useState('');
  const downloadRef = useRef<HTMLDialogElement>(null);
  const downloadFormRef = useRef<HTMLFormElement>(null);

  const markRead = useMutation({
    mutationFn: async (ids: readonly string[]) => {
      const [only] = ids;
      if (ids.length === 1 && only) await action({ intent: 'mark-read', id: only });
      else await action({ intent: 'mark-all-read' });
      return ids.length;
    },
    onSuccess: (n) => {
      setStatus({ text: n === 1 ? 'Marked as read.' : `Marked ${n} notifications as read.`, isError: false });
      return queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (e) => setStatus({ text: e.message, isError: true }),
  });

  const onFilter = useCallback(
    (next: { q: string; filter: string }) =>
      void navigate({ search: { q: next.q || undefined, filter: next.filter || undefined } }),
    [navigate],
  );
  const onPage = useCallback(
    (page: number) => void navigate({ search: (prev) => ({ ...prev, page: page > 1 ? page : undefined }) }),
    [navigate],
  );
  const onRead = useCallback((id: string) => markRead.mutate([id]), [markRead]);
  const onDownload = useCallback((domain: string) => {
    setDownload(domain);
    downloadRef.current?.showModal();
  }, []);
  const onSaved = useCallback(() => setStatus({ text: 'Settings saved.', isError: false }), []);
  const counts = useMemo(() => data.counts, [data.counts]);
  const unread = useMemo(() => data.items.filter((i) => !i.read).map((i) => i.id), [data.items]);

  return (
    <>
      <title>Notifications · My AI Manager</title>
      <PageHeader title="Notifications" />
      <StatusLine message={status.text} isError={status.isError} />
      <main className="px-6 pb-12">
        <section aria-labelledby="list-title">
          <h2 id="list-title" className="sr-only">
            Notification list
          </h2>
          <DataFilter
            label="Search and filter notifications"
            selectLabel="Type"
            options={KIND_OPTIONS}
            counts={counts}
            q={search.q ?? ''}
            filter={search.filter ?? ''}
            onChange={onFilter}
          />
          {unread.length ? (
            <p className="py-2">
              <button
                type="button"
                disabled={markRead.isPending}
                onClick={() => markRead.mutate(unread)}
                className={smallButton}
              >
                {markRead.isPending ? 'Marking…' : 'Mark all as read'}
              </button>
            </p>
          ) : null}
          <EmptyStatus>
            {data.items.length > 0
              ? null
              : search.q || search.filter
                ? 'No notifications match.'
                : 'No notifications yet. They appear when an error is logged, or when a data set reaches the threshold set below.'}
          </EmptyStatus>
          {data.items.length === 0 ? null : (
            <ul>
              {data.items.map((item) => (
                <NotificationRow
                  key={item.id}
                  item={item}
                  onRead={onRead}
                  onDownload={onDownload}
                  busy={markRead.isPending}
                />
              ))}
            </ul>
          )}
          <Pager
            label="Notification pages"
            page={data.page}
            pages={data.pages}
            total={data.total}
            onPage={onPage}
          />
        </section>
        <SettingsForm rule={settings.config.deletionRule} dir={settings.dir} onSaved={onSaved} />
      </main>
      {/* Download-then-delete is a POST (it deletes what it sends); the form posts once the person confirms. */}
      <form
        ref={downloadFormRef}
        method="post"
        action={download ? `/api/data/${encodeURIComponent(download)}/export` : undefined}
        hidden
      />
      <ConfirmDialog
        dialogRef={downloadRef}
        title={`Download ${download} and delete them?`}
        text={`This downloads every ${download} record as a JSON file, then deletes those records from My AI Manager. Keep the file: the deleted records cannot be brought back any other way.`}
        okLabel="Download and delete"
        onOk={() => {
          downloadFormRef.current?.submit();
          setStatus({ text: `Downloading ${download}… They are deleted once the download finishes.`, isError: false });
          void queryClient.invalidateQueries({ queryKey: ['notifications'] });
        }}
      />
    </>
  );
}
