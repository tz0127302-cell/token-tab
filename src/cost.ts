import { formatMicroUsd, lineCostMicro } from './money';
import type { Rates } from './pricebook';
import { formatTokens, type TokenCounts } from './tokens';

export interface PricedLine {
  key: 'input' | 'cached' | 'output' | 'cacheWrite5m' | 'cacheWrite1h';
  label: string;
  tokens: number;
  rateMicro: bigint | null;
  costMicro: bigint;
  /** Set when tokens are present but this row has no rate. The cost is excluded from the total. */
  excluded: boolean;
}

export interface PricedUsage {
  lines: PricedLine[];
  totalMicro: bigint;
}

function detail(tokens: number, rateMicro: bigint | null, missing: string): string {
  if (rateMicro == null) {
    return tokens > 0 ? missing : `${formatTokens(tokens)} tok, no rate on this row`;
  }
  return `${formatTokens(tokens)} tok × ${formatMicroUsd(rateMicro)} / 1M`;
}

function pushLine(
  lines: PricedLine[],
  key: PricedLine['key'],
  label: string,
  tokens: number,
  rateMicro: bigint | null,
): void {
  const excluded = rateMicro == null && tokens > 0;
  lines.push({
    key,
    label,
    tokens,
    rateMicro,
    costMicro: rateMicro == null ? 0n : lineCostMicro(tokens, rateMicro),
    excluded,
  });
}

export function priceTokens(counts: TokenCounts, rates: Rates): PricedUsage {
  const lines: PricedLine[] = [];
  pushLine(lines, 'input', 'Input, cache miss', counts.input, rates.input);
  pushLine(lines, 'cached', 'Input, cache hit', counts.cached, rates.cached);
  pushLine(lines, 'output', 'Output', counts.output, rates.output);
  if (counts.cacheWrite5m > 0) {
    pushLine(lines, 'cacheWrite5m', 'Cache write, 5 min', counts.cacheWrite5m, rates.cacheWrite5m);
  }
  if (counts.cacheWrite1h > 0) {
    pushLine(lines, 'cacheWrite1h', 'Cache write, 1 hour', counts.cacheWrite1h, rates.cacheWrite1h);
  }
  const totalMicro = lines.reduce((sum, line) => (line.excluded ? sum : sum + line.costMicro), 0n);
  return { lines, totalMicro };
}

export function lineDetail(line: PricedLine): string {
  if (line.key === 'input') return detail(line.tokens, line.rateMicro, 'No input rate. Left off the total.');
  if (line.key === 'cached') return detail(line.tokens, line.rateMicro, 'No cache-hit rate. Left off the total.');
  if (line.key === 'output') return detail(line.tokens, line.rateMicro, 'No output rate. Left off the total.');
  if (line.key === 'cacheWrite5m') return detail(line.tokens, line.rateMicro, 'No 5-minute write rate. Left off the total.');
  return detail(line.tokens, line.rateMicro, 'No 1-hour write rate. Left off the total.');
}
