/**
 * Typed IPC client used by VSCodium's `contrib/zerogravity` workbench views
 * to communicate with the local `@zerogravity/daemon` server over loopback HTTP/SSE.
 */
export interface DaemonPreviewResponse {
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

export class ZerogravityDaemonClient {
  private readonly baseUrl: string;

  constructor(baseUrl = 'http://127.0.0.1:47821') {
    this.baseUrl = baseUrl.replace(/\/$/, '');
  }

  async health(): Promise<{ ok: boolean; service: string; workspaceRoot: string }> {
    const res = await fetch(`${this.baseUrl}/health`);
    if (!res.ok) throw new Error(`Daemon health check failed (${res.status})`);
    return res.json();
  }

  async previewTask(payload: Record<string, unknown>): Promise<DaemonPreviewResponse> {
    const res = await fetch(`${this.baseUrl}/api/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`Preview failed (${res.status})`);
    return res.json();
  }
}
