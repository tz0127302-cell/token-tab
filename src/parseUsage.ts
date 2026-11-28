import type { NoteCode } from './notes';
import type { TokenCounts } from './tokens';

export type UsageErrorCode = 'empty' | 'invalid' | 'noUsage' | 'notInteger' | 'cachedExceeds';

export class UsageParseError extends Error {
  readonly code: UsageErrorCode;
  readonly field?: string;

  constructor(code: UsageErrorCode, message: string, field?: string) {
    super(message);
    this.name = 'UsageParseError';
    this.code = code;
    this.field = field;
  }
}

export type UsageFamily = 'openai' | 'anthropic' | 'generic';

export interface ParsedUsage {
  counts: TokenCounts;
  family: UsageFamily;
  modelHint: string | null;
  reasoningTokens: number | null;
  notes: NoteCode[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function tokenAt(record: Record<string, unknown>, key: string): number {
  if (!(key in record) || record[key] == null) return 0;
  const value = record[key];
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && Number.isSafeInteger(value)) {
    return value;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (Number.isSafeInteger(parsed)) return parsed;
  }
  throw new UsageParseError('notInteger', `${key} must be a non-negative whole number.`, key);
}

function isUsage(record: Record<string, unknown>): boolean {
  return (
    'prompt_tokens' in record ||
    'completion_tokens' in record ||
    'input_tokens' in record ||
    'output_tokens' in record ||
    'cache_read_input_tokens' in record ||
    'cache_creation_input_tokens' in record ||
    'cache_creation' in record ||
    'cached_input_tokens' in record ||
    'cache_read_tokens' in record
  );
}

function readWrites(record: Record<string, unknown>, notes: NoteCode[]): { cacheWrite5m: number; cacheWrite1h: number } {
  let fromObject = false;
  let write5m = 0;
  let write1h = 0;
  if (isRecord(record.cache_creation)) {
    const creation = record.cache_creation;
    if ('ephemeral_5m_input_tokens' in creation || 'ephemeral_1h_input_tokens' in creation) {
      fromObject = true;
      write5m = tokenAt(creation, 'ephemeral_5m_input_tokens');
      write1h = tokenAt(creation, 'ephemeral_1h_input_tokens');
    }
  }
  const hasAggregate = 'cache_creation_input_tokens' in record && record.cache_creation_input_tokens != null;
  const aggregate = hasAggregate ? tokenAt(record, 'cache_creation_input_tokens') : null;
  if (fromObject) {
    if (aggregate != null && aggregate !== write5m + write1h) {
      notes.push({ id: 'cache-disagree' });
    }
    return { cacheWrite5m: write5m, cacheWrite1h: write1h };
  }
  if (aggregate != null && aggregate > 0) {
    notes.push({ id: 'cache-5m' });
  }
  return { cacheWrite5m: aggregate ?? 0, cacheWrite1h: 0 };
}

function reasoningFrom(record: Record<string, unknown>, key: string): number | null {
  if (!isRecord(record[key])) return null;
  const details = record[key];
  if (!('reasoning_tokens' in details) || details.reasoning_tokens == null) return null;
  return tokenAt(details, 'reasoning_tokens');
}

function parseOpenAI(record: Record<string, unknown>, totalKey: 'prompt_tokens' | 'input_tokens', outputKey: 'completion_tokens' | 'output_tokens', detailKey: string, reasoningKey: string, modelHint: string | null): ParsedUsage {
  const total = tokenAt(record, totalKey);
  const output = tokenAt(record, outputKey);
  const details = isRecord(record[detailKey]) ? record[detailKey] : null;
  const cached = details ? tokenAt(details, 'cached_tokens') : 0;
  if (cached > total) {
    throw new UsageParseError('cachedExceeds', 'Cached tokens are larger than the input total, so the cache miss would be negative.');
  }
  const reasoning = reasoningFrom(record, reasoningKey);
  const notes: NoteCode[] = [];
  return {
    family: 'openai',
    modelHint,
    reasoningTokens: reasoning,
    notes,
    counts: {
      input: total - cached,
      cached,
      output,
      cacheWrite5m: 0,
      cacheWrite1h: 0,
    },
  };
}

function parseAnthropic(record: Record<string, unknown>, modelHint: string | null): ParsedUsage {
  const notes: NoteCode[] = [];
  const writes = readWrites(record, notes);
  return {
    family: 'anthropic',
    modelHint,
    reasoningTokens: null,
    notes,
    counts: {
      input: tokenAt(record, 'input_tokens'),
      cached: tokenAt(record, 'cache_read_input_tokens'),
      output: tokenAt(record, 'output_tokens'),
      cacheWrite5m: writes.cacheWrite5m,
      cacheWrite1h: writes.cacheWrite1h,
    },
  };
}

function parseGeneric(record: Record<string, unknown>, modelHint: string | null): ParsedUsage {
  let cached = 0;
  if ('cached_tokens' in record && record.cached_tokens != null) cached = tokenAt(record, 'cached_tokens');
  else if ('cached_input_tokens' in record && record.cached_input_tokens != null) cached = tokenAt(record, 'cached_input_tokens');
  else if ('cache_read_tokens' in record && record.cache_read_tokens != null) cached = tokenAt(record, 'cache_read_tokens');
  return {
    family: 'generic',
    modelHint,
    reasoningTokens: null,
    notes: cached > 0 ? [{ id: 'generic-cache' }] : [],
    counts: {
      input: tokenAt(record, 'input_tokens'),
      output: tokenAt(record, 'output_tokens'),
      cached,
      cacheWrite5m: 0,
      cacheWrite1h: 0,
    },
  };
}

function classify(record: Record<string, unknown>, modelHint: string | null): ParsedUsage | null {
  const anthropic =
    'cache_read_input_tokens' in record ||
    'cache_creation_input_tokens' in record ||
    'cache_creation' in record;
  if (anthropic) return parseAnthropic(record, modelHint);
  if ('prompt_tokens' in record || 'completion_tokens' in record || 'prompt_tokens_details' in record) {
    return parseOpenAI(record, 'prompt_tokens', 'completion_tokens', 'prompt_tokens_details', 'completion_tokens_details', modelHint);
  }
  if ('input_tokens_details' in record || 'output_tokens_details' in record) {
    return parseOpenAI(record, 'input_tokens', 'output_tokens', 'input_tokens_details', 'output_tokens_details', modelHint);
  }
  if (
    'input_tokens' in record ||
    'output_tokens' in record ||
    'cached_input_tokens' in record ||
    'cache_read_tokens' in record
  ) {
    return parseGeneric(record, modelHint);
  }
  return null;
}

function familyScore(family: UsageFamily): number {
  if (family === 'anthropic') return 3;
  if (family === 'openai') return 2;
  return 1;
}

interface Hit {
  score: number;
  depth: number;
  parsed: ParsedUsage;
}

function walk(node: unknown, inheritedModel: string | null, depth: number, hits: Hit[]): void {
  if (depth > 8 || node == null) return;
  if (Array.isArray(node)) {
    for (const item of node) walk(item, inheritedModel, depth + 1, hits);
    return;
  }
  if (!isRecord(node)) return;
  const model = typeof node.model === 'string' && node.model.trim() ? node.model.trim() : inheritedModel;
  if (isUsage(node)) {
    const parsed = classify(node, model);
    if (parsed) hits.push({ score: familyScore(parsed.family), depth, parsed });
  }
  for (const value of Object.values(node)) {
    if (value && typeof value === 'object') walk(value, model, depth + 1, hits);
  }
}

function unwrapFence(text: string): string {
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(text);
  return fenced ? fenced[1].trim() : text;
}

export function parseUsageJson(raw: string): ParsedUsage {
  const text = unwrapFence(raw.replace(/^\uFEFF/, '').trim());
  if (!text) throw new UsageParseError('empty', 'Paste a usage JSON object first.');
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new UsageParseError('invalid', 'That text is not valid JSON.');
  }
  const hits: Hit[] = [];
  walk(data, null, 0, hits);
  if (hits.length === 0) {
    throw new UsageParseError(
      'noUsage',
      'No usage object found. Expected an OpenAI usage object, an Anthropic usage object, or {input_tokens, output_tokens}.',
    );
  }
  hits.sort((a, b) => b.score - a.score || b.depth - a.depth);
  const best = hits[0];
  if (!best) throw new UsageParseError('noUsage', 'No usage object found.');
  return best.parsed;
}
