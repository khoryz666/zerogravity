import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { rgPath } from '@vscode/ripgrep';
import { estimateTokens, getRipgrepIgnoreGlobs } from '@zerogravity/shared';

const execFileAsync = promisify(execFile);

export interface LeanSearchOptions {
  pattern: string;
  cwd: string;
  mode?: 'count' | 'lines';
  fixedStrings?: boolean;
  caseSensitive?: boolean;
  glob?: string;
  maxResults?: number;
}

export interface LeanSearchResult {
  mode: 'count' | 'lines';
  totalMatches: number;
  filesMatched: number;
  truncated: boolean;
  text: string;
  estimatedTokens: number;
}

export async function leanSearch(options: LeanSearchOptions): Promise<LeanSearchResult> {
  const mode = options.mode ?? 'count';
  const maxResults = options.maxResults ?? (mode === 'count' ? 50 : 40);

  const args: string[] = ['--no-heading', '--color=never'];
  if (mode === 'count') {
    args.push('--count');
  } else {
    args.push('--line-number', '--with-filename');
  }

  if (options.fixedStrings) args.push('--fixed-strings');
  if (!options.caseSensitive) args.push('--smart-case');
  if (options.glob) args.push('--glob', options.glob);

  for (const ignoreGlob of getRipgrepIgnoreGlobs()) {
    args.push('--glob', ignoreGlob);
  }

  args.push('--', options.pattern, '.');

  let stdout = '';
  try {
    const res = await execFileAsync(rgPath, args, {
      cwd: path.resolve(options.cwd),
      maxBuffer: 4 * 1024 * 1024,
      windowsHide: true,
    });
    stdout = res.stdout;
  } catch (err: unknown) {
    const e = err as { code?: number; stdout?: string; stderr?: string };
    // ripgrep exits with code 1 when no matches are found
    if (e.code === 1) {
      const text = `[SEARCH:${mode}] 0 matches for "${options.pattern}"`;
      return {
        mode,
        totalMatches: 0,
        filesMatched: 0,
        truncated: false,
        text,
        estimatedTokens: estimateTokens(text),
      };
    }
    throw err;
  }

  const rawLines = stdout
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter(Boolean);

  if (mode === 'count') {
    const parsed = rawLines
      .map((line) => {
        const lastColon = line.lastIndexOf(':');
        if (lastColon === -1) return null;
        const file = line.slice(0, lastColon).replace(/^\.[\\/]/, '').replace(/\\/g, '/');
        const count = Number.parseInt(line.slice(lastColon + 1), 10);
        return Number.isNaN(count) ? null : { file, count };
      })
      .filter((x): x is { file: string; count: number } => x !== null)
      .sort((a, b) => b.count - a.count);

    const totalMatches = parsed.reduce((acc, item) => acc + item.count, 0);
    const truncated = parsed.length > maxResults;
    const shown = parsed.slice(0, maxResults);

    const body = shown.map((item) => `  ${item.file}: ${item.count}`).join('\n');
    const footer = truncated
      ? `\n... (+${parsed.length - shown.length} more files omitted)`
      : '';
    const text = `[SEARCH:count] ${totalMatches} matches across ${parsed.length} files for "${options.pattern}"\n${body}${footer}`;

    return {
      mode: 'count',
      totalMatches,
      filesMatched: parsed.length,
      truncated,
      text,
      estimatedTokens: estimateTokens(text),
    };
  }

  // mode === 'lines'
  const filesSet = new Set<string>();
  const cleanedLines = rawLines.map((line) => {
    const normalized = line.replace(/^\.[\\/]/, '');
    const firstColon = normalized.indexOf(':');
    if (firstColon > 0) {
      filesSet.add(normalized.slice(0, firstColon).replace(/\\/g, '/'));
    }
    return normalized;
  });

  const truncated = cleanedLines.length > maxResults;
  const shown = cleanedLines.slice(0, maxResults);
  const footer = truncated
    ? `\n... (+${cleanedLines.length - shown.length} more matching lines omitted; refine pattern or glob)`
    : '';
  const text = `[SEARCH:lines] showing ${shown.length}/${cleanedLines.length} matches across ${filesSet.size} files\n${shown.join('\n')}${footer}`;

  return {
    mode: 'lines',
    totalMatches: cleanedLines.length,
    filesMatched: filesSet.size,
    truncated,
    text,
    estimatedTokens: estimateTokens(text),
  };
}
