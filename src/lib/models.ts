/** The Claude models a change request can run on. Haiku is the default; Fable needs enterprise access. */
export type ModelId = 'claude-haiku-5-5' | 'claude-sonnet-5-5' | 'claude-opus-5-5' | 'claude-fable-5-2';

export type ModelOption = { id: ModelId; label: string; enterpriseOnly?: boolean };

export const MODELS: readonly ModelOption[] = [
  { id: 'claude-haiku-5-5', label: 'Haiku' },
  { id: 'claude-sonnet-5-5', label: 'Sonnet' },
  { id: 'claude-opus-5-5', label: 'Opus' },
  { id: 'claude-fable-5-2', label: 'Fable', enterpriseOnly: true },
];

export const DEFAULT_MODEL: ModelId = 'claude-haiku-5-5';

const STORAGE_KEY = 'see:model';

/** The models this user may pick: Fable only with enterprise access. */
export function availableModels(enterprise: boolean): ModelOption[] {
  return MODELS.filter((m) => enterprise || !m.enterpriseOnly);
}

/** A known model the user may pick, else the default. */
export function pickModel(value: unknown, enterprise: boolean): ModelId {
  return availableModels(enterprise).find((m) => m.id === value)?.id ?? DEFAULT_MODEL;
}

/** The saved choice. Storage can be blocked; the default then applies. */
export function loadModel(): string | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveModel(id: ModelId): void {
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // storage blocked: the choice lasts for this page only
  }
}
