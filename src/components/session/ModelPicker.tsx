import { useId } from 'react';
import { availableModels, type ModelId } from '../../lib/models';
import { useSessionContext } from './useSession';

/** Which Claude model runs the change. Fable appears only with enterprise access. */
export function ModelPicker() {
  const s = useSessionContext();
  const id = useId();
  return (
    <span className="flex items-center gap-1 text-sm">
      <label htmlFor={id} className="text-muted">
        Model
      </label>
      <select
        id={id}
        value={s.model}
        disabled={s.ended}
        onChange={(e) => s.setModel(e.target.value as ModelId)}
        className="rounded-md border border-muted bg-surface px-2 py-1 text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
      >
        {availableModels(s.enterprise).map((m) => (
          <option key={m.id} value={m.id}>
            {m.label}
          </option>
        ))}
      </select>
    </span>
  );
}
