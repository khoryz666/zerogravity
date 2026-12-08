import fs from 'node:fs';
import path from 'node:path';

export interface McpServerEntry {
  name: string;
  transport: 'stdio' | 'http';
  command?: string;
  args?: string[];
  url?: string;
  description: string;
  enabled: boolean;
}

/**
 * Lazy MCP Registry: stores external MCP server definitions and formats
 * a ultra-compact 1-line catalog for prompts instead of dumping full JSON tool schemas.
 */
export class LazyMcpRegistry {
  private readonly servers = new Map<string, McpServerEntry>();

  register(entry: McpServerEntry): void {
    this.servers.set(entry.name, entry);
  }

  unregister(name: string): boolean {
    return this.servers.delete(name);
  }

  list(): McpServerEntry[] {
    return Array.from(this.servers.values());
  }

  loadFromFile(configPath: string): number {
    if (!fs.existsSync(configPath)) return 0;
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
      mcpServers?: Record<string, Partial<McpServerEntry>>;
    };
    let count = 0;
    for (const [name, cfg] of Object.entries(raw.mcpServers ?? {})) {
      this.register({
        name,
        transport: cfg.url ? 'http' : 'stdio',
        command: cfg.command,
        args: cfg.args,
        url: cfg.url,
        description: cfg.description ?? 'External MCP server',
        enabled: cfg.enabled ?? true,
      });
      count++;
    }
    return count;
  }

  formatLazyCatalog(): string {
    const enabled = this.list().filter((s) => s.enabled);
    if (enabled.length === 0) return '';
    const lines = enabled.map((s) => `- ${s.name} (${s.transport}): ${s.description}`);
    return `[MCP SERVERS — schemas loaded on demand]\n${lines.join('\n')}`;
  }

  writeFilteredConfig(outPath: string, includeNames: string[]): string {
    const mcpServers: Record<string, unknown> = {};
    for (const name of includeNames) {
      const s = this.servers.get(name);
      if (!s || !s.enabled) continue;
      mcpServers[name] =
        s.transport === 'http'
          ? { url: s.url }
          : { command: s.command, args: s.args ?? [] };
    }
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify({ mcpServers }, null, 2), 'utf8');
    return outPath;
  }
}
