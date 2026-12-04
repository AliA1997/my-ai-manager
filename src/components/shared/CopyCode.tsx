import { useState } from 'react';
import { CodeBox } from './CodeBox';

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
    <CodeBox
      code={code}
      label={label}
      language="bash"
      title="Terminal"
      selectAll
      action={
        <button
          type="button"
          onClick={copy}
          className="px-2 py-1 text-xs font-medium text-fg bg-surface border border-line rounded hover:bg-page focus-visible:outline-2 focus-visible:outline-accent"
        >
          {state === 'copied' ? 'Copied' : 'Copy'}
        </button>
      }
    >
      <span
        role="status"
        aria-live="polite"
        className={state === 'failed' ? 'block px-3 pb-2 text-sm text-danger' : 'sr-only'}
      >
        {state === 'copied' ? 'Copied to clipboard' : state === 'failed' ? 'Copy failed; select the text and copy it' : ''}
      </span>
    </CodeBox>
  );
}

/** The commands that sign Claude Code in. Shared by the dialog and the Help page. */
export const CLAUDE_LOGIN_SNIPPET = `# 1. Install Claude Code (skip if \`claude --version\` works)
npm install -g @anthropic-ai/claude-code

# 2. Sign in with your company's Claude account (opens your browser), then type /exit
claude`;
