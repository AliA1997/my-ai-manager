import { memo, useRef, useState } from 'react';
import { STAGE_TITLES } from '../../lib/home';
import { isInferred, isStage, timeAgo } from '../../lib/session';
import { useDocumentEvent } from '../../lib/subscribe';
import { STAGES, type Stage } from '../../lib/types';
import type { Revision } from '../../routes/session';
import { useSessionContext } from './useSession';

const control =
  'rounded-md border bg-surface px-2 py-1 text-fg focus-visible:outline-2 focus-visible:outline-accent';
const linkButton = 'text-link underline focus-visible:outline-2 focus-visible:outline-accent';

function RevisionMenu() {
  const s = useSessionContext();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<Revision[] | null>(null);
  const [failed, setFailed] = useState(false);
  const shownRevision = s.ui.viewing ? s.ui.viewing.n : s.latestRevision;
  // A click anywhere else closes the menu.
  useDocumentEvent('click', (event) => {
    if (open && !(event.target instanceof Element && event.target.closest('[data-revisions]')))
      setOpen(false);
  });
  /** Escape or a choice closes the list; focus goes back to the button that opened it (A11Y-4). */
  const close = (): void => {
    setOpen(false);
    buttonRef.current?.focus();
  };
  useDocumentEvent('keydown', (event) => {
    if (open && event.key === 'Escape') close();
  });

  const toggle = (): void => {
    const next = !open;
    setOpen(next);
    if (!next) return;
    setList(null);
    setFailed(false);
    s.run({ intent: 'revisions', key: s.key, output: s.currentOutput }).then(
      (res) => setList(res.revisions ?? []),
      () => setFailed(true),
    );
  };
  const pick = (n: number): void => {
    close();
    if (n === s.latestRevision) s.showLatest();
    else void s.showRevision(n);
  };

  return (
    <span data-revisions className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls="revision-menu"
        onClick={toggle}
        className={`${control} border-line`}
      >
        Revision r{shownRevision} ▾
      </button>
      {open ? (
        <span
          id="revision-menu"
          className="absolute right-0 z-10 mt-1 flex w-56 flex-col rounded-md border border-line bg-surface p-1 shadow-lg"
        >
          {failed ? <span className="p-2 text-muted">Could not load revisions.</span> : null}
          {!failed && list === null ? <span className="p-2 text-muted">Loading earlier revisions…</span> : null}
          {list?.length === 0 ? <span className="p-2 text-muted">No earlier revisions yet.</span> : null}
          {list?.map((r) => (
            <button
              key={r.n}
              type="button"
              onClick={() => pick(r.n)}
              className="rounded px-2 py-1 text-left text-fg hover:bg-page focus-visible:outline-2 focus-visible:outline-accent"
            >
              r{r.n}
              {r.n === s.latestRevision ? ' (latest)' : ''} · {timeAgo(r.at)}
            </button>
          ))}
        </span>
      ) : null}
    </span>
  );
}

/** The panel's top row: back to the dashboard, the stage label and the revision menu. */
export const PanelHeader = memo(function PanelHeader() {
  const s = useSessionContext();
  const inferred = isInferred(s.stage, s.stageSource);
  const [stageNote, setStageNote] = useState<{ text: string; error: boolean } | null>(null);
  const feature = s.workflow?.name ?? '';
  const changeStage = async (next: Stage | null): Promise<void> => {
    setStageNote({ text: 'Saving…', error: false });
    const error = await s.setStage(next);
    setStageNote(
      error
        ? { text: `Stage not changed: ${error}`, error: true }
        : { text: `Stage set to ${next ? STAGE_TITLES[next] : 'none'}.`, error: false },
    );
  };
  return (
    <header className="flex flex-wrap items-center gap-3 border-b border-line px-3 py-2">
      <nav aria-label="Breadcrumb" className="w-full">
        <ol className="m-0 flex list-none flex-wrap items-center gap-1 p-0 text-sm">
          <li>
            <a href="/" className={linkButton}>
              ← Dashboard
            </a>
          </li>
          {feature ? (
            <>
              <li aria-hidden="true" className="text-muted">
                ›
              </li>
              <li className="text-fg">{feature}</li>
              {s.stage ? (
                <>
                  <li aria-hidden="true" className="text-muted">
                    ›
                  </li>
                  <li aria-current="page" className="text-fg">
                    {STAGE_TITLES[s.stage]}
                  </li>
                </>
              ) : null}
            </>
          ) : null}
        </ol>
      </nav>
      <span className="flex flex-wrap items-center gap-2">
        <label htmlFor="stage-select" className="sr-only">
          Stage
        </label>
        <select
          id="stage-select"
          value={s.stage ?? ''}
          disabled={s.ended}
          title="What stage is this session?"
          aria-describedby="stage-note"
          onChange={(e) => void changeStage(isStage(e.target.value) ? e.target.value : null)}
          className={`${control} border-muted`}
        >
          <option value="">No stage</option>
          {STAGES.map((st) => (
            <option key={st} value={st}>
              {STAGE_TITLES[st]}
            </option>
          ))}
        </select>
        {inferred ? (
          <span className="text-muted">
            (inferred){' '}
            <button type="button" onClick={() => void changeStage(s.stage)} className={linkButton}>
              Confirm
            </button>
          </span>
        ) : null}
        <span
          id="stage-note"
          role="status"
          className={`text-sm ${stageNote?.error ? 'text-danger' : 'text-muted'}`}
        >
          {stageNote?.text ?? ''}
        </span>
      </span>
      <RevisionMenu />
    </header>
  );
});
