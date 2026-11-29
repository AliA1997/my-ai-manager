import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { getJson, sendJson } from '../../lib/api';
import { CopyCode, SETUP_TOKEN_SNIPPET } from '../shared/CopyCode';

/** What the server says about the token. It never sends the token back. */
export type TokenStatus = { token: 'set' | 'none'; source?: 'env' | 'file' };

const KEY = ['claude-token'];

export const saveToken = (token: string): Promise<TokenStatus> =>
  sendJson<TokenStatus>('/api/claude-token', 'PUT', { token: token.trim() });
export const removeToken = (): Promise<TokenStatus> => sendJson<TokenStatus>('/api/claude-token', 'DELETE', {});

export const tokenStatusQuery = { queryKey: KEY, queryFn: ({ signal }: { signal: AbortSignal }) => getJson<TokenStatus>('/api/claude-token', signal) };

/**
 * Required: a long-lived token from `claude setup-token`. Connect Claude runs every Claude turn headless, signed in
 * with it (CLAUDE_CODE_OAUTH_TOKEN). There is no other way to connect.
 */
export function ClaudeTokenForm() {
  const id = useId();
  const client = useQueryClient();
  const [value, setValue] = useState('');
  const status = useQuery(tokenStatusQuery);
  const onDone = (next: TokenStatus): void => {
    client.setQueryData(KEY, next);
    setValue(''); // never keep the token in the page after it is saved
  };
  const save = useMutation({ mutationFn: saveToken, onSuccess: onDone });
  const remove = useMutation({ mutationFn: removeToken, onSuccess: onDone });
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (value.trim()) save.mutate(value);
  };
  const current = status.data;
  const error = save.error ?? remove.error;

  return (
    <details open={current?.token !== 'set'} className="mt-5 rounded-md border border-line p-3">
      <summary className="cursor-pointer font-medium">
        Claude token {current?.token === 'set' ? '(saved)' : '(required)'}
      </summary>
      <p className="mt-2 text-sm text-muted">
        Run this in a terminal, then paste the token it prints below. It is stored on this computer only and never
        shown again.
      </p>
      <CopyCode code={SETUP_TOKEN_SNIPPET} label="Commands that create a Claude token" />
      <p className="mt-2 text-sm text-muted">
        <strong>Usage:</strong> each piece of feedback you send runs one Claude turn. With a Pro or Max token that
        turn counts toward your plan's usage limits; nothing is billed per token. The session panel shows the tokens
        every turn used and what they would cost on the pay-as-you-go API.
      </p>
      {current?.source === 'env' ? (
        <p className="mt-2 text-sm text-muted">
          CLAUDE_CODE_OAUTH_TOKEN is set where the server runs; it is used instead of a token saved here.
        </p>
      ) : null}
      <form onSubmit={submit} className="mt-3 flex gap-2">
        <label htmlFor={id} className="sr-only">
          Claude token
        </label>
        <input
          id={id}
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={current?.token === 'set' ? 'Paste a new token to replace it' : 'sk-ant-oat01-...'}
          className="min-w-0 flex-1 rounded-md border border-line bg-page px-3 py-2 font-mono text-sm"
        />
        <button
          type="submit"
          disabled={save.isPending || !value.trim()}
          className="rounded-md bg-accent px-3 py-2 text-sm font-semibold text-accent-fg disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {save.isPending ? 'Saving...' : 'Save'}
        </button>
      </form>
      <div role="status" aria-live="polite" className="mt-2 flex items-center justify-between text-sm">
        <span className={error ? 'text-danger' : 'text-muted'}>
          {error
            ? `Could not save: ${error.message}`
            : save.isSuccess
              ? 'Token saved. Connect Claude is ready.'
              : remove.isSuccess
                ? 'Token removed. Save a new one to connect Claude.'
                : ''}
        </span>
        {current?.source === 'file' ? (
          <button
            type="button"
            onClick={() => remove.mutate()}
            disabled={remove.isPending}
            className="text-danger underline disabled:opacity-60"
          >
            Remove token
          </button>
        ) : null}
      </div>
    </details>
  );
}
