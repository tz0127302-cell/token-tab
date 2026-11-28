import { formatLongDate, isIsoDate, todayIso } from './dates';
import { escapeXml } from './escape';
import { estimateTokensFromText } from './estimate';
import { receiptFontCss } from './fonts';
import { fill } from './i18n/catalog';
import { en, type Messages } from './i18n/en';
import { zhHans } from './i18n/zh-Hans';
import { readSavedLocale, resolveLocale, writeLocale, type Locale } from './i18n/locale';
import { MoneyParseError, formatMicroUsd } from './money';
import type { NoteCode } from './notes';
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
import { UsageParseError, parseUsageJson, type UsageErrorCode } from './parseUsage';
import { buildReceipt, renderErrorSvg, renderMarkdown, renderPlain, renderReceiptSvg, type BuiltModel, type Receipt } from './receipt';
import { EXAMPLES, SAMPLE_COMPARE, SAMPLE_COUNTS, SAMPLE_PRIMARY } from './sample';
import { loadPersisted, savePersisted, type Persisted, type SessionState } from './storage';
import { jsonOrigins, parseTokenField, typedOrigins, type TokenCounts, type TokenOrigins } from './tokens';

type Filter = 'All' | Provider;
type StatusCode =
  | ''
  | 'heuristicEmpty'
  | 'heuristicApplied'
  | 'copiedPlain'
  | 'copiedMd'
  | 'svgSaved'
  | 'pngSaved'
  | 'pngFail'
  | 'clipboard'
  | 'drawingPng'
  | 'preparingSvg';
type MoneyCode = '' | 'format' | 'negative' | 'other';
type AddCode = '' | 'name' | 'format' | 'negative' | 'other';
type JsonCode = '' | 'family' | UsageErrorCode | 'other';

const catalogs: Record<Locale, Messages> = { en, 'zh-Hans': zhHans };

function browserLanguages(): string[] {
  if (typeof navigator === 'undefined') return [];
  if (navigator.languages && navigator.languages.length > 0) return [...navigator.languages];
  return navigator.language ? [navigator.language] : [];
}

function initialLocale(): Locale {
  try {
    return resolveLocale(readSavedLocale(localStorage), browserLanguages());
  } catch {
    return resolveLocale(null, browserLanguages());
  }
}

function isSampleGuest(note: string): boolean {
  return note === en.sample.guest || note === zhHans.sample.guest;
}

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
  jsonCode: JsonCode;
  jsonFamily: string;
  jsonField: string;
  jsonTone: 'idle' | 'ok' | 'bad';
  note: string;
  locale: Locale;
  tabDate: string;
  primaryId: string;
  compareIds: string[];
  sample: boolean;
  reasoningTokens: number | null;
  extraNotes: NoteCode[];
  provider: Filter;
  query: string;
  openWrites: boolean;
  openHeuristic: boolean;
  openJson: boolean;
  editingId: string | null;
  draft: Draft | null;
  editorCode: MoneyCode;
  adding: boolean;
  addDraft: Draft & { name: string };
  addCode: AddCode;
  confirmReset: boolean;
  statusCode: StatusCode;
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

function sampleState(locale: Locale): Pick<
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
    note: catalogs[locale].sample.guest,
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
    jsonCode: '',
    jsonFamily: '',
    jsonField: '',
    jsonTone: 'idle',
    locale: initialLocale(),
    note: isSampleGuest(session.note) ? catalogs[initialLocale()].sample.guest : session.note,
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
    editorCode: '',
    adding: false,
    addDraft: { ...emptyDraft(), name: '' },
    addCode: '',
    confirmReset: false,
    statusCode: '',
    fallbackText: '',
    selectFallback: false,
    overrides,
    custom,
  };
}

function initialState(): State {
  const stored = loadPersisted();
  const locale = initialLocale();
  if (stored?.session) return fromSession(stored.session, stored.overrides, stored.custom);
  const sample = sampleState(locale);
  return {
    ...sample,
    promptText: '',
    completionText: '',
    jsonText: '',
    jsonCode: '',
    jsonFamily: '',
    jsonField: '',
    jsonTone: 'idle',
    locale,
    tabDate: todayIso(),
    provider: 'All',
    query: '',
    openWrites: false,
    openHeuristic: false,
    openJson: false,
    editingId: null,
    draft: null,
    editorCode: '',
    adding: false,
    addDraft: { ...emptyDraft(), name: '' },
    addCode: '',
    confirmReset: false,
    statusCode: '',
    fallbackText: '',
    selectFallback: false,
    overrides: stored?.overrides ?? {},
    custom: stored?.custom ?? [],
  };
}

let state: State = initialState();
let root: HTMLElement | null = null;
let copyTick = 0;

function M(): Messages {
  return catalogs[state.locale];
}

function applyChrome(): void {
  const copy = M();
  document.documentElement.lang = state.locale;
  document.title = copy.meta.title;
  const description = document.querySelector('meta[name="description"]');
  if (description) description.setAttribute('content', copy.meta.description);
  const skip = document.querySelector('.skip');
  if (skip) skip.textContent = copy.nav.skip;
}

function modelName(spec: ModelSpec): string {
  if (!spec.verified) return spec.name;
  const row = (M().models as Record<string, { name: string } | undefined>)[spec.id];
  return row?.name ?? spec.name;
}

function modelTier(spec: ModelSpec): string {
  if (!spec.verified) return M().custom.tier;
  const row = (M().models as Record<string, { tier: string } | undefined>)[spec.id];
  return row?.tier ?? spec.tier;
}

function modelNote(spec: ModelSpec): string {
  if (!spec.verified) return M().custom.note;
  const row = (M().models as Record<string, { note: string } | undefined>)[spec.id];
  return row?.note ?? spec.note;
}

function sourceText(spec: ModelSpec): string {
  if (!spec.sourceUrl) return M().custom.source;
  return spec.sourceLabel;
}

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
  const copy = M();
  const fields = [
    [copy.fields.input, state.inputTokens],
    [copy.fields.cached, state.cachedTokens],
    [copy.fields.output, state.outputTokens],
    [copy.fields.write5, state.cacheWrite5m],
    [copy.fields.write1, state.cacheWrite1h],
  ] as const;
  const values: number[] = [];
  for (const [label, raw] of fields) {
    const parsed = parseTokenField(raw);
    if (!parsed.ok) return { ok: false, error: `${label}: ${copy.tokenErrors[parsed.error]}` };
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
  if (!primary) return { ok: false, error: M().receipt.noCheck };
  const compares = state.compareIds
    .map((id) => resolveBuilt(id))
    .filter((model): model is BuiltModel => model != null);
  try {
    return {
      ok: true,
      receipt: buildReceipt(
        {
          counts: counts.counts,
          origins: state.origins,
          guest: state.note,
          isoDate: state.tabDate,
          primary,
          compares,
          reasoningTokens: state.reasoningTokens,
          extraNotes: state.extraNotes,
        },
        M(),
      ),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : M().receipt.couldNotPrice;
    return { ok: false, error: message };
  }
}

function flash(code: StatusCode): void {
  const tick = ++copyTick;
  state.statusCode = code;
  render();
  window.setTimeout(() => {
    if (copyTick !== tick) return;
    state.statusCode = '';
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
  return parsed.ok ? '' : M().tokenErrors[parsed.error];
}

function rateSummary(spec: ModelSpec): string {
  const copy = M();
  const rates = ratesOf(spec);
  const cached = rates.cached == null ? copy.card.noHit : fill(copy.card.hit, { rate: formatMicroUsd(rates.cached) });
  const writes = [
    rates.cacheWrite5m == null ? '' : fill(copy.card.write5, { rate: formatMicroUsd(rates.cacheWrite5m) }),
    rates.cacheWrite1h == null ? '' : fill(copy.card.write1, { rate: formatMicroUsd(rates.cacheWrite1h) }),
  ].filter(Boolean);
  return [fill(copy.card.in, { rate: formatMicroUsd(rates.input) }), cached, fill(copy.card.out, { rate: formatMicroUsd(rates.output) }), ...writes].join(' · ');
}

function statusText(): string {
  const code = state.statusCode;
  if (!code) return '';
  return M().status[code];
}

function jsonStatusText(): string {
  const copy = M();
  if (state.jsonCode === 'family') {
    const family = state.jsonFamily === 'generic' ? copy.parse.familyGeneric : state.jsonFamily;
    return fill(copy.parse.readFamily, { family });
  }
  if (state.jsonCode === 'notInteger') return fill(copy.parse.notInteger, { field: state.jsonField });
  if (state.jsonCode === 'empty') return copy.parse.empty;
  if (state.jsonCode === 'invalid') return copy.parse.invalid;
  if (state.jsonCode === 'noUsage') return copy.parse.noUsage;
  if (state.jsonCode === 'cachedExceeds') return copy.parse.cachedExceeds;
  if (state.jsonCode === 'other') return copy.parse.other;
  return '';
}

function moneyText(code: MoneyCode): string {
  if (code === 'format') return M().money.format;
  if (code === 'negative') return M().money.negative;
  if (code === 'other') return M().money.other;
  return '';
}

function addText(code: AddCode): string {
  if (code === 'name') return M().add.nameRequired;
  if (code === 'format' || code === 'negative' || code === 'other') return moneyText(code);
  return '';
}

function moneyCode(error: unknown): MoneyCode {
  if (error instanceof MoneyParseError && (error.code === 'format' || error.code === 'negative')) return error.code;
  return 'other';
}

function render(): void {
  if (!root) return;
  applyChrome();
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
  const copy = M();
  const built = current();
  const drawn = built.ok ? renderReceiptSvg(built.receipt, copy) : renderErrorSvg(built.error, copy);
  const live = built.ok ? fill(copy.live.total, { total: built.receipt.total, name: built.receipt.modelName }) : built.error;
  const promptPoints = Array.from(state.promptText).length;
  const completionPoints = Array.from(state.completionText).length;
  return `
    <div class="shell">
      <header class="head noprint">
        <div class="topbar">
          <p class="kicker"><span>${escapeXml(fill(copy.kicker.no, { no: isIsoDate(state.tabDate) ? state.tabDate.slice(5).replace('-', '') : '----' }))}</span><span>${escapeXml(copy.kicker.prices)}</span><span>${escapeXml(copy.kicker.stays)}</span></p>
          <div class="lang" role="group" aria-label="${escapeXml(copy.lang.label)}">
            <button type="button" data-action="locale" data-locale="zh-Hans" aria-pressed="${state.locale === 'zh-Hans' ? 'true' : 'false'}">中文</button>
            <button type="button" data-action="locale" data-locale="en" aria-pressed="${state.locale === 'en' ? 'true' : 'false'}">English</button>
          </div>
        </div>
        <h1>token<span>-tab</span></h1>
        <p class="lede">${escapeXml(copy.lede)}</p>
      </header>
      <section class="order noprint" aria-labelledby="order-title">
        <div class="panel">
          <p class="eyebrow" id="order-title">${escapeXml(copy.order.title)}</p>
          ${state.sample ? `<p class="banner">${escapeXml(copy.order.banner)}</p>` : ''}
          <div class="row-3">
            ${tokenField('in-input', 'inputTokens', copy.fields.input, state.inputTokens, copy.fields.inputHint)}
            ${tokenField('in-cached', 'cachedTokens', copy.fields.cached, state.cachedTokens, copy.fields.cachedHint)}
            ${tokenField('in-output', 'outputTokens', copy.fields.output, state.outputTokens, copy.fields.outputHint)}
          </div>
          <p class="help" id="count-help">${escapeXml(copy.order.help)}</p>
          <details class="fold" id="fold-writes" ${state.openWrites ? 'open' : ''}>
            <summary>${escapeXml(copy.order.writes)}</summary>
            <div class="row-2">
              ${tokenField('in-w5', 'cacheWrite5m', copy.fields.write5, state.cacheWrite5m, copy.fields.write5Hint)}
              ${tokenField('in-w1', 'cacheWrite1h', copy.fields.write1, state.cacheWrite1h, copy.fields.write1Hint)}
            </div>
          </details>
          <div class="meta">
            <label class="field">
              <span>${escapeXml(copy.order.tableNote)}</span>
              <input id="guest-note" data-field="note" maxlength="80" autocomplete="off" value="${escapeXml(state.note)}" />
            </label>
            <label class="field">
              <span>${escapeXml(copy.order.checkDate)}</span>
              <input id="tab-date" data-field="tabDate" type="date" value="${escapeXml(isIsoDate(state.tabDate) ? state.tabDate : '')}" />
            </label>
            <button type="button" data-action="today">${escapeXml(copy.order.today)}</button>
          </div>
          <div class="actions">
            <button type="button" data-action="load-sample">${escapeXml(copy.order.loadSample)}</button>
            <button type="button" data-action="clear-counts">${escapeXml(copy.order.clear)}</button>
          </div>
          <details class="fold" id="fold-heuristic" ${state.openHeuristic ? 'open' : ''}>
            <summary>${escapeXml(copy.order.heuristicSummary)}</summary>
            <p class="help">${escapeXml(copy.order.heuristicHelp)}</p>
            <div class="row-2">
              <label class="field">
                <span>${escapeXml(fill(copy.order.prompt, { points: promptPoints, tokens: estimateTokensFromText(state.promptText) }))}</span>
                <textarea id="prompt-text" data-field="promptText" maxlength="20000" spellcheck="false">${escapeXml(state.promptText)}</textarea>
              </label>
              <label class="field">
                <span>${escapeXml(fill(copy.order.completion, { points: completionPoints, tokens: estimateTokensFromText(state.completionText) }))}</span>
                <textarea id="completion-text" data-field="completionText" maxlength="20000" spellcheck="false">${escapeXml(state.completionText)}</textarea>
              </label>
            </div>
            <button type="button" data-action="apply-heuristic">${escapeXml(copy.order.useHeuristic)}</button>
          </details>
          <details class="fold" id="fold-json" ${state.openJson ? 'open' : ''}>
            <summary>${escapeXml(copy.order.jsonSummary)}</summary>
            <p class="help">${escapeXml(copy.order.jsonHelp)}</p>
            <label class="field">
              <span>${escapeXml(copy.order.jsonLabel)}</span>
              <textarea id="json-text" data-field="jsonText" maxlength="100000" spellcheck="false">${escapeXml(state.jsonText)}</textarea>
            </label>
            <div class="actions">
              <button type="button" data-action="parse-json">${escapeXml(copy.order.read)}</button>
              <button type="button" data-action="fill-example" data-example="openai">${escapeXml(copy.order.exampleOpenai)}</button>
              <button type="button" data-action="fill-example" data-example="anthropic">${escapeXml(copy.order.exampleAnthropic)}</button>
              <button type="button" data-action="fill-example" data-example="generic">${escapeXml(copy.order.exampleGeneric)}</button>
            </div>
            ${state.jsonCode ? `<p class="msg ${state.jsonTone}" role="status">${escapeXml(jsonStatusText())}</p>` : ''}
          </details>
        </div>
      </section>
      <section class="slip-col" aria-label="${escapeXml(copy.slip.aria)}">
        <p class="sr-only" aria-live="polite">${escapeXml(live)}</p>
        <div class="slip-wrap">${drawn.svg}</div>
        <div class="exports noprint">
          <button type="button" data-action="copy-text" ${built.ok ? '' : 'disabled'}>${escapeXml(copy.export.plain)}</button>
          <button type="button" data-action="copy-md" ${built.ok ? '' : 'disabled'}>${escapeXml(copy.export.markdown)}</button>
          <button type="button" data-action="download-svg" ${built.ok ? '' : 'disabled'}>${escapeXml(copy.export.svg)}</button>
          <button type="button" data-action="download-png" ${built.ok ? '' : 'disabled'}>${escapeXml(copy.export.png)}</button>
          <button type="button" class="wide" data-action="print" ${built.ok ? '' : 'disabled'}>${escapeXml(copy.export.print)}</button>
        </div>
        ${state.statusCode ? `<p class="status noprint" role="status">${escapeXml(statusText())}</p>` : ''}
        ${
          state.fallbackText
            ? `<label class="field noprint fallback"><span>${escapeXml(copy.export.copyHere)}</span><textarea id="fallback-copy" readonly>${escapeXml(state.fallbackText)}</textarea></label>`
            : ''
        }
      </section>
      <section class="book noprint" aria-labelledby="book-title">
        <div class="panel">
          <p class="eyebrow" id="book-title">${escapeXml(copy.book.title)}</p>
          <p class="help">${escapeXml(copy.book.intro)}</p>
          <fieldset class="filters">
            <legend>${escapeXml(copy.book.provider)}</legend>
            ${(['All', 'OpenAI', 'Anthropic', 'Google', 'DeepSeek', 'Custom'] as const)
              .map((provider) => {
                const label = provider === 'All' ? copy.providers.all : provider === 'Custom' ? copy.providers.custom : provider;
                return `<label><input type="radio" name="provider" value="${provider}" ${state.provider === provider ? 'checked' : ''}/> ${escapeXml(label)}</label>`;
              })
              .join('')}
          </fieldset>
          <label class="field">
            <span>${escapeXml(copy.book.find)}</span>
            <input id="book-query" data-field="query" value="${escapeXml(state.query)}" autocomplete="off" placeholder="${escapeXml(copy.book.placeholder)}" />
          </label>
          <div class="actions">
            <button type="button" data-action="compare-visible">${escapeXml(copy.book.compareVisible)}</button>
            <button type="button" data-action="clear-compare">${escapeXml(copy.book.clearCompare)}</button>
            <button type="button" data-action="start-add">${escapeXml(copy.book.addRow)}</button>
          </div>
          ${state.adding ? addForm() : ''}
          <div class="models">
            ${visibleModels().map((model) => modelCard(model)).join('') || `<p class="help">${escapeXml(copy.book.noMatch)}</p>`}
          </div>
          ${
            state.confirmReset
              ? `<div class="confirm"><p>${escapeXml(copy.book.confirm)}</p><button type="button" class="danger" data-action="confirm-reset">${escapeXml(copy.book.erase)}</button><button type="button" data-action="cancel-reset">${escapeXml(copy.book.keep)}</button></div>`
              : `<button type="button" class="texty" data-action="reset-book">${escapeXml(copy.book.reset)}</button>`
          }
          <ul class="sources">
            <li><a href="https://developers.openai.com/api/docs/pricing" rel="noopener noreferrer">OpenAI API pricing</a></li>
            <li><a href="https://platform.claude.com/docs/en/about-claude/pricing" rel="noopener noreferrer">Anthropic Claude API pricing</a></li>
            <li><a href="https://aistudio.google.com/docs/pricing" rel="noopener noreferrer">Gemini API pricing</a></li>
            <li><a href="https://api-docs.deepseek.com/quick_start/pricing/" rel="noopener noreferrer">DeepSeek API pricing</a></li>
          </ul>
          <p class="help">${escapeXml(copy.book.footnote).replace('src/pricebook.ts', '<code>src/pricebook.ts</code>')}</p>
        </div>
      </section>
    </div>
    <footer class="colophon noprint">
      <p>${escapeXml(fill(copy.colophon, { date: formatLongDate(state.tabDate, state.locale) }))}</p>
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
  const copy = M();
  const name = modelName(effective);
  const badge = mark === 'EDITED' ? copy.card.edited : mark === 'UNVERIFIED' ? copy.card.unverified : copy.card.publishedBadge;
  const provider = model.provider === 'Custom' ? copy.providers.custom : model.provider;
  return `<article class="model" data-on="${primary ? 'true' : 'false'}">
    <div class="pick">
      <label><input type="radio" name="primary" value="${escapeXml(model.id)}" aria-label="${escapeXml(fill(copy.card.ariaThis, { name }))}" ${primary ? 'checked' : ''}/> ${escapeXml(copy.card.thisCheck)}</label>
      <label><input type="checkbox" data-compare="${escapeXml(model.id)}" aria-label="${escapeXml(fill(copy.card.ariaCompare, { name }))}" ${compared ? 'checked' : ''} ${primary ? 'disabled' : ''}/> ${escapeXml(copy.card.compare)}</label>
      <span class="badge ${badgeClass}">${escapeXml(badge)}</span>
    </div>
    <h3>${escapeXml(name)}</h3>
    <p class="prices">${escapeXml(rateSummary(effective))} <span>${escapeXml(copy.card.perM)}</span></p>
    <p class="tier">${escapeXml(provider)} · ${escapeXml(modelTier(effective))} · ${escapeXml(fill(copy.card.asOf, { date: formatLongDate(model.asOf, state.locale) }))}</p>
    ${published && edited ? `<p class="was">${escapeXml(fill(copy.card.published, { rates: rateSummary(published) }))}</p>` : ''}
    <p class="note">${escapeXml(modelNote(model))}</p>
    <p class="src">${
      model.sourceUrl
        ? `<a href="${escapeXml(model.sourceUrl)}" rel="noopener noreferrer">${escapeXml(sourceText(model))}</a>`
        : escapeXml(sourceText(model))
    }</p>
    ${
      editing
        ? editorFields(state.draft as Draft, Boolean(published))
        : `<div class="actions">
            <button type="button" data-action="edit" data-id="${escapeXml(model.id)}">${escapeXml(copy.card.edit)}</button>
            ${model.verified ? '' : `<button type="button" class="danger" data-action="delete-custom" data-id="${escapeXml(model.id)}">${escapeXml(copy.card.delete)}</button>`}
          </div>`
    }
  </article>`;
}

function editorFields(draft: Draft, canReset: boolean): string {
  const copy = M();
  return `<div class="editor">
    ${draftField('draft-input', 'input', copy.editor.input, draft.input)}
    ${draftField('draft-cached', 'cached', copy.editor.cached, draft.cached)}
    ${draftField('draft-output', 'output', copy.editor.output, draft.output)}
    ${draftField('draft-w5', 'cacheWrite5m', copy.editor.write5, draft.cacheWrite5m)}
    ${draftField('draft-w1', 'cacheWrite1h', copy.editor.write1, draft.cacheWrite1h)}
    <p class="help">${escapeXml(copy.editor.help)}</p>
    ${state.editorCode ? `<p class="msg bad">${escapeXml(moneyText(state.editorCode))}</p>` : ''}
    <div class="actions">
      <button type="button" data-action="save-edit">${escapeXml(copy.editor.save)}</button>
      <button type="button" data-action="cancel-edit">${escapeXml(copy.editor.cancel)}</button>
      ${canReset ? `<button type="button" data-action="reset-edit">${escapeXml(copy.editor.reset)}</button>` : ''}
    </div>
  </div>`;
}

function draftField(id: string, key: keyof Draft, label: string, value: string): string {
  return `<label class="field"><span>${escapeXml(label)}</span><input id="${id}" data-draft="${key}" inputmode="decimal" autocomplete="off" value="${escapeXml(value)}" /></label>`;
}

function addForm(): string {
  const draft = state.addDraft;
  const copy = M();
  return `<form class="editor" id="add-form">
    <h3>${escapeXml(copy.add.title)}</h3>
    <label class="field"><span>${escapeXml(copy.add.name)}</span><input id="add-name" data-add="name" maxlength="60" required value="${escapeXml(draft.name)}" /></label>
    ${addField('add-input', 'input', copy.editor.input, draft.input)}
    ${addField('add-cached', 'cached', copy.editor.cached, draft.cached)}
    ${addField('add-output', 'output', copy.editor.output, draft.output)}
    ${addField('add-w5', 'cacheWrite5m', copy.editor.write5, draft.cacheWrite5m)}
    ${addField('add-w1', 'cacheWrite1h', copy.editor.write1, draft.cacheWrite1h)}
    <p class="help">${escapeXml(copy.add.help)}</p>
    ${state.addCode ? `<p class="msg bad">${escapeXml(addText(state.addCode))}</p>` : ''}
    <div class="actions">
      <button type="button" data-action="save-add">${escapeXml(copy.add.save)}</button>
      <button type="button" data-action="cancel-add">${escapeXml(copy.add.cancel)}</button>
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
      state.jsonCode = '';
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
    state.editorCode = '';
    return;
  }
  const addKey = target.dataset.add;
  if (addKey === 'name' || (addKey && addKey in emptyDraft())) {
    if (addKey === 'name') state.addDraft.name = target.value;
    else state.addDraft[addKey as keyof Draft] = target.value;
    state.addCode = '';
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
  Object.assign(state, sampleState(state.locale));
  state.jsonCode = '';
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
  if (isSampleGuest(state.note)) state.note = '';
  persist();
  render();
}

function applyHeuristic(): void {
  const prompt = state.promptText;
  const completion = state.completionText;
  if (!prompt.trim() && !completion.trim()) {
    flash('heuristicEmpty');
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
  flash('heuristicApplied');
}

function fillExample(name: string): void {
  if (name !== 'openai' && name !== 'anthropic' && name !== 'generic') return;
  state.jsonText = EXAMPLES[name];
  state.openJson = true;
  state.jsonCode = '';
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
        notes.push(...match.notes);
      } else {
        notes.push({ id: 'unknown-model', hint: parsed.modelHint.slice(0, 80) });
      }
    }
    state.extraNotes = notes;
    state.jsonTone = 'ok';
    state.jsonCode = 'family';
    state.jsonFamily = parsed.family;
    persist();
    render();
  } catch (error) {
    state.jsonTone = 'bad';
    if (error instanceof UsageParseError) {
      state.jsonCode = error.code;
      state.jsonField = error.field ?? '';
    } else {
      state.jsonCode = 'other';
    }
    render();
  }
}

function openEditor(id: string): void {
  const built = resolveBuilt(id);
  if (!built) return;
  state.editingId = id;
  state.editorCode = '';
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
    state.editorCode = moneyCode(error);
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
    state.addCode = 'name';
    render();
    return;
  }
  let override: PriceOverride;
  try {
    override = draftToOverride(state.addDraft);
  } catch (error) {
    state.addCode = moneyCode(error);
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
  state.addCode = '';
  state.provider = 'All';
  state.query = '';
  persist();
  render();
}

async function copyReceipt(kind: 'plain' | 'markdown'): Promise<void> {
  const built = current();
  if (!built.ok) return;
  const text = kind === 'plain' ? renderPlain(built.receipt, M()) : renderMarkdown(built.receipt, M());
  try {
    await navigator.clipboard.writeText(text);
    state.fallbackText = '';
    flash(kind === 'plain' ? 'copiedPlain' : 'copiedMd');
  } catch {
    state.fallbackText = text;
    state.selectFallback = true;
    state.statusCode = 'clipboard';
    render();
  }
}

async function downloadSvg(): Promise<void> {
  const built = current();
  if (!built.ok) return;
  state.statusCode = 'preparingSvg';
  render();
  const css = await receiptFontCss();
  const drawn = renderReceiptSvg(built.receipt, M(), css);
  downloadBlob(new Blob([drawn.svg], { type: 'image/svg+xml' }), `${fileStem()}.svg`);
  flash('svgSaved');
}

async function downloadPng(): Promise<void> {
  const built = current();
  if (!built.ok) return;
  state.statusCode = 'drawingPng';
  render();
  try {
    const css = await receiptFontCss();
    const drawn = renderReceiptSvg(built.receipt, M(), css);
    const blob = await svgToPngBlob(drawn.svg, drawn.width, drawn.height);
    downloadBlob(blob, `${fileStem()}.png`);
    flash('pngSaved');
  } catch {
    flash('pngFail');
  }
}

function onClick(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  const button = target.closest('button');
  if (!(button instanceof HTMLButtonElement)) return;
  const action = button.dataset.action;
  if (!action) return;
  if (action === 'locale') {
    const next = button.dataset.locale;
    if (next !== 'en' && next !== 'zh-Hans') return;
    if (next === state.locale) return;
    state.locale = next;
    try {
      writeLocale(localStorage, next);
    } catch {
      // The check still switches for this visit.
    }
    if (isSampleGuest(state.note)) state.note = catalogs[next].sample.guest;
    persist();
    render();
  } else if (action === 'load-sample') loadSample();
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
    state.addCode = '';
    render();
  } else if (action === 'cancel-add') {
    state.adding = false;
    state.addCode = '';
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
