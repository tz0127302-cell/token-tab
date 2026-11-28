export type NoteCode =
  | { id: 'cache-disagree' }
  | { id: 'cache-5m' }
  | { id: 'generic-cache' }
  | { id: 'selected'; modelId: string }
  | { id: 'haiku-long' }
  | { id: 'deepseek-offpeak' }
  | { id: 'unknown-model'; hint: string };

export function isNoteCode(value: unknown): value is NoteCode {
  if (!value || typeof value !== 'object') return false;
  const id = (value as { id?: unknown }).id;
  if (id === 'cache-disagree' || id === 'cache-5m' || id === 'generic-cache' || id === 'haiku-long' || id === 'deepseek-offpeak') {
    return true;
  }
  if (id === 'selected') return typeof (value as { modelId?: unknown }).modelId === 'string';
  if (id === 'unknown-model') return typeof (value as { hint?: unknown }).hint === 'string';
  return false;
}
