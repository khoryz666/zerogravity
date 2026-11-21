import fs from 'node:fs';
import path from 'node:path';
import { estimateTokens, shouldIgnorePath } from '@zerogravity/shared';
import { extractOutline } from './ast-outline.js';

export interface RepoMapOptions {
  rootDir: string;
  maxFiles?: number;
  maxTokens?: number;
}

export interface RepoMapResult {
  mapText: string;
  filesIncluded: number;
  filesTruncated: number;
  estimatedTokens: number;
}

const CODE_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs',
  '.py', '.go', '.rs', '.java', '.cs', '.cpp', '.c', '.h',
]);

function walkFiles(rootDir: string, currentDir: string, out: string[]): void {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    const fullPath = path.join(currentDir, entry.name);
    const relPath = path.relative(rootDir, fullPath).replace(/\\/g, '/');
    if (shouldIgnorePath(relPath)) continue;

    if (entry.isDirectory()) {
      walkFiles(rootDir, fullPath, out);
    } else if (entry.isFile()) {
      out.push(relPath);
    }
  }
}

export function generateRepoMap(options: RepoMapOptions): RepoMapResult {
  const maxFiles = options.maxFiles ?? 120;
  const maxTokens = options.maxTokens ?? 2500;

  const allFiles: string[] = [];
  walkFiles(options.rootDir, options.rootDir, allFiles);

  const lines: string[] = [`[REPO MAP] ${path.basename(options.rootDir)} (${allFiles.length} tracked files)`];
  let usedTokens = estimateTokens(lines[0]);
  let filesIncluded = 0;
  let filesTruncated = 0;

  for (const relPath of allFiles) {
    if (filesIncluded >= maxFiles) {
      filesTruncated++;
      continue;
    }

    const ext = path.extname(relPath).toLowerCase();
    let entryBlock = relPath;

    if (CODE_EXTENSIONS.has(ext)) {
      try {
        const fullPath = path.join(options.rootDir, relPath);
        const content = fs.readFileSync(fullPath, 'utf8');
        const symbols = extractOutline(relPath, content)
          .filter((s) => s.kind !== 'method')
          .slice(0, 12);
        if (symbols.length > 0) {
          const symList = symbols.map((s) => `${s.name}(L${s.startLine})`).join(', ');
          entryBlock = `${relPath}: ${symList}`;
        }
      } catch {
        // Fallback to path only
      }
    }

    const blockTokens = estimateTokens(entryBlock + '\n');
    if (usedTokens + blockTokens > maxTokens) {
      filesTruncated++;
      continue;
    }

    lines.push(entryBlock);
    usedTokens += blockTokens;
    filesIncluded++;
  }

  if (filesTruncated > 0) {
    lines.push(`... (+${filesTruncated} more files omitted to stay within ${maxTokens} token budget)`);
  }

  const mapText = lines.join('\n');
  return {
    mapText,
    filesIncluded,
    filesTruncated,
    estimatedTokens: estimateTokens(mapText),
  };
}
