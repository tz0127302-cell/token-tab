import { priceTokens, type PricedLine } from './cost';
import { formatCheckNo, formatLongDate, isIsoDate } from './dates';
import { escapeXml } from './escape';
import { fill } from './i18n/catalog';
import type { Messages } from './i18n/en';
import type { Locale } from './i18n/locale';
import { formatMicroUsd } from './money';
import type { NoteCode } from './notes';
import { rateMark, ratesOf, type ModelSpec } from './pricebook';
import { formatTokens, type TokenCounts, type TokenOrigins } from './tokens';

export interface BuiltModel {
  spec: ModelSpec;
  edited: boolean;
}

export interface BuildReceiptInput {
  counts: TokenCounts;
  origins: TokenOrigins;
  guest: string;
  isoDate: string;
  primary: BuiltModel;
  compares: BuiltModel[];
  reasoningTokens: number | null;
  extraNotes: NoteCode[];
}

export interface ReceiptLine {
  label: string;
  tokens: number;
  rate: string | null;
  detail: string;
  amount: string;
  excluded: boolean;
}

export interface ReceiptCompare {
  name: string;
  mark: string;
  amount: string;
  delta: string;
  direction: 'more' | 'less' | 'same';
}

export interface Receipt {
  checkNo: string;
  dateLabel: string;
  guest: string;
  modelName: string;
  mark: string;
  tier: string;
  lines: ReceiptLine[];
  total: string;
  totalMicro: bigint;
  compares: ReceiptCompare[];
  footnotes: string[];
}

function markLabel(code: '' | 'EDITED' | 'UNVERIFIED', m: Messages): string {
  if (code === 'EDITED') return m.card.edited;
  if (code === 'UNVERIFIED') return m.card.unverified;
  return '';
}

function localeOf(m: Messages): Locale {
  return m.locale === 'zh-Hans' ? 'zh-Hans' : 'en';
}

function modelCopy(spec: ModelSpec, m: Messages): { name: string; tier: string; source: string } {
  if (!spec.verified) {
    return { name: spec.name, tier: m.custom.tier, source: m.custom.source };
  }
  const row = (m.models as Record<string, { name: string; tier: string; note: string } | undefined>)[spec.id];
  return {
    name: row?.name ?? spec.name,
    tier: row?.tier ?? spec.tier,
    source: spec.sourceLabel || m.custom.source,
  };
}

export function formatDelta(delta: bigint, m: Messages): { text: string; direction: 'more' | 'less' | 'same' } {
  if (delta === 0n) return { text: m.receipt.same, direction: 'same' };
  if (delta > 0n) return { text: fill(m.receipt.more, { amount: formatMicroUsd(delta) }), direction: 'more' };
  return { text: fill(m.receipt.less, { amount: formatMicroUsd(-delta) }), direction: 'less' };
}

function lineLabel(key: PricedLine['key'], m: Messages): string {
  if (key === 'input') return m.receipt.lines.input;
  if (key === 'cached') return m.receipt.lines.cached;
  if (key === 'output') return m.receipt.lines.output;
  if (key === 'cacheWrite5m') return m.receipt.lines.write5;
  return m.receipt.lines.write1;
}

function linePhrase(line: PricedLine, m: Messages): string {
  const tokens = formatTokens(line.tokens);
  if (line.rateMicro == null) {
    if (line.tokens > 0) {
      if (line.key === 'input') return m.receipt.detail.missingInput;
      if (line.key === 'cached') return m.receipt.detail.missingCached;
      if (line.key === 'output') return m.receipt.detail.missingOutput;
      if (line.key === 'cacheWrite5m') return m.receipt.detail.missingWrite5;
      return m.receipt.detail.missingWrite1;
    }
    return fill(m.receipt.detail.none, { tokens });
  }
  return fill(m.receipt.detail.rate, { tokens, rate: formatMicroUsd(line.rateMicro) });
}

function toLine(line: PricedLine, m: Messages): ReceiptLine {
  return {
    label: lineLabel(line.key, m),
    tokens: line.tokens,
    rate: line.rateMicro == null ? null : formatMicroUsd(line.rateMicro),
    detail: linePhrase(line, m),
    amount: line.excluded ? '—' : formatMicroUsd(line.costMicro),
    excluded: line.excluded,
  };
}

function sourceFootnote(models: BuiltModel[], m: Messages): string {
  const labels = [...new Set(models.map((model) => modelCopy(model.spec, m).source))];
  const dates = [
    ...new Set(models.map((model) => (isIsoDate(model.spec.asOf) ? formatLongDate(model.spec.asOf, localeOf(m)) : model.spec.asOf))),
  ];
  let text = fill(m.receipt.source, { dates: dates.join(', '), sources: labels.join('; ') });
  if (models.some((model) => model.edited)) text += m.receipt.sourceEdited;
  if (models.some((model) => !model.spec.verified)) text += m.receipt.sourceUnverified;
  return text;
}

function originLabel(key: keyof TokenCounts, m: Messages): string {
  if (key === 'input') return m.notes.originInput;
  if (key === 'cached') return m.notes.originCached;
  if (key === 'output') return m.notes.originOutput;
  if (key === 'cacheWrite5m') return m.notes.originWrite5;
  return m.notes.originWrite1;
}

export function renderNote(note: NoteCode, m: Messages, models: readonly ModelSpec[]): string {
  if (note.id === 'cache-disagree') return m.notes.cacheDisagree;
  if (note.id === 'cache-5m') return m.notes.cache5m;
  if (note.id === 'generic-cache') return m.notes.genericCache;
  if (note.id === 'haiku-long') return m.notes.haikuLong;
  if (note.id === 'deepseek-offpeak') return m.notes.deepseekOffpeak;
  if (note.id === 'unknown-model') return fill(m.notes.unknownModel, { hint: note.hint });
  const spec = models.find((model) => model.id === note.modelId);
  const name = spec ? modelCopy(spec, m).name : note.modelId;
  return fill(m.notes.selected, { name });
}

export function buildReceipt(input: BuildReceiptInput, m: Messages): Receipt {
  const locale = localeOf(m);
  const primaryCopy = modelCopy(input.primary.spec, m);
  const primaryPriced = priceTokens(input.counts, ratesOf(input.primary.spec));
  const lines = primaryPriced.lines.map((line) => toLine(line, m));
  const compares: ReceiptCompare[] = input.compares.map((model) => {
    const priced = priceTokens(input.counts, ratesOf(model.spec));
    const delta = formatDelta(priced.totalMicro - primaryPriced.totalMicro, m);
    const copy = modelCopy(model.spec, m);
    return {
      name: copy.name,
      mark: markLabel(rateMark(model.spec.verified, model.edited), m),
      amount: formatMicroUsd(priced.totalMicro),
      delta: delta.text,
      direction: delta.direction,
    };
  });

  const footnotes: string[] = [m.receipt.invoice, m.receipt.round];
  const heuristicFields = (Object.keys(input.origins) as (keyof TokenCounts)[])
    .filter((key) => input.origins[key] === 'heuristic' && input.counts[key] > 0)
    .map((key) => originLabel(key, m));
  if (heuristicFields.length > 0) {
    footnotes.push(fill(m.receipt.heuristicLead, { fields: heuristicFields.join(', '), detail: m.receipt.heuristicDetail }));
  }
  if (input.reasoningTokens != null && input.reasoningTokens > 0) {
    footnotes.push(fill(m.receipt.reasoning, { count: formatTokens(input.reasoningTokens) }));
  }
  if (lines.some((line) => line.excluded)) footnotes.push(m.receipt.excluded);
  const known = [input.primary.spec, ...input.compares.map((model) => model.spec)];
  for (const note of input.extraNotes) footnotes.push(renderNote(note, m, known));
  if (input.compares.length > 0) footnotes.push(m.receipt.compareNote);
  footnotes.push(sourceFootnote([input.primary, ...input.compares], m));

  const guest = input.guest.trim().slice(0, 80) || m.receipt.walkIn;
  const mark = markLabel(rateMark(input.primary.spec.verified, input.primary.edited), m);
  return {
    checkNo: formatCheckNo(input.isoDate),
    dateLabel: isIsoDate(input.isoDate) ? formatLongDate(input.isoDate, locale) : m.receipt.undated,
    guest,
    modelName: primaryCopy.name,
    mark,
    tier: primaryCopy.tier,
    lines,
    total: formatMicroUsd(primaryPriced.totalMicro),
    totalMicro: primaryPriced.totalMicro,
    compares,
    footnotes,
  };
}

const COL = 46;

function center(text: string): string {
  if (text.length >= COL) return text;
  const pad = Math.floor((COL - text.length) / 2);
  return `${' '.repeat(pad)}${text}`;
}

function splitLine(left: string, right: string): string {
  if (left.length + right.length + 1 <= COL) {
    return `${left}${' '.repeat(COL - left.length - right.length)}${right}`;
  }
  return `${left}\n${right.padStart(COL)}`;
}

function wrapFor(text: string, latinMax: number): string[] {
  const max = /[\u3400-\u9fff]/.test(text) ? Math.max(12, Math.round(latinMax * 0.46)) : latinMax;
  return wrapText(text, max);
}

export function renderPlain(receipt: Receipt, m: Messages): string {
  const rule = '='.repeat(COL);
  const thin = '-'.repeat(COL);
  const lines = [
    rule,
    center('token-tab'),
    center(m.receipt.plainGuest),
    center(fill(m.receipt.numberLine, { no: receipt.checkNo, date: receipt.dateLabel })),
    center(receipt.guest),
    thin,
    receipt.modelName,
  ];
  if (receipt.mark) lines.push(receipt.mark);
  lines.push(receipt.tier, thin);

  for (const line of receipt.lines) {
    lines.push(splitLine(line.label, line.amount));
    lines.push(`  ${line.detail}`);
  }
  lines.push(thin, splitLine(m.receipt.total, receipt.total));
  if (receipt.compares.length > 0) {
    lines.push(thin, m.receipt.wouldCost);
    for (const compare of receipt.compares) {
      const name = compare.mark ? `${compare.name} [${compare.mark}]` : compare.name;
      lines.push(splitLine(name, compare.amount));
      lines.push(`  ${compare.delta}`);
    }
  }
  lines.push(thin);
  for (const note of receipt.footnotes) {
    lines.push(...wrapFor(note, COL), '');
  }
  lines.push(center(m.receipt.notInvoice), rule);
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n')}\n`;
}

function mdCell(value: string): string {
  return value.replace(/\|/g, '/').replace(/\r?\n/g, ' ');
}

export function renderMarkdown(receipt: Receipt, m: Messages): string {
  const mark = receipt.mark ? ` (${receipt.mark})` : '';
  const [lineCol, tokenCol, rateCol, amountCol] = m.receipt.mdCols.split(' | ');
  const rows = receipt.lines
    .map(
      (line) =>
        `| ${mdCell(line.label)} | ${formatTokens(line.tokens)} | ${line.rate ?? '—'} | ${line.amount} |`,
    )
    .join('\n');
  const [modelCol, totalCol, againstCol] = m.receipt.mdCompareCols.split(' | ');
  const compares =
    receipt.compares.length === 0
      ? ''
      : [
          '',
          `## ${m.receipt.mdCompare}`,
          '',
          `| ${modelCol} | ${totalCol} | ${againstCol} |`,
          '| --- | ---: | --- |',
          ...receipt.compares.map((compare) => {
            const name = compare.mark ? `${compare.name} (${compare.mark})` : compare.name;
            return `| ${mdCell(name)} | ${compare.amount} | ${mdCell(compare.delta)} |`;
          }),
        ].join('\n');
  const notes = receipt.footnotes.map((note) => `> ${note}`).join('\n>\n');
  return [
    '# token-tab',
    '',
    fill(m.receipt.mdGuest, { no: receipt.checkNo, date: receipt.dateLabel }),
    '',
    `**${mdCell(receipt.modelName)}**${mark}`,
    '',
    receipt.tier,
    '',
    receipt.guest,
    '',
    `| ${lineCol} | ${tokenCol} | ${rateCol} | ${amountCol} |`,
    '| --- | ---: | ---: | ---: |',
    rows,
    '',
    `**${fill(m.receipt.mdTotal, { total: receipt.total })}**`,
    compares,
    '',
    notes,
    '',
    m.receipt.mdNotInvoice,
    '',
  ].join('\n');
}

export function wrapText(text: string, maxChars: number): string[] {
  const max = Math.max(8, maxChars);
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';
  const pushWord = (word: string) => {
    const pieces: string[] = [];
    if (word.length <= max) pieces.push(word);
    else {
      for (let index = 0; index < word.length; index += max) pieces.push(word.slice(index, index + max));
    }
    for (const piece of pieces) {
      const next = current ? `${current} ${piece}` : piece;
      if (next.length > max && current) {
        lines.push(current);
        current = piece;
      } else {
        current = next;
      }
    }
  };
  for (const word of words) pushWord(word);
  if (current) lines.push(current);
  return lines;
}

const WIDTH = 520;
const LEFT = 48;
const RIGHT = 484;
const CENTER = 236;

function svgText(options: {
  x: number;
  y: number;
  text: string;
  size: number;
  weight?: number;
  italic?: boolean;
  anchor?: 'start' | 'middle' | 'end';
  fill?: string;
  mono?: boolean;
  spacing?: string;
}): string {
  const family = options.mono ? MONO : FONT;
  const style = [
    `font-family: ${family}`,
    `font-size: ${options.size}px`,
    `font-weight: ${options.weight ?? 400}`,
    `font-style: ${options.italic ? 'italic' : 'normal'}`,
    `fill: ${options.fill ?? '#1c140e'}`,
    options.spacing ? `letter-spacing: ${options.spacing}` : '',
  ]
    .filter(Boolean)
    .join('; ');
  return `<text x="${options.x}" y="${options.y}" text-anchor="${options.anchor ?? 'start'}" style="${style}">${escapeXml(options.text)}</text>`;
}

function rule(y: number, dashed = false): string {
  const dash = dashed ? ' stroke-dasharray="1.5 4"' : '';
  return `<line x1="${LEFT}" y1="${y}" x2="${RIGHT}" y2="${y}" stroke="#1c140e" stroke-width="${dashed ? 1 : 1.4}"${dash}/>`;
}

const FONT = "Fraunces, 'Noto Sans CJK SC', 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', 'WenQuanYi Micro Hei', 'Droid Sans Fallback', 'Liberation Serif', Georgia, serif";
const MONO = "'JetBrains Mono', 'Noto Sans CJK SC', 'Noto Sans SC', 'WenQuanYi Micro Hei Mono', 'PingFang SC', 'Microsoft YaHei', ui-monospace, monospace";

export function renderReceiptSvg(receipt: Receipt, m: Messages, fontCss = ''): { svg: string; width: number; height: number } {
  const body: string[] = [];
  let y = 46;
  body.push(
    svgText({
      x: CENTER,
      y,
      text: m.receipt.guestCheck,
      size: 12,
      weight: 500,
      mono: true,
      anchor: 'middle',
      fill: '#3f2e24',
      spacing: /[\u3400-\u9fff]/.test(m.receipt.guestCheck) ? '0.12em' : '0.28em',
    }),
  );
  y += 40;
  body.push(svgText({ x: CENTER, y, text: 'token-tab', size: 46, weight: 700, anchor: 'middle' }));
  y += 26;
  body.push(
    svgText({
      x: CENTER,
      y,
      text: fill(m.receipt.numberLine, { no: receipt.checkNo, date: receipt.dateLabel }),
      size: 16,
      italic: true,
      anchor: 'middle',
      fill: '#3d2c22',
    }),
  );
  y += 22;
  body.push(svgText({ x: CENTER, y, text: receipt.guest, size: 14, anchor: 'middle', fill: '#3f2e24' }));
  y += 18;
  body.push(rule(y), rule(y + 4));
  y += 32;
  for (const line of wrapFor(receipt.modelName, 32)) {
    body.push(svgText({ x: LEFT, y, text: line, size: 22, weight: 600 }));
    y += 28;
  }
  if (receipt.mark) {
    body.push(
      svgText({
        x: RIGHT,
        y,
        text: receipt.mark,
        size: 11,
        weight: 500,
        mono: true,
        anchor: 'end',
        fill: '#9d2c22',
        spacing: '0.12em',
      }),
    );
    y += 8;
  }
  body.push(svgText({ x: LEFT, y, text: receipt.tier, size: 12, mono: true, fill: '#3f2e24' }));
  y += 16;
  body.push(rule(y, true));
  y += 22;
  for (const line of receipt.lines) {
    const shown = localeOf(m) === 'en' ? line.label.toUpperCase() : line.label;
    body.push(svgText({ x: LEFT, y, text: shown, size: 13, weight: 500, mono: true }));
    body.push(
      svgText({
        x: RIGHT,
        y,
        text: line.amount,
        size: 13,
        weight: 500,
        mono: true,
        anchor: 'end',
        fill: line.excluded ? '#9d2c22' : '#1c140e',
      }),
    );
    y += 16;
    body.push(svgText({ x: LEFT, y, text: line.detail, size: 11, mono: true, fill: '#3f2e24' }));
    y += 22;
  }
  body.push(rule(y), rule(y + 4));
  y += 28;
  body.push(svgText({ x: LEFT, y, text: m.receipt.total, size: 13, weight: 500, mono: true, spacing: '0.16em', fill: '#3f2e24' }));
  y += 42;
  body.push(svgText({ x: RIGHT, y, text: receipt.total, size: 36, italic: true, weight: 700, anchor: 'end' }));
  y += 18;
  if (receipt.compares.length > 0) {
    body.push(rule(y, true));
    y += 24;
    body.push(
      svgText({
        x: LEFT,
        y,
        text: m.receipt.wouldCost,
        size: 12,
        weight: 500,
        mono: true,
        spacing: '0.08em',
        fill: '#3f2e24',
      }),
    );
    y += 22;
    for (const compare of receipt.compares) {
      const name = compare.mark ? `${compare.name}  ${compare.mark}` : compare.name;
      body.push(svgText({ x: LEFT, y, text: name, size: 14, weight: 600 }));
      body.push(svgText({ x: RIGHT, y, text: compare.amount, size: 14, weight: 500, mono: true, anchor: 'end' }));
      y += 16;
      const fill = compare.direction === 'less' ? '#145c38' : compare.direction === 'more' ? '#9d2c22' : '#6a5344';
      body.push(svgText({ x: LEFT, y, text: compare.delta, size: 11, mono: true, fill }));
      y += 20;
    }
  }
  body.push(rule(y, true));
  y += 20;
  for (const note of receipt.footnotes) {
    for (const line of wrapFor(note, 58)) {
      body.push(svgText({ x: LEFT, y, text: line, size: 11, fill: '#3a2b22' }));
      y += 15;
    }
    y += 6;
  }
  y += 8;
  body.push(
    svgText({
      x: CENTER,
      y,
      text: m.receipt.footer,
      size: 11,
      mono: true,
      anchor: 'middle',
      fill: '#3f2e24',
      spacing: '0.08em',
    }),
  );
  y += 28;
  const height = y;
  const safeCss = fontCss.replace(/<\/style/gi, '<\\/style');
  const style = safeCss ? `<style>${safeCss}</style>` : '';
  const stampWide = m.receipt.stamp.length > 3;
  const stamp = `
    <g transform="rotate(-14 ${stampWide ? 438 : 452} 78)">
      <rect x="${stampWide ? 368 : 408}" y="58" width="${stampWide ? 132 : 88}" height="40" fill="none" stroke="#b43324" stroke-width="2"/>
      <text x="${stampWide ? 434 : 452}" y="84" text-anchor="middle" style="font-family: ${FONT}; font-size: 16px; font-weight: 700; letter-spacing: ${stampWide ? '0.16em' : '0.2em'}; fill: #b43324;">${escapeXml(m.receipt.stamp)}</text>
    </g>`;
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg id="receipt" xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}">
  <title id="tt-title">${escapeXml(fill(m.receipt.svgTitle, { no: receipt.checkNo, total: receipt.total }))}</title>
  <desc id="tt-desc">${escapeXml(`${receipt.modelName}. ${receipt.total}. ${m.receipt.invoice}`)}</desc>
  ${style}
  <rect width="${WIDTH}" height="${height}" fill="#f3ead7"/>
  <pattern id="tt-lines" width="8" height="28" patternUnits="userSpaceOnUse">
    <line x1="0" y1="27" x2="8" y2="27" stroke="#1c140e" stroke-opacity="0.045" stroke-width="1"/>
  </pattern>
  <rect width="${WIDTH}" height="${height}" fill="url(#tt-lines)"/>
  <rect x="12" y="12" width="${WIDTH - 24}" height="${height - 24}" fill="none" stroke="#1c140e" stroke-opacity="0.22"/>
  <line x1="30" y1="20" x2="30" y2="${height - 20}" stroke="#b43324" stroke-width="1.25" stroke-opacity="0.85"/>
  <line x1="18" y1="8" x2="${WIDTH - 18}" y2="8" stroke="#1c140e" stroke-width="1" stroke-dasharray="1.5 5" stroke-opacity="0.55"/>
  <line x1="18" y1="${height - 8}" x2="${WIDTH - 18}" y2="${height - 8}" stroke="#1c140e" stroke-width="1" stroke-dasharray="1.5 5" stroke-opacity="0.55"/>
  ${stamp}
  ${body.join('\n')}
</svg>`;
  return { svg, width: WIDTH, height };
}

export function renderErrorSvg(message: string, m: Messages): { svg: string; width: number; height: number } {
  const receipt: Receipt = {
    checkNo: '----',
    dateLabel: m.receipt.undated,
    guest: m.receipt.orderFix,
    modelName: m.receipt.noCheck,
    mark: '',
    tier: message,
    lines: [],
    total: '$0.00',
    totalMicro: 0n,
    compares: [],
    footnotes: [m.receipt.invoice],
  };
  return renderReceiptSvg(receipt, m);
}
