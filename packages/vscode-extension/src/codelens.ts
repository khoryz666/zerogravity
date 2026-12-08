import * as vscode from 'vscode';

const SYMBOL_PATTERNS: RegExp[] = [
  /^(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/,
  /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s+([A-Za-z_$][\w$]*)/,
  /^(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/,
  /^(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)/,
  /^func\s+(?:\([^)]+\)\s+)?([A-Za-z_]\w*)/,
];

/**
 * Native VS Code CodeLens provider: surfaces subtle inline actions above
 * top-level functions & classes that send ONLY that symbol's line slice (0-token scoping).
 */
export class ZerogravityCodeLensProvider implements vscode.CodeLensProvider {
  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    const enabled = vscode.workspace
      .getConfiguration('zerogravity')
      .get<boolean>('enableCodeLens', true);
    if (!enabled) return [];

    const lenses: vscode.CodeLens[] = [];

    for (let i = 0; i < document.lineCount; i++) {
      const text = document.lineAt(i).text.trim();
      if (!text || text.startsWith('//') || text.startsWith('#')) continue;

      for (const re of SYMBOL_PATTERNS) {
        const m = text.match(re);
        if (m) {
          const name = m[1];
          const range = new vscode.Range(i, 0, i, text.length);
          const startLine = i + 1;
          const endLine = Math.min(document.lineCount, startLine + 40);

          lenses.push(
            new vscode.CodeLens(range, {
              title: '$(sparkle) ZG Explain',
              command: 'zerogravity.codeLensAction',
              arguments: ['Explain', document.uri.fsPath, startLine, endLine, name],
            }),
            new vscode.CodeLens(range, {
              title: 'Refactor',
              command: 'zerogravity.codeLensAction',
              arguments: ['Refactor', document.uri.fsPath, startLine, endLine, name],
            }),
            new vscode.CodeLens(range, {
              title: 'Tests',
              command: 'zerogravity.codeLensAction',
              arguments: ['Write unit tests for', document.uri.fsPath, startLine, endLine, name],
            })
          );
          break;
        }
      }
    }

    return lenses;
  }
}
