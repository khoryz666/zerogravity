import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import type {
  TokenBudgetConfig,
  TokenUsageRecord,
  WasteEventRecord,
} from '@zerogravity/shared';
import { DEFAULT_BUDGET_CONFIG } from '@zerogravity/shared';

export interface SessionSummary {
  sessionId: string;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  tokensSavedEstimate: number;
  wasteEventsCount: number;
  cacheHitPercent: number;
}

export interface BudgetStatus {
  sessionUsed: number;
  sessionLimit: number;
  dayUsed: number;
  dayLimit: number;
  state: 'ok' | 'warning' | 'blocked';
}

export class TokenLedger {
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS token_usage (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp TEXT NOT NULL,
        session_id TEXT NOT NULL,
        provider TEXT NOT NULL,
        tier TEXT NOT NULL,
        model TEXT NOT NULL,
        input_tokens INTEGER NOT NULL,
        cached_input_tokens INTEGER NOT NULL,
        output_tokens INTEGER NOT NULL,
        tokens_saved_estimate INTEGER NOT NULL,
        measurement_kind TEXT NOT NULL,
        note TEXT
      );

      CREATE TABLE IF NOT EXISTS waste_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp TEXT NOT NULL,
        session_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        tokens_saved INTEGER NOT NULL,
        detail TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_usage_session ON token_usage(session_id);
      CREATE INDEX IF NOT EXISTS idx_usage_ts ON token_usage(timestamp);
      CREATE INDEX IF NOT EXISTS idx_waste_session ON waste_events(session_id);
    `);
  }

  recordUsage(record: TokenUsageRecord): void {
    const stmt = this.db.prepare(`
      INSERT INTO token_usage (
        timestamp, session_id, provider, tier, model,
        input_tokens, cached_input_tokens, output_tokens,
        tokens_saved_estimate, measurement_kind, note
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      record.timestamp,
      record.sessionId,
      record.provider,
      record.tier,
      record.model,
      record.inputTokens,
      record.cachedInputTokens,
      record.outputTokens,
      record.tokensSavedEstimate,
      record.measurementKind,
      record.note ?? null
    );
  }

  recordWasteEvent(event: WasteEventRecord): void {
    const stmt = this.db.prepare(`
      INSERT INTO waste_events (timestamp, session_id, kind, tokens_saved, detail)
      VALUES (?, ?, ?, ?, ?)
    `);
    stmt.run(
      event.timestamp,
      event.sessionId,
      event.kind,
      event.tokensSaved,
      event.detail
    );
  }

  getSessionSummary(sessionId: string): SessionSummary {
    const usageRow = this.db
      .prepare(`
        SELECT
          COALESCE(SUM(input_tokens), 0) AS inputTokens,
          COALESCE(SUM(cached_input_tokens), 0) AS cachedInputTokens,
          COALESCE(SUM(output_tokens), 0) AS outputTokens,
          COALESCE(SUM(tokens_saved_estimate), 0) AS tokensSavedEstimate
        FROM token_usage
        WHERE session_id = ?
      `)
      .get(sessionId) as {
      inputTokens: number;
      cachedInputTokens: number;
      outputTokens: number;
      tokensSavedEstimate: number;
    };

    const wasteRow = this.db
      .prepare(`
        SELECT
          COUNT(*) AS count,
          COALESCE(SUM(tokens_saved), 0) AS wasteSaved
        FROM waste_events
        WHERE session_id = ?
      `)
      .get(sessionId) as { count: number; wasteSaved: number };

    const totalInput = usageRow.inputTokens + usageRow.cachedInputTokens;
    const cacheHitPercent =
      totalInput > 0 ? Math.round((usageRow.cachedInputTokens / totalInput) * 100) : 0;

    return {
      sessionId,
      inputTokens: usageRow.inputTokens,
      cachedInputTokens: usageRow.cachedInputTokens,
      outputTokens: usageRow.outputTokens,
      tokensSavedEstimate: usageRow.tokensSavedEstimate + wasteRow.wasteSaved,
      wasteEventsCount: wasteRow.count,
      cacheHitPercent,
    };
  }

  checkBudget(
    sessionId: string,
    budget: TokenBudgetConfig = DEFAULT_BUDGET_CONFIG
  ): BudgetStatus {
    const sessionRow = this.db
      .prepare(`
        SELECT COALESCE(SUM(input_tokens + output_tokens), 0) AS used
        FROM token_usage
        WHERE session_id = ?
      `)
      .get(sessionId) as { used: number };

    const todayPrefix = new Date().toISOString().slice(0, 10);
    const dayRow = this.db
      .prepare(`
        SELECT COALESCE(SUM(input_tokens + output_tokens), 0) AS used
        FROM token_usage
        WHERE timestamp LIKE ?
      `)
      .get(`${todayPrefix}%`) as { used: number };

    const sessionUsed = sessionRow.used;
    const dayUsed = dayRow.used;
    const warnRatio = budget.warnAtPercent / 100;

    let state: BudgetStatus['state'] = 'ok';
    if (sessionUsed >= budget.maxTokensPerSession || dayUsed >= budget.maxTokensPerDay) {
      state = 'blocked';
    } else if (
      sessionUsed >= budget.maxTokensPerSession * warnRatio ||
      dayUsed >= budget.maxTokensPerDay * warnRatio
    ) {
      state = 'warning';
    }

    return {
      sessionUsed,
      sessionLimit: budget.maxTokensPerSession,
      dayUsed,
      dayLimit: budget.maxTokensPerDay,
      state,
    };
  }

  close(): void {
    this.db.close();
  }
}
