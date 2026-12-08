import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface LeanMcpConfigOptions {
  leanMcpEntryPath: string;
  outDir?: string;
}

/**
 * Writes a minimal MCP config JSON pointing exclusively to Zerogravity's
 * Lean-Tools MCP server so `claude --mcp-config <path> --strict-mcp-config`
 * loads only token-minimal tools.
 */
export function writeLeanMcpConfig(options: LeanMcpConfigOptions): string {
  const dir = options.outDir ?? path.join(os.homedir(), '.zerogravity', 'mcp');
  fs.mkdirSync(dir, { recursive: true });
  const configPath = path.join(dir, 'lean-mcp-config.json');

  const payload = {
    mcpServers: {
      'zerogravity-lean': {
        command: process.execPath,
        args: [path.resolve(options.leanMcpEntryPath)],
      },
    },
  };

  fs.writeFileSync(configPath, JSON.stringify(payload, null, 2), 'utf8');
  return configPath;
}
