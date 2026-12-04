import { memo, type ReactNode } from 'react';

/**
 * The "nothing here" text of a list. The status region is always on the page, also while it is empty: screen
 * readers announce text added to a region they already know, but not a region that appears with its text (A11Y-8).
 */
export const EmptyStatus = memo(function EmptyStatus({ children }: { children?: ReactNode }) {
  return <div role="status">{children ? <p className="py-6 text-muted">{children}</p> : null}</div>;
});
