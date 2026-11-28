import { describe, expect, it } from 'vitest';
import { priceTokens } from '../src/cost';
import { parseUsdToMicro } from '../src/money';
import {
  AS_OF,
  PRICEBOOK,
  ratesOf,
  resolveModelHint,
  windowFits,
} from '../src/pricebook';
import { SAMPLE_COUNTS, SAMPLE_PRIMARY } from '../src/sample';

describe('price book', () => {
  it('cites a public source and a date on every published row', () => {
    const ids = new Set<string>();
    for (const model of PRICEBOOK) {
      expect(ids.has(model.id)).toBe(false);
      ids.add(model.id);
      expect(model.verified).toBe(true);
      expect(model.asOf).toBe(AS_OF);
      expect(model.sourceUrl.startsWith('https://')).toBe(true);
      expect(model.sourceLabel.length).toBeGreaterThan(0);
      expect(model.note.length).toBeGreaterThan(20);
      const rates = ratesOf(model);
      expect(rates.input).toBeGreaterThan(0n);
      expect(rates.output).toBeGreaterThan(0n);
      if (rates.cached != null) expect(rates.cached).toBeLessThan(rates.input);
    }
    expect(PRICEBOOK.length).toBeGreaterThan(15);
  });

  it('prices the reported DeepSeek turn on the off-peak Flash card', () => {
    const model = PRICEBOOK.find((row) => row.id === SAMPLE_PRIMARY);
    expect(model).toBeTruthy();
    if (!model) return;
    const priced = priceTokens(SAMPLE_COUNTS, ratesOf(model));
    expect(priced.totalMicro).toBe(3_237n);
    const sum = priced.lines.reduce((total, line) => total + line.costMicro, 0n);
    expect(sum).toBe(priced.totalMicro);
    expect(priced.lines.map((line) => line.costMicro)).toEqual([1_800n, 555n, 882n]);
  });

  it('keeps every model total equal to the sum of its lines', () => {
    for (const model of PRICEBOOK) {
      const priced = priceTokens(SAMPLE_COUNTS, ratesOf(model));
      const sum = priced.lines.reduce((total, line) => total + (line.excluded ? 0n : line.costMicro), 0n);
      expect(priced.totalMicro).toBe(sum);
    }
  });

  it('selects the Gemini window that contains the check date', () => {
    const early = resolveModelHint('gemini-4-carbon', SAMPLE_COUNTS, PRICEBOOK, '2026-11-28');
    const later = resolveModelHint('gemini-4-carbon', SAMPLE_COUNTS, PRICEBOOK, '2026-12-01');
    expect(early?.id).toBe('google-gemini-4-carbon-intro');
    expect(later?.id).toBe('google-gemini-4-carbon-2026-12-01');
    expect(parseUsdToMicro(PRICEBOOK.find((row) => row.id === early?.id)?.input ?? '')).toBe(2_000_000n);
    expect(parseUsdToMicro(PRICEBOOK.find((row) => row.id === later?.id)?.input ?? '')).toBe(4_000_000n);
  });

  it('does not confuse gpt-5 with gpt-5-mini, and upgrades long Haiku prompts', () => {
    expect(resolveModelHint('gpt-5-mini', SAMPLE_COUNTS, PRICEBOOK, AS_OF)?.id).toBe('openai-gpt-5-mini');
    expect(resolveModelHint('gpt-5-2025-08-07', SAMPLE_COUNTS, PRICEBOOK, AS_OF)?.id).toBe('openai-gpt-5');
    expect(resolveModelHint('deepseek-v4-flash', SAMPLE_COUNTS, PRICEBOOK, AS_OF)?.id).toBe('deepseek-flash-offpeak');
    const long = resolveModelHint(
      'claude-haiku-5-5',
      { input: 80_000, cached: 30_000, output: 10, cacheWrite5m: 1, cacheWrite1h: 0 },
      PRICEBOOK,
      AS_OF,
    );
    expect(long?.id).toBe('anthropic-claude-haiku-5-5-long');
    expect(long?.notes).toContainEqual({ id: 'haiku-long' });
  });

  it('treats an open window as fitting only inside its dates', () => {
    const intro = PRICEBOOK.find((row) => row.id === 'google-gemini-4-carbon-intro');
    expect(intro).toBeTruthy();
    if (!intro) return;
    expect(windowFits(intro, '2026-11-28')).toBe(true);
    expect(windowFits(intro, '2026-12-01')).toBe(false);
  });
});
