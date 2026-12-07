import { STAGES, type HomeData, type HomeSession, type Stage } from './types';

/** Pure helpers for the dashboard: sorting, labels and lookups. Kept out of the components so they are testable (FE-13). */

export const STAGE_TITLES: Record<Stage, string> = {
  plan: 'Plan',
  interrogation: 'Interrogation',
  implementation: 'Implementation',
  verification: 'Verification',
};

export { STAGES };

const newest = (a: { updated_at: string }, b: { updated_at: string }): number =>
  String(b.updated_at).localeCompare(String(a.updated_at));

/** Open sessions and finished ones, newest first. */
export function splitSessions(sessions: readonly HomeSession[]): {
  live: HomeSession[];
  done: HomeSession[];
} {
  return {
    live: sessions.filter((s) => s.status !== 'ended').sort(newest),
    done: sessions.filter((s) => s.status === 'ended').sort(newest),
  };
}

export function sessionStatus(
  s: Pick<HomeSession, 'status' | 'ended_by'>,
): 'approved' | 'ended' | 'notes waiting' | 'open' {
  if (s.status === 'ended') return s.ended_by === 'approved' ? 'approved' : 'ended';
  return s.status === 'feedback' ? 'notes waiting' : 'open';
}

export function agentLabel(s: Pick<HomeSession, 'agent'> | null | undefined): string {
  if (!s?.agent) return '';
  return s.agent === 'working' ? 'agent working' : 'agent connected';
}

export function timeAgo(iso: string, now: number = Date.now()): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const min = Math.round((now - t) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 1440) return `${Math.round(min / 60)} h ago`;
  return `${Math.round(min / 1440)} d ago`;
}

/** Checks a pushed message before it replaces the page data (SEC-12). */
export function parseHomeMessage(raw: unknown): HomeData | null {
  let msg: unknown = raw;
  if (typeof raw === 'string') {
    try {
      msg = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  const m = msg as { type?: unknown; sessions?: unknown } | null;
  if (!m || m.type !== 'sessions' || !Array.isArray(m.sessions)) return null;
  return { sessions: m.sessions as HomeSession[] };
}
