import { lineDetail, priceTokens, type PricedLine } from './cost';
import { formatCheckNo, formatLongDate, isIsoDate } from './dates';
import { escapeXml } from './escape';
import { HEURISTIC_LABEL } from './estimate';
import { formatMicroUsd } from './money';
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
  extraNotes: string[];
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
  mark: '' | 'EDITED' | 'UNVERIFIED';
  amount: string;
  delta: string;
  direction: 'more' | 'less' | 'same';
}

export interface Receipt {
  checkNo: string;
  dateLabel: string;
  guest: string;
  modelName: string;
  mark: '' | 'EDITED' | 'UNVERIFIED';
  tier: string;
  lines: ReceiptLine[];
  total: string;
  totalMicro: bigint;
  compares: ReceiptCompare[];
  footnotes: string[];
}

const ORIGIN_LABEL: Record<keyof TokenCounts, string> = {
  input: 'cache-miss input',
  cached: 'cache-hit input',
  output: 'output',
  cacheWrite5m: '5-minute cache writes',
  cacheWrite1h: '1-hour cache writes',
};

export const INVOICE_NOTE =
  'Estimate, not a provider invoice, and not a charge. Anything not printed as its own line — tool calls, taxes, regional uplifts, batch, fast, or cache storage — is outside this check.';

export const ROUND_NOTE =
  'Each line rounds half-up to the nearest micro-dollar. The total is the sum of those lines.';

export function formatDelta(delta: bigint): { text: string; direction: 'more' | 'less' | 'same' } {
  if (delta === 0n) return { text: 'Same total as this check', direction: 'same' };
  if (delta > 0n) return { text: `${formatMicroUsd(delta)} more than this check`, direction: 'more' };
  return { text: `${formatMicroUsd(-delta)} less than this check`, direction: 'less' };
}

function toLine(line: PricedLine): ReceiptLine {
  return {
    label: line.label,
    tokens: line.tokens,
    rate: line.rateMicro == null ? null : formatMicroUsd(line.rateMicro),
    detail: lineDetail(line),
    amount: line.excluded ? '—' : formatMicroUsd(line.costMicro),
    excluded: line.excluded,
  };
}

function sourceFootnote(models: BuiltModel[]): string {
  const labels = [...new Set(models.map((model) => model.spec.sourceLabel || 'this browser'))];
  const dates = [...new Set(models.map((model) => (isIsoDate(model.spec.asOf) ? formatLongDate(model.spec.asOf) : model.spec.asOf)))];
  let text = `Prices as of ${dates.join(', ')}. Source: ${labels.join('; ')}.`;
  if (models.some((model) => model.edited)) {
    text += ' At least one rate was then edited on this device.';
  }
  if (models.some((model) => !model.spec.verified)) {
    text += ' An unverified row was typed on this device and is not a published price.';
  }
  return text;
}

export function buildReceipt(input: BuildReceiptInput): Receipt {
  const primaryPriced = priceTokens(input.counts, ratesOf(input.primary.spec));
  const lines = primaryPriced.lines.map(toLine);
  const compares: ReceiptCompare[] = input.compares.map((model) => {
    const priced = priceTokens(input.counts, ratesOf(model.spec));
    const delta = formatDelta(priced.totalMicro - primaryPriced.totalMicro);
    return {
      name: model.spec.name,
      mark: rateMark(model.spec.verified, model.edited),
      amount: formatMicroUsd(priced.totalMicro),
      delta: delta.text,
      direction: delta.direction,
    };
  });

  const footnotes: string[] = [INVOICE_NOTE, ROUND_NOTE];
  const heuristicFields = (Object.keys(input.origins) as (keyof TokenCounts)[])
    .filter((key) => input.origins[key] === 'heuristic' && input.counts[key] > 0)
    .map((key) => ORIGIN_LABEL[key]);
  if (heuristicFields.length > 0) {
    footnotes.push(`${heuristicFields.join(', ')}: ${HEURISTIC_LABEL}`);
  }
  if (input.reasoningTokens != null && input.reasoningTokens > 0) {
    footnotes.push(
      `Output includes ${formatTokens(input.reasoningTokens)} reasoning tokens. They are already inside the output count and were not added again.`,
    );
  }
  if (lines.some((line) => line.excluded)) {
    footnotes.push('A line with no rate was left off the total.');
  }
  for (const note of input.extraNotes) {
    if (note.trim()) footnotes.push(note.trim());
  }
  if (input.compares.length > 0) {
    footnotes.push('Comparison rows use these same token counts at each row’s own rates.');
  }
  footnotes.push(sourceFootnote([input.primary, ...input.compares]));

  const guest = input.guest.trim().slice(0, 80) || 'Walk-in';
  return {
    checkNo: formatCheckNo(input.isoDate),
    dateLabel: formatLongDate(input.isoDate),
    guest,
    modelName: input.primary.spec.name,
    mark: rateMark(input.primary.spec.verified, input.primary.edited),
    tier: input.primary.spec.tier,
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

function wrapPlain(text: string): string[] {
  return wrapText(text, COL);
}

export function renderPlain(receipt: Receipt): string {
  const rule = '='.repeat(COL);
  const thin = '-'.repeat(COL);
  const lines = [
    rule,
    center('token-tab'),
    center('GUEST CHECK'),
    center(`No. ${receipt.checkNo}`),
    center(receipt.dateLabel),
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
  lines.push(thin, splitLine('TOTAL', receipt.total));
  if (receipt.compares.length > 0) {
    lines.push(thin, 'WHAT THIS WOULD HAVE COST');
    for (const compare of receipt.compares) {
      const name = compare.mark ? `${compare.name} [${compare.mark}]` : compare.name;
      lines.push(splitLine(name, compare.amount));
      lines.push(`  ${compare.delta}`);
    }
  }
  lines.push(thin);
  for (const note of receipt.footnotes) {
    lines.push(...wrapPlain(note), '');
  }
  lines.push(center('not an invoice'), rule);
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n')}\n`;
}

function mdCell(value: string): string {
  return value.replace(/\|/g, '/').replace(/\r?\n/g, ' ');
}

export function renderMarkdown(receipt: Receipt): string {
  const mark = receipt.mark ? ` (${receipt.mark})` : '';
  const rows = receipt.lines
    .map(
      (line) =>
        `| ${mdCell(line.label)} | ${formatTokens(line.tokens)} | ${line.rate ?? '—'} | ${line.amount} |`,
    )
    .join('\n');
  const compares =
    receipt.compares.length === 0
      ? ''
      : [
          '',
          '## What this would have cost',
          '',
          '| Model | Total | Against this check |',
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
    `Guest check ${receipt.checkNo} · ${receipt.dateLabel}`,
    '',
    `**${mdCell(receipt.modelName)}**${mark}`,
    '',
    receipt.tier,
    '',
    receipt.guest,
    '',
    '| Line | Tokens | USD / 1M | Amount |',
    '| --- | ---: | ---: | ---: |',
    rows,
    '',
    `**Total ${receipt.total}**`,
    compares,
    '',
    notes,
    '',
    'Not an invoice.',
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
  const family = options.mono
    ? "JetBrains Mono, 'Liberation Mono', ui-monospace, monospace"
    : "Fraunces, 'Liberation Serif', Georgia, serif";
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

export function renderReceiptSvg(receipt: Receipt, fontCss = ''): { svg: string; width: number; height: number } {
  const body: string[] = [];
  let y = 46;
  body.push(
    svgText({
      x: CENTER,
      y,
      text: 'GUEST CHECK',
      size: 12,
      weight: 500,
      mono: true,
      anchor: 'middle',
      fill: '#3f2e24',
      spacing: '0.28em',
    }),
  );
  y += 40;
  body.push(svgText({ x: CENTER, y, text: 'token-tab', size: 46, weight: 700, anchor: 'middle' }));
  y += 26;
  body.push(
    svgText({
      x: CENTER,
      y,
      text: `No. ${receipt.checkNo}   ·   ${receipt.dateLabel}`,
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
  for (const line of wrapText(receipt.modelName, 32)) {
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
    body.push(svgText({ x: LEFT, y, text: line.label.toUpperCase(), size: 13, weight: 500, mono: true }));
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
  body.push(svgText({ x: LEFT, y, text: 'TOTAL', size: 13, weight: 500, mono: true, spacing: '0.16em', fill: '#3f2e24' }));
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
        text: 'WHAT THIS WOULD HAVE COST',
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
    for (const line of wrapText(note, 58)) {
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
      text: 'token-tab   ·   not an invoice',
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
  const stamp = `
    <g transform="rotate(-14 438 78)">
      <rect x="368" y="58" width="132" height="40" fill="none" stroke="#b43324" stroke-width="2"/>
      <text x="434" y="84" text-anchor="middle" style="font-family: Fraunces, 'Liberation Serif', Georgia, serif; font-size: 16px; font-weight: 700; letter-spacing: 0.16em; fill: #b43324;">ESTIMATE</text>
    </g>`;
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg id="receipt" xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}">
  <title id="tt-title">token-tab guest check ${escapeXml(receipt.checkNo)}, total ${escapeXml(receipt.total)}</title>
  <desc id="tt-desc">${escapeXml(`${receipt.modelName}. ${receipt.total}. ${INVOICE_NOTE}`)}</desc>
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

export function renderErrorSvg(message: string): { svg: string; width: number; height: number } {
  const receipt: Receipt = {
    checkNo: '----',
    dateLabel: 'Undated',
    guest: 'The order needs a fix',
    modelName: 'No check yet',
    mark: '',
    tier: message,
    lines: [],
    total: '$0.00',
    totalMicro: 0n,
    compares: [],
    footnotes: [INVOICE_NOTE],
  };
  return renderReceiptSvg(receipt);
}
