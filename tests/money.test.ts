import { describe, expect, it } from 'vitest';
import {
  MoneyParseError,
  canonicalUsd,
  divHalfUp,
  formatMicroUsd,
  lineCostMicro,
  parseOptionalUsd,
  parseUsdToMicro,
} from '../src/money';

describe('currency rounding', () => {
  it('parses published USD strings into micro-USD per million tokens', () => {
    expect(parseUsdToMicro('8')).toBe(8_000_000n);
    expect(parseUsdToMicro('0.40')).toBe(400_000n);
    expect(parseUsdToMicro('0.125')).toBe(125_000n);
    expect(parseUsdToMicro('0.003')).toBe(3_000n);
    expect(parseUsdToMicro(' 2.50 ')).toBe(2_500_000n);
    expect(parseUsdToMicro('0.075')).toBe(75_000n);
  });

  it('rejects blank, negative, and over-precise amounts', () => {
    expect(() => parseUsdToMicro('')).toThrow(MoneyParseError);
    expect(() => parseUsdToMicro('-1')).toThrow(MoneyParseError);
    expect(() => parseUsdToMicro('.5')).toThrow(MoneyParseError);
    expect(() => parseUsdToMicro('1.')).toThrow(MoneyParseError);
    expect(() => parseUsdToMicro('0.0000001')).toThrow(MoneyParseError);
    expect(parseOptionalUsd('')).toBeNull();
    expect(parseOptionalUsd('  ')).toBeNull();
  });

  it('rounds half up, with ties away from zero', () => {
    expect(divHalfUp(500_000n, 1_000_000n)).toBe(1n);
    expect(divHalfUp(499_999n, 1_000_000n)).toBe(0n);
    expect(divHalfUp(-500_000n, 1_000_000n)).toBe(-1n);
    expect(divHalfUp(1n, 2n)).toBe(1n);
    expect(divHalfUp(1n, 3n)).toBe(0n);
    expect(divHalfUp(2n, 3n)).toBe(1n);
    expect(() => divHalfUp(1n, 0n)).toThrow(MoneyParseError);
  });

  it('prices a line in micro-USD from tokens and a per-million rate', () => {
    expect(lineCostMicro(1, 1_000_000n)).toBe(1n);
    expect(lineCostMicro(1, 500_000n)).toBe(1n);
    expect(lineCostMicro(1, 400_000n)).toBe(0n);
    expect(lineCostMicro(3, 500_000n)).toBe(2n);
    expect(lineCostMicro(12_000, 150_000n)).toBe(1_800n);
    expect(lineCostMicro(185_000, 3_000n)).toBe(555n);
    expect(lineCostMicro(1_470, 600_000n)).toBe(882n);
    expect(lineCostMicro(0, 8_000_000n)).toBe(0n);
    expect(() => lineCostMicro(-1, 1n)).toThrow(MoneyParseError);
    expect(() => lineCostMicro(1.5, 1n)).toThrow(MoneyParseError);
  });

  it('formats micro-USD without rounding a second time', () => {
    expect(formatMicroUsd(0n)).toBe('$0.00');
    expect(formatMicroUsd(8_000_000n)).toBe('$8.00');
    expect(formatMicroUsd(100_000n)).toBe('$0.10');
    expect(formatMicroUsd(125_000n)).toBe('$0.125');
    expect(formatMicroUsd(3_000n)).toBe('$0.003');
    expect(formatMicroUsd(3_237n)).toBe('$0.003237');
    expect(formatMicroUsd(57_200n)).toBe('$0.0572');
    expect(formatMicroUsd(-53_963n)).toBe('-$0.053963');
    expect(canonicalUsd(8_000_000n)).toBe('8');
    expect(canonicalUsd(400_000n)).toBe('0.4');
    expect(canonicalUsd(3_000n)).toBe('0.003');
  });
});
