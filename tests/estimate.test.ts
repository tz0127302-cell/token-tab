import { describe, expect, it } from 'vitest';
import { en } from '../src/i18n/en';
import { estimateTokensFromText } from '../src/estimate';
import { parseTokenField } from '../src/tokens';

describe('token heuristic', () => {
  it('counts code points divided by 4, rounded up', () => {
    expect(estimateTokensFromText('')).toBe(0);
    expect(estimateTokensFromText('abc')).toBe(1);
    expect(estimateTokensFromText('abcd')).toBe(1);
    expect(estimateTokensFromText('abcde')).toBe(2);
    expect(estimateTokensFromText('你好')).toBe(1);
    expect(estimateTokensFromText('a b')).toBe(1);
    expect(estimateTokensFromText('🙂🙂')).toBe(1);
  });

  it('never describes itself as a billing count', () => {
    expect(en.receipt.heuristicDetail.toLowerCase()).toContain('not a billing count');
    expect(en.receipt.heuristicDetail.toLowerCase()).toContain('tokenizer');
    expect(en.receipt.heuristicDetail.toLowerCase()).not.toContain('official invoice');
  });
});

describe('token fields', () => {
  it('accepts blank as zero and rejects junk', () => {
    expect(parseTokenField('')).toEqual({ ok: true, value: 0 });
    expect(parseTokenField(' 12 ')).toEqual({ ok: true, value: 12 });
    expect(parseTokenField('1.2').ok).toBe(false);
    expect(parseTokenField('-3').ok).toBe(false);
    expect(parseTokenField('1e2').ok).toBe(false);
  });
});
