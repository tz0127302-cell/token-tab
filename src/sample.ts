import type { TokenCounts } from './tokens';

/** Token counts described in 27 Nov 2026 reports of DeepSeek's in-app usage slip. Not a live reading. */
export const SAMPLE_COUNTS: TokenCounts = {
  input: 12_000,
  cached: 185_000,
  output: 1_470,
  cacheWrite5m: 0,
  cacheWrite1h: 0,
};

export const SAMPLE_GUEST = 'Sample, 27 Nov reports';
export const SAMPLE_PRIMARY = 'deepseek-flash-offpeak';
export const SAMPLE_COMPARE = [
  'openai-gpt-6.2-sol',
  'anthropic-claude-sonnet-5-5',
  'google-gemini-4-hydrogen',
];

export const EXAMPLES = {
  openai: `{
  "model": "gpt-6.2-sol",
  "usage": {
    "prompt_tokens": 1500,
    "completion_tokens": 400,
    "prompt_tokens_details": { "cached_tokens": 1000 },
    "completion_tokens_details": { "reasoning_tokens": 120 }
  }
}`,
  anthropic: `{
  "model": "claude-sonnet-5-5",
  "usage": {
    "input_tokens": 800,
    "output_tokens": 300,
    "cache_read_input_tokens": 4000,
    "cache_creation": {
      "ephemeral_5m_input_tokens": 200,
      "ephemeral_1h_input_tokens": 50
    }
  }
}`,
  generic: `{
  "input_tokens": 2000,
  "output_tokens": 600,
  "cached_tokens": 100
}`,
} as const;
