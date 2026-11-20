import fs from 'node:fs';
import path from 'node:path';
import { estimateTokens } from '@zerogravity/shared';
import { extractOutline, formatOutline } from './ast-outline.js';
import { DedupContextCache } from './dedup-cache.js';

export const DEFAULT_OUTLINE_THRESHOLD_LINES = 150;

export interface LeanReadOptions {
  filePath: string;
  startLine?: number;
  endLine?: number;
  forceFull?: boolean;
  outlineThresholdLines?: number;
  dedupCache?: DedupContextCache;
}

export interface LeanReadResult {
  mode: 'full' | 'range' | 'outline' | 'dedup_hit';
  text: string;
  totalLines: number;
  startLine: number;
  endLine: number;
  estimatedTokens: number;
  tokensSaved: number;
}

export function leanRead(options: LeanReadOptions): LeanReadResult {
  const resolved = path.resolve(options.filePath);
  const raw = fs.readFileSync(resolved, 'utf8');
  const lines = raw.split(/\r?\n/);
  const totalLines = lines.length;
  const threshold = options.outlineThresholdLines ?? DEFAULT_OUTLINE_THRESHOLD_LINES;

  const hasExplicitRange = options.startLine !== undefined || options.endLine !== undefined;

  // Enforce outline-first for large files unless explicit range or forceFull is given
  if (!hasExplicitRange && !options.forceFull && totalLines > threshold) {
    const items = extractOutline(resolved, raw);
    const outlineText = formatOutline(options.filePath, totalLines, items);
    const fullTokens = estimateTokens(raw);
    const outlineTokens = estimateTokens(outlineText);
    return {
      mode: 'outline',
      text: outlineText,
      totalLines,
      startLine: 1,
      endLine: totalLines,
      estimatedTokens: outlineTokens,
      tokensSaved: Math.max(0, fullTokens - outlineTokens),
    };
  }

  const startLine = Math.max(1, options.startLine ?? 1);
  const endLine = Math.min(totalLines, options.endLine ?? totalLines);
  const sliceLines = lines.slice(startLine - 1, endLine);
  const numbered = sliceLines
    .map((line, idx) => `${startLine + idx}: ${line}`)
    .join('\n');

  const sliceTokens = estimateTokens(numbered);

  if (options.dedupCache) {
    const check = options.dedupCache.checkAndRecord(
      resolved,
      startLine,
      endLine,
      numbered,
      sliceTokens
    );
    if (check.hit) {
      const pointer = `[DEDUP HIT] ${options.filePath} L${startLine}-L${endLine} unchanged since read #${check.previousTurn} (saved ~${check.tokensSaved} tokens)`;
      return {
        mode: 'dedup_hit',
        text: pointer,
        totalLines,
        startLine,
        endLine,
        estimatedTokens: estimateTokens(pointer),
        tokensSaved: check.tokensSaved,
      };
    }
  }

  const header = `[FILE] ${options.filePath} (L${startLine}-L${endLine} of ${totalLines})`;
  const text = `${header}\n${numbered}`;

  return {
    mode: hasExplicitRange ? 'range' : 'full',
    text,
    totalLines,
    startLine,
    endLine,
    estimatedTokens: estimateTokens(text),
    tokensSaved: 0,
  };
}
