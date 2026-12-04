import { memo } from 'react';
import { PageHeader } from '../shared/PageHeader';

/** Shown while the session loader runs: the real header, then the stage and the panel, shaped like the real page (UX-1). */
export const SessionSkeleton = memo(function SessionSkeleton() {
  return (
    <div className="flex flex-col min-h-screen bg-page md:h-screen">
      <PageHeader title="Loading the review" showTitle={false} />
      <div
        role="status"
        aria-label="Loading the review"
        className="flex flex-1 flex-col md:flex-row md:min-h-0"
      >
        <div className="h-[70vh] flex-none p-4 md:h-auto md:flex-1">
          <div className="size-full animate-pulse rounded-md bg-line motion-reduce:animate-none" />
        </div>
        <div className="flex w-full flex-col gap-3 border-t border-line p-4 md:w-96 md:max-w-[45vw] md:min-w-72 md:border-t-0 md:border-l">
          {['header', 'connection', 'chat-1', 'chat-2', 'composer'].map((id) => (
            <div key={id} className="h-10 animate-pulse rounded-md bg-line motion-reduce:animate-none" />
          ))}
        </div>
      </div>
    </div>
  );
});
