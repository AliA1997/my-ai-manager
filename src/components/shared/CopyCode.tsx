import { useState } from 'react';

/** A code snippet with a Copy button. Falls back to selecting the text where the clipboard API is missing. */
export function CopyCode({ code, label }: { code: string; label: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copy = (): void => {
    if (!navigator.clipboard) return setState('failed');
    navigator.clipboard.writeText(code).then(
      () => {
        setState('copied');
        setTimeout(() => setState('idle'), 2000);
      },
      () => setState('failed'),
    );
  };
  return (
    <div className="relative mt-2 min-w-0 rounded-md border border-line bg-page">
      <pre tabIndex={0} className="overflow-x-auto p-3 pr-20 font-mono text-sm select-all" aria-label={label}>
        <code>{code}</code>
      </pre>
      <button
        type="button"
        onClick={copy}
        className="absolute top-2 right-2 rounded border border-line bg-surface px-2 py-1 text-xs font-medium hover:bg-page focus-visible:outline-2 focus-visible:outline-accent"
      >
        {state === 'copied' ? 'Copied' : 'Copy'}
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {state === 'copied' ? 'Copied to clipboard' : state === 'failed' ? 'Copy failed; select the text and copy it' : ''}
      </span>
    </div>
  );
}

/** The commands that sign Claude Code in. Shared by the dialog and the Help page. */
export const CLAUDE_LOGIN_SNIPPET = `# 1. Install Claude Code (skip if \`claude --version\` works)
npm install -g @anthropic-ai/claude-code

# 2. Sign in with your company's Claude account (opens your browser), then type /exit
claude`;
