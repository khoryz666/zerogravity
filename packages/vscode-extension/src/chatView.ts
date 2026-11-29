import * as vscode from 'vscode';
import type { DaemonBridge, LedgerResponse, PreviewResponse } from './daemonBridge';
import type { ZerogravityStatusBar } from './statusBar';

export interface ScopedPromptRequest {
  userTask: string;
  filePath?: string;
  startLine?: number;
  endLine?: number;
  tier?: 'tier1-cheap' | 'tier2-frontier';
  autoSend?: boolean;
}

export class ZerogravityChatViewProvider implements vscode.WebviewViewProvider {
  static readonly viewType = 'zerogravity.chatView';

  private view: vscode.WebviewView | undefined;
  sessionId = `zg-${Date.now()}`;

  constructor(
    private readonly daemon: DaemonBridge,
    private readonly statusBar: ZerogravityStatusBar,
    private readonly workspaceRoot: string
  ) {}

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = { enableScripts: true };
    webviewView.webview.html = this.getHtml();

    webviewView.webview.onDidReceiveMessage(async (msg: Record<string, unknown>) => {
      try {
        if (msg.type === 'init') {
          await this.pushInitialState();
        } else if (msg.type === 'newSession') {
          this.sessionId = `zg-${Date.now()}`;
          this.post({
            type: 'sessionSwitched',
            sessionId: this.sessionId,
            title: 'New Conversation',
            messages: [],
          });
          await this.refreshLedger();
          await this.pushSessions();
        } else if (msg.type === 'loadSession') {
          const targetId = String(msg.sessionId);
          const data = await this.daemon.getJson<{
            session: Record<string, unknown>;
            messages: Array<Record<string, unknown>>;
            ledger: LedgerResponse;
          }>(`/api/sessions/${encodeURIComponent(targetId)}`);
          this.sessionId = targetId;
          this.statusBar.update(data.ledger);
          this.post({
            type: 'sessionSwitched',
            sessionId: targetId,
            title: String(data.session?.title ?? 'Conversation'),
            session: data.session,
            messages: data.messages,
            ledger: data.ledger,
          });
        } else if (msg.type === 'deleteSession') {
          const targetId = String(msg.sessionId);
          await this.daemon.deleteJson(`/api/sessions/${encodeURIComponent(targetId)}`);
          if (this.sessionId === targetId) {
            this.sessionId = `zg-${Date.now()}`;
            this.post({
              type: 'sessionSwitched',
              sessionId: this.sessionId,
              title: 'New Conversation',
              messages: [],
            });
          }
          await this.pushSessions();
        } else if (msg.type === 'saveConfig') {
          const updated = await this.daemon.postJson<Record<string, unknown>>(
            '/api/config',
            msg.payload
          );
          this.post({ type: 'configSaved', config: updated });
        } else if (msg.type === 'preview') {
          const preview = await this.daemon.postJson<PreviewResponse>('/api/preview', {
            sessionId: this.sessionId,
            cwd: this.workspaceRoot,
            ...(msg.payload as Record<string, unknown>),
          });
          this.post({ type: 'previewResult', preview });
        } else if (msg.type === 'execute') {
          await this.daemon.streamExecute(
            {
              sessionId: this.sessionId,
              cwd: this.workspaceRoot,
              ...(msg.payload as Record<string, unknown>),
            },
            (event, data) => {
              this.post({ type: 'streamEvent', event, data });
            }
          );
          await this.refreshLedger();
          await this.pushSessions();
          await this.pushFilesChanged();
        } else if (msg.type === 'reviewDiff') {
          await vscode.commands.executeCommand('workbench.view.scm');
        } else if (msg.type === 'probeAgy') {
          await vscode.commands.executeCommand('zerogravity.probeAgyQuota');
        } else if (msg.type === 'copyText') {
          await vscode.env.clipboard.writeText(String(msg.text ?? ''));
          vscode.window.setStatusBarMessage('Copied to clipboard', 1500);
        } else if (msg.type === 'restoreCheckpoint') {
          await vscode.commands.executeCommand('zerogravity.restoreCheckpoint');
        }
      } catch (err) {
        this.post({
          type: 'error',
          message: err instanceof Error ? err.message : String(err),
        });
      }
    });
  }

  async openWithScopedPrompt(req: ScopedPromptRequest): Promise<void> {
    await vscode.commands.executeCommand('zerogravity.chatView.focus');
    this.post({ type: 'prefillScoped', req });
  }

  async refreshLedger(): Promise<void> {
    try {
      const ledger = await this.daemon.getJson<LedgerResponse>(
        `/api/ledger/${encodeURIComponent(this.sessionId)}`
      );
      this.statusBar.update(ledger);
      this.post({ type: 'ledgerUpdate', ledger });
    } catch {
      // daemon starting
    }
  }

  private async pushSessions(): Promise<void> {
    try {
      const { sessions } = await this.daemon.getJson<{ sessions: Array<Record<string, unknown>> }>(
        '/api/sessions'
      );
      this.post({ type: 'sessionsList', sessions, activeSessionId: this.sessionId });
    } catch {
      // ignore
    }
  }

  private async pushFilesChanged(): Promise<void> {
    try {
      const diff = await this.daemon.getJson<{
        files: Array<{ path: string; status: string; additions: number; deletions: number }>;
      }>('/api/files-changed');
      this.post({ type: 'filesChanged', files: diff.files });
    } catch {
      // ignore
    }
  }

  private async pushInitialState(): Promise<void> {
    try {
      const [config, wsFiles, sessRes, catalog] = await Promise.all([
        this.daemon.getJson<Record<string, unknown>>('/api/config'),
        this.daemon.getJson<{ files: Array<{ path: string; lines: number; willOutline: boolean }> }>(
          '/api/workspace-files'
        ),
        this.daemon.getJson<{ sessions: Array<Record<string, unknown>> }>('/api/sessions'),
        this.daemon.getJson<Record<string, unknown>>('/api/catalog'),
      ]);
      this.post({
        type: 'initData',
        config,
        files: wsFiles.files,
        sessions: sessRes.sessions,
        catalog,
        activeSessionId: this.sessionId,
      });
      await this.refreshLedger();
      await this.pushFilesChanged();
    } catch (err) {
      this.post({
        type: 'error',
        message: `Daemon unavailable: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  private post(message: unknown): void {
    void this.view?.webview.postMessage(message);
  }

  private getHtml(): string {
    return /* html */ `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<style>
  :root {
    --bg: var(--vscode-sideBar-background, #181818);
    --rail-bg: color-mix(in srgb, var(--vscode-sideBar-background, #181818) 92%, #000000 8%);
    --surface: color-mix(in srgb, var(--vscode-editor-background, #1e1e1e) 90%, #ffffff 4%);
    --surface-hover: color-mix(in srgb, var(--vscode-editor-background, #1e1e1e) 82%, #ffffff 8%);
    --border: color-mix(in srgb, var(--vscode-foreground, #e5e5e5) 11%, transparent);
    --border-strong: color-mix(in srgb, var(--vscode-foreground, #e5e5e5) 19%, transparent);
    --text: var(--vscode-foreground, #e5e5e5);
    --muted: var(--vscode-descriptionForeground, #8e8e8e);
    --code-bg: color-mix(in srgb, var(--vscode-foreground, #ffffff) 8%, transparent);
    --code-fg: #e2d8b4;
    --blue: #1a8cff;
    --green: #4ade80;
    --red: #f87171;
    --mint: #10B981;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    height: 100vh;
    background: var(--bg);
    color: var(--text);
    font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
    font-size: 13.5px;
    line-height: 1.6;
    -webkit-font-smoothing: antialiased;
    overflow: hidden;
  }

  .app {
    display: flex;
    flex-direction: column;
    height: 100vh;
  }

  /* Minimal Top Bar */
  .topbar {
    height: 40px;
    padding: 0 10px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-shrink: 0;
    border-bottom: 1px solid var(--border);
  }
  .topbar-left, .topbar-right {
    display: flex;
    align-items: center;
    gap: 2px;
    min-width: 0;
  }
  .topbar-left { flex: 1; }
  .conv-title {
    margin-left: 6px;
    font-size: 13px;
    font-weight: 500;
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .icon-btn {
    width: 28px;
    height: 28px;
    border-radius: 7px;
    border: none;
    background: transparent;
    color: var(--muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
  }
  .icon-btn:hover, .icon-btn.active {
    background: var(--surface-hover);
    color: var(--text);
  }
  .icon-btn svg {
    width: 15px;
    height: 15px;
    stroke: currentColor;
    fill: none;
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  /* Real Docked 3-Column Layout: [Left History Sidebar] [Main Chat] [Right Inspector Sidebar] */
  .workspace {
    flex: 1;
    display: flex;
    min-height: 0;
    overflow: hidden;
  }

  .dock-left {
    width: 230px;
    flex-shrink: 0;
    background: var(--rail-bg);
    border-right: 1px solid var(--border);
    display: none;
    flex-direction: column;
    padding: 10px 8px;
    gap: 8px;
    overflow-y: auto;
  }
  .dock-left.open { display: flex; }

  .dock-right {
    width: 250px;
    flex-shrink: 0;
    background: var(--rail-bg);
    border-left: 1px solid var(--border);
    display: none;
    flex-direction: column;
    padding: 10px;
    gap: 10px;
    overflow-y: auto;
  }
  .dock-right.open { display: flex; }

  .center-col {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    position: relative;
  }

  .rail-header {
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--muted);
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 0 2px;
  }
  .rail-input {
    width: 100%;
    background: var(--surface);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: 9px;
    padding: 6px 8px;
    font-size: 12px;
    outline: none;
  }
  .rail-input:focus { border-color: var(--blue); }

  .session-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 7px 8px;
    border-radius: 10px;
    cursor: pointer;
  }
  .session-row:hover { background: var(--surface-hover); }
  .session-row.active { background: rgba(26, 140, 255, 0.14); }
  .session-info { min-width: 0; flex: 1; }
  .session-name {
    font-size: 12.5px;
    font-weight: 500;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .session-sub {
    font-size: 10.5px;
    color: var(--muted);
    font-family: var(--vscode-editor-font-family, monospace);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* Conversation Stream */
  .stream {
    flex: 1;
    overflow-y: auto;
    padding: 16px 16px 10px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .empty-canvas {
    margin: auto;
    text-align: center;
    max-width: 290px;
    color: var(--muted);
  }
  .empty-canvas h3 {
    margin: 10px 0 6px;
    font-size: 15px;
    font-weight: 600;
    color: var(--text);
  }
  .empty-canvas p {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.55;
  }

  .msg-user {
    align-self: flex-end;
    max-width: 90%;
    padding: 9px 13px;
    border-radius: 14px;
    background: var(--surface);
    border: 1px solid var(--border);
    white-space: pre-wrap;
    word-break: break-word;
  }
  .msg-assistant {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .md-body p { margin: 0 0 8px; }
  .md-body p:last-child { margin-bottom: 0; }
  .md-body ul { margin: 4px 0 8px; padding-left: 18px; }
  .md-body li { margin: 4px 0; }
  .md-body code {
    font-family: var(--vscode-editor-font-family, Consolas, monospace);
    font-size: 12px;
    background: var(--code-bg);
    color: var(--code-fg);
    padding: 1px 5px;
    border-radius: 5px;
  }
  .md-body pre {
    margin: 8px 0;
    padding: 10px 12px;
    border-radius: 10px;
    background: #141414;
    border: 1px solid var(--border);
    overflow-x: auto;
  }
  .md-body pre code { background: none; color: var(--text); padding: 0; }

  .msg-warn {
    padding: 9px 12px;
    border-radius: 12px;
    border: 1px solid rgba(250, 204, 21, 0.35);
    background: rgba(250, 204, 21, 0.08);
    color: #fde047;
    font-size: 12px;
  }
  .msg-err {
    padding: 9px 12px;
    border-radius: 12px;
    border: 1px solid rgba(248, 113, 113, 0.35);
    background: rgba(248, 113, 113, 0.08);
    color: #fca5a5;
    font-size: 12px;
  }

  .msg-actions {
    display: flex;
    align-items: center;
    gap: 4px;
    color: var(--muted);
    font-size: 11.5px;
  }
  .msg-actions .meta-text { margin-left: 6px; color: var(--muted); }
  .msg-actions .saved-tag {
    color: var(--mint);
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 11px;
    margin-left: 6px;
  }

  /* Separate grey smaller working indicator */
  .working-status {
    font-size: 11.5px;
    color: var(--muted);
    font-style: italic;
    letter-spacing: 0.01em;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    animation: zgPulse 1.4s ease-in-out infinite;
  }
  .working-status.hidden { display: none; }
  @keyframes zgPulse {
    0%, 100% { opacity: 0.55; }
    50% { opacity: 1; }
  }

  /* Inline Files Changed Card */
  .files-card {
    display: none;
    margin: 0 14px 8px;
    padding: 9px 12px;
    border-radius: 12px;
    background: var(--surface);
    border: 1px solid var(--border);
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 12.5px;
  }
  .files-card.visible { display: flex; }
  .files-card-left { display: flex; align-items: center; gap: 7px; color: var(--muted); }
  .diff-add { color: var(--green); font-family: var(--vscode-editor-font-family, monospace); font-size: 12px; }
  .diff-del { color: var(--red); font-family: var(--vscode-editor-font-family, monospace); font-size: 12px; }
  .review-btn {
    border: 1px solid var(--border-strong);
    background: var(--surface-hover);
    color: var(--text);
    border-radius: 8px;
    padding: 4px 10px;
    font-size: 12px;
    cursor: pointer;
  }

  /* Composer & Click Menus */
  .composer-wrap {
    padding: 4px 12px 12px;
    position: relative;
  }
  .composer {
    border-radius: 16px;
    background: var(--surface);
    border: 1px solid var(--border-strong);
    padding: 11px 12px 9px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .composer:focus-within {
    border-color: color-mix(in srgb, var(--text) 32%, transparent);
  }
  .chips { display: flex; flex-wrap: wrap; gap: 5px; }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 2px 8px;
    border-radius: 8px;
    font-size: 11px;
    font-family: var(--vscode-editor-font-family, monospace);
    background: var(--surface-hover);
    border: 1px solid var(--border);
  }
  .chip .x { cursor: pointer; opacity: 0.7; }

  textarea#prompt {
    width: 100%;
    border: none;
    background: transparent;
    color: var(--text);
    font-family: inherit;
    font-size: 13.5px;
    line-height: 1.45;
    resize: none;
    min-height: 36px;
    max-height: 160px;
    outline: none;
  }
  textarea#prompt::placeholder { color: var(--muted); }

  .composer-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .composer-left, .composer-right {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
  }
  .composer-right { flex-shrink: 0; gap: 6px; }

  .model-trigger {
    border: none;
    background: transparent;
    color: var(--muted);
    border-radius: 9px;
    padding: 4px 8px;
    font-size: 12.5px;
    font-family: inherit;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: 260px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .model-trigger:hover { background: var(--surface-hover); color: var(--text); }
  .model-trigger .model-name { color: var(--text); font-weight: 500; }

  .token-mini {
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 11px;
    color: var(--muted);
    padding: 3px 7px;
    border-radius: 8px;
    border: none;
    background: transparent;
    cursor: pointer;
  }
  .token-mini:hover { background: var(--surface-hover); color: var(--mint); }

  .send-circle {
    width: 30px;
    height: 30px;
    border-radius: 50%;
    border: none;
    background: var(--blue);
    color: #fff;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }
  .send-circle:hover { filter: brightness(1.12); }
  .send-circle svg {
    width: 15px; height: 15px; stroke: currentColor; fill: none;
    stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round;
  }

  /* Click-Opened Menus Above Composer (Slash Commands, Model Selector, Attach) */
  .menu-panel {
    display: none;
    position: absolute;
    left: 12px;
    right: 12px;
    bottom: 100%;
    margin-bottom: 6px;
    padding: 10px;
    border-radius: 14px;
    background: #202020;
    border: 1px solid var(--border-strong);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
    z-index: 50;
    flex-direction: column;
    gap: 8px;
    max-height: 320px;
    overflow-y: auto;
  }
  .menu-panel.open { display: flex; }

  .slash-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 6px 9px;
    border-radius: 9px;
    cursor: pointer;
  }
  .slash-row:hover, .slash-row.selected { background: var(--surface-hover); }
  .slash-cmd {
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 12px;
    font-weight: 600;
    color: var(--blue);
    white-space: nowrap;
  }
  .slash-desc {
    font-size: 11.5px;
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* Antigravity-style Model Picker Menu */
  .model-menu {
    display: none;
    position: absolute;
    left: 12px;
    bottom: 100%;
    margin-bottom: 8px;
    width: min(310px, calc(100% - 24px));
    border-radius: 14px;
    background: #1d1d1d;
    border: 1px solid var(--border-strong);
    box-shadow: 0 14px 36px rgba(0, 0, 0, 0.55);
    z-index: 60;
    flex-direction: column;
    overflow: visible;
  }
  .model-menu.open { display: flex; }
  .mm-flyout {
    display: none;
    position: absolute;
    left: calc(100% + 6px);
    min-width: 145px;
    padding: 5px;
    border-radius: 12px;
    background: #1d1d1d;
    border: 1px solid var(--border-strong);
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.55);
    z-index: 70;
    flex-direction: column;
    gap: 2px;
  }
  .mm-flyout.open { display: flex; }
  .mm-fly-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 10px;
    border-radius: 8px;
    border: none;
    background: transparent;
    color: var(--text);
    font-size: 12.5px;
    cursor: pointer;
    text-align: left;
  }
  .mm-fly-item:hover { background: var(--surface-hover); }
  .mm-fly-item.active { background: rgba(26, 140, 255, 0.16); }

  /* Interactive AI Question Card */
  .q-card {
    padding: 11px 13px;
    border-radius: 13px;
    background: var(--surface);
    border: 1px solid var(--border-strong);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .q-title { font-size: 12.5px; font-weight: 500; color: var(--text); }
  .q-opts { display: flex; flex-wrap: wrap; gap: 6px; }
  .q-opt-btn {
    border: 1px solid var(--border-strong);
    background: var(--surface-hover);
    color: var(--text);
    border-radius: 9px;
    padding: 5px 10px;
    font-size: 12px;
    cursor: pointer;
  }
  .q-opt-btn:hover { border-color: var(--blue); background: rgba(26, 140, 255, 0.14); }
  .mm-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 12px 6px;
    font-size: 12px;
    font-weight: 500;
    color: var(--muted);
  }
  .mm-prov-tabs {
    display: inline-flex;
    background: #141414;
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 2px;
    gap: 2px;
  }
  .mm-prov-tab {
    border: none;
    background: transparent;
    color: var(--muted);
    font-size: 11px;
    font-weight: 500;
    padding: 3px 8px;
    border-radius: 6px;
    cursor: pointer;
  }
  .mm-prov-tab.active {
    background: #2a2a2a;
    color: var(--text);
  }
  .mm-list {
    display: flex;
    flex-direction: column;
    padding: 4px 6px;
    max-height: 290px;
    overflow-y: auto;
  }
  .mm-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 7px 8px;
    border-radius: 9px;
    cursor: pointer;
    font-size: 13px;
  }
  .mm-row:hover { background: var(--surface-hover); }
  .mm-row-left {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
  }
  .mm-icon {
    width: 16px;
    height: 16px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .mm-name {
    color: var(--text);
    font-weight: 500;
    white-space: nowrap;
  }
  .mm-variant {
    color: var(--muted);
    font-weight: 400;
    font-size: 12.5px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .mm-right {
    color: var(--muted);
    font-size: 13px;
    flex-shrink: 0;
  }
  .mm-row.selected .mm-right { color: var(--text); }
  .mm-variants {
    display: none;
    flex-wrap: wrap;
    gap: 5px;
    padding: 4px 8px 8px 33px;
  }
  .mm-variants.open { display: flex; }
  .mm-var-pill {
    border: 1px solid var(--border);
    background: #161616;
    color: var(--muted);
    border-radius: 7px;
    padding: 3px 9px;
    font-size: 11.5px;
    cursor: pointer;
  }
  .mm-var-pill:hover { border-color: var(--border-strong); color: var(--text); }
  .mm-var-pill.active {
    border-color: var(--blue);
    background: rgba(26, 140, 255, 0.16);
    color: var(--text);
  }
  .mm-footer-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 9px 14px;
    border-top: 1px solid var(--border);
    cursor: pointer;
    color: var(--muted);
    font-size: 12.5px;
  }
  .mm-footer-row:hover { background: var(--surface-hover); color: var(--text); }
  .mm-footer-info {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 14px;
    border-top: 1px solid var(--border);
    background: #191919;
  }
  .mm-footer-title { font-size: 12.5px; font-weight: 600; color: var(--text); }
  .mm-footer-sub { font-size: 11px; color: var(--muted); margin-top: 1px; }
  .mm-footer-btn {
    border: 1px solid var(--border-strong);
    background: #252525;
    color: var(--text);
    border-radius: 8px;
    padding: 5px 10px;
    font-size: 11.5px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
  }
  .mm-footer-btn:hover { background: #2f2f2f; }

  .field { display: flex; flex-direction: column; gap: 4px; }
  .field label { font-size: 11px; color: var(--muted); }
  .field select, .field input {
    width: 100%;
    background: #161616;
    color: var(--text);
    border: 1px solid var(--border-strong);
    border-radius: 9px;
    padding: 6px 8px;
    font-size: 12px;
    font-family: inherit;
    outline: none;
  }
  .field select:focus, .field input:focus { border-color: var(--blue); }

  .pf-row {
    display: flex;
    justify-content: space-between;
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 11px;
    padding: 2px 0;
    color: var(--muted);
  }
  .pf-row.head { color: var(--text); font-weight: 600; }
  .save-btn {
    border: none;
    border-radius: 9px;
    padding: 6px 12px;
    font-size: 12px;
    font-weight: 600;
    background: var(--blue);
    color: #fff;
    cursor: pointer;
  }
  .divider { height: 1px; background: var(--border); }
</style>
</head>
<body>
<div class="app">
  <!-- Minimal Top Bar -->
  <header class="topbar">
    <div class="topbar-left">
      <button class="icon-btn" id="btn-left-sidebar" title="Toggle Session History Sidebar">
        <svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="9" y1="4" x2="9" y2="20"/></svg>
      </button>
      <button class="icon-btn" id="btn-search-hist" title="Search Sessions">
        <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
      </button>
      <span class="conv-title" id="conv-title">New Conversation</span>
    </div>
    <div class="topbar-right">
      <button class="icon-btn" id="btn-new" title="New Conversation">
        <svg viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
      </button>
      <button class="icon-btn" id="btn-right-sidebar" title="Toggle Context AI & Pre-Flight Inspector Sidebar">
        <svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="15" y1="4" x2="15" y2="20"/></svg>
      </button>
    </div>
  </header>

  <!-- Docked 3-Column Workspace -->
  <div class="workspace">
    <!-- DOCKED LEFT SIDEBAR: Session History -->
    <aside class="dock-left" id="dock-left">
      <div class="rail-header">
        <span>Sessions</span>
        <span id="ledger-mini" style="color:var(--mint);">0 saved</span>
      </div>
      <input class="rail-input" id="hist-filter" type="text" placeholder="Search conversations..." />
      <div id="session-list" style="display:flex;flex-direction:column;gap:3px;"></div>
    </aside>

    <!-- CENTER COLUMN: Chat + Composer -->
    <section class="center-col">
      <main class="stream" id="stream">
        <div class="empty-canvas" id="empty-state">
          <svg width="42" height="42" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
            <defs><linearGradient id="zgOrb" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#059669"/><stop offset="0.5" stop-color="#10B981"/><stop offset="1" stop-color="#BEF264"/></linearGradient></defs>
            <g transform="rotate(-18 256 256)">
              <path fill-rule="evenodd" fill="url(#zgOrb)" d="M 256 92 C 352 90 410 170 408 262 C 406 356 344 424 252 422 C 160 420 104 350 106 258 C 108 166 166 94 256 92 Z M 286 150 C 334 150 362 196 360 244 C 358 294 326 330 282 328 C 238 326 212 288 214 240 C 216 192 242 150 286 150 Z"/>
              <circle cx="400" cy="400" r="24" fill="url(#zgOrb)"/>
              <circle cx="372" cy="440" r="10" fill="#BEF264"/>
            </g>
          </svg>
          <h3>Zerogravity</h3>
          <p>Type <code>/</code> for native Claude &amp; Antigravity slash commands, pick your exact model below, or open the sidebars to manage history &amp; Context AI.</p>
        </div>
      </main>

      <!-- Inline Files Changed Bar -->
      <div class="files-card" id="files-card">
        <div class="files-card-left">
          <span id="fc-count">0 files changed</span>
          <span class="diff-add" id="fc-add">+0</span>
          <span class="diff-del" id="fc-del">-0</span>
          <span>›</span>
        </div>
        <button class="review-btn" id="btn-review">Review</button>
      </div>

      <!-- Composer Area -->
      <div class="composer-wrap">
        <!-- Native / Slash Command Menu -->
        <div class="menu-panel" id="menu-slash">
          <div class="rail-header">
            <span id="slash-header">Native Slash Commands</span>
            <span style="font-weight:400;">Enter to select</span>
          </div>
          <div id="slash-list"></div>
        </div>

        <!-- Antigravity-Style Model Selector Menu -->
        <div class="model-menu" id="menu-model">
          <div class="mm-header">
            <span>Model</span>
            <div class="mm-prov-tabs">
              <button class="mm-prov-tab active" id="tab-agy">Antigravity</button>
              <button class="mm-prov-tab" id="tab-claude">Claude Code</button>
            </div>
          </div>
          <div class="mm-list" id="mm-list"></div>
          <div class="mm-flyout" id="mm-flyout"></div>
          <div class="mm-footer-row" id="mm-view-usage">
            <span style="display:inline-flex;align-items:center;gap:8px;">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 14l4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/></svg>
              View Usage
            </span>
            <span>›</span>
          </div>
          <div class="mm-footer-info">
            <div>
              <div class="mm-footer-title">Context AI (Tier-1)</div>
              <div class="mm-footer-sub" id="mm-ctx-label">Gemini 4 Hydrogen (Low)</div>
            </div>
            <button class="mm-footer-btn" id="mm-open-ctx">Configure</button>
          </div>
        </div>

        <!-- + Attach File Menu -->
        <div class="menu-panel" id="menu-attach">
          <div class="rail-header"><span>Attach File (Outline-First &gt;150L)</span></div>
          <div class="field">
            <select id="sel-file">
              <option value="">Select a workspace file...</option>
            </select>
          </div>
        </div>

        <div class="composer">
          <div class="chips" id="chips"></div>
          <textarea id="prompt" rows="2" placeholder="Ask anything, or type / for native slash commands..."></textarea>

          <div class="composer-bar">
            <div class="composer-left">
              <button class="icon-btn" id="btn-plus" title="Attach workspace file">
                <svg viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              </button>
              <button class="icon-btn" id="btn-slash" title="Browse native slash commands">
                <span style="font-family:var(--vscode-editor-font-family,monospace);font-weight:700;font-size:13px;">/</span>
              </button>

              <button class="model-trigger" id="btn-model-trigger" title="Switch Model">
                <span id="provider-logo" style="display:inline-flex;align-items:center;"></span>
                <span class="model-name" id="lbl-model">Gemini 4 Neon</span>
                <span class="mm-variant" id="lbl-variant">Medium</span>
                <svg width="12" height="12" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>
              </button>
            </div>

            <div class="composer-right">
              <button class="token-mini" id="btn-preview" title="Run 0-token pre-flight preview">0t</button>
              <button class="send-circle" id="btn-send" title="Send">
                <svg viewBox="0 0 24 24"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- DOCKED RIGHT SIDEBAR: Context AI & Pre-Flight Token Inspector -->
    <aside class="dock-right" id="dock-right">
      <div class="rail-header"><span>Context AI (Tier-1)</span></div>
      <div class="field">
        <label>Context Provider</label>
        <select id="ctx-provider">
          <option value="agy-cli">Antigravity (agy)</option>
          <option value="claude-cli">Claude Code</option>
        </select>
      </div>
      <div class="field">
        <label>Context Model</label>
        <select id="ctx-model"></select>
      </div>
      <div class="field">
        <label>Context Effort</label>
        <select id="ctx-effort">
          <option value="low" selected>Low (Min Tokens)</option>
          <option value="medium">Medium</option>
        </select>
      </div>
      <div class="field">
        <label>Execution Mode</label>
        <select id="ctx-exec-mode">
          <option value="auto" selected>Auto (Allow Tools &amp; Commands)</option>
          <option value="accept-edits">Accept Edits Only</option>
          <option value="plan">Plan (Read-Only)</option>
        </select>
      </div>
      <div class="field">
        <label>0-Token Repo Map</label>
        <select id="ctx-repomap">
          <option value="on" selected>Enabled</option>
          <option value="off">Disabled</option>
        </select>
      </div>
      <div style="display:flex;gap:6px;">
        <button class="save-btn" id="btn-save-ctx" style="flex:1;">Save</button>
        <button class="review-btn" id="btn-probe-agy">Quota</button>
      </div>

      <div class="divider"></div>
      <div class="rail-header">
        <span>Pre-Flight Breakdown</span>
        <button class="token-mini" id="btn-refresh-pf">Refresh</button>
      </div>
      <div id="pf-box">
        <div class="session-sub">Click 0t or Refresh to inspect exact token cost before sending.</div>
      </div>
    </aside>
  </div>
</div>

<script>
  const vscode = acquireVsCodeApi();
  const attached = [];
  let allSessions = [];
  let activeSessionId = '';
  let activeProvider = 'agy-cli';
  let activeModelId = 'gemini-4-neon-medium';
  let activeEffort = 'medium';
  let activeMode = 'auto';
  let browsingProvider = 'agy-cli';
  let expandedFamily = null;
  let activeAssistantBody = null;
  let activeAssistantMeta = null;
  let activeWorkingEl = null;
  let streamedText = '';
  let catalog = {
    models: {
      'claude-cli': [{ id: 'sonnet', label: 'Claude Sonnet (Latest Alias)' }],
      'agy-cli': [{ id: 'gemini-4-hydrogen-low', label: 'Gemini 4 Hydrogen (Low)' }],
    },
    slashCommands: { 'claude-cli': [], 'agy-cli': [] },
  };
  let slashIdx = 0;

  const CLAUDE_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="#D97757" xmlns="http://www.w3.org/2000/svg"><path d="m4.7144 15.9555 4.7174-2.6471.079-.2307-.079-.1275h-.2307l-.7893-.0486-2.6956-.0729-2.3375-.0971-2.2646-.1214-.5707-.1215-.5343-.7042.0546-.3522.4797-.3218.686.0608 1.5179.1032 2.2767.1578 1.6514.0972 2.4468.255h.3886l.0546-.1579-.1336-.0971-.1032-.0972L6.973 9.8356l-2.55-1.6879-1.3356-.9714-.7225-.4918-.3643-.4614-.1578-1.0078.6557-.7225.8803.0607.2246.0607.8925.686 1.9064 1.4754 2.4893 1.8336.3643.3035.1457-.1032.0182-.0728-.164-.2733-1.3539-2.4467-1.445-2.4893-.6435-1.032-.17-.6194c-.0607-.255-.1032-.4674-.1032-.7285L6.287.1335 6.6997 0l.9957.1336.419.3642.6192 1.4147 1.0018 2.2282 1.5543 3.0296.4553.8985.2429.8318.091.255h.1579v-.1457l.1275-1.706.2368-2.0947.2307-2.6957.0789-.7589.3764-.9107.7468-.4918.5828.2793.4797.686-.0668.4433-.2853 1.8517-.5586 2.9021-.3643 1.9429h.2125l.2429-.2429.9835-1.3053 1.6514-2.0643.7286-.8196.85-.9046.5464-.4311h1.0321l.759 1.1293-.34 1.1657-1.0625 1.3478-.8804 1.1414-1.2628 1.7-.7893 1.36.0729.1093.1882-.0183 2.8535-.607 1.5421-.2794 1.8396-.3157.8318.3886.091.3946-.3278.8075-1.967.4857-2.3072.4614-3.4364.8136-.0425.0304.0486.0607 1.5482.1457.6618.0364h1.621l3.0175.2247.7892.522.4736.6376-.079.4857-1.2142.6193-1.6393-.3886-3.825-.9107-1.3113-.3279h-.1822v.1093l1.0929 1.0686 2.0035 1.8092 2.5075 2.3314.1275.5768-.3218.4554-.34-.0486-2.2039-1.6575-.85-.7468-1.9246-1.621h-.1275v.17l.4432.6496 2.3436 3.5214.1214 1.0807-.17.3521-.6071.2125-.6679-.1214-1.3721-1.9246L14.38 17.959l-1.1414-1.9428-.1397.079-.674 7.2552-.3156.3703-.7286.2793-.6071-.4614-.3218-.7468.3218-1.4753.3886-1.9246.3157-1.53.2853-1.9004.17-.6314-.0121-.0425-.1397.0182-1.4328 1.9672-2.1796 2.9446-1.7243 1.8456-.4128.164-.7164-.3704.0667-.6618.4008-.5889 2.386-3.0357 1.4389-1.882.929-1.0868-.0062-.1579h-.0546l-6.3385 4.1164-1.1293.1457-.4857-.4554.0608-.7467.2307-.2429 1.9064-1.3114Z"/></svg>';
  const GEMINI_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><defs><clipPath id="gemClip"><path d="M11.04 19.32Q12 21.51 12 24q0-2.49.93-4.68.96-2.19 2.58-3.81t3.81-2.55Q21.51 12 24 12q-2.49 0-4.68-.93a12.3 12.3 0 0 1-3.81-2.58 12.3 12.3 0 0 1-2.58-3.81Q12 2.49 12 0q0 2.49-.96 4.68-.93 2.19-2.55 3.81a12.3 12.3 0 0 1-3.81 2.58Q2.49 12 0 12q2.49 0 4.68.96 2.19.93 3.81 2.55t2.55 3.81Z"/></clipPath></defs><g clip-path="url(#gemClip)"><rect x="0" y="0" width="12" height="12" fill="#EA4335"/><rect x="12" y="0" width="12" height="12" fill="#4285F4"/><rect x="0" y="12" width="12" height="12" fill="#FBBC05"/><rect x="12" y="12" width="12" height="12" fill="#34A853"/></g></svg>';

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function renderMarkdown(raw) {
    let html = escapeHtml(raw || '');
    html = html.replace(/\`\`\`([\\s\\S]*?)\`\`\`/g, (_, code) => '<pre><code>' + code.trim() + '</code></pre>');
    html = html.replace(/\`([^\`]+)\`/g, '<code>$1</code>');
    html = html.replace(/\\*\\*([^*]+)\\*\\*/g, '<strong>$1</strong>');
    const lines = html.split('\\n');
    const out = [];
    let inList = false;
    for (const line of lines) {
      if (/^\\s*[-*]\\s+/.test(line)) {
        if (!inList) { out.push('<ul>'); inList = true; }
        out.push('<li>' + line.replace(/^\\s*[-*]\\s+/, '') + '</li>');
      } else {
        if (inList) { out.push('</ul>'); inList = false; }
        if (line.trim()) out.push('<p>' + line + '</p>');
      }
    }
    if (inList) out.push('</ul>');
    return out.join('');
  }

  function closeMenus() {
    ['menu-slash', 'menu-model', 'menu-attach'].forEach((id) => $(id).classList.remove('open'));
    $('mm-flyout').classList.remove('open');
  }

  function fillModelSelect(selectEl, provider, preferredId) {
    const items = catalog.models[provider] || [];
    selectEl.innerHTML = '';
    for (const item of items) {
      const opt = document.createElement('option');
      opt.value = item.id;
      opt.textContent = item.label;
      selectEl.appendChild(opt);
    }
    if (preferredId && items.some((i) => i.id === preferredId)) {
      selectEl.value = preferredId;
    } else if (items.length > 0) {
      selectEl.value = items[0].id;
    }
  }

  function groupModelsByFamily(items) {
    const map = new Map();
    for (const item of items) {
      const m = item.label.match(/^(.+?)\s*\(([^)]+)\)$/);
      const family = m ? m[1].trim() : item.label;
      const variant = m ? m[2].trim() : 'Default';
      if (!map.has(family)) map.set(family, []);
      map.get(family).push({ id: item.id, label: item.label, variant });
    }
    return Array.from(map.entries()).map(([family, variants]) => ({ family, variants }));
  }

  function showFlyout(grp, rowEl) {
    const fly = $('mm-flyout');
    if (grp.variants.length <= 1) {
      fly.classList.remove('open');
      return;
    }
    fly.innerHTML = '';
    for (const v of grp.variants) {
      const btn = document.createElement('button');
      const isAct = v.id === activeModelId && browsingProvider === activeProvider;
      btn.className = 'mm-fly-item' + (isAct ? ' active' : '');
      btn.innerHTML = '<span>' + escapeHtml(v.variant) + '</span><span>' + (isAct ? '✓' : '') + '</span>';
      btn.onclick = (e) => {
        e.stopPropagation();
        selectModel(browsingProvider, v.id);
        closeMenus();
      };
      fly.appendChild(btn);
    }
    fly.style.top = Math.max(6, rowEl.offsetTop) + 'px';
    fly.classList.add('open');
  }

  function renderModelMenu() {
    $('tab-agy').classList.toggle('active', browsingProvider === 'agy-cli');
    $('tab-claude').classList.toggle('active', browsingProvider === 'claude-cli');
    $('mm-flyout').classList.remove('open');

    const items = catalog.models[browsingProvider] || [];
    const groups = groupModelsByFamily(items);
    const listEl = $('mm-list');
    listEl.innerHTML = '';

    for (const grp of groups) {
      const activeInGroup = grp.variants.find((v) => v.id === activeModelId && browsingProvider === activeProvider);
      const defaultVar = activeInGroup || grp.variants.find((v) => /medium/i.test(v.variant)) || grp.variants[0];
      const isClaude = browsingProvider === 'claude-cli' || grp.family.toLowerCase().includes('claude');
      const isOrch = grp.family.toLowerCase().includes('orchestrator');

      const row = document.createElement('div');
      row.className = 'mm-row' + (activeInGroup ? ' selected' : '');
      row.innerHTML =
        '<div class="mm-row-left">' +
          '<span class="mm-icon">' + (isOrch ? '' : isClaude ? CLAUDE_SVG : GEMINI_SVG) + '</span>' +
          '<span class="mm-name">' + escapeHtml(grp.family) + '</span>' +
          '<span class="mm-variant">' + escapeHtml(defaultVar.variant) + '</span>' +
        '</div>' +
        '<span class="mm-right">' + (activeInGroup ? '✓' : '›') + '</span>';

      row.onmouseenter = () => showFlyout(grp, row);
      row.onclick = () => {
        selectModel(browsingProvider, defaultVar.id);
        closeMenus();
      };
      listEl.appendChild(row);
    }
  }

  function selectModel(provider, modelId) {
    activeProvider = provider;
    browsingProvider = provider;
    activeModelId = modelId;
    const effMatch = modelId.match(/-(low|medium|high|xhigh)$/i);
    if (effMatch) activeEffort = effMatch[1].toLowerCase();
    syncModelTrigger();
  }

  function setPrimaryProvider(provider, preferredModel) {
    activeProvider = provider;
    browsingProvider = provider;
    const items = catalog.models[provider] || [];
    if (preferredModel && items.some((i) => i.id === preferredModel)) {
      activeModelId = preferredModel;
    } else if (items.length > 0) {
      const med = items.find((i) => i.id.includes('neon-medium')) || items[0];
      activeModelId = med.id;
    }
    syncModelTrigger();
    renderModelMenu();
  }

  function syncModelTrigger() {
    const items = catalog.models[activeProvider] || [];
    const found = items.find((i) => i.id === activeModelId);
    const label = found ? found.label : activeModelId;
    const m = label.match(/^(.+?)\s*\(([^)]+)\)$/);
    const family = m ? m[1].trim() : label;
    const variant = m ? m[2].trim() : '';

    const isClaudeModel = activeProvider === 'claude-cli' || activeModelId.toLowerCase().includes('claude');
    $('provider-logo').innerHTML = isClaudeModel ? CLAUDE_SVG : GEMINI_SVG;
    $('lbl-model').textContent = family;
    $('lbl-variant').textContent = variant;
  }

  function renderSlashMenu(filterQuery = '') {
    const cmds = (catalog.slashCommands[activeProvider] || []).filter((c) =>
      !filterQuery || c.command.toLowerCase().includes(filterQuery.toLowerCase())
    );
    $('slash-header').textContent =
      (activeProvider === 'agy-cli' ? 'Antigravity (agy)' : 'Claude Code') + ' Native Slash Commands';
    const list = $('slash-list');
    list.innerHTML = '';
    if (cmds.length === 0) {
      $('menu-slash').classList.remove('open');
      return;
    }
    slashIdx = Math.min(slashIdx, cmds.length - 1);
    cmds.forEach((c, i) => {
      const row = document.createElement('div');
      row.className = 'slash-row' + (i === slashIdx ? ' selected' : '');
      row.innerHTML = '<span class="slash-cmd">' + c.command + '</span><span class="slash-desc">' + escapeHtml(c.description) + '</span>';
      row.onclick = () => selectSlashCommand(c.command);
      list.appendChild(row);
    });
    $('menu-slash').classList.add('open');
  }

  function selectSlashCommand(cmd) {
    closeMenus();
    if (cmd === '/clear') {
      $('prompt').value = '';
      vscode.postMessage({ type: 'newSession' });
      return;
    }
    if (cmd === '/usage' && activeProvider === 'agy-cli') {
      $('prompt').value = '';
      vscode.postMessage({ type: 'probeAgy' });
      return;
    }
    $('prompt').value = cmd + ' ';
    $('prompt').focus();
  }

  function appendUserMsg(text) {
    const empty = $('empty-state');
    if (empty) empty.remove();
    const div = document.createElement('div');
    div.className = 'msg-user';
    div.textContent = text;
    $('stream').appendChild(div);
    $('stream').scrollTop = $('stream').scrollHeight;
  }

  function appendAssistantMsg(text, metaText = '', savedTokens = 0, workingLabel = '') {
    const empty = $('empty-state');
    if (empty) empty.remove();
    const wrap = document.createElement('div');
    wrap.className = 'msg-assistant';

    const working = document.createElement('div');
    working.className = 'working-status' + (workingLabel ? '' : ' hidden');
    working.textContent = workingLabel;

    const body = document.createElement('div');
    body.className = 'md-body';
    if (text) body.innerHTML = renderMarkdown(text);

    const actions = document.createElement('div');
    actions.className = 'msg-actions';
    actions.innerHTML =
      '<button class="icon-btn" title="Copy response"><svg viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg></button>' +
      '<button class="icon-btn" title="Restore checkpoint"><svg viewBox="0 0 24 24"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg></button>' +
      '<span class="meta-text"></span><span class="saved-tag"></span>';
    actions.children[0].onclick = () => vscode.postMessage({ type: 'copyText', text: body.textContent || '' });
    actions.children[1].onclick = () => vscode.postMessage({ type: 'restoreCheckpoint' });
    actions.querySelector('.meta-text').textContent = metaText || 'just now';
    if (savedTokens > 0) actions.querySelector('.saved-tag').textContent = '· saved ' + savedTokens + 't';

    wrap.appendChild(working);
    wrap.appendChild(body);
    wrap.appendChild(actions);
    $('stream').appendChild(wrap);
    $('stream').scrollTop = $('stream').scrollHeight;
    return { body, actions, working };
  }

  function renderChips() {
    const el = $('chips');
    el.innerHTML = '';
    attached.forEach((f, idx) => {
      const span = document.createElement('span');
      span.className = 'chip';
      const range = f.startLine ? ':' + f.startLine + '-' + f.endLine : '';
      span.innerHTML = '<span>@' + f.filePath + range + '</span><span class="x">×</span>';
      span.querySelector('.x').onclick = () => { attached.splice(idx, 1); renderChips(); };
      el.appendChild(span);
    });
  }

  function renderSessions(filterText = '') {
    const list = $('session-list');
    list.innerHTML = '';
    const q = filterText.trim().toLowerCase();
    const filtered = allSessions.filter((s) => !q || String(s.title).toLowerCase().includes(q));
    if (filtered.length === 0) {
      list.innerHTML = '<div class="session-sub" style="padding:4px;">No saved sessions.</div>';
      return;
    }
    for (const s of filtered) {
      const row = document.createElement('div');
      row.className = 'session-row' + (s.id === activeSessionId ? ' active' : '');
      row.innerHTML =
        '<div class="session-info"><div class="session-name"></div><div class="session-sub">' +
        s.model + ' · ' + s.messageCount + ' msgs</div></div>' +
        '<button class="icon-btn" title="Delete">×</button>';
      row.querySelector('.session-name').textContent = s.title;
      row.querySelector('.session-info').onclick = () => vscode.postMessage({ type: 'loadSession', sessionId: s.id });
      row.querySelector('.icon-btn').onclick = (e) => {
        e.stopPropagation();
        vscode.postMessage({ type: 'deleteSession', sessionId: s.id });
      };
      list.appendChild(row);
    }
  }

  function buildPayload(explicitTask) {
    return {
      userTask: (explicitTask !== undefined ? explicitTask : $('prompt').value.trim()) || '(preview context)',
      tier: 'tier2-frontier',
      providerOverride: activeProvider,
      modelOverride: activeModelId,
      effortOverride: activeEffort,
      mode: activeMode,
      includeRepoMap: $('ctx-repomap').value === 'on',
      attachedFiles: attached,
    };
  }

  function triggerSend() {
    const text = $('prompt').value.trim();
    if (!text) return;
    closeMenus();
    if (text === '/clear') { $('prompt').value = ''; vscode.postMessage({ type: 'newSession' }); return; }
    const payload = buildPayload(text);
    $('prompt').value = '';
    if ($('conv-title').textContent === 'New Conversation') {
      $('conv-title').textContent = text.slice(0, 48);
    }
    appendUserMsg(text);
    streamedText = '';
    const node = appendAssistantMsg('', $('lbl-model').textContent, 0, 'Working · ' + $('lbl-model').textContent + '...');
    activeAssistantBody = node.body;
    activeAssistantMeta = node.actions;
    activeWorkingEl = node.working;
    vscode.postMessage({ type: 'execute', payload });
  }

  // Docked Sidebar Toggles (Real Sidebars, NOT hover!)
  $('btn-left-sidebar').onclick = () => {
    const open = $('dock-left').classList.toggle('open');
    $('btn-left-sidebar').classList.toggle('active', open);
  };
  $('btn-search-hist').onclick = () => {
    $('dock-left').classList.add('open');
    $('btn-left-sidebar').classList.add('active');
    $('hist-filter').focus();
  };
  $('btn-right-sidebar').onclick = () => {
    const open = $('dock-right').classList.toggle('open');
    $('btn-right-sidebar').classList.toggle('active', open);
    if (open) vscode.postMessage({ type: 'preview', payload: buildPayload() });
  };

  $('hist-filter').oninput = (e) => renderSessions(e.target.value);
  $('btn-new').onclick = () => { closeMenus(); vscode.postMessage({ type: 'newSession' }); };
  $('btn-review').onclick = () => vscode.postMessage({ type: 'reviewDiff' });
  $('btn-probe-agy').onclick = () => vscode.postMessage({ type: 'probeAgy' });

  $('btn-model-trigger').onclick = () => {
    const wasOpen = $('menu-model').classList.contains('open');
    closeMenus();
    if (!wasOpen) {
      browsingProvider = activeProvider;
      expandedFamily = null;
      renderModelMenu();
      $('menu-model').classList.add('open');
    }
  };
  $('tab-agy').onclick = () => { browsingProvider = 'agy-cli'; expandedFamily = null; renderModelMenu(); };
  $('tab-claude').onclick = () => { browsingProvider = 'claude-cli'; expandedFamily = null; renderModelMenu(); };
  $('mm-view-usage').onclick = () => { closeMenus(); vscode.postMessage({ type: 'probeAgy' }); };
  $('mm-open-ctx').onclick = () => {
    closeMenus();
    $('dock-right').classList.add('open');
    $('btn-right-sidebar').classList.add('active');
  };
  $('btn-plus').onclick = () => {
    const wasOpen = $('menu-attach').classList.contains('open');
    closeMenus();
    if (!wasOpen) $('menu-attach').classList.add('open');
  };
  $('btn-slash').onclick = () => {
    const wasOpen = $('menu-slash').classList.contains('open');
    closeMenus();
    if (!wasOpen) { slashIdx = 0; renderSlashMenu(''); }
  };

  $('ctx-provider').onchange = () => fillModelSelect($('ctx-model'), $('ctx-provider').value);
  $('ctx-exec-mode').onchange = () => { activeMode = $('ctx-exec-mode').value; };
  $('btn-save-ctx').onclick = () => {
    const ctxOpt = $('ctx-model').options[$('ctx-model').selectedIndex];
    $('mm-ctx-label').textContent = ctxOpt ? ctxOpt.textContent : $('ctx-model').value;
    vscode.postMessage({
      type: 'saveConfig',
      payload: {
        routeConfig: {
          tier1: {
            provider: $('ctx-provider').value,
            model: $('ctx-model').value,
            effort: $('ctx-effort').value,
          },
          tier2: {
            provider: activeProvider,
            model: activeModelId,
            effort: activeEffort,
          },
        },
      },
    });
  };

  $('sel-file').onchange = (e) => {
    const v = e.target.value;
    if (v && !attached.some((a) => a.filePath === v && !a.startLine)) {
      attached.push({ filePath: v });
      renderChips();
    }
    e.target.value = '';
    closeMenus();
  };

  $('btn-preview').onclick = () => {
    $('dock-right').classList.add('open');
    $('btn-right-sidebar').classList.add('active');
    vscode.postMessage({ type: 'preview', payload: buildPayload() });
  };
  $('btn-refresh-pf').onclick = () => vscode.postMessage({ type: 'preview', payload: buildPayload() });

  $('btn-send').onclick = triggerSend;
  $('prompt').addEventListener('input', () => {
    const val = $('prompt').value;
    if (val.startsWith('/') && !val.includes(' ')) {
      slashIdx = 0;
      renderSlashMenu(val);
    } else {
      $('menu-slash').classList.remove('open');
    }
  });
  $('prompt').addEventListener('keydown', (e) => {
    if ($('menu-slash').classList.contains('open')) {
      const rows = $('slash-list').querySelectorAll('.slash-row');
      if (e.key === 'ArrowDown') { e.preventDefault(); slashIdx = (slashIdx + 1) % rows.length; renderSlashMenu($('prompt').value); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); slashIdx = (slashIdx - 1 + rows.length) % rows.length; renderSlashMenu($('prompt').value); return; }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const chosen = rows[slashIdx]?.querySelector('.slash-cmd')?.textContent;
        if (chosen) selectSlashCommand(chosen);
        return;
      }
      if (e.key === 'Escape') { closeMenus(); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      triggerSend();
    }
  });

  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (msg.type === 'initData') {
      if (msg.catalog) catalog = msg.catalog;
      const r = msg.config?.routeConfig;
      if (r) {
        setPrimaryProvider(r.tier2.provider, r.tier2.model);
        activeEffort = r.tier2.effort || 'medium';
        $('ctx-provider').value = r.tier1.provider;
        fillModelSelect($('ctx-model'), r.tier1.provider, r.tier1.model);
        $('ctx-effort').value = r.tier1.effort || 'low';
        const ctxOpt = $('ctx-model').options[$('ctx-model').selectedIndex];
        if (ctxOpt) $('mm-ctx-label').textContent = ctxOpt.textContent;
      } else {
        setPrimaryProvider('agy-cli', 'gemini-4-neon-medium');
        fillModelSelect($('ctx-model'), 'agy-cli', 'gemini-4-hydrogen-low');
      }
      const sel = $('sel-file');
      sel.innerHTML = '<option value="">Select a workspace file...</option>';
      for (const f of msg.files || []) {
        const opt = document.createElement('option');
        opt.value = f.path;
        opt.textContent = f.path + ' (' + f.lines + 'L' + (f.willOutline ? ' · OUTLINE' : '') + ')';
        sel.appendChild(opt);
      }
      allSessions = msg.sessions || [];
      activeSessionId = msg.activeSessionId || '';
      renderSessions();
    } else if (msg.type === 'sessionsList') {
      allSessions = msg.sessions || [];
      activeSessionId = msg.activeSessionId || '';
      renderSessions($('hist-filter').value);
    } else if (msg.type === 'sessionSwitched') {
      activeSessionId = msg.sessionId || '';
      $('conv-title').textContent = msg.title || 'New Conversation';
      $('stream').innerHTML = '';
      if (msg.session) setPrimaryProvider(msg.session.provider, msg.session.model);
      for (const m of msg.messages || []) {
        if (m.role === 'user') appendUserMsg(m.content);
        else if (m.role === 'error') {
          const d = document.createElement('div'); d.className = 'msg-err'; d.textContent = m.content; $('stream').appendChild(d);
        } else {
          appendAssistantMsg(m.content, '', m.tokensSaved || 0);
        }
      }
      renderSessions($('hist-filter').value);
    } else if (msg.type === 'ledgerUpdate') {
      const s = msg.ledger.summary;
      $('btn-preview').textContent = s.tokensSavedEstimate > 0 ? '-' + s.tokensSavedEstimate + 't' : '0t';
      $('ledger-mini').textContent = s.tokensSavedEstimate.toLocaleString() + ' saved';
    } else if (msg.type === 'filesChanged') {
      const files = msg.files || [];
      const card = $('files-card');
      if (files.length === 0) card.classList.remove('visible');
      else {
        const add = files.reduce((a, f) => a + (f.additions || 0), 0);
        const del = files.reduce((a, f) => a + (f.deletions || 0), 0);
        $('fc-count').textContent = files.length + (files.length === 1 ? ' file changed' : ' files changed');
        $('fc-add').textContent = '+' + add;
        $('fc-del').textContent = '-' + del;
        card.classList.add('visible');
      }
    } else if (msg.type === 'previewResult') {
      const b = msg.preview.brief;
      $('pf-box').innerHTML =
        '<div class="pf-row head"><span>Total: ' + b.estimatedTokens + ' tok</span><span style="color:var(--mint)">-' + b.tokensSavedByPreFlight + 't saved</span></div>' +
        b.sections.map((s) => '<div class="pf-row"><span>' + escapeHtml(s.label) + '</span><span>' + s.tokens + 't</span></div>').join('');
    } else if (msg.type === 'streamEvent') {
      if (msg.event === 'cli' && msg.data.type === 'text' && activeAssistantBody) {
        if (activeWorkingEl) activeWorkingEl.classList.add('hidden');
        streamedText += msg.data.text;
        activeAssistantBody.innerHTML = renderMarkdown(streamedText);
        $('stream').scrollTop = $('stream').scrollHeight;
      } else if (msg.event === 'cli' && msg.data.type === 'question') {
        if (activeWorkingEl) activeWorkingEl.classList.add('hidden');
        const card = document.createElement('div');
        card.className = 'q-card';
        const qTitle = document.createElement('div');
        qTitle.className = 'q-title';
        qTitle.textContent = msg.data.question;
        card.appendChild(qTitle);
        const opts = document.createElement('div');
        opts.className = 'q-opts';
        for (const opt of msg.data.options || []) {
          const btn = document.createElement('button');
          btn.className = 'q-opt-btn';
          btn.textContent = opt;
          btn.onclick = () => {
            $('prompt').value = opt;
            triggerSend();
          };
          opts.appendChild(btn);
        }
        card.appendChild(opts);
        $('stream').appendChild(card);
        $('stream').scrollTop = $('stream').scrollHeight;
      } else if (msg.event === 'cli' && msg.data.type === 'tool_use' && activeWorkingEl) {
        activeWorkingEl.classList.remove('hidden');
        activeWorkingEl.textContent = 'Using tool · ' + msg.data.name + '...';
      } else if (msg.event === 'cli' && msg.data.type === 'rate_limit') {
        if (activeWorkingEl) activeWorkingEl.classList.add('hidden');
        const d = document.createElement('div'); d.className = 'msg-warn'; d.textContent = msg.data.rawMessage; $('stream').appendChild(d);
      } else if (msg.event === 'cli' && msg.data.type === 'error') {
        if (activeWorkingEl) activeWorkingEl.classList.add('hidden');
        const d = document.createElement('div'); d.className = 'msg-err'; d.textContent = msg.data.message; $('stream').appendChild(d);
      } else if (msg.event === 'budget_blocked' || msg.event === 'error') {
        if (activeWorkingEl) activeWorkingEl.classList.add('hidden');
        const d = document.createElement('div'); d.className = 'msg-err'; d.textContent = msg.data.message; $('stream').appendChild(d);
      } else if (msg.event === 'done' && activeAssistantBody) {
        if (activeWorkingEl) activeWorkingEl.classList.add('hidden');
        if (!streamedText && msg.data.cliResult?.text) {
          activeAssistantBody.innerHTML = renderMarkdown(msg.data.cliResult.text);
        } else if (!streamedText && msg.data.cliResult?.stderr) {
          const d = document.createElement('div'); d.className = 'msg-err'; d.textContent = msg.data.cliResult.stderr; $('stream').appendChild(d);
        }
        const saved = msg.data.brief?.tokensSavedByPreFlight || 0;
        if (saved > 0 && activeAssistantMeta) {
          activeAssistantMeta.querySelector('.saved-tag').textContent = '· saved ' + saved + 't';
        }
      }
    } else if (msg.type === 'prefillScoped') {
      const r = msg.req;
      $('prompt').value = r.userTask;
      attached.length = 0;
      if (r.filePath) attached.push({ filePath: r.filePath, startLine: r.startLine, endLine: r.endLine });
      renderChips();
      $('dock-right').classList.add('open');
      $('btn-right-sidebar').classList.add('active');
      vscode.postMessage({ type: 'preview', payload: buildPayload() });
    } else if (msg.type === 'error') {
      const d = document.createElement('div'); d.className = 'msg-err'; d.textContent = msg.message; $('stream').appendChild(d);
    }
  });

  vscode.postMessage({ type: 'init' });
</script>
</body>
</html>`;
  }
}
