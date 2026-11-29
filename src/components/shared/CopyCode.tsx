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
    <div className="relative mt-2 rounded-md border border-line bg-page">
      <pre tabIndex={0} className="overflow-x-auto p-3 pr-20 font-mono text-sm select-all focus-visible:outline-2 focus-visible:outline-accent" aria-label={label}>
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

/** The two commands that create a Claude token. Shared by the dialog and the Help page. */
export const SETUP_TOKEN_SNIPPET = `# 1. Install Claude Code (skip if \`claude --version\` works)
npm install -g @anthropic-ai/claude-code

# 2. Create a long-lived token: signs in through your browser, then prints sk-ant-oat01-...
claude setup-token`;
