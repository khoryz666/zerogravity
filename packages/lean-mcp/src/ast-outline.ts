import path from 'node:path';
import type { SymbolOutlineItem } from '@zerogravity/shared';

function findBraceBlockEnd(lines: string[], startIdx: number): number {
  let depth = 0;
  let seenOpen = false;
  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i];
    for (let j = 0; j < line.length; j++) {
      const ch = line[j];
      if (ch === '{') {
        depth++;
        seenOpen = true;
      } else if (ch === '}') {
        depth--;
        if (seenOpen && depth <= 0) {
          return i + 1;
        }
      }
    }
    if (!seenOpen && line.trimEnd().endsWith(';')) {
      return i + 1;
    }
  }
  return Math.min(lines.length, startIdx + 1);
}

function findPythonBlockEnd(lines: string[], startIdx: number): number {
  const baseIndent = lines[startIdx].match(/^(\s*)/)?.[1].length ?? 0;
  let lastContentLine = startIdx + 1;
  for (let i = startIdx + 1; i < lines.length; i++) {
    const raw = lines[i];
    if (raw.trim() === '' || raw.trim().startsWith('#')) continue;
    const indent = raw.match(/^(\s*)/)?.[1].length ?? 0;
    if (indent <= baseIndent) {
      return lastContentLine;
    }
    lastContentLine = i + 1;
  }
  return lastContentLine;
}

/**
 * Extracts a compact structural symbol outline (names + line ranges) at 0 LLM tokens.
 * Supports TS/JS, Python, Go, Rust, and generic C-like languages.
 */
export function extractOutline(filePath: string, content: string): SymbolOutlineItem[] {
  const ext = path.extname(filePath).toLowerCase();
  const lines = content.split(/\r?\n/);
  const items: SymbolOutlineItem[] = [];

  if (ext === '.py') {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const cls = line.match(/^(\s*)class\s+([A-Za-z_]\w*)/);
      if (cls) {
        items.push({
          kind: 'class',
          name: cls[2],
          startLine: i + 1,
          endLine: findPythonBlockEnd(lines, i),
          signature: line.trim(),
        });
        continue;
      }
      const fn = line.match(/^(\s*)(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/);
      if (fn) {
        items.push({
          kind: fn[1].length > 0 ? 'method' : 'function',
          name: fn[2],
          startLine: i + 1,
          endLine: findPythonBlockEnd(lines, i),
          signature: line.trim(),
        });
      }
    }
    return items;
  }

  // TS / JS / Go / Rust / Java / C# structural patterns
  const patterns: Array<{ kind: SymbolOutlineItem['kind']; regex: RegExp }> = [
    { kind: 'class', regex: /^(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/ },
    { kind: 'interface', regex: /^(?:export\s+)?interface\s+([A-Za-z_$][\w$]*)/ },
    { kind: 'type', regex: /^(?:export\s+)?type\s+([A-Za-z_$][\w$]*)\s*(?:<[^>]+>)?\s*=/ },
    { kind: 'enum', regex: /^(?:export\s+)?(?:const\s+)?enum\s+([A-Za-z_$][\w$]*)/ },
    { kind: 'function', regex: /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s+([A-Za-z_$][\w$]*)/ },
    { kind: 'function', regex: /^(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)/ },
    { kind: 'function', regex: /^func\s+(?:\([^)]+\)\s+)?([A-Za-z_]\w*)/ },
    { kind: 'const', regex: /^export\s+(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\(|[A-Za-z_$])/ },
  ];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) {
      continue;
    }

    let matched = false;
    for (const { kind, regex } of patterns) {
      const m = trimmed.match(regex);
      if (m) {
        items.push({
          kind,
          name: m[1],
          startLine: i + 1,
          endLine: findBraceBlockEnd(lines, i),
          signature: trimmed.replace(/\{\s*$/, '').trim(),
        });
        matched = true;
        break;
      }
    }

    // Class methods (indented 2+ spaces inside TS/JS classes)
    if (!matched && /^\s{2,}(?:public|private|protected|static|async|readonly|override|\s)*([A-Za-z_$][\w$]*)\s*(?:<[^>]+>)?\([^)]*\)\s*(?::[^{;]+)?\{/.test(lines[i])) {
      const m = trimmed.match(/^(?:(?:public|private|protected|static|async|readonly|override)\s+)*([A-Za-z_$][\w$]*)\s*(?:<[^>]+>)?\(/);
      if (m && !['if', 'for', 'while', 'switch', 'catch'].includes(m[1])) {
        items.push({
          kind: 'method',
          name: m[1],
          startLine: i + 1,
          endLine: findBraceBlockEnd(lines, i),
          signature: trimmed.replace(/\{\s*$/, '').trim(),
        });
      }
    }
  }

  return items;
}

export function formatOutline(filePath: string, totalLines: number, items: SymbolOutlineItem[]): string {
  const header = `[OUTLINE] ${filePath} (${totalLines} lines) — request specific startLine..endLine with lean_read`;
  if (items.length === 0) {
    return `${header}\n(no top-level symbols detected; use lean_read with startLine/endLine slices)`;
  }
  const rows = items.map(
    (item) => `  L${item.startLine}-L${item.endLine} [${item.kind}] ${item.signature}`
  );
  return `${header}\n${rows.join('\n')}`;
}
