export interface TokenCounts {
  input: number;
  cached: number;
  output: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
}

export type TokenOrigin = 'typed' | 'heuristic' | 'json';
export type TokenOrigins = Record<keyof TokenCounts, TokenOrigin>;

export function typedOrigins(): TokenOrigins {
  return {
    input: 'typed',
    cached: 'typed',
    output: 'typed',
    cacheWrite5m: 'typed',
    cacheWrite1h: 'typed',
  };
}

export function jsonOrigins(): TokenOrigins {
  return {
    input: 'json',
    cached: 'json',
    output: 'json',
    cacheWrite5m: 'json',
    cacheWrite1h: 'json',
  };
}

export function formatTokens(value: number): string {
  return new Intl.NumberFormat('en-US').format(value);
}

export function parseTokenField(raw: string): { ok: true; value: number } | { ok: false; error: string } {
  const text = raw.trim();
  if (text === '') return { ok: true, value: 0 };
  if (!/^\d+$/.test(text)) {
    return { ok: false, error: 'Use a whole number, 0 or greater.' };
  }
  const value = Number(text);
  if (!Number.isSafeInteger(value)) {
    return { ok: false, error: 'That count is too large to price exactly.' };
  }
  return { ok: true, value };
}
