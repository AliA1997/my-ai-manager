import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback, useSyncExternalStore } from 'react';

/** What the server pushes on /api/claude-events when any Claude transcript on this computer changes. */
export type TranscriptChange = {
  type: 'transcript';
  id: string;
  usage: {
    input_tokens: number;
    output_tokens: number;
    cache_creation_input_tokens: number;
    cache_read_input_tokens: number;
    turns: number;
  };
  updated_at: string | null;
};

/** Refreshes only what the change touches: that session's log, the session list and usage. */
export function applyTranscriptChange(client: QueryClient, change: TranscriptChange): void {
  void client.invalidateQueries({ queryKey: ['claude-log', change.id] });
  void client.invalidateQueries({
    predicate: (q) => q.queryKey[0] === 'session-log' && q.queryKey[2] === change.id,
  });
  void client.invalidateQueries({ queryKey: ['claude-sessions'] });
  void client.invalidateQueries({ queryKey: ['usage'] });
}

/**
 * Listens to every Claude session, once for the whole app: the server watches the transcripts (fs.watch) and
 * pushes each change. Nothing polls; EventSource reconnects by itself if the server restarts.
 */
export function useClaudeEvents(): void {
  const client = useQueryClient();
  // useSyncExternalStore opens the stream on mount and closes it on unmount, so no effect hook (FE-10).
  const subscribe = useCallback(
    (notify: () => void) => {
      void notify;
      if (typeof EventSource === 'undefined') return () => undefined;
      const source = new EventSource('/api/claude-events');
      source.onmessage = (event: MessageEvent<string>) => {
        try {
          const msg = JSON.parse(event.data) as { type?: string };
          if (msg.type === 'transcript') applyTranscriptChange(client, msg as TranscriptChange);
        } catch {
          // not JSON: ignore
        }
      };
      return () => source.close();
    },
    [client],
  );
  useSyncExternalStore(subscribe, never, never);
}

const never = (): undefined => undefined;
