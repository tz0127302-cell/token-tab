import { isIsoDate } from './dates';
import { isNoteCode, type NoteCode } from './notes';
import {
  PRICEBOOK,
  blankCustomModel,
  draftToOverride,
  type ModelSpec,
  type PriceOverride,
} from './pricebook';
import { typedOrigins, type TokenOrigins } from './tokens';

export interface SessionState {
  inputTokens: string;
  cachedTokens: string;
  outputTokens: string;
  cacheWrite5m: string;
  cacheWrite1h: string;
  origins: TokenOrigins;
  promptText: string;
  completionText: string;
  jsonText: string;
  note: string;
  tabDate: string;
  primaryId: string;
  compareIds: string[];
  sample: boolean;
  reasoningTokens: number | null;
  extraNotes: NoteCode[];
}

export interface Persisted {
  overrides: Record<string, PriceOverride>;
  custom: ModelSpec[];
  session: SessionState | null;
}

export const STORAGE_KEY = 'token-tab.v1';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asOverride(value: unknown): PriceOverride | null {
  if (!isRecord(value)) return null;
  const cached = value.cached;
  const write5 = value.cacheWrite5m;
  const write1 = value.cacheWrite1h;
  if (cached != null && typeof cached !== 'string') return null;
  if (write5 != null && typeof write5 !== 'string') return null;
  if (write1 != null && typeof write1 !== 'string') return null;
  if (typeof value.input !== 'string' || typeof value.output !== 'string') return null;
  try {
    return draftToOverride({
      input: value.input,
      output: value.output,
      cached: cached ?? '',
      cacheWrite5m: write5 ?? '',
      cacheWrite1h: write1 ?? '',
    });
  } catch {
    return null;
  }
}

function asOrigins(value: unknown): TokenOrigins {
  const base = typedOrigins();
  if (!isRecord(value)) return base;
  for (const key of Object.keys(base) as (keyof TokenOrigins)[]) {
    const item = value[key];
    if (item === 'typed' || item === 'heuristic' || item === 'json') base[key] = item;
  }
  return base;
}

function asSession(value: unknown): SessionState | null {
  if (!isRecord(value)) return null;
  const text = (key: string, max: number) => (typeof value[key] === 'string' ? value[key].slice(0, max) : '');
  const reasoning = value.reasoningTokens;
  const notes = Array.isArray(value.extraNotes)
    ? value.extraNotes
        .map((note) => {
          if (!isNoteCode(note)) return null;
          if (note.id === 'unknown-model') return { id: 'unknown-model' as const, hint: note.hint.slice(0, 80) };
          if (note.id === 'selected') return { id: 'selected' as const, modelId: note.modelId.slice(0, 80) };
          return note;
        })
        .filter((note): note is NoteCode => note != null)
        .slice(0, 8)
    : [];
  const compareIds = Array.isArray(value.compareIds)
    ? value.compareIds.filter((id): id is string => typeof id === 'string').slice(0, 24)
    : [];
  return {
    inputTokens: text('inputTokens', 18),
    cachedTokens: text('cachedTokens', 18),
    outputTokens: text('outputTokens', 18),
    cacheWrite5m: text('cacheWrite5m', 18),
    cacheWrite1h: text('cacheWrite1h', 18),
    origins: asOrigins(value.origins),
    promptText: text('promptText', 20_000),
    completionText: text('completionText', 20_000),
    jsonText: text('jsonText', 100_000),
    note: text('note', 80),
    tabDate: typeof value.tabDate === 'string' && isIsoDate(value.tabDate) ? value.tabDate : '',
    primaryId: text('primaryId', 80),
    compareIds,
    sample: value.sample === true,
    reasoningTokens: typeof reasoning === 'number' && Number.isSafeInteger(reasoning) && reasoning >= 0 ? reasoning : null,
    extraNotes: notes,
  };
}

function asCustom(value: unknown): ModelSpec | null {
  if (!isRecord(value) || typeof value.name !== 'string') return null;
  const name = value.name.trim().slice(0, 60);
  if (!name) return null;
  const rates = asOverride(value);
  if (!rates) return null;
  let id = typeof value.id === 'string' ? value.id.trim().slice(0, 80) : '';
  if (!id.startsWith('custom-')) id = `custom-${id || 'row'}`;
  if (PRICEBOOK.some((model) => model.id === id)) return null;
  const asOf = typeof value.asOf === 'string' && isIsoDate(value.asOf) ? value.asOf : '2026-11-28';
  return blankCustomModel(name, rates, id, asOf);
}

export function sanitizePersisted(data: unknown): Persisted {
  const empty: Persisted = { overrides: {}, custom: [], session: null };
  if (!isRecord(data)) return empty;
  const overrides: Record<string, PriceOverride> = {};
  if (isRecord(data.overrides)) {
    for (const [id, value] of Object.entries(data.overrides)) {
      if (!PRICEBOOK.some((model) => model.id === id)) continue;
      const override = asOverride(value);
      if (override) overrides[id] = override;
    }
  }
  const custom = Array.isArray(data.custom)
    ? data.custom.map(asCustom).filter((model): model is ModelSpec => model != null).slice(0, 40)
    : [];
  const seen = new Set<string>();
  const unique = custom.filter((model) => {
    if (seen.has(model.id)) return false;
    seen.add(model.id);
    return true;
  });
  return {
    overrides,
    custom: unique,
    session: asSession(data.session),
  };
}

export function loadPersisted(): Persisted | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return sanitizePersisted(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function savePersisted(data: Persisted): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Private mode and full disks still leave the check usable for this visit.
  }
}
