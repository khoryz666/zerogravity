import { exec } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { formatTokenDelta } from '@zerogravity/shared';

// eslint-disable-next-line no-control-regex
const ANSI_REGEX = /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g;

export interface CondenseOptions {
  tailLines?: number;
  spillDir?: string;
}

export interface CondensedOutput {
  condensedText: string;
  spillFilePath?: string;
  originalLines: number;
  tokensSaved: number;
  savingsPercent: number;
}

export interface LeanRunOptions {
  command: string;
  cwd: string;
  timeoutMs?: number;
  tailLines?: number;
  spillDir?: string;
}

export interface LeanRunResult extends CondensedOutput {
  exitCode: number;
}

export function stripAnsiAndControl(raw: string): string {
  // Resolve carriage-return progress bars by keeping only the final segment of each CR-overwritten line
  const crNormalized = raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => {
      const parts = line.split('\r');
      return parts[parts.length - 1];
    })
    .join('\n');

  return crNormalized.replace(ANSI_REGEX, '');
}

export function condenseLogOutput(raw: string, options: CondenseOptions = {}): CondensedOutput {
  const tailLines = options.tailLines ?? 30;
  const cleaned = stripAnsiAndControl(raw).trimEnd();
  const lines = cleaned ? cleaned.split('\n') : [];

  if (lines.length <= tailLines) {
    return {
      condensedText: cleaned,
      originalLines: lines.length,
      tokensSaved: 0,
      savingsPercent: 0,
    };
  }

  // Extract high-signal error/failure lines from the earlier portion
  const earlier = lines.slice(0, lines.length - tailLines);
  const tail = lines.slice(lines.length - tailLines);

  const errorPattern = /\b(FAIL|ERROR|AssertionError|TypeError|SyntaxError|ReferenceError|ERR!|error TS\d+|✗|×)\b/;
  const highlightedErrors: string[] = [];
  for (let i = 0; i < earlier.length; i++) {
    if (errorPattern.test(earlier[i])) {
      highlightedErrors.push(`L${i + 1}: ${earlier[i]}`);
      if (highlightedErrors.length >= 15) break;
    }
  }

  const spillDir = options.spillDir ?? path.join(os.homedir(), '.zerogravity', 'logs');
  fs.mkdirSync(spillDir, { recursive: true });
  const spillId = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const spillFilePath = path.join(spillDir, `cmd-${spillId}.log`);
  fs.writeFileSync(spillFilePath, cleaned, 'utf8');

  const sections: string[] = [];
  sections.push(
    `[LOG CONDENSED] ${lines.length} lines -> showing ${highlightedErrors.length} error highlights + last ${tailLines} lines (full log: ${spillFilePath})`
  );
  if (highlightedErrors.length > 0) {
    sections.push('--- Error Highlights ---');
    sections.push(highlightedErrors.join('\n'));
  }
  sections.push(`--- Last ${tailLines} Lines ---`);
  sections.push(tail.join('\n'));

  const condensedText = sections.join('\n');
  const delta = formatTokenDelta(raw, condensedText);

  return {
    condensedText,
    spillFilePath,
    originalLines: lines.length,
    tokensSaved: delta.tokensSaved,
    savingsPercent: delta.savingsPercent,
  };
}

export function leanRun(options: LeanRunOptions): Promise<LeanRunResult> {
  return new Promise((resolve) => {
    exec(
      options.command,
      {
        cwd: path.resolve(options.cwd),
        timeout: options.timeoutMs ?? 60_000,
        maxBuffer: 8 * 1024 * 1024,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        const combined = [stdout, stderr].filter(Boolean).join('\n');
        const exitCode =
          error && typeof (error as { code?: unknown }).code === 'number'
            ? ((error as { code: number }).code)
            : error
              ? 1
              : 0;

        const condensed = condenseLogOutput(combined, {
          tailLines: options.tailLines,
          spillDir: options.spillDir,
        });

        resolve({
          exitCode,
          ...condensed,
        });
      }
    );
  });
}
