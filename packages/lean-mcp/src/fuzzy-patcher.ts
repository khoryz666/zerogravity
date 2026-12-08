import fs from 'node:fs';
import path from 'node:path';
import { DedupContextCache } from './dedup-cache.js';

export interface PatchHunk {
  target: string;
  replacement: string;
}

export interface LeanPatchOptions {
  filePath: string;
  hunks: PatchHunk[];
  allowFuzzy?: boolean;
  dedupCache?: DedupContextCache;
}

export interface LeanPatchResult {
  applied: number;
  exactMatches: number;
  fuzzyRecoveries: number;
  filePath: string;
}

function detectLineEnding(content: string): '\r\n' | '\n' {
  return content.includes('\r\n') ? '\r\n' : '\n';
}

function normalizeWsLine(line: string): string {
  return line.trim().replace(/\s+/g, ' ');
}

function applyFuzzyHunk(
  lines: string[],
  target: string,
  replacement: string
): { lines: string[]; matched: boolean } {
  const targetLines = target.split(/\r?\n/);
  const normTarget = targetLines.map(normalizeWsLine);

  const matchIndices: number[] = [];
  for (let i = 0; i <= lines.length - targetLines.length; i++) {
    let ok = true;
    for (let j = 0; j < targetLines.length; j++) {
      if (normalizeWsLine(lines[i + j]) !== normTarget[j]) {
        ok = false;
        break;
      }
    }
    if (ok) {
      matchIndices.push(i);
    }
  }

  // Only recover if fuzzy match is unambiguous (exactly 1 location)
  if (matchIndices.length !== 1) {
    return { lines, matched: false };
  }

  const startIdx = matchIndices[0];
  const originalIndent = lines[startIdx].match(/^(\s*)/)?.[1] ?? '';
  const targetIndent = targetLines[0].match(/^(\s*)/)?.[1] ?? '';

  const replLines = replacement.split(/\r?\n/).map((line) => {
    if (line.trim() === '') return line;
    if (targetIndent && line.startsWith(targetIndent)) {
      return originalIndent + line.slice(targetIndent.length);
    }
    if (!targetIndent && originalIndent) {
      return originalIndent + line;
    }
    return line;
  });

  const next = [
    ...lines.slice(0, startIdx),
    ...replLines,
    ...lines.slice(startIdx + targetLines.length),
  ];

  return { lines: next, matched: true };
}

/**
 * Applies targeted search/replace hunks atomically.
 * If exact match fails due to minor indentation/whitespace drift,
 * falls back to unambiguous whitespace-normalized fuzzy matching locally (0 retry tokens).
 */
export function leanPatch(options: LeanPatchOptions): LeanPatchResult {
  const resolved = path.resolve(options.filePath);
  const originalContent = fs.readFileSync(resolved, 'utf8');
  const eol = detectLineEnding(originalContent);
  const allowFuzzy = options.allowFuzzy ?? true;

  let working = originalContent.replace(/\r\n/g, '\n');
  let exactMatches = 0;
  let fuzzyRecoveries = 0;

  for (let idx = 0; idx < options.hunks.length; idx++) {
    const hunk = options.hunks[idx];
    const normTarget = hunk.target.replace(/\r\n/g, '\n');
    const normRepl = hunk.replacement.replace(/\r\n/g, '\n');

    const firstIdx = working.indexOf(normTarget);
    if (firstIdx !== -1) {
      const secondIdx = working.indexOf(normTarget, firstIdx + 1);
      if (secondIdx !== -1) {
        throw new Error(
          `Hunk #${idx + 1} target is ambiguous (matches multiple locations in ${options.filePath}). Include 1-2 surrounding lines.`
        );
      }
      working =
        working.slice(0, firstIdx) +
        normRepl +
        working.slice(firstIdx + normTarget.length);
      exactMatches++;
      continue;
    }

    if (allowFuzzy) {
      const fuzzy = applyFuzzyHunk(working.split('\n'), normTarget, normRepl);
      if (fuzzy.matched) {
        working = fuzzy.lines.join('\n');
        fuzzyRecoveries++;
        continue;
      }
    }

    throw new Error(
      `Hunk #${idx + 1} target not found in ${options.filePath} (exact${allowFuzzy ? ' and fuzzy' : ''} match failed).`
    );
  }

  const finalContent = eol === '\r\n' ? working.replace(/\n/g, '\r\n') : working;
  fs.writeFileSync(resolved, finalContent, 'utf8');

  if (options.dedupCache) {
    options.dedupCache.invalidateFile(resolved);
  }

  return {
    applied: options.hunks.length,
    exactMatches,
    fuzzyRecoveries,
    filePath: resolved,
  };
}
