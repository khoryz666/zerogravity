import type { ModelTier, ProviderKind } from '@zerogravity/shared';

export type CliEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface CliRunOptions {
  prompt: string;
  cwd: string;
  model: string;
  effort: CliEffort;
  tier: ModelTier;
  sessionId?: string;
  mcpConfigPath?: string;
  strictLeanTools?: boolean;
  mode?: 'accept-edits' | 'auto' | 'plan';
  timeoutMs?: number;
  binaryOverride?: string;
}

export type CliStreamEvent =
  | { type: 'session'; sessionId: string }
  | { type: 'text'; text: string }
  | { type: 'tool_use'; name: string; inputSummary?: string }
  | { type: 'question'; question: string; options: string[] }
  | { type: 'tool_result'; name?: string; isError?: boolean }
  | {
      type: 'usage';
      inputTokens: number;
      cachedInputTokens: number;
      outputTokens: number;
      measurementKind: 'exact' | 'estimated';
    }
  | { type: 'rate_limit'; rawMessage: string }
  | { type: 'error'; message: string };

export interface CliRunResult {
  provider: ProviderKind;
  model: string;
  tier: ModelTier;
  exitCode: number;
  sessionId?: string;
  text: string;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  measurementKind: 'exact' | 'estimated';
  rateLimitNotices: string[];
  durationMs: number;
  stderr: string;
}

export interface QuotaProbeResult {
  provider: ProviderKind;
  ok: boolean;
  rawOutput: string;
  checkedAt: string;
}
