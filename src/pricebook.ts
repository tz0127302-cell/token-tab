import { canonicalUsd, parseOptionalUsd, parseUsdToMicro } from './money';
import type { TokenCounts } from './tokens';

/**
 * Published list rates copied on 28 Nov 2026 from the public price cards linked
 * on each row. Standard / global tier only. A row may set verified: true only
 * when sourceUrl points at a public price card. Unverified numbers belong in
 * the in-browser custom book, not here.
 */
export const AS_OF = '2026-11-28';

export const SOURCES = {
  openai: {
    sourceLabel: 'OpenAI API pricing',
    sourceUrl: 'https://developers.openai.com/api/docs/pricing',
  },
  anthropic: {
    sourceLabel: 'Anthropic Claude API pricing',
    sourceUrl: 'https://platform.claude.com/docs/en/about-claude/pricing',
  },
  google: {
    sourceLabel: 'Gemini API pricing',
    sourceUrl: 'https://aistudio.google.com/docs/pricing',
  },
  deepseek: {
    sourceLabel: 'DeepSeek API pricing',
    sourceUrl: 'https://api-docs.deepseek.com/quick_start/pricing/',
  },
} as const;

export type Provider = 'OpenAI' | 'Anthropic' | 'Google' | 'DeepSeek' | 'Custom';

export interface PriceWindow {
  /** Inclusive ISO date. */
  start?: string;
  /** Inclusive ISO date. */
  end?: string;
}

export interface ModelSpec {
  id: string;
  /** Official model id used when a pasted usage object names a model. Empty if this row should not auto-select. */
  apiId: string;
  aliases?: string[];
  provider: Provider;
  name: string;
  /** USD per 1M tokens, decimal string. */
  input: string;
  cached: string | null;
  output: string;
  cacheWrite5m: string | null;
  cacheWrite1h: string | null;
  tier: string;
  note: string;
  sourceLabel: string;
  sourceUrl: string;
  asOf: string;
  verified: boolean;
  window?: PriceWindow;
}

export interface Rates {
  input: bigint;
  cached: bigint | null;
  output: bigint;
  cacheWrite5m: bigint | null;
  cacheWrite1h: bigint | null;
}

export interface PriceOverride {
  input: string;
  cached: string | null;
  output: string;
  cacheWrite5m: string | null;
  cacheWrite1h: string | null;
}

const openaiNote =
  'Standard tier, short context (272K input tokens or fewer) where OpenAI publishes a split. The cached figure is the cached-input read. Long context, 30-minute and 12-hour cache writes, batch, fast, ultrafast, and regional processing are separate published rates and are not applied.';

const openaiFlatNote =
  'Standard text-token rate from the OpenAI price card. Batch, fast, and fine-tuning rates are not applied.';

function openai(partial: Omit<ModelSpec, 'provider' | 'sourceLabel' | 'sourceUrl' | 'asOf' | 'verified' | 'cacheWrite5m' | 'cacheWrite1h'> & {
  cacheWrite5m?: string | null;
  cacheWrite1h?: string | null;
}): ModelSpec {
  return {
    provider: 'OpenAI',
    cacheWrite5m: null,
    cacheWrite1h: null,
    ...SOURCES.openai,
    asOf: AS_OF,
    verified: true,
    ...partial,
  };
}

function anthropic(partial: Omit<ModelSpec, 'provider' | 'sourceLabel' | 'sourceUrl' | 'asOf' | 'verified'>): ModelSpec {
  return {
    provider: 'Anthropic',
    ...SOURCES.anthropic,
    asOf: AS_OF,
    verified: true,
    ...partial,
  };
}

function google(partial: Omit<ModelSpec, 'provider' | 'sourceLabel' | 'sourceUrl' | 'asOf' | 'verified' | 'cacheWrite5m' | 'cacheWrite1h'>): ModelSpec {
  return {
    provider: 'Google',
    cacheWrite5m: null,
    cacheWrite1h: null,
    ...SOURCES.google,
    asOf: AS_OF,
    verified: true,
    ...partial,
  };
}

function deepseek(partial: Omit<ModelSpec, 'provider' | 'sourceLabel' | 'sourceUrl' | 'asOf' | 'verified' | 'cacheWrite5m' | 'cacheWrite1h'>): ModelSpec {
  return {
    provider: 'DeepSeek',
    cacheWrite5m: null,
    cacheWrite1h: null,
    ...SOURCES.deepseek,
    asOf: AS_OF,
    verified: true,
    ...partial,
  };
}

const deepseekHours =
  'USD list price. Off-peak is half of peak. Peak hours are 01:00–04:00 and 06:00–10:00 UTC, Monday through Friday, excluding Chinese public holidays; other hours, including weekends, are off-peak. The CNY price card is separate. Cache-hit and cache-miss are the two input rates; there is no extra write fee on this card.';

export const PRICEBOOK: readonly ModelSpec[] = [
  openai({
    id: 'openai-gpt-6.2-astra',
    apiId: 'gpt-6.2-astra',
    name: 'GPT-6.2 Astra',
    input: '8',
    cached: '0.40',
    output: '40',
    tier: 'Standard, short context',
    note: openaiNote,
  }),
  openai({
    id: 'openai-gpt-6.2-sol',
    apiId: 'gpt-6.2-sol',
    name: 'GPT-6.2 Sol',
    input: '2',
    cached: '0.10',
    output: '10',
    tier: 'Standard, short context',
    note: openaiNote,
  }),
  openai({
    id: 'openai-gpt-5',
    apiId: 'gpt-5',
    name: 'GPT-5',
    input: '1.25',
    cached: '0.125',
    output: '10',
    tier: 'Standard',
    note: `${openaiFlatNote} The GPT-5 model page marks the model deprecated and points to GPT-6.2 Astra; the price card still lists this rate.`,
  }),
  openai({
    id: 'openai-gpt-5-mini',
    apiId: 'gpt-5-mini',
    name: 'GPT-5 mini',
    input: '0.25',
    cached: '0.025',
    output: '2',
    tier: 'Standard',
    note: openaiFlatNote,
  }),
  openai({
    id: 'openai-gpt-4.1',
    apiId: 'gpt-4.1',
    name: 'GPT-4.1',
    input: '2',
    cached: '0.50',
    output: '8',
    tier: 'Standard',
    note: `${openaiFlatNote} The model page marks GPT-4.1 deprecated; the price card still lists this rate.`,
  }),
  openai({
    id: 'openai-gpt-4o-mini',
    apiId: 'gpt-4o-mini',
    name: 'GPT-4o mini',
    input: '0.15',
    cached: '0.075',
    output: '0.60',
    tier: 'Standard',
    note: openaiFlatNote,
  }),
  anthropic({
    id: 'anthropic-claude-fable-5-2',
    apiId: 'claude-fable-5-2',
    name: 'Claude Fable 5.2',
    input: '8',
    cached: '0.20',
    output: '40',
    cacheWrite5m: '10',
    cacheWrite1h: '16',
    tier: 'Global standard',
    note: 'Global list price. Cache hits are 0.025× base input. Fast mode, batch, and US-only inference (1.1×) are not applied.',
  }),
  anthropic({
    id: 'anthropic-claude-opus-5-5',
    apiId: 'claude-opus-5-5',
    name: 'Claude Opus 5.5',
    input: '4',
    cached: '0.20',
    output: '20',
    cacheWrite5m: '5',
    cacheWrite1h: '8',
    tier: 'Global standard',
    note: 'Global list price. Cache hits are 0.05× base input. Fast mode, batch, and US-only inference are not applied.',
  }),
  anthropic({
    id: 'anthropic-claude-sonnet-5-5',
    apiId: 'claude-sonnet-5-5',
    name: 'Claude Sonnet 5.5',
    input: '2',
    cached: '0.10',
    output: '10',
    cacheWrite5m: '2.50',
    cacheWrite1h: '4',
    tier: 'Global standard',
    note: 'Global list price. Cache hits are 0.05× base input. Batch and US-only inference are not applied.',
  }),
  anthropic({
    id: 'anthropic-claude-haiku-5-5',
    apiId: 'claude-haiku-5-5',
    name: 'Claude Haiku 5.5',
    input: '0.10',
    cached: '0.01',
    output: '0.50',
    cacheWrite5m: '0.125',
    cacheWrite1h: '0.20',
    tier: 'Global, prompt up to 100K',
    note: 'Global list price when the prompt is 100,000 tokens or fewer. Prompt length includes cache reads and cache writes. Batch and US-only inference are not applied.',
  }),
  anthropic({
    id: 'anthropic-claude-haiku-5-5-long',
    apiId: '',
    name: 'Claude Haiku 5.5, over 100K',
    input: '0.50',
    cached: '0.05',
    output: '2.50',
    cacheWrite5m: '0.625',
    cacheWrite1h: '1',
    tier: 'Global, prompt over 100K',
    note: 'Global list price when the prompt is over 100,000 tokens, counting cache reads and cache writes. Chosen automatically when pasted JSON names Haiku 5.5 and the counts cross that line.',
  }),
  anthropic({
    id: 'anthropic-claude-haiku-4-5',
    apiId: 'claude-haiku-4-5',
    name: 'Claude Haiku 4.5',
    input: '1',
    cached: '0.10',
    output: '5',
    cacheWrite5m: '1.25',
    cacheWrite1h: '2',
    tier: 'Global standard',
    note: 'Global list price. Cache hits are 0.1× base input. Batch pricing is not applied.',
  }),
  google({
    id: 'google-gemini-4-carbon-intro',
    apiId: 'gemini-4-carbon',
    name: 'Gemini 4 Carbon, intro',
    input: '2',
    cached: '0.10',
    output: '10',
    tier: 'Paid tier, through 30 Nov 2026',
    window: { end: '2026-11-30' },
    note: 'Introductory paid-tier price through 30 November 2026. Cached figure is implicit context-cache reads. Per-hour cache storage and grounding are not on this check. The same card lists $4 input, $20 output, and $0.20 cached from 1 December 2026.',
  }),
  google({
    id: 'google-gemini-4-carbon-2026-12-01',
    apiId: 'gemini-4-carbon',
    name: 'Gemini 4 Carbon, from 1 Dec',
    input: '4',
    cached: '0.20',
    output: '20',
    tier: 'Paid tier, from 1 Dec 2026',
    window: { start: '2026-12-01' },
    note: 'Paid-tier price starting 1 December 2026, printed on the same Gemini card as the introductory rate. Implicit cache reads only; per-hour storage and grounding are not on this check.',
  }),
  google({
    id: 'google-gemini-4-argon-intro',
    apiId: 'gemini-4-argon',
    name: 'Gemini 4 Argon, intro',
    input: '2',
    cached: '0.10',
    output: '10',
    tier: 'Paid tier, through 30 Nov 2026',
    window: { end: '2026-11-30' },
    note: 'Introductory paid-tier price through 30 November 2026, same token rates as Gemini 4 Carbon on the Gemini card. Implicit cache reads only.',
  }),
  google({
    id: 'google-gemini-4-argon-2026-12-01',
    apiId: 'gemini-4-argon',
    name: 'Gemini 4 Argon, from 1 Dec',
    input: '4',
    cached: '0.20',
    output: '20',
    tier: 'Paid tier, from 1 Dec 2026',
    window: { start: '2026-12-01' },
    note: 'Paid-tier price starting 1 December 2026. Implicit cache reads only; per-hour storage and grounding are not on this check.',
  }),
  google({
    id: 'google-gemini-4-neon',
    apiId: 'gemini-4-neon',
    name: 'Gemini 4 Neon',
    input: '3',
    cached: '0.15',
    output: '15',
    tier: 'Paid tier',
    note: 'Paid-tier text rate. Cached figure is implicit context-cache reads. Thinking tokens are billed as output. Per-hour cache storage and grounding are not on this check.',
  }),
  google({
    id: 'google-gemini-4-hydrogen',
    apiId: 'gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen',
    input: '1.50',
    cached: '0.075',
    output: '7.50',
    tier: 'Paid tier',
    note: 'Paid-tier text rate. Cached figure is implicit context-cache reads. Thinking tokens are billed as output. Per-hour cache storage and grounding are not on this check.',
  }),
  google({
    id: 'google-gemini-3.8-flash-intro',
    apiId: 'gemini-3.8-flash',
    name: 'Gemini 3.8 Flash, intro',
    input: '0.75',
    cached: '0.075',
    output: '3.75',
    tier: 'Paid tier, through 31 Dec 2026',
    window: { end: '2026-12-31' },
    note: 'Introductory paid-tier price through 31 December 2026. The same card lists $1.50 input, $7.50 output, and $0.15 cached from 1 January 2027. Per-hour cache storage is not on this check.',
  }),
  google({
    id: 'google-gemini-3.5-flash-lite',
    apiId: 'gemini-3.5-flash-lite',
    name: 'Gemini 3.5 Flash-Lite',
    input: '0.30',
    cached: '0.03',
    output: '2.50',
    tier: 'Paid tier',
    note: 'Paid-tier text, image, video, and audio token rate. Per-hour cache storage and grounding are not on this check.',
  }),
  deepseek({
    id: 'deepseek-flash-offpeak',
    apiId: 'deepseek-flash',
    aliases: ['deepseek-v4-flash', 'deepseek-v4-flash-vision-exp'],
    name: 'DeepSeek Flash, off-peak',
    input: '0.15',
    cached: '0.003',
    output: '0.60',
    tier: 'USD, off-peak',
    note: `${deepseekHours} Model id deepseek-flash (DeepSeek-V4.1-Flash-1017). Legacy ids deepseek-v4-flash and deepseek-v4-flash-vision-exp are documented as routing here.`,
  }),
  deepseek({
    id: 'deepseek-flash-peak',
    apiId: '',
    name: 'DeepSeek Flash, peak',
    input: '0.30',
    cached: '0.006',
    output: '1.20',
    tier: 'USD, peak',
    note: `${deepseekHours} Pasted JSON that says deepseek-flash selects the off-peak row; switch to this row when the call fell in peak hours.`,
  }),
  deepseek({
    id: 'deepseek-v4-pro-offpeak',
    apiId: 'deepseek-v4-pro',
    name: 'DeepSeek V4 Pro, off-peak',
    input: '0.66',
    cached: '0.022',
    output: '1.98',
    tier: 'USD, off-peak',
    note: `${deepseekHours} Model id deepseek-v4-pro (DeepSeek-V4-Pro-0813), still listed with its own rates on the pricing page as of 28 Nov 2026. A September 2026 notice said this id would route to Flash until V4.1-Pro; if the invoice follows that routing, use the Flash row.`,
  }),
  deepseek({
    id: 'deepseek-v4-pro-peak',
    apiId: '',
    name: 'DeepSeek V4 Pro, peak',
    input: '1.32',
    cached: '0.044',
    output: '3.96',
    tier: 'USD, peak',
    note: `${deepseekHours} Peak row for the V4 Pro rates still printed on the pricing page. Pasted JSON selects the off-peak row.`,
  }),
];

export function ratesOf(spec: ModelSpec): Rates {
  return {
    input: parseUsdToMicro(spec.input),
    cached: spec.cached == null ? null : parseUsdToMicro(spec.cached),
    output: parseUsdToMicro(spec.output),
    cacheWrite5m: spec.cacheWrite5m == null ? null : parseUsdToMicro(spec.cacheWrite5m),
    cacheWrite1h: spec.cacheWrite1h == null ? null : parseUsdToMicro(spec.cacheWrite1h),
  };
}

function rateEqual(a: string | null, b: string | null): boolean {
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;
  return parseUsdToMicro(a) === parseUsdToMicro(b);
}

export function sameRates(a: ModelSpec, b: Pick<ModelSpec, 'input' | 'cached' | 'output' | 'cacheWrite5m' | 'cacheWrite1h'>): boolean {
  return (
    rateEqual(a.input, b.input) &&
    rateEqual(a.cached, b.cached) &&
    rateEqual(a.output, b.output) &&
    rateEqual(a.cacheWrite5m, b.cacheWrite5m) &&
    rateEqual(a.cacheWrite1h, b.cacheWrite1h)
  );
}

export function applyOverride(spec: ModelSpec, override: PriceOverride | undefined): { spec: ModelSpec; edited: boolean } {
  if (!override) return { spec, edited: false };
  const next: ModelSpec = {
    ...spec,
    input: override.input,
    cached: override.cached,
    output: override.output,
    cacheWrite5m: override.cacheWrite5m,
    cacheWrite1h: override.cacheWrite1h,
  };
  return { spec: next, edited: !sameRates(spec, next) };
}

export function overrideFromSpec(spec: ModelSpec): PriceOverride {
  return {
    input: canonicalUsd(parseUsdToMicro(spec.input)),
    cached: spec.cached == null ? null : canonicalUsd(parseUsdToMicro(spec.cached)),
    output: canonicalUsd(parseUsdToMicro(spec.output)),
    cacheWrite5m: spec.cacheWrite5m == null ? null : canonicalUsd(parseUsdToMicro(spec.cacheWrite5m)),
    cacheWrite1h: spec.cacheWrite1h == null ? null : canonicalUsd(parseUsdToMicro(spec.cacheWrite1h)),
  };
}

export function rateMark(verified: boolean, edited: boolean): '' | 'EDITED' | 'UNVERIFIED' {
  if (!verified) return 'UNVERIFIED';
  if (edited) return 'EDITED';
  return '';
}

export function windowFits(model: ModelSpec, iso: string): boolean {
  if (!model.window) return true;
  if (model.window.start && iso < model.window.start) return false;
  if (model.window.end && iso > model.window.end) return false;
  return true;
}

function hintMatches(hint: string, apiId: string): boolean {
  if (!apiId) return false;
  const hay = hint.trim().toLowerCase();
  const id = apiId.toLowerCase();
  if (hay === id) return true;
  if (!hay.startsWith(id)) return false;
  const rest = hay.slice(id.length);
  // Snapshot suffixes look like -2025-08-07 or -20260928, not like -mini.
  return /^-\d/.test(rest);
}

export function resolveModelHint(
  hint: string,
  counts: TokenCounts,
  models: readonly ModelSpec[],
  isoDate: string,
): { id: string; note: string } | null {
  const matches = models.filter(
    (model) => hintMatches(hint, model.apiId) || (model.aliases ?? []).some((alias) => hintMatches(hint, alias)),
  );
  if (matches.length === 0) return null;

  const fitting = matches.filter((model) => windowFits(model, isoDate));
  const pool = fitting.length > 0 ? fitting : matches;
  const chosen = pool.slice().sort((a, b) => b.apiId.length - a.apiId.length)[0];
  if (!chosen) return null;

  let id = chosen.id;
  let note = `Check set to ${chosen.name} from the JSON model field.`;

  if (id === 'anthropic-claude-haiku-5-5') {
    const prompt = counts.input + counts.cached + counts.cacheWrite5m + counts.cacheWrite1h;
    if (prompt > 100_000) {
      const long = models.find((model) => model.id === 'anthropic-claude-haiku-5-5-long');
      if (long) {
        id = long.id;
        note =
          'Prompt length including cache reads and writes is over 100K tokens, so the check uses Claude Haiku 5.5 over-100K rates.';
      }
    }
  }

  if (id === 'deepseek-flash-offpeak' || id === 'deepseek-v4-pro-offpeak') {
    note += ' Peak versus off-peak depends on the request clock; this matched the off-peak row.';
  }

  return { id, note };
}

export function findModel(models: readonly ModelSpec[], id: string): ModelSpec | undefined {
  return models.find((model) => model.id === id);
}

/** Used when a custom row is rehydrated from localStorage. Published rows are never created here. */
export function blankCustomModel(name: string, rates: PriceOverride, id: string, asOf: string): ModelSpec {
  return {
    id,
    apiId: '',
    provider: 'Custom',
    name,
    input: rates.input,
    cached: rates.cached,
    output: rates.output,
    cacheWrite5m: rates.cacheWrite5m,
    cacheWrite1h: rates.cacheWrite1h,
    tier: 'Typed on this device',
    note: 'Typed on this device. Not a published price.',
    sourceLabel: 'This browser',
    sourceUrl: '',
    asOf,
    verified: false,
  };
}

export function draftToOverride(draft: {
  input: string;
  cached: string;
  output: string;
  cacheWrite5m: string;
  cacheWrite1h: string;
}): PriceOverride {
  const input = parseUsdToMicro(draft.input);
  const output = parseUsdToMicro(draft.output);
  const cached = parseOptionalUsd(draft.cached);
  const cacheWrite5m = parseOptionalUsd(draft.cacheWrite5m);
  const cacheWrite1h = parseOptionalUsd(draft.cacheWrite1h);
  return {
    input: canonicalUsd(input),
    output: canonicalUsd(output),
    cached: cached == null ? null : canonicalUsd(cached),
    cacheWrite5m: cacheWrite5m == null ? null : canonicalUsd(cacheWrite5m),
    cacheWrite1h: cacheWrite1h == null ? null : canonicalUsd(cacheWrite1h),
  };
}
