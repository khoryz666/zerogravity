/**
 * Fast, zero-dependency local token estimator.
 * Uses ~3.7 chars/token for code (conservative upper bound compared to ~4 chars/token prose)
 * so pre-flight budget checks err on the side of caution.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 3.7);
}

export function formatTokenDelta(originalText: string, condensedText: string): {
  originalTokens: number;
  condensedTokens: number;
  tokensSaved: number;
  savingsPercent: number;
} {
  const originalTokens = estimateTokens(originalText);
  const condensedTokens = estimateTokens(condensedText);
  const tokensSaved = Math.max(0, originalTokens - condensedTokens);
  const savingsPercent =
    originalTokens > 0 ? Math.round((tokensSaved / originalTokens) * 100) : 0;

  return { originalTokens, condensedTokens, tokensSaved, savingsPercent };
}
