import { describe, expect, it } from 'vitest';
import { UsageParseError, parseUsageJson } from '../src/parseUsage';
import { EXAMPLES } from '../src/sample';

describe('usage JSON', () => {
  it('splits OpenAI chat usage into cache miss and cache hit', () => {
    const parsed = parseUsageJson(`{
      "model": "gpt-6.2-sol-2026-11-01",
      "usage": {
        "prompt_tokens": 197000,
        "completion_tokens": 1470,
        "total_tokens": 198470,
        "prompt_tokens_details": { "cached_tokens": 185000 },
        "completion_tokens_details": { "reasoning_tokens": 220 }
      }
    }`);
    expect(parsed.family).toBe('openai');
    expect(parsed.counts).toEqual({
      input: 12_000,
      cached: 185_000,
      output: 1_470,
      cacheWrite5m: 0,
      cacheWrite1h: 0,
    });
    expect(parsed.modelHint).toBe('gpt-6.2-sol-2026-11-01');
    expect(parsed.reasoningTokens).toBe(220);
    expect(parsed.notes.join(' ')).toMatch(/not added again/i);
  });

  it('reads OpenAI Responses usage and a code fence', () => {
    const parsed = parseUsageJson('```json\n{"usage":{"input_tokens":1500,"output_tokens":400,"input_tokens_details":{"cached_tokens":"1000"},"output_tokens_details":{"reasoning_tokens":120}}}\n```');
    expect(parsed.family).toBe('openai');
    expect(parsed.counts.input).toBe(500);
    expect(parsed.counts.cached).toBe(1000);
    expect(parsed.counts.output).toBe(400);
    expect(parsed.reasoningTokens).toBe(120);
  });

  it('reads Anthropic cache reads and the 5-minute / 1-hour split', () => {
    const parsed = parseUsageJson(EXAMPLES.anthropic);
    expect(parsed.family).toBe('anthropic');
    expect(parsed.modelHint).toBe('claude-sonnet-5-5');
    expect(parsed.counts).toEqual({
      input: 800,
      cached: 4_000,
      output: 300,
      cacheWrite5m: 200,
      cacheWrite1h: 50,
    });
  });

  it('prices a lone cache_creation_input_tokens figure as a 5-minute write', () => {
    const parsed = parseUsageJson(JSON.stringify({
      usage: { input_tokens: 10, output_tokens: 4, cache_creation_input_tokens: 7, cache_read_input_tokens: 3 },
    }));
    expect(parsed.family).toBe('anthropic');
    expect(parsed.counts.cacheWrite5m).toBe(7);
    expect(parsed.counts.cached).toBe(3);
    expect(parsed.notes.join(' ')).toMatch(/5-minute/);
  });

  it('does not subtract generic cached tokens from input', () => {
    const parsed = parseUsageJson(EXAMPLES.generic);
    expect(parsed.family).toBe('generic');
    expect(parsed.counts.input).toBe(2000);
    expect(parsed.counts.cached).toBe(100);
    expect(parsed.counts.output).toBe(600);
    expect(parsed.notes.join(' ')).toMatch(/not subtracted/i);
  });

  it('reads the shipped OpenAI example', () => {
    const parsed = parseUsageJson(EXAMPLES.openai);
    expect(parsed.family).toBe('openai');
    expect(parsed.counts).toMatchObject({ input: 500, cached: 1000, output: 400 });
    expect(parsed.modelHint).toBe('gpt-6.2-sol');
  });

  it('prefers the split when Anthropic totals disagree', () => {
    const parsed = parseUsageJson(JSON.stringify({
      usage: {
        input_tokens: 1,
        output_tokens: 1,
        cache_creation_input_tokens: 9,
        cache_creation: { ephemeral_5m_input_tokens: 4, ephemeral_1h_input_tokens: 1 },
      },
    }));
    expect(parsed.counts.cacheWrite5m).toBe(4);
    expect(parsed.counts.cacheWrite1h).toBe(1);
    expect(parsed.notes.join(' ')).toMatch(/disagreed/);
  });

  it('rejects a cached subset larger than the OpenAI prompt', () => {
    expect(() =>
      parseUsageJson('{"usage":{"prompt_tokens":10,"completion_tokens":1,"prompt_tokens_details":{"cached_tokens":11}}}'),
    ).toThrow(UsageParseError);
  });

  it('rejects totals that are not a usage object, bad JSON, and fractional tokens', () => {
    expect(() => parseUsageJson('{"total_tokens":10}')).toThrow(/No usage object/);
    expect(() => parseUsageJson('not json')).toThrow(/not valid JSON/);
    expect(() => parseUsageJson('')).toThrow(UsageParseError);
    expect(() => parseUsageJson('{"input_tokens":1.5,"output_tokens":2}')).toThrow(/whole number/);
    expect(() => parseUsageJson('{"usage":{}}')).toThrow(/No usage object/);
  });

  it('finds a nested usage object and ignores a details-only object', () => {
    const parsed = parseUsageJson(JSON.stringify({
      id: 'resp_1',
      model: 'gpt-5',
      output: [{ content: [{ text: 'hi' }] }],
      usage: { input_tokens: 20, output_tokens: 5, input_tokens_details: { cached_tokens: 4 } },
    }));
    expect(parsed.counts).toMatchObject({ input: 16, cached: 4, output: 5 });
    expect(parsed.modelHint).toBe('gpt-5');
  });
});
