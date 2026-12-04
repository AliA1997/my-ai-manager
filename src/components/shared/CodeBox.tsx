import { memo, useMemo, type ReactNode } from 'react';
import { languageTitle, tokenize } from '../../code-highlight.js';

const TOKEN = {
  plain: '',
  keyword: 'text-tok-keyword',
  string: 'text-tok-string',
  comment: 'text-tok-comment',
  number: 'text-tok-number',
  tag: 'text-tok-tag',
} as const;

type Props = {
  code: string;
  /** What the box is, for screen readers. */
  label: string;
  /** A name like "js" or "bash". Without one, or with an unknown one, the code is plain. */
  language?: string | undefined;
  /** The title bar's text. Left out, it is the language. */
  title?: string;
  /** A click selects the whole snippet (for commands). */
  selectAll?: boolean;
  /** Break long lines instead of scrolling sideways. */
  wrap?: boolean;
  /** A button for the right end of the title bar. */
  action?: ReactNode;
  /** A line under the code, such as a status message. */
  children?: ReactNode;
};

/**
 * One code snippet, like a Visual Studio Code editor: a title bar, then scrollable code with syntax colours. The
 * tokens are text nodes, so a snippet can never add markup (SEC-4). The code takes focus, so it scrolls by keyboard.
 */
export const CodeBox = memo(function CodeBox({
  code,
  label,
  language,
  title,
  selectAll = false,
  wrap = false,
  action,
  children,
}: Props) {
  const tokens = useMemo(() => tokenize(code, language), [code, language]);
  return (
    <div className="my-1 min-w-0 overflow-hidden text-code-fg bg-code-bg border border-line rounded-md">
      <div className="flex min-h-8 items-center justify-between gap-2 px-3 py-1 font-mono text-xs text-code-bar-fg bg-code-bar border-b border-line">
        <span>{title ?? languageTitle(language)}</span>
        {action}
      </div>
      <pre
        tabIndex={0}
        role="group"
        aria-label={label}
        className={`max-h-96 overflow-auto p-3 font-mono text-[13px] leading-5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${
          wrap ? '[overflow-wrap:anywhere] whitespace-pre-wrap' : ''
        } ${selectAll ? 'select-all' : ''}`}
      >
        <code>
          {tokens.map((t, i) =>
            t.kind === 'plain' ? (
              t.text
            ) : (
              // Tokens are never reordered, so the index is a stable key.
              <span key={i} className={TOKEN[t.kind]}>
                {t.text}
              </span>
            ),
          )}
        </code>
      </pre>
      {children}
    </div>
  );
});
