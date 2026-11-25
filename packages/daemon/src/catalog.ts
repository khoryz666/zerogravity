import type { ProviderKind } from '@zerogravity/shared';
import { probeAgyModels, type ModelCatalogItem } from '@zerogravity/cli-adapters';

export interface SlashCommandItem {
  command: string;
  description: string;
  provider: ProviderKind | 'both';
}

export const CLAUDE_CODE_MODELS: ModelCatalogItem[] = [
  { id: 'default', label: 'Claude Default (Recommended)' },
  { id: 'sonnet', label: 'Claude Sonnet (Latest Alias)' },
  { id: 'opus', label: 'Claude Opus (Latest Alias)' },
  { id: 'haiku', label: 'Claude Haiku (Latest Alias)' },
  { id: 'claude-opus-4-6', label: 'Claude Opus 4.6' },
  { id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6' },
  { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5' },
  { id: 'claude-opus-4-5', label: 'Claude Opus 4.5' },
  { id: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5' },
];

export const NATIVE_SLASH_COMMANDS: SlashCommandItem[] = [
  // Shared / Both + Zerogravity Baked-In Skills
  { command: '/plan', description: 'Enter step-by-step planning mode before editing', provider: 'both' },
  { command: '/compact', description: 'Compact & summarize conversation context to save tokens', provider: 'both' },
  { command: '/clear', description: 'Start a fresh conversation with zero carried context', provider: 'both' },
  { command: '/ponytail', description: 'Apply Ponytail minimalism ladder (lite | full | ultra)', provider: 'both' },
  { command: '/ponytail-review', description: 'Audit git diff for bloat and over-engineering', provider: 'both' },
  { command: '/parallel', description: 'Launch parallel Antigravity workers in visible windows', provider: 'both' },
  { command: '/usage', description: 'Show live account quota / token usage', provider: 'both' },
  { command: '/mcp', description: 'List and manage connected MCP servers', provider: 'both' },
  { command: '/help', description: 'Show available commands and shortcuts', provider: 'both' },

  // Antigravity CLI (agy) native slash commands
  { command: '/goal', description: 'Run a thorough long-running autonomous goal loop', provider: 'agy-cli' },
  { command: '/schedule', description: 'Create a recurring cron job or one-time timer', provider: 'agy-cli' },
  { command: '/browser', description: 'Launch browser subagent for web interaction & verification', provider: 'agy-cli' },
  { command: '/grill-me', description: 'Interactive Q&A interview to resolve design decisions', provider: 'agy-cli' },
  { command: '/teamwork', description: 'Coordinate multiple parallel autonomous agents', provider: 'agy-cli' },
  { command: '/learn', description: 'Persist a workflow or correction as a reusable skill', provider: 'agy-cli' },
  { command: '/boost', description: 'Deep thinking, multi-perspective planning & verification', provider: 'agy-cli' },
  { command: '/models', description: 'List all available Antigravity models', provider: 'agy-cli' },
  { command: '/agents', description: 'List available Antigravity agents', provider: 'agy-cli' },

  // Claude Code CLI (claude) native slash commands
  { command: '/cost', description: 'Show token usage and cost breakdown for this session', provider: 'claude-cli' },
  { command: '/context', description: 'Inspect current context window utilization', provider: 'claude-cli' },
  { command: '/review', description: 'Review current git diff or pull request', provider: 'claude-cli' },
  { command: '/init', description: 'Initialize project CLAUDE.md instructions', provider: 'claude-cli' },
  { command: '/memory', description: 'View or edit Claude project memory files', provider: 'claude-cli' },
  { command: '/model', description: 'Switch active Claude Code model', provider: 'claude-cli' },
  { command: '/permissions', description: 'Inspect or update tool permission rules', provider: 'claude-cli' },
  { command: '/status', description: 'Show Claude Code version, auth, and session status', provider: 'claude-cli' },
  { command: '/doctor', description: 'Diagnose Claude Code CLI environment issues', provider: 'claude-cli' },
];

export async function getProviderCatalog(): Promise<{
  models: Record<ProviderKind, ModelCatalogItem[]>;
  slashCommands: Record<ProviderKind, SlashCommandItem[]>;
}> {
  const agyModels = await probeAgyModels();
  return {
    models: {
      'agy-cli': agyModels,
      'claude-cli': CLAUDE_CODE_MODELS,
    },
    slashCommands: {
      'agy-cli': NATIVE_SLASH_COMMANDS.filter((c) => c.provider === 'both' || c.provider === 'agy-cli'),
      'claude-cli': NATIVE_SLASH_COMMANDS.filter((c) => c.provider === 'both' || c.provider === 'claude-cli'),
    },
  };
}
