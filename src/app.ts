import { formatLongDate, isIsoDate, todayIso } from './dates';
import { escapeXml } from './escape';
import { estimateTokensFromText } from './estimate';
import { receiptFontCss } from './fonts';
import { MoneyParseError, formatMicroUsd } from './money';
import { downloadBlob, svgToPngBlob } from './png';
import {
  PRICEBOOK,
  applyOverride,
  blankCustomModel,
  draftToOverride,
  rateMark,
  ratesOf,
  resolveModelHint,
  sameRates,
  type ModelSpec,
  type PriceOverride,
  type Provider,
} from './pricebook';
import { UsageParseError, parseUsageJson } from './parseUsage';
import { buildReceipt, renderErrorSvg, renderMarkdown, renderPlain, renderReceiptSvg, type BuiltModel, type Receipt } from './receipt';
import { EXAMPLES, SAMPLE_COMPARE, SAMPLE_COUNTS, SAMPLE_GUEST, SAMPLE_PRIMARY } from './sample';
import { loadPersisted, savePersisted, type Persisted, type SessionState } from './storage';
import { jsonOrigins, parseTokenField, typedOrigins, type TokenCounts, type TokenOrigins } from './tokens';

type Filter = 'All' | Provider;

interface Draft {
  input: string;
  cached: string;
  output: string;
  cacheWrite5m: string;
  cacheWrite1h: string;
}

interface State {
  inputTokens: string;
  cachedTokens: string;
  outputTokens: string;
  cacheWrite5m: string;
  cacheWrite1h: string;
  origins: TokenOrigins;
  promptText: string;
  completionText: string;
  jsonText: string;
  jsonMessage: string;
  jsonTone: 'idle' | 'ok' | 'bad';
  note: string;
  tabDate: string;
  primaryId: string;
  compareIds: string[];
  sample: boolean;
  reasoningTokens: number | null;
  extraNotes: string[];
  provider: Filter;
  query: string;
  openWrites: boolean;
  openHeuristic: boolean;
  openJson: boolean;
  editingId: string | null;
  draft: Draft | null;
  editorError: string;
  adding: boolean;
  addDraft: Draft & { name: string };
  addError: string;
  confirmReset: boolean;
  copyStatus: string;
  fallbackText: string;
  selectFallback: boolean;
  overrides: Record<string, PriceOverride>;
  custom: ModelSpec[];
}

const TOKEN_ORIGIN = {
  inputTokens: 'input',
  cachedTokens: 'cached',
  outputTokens: 'output',
  cacheWrite5m: 'cacheWrite5m',
  cacheWrite1h: 'cacheWrite1h',
} as const;

function emptyDraft(): Draft {
  return { input: '', cached: '', output: '', cacheWrite5m: '', cacheWrite1h: '' };
}

function sampleState(): Pick<
  State,
  | 'inputTokens'
  | 'cachedTokens'
  | 'outputTokens'
  | 'cacheWrite5m'
  | 'cacheWrite1h'
  | 'origins'
  | 'note'
  | 'primaryId'
  | 'compareIds'
  | 'sample'
  | 'reasoningTokens'
  | 'extraNotes'
> {
  return {
    inputTokens: String(SAMPLE_COUNTS.input),
    cachedTokens: String(SAMPLE_COUNTS.cached),
    outputTokens: String(SAMPLE_COUNTS.output),
    cacheWrite5m: '',
    cacheWrite1h: '',
    origins: typedOrigins(),
    note: SAMPLE_GUEST,
    primaryId: SAMPLE_PRIMARY,
    compareIds: [...SAMPLE_COMPARE],
    sample: true,
    reasoningTokens: null,
    extraNotes: [],
  };
}

function fromSession(session: SessionState, overrides: Record<string, PriceOverride>, custom: ModelSpec[]): State {
  return {
    inputTokens: session.inputTokens,
    cachedTokens: session.cachedTokens,
    outputTokens: session.outputTokens,
    cacheWrite5m: session.cacheWrite5m,
    cacheWrite1h: session.cacheWrite1h,
    origins: session.origins,
    promptText: session.promptText,
    completionText: session.completionText,
    jsonText: session.jsonText,
    jsonMessage: '',
    jsonTone: 'idle',
    note: session.note,
    tabDate: session.tabDate || todayIso(),
    primaryId: session.primaryId,
    compareIds: session.compareIds,
    sample: session.sample,
    reasoningTokens: session.reasoningTokens,
    extraNotes: session.extraNotes,
    provider: 'All',
    query: '',
    openWrites: session.cacheWrite5m !== '' || session.cacheWrite1h !== '',
    openHeuristic: session.promptText !== '' || session.completionText !== '',
    openJson: session.jsonText !== '',
    editingId: null,
    draft: null,
    editorError: '',
    adding: false,
    addDraft: { ...emptyDraft(), name: '' },
    addError: '',
    confirmReset: false,
    copyStatus: '',
    fallbackText: '',
    selectFallback: false,
    overrides,
    custom,
  };
}

function initialState(): State {
  const stored = loadPersisted();
  if (stored?.session) return fromSession(stored.session, stored.overrides, stored.custom);
  const sample = sampleState();
  return {
    ...sample,
    promptText: '',
    completionText: '',
    jsonText: '',
    jsonMessage: '',
    jsonTone: 'idle',
    tabDate: todayIso(),
    provider: 'All',
    query: '',
    openWrites: false,
    openHeuristic: false,
    openJson: false,
    editingId: null,
    draft: null,
    editorError: '',
    adding: false,
    addDraft: { ...emptyDraft(), name: '' },
    addError: '',
    confirmReset: false,
    copyStatus: '',
    fallbackText: '',
    selectFallback: false,
    overrides: stored?.overrides ?? {},
    custom: stored?.custom ?? [],
  };
}

let state: State = initialState();
let root: HTMLElement | null = null;
let copyTick = 0;

function allModels(): ModelSpec[] {
  return [...PRICEBOOK, ...state.custom];
}

function ensureSelection(): void {
  const models = allModels();
  if (!models.some((model) => model.id === state.primaryId)) {
    state.primaryId = models[0]?.id ?? SAMPLE_PRIMARY;
  }
  const ids = new Set(models.map((model) => model.id));
  state.compareIds = state.compareIds.filter((id) => id !== state.primaryId && ids.has(id));
}

function persist(): void {
  ensureSelection();
  const session: SessionState = {
    inputTokens: state.inputTokens,
    cachedTokens: state.cachedTokens,
    outputTokens: state.outputTokens,
    cacheWrite5m: state.cacheWrite5m,
    cacheWrite1h: state.cacheWrite1h,
    origins: state.origins,
    promptText: state.promptText,
    completionText: state.completionText,
    jsonText: state.jsonText,
    note: state.note,
    tabDate: state.tabDate,
    primaryId: state.primaryId,
    compareIds: state.compareIds,
    sample: state.sample,
    reasoningTokens: state.reasoningTokens,
    extraNotes: state.extraNotes,
  };
  const data: Persisted = { overrides: state.overrides, custom: state.custom, session };
  savePersisted(data);
}

function resolveBuilt(id: string): BuiltModel | null {
  const custom = state.custom.find((model) => model.id === id);
  if (custom) return { spec: custom, edited: false };
  const published = PRICEBOOK.find((model) => model.id === id);
  if (!published) return null;
  const applied = applyOverride(published, state.overrides[id]);
  return { spec: applied.spec, edited: applied.edited };
}

function readCounts(): { ok: true; counts: TokenCounts } | { ok: false; error: string } {
  const fields = [
    ['Cache-miss input', state.inputTokens],
    ['Cache-hit input', state.cachedTokens],
    ['Output', state.outputTokens],
    ['5-minute cache write', state.cacheWrite5m],
    ['1-hour cache write', state.cacheWrite1h],
  ] as const;
  const values: number[] = [];
  for (const [label, raw] of fields) {
    const parsed = parseTokenField(raw);
    if (!parsed.ok) return { ok: false, error: `${label}: ${parsed.error}` };
    values.push(parsed.value);
  }
  return {
    ok: true,
    counts: {
      input: values[0] ?? 0,
      cached: values[1] ?? 0,
      output: values[2] ?? 0,
      cacheWrite5m: values[3] ?? 0,
      cacheWrite1h: values[4] ?? 0,
    },
  };
}

function current(): { ok: true; receipt: Receipt } | { ok: false; error: string } {
  ensureSelection();
  const counts = readCounts();
  if (!counts.ok) return counts;
  const primary = resolveBuilt(state.primaryId);
  if (!primary) return { ok: false, error: 'Pick a model for this check.' };
  const compares = state.compareIds
    .map((id) => resolveBuilt(id))
    .filter((model): model is BuiltModel => model != null);
  try {
    return {
      ok: true,
      receipt: buildReceipt({
        counts: counts.counts,
        origins: state.origins,
        guest: state.note,
        isoDate: state.tabDate,
        primary,
        compares,
        reasoningTokens: state.reasoningTokens,
        extraNotes: state.extraNotes,
      }),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not price this check.';
    return { ok: false, error: message };
  }
}

function flash(message: string): void {
  const tick = ++copyTick;
  state.copyStatus = message;
  render();
  window.setTimeout(() => {
    if (copyTick !== tick) return;
    state.copyStatus = '';
    render();
  }, 2600);
}

function fileStem(): string {
  const date = isIsoDate(state.tabDate) ? state.tabDate : 'undated';
  return `token-tab-${date}`;
}

function visibleModels(): ModelSpec[] {
  const query = state.query.trim().toLowerCase();
  return allModels().filter((model) => {
    if (state.provider !== 'All' && model.provider !== state.provider) return false;
    if (!query) return true;
    return `${model.name} ${model.apiId} ${model.provider} ${model.tier}`.toLowerCase().includes(query);
  });
}

function fieldError(raw: string): string {
  const parsed = parseTokenField(raw);
  return parsed.ok ? '' : parsed.error;
}

function rateSummary(spec: ModelSpec): string {
  const rates = ratesOf(spec);
  const cached = rates.cached == null ? 'no cache-hit rate' : `${formatMicroUsd(rates.cached)} hit`;
  const writes = [
    rates.cacheWrite5m == null ? '' : `${formatMicroUsd(rates.cacheWrite5m)} 5m write`,
    rates.cacheWrite1h == null ? '' : `${formatMicroUsd(rates.cacheWrite1h)} 1h write`,
  ].filter(Boolean);
  return [`${formatMicroUsd(rates.input)} in`, cached, `${formatMicroUsd(rates.output)} out`, ...writes].join(' · ');
}

function render(): void {
  if (!root) return;
  const active = document.activeElement;
  const typing = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement;
  const activeId = typing ? active.id : '';
  const selectionStart = typing ? active.selectionStart : null;
  const selectionEnd = typing ? active.selectionEnd : null;
  root.innerHTML = view();
  if (activeId) {
    const next = document.getElementById(activeId);
    if (next instanceof HTMLInputElement || next instanceof HTMLTextAreaElement) {
      next.focus();
      if (selectionStart != null && selectionEnd != null) next.setSelectionRange(selectionStart, selectionEnd);
    }
  }
  if (state.selectFallback) {
    const fallback = document.getElementById('fallback-copy');
    if (fallback instanceof HTMLTextAreaElement) {
      fallback.focus();
      fallback.select();
    }
    state.selectFallback = false;
  }
}

function view(): string {
  ensureSelection();
  const built = current();
  const drawn = built.ok ? renderReceiptSvg(built.receipt) : renderErrorSvg(built.error);
  const live = built.ok ? `Total ${built.receipt.total} for ${built.receipt.modelName}.` : built.error;
  const promptPoints = Array.from(state.promptText).length;
  const completionPoints = Array.from(state.completionText).length;
  return `
    <div class="shell">
      <header class="head noprint">
        <p class="kicker"><span>No. ${escapeXml(isIsoDate(state.tabDate) ? state.tabDate.slice(5).replace('-', '') : '----')}</span><span>Prices as of 28 Nov 2026</span><span>Stays on this device</span></p>
        <h1>token<span>-tab</span></h1>
        <p class="lede">On 26 and 27 November 2026, DeepSeek started testing a slip that shows the tokens and the API-priced estimate for a single turn. token-tab is that guest check for any model. The arithmetic runs in this browser. Nothing is uploaded.</p>
      </header>
      <section class="order noprint" aria-labelledby="order-title">
        <div class="panel">
          <p class="eyebrow" id="order-title">01 — The order</p>
          ${state.sample ? `<p class="banner">These counts are the turn described in 27 Nov 2026 reports: about 185,000 cache-hit tokens, 12,000 cache-miss tokens, and 1,470 output tokens, priced here on the USD off-peak Flash card. They are a sample, not your usage, until you replace them.</p>` : ''}
          <div class="row-3">
            ${tokenField('in-input', 'inputTokens', 'Input, cache miss', state.inputTokens, 'Tokens billed at the full input rate.')}
            ${tokenField('in-cached', 'cachedTokens', 'Input, cache hit', state.cachedTokens, 'Not included again in the miss.')}
            ${tokenField('in-output', 'outputTokens', 'Output', state.outputTokens, 'Includes reasoning tokens when the provider bills them as output.')}
          </div>
          <p class="help" id="count-help">Typed input is the cache miss, not an OpenAI prompt total. If the log has one prompt total plus a cached subset, paste the JSON and this page will split it.</p>
          <details class="fold" id="fold-writes" ${state.openWrites ? 'open' : ''}>
            <summary>Cache writes</summary>
            <div class="row-2">
              ${tokenField('in-w5', 'cacheWrite5m', '5-minute write', state.cacheWrite5m, 'Anthropic ephemeral_5m, or a single cache_creation total.')}
              ${tokenField('in-w1', 'cacheWrite1h', '1-hour write', state.cacheWrite1h, 'Anthropic ephemeral_1h. Left off the check when the count is 0.')}
            </div>
          </details>
          <div class="meta">
            <label class="field">
              <span>Table note</span>
              <input id="guest-note" data-field="note" maxlength="80" autocomplete="off" value="${escapeXml(state.note)}" />
            </label>
            <label class="field">
              <span>Check date</span>
              <input id="tab-date" data-field="tabDate" type="date" value="${escapeXml(isIsoDate(state.tabDate) ? state.tabDate : '')}" />
            </label>
            <button type="button" data-action="today">Today</button>
          </div>
          <div class="actions">
            <button type="button" data-action="load-sample">Load the 27 Nov sample</button>
            <button type="button" data-action="clear-counts">Clear counts</button>
          </div>
          <details class="fold" id="fold-heuristic" ${state.openHeuristic ? 'open' : ''}>
            <summary>Estimate tokens from text</summary>
            <p class="help">Heuristic only: Unicode code points ÷ 4, rounded up. It is not the provider tokenizer and it is not how you are billed. Cache hits cannot be guessed from raw text.</p>
            <div class="row-2">
              <label class="field">
                <span>Prompt text · ${promptPoints} code points · about ${estimateTokensFromText(state.promptText)} tokens</span>
                <textarea id="prompt-text" data-field="promptText" maxlength="20000" spellcheck="false">${escapeXml(state.promptText)}</textarea>
              </label>
              <label class="field">
                <span>Completion text · ${completionPoints} code points · about ${estimateTokensFromText(state.completionText)} tokens</span>
                <textarea id="completion-text" data-field="completionText" maxlength="20000" spellcheck="false">${escapeXml(state.completionText)}</textarea>
              </label>
            </div>
            <button type="button" data-action="apply-heuristic">Use heuristic counts</button>
          </details>
          <details class="fold" id="fold-json" ${state.openJson ? 'open' : ''}>
            <summary>Paste usage JSON</summary>
            <p class="help">Accepts an OpenAI chat or Responses usage object, an Anthropic usage object (including cache reads and writes), or <code>{input_tokens, output_tokens}</code>. A <code>model</code> field selects a matching row. Generic <code>input_tokens</code> are the cache miss and are not subtracted from.</p>
            <label class="field">
              <span>Usage JSON</span>
              <textarea id="json-text" data-field="jsonText" maxlength="100000" spellcheck="false">${escapeXml(state.jsonText)}</textarea>
            </label>
            <div class="actions">
              <button type="button" data-action="parse-json">Read usage</button>
              <button type="button" data-action="fill-example" data-example="openai">OpenAI example</button>
              <button type="button" data-action="fill-example" data-example="anthropic">Anthropic example</button>
              <button type="button" data-action="fill-example" data-example="generic">Generic example</button>
            </div>
            ${state.jsonMessage ? `<p class="msg ${state.jsonTone}" role="status">${escapeXml(state.jsonMessage)}</p>` : ''}
          </details>
        </div>
      </section>
      <section class="slip-col" aria-label="Guest check">
        <p class="sr-only" aria-live="polite">${escapeXml(live)}</p>
        <div class="slip-wrap">${drawn.svg}</div>
        <div class="exports noprint">
          <button type="button" data-action="copy-text" ${built.ok ? '' : 'disabled'}>Copy plain text</button>
          <button type="button" data-action="copy-md" ${built.ok ? '' : 'disabled'}>Copy Markdown</button>
          <button type="button" data-action="download-svg" ${built.ok ? '' : 'disabled'}>Download SVG</button>
          <button type="button" data-action="download-png" ${built.ok ? '' : 'disabled'}>Download PNG</button>
          <button type="button" class="wide" data-action="print" ${built.ok ? '' : 'disabled'}>Print</button>
        </div>
        ${state.copyStatus ? `<p class="status noprint" role="status">${escapeXml(state.copyStatus)}</p>` : ''}
        ${
          state.fallbackText
            ? `<label class="field noprint fallback"><span>Copy from here</span><textarea id="fallback-copy" readonly>${escapeXml(state.fallbackText)}</textarea></label>`
            : ''
        }
      </section>
      <section class="book noprint" aria-labelledby="book-title">
        <div class="panel">
          <p class="eyebrow" id="book-title">02 — Price book</p>
          <p class="help">USD per 1M tokens, copied on 28 Nov 2026 from the public cards linked on each row. Standard or global list rates only. Edit any figure; the change is saved in localStorage on this browser and marked EDITED. A row you add is marked UNVERIFIED and is not a published price.</p>
          <fieldset class="filters">
            <legend>Provider</legend>
            ${(['All', 'OpenAI', 'Anthropic', 'Google', 'DeepSeek', 'Custom'] as const)
              .map(
                (provider) =>
                  `<label><input type="radio" name="provider" value="${provider}" ${state.provider === provider ? 'checked' : ''}/> ${provider}</label>`,
              )
              .join('')}
          </fieldset>
          <label class="field">
            <span>Find a row</span>
            <input id="book-query" data-field="query" value="${escapeXml(state.query)}" autocomplete="off" placeholder="Astra, Haiku, off-peak" />
          </label>
          <div class="actions">
            <button type="button" data-action="compare-visible">Compare visible</button>
            <button type="button" data-action="clear-compare">Clear comparisons</button>
            <button type="button" data-action="start-add">Add a row</button>
          </div>
          ${state.adding ? addForm() : ''}
          <div class="models">
            ${visibleModels().map((model) => modelCard(model)).join('') || '<p class="help">No row matches that filter.</p>'}
          </div>
          ${
            state.confirmReset
              ? `<div class="confirm"><p>Erase edited rates and custom rows on this browser? The published book stays.</p><button type="button" class="danger" data-action="confirm-reset">Erase saved rates</button><button type="button" data-action="cancel-reset">Keep them</button></div>`
              : `<button type="button" class="texty" data-action="reset-book">Reset saved price book</button>`
          }
          <ul class="sources">
            <li><a href="https://developers.openai.com/api/docs/pricing" rel="noopener noreferrer">OpenAI API pricing</a></li>
            <li><a href="https://platform.claude.com/docs/en/about-claude/pricing" rel="noopener noreferrer">Anthropic Claude API pricing</a></li>
            <li><a href="https://aistudio.google.com/docs/pricing" rel="noopener noreferrer">Gemini API pricing</a></li>
            <li><a href="https://api-docs.deepseek.com/quick_start/pricing/" rel="noopener noreferrer">DeepSeek API pricing</a></li>
          </ul>
          <p class="help">Long-context OpenAI rates (above 272K), batch, fast, ultrafast, US-only inference, grounding, and per-hour cache storage are published elsewhere and are not applied unless you type them in. Prices will go stale. Change them here, or edit <code>src/pricebook.ts</code> and ship a dated source.</p>
        </div>
      </section>
    </div>
    <footer class="colophon noprint">
      <p>token-tab · guest check ${escapeXml(formatLongDate(state.tabDate))} · not an invoice</p>
    </footer>
  `;
}

function tokenField(id: string, field: string, label: string, value: string, hint: string): string {
  const error = fieldError(value);
  return `<label class="field">
    <span>${escapeXml(label)}</span>
    <input id="${id}" data-field="${field}" inputmode="numeric" autocomplete="off" spellcheck="false" value="${escapeXml(value)}" aria-invalid="${error ? 'true' : 'false'}" aria-describedby="count-help" />
    ${error ? `<small class="err">${escapeXml(error)}</small>` : `<small>${escapeXml(hint)}</small>`}
  </label>`;
}

function modelCard(model: ModelSpec): string {
  const built = resolveBuilt(model.id);
  const effective = built?.spec ?? model;
  const edited = built?.edited ?? false;
  const mark = rateMark(effective.verified, edited);
  const primary = state.primaryId === model.id;
  const compared = state.compareIds.includes(model.id);
  const published = PRICEBOOK.find((row) => row.id === model.id);
  const editing = state.editingId === model.id && state.draft;
  const badgeClass = mark === 'UNVERIFIED' ? 'badge-unv' : mark === 'EDITED' ? 'badge-edit' : 'badge-pub';
  const badge = mark || 'AS PUBLISHED';
  return `<article class="model" data-on="${primary ? 'true' : 'false'}">
    <div class="pick">
      <label><input type="radio" name="primary" value="${escapeXml(model.id)}" aria-label="Use ${escapeXml(model.name)} for this check" ${primary ? 'checked' : ''}/> This check</label>
      <label><input type="checkbox" data-compare="${escapeXml(model.id)}" aria-label="Compare ${escapeXml(model.name)}" ${compared ? 'checked' : ''} ${primary ? 'disabled' : ''}/> Compare</label>
      <span class="badge ${badgeClass}">${badge}</span>
    </div>
    <h3>${escapeXml(model.name)}</h3>
    <p class="prices">${escapeXml(rateSummary(effective))} <span>per 1M</span></p>
    <p class="tier">${escapeXml(model.provider)} · ${escapeXml(model.tier)} · as of ${escapeXml(formatLongDate(model.asOf))}</p>
    ${published && edited ? `<p class="was">Published ${escapeXml(rateSummary(published))} per 1M</p>` : ''}
    <p class="note">${escapeXml(model.note)}</p>
    <p class="src">${
      model.sourceUrl
        ? `<a href="${escapeXml(model.sourceUrl)}" rel="noopener noreferrer">${escapeXml(model.sourceLabel)}</a>`
        : escapeXml(model.sourceLabel)
    }</p>
    ${
      editing
        ? editorFields(state.draft as Draft, Boolean(published))
        : `<div class="actions">
            <button type="button" data-action="edit" data-id="${escapeXml(model.id)}">Edit prices</button>
            ${model.verified ? '' : `<button type="button" class="danger" data-action="delete-custom" data-id="${escapeXml(model.id)}">Delete row</button>`}
          </div>`
    }
  </article>`;
}

function editorFields(draft: Draft, canReset: boolean): string {
  return `<div class="editor">
    ${draftField('draft-input', 'input', 'Input $ / 1M', draft.input)}
    ${draftField('draft-cached', 'cached', 'Cache hit $ / 1M', draft.cached)}
    ${draftField('draft-output', 'output', 'Output $ / 1M', draft.output)}
    ${draftField('draft-w5', 'cacheWrite5m', '5-minute write $ / 1M', draft.cacheWrite5m)}
    ${draftField('draft-w1', 'cacheWrite1h', '1-hour write $ / 1M', draft.cacheWrite1h)}
    <p class="help">Leave a cache field blank when that rate does not apply. Input and output are required. At most 6 decimal places.</p>
    ${state.editorError ? `<p class="msg bad">${escapeXml(state.editorError)}</p>` : ''}
    <div class="actions">
      <button type="button" data-action="save-edit">Save on this device</button>
      <button type="button" data-action="cancel-edit">Cancel</button>
      ${canReset ? '<button type="button" data-action="reset-edit">Reset to published</button>' : ''}
    </div>
  </div>`;
}

function draftField(id: string, key: keyof Draft, label: string, value: string): string {
  return `<label class="field"><span>${escapeXml(label)}</span><input id="${id}" data-draft="${key}" inputmode="decimal" autocomplete="off" value="${escapeXml(value)}" /></label>`;
}

function addForm(): string {
  const draft = state.addDraft;
  return `<form class="editor" id="add-form">
    <h3>New row</h3>
    <label class="field"><span>Name</span><input id="add-name" data-add="name" maxlength="60" required value="${escapeXml(draft.name)}" /></label>
    ${addField('add-input', 'input', 'Input $ / 1M', draft.input)}
    ${addField('add-cached', 'cached', 'Cache hit $ / 1M', draft.cached)}
    ${addField('add-output', 'output', 'Output $ / 1M', draft.output)}
    ${addField('add-w5', 'cacheWrite5m', '5-minute write $ / 1M', draft.cacheWrite5m)}
    ${addField('add-w1', 'cacheWrite1h', '1-hour write $ / 1M', draft.cacheWrite1h)}
    <p class="help">This row is saved only in this browser and is stamped UNVERIFIED. It will not be described as a published price.</p>
    ${state.addError ? `<p class="msg bad">${escapeXml(state.addError)}</p>` : ''}
    <div class="actions">
      <button type="button" data-action="save-add">Save unverified row</button>
      <button type="button" data-action="cancel-add">Cancel</button>
    </div>
  </form>`;
}

function addField(id: string, key: keyof Draft, label: string, value: string): string {
  return `<label class="field"><span>${escapeXml(label)}</span><input id="${id}" data-add="${key}" inputmode="decimal" autocomplete="off" value="${escapeXml(value)}" /></label>`;
}

function onInput(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
  const field = target.dataset.field;
  if (field && field in TOKEN_ORIGIN) {
    const key = field as keyof typeof TOKEN_ORIGIN;
    state[key] = target.value;
    state.origins[TOKEN_ORIGIN[key]] = 'typed';
    state.sample = false;
    state.reasoningTokens = null;
    state.extraNotes = [];
    persist();
    render();
    return;
  }
  if (field === 'note') {
    state.note = target.value;
    persist();
    render();
    return;
  }
  if (field === 'tabDate') {
    state.tabDate = target.value;
    persist();
    render();
    return;
  }
  if (field === 'promptText' || field === 'completionText' || field === 'jsonText') {
    state[field] = target.value;
    if (field === 'jsonText') {
      state.jsonMessage = '';
      state.jsonTone = 'idle';
    }
    persist();
    render();
    return;
  }
  if (field === 'query') {
    state.query = target.value;
    render();
    return;
  }
  const draftKey = target.dataset.draft as keyof Draft | undefined;
  if (draftKey && state.draft && draftKey in state.draft) {
    state.draft[draftKey] = target.value;
    state.editorError = '';
    return;
  }
  const addKey = target.dataset.add;
  if (addKey === 'name' || (addKey && addKey in emptyDraft())) {
    if (addKey === 'name') state.addDraft.name = target.value;
    else state.addDraft[addKey as keyof Draft] = target.value;
    state.addError = '';
  }
}

function onChange(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  if (target.name === 'primary') {
    state.primaryId = target.value;
    state.compareIds = state.compareIds.filter((id) => id !== target.value);
    persist();
    render();
    return;
  }
  if (target.name === 'provider') {
    state.provider = target.value as Filter;
    render();
    return;
  }
  const compareId = target.dataset.compare;
  if (compareId) {
    if (target.checked && compareId !== state.primaryId) {
      if (!state.compareIds.includes(compareId)) state.compareIds.push(compareId);
    } else {
      state.compareIds = state.compareIds.filter((id) => id !== compareId);
    }
    persist();
    render();
  }
}

function onToggle(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLDetailsElement)) return;
  if (target.id === 'fold-writes') state.openWrites = target.open;
  if (target.id === 'fold-heuristic') state.openHeuristic = target.open;
  if (target.id === 'fold-json') state.openJson = target.open;
  persist();
}

function loadSample(): void {
  Object.assign(state, sampleState());
  state.jsonMessage = '';
  state.jsonTone = 'idle';
  persist();
  render();
}

function clearCounts(): void {
  state.inputTokens = '';
  state.cachedTokens = '';
  state.outputTokens = '';
  state.cacheWrite5m = '';
  state.cacheWrite1h = '';
  state.origins = typedOrigins();
  state.sample = false;
  state.reasoningTokens = null;
  state.extraNotes = [];
  if (state.note === SAMPLE_GUEST) state.note = '';
  persist();
  render();
}

function applyHeuristic(): void {
  const prompt = state.promptText;
  const completion = state.completionText;
  if (!prompt.trim() && !completion.trim()) {
    flash('Paste some text first. The count is a heuristic, not a bill.');
    return;
  }
  if (prompt.trim()) {
    state.inputTokens = String(estimateTokensFromText(prompt));
    state.origins.input = 'heuristic';
  }
  if (completion.trim()) {
    state.outputTokens = String(estimateTokensFromText(completion));
    state.origins.output = 'heuristic';
  }
  state.sample = false;
  state.reasoningTokens = null;
  state.extraNotes = [];
  persist();
  flash('Heuristic counts are on the check. They are not a tokenizer reading.');
}

function fillExample(name: string): void {
  if (name !== 'openai' && name !== 'anthropic' && name !== 'generic') return;
  state.jsonText = EXAMPLES[name];
  state.openJson = true;
  state.jsonMessage = '';
  state.jsonTone = 'idle';
  persist();
  render();
}

function parseJson(): void {
  try {
    const parsed = parseUsageJson(state.jsonText);
    state.inputTokens = String(parsed.counts.input);
    state.cachedTokens = String(parsed.counts.cached);
    state.outputTokens = String(parsed.counts.output);
    state.cacheWrite5m = parsed.counts.cacheWrite5m ? String(parsed.counts.cacheWrite5m) : '';
    state.cacheWrite1h = parsed.counts.cacheWrite1h ? String(parsed.counts.cacheWrite1h) : '';
    state.openWrites = parsed.counts.cacheWrite5m > 0 || parsed.counts.cacheWrite1h > 0;
    state.origins = jsonOrigins();
    state.reasoningTokens = parsed.reasoningTokens;
    state.sample = false;
    const notes = [...parsed.notes];
    if (parsed.modelHint) {
      const iso = isIsoDate(state.tabDate) ? state.tabDate : '2026-11-28';
      const match = resolveModelHint(parsed.modelHint, parsed.counts, allModels(), iso);
      if (match) {
        state.primaryId = match.id;
        state.compareIds = state.compareIds.filter((id) => id !== match.id);
        notes.push(match.note);
      } else {
        notes.push(`JSON names "${parsed.modelHint.slice(0, 80)}", which is not in this price book. The current check was left as is.`);
      }
    }
    state.extraNotes = notes;
    state.jsonTone = 'ok';
    state.jsonMessage = `Read as ${parsed.family} usage.`;
    persist();
    render();
  } catch (error) {
    state.jsonTone = 'bad';
    state.jsonMessage = error instanceof UsageParseError ? error.message : 'Could not read that usage.';
    render();
  }
}

function openEditor(id: string): void {
  const built = resolveBuilt(id);
  if (!built) return;
  state.editingId = id;
  state.editorError = '';
  state.adding = false;
  state.draft = {
    input: built.spec.input,
    cached: built.spec.cached ?? '',
    output: built.spec.output,
    cacheWrite5m: built.spec.cacheWrite5m ?? '',
    cacheWrite1h: built.spec.cacheWrite1h ?? '',
  };
  render();
}

function saveEditor(): void {
  if (!state.editingId || !state.draft) return;
  let override: PriceOverride;
  try {
    override = draftToOverride(state.draft);
  } catch (error) {
    state.editorError = error instanceof MoneyParseError ? error.message : 'Check the rates.';
    render();
    return;
  }
  const id = state.editingId;
  if (id.startsWith('custom-')) {
    state.custom = state.custom.map((model) => (model.id === id ? { ...model, ...override } : model));
  } else {
    const published = PRICEBOOK.find((model) => model.id === id);
    if (!published) return;
    if (sameRates(published, override)) delete state.overrides[id];
    else state.overrides[id] = override;
  }
  state.editingId = null;
  state.draft = null;
  persist();
  render();
}

function resetEditor(): void {
  if (!state.editingId || state.editingId.startsWith('custom-')) return;
  delete state.overrides[state.editingId];
  state.editingId = null;
  state.draft = null;
  persist();
  render();
}

function deleteCustom(id: string): void {
  state.custom = state.custom.filter((model) => model.id !== id);
  if (state.primaryId === id) state.primaryId = SAMPLE_PRIMARY;
  state.compareIds = state.compareIds.filter((item) => item !== id);
  if (state.editingId === id) {
    state.editingId = null;
    state.draft = null;
  }
  persist();
  render();
}

function saveAdd(): void {
  const name = state.addDraft.name.trim();
  if (!name) {
    state.addError = 'Name the row.';
    render();
    return;
  }
  let override: PriceOverride;
  try {
    override = draftToOverride(state.addDraft);
  } catch (error) {
    state.addError = error instanceof MoneyParseError ? error.message : 'Check the rates.';
    render();
    return;
  }
  const id = `custom-${crypto.randomUUID()}`;
  const asOf = isIsoDate(state.tabDate) ? state.tabDate : todayIso();
  state.custom = [...state.custom, blankCustomModel(name, override, id, asOf)];
  state.primaryId = id;
  state.compareIds = state.compareIds.filter((item) => item !== id);
  state.adding = false;
  state.addDraft = { ...emptyDraft(), name: '' };
  state.addError = '';
  state.provider = 'All';
  state.query = '';
  persist();
  render();
}

async function copyReceipt(kind: 'plain' | 'markdown'): Promise<void> {
  const built = current();
  if (!built.ok) return;
  const text = kind === 'plain' ? renderPlain(built.receipt) : renderMarkdown(built.receipt);
  try {
    await navigator.clipboard.writeText(text);
    state.fallbackText = '';
    flash(kind === 'plain' ? 'Plain text copied.' : 'Markdown copied.');
  } catch {
    state.fallbackText = text;
    state.selectFallback = true;
    state.copyStatus = 'Clipboard was blocked. The text below is selected.';
    render();
  }
}

async function downloadSvg(): Promise<void> {
  const built = current();
  if (!built.ok) return;
  state.copyStatus = 'Preparing the SVG…';
  render();
  const css = await receiptFontCss();
  const drawn = renderReceiptSvg(built.receipt, css);
  downloadBlob(new Blob([drawn.svg], { type: 'image/svg+xml' }), `${fileStem()}.svg`);
  flash('SVG saved.');
}

async function downloadPng(): Promise<void> {
  const built = current();
  if (!built.ok) return;
  state.copyStatus = 'Drawing the PNG…';
  render();
  try {
    const css = await receiptFontCss();
    const drawn = renderReceiptSvg(built.receipt, css);
    const blob = await svgToPngBlob(drawn.svg, drawn.width, drawn.height);
    downloadBlob(blob, `${fileStem()}.png`);
    flash('PNG saved.');
  } catch {
    flash('Could not draw the PNG in this browser. Try SVG or print.');
  }
}

function onClick(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  const button = target.closest('button');
  if (!(button instanceof HTMLButtonElement)) return;
  const action = button.dataset.action;
  if (!action) return;
  if (action === 'load-sample') loadSample();
  else if (action === 'clear-counts') clearCounts();
  else if (action === 'today') {
    state.tabDate = todayIso();
    persist();
    render();
  } else if (action === 'apply-heuristic') applyHeuristic();
  else if (action === 'fill-example') fillExample(button.dataset.example ?? '');
  else if (action === 'parse-json') parseJson();
  else if (action === 'copy-text') void copyReceipt('plain');
  else if (action === 'copy-md') void copyReceipt('markdown');
  else if (action === 'download-svg') void downloadSvg();
  else if (action === 'download-png') void downloadPng();
  else if (action === 'print') window.print();
  else if (action === 'edit') openEditor(button.dataset.id ?? '');
  else if (action === 'save-edit') saveEditor();
  else if (action === 'cancel-edit') {
    state.editingId = null;
    state.draft = null;
    render();
  } else if (action === 'reset-edit') resetEditor();
  else if (action === 'delete-custom') deleteCustom(button.dataset.id ?? '');
  else if (action === 'start-add') {
    state.adding = true;
    state.editingId = null;
    state.draft = null;
    state.addError = '';
    render();
  } else if (action === 'cancel-add') {
    state.adding = false;
    state.addError = '';
    render();
  } else if (action === 'save-add') saveAdd();
  else if (action === 'compare-visible') {
    const ids = visibleModels().map((model) => model.id).filter((id) => id !== state.primaryId);
    state.compareIds = ids;
    persist();
    render();
  } else if (action === 'clear-compare') {
    state.compareIds = [];
    persist();
    render();
  } else if (action === 'reset-book') {
    state.confirmReset = true;
    render();
  } else if (action === 'cancel-reset') {
    state.confirmReset = false;
    render();
  } else if (action === 'confirm-reset') {
    state.overrides = {};
    state.custom = [];
    state.confirmReset = false;
    state.editingId = null;
    state.draft = null;
    state.adding = false;
    ensureSelection();
    persist();
    render();
  }
}

export function mount(app: HTMLElement): void {
  root = app;
  state = initialState();
  ensureSelection();
  app.addEventListener('input', onInput);
  app.addEventListener('change', onChange);
  app.addEventListener('click', onClick);
  app.addEventListener('submit', (event) => event.preventDefault());
  app.addEventListener('toggle', onToggle, true);
  render();
}
