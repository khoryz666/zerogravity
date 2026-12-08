import * as vscode from 'vscode';

/**
 * Native VS Code Quick Fix lightbulb provider: triggers Zerogravity with ONLY
 * the diagnostic message + +-8 surrounding lines (never the full file).
 */
export class ZerogravityDiagnosticFixProvider implements vscode.CodeActionProvider {
  static readonly providedCodeActionKinds = [vscode.CodeActionKind.QuickFix];

  provideCodeActions(
    document: vscode.TextDocument,
    _range: vscode.Range,
    context: vscode.CodeActionContext
  ): vscode.CodeAction[] {
    if (context.diagnostics.length === 0) return [];

    const diag = context.diagnostics[0];
    const action = new vscode.CodeAction(
      `Zerogravity: Fix "${diag.message.slice(0, 60)}" (lean context)`,
      vscode.CodeActionKind.QuickFix
    );
    action.diagnostics = [diag];
    action.command = {
      command: 'zerogravity.fixDiagnostic',
      title: 'Fix with Zerogravity',
      arguments: [
        document.uri.fsPath,
        Math.max(1, diag.range.start.line + 1 - 8),
        Math.min(document.lineCount, diag.range.end.line + 1 + 8),
        diag.message,
      ],
    };
    return [action];
  }
}
