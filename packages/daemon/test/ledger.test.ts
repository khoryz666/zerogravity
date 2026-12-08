import { describe, expect, it } from 'vitest';
import { TokenLedger } from '../src/ledger.js';

describe('@zerogravity/daemon TokenLedger', () => {
  it('persists usage, calculates cache hit %, aggregates savings, and enforces budgets', () => {
    const ledger = new TokenLedger(':memory:');
    const now = new Date().toISOString();

    ledger.recordUsage({
      timestamp: now,
      sessionId: 'sess-1',
      provider: 'claude-cli',
      tier: 'tier2-frontier',
      model: 'sonnet',
      inputTokens: 1000,
      cachedInputTokens: 3000,
      outputTokens: 500,
      tokensSavedEstimate: 400,
      measurementKind: 'exact',
    });

    ledger.recordWasteEvent({
      timestamp: now,
      sessionId: 'sess-1',
      kind: 'dedup_read_hit',
      tokensSaved: 600,
      detail: 'Skipped re-read of auth.ts L1-L80',
    });

    const summary = ledger.getSessionSummary('sess-1');
    expect(summary.inputTokens).toBe(1000);
    expect(summary.cachedInputTokens).toBe(3000);
    expect(summary.outputTokens).toBe(500);
    expect(summary.cacheHitPercent).toBe(75);
    expect(summary.tokensSavedEstimate).toBe(1000);
    expect(summary.wasteEventsCount).toBe(1);

    const okBudget = ledger.checkBudget('sess-1', {
      maxTokensPerTask: 5000,
      maxTokensPerSession: 10000,
      maxTokensPerDay: 50000,
      warnAtPercent: 80,
    });
    expect(okBudget.state).toBe('ok');

    const warnBudget = ledger.checkBudget('sess-1', {
      maxTokensPerTask: 5000,
      maxTokensPerSession: 1800,
      maxTokensPerDay: 50000,
      warnAtPercent: 80,
    });
    expect(warnBudget.state).toBe('warning');

    const blockedBudget = ledger.checkBudget('sess-1', {
      maxTokensPerTask: 5000,
      maxTokensPerSession: 1500,
      maxTokensPerDay: 50000,
      warnAtPercent: 80,
    });
    expect(blockedBudget.state).toBe('blocked');

    ledger.close();
  });
});
