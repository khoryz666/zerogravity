import { ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import * as vscode from 'vscode';

export interface PreviewResponse {
  brief: {
    prompt: string;
    estimatedTokens: number;
    tokensSavedByPreFlight: number;
    sections: Array<{ label: string; tokens: number; tokensSaved: number }>;
  };
  budgetStatus: {
    sessionUsed: number;
    sessionLimit: number;
    dayUsed: number;
    dayLimit: number;
    state: 'ok' | 'warning' | 'blocked';
  };
}

export interface LedgerResponse {
  summary: {
    sessionId: string;
    inputTokens: number;
    cachedInputTokens: number;
    outputTokens: number;
    tokensSavedEstimate: number;
    wasteEventsCount: number;
    cacheHitPercent: number;
  };
  budget: {
    sessionUsed: number;
    sessionLimit: number;
    dayUsed: number;
    dayLimit: number;
    state: 'ok' | 'warning' | 'blocked';
  };
}

export class DaemonBridge {
  private proc: ChildProcess | undefined;
  private readonly port: number;
  readonly baseUrl: string;

  constructor(port = 47821) {
    this.port = port;
    this.baseUrl = `http://127.0.0.1:${port}`;
  }

  async ensureStarted(extensionPath: string, workspaceRoot: string): Promise<void> {
    if (await this.isHealthy()) return;

    // Locate daemon entrypoint (baked-in extension, monorepo sibling, or Documents\zerogravity)
    const candidates = [
      path.resolve(extensionPath, 'daemon-runtime', 'packages', 'daemon', 'dist', 'server.js'),
      path.resolve(extensionPath, '..', 'daemon', 'dist', 'server.js'),
      path.resolve(extensionPath, 'daemon', 'dist', 'server.js'),
      path.resolve(process.env.USERPROFILE ?? '', 'Documents', 'zerogravity', 'packages', 'daemon', 'dist', 'server.js'),
    ];
    const entry = candidates.find((p) => fs.existsSync(p));
    if (!entry) {
      vscode.window.showWarningMessage(
        'Zerogravity daemon build not found. Run `npm run typecheck` in the Zerogravity repo.'
      );
      return;
    }

    this.proc = spawn(process.execPath, [entry, String(this.port), workspaceRoot], {
      cwd: workspaceRoot,
      windowsHide: true,
      stdio: 'ignore',
    });

    // Wait briefly for loopback listener
    for (let i = 0; i < 20; i++) {
      if (await this.isHealthy()) return;
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  async isHealthy(): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/health`);
      return res.ok;
    } catch {
      return false;
    }
  }

  async getJson<T>(apiPath: string): Promise<T> {
    const res = await fetch(`${this.baseUrl}${apiPath}`);
    if (!res.ok) throw new Error(`Daemon ${apiPath} failed (${res.status})`);
    return (await res.json()) as T;
  }

  async postJson<T>(apiPath: string, body: unknown): Promise<T> {
    const res = await fetch(`${this.baseUrl}${apiPath}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Daemon ${apiPath} failed (${res.status})`);
    return (await res.json()) as T;
  }

  async deleteJson<T>(apiPath: string): Promise<T> {
    const res = await fetch(`${this.baseUrl}${apiPath}`, { method: 'DELETE' });
    if (!res.ok) throw new Error(`Daemon DELETE ${apiPath} failed (${res.status})`);
    return (await res.json()) as T;
  }

  async streamExecute(
    payload: Record<string, unknown>,
    onEvent: (event: string, data: Record<string, unknown>) => void
  ): Promise<void> {
    const res = await fetch(`${this.baseUrl}/api/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok || !res.body) {
      throw new Error(`Execute failed (${res.status})`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const frames = buf.split('\n\n');
      buf = frames.pop() ?? '';

      for (const frame of frames) {
        const evLine = frame.split('\n').find((l) => l.startsWith('event: '));
        const dataLine = frame.split('\n').find((l) => l.startsWith('data: '));
        if (!evLine || !dataLine) continue;
        onEvent(evLine.slice(7).trim(), JSON.parse(dataLine.slice(6)) as Record<string, unknown>);
      }
    }
  }

  dispose(): void {
    if (this.proc && !this.proc.killed) {
      this.proc.kill();
    }
  }
}
