/**
 * Rough token stand-in: one token per four Unicode code points, rounded up.
 * This is not a provider tokenizer and must not be shown as a billing count.
 */
export function estimateTokensFromText(text: string): number {
  const codePoints = Array.from(text).length;
  if (codePoints === 0) return 0;
  return Math.ceil(codePoints / 4);
}

export const HEURISTIC_LABEL =
  'Estimated by counting Unicode code points and dividing by 4, rounded up. This is a rough stand-in for a tokenizer, not a billing count.';
