#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { DedupContextCache } from './dedup-cache.js';
import { generateRepoMap } from './repo-map.js';
import { leanRead } from './lean-reader.js';
import { leanSearch } from './count-search.js';
import { leanPatch } from './fuzzy-patcher.js';
import { leanRun } from './log-condenser.js';

export * from './ast-outline.js';
export * from './repo-map.js';
export * from './dedup-cache.js';
export * from './lean-reader.js';
export * from './count-search.js';
export * from './fuzzy-patcher.js';
export * from './log-condenser.js';

export function createLeanMcpServer(defaultCwd: string = process.cwd()): {
  server: McpServer;
  dedupCache: DedupContextCache;
} {
  const dedupCache = new DedupContextCache();
  const server = new McpServer({
    name: 'zerogravity-lean-mcp',
    version: '0.1.0',
  });

  server.tool(
    'lean_repo_map',
    'Generate a token-minimal workspace map (files + top-level symbol signatures, ignoring build/vendor/lockfiles).',
    {
      rootDir: z.string().optional(),
      maxFiles: z.number().int().positive().optional(),
      maxTokens: z.number().int().positive().optional(),
    },
    async ({ rootDir, maxFiles, maxTokens }) => {
      const res = generateRepoMap({
        rootDir: rootDir ?? defaultCwd,
        maxFiles,
        maxTokens,
      });
      return {
        content: [{ type: 'text', text: res.mapText }],
      };
    }
  );

  server.tool(
    'lean_search',
    'Count-first ripgrep search. Defaults to mode="count" to avoid dumping hundreds of lines into context.',
    {
      pattern: z.string(),
      cwd: z.string().optional(),
      mode: z.enum(['count', 'lines']).optional(),
      fixedStrings: z.boolean().optional(),
      caseSensitive: z.boolean().optional(),
      glob: z.string().optional(),
      maxResults: z.number().int().positive().optional(),
    },
    async (args) => {
      const res = await leanSearch({
        ...args,
        cwd: args.cwd ?? defaultCwd,
      });
      return {
        content: [{ type: 'text', text: res.text }],
      };
    }
  );

  server.tool(
    'lean_read',
    'Outline-first, deduplicated file reader. Files >150 lines return a symbol outline unless startLine/endLine are given. Unchanged re-reads return a tiny dedup pointer.',
    {
      filePath: z.string(),
      startLine: z.number().int().positive().optional(),
      endLine: z.number().int().positive().optional(),
      forceFull: z.boolean().optional(),
    },
    async (args) => {
      const res = leanRead({
        ...args,
        dedupCache,
      });
      return {
        content: [{ type: 'text', text: res.text }],
      };
    }
  );

  server.tool(
    'lean_patch',
    'Targeted multi-hunk search/replace patcher with local whitespace-tolerant fuzzy recovery (avoids wasted retry turns and full-file rewrites).',
    {
      filePath: z.string(),
      hunks: z.array(
        z.object({
          target: z.string(),
          replacement: z.string(),
        })
      ),
      allowFuzzy: z.boolean().optional(),
    },
    async (args) => {
      const res = leanPatch({
        ...args,
        dedupCache,
      });
      return {
        content: [
          {
            type: 'text',
            text: `[PATCHED] ${res.filePath}: ${res.applied} hunks (${res.exactMatches} exact, ${res.fuzzyRecoveries} fuzzy-recovered)`,
          },
        ],
      };
    }
  );

  server.tool(
    'lean_run',
    'Run a shell command with ANSI stripping, error highlighting, last-30-lines truncation, and automatic spill-to-file for large logs.',
    {
      command: z.string(),
      cwd: z.string().optional(),
      timeoutMs: z.number().int().positive().optional(),
      tailLines: z.number().int().positive().optional(),
    },
    async (args) => {
      const res = await leanRun({
        ...args,
        cwd: args.cwd ?? defaultCwd,
      });
      const text = `[EXIT ${res.exitCode}]\n${res.condensedText}`;
      return {
        content: [{ type: 'text', text }],
      };
    }
  );

  return { server, dedupCache };
}

// Run as stdio MCP server when executed directly
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { server } = createLeanMcpServer(process.cwd());
  const transport = new StdioServerTransport();
  server.connect(transport).catch((err) => {
    console.error('[zerogravity-lean-mcp] Fatal error:', err);
    process.exit(1);
  });
}
