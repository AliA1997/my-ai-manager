import { memo } from 'react';
import { SEVERITY_TITLES } from '../../lib/severity';
import { SEVERITIES, type Severity } from '../../lib/types';

type Props = {
  /** Unique per form: the radios of two forms must not share a group. */
  name: string;
  value: Severity | null;
  onChange: (severity: Severity) => void;
  /** Show the one-line meaning under each severity. */
  describe?: boolean;
};

/** What each severity means, in one line. Shown in the dialogs and on the Help page. */
export const SEVERITY_DESCRIPTIONS: Record<Severity, string> = {
  low: 'A small slip that did not change the result.',
  medium: 'A mistake you had to correct, or that cost time.',
  high: 'Wrong or harmful work that needed a redo. A reason is required.',
  send_to_it:
    'Something your IT or security team should see (for example a leaked secret or an unsafe command). It is marked for them in the error log; a reason is required.',
};

/** The four severity radios, none checked until the person picks one. Used by the rate and the log dialogs. */
export const SeverityFieldset = memo(function SeverityFieldset({
  name,
  value,
  onChange,
  describe = true,
}: Props) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1 font-medium text-fg">Severity</legend>
      {SEVERITIES.map((severity, i) => (
        <label key={severity} className="flex items-start gap-2 text-fg">
          <input
            type="radio"
            name={name}
            value={severity}
            checked={value === severity}
            onChange={() => onChange(severity)}
            autoFocus={i === 0}
            aria-describedby={describe ? `${name}-${severity}-desc` : undefined}
            className="mt-1"
          />
          <span>
            {i + 1}. {SEVERITY_TITLES[severity]}
            {describe ? (
              <span id={`${name}-${severity}-desc`} className="block text-xs text-muted">
                {SEVERITY_DESCRIPTIONS[severity]}
              </span>
            ) : null}
          </span>
        </label>
      ))}
    </fieldset>
  );
});
