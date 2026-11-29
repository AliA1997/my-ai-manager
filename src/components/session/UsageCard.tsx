import { useQuery } from '@tanstack/react-query';
import { memo } from 'react';
import { usageQuery } from '../../lib/queries';
import { useSessionContext } from './useSession';

const fmt = (n: number): string => n.toLocaleString();
const usd = (n: number | null | undefined): string => (typeof n === 'number' ? `$${n.toFixed(n < 1 ? 4 : 2)}` : 'n/a');

/**
 * What Connect Claude has spent, in the open: tokens per turn, the session's total, and what the same tokens would
 * cost on the API. Headless numbers come from each turn's result (pushed on the socket); the whole transcript's
 * numbers come from the server's watcher (refreshed by /api/claude-events).
 */
export const UsageCard = memo(function UsageCard() {
  const s = useSessionContext();
  const fetched = useQuery(usageQuery(s.key)).data;
  const headless = s.usage ?? fetched?.headless ?? null;
  const transcript = fetched?.transcript ?? null;
  if (!headless && !transcript && !s.agentError) return null;
  const input = (u: { input_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number }) =>
    u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens;

  return (
    <section aria-label="Claude usage" className="border-b border-line p-3 text-sm">
      {s.agentError ? (
        <p role="alert" className="mb-2 text-danger">
          <code className="mr-1 font-mono">{s.agentError.code}</code>
          {s.agentError.message}
        </p>
      ) : null}
      <h3 className="mb-1 font-semibold">Claude usage</h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        {headless ? (
          <>
            <dt className="text-muted">Turns</dt>
            <dd>{fmt(headless.total.turns ?? 0)}</dd>
            <dt className="text-muted">Tokens in</dt>
            <dd title={`${fmt(headless.total.cache_read_input_tokens)} read from cache`}>{fmt(input(headless.total))}</dd>
            <dt className="text-muted">Tokens out</dt>
            <dd>{fmt(headless.total.output_tokens)}</dd>
            {headless.last ? (
              <>
                <dt className="text-muted">Last turn</dt>
                <dd>
                  {fmt(input(headless.last))} in / {fmt(headless.last.output_tokens)} out
                </dd>
              </>
            ) : null}
            <dt className="text-muted">API price</dt>
            <dd>{usd(headless.total.api_equivalent_usd)}</dd>
          </>
        ) : null}
        {transcript ? (
          <>
            <dt className="text-muted">Whole session</dt>
            <dd>
              {fmt(input(transcript))} in / {fmt(transcript.output_tokens)} out ({fmt(transcript.turns)} replies)
            </dd>
          </>
        ) : null}
      </dl>
      <p className="mt-1 text-xs text-muted">
        With a Pro or Max token this counts toward your plan's usage limits; nothing is billed per token. "API
        price" is what the same tokens would cost on the pay-as-you-go API.
      </p>
    </section>
  );
});
