import { memo } from 'react';

type Props = { message: string; isError?: boolean };

/** A live region (A11Y-8): loading, saved and error messages are announced, never color alone. */
export const StatusLine = memo(function StatusLine({ message, isError = false }: Props) {
  return (
    <p
      role="status"
      aria-live="polite"
      className={`min-h-6 px-6 pt-2 ${isError ? 'text-danger' : 'text-muted'}`}
    >
      {/* Never colour alone: an error also says so (A11Y-5). */}
      {isError && message ? <span className="font-semibold">Error: </span> : null}
      {message}
    </p>
  );
});
