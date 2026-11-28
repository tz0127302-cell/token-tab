/** 1 USD = 1_000_000 micro-USD. Prices are stored as micro-USD per 1,000,000 tokens. */
export const MICRO = 1_000_000n;

export class MoneyParseError extends Error {
  readonly code: 'format' | 'negative' | 'divide' | 'tokens';

  constructor(code: 'format' | 'negative' | 'divide' | 'tokens', message: string) {
    super(message);
    this.name = 'MoneyParseError';
    this.code = code;
  }
}

/**
 * Half-up division. Ties move away from zero.
 * The currency path always divides by 1_000_000, so a remainder of 500_000 is the tie.
 */
export function divHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) {
    throw new MoneyParseError('divide', 'Cannot divide by a non-positive denominator.');
  }
  const negative = numerator < 0n;
  const abs = negative ? -numerator : numerator;
  const quotient = abs / denominator;
  const remainder = abs % denominator;
  const rounded = remainder * 2n >= denominator ? quotient + 1n : quotient;
  return negative ? -rounded : rounded;
}

/** Parse a non-negative USD decimal with at most 6 fractional digits. */
export function parseUsdToMicro(input: string): bigint {
  const raw = input.trim();
  if (!/^\d+(\.\d{1,6})?$/.test(raw)) {
    throw new MoneyParseError(
      'format',
      'Use a USD amount with at most 6 decimal places, such as 1.25 or 0.003.',
    );
  }
  const [whole, frac = ''] = raw.split('.');
  const padded = (frac + '000000').slice(0, 6);
  return BigInt(whole) * MICRO + BigInt(padded);
}

export function parseOptionalUsd(input: string): bigint | null {
  if (input.trim() === '') return null;
  return parseUsdToMicro(input);
}

/** Canonical non-negative decimal without trailing zeros. */
export function canonicalUsd(micro: bigint): string {
  if (micro < 0n) {
    throw new MoneyParseError('negative', 'Prices cannot be negative.');
  }
  const whole = micro / MICRO;
  const frac = (micro % MICRO).toString().padStart(6, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : `${whole}`;
}

/**
 * Format micro-USD for a receipt.
 * Trailing zeros are trimmed, but at least two fractional digits remain
 * so $8 and $0.10 stay readable. The value is already rounded; this does not round again.
 */
export function formatMicroUsd(micro: bigint): string {
  const negative = micro < 0n;
  const abs = negative ? -micro : micro;
  const whole = abs / MICRO;
  let frac = (abs % MICRO).toString().padStart(6, '0');
  frac = frac.replace(/0+$/, '');
  if (frac.length < 2) frac = frac.padEnd(2, '0');
  return `${negative ? '-' : ''}$${whole.toString()}.${frac}`;
}

/** tokens × (micro-USD per 1M tokens) / 1M, rounded half-up to the nearest micro-USD. */
export function lineCostMicro(tokens: number, microPerMtok: bigint): bigint {
  if (!Number.isSafeInteger(tokens) || tokens < 0) {
    throw new MoneyParseError('tokens', 'Token counts must be non-negative safe integers.');
  }
  if (microPerMtok < 0n) {
    throw new MoneyParseError('negative', 'Prices cannot be negative.');
  }
  return divHalfUp(BigInt(tokens) * microPerMtok, MICRO);
}
