import { useQuery } from '@tanstack/react-query';
import { memo } from 'react';
import { usageQuery, type ModelTokens, type TokenCounts } from '../../lib/queries';
import { useSessionContext } from './useSession';

const fmt = (n: number | undefined): string => (n ?? 0).toLocaleString();

/** Input, output, cache read and cache write tokens, as Claude reported them. No cost estimate. */
function TokenRows({ u }: { u: TokenCounts }) {
  return (
    <>
      <dt className="text-muted">Input</dt>
      <dd>{fmt(u.input_tokens)}</dd>
      <dt className="text-muted">Output</dt>
      <dd>{fmt(u.output_tokens)}</dd>
      <dt className="text-muted">Cache read</dt>
      <dd>{fmt(u.cache_read_input_tokens)}</dd>
      <dt className="text-muted">Cache write</dt>
      <dd>{fmt(u.cache_creation_input_tokens)}</dd>
    </>
  );
}

const line = (u: TokenCounts): string =>
  `${fmt(u.input_tokens)} in / ${fmt(u.output_tokens)} out / ${fmt(u.cache_read_input_tokens)} cache read / ${fmt(u.cache_creation_input_tokens)} cache write`;

/** One row per model, so a session that used more than one model shows each model's share. */
function ModelRows({ models }: { models: ModelTokens | undefined }) {
  const entries = Object.entries(models ?? {});
  if (entries.length === 0) return null;
  return (
    <>
      <dt className="text-muted">{entries.length > 1 ? 'Models' : 'Model'}</dt>
      <dd>
        <ul>
          {entries.map(([model, u]) => (
            <li key={model}>
              <code className="font-mono">{model}</code>
              {entries.length > 1 ? <span className="text-muted">: {line(u)}</span> : null}
            </li>
          ))}
        </ul>
      </dd>
    </>
  );
}

/**
 * The tokens Connect Claude used, as Claude Code reported them: input, output, cache read and cache write, per model.
 * Headless numbers come from each turn's result (pushed on the socket); the whole transcript's numbers come from the
 * server's watcher (refreshed by /api/claude-events), read from each reply's message.usage.
 */
export const UsageCard = memo(function UsageCard() {
  const s = useSessionContext();
  const fetched = useQuery(usageQuery(s.key)).data;
  const headless = s.usage ?? fetched?.headless ?? null;
  const transcript = fetched?.transcript ?? null;
  if (!headless && !transcript && !s.agentError) return null;

  return (
    <section aria-label="Claude usage" className="border-b border-line p-3 text-sm">
      {s.agentError ? (
        <p role="alert" className="mb-2 text-danger">
          <code className="mr-1 font-mono">{s.agentError.code}</code>
          {s.agentError.message}
        </p>
      ) : null}
      <h3 className="mb-1 font-semibold">Claude usage (tokens)</h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        {headless ? (
          <>
            <dt className="text-muted">Turns</dt>
            <dd>{fmt(headless.total.turns)}</dd>
            <TokenRows u={headless.total} />
            <ModelRows models={headless.total.models} />
            {headless.last ? (
              <>
                <dt className="text-muted">Last turn</dt>
                <dd>{line(headless.last)}</dd>
              </>
            ) : null}
          </>
        ) : null}
        {transcript ? (
          <>
            <dt className="text-muted">Whole session</dt>
            <dd>
              {line(transcript)} ({fmt(transcript.turns)} replies)
            </dd>
            {!headless ? <ModelRows models={transcript.models} /> : null}
          </>
        ) : null}
      </dl>
      <p className="mt-1 text-xs text-muted">
        Token counts as Claude Code reports them. With a Pro or Max login these count toward your plan's usage
        limits.
      </p>
    </section>
  );
});
