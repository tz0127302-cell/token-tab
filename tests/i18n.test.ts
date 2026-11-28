import { describe, expect, it } from 'vitest';
import { leafPaths } from '../src/i18n/catalog';
import { en } from '../src/i18n/en';
import { zhHans } from '../src/i18n/zh-Hans';
import { readSavedLocale, resolveLocale, writeLocale, type LocaleStorage } from '../src/i18n/locale';
import { PRICEBOOK } from '../src/pricebook';
import { buildReceipt, renderPlain, renderReceiptSvg } from '../src/receipt';
import { SAMPLE_COMPARE, SAMPLE_COUNTS, SAMPLE_PRIMARY } from '../src/sample';
import { typedOrigins } from '../src/tokens';

function memory(): LocaleStorage & { dump(): Map<string, string> } {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    dump: () => values,
  };
}

describe('locales', () => {
  it('uses the same keys in English and Simplified Chinese', () => {
    const english = leafPaths(en).map((path) => path.join('\0')).sort();
    const chinese = leafPaths(zhHans).map((path) => path.join('\0')).sort();
    expect(chinese).toEqual(english);
    const englishValues = english.map((path) => read(en, path.split('\0')));
    const chineseValues = chinese.map((path) => read(zhHans, path.split('\0')));
    expect(englishValues.every((value) => value.trim().length > 0)).toBe(true);
    expect(chineseValues.every((value) => value.trim().length > 0)).toBe(true);
  });

  it('covers every published model in both catalogs', () => {
    for (const model of PRICEBOOK) {
      expect(en.models[model.id as keyof typeof en.models]?.name).toBeTruthy();
      expect(zhHans.models[model.id as keyof typeof zhHans.models]?.note.length).toBeGreaterThan(20);
    }
  });

  it('defaults to Chinese when the preferred browser language starts with zh, otherwise English', () => {
    expect(resolveLocale(null, ['zh-CN', 'en'])).toBe('zh-Hans');
    expect(resolveLocale(null, ['zh'])).toBe('zh-Hans');
    expect(resolveLocale(null, ['zh-Hant', 'en-US'])).toBe('zh-Hans');
    expect(resolveLocale(null, ['en-US', 'zh-CN'])).toBe('en');
    expect(resolveLocale(null, [])).toBe('en');
    expect(resolveLocale(null, ['fr'])).toBe('en');
  });

  it('keeps a saved choice ahead of the browser language', () => {
    const store = memory();
    expect(readSavedLocale(store)).toBeNull();
    expect(resolveLocale(readSavedLocale(store), ['zh-CN'])).toBe('zh-Hans');
    writeLocale(store, 'en');
    expect(readSavedLocale(store)).toBe('en');
    expect(resolveLocale(readSavedLocale(store), ['zh-CN', 'zh'])).toBe('en');
    writeLocale(store, 'zh-Hans');
    expect(resolveLocale(readSavedLocale(store), ['en-US'])).toBe('zh-Hans');
    expect(resolveLocale('nope', ['zh'])).toBe('zh-Hans');
  });

  it('prints the sample check in Chinese without the English chrome', () => {
    const spec = PRICEBOOK.find((row) => row.id === SAMPLE_PRIMARY);
    if (!spec) throw new Error('missing sample model');
    const receipt = buildReceipt(
      {
        counts: SAMPLE_COUNTS,
        origins: typedOrigins(),
        guest: zhHans.sample.guest,
        isoDate: '2026-11-28',
        primary: { spec, edited: false },
        compares: SAMPLE_COMPARE.map((id) => {
          const row = PRICEBOOK.find((model) => model.id === id);
          if (!row) throw new Error(id);
          return { spec: row, edited: false };
        }),
        reasoningTokens: null,
        extraNotes: [],
      },
      zhHans,
    );
    expect(receipt.modelName).toContain('空闲时段');
    expect(receipt.dateLabel).toBe('2026年11月28日');
    expect(receipt.total).toBe('$0.003237');
    const svg = renderReceiptSvg(receipt, zhHans).svg;
    const plain = renderPlain(receipt, zhHans);
    for (const text of [svg, plain]) {
      expect(text).toContain('估算');
      expect(text).toContain('客人账单');
      expect(text).toContain('合计');
      expect(text).toContain('不是发票');
      expect(text).not.toContain('GUEST CHECK');
      expect(text).not.toContain('ESTIMATE');
      expect(text).not.toContain('WHAT THIS WOULD HAVE COST');
      expect(text).not.toContain('not an invoice');
    }
    expect(svg).toContain('若换成这些模型');
    expect(plain).toContain('缓存未命中');
  });
});

function read(value: unknown, path: string[]): string {
  const found = path.reduce<unknown>((current, key) => {
    if (!current || typeof current !== 'object') return undefined;
    return (current as Record<string, unknown>)[key];
  }, value);
  return typeof found === 'string' ? found : '';
}
