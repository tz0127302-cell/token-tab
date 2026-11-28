import { describe, expect, it } from 'vitest';
import { formatCheckNo, formatLongDate, isIsoDate } from '../src/dates';

describe('dates', () => {
  it('rejects impossible calendar days and formats a real one', () => {
    expect(isIsoDate('2026-11-28')).toBe(true);
    expect(isIsoDate('2026-02-31')).toBe(false);
    expect(isIsoDate('28-11-2026')).toBe(false);
    expect(formatLongDate('2026-11-28')).toBe('28 Nov 2026');
    expect(formatCheckNo('2026-11-28')).toBe('1128');
    expect(formatLongDate('nope')).toBe('Undated');
  });
});
