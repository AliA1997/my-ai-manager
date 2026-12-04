import { memo, type ChangeEvent } from 'react';
import { parseTheme, setTheme, THEMES, useTheme } from '../../lib/theme';

const onChange = (event: ChangeEvent<HTMLSelectElement>): void => setTheme(parseTheme(event.target.value));

/** The colour theme of the whole app. A native select, so keyboard and screen readers work as usual (A11Y-1). */
export const ThemePicker = memo(function ThemePicker() {
  const theme = useTheme();
  return (
    <label className="order-last flex flex-none items-center gap-2 text-sm font-semibold text-white lg:order-none">
      <span className="sr-only xl:not-sr-only">Theme</span>
      <select
        value={theme}
        onChange={onChange}
        title="Theme"
        className="w-32 min-h-10 px-2 text-white bg-black/20 border border-white rounded-md sm:w-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        {THEMES.map((t) => (
          <option key={t.value} value={t.value} className="text-fg bg-surface">
            {t.label}
          </option>
        ))}
      </select>
    </label>
  );
});
