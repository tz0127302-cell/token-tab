import { describe, expect, it } from 'vitest';
import { formatMicroUsd } from '../src/money';
import { PRICEBOOK, applyOverride } from '../src/pricebook';
import { en } from '../src/i18n/en';
import {
  buildReceipt,
  formatDelta,
  renderMarkdown,
  renderPlain,
  renderReceiptSvg,
} from '../src/receipt';
import { SAMPLE_COMPARE, SAMPLE_COUNTS, SAMPLE_GUEST, SAMPLE_PRIMARY } from '../src/sample';
import { typedOrigins, type TokenOrigins } from '../src/tokens';

function model(id: string) {
  const spec = PRICEBOOK.find((row) => row.id === id);
  if (!spec) throw new Error(id);
  return { spec, edited: false };
}

describe('receipt', () => {
  const origins: TokenOrigins = typedOrigins();
  const receipt = buildReceipt({
    counts: SAMPLE_COUNTS,
    origins,
    guest: SAMPLE_GUEST,
    isoDate: '2026-11-28',
    primary: model(SAMPLE_PRIMARY),
    compares: SAMPLE_COMPARE.map((id) => model(id)),
    reasoningTokens: null,
    extraNotes: [],
  }, en);

  it('totals the sample and says what the other models would have cost', () => {
    expect(receipt.total).toBe('$0.003237');
    expect(receipt.totalMicro).toBe(3_237n);
    expect(receipt.checkNo).toBe('1128');
    expect(receipt.dateLabel).toBe('28 Nov 2026');
    expect(receipt.compares.map((row) => row.amount)).toEqual(['$0.0572', '$0.0572', '$0.0429']);
    expect(receipt.compares[0]?.delta).toBe(`${formatMicroUsd(53_963n)} more than this check`);
    expect(receipt.footnotes.join('\n')).toContain(en.receipt.invoice);
    expect(receipt.footnotes.join('\n')).toMatch(/half-up/);
  });

  it('labels a heuristic and never calls it a bill', () => {
    const heuristic = buildReceipt({
      counts: { input: 3, cached: 0, output: 1, cacheWrite5m: 0, cacheWrite1h: 0 },
      origins: { ...origins, input: 'heuristic', output: 'heuristic' },
      guest: '<script>',
      isoDate: '2026-11-28',
      primary: model('openai-gpt-6.2-sol'),
      compares: [],
      reasoningTokens: 12,
      extraNotes: [],
    }, en);
    const text = heuristic.footnotes.join(' ');
    expect(text).toMatch(/not a billing count/);
    expect(text).toMatch(/tokenizer/);
    expect(text).toMatch(/cache-miss input/);
    expect(text).toMatch(/12 reasoning tokens/);
    const svg = renderReceiptSvg(heuristic, en).svg;
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;');
    expect(svg).toContain('ESTIMATE');
    expect(svg).toContain(heuristic.total);
  });

  it('marks an edited rate and an unverified row', () => {
    const published = model('openai-gpt-4o-mini');
    const edited = applyOverride(published.spec, {
      input: '9',
      cached: '1',
      output: '9',
      cacheWrite5m: null,
      cacheWrite1h: null,
    });
    const custom = {
      spec: {
        ...published.spec,
        id: 'custom-local',
        name: 'Desk model',
        verified: false,
        sourceLabel: 'This browser',
        sourceUrl: '',
        note: 'Typed on this device. Not a published price.',
      },
      edited: false,
    };
    const editedReceipt = buildReceipt({
      counts: SAMPLE_COUNTS,
      origins,
      guest: '',
      isoDate: 'not-a-date',
      primary: { spec: edited.spec, edited: edited.edited },
      compares: [custom],
      reasoningTokens: null,
      extraNotes: [],
    }, en);
    expect(editedReceipt.mark).toBe('EDITED');
    expect(editedReceipt.guest).toBe('Walk-in');
    expect(editedReceipt.dateLabel).toBe('Undated');
    expect(editedReceipt.compares[0]?.mark).toBe('UNVERIFIED');
    expect(editedReceipt.footnotes.join(' ')).toMatch(/edited on this device/);
    expect(editedReceipt.footnotes.join(' ')).toMatch(/not a published price/);
    const plain = renderPlain(editedReceipt, en);
    const markdown = renderMarkdown(editedReceipt, en);
    expect(plain).toContain('TOTAL');
    expect(plain).toContain(editedReceipt.total);
    expect(plain.toLowerCase()).toContain('not an invoice');
    expect(markdown).toContain(`**Total ${editedReceipt.total}**`);
    expect(markdown).toContain('Desk model');
  });

  it('formats a cheaper comparison as less', () => {
    expect(formatDelta(0n, en)).toEqual({ text: 'Same total as this check', direction: 'same' });
    expect(formatDelta(-2n, en).direction).toBe('less');
    expect(formatDelta(-2n, en).text).toBe('$0.000002 less than this check');
  });

  it('leaves a missing cache-write rate off the total', () => {
    const receiptWithWrite = buildReceipt({
      counts: { ...SAMPLE_COUNTS, cacheWrite5m: 100 },
      origins,
      guest: 'Walk-in',
      isoDate: '2026-11-28',
      primary: model('deepseek-flash-offpeak'),
      compares: [],
      reasoningTokens: null,
      extraNotes: [],
    }, en);
    const write = receiptWithWrite.lines.find((line) => line.label.includes('5 min'));
    expect(write?.excluded).toBe(true);
    expect(write?.amount).toBe('—');
    expect(receiptWithWrite.totalMicro).toBe(3_237n);
    expect(receiptWithWrite.footnotes.join(' ')).toMatch(/left off the total/);
  });
});
