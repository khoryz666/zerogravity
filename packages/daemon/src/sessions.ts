import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import type { ProviderKind } from '@zerogravity/shared';

export interface ChatSessionRecord {
  id: string;
  title: string;
  provider: ProviderKind;
  model: string;
  cliSessionId?: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
}

export interface ChatMessageRecord {
  id: number;
  sessionId: string;
  role: 'user' | 'assistant' | 'system' | 'rate-limit' | 'error';
  content: string;
  timestamp: string;
  inputTokens: number;
  outputTokens: number;
  tokensSaved: number;
}

export class SessionStore {
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        cli_session_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS session_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        input_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        tokens_saved INTEGER NOT NULL DEFAULT 0
      );

      CREATE INDEX IF NOT EXISTS idx_msg_session ON session_messages(session_id);
      CREATE INDEX IF NOT EXISTS idx_sess_updated ON sessions(updated_at DESC);
    `);
  }

  ensureSession(
    id: string,
    title: string,
    provider: ProviderKind,
    model: string
  ): ChatSessionRecord {
    const existing = this.getSession(id);
    if (existing) return existing;

    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO sessions (id, title, provider, model, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(id, title.slice(0, 80) || 'New Session', provider, model, now, now);

    return {
      id,
      title: title.slice(0, 80) || 'New Session',
      provider,
      model,
      createdAt: now,
      updatedAt: now,
      messageCount: 0,
    };
  }

  updateSessionMeta(
    id: string,
    patch: { title?: string; provider?: ProviderKind; model?: string; cliSessionId?: string }
  ): void {
    const now = new Date().toISOString();
    const current = this.getSession(id);
    if (!current) return;

    this.db
      .prepare(
        `UPDATE sessions
         SET title = ?, provider = ?, model = ?, cli_session_id = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        patch.title ?? current.title,
        patch.provider ?? current.provider,
        patch.model ?? current.model,
        patch.cliSessionId ?? current.cliSessionId ?? null,
        now,
        id
      );
  }

  appendMessage(msg: Omit<ChatMessageRecord, 'id'>): number {
    const info = this.db
      .prepare(
        `INSERT INTO session_messages (
           session_id, role, content, timestamp, input_tokens, output_tokens, tokens_saved
         ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        msg.sessionId,
        msg.role,
        msg.content,
        msg.timestamp,
        msg.inputTokens,
        msg.outputTokens,
        msg.tokensSaved
      );

    this.db
      .prepare(`UPDATE sessions SET updated_at = ? WHERE id = ?`)
      .run(msg.timestamp, msg.sessionId);

    return Number(info.lastInsertRowid);
  }

  getSession(id: string): ChatSessionRecord | undefined {
    const row = this.db
      .prepare(
        `SELECT s.id, s.title, s.provider, s.model, s.cli_session_id AS cliSessionId,
                s.created_at AS createdAt, s.updated_at AS updatedAt,
                (SELECT COUNT(*) FROM session_messages m WHERE m.session_id = s.id) AS messageCount
         FROM sessions s WHERE s.id = ?`
      )
      .get(id) as ChatSessionRecord | undefined;
    return row;
  }

  listSessions(limit = 30): ChatSessionRecord[] {
    return this.db
      .prepare(
        `SELECT s.id, s.title, s.provider, s.model, s.cli_session_id AS cliSessionId,
                s.created_at AS createdAt, s.updated_at AS updatedAt,
                (SELECT COUNT(*) FROM session_messages m WHERE m.session_id = s.id) AS messageCount
         FROM sessions s
         ORDER BY s.updated_at DESC
         LIMIT ?`
      )
      .all(limit) as unknown as ChatSessionRecord[];
  }

  getMessages(sessionId: string): ChatMessageRecord[] {
    return this.db
      .prepare(
        `SELECT id, session_id AS sessionId, role, content, timestamp,
                input_tokens AS inputTokens, output_tokens AS outputTokens,
                tokens_saved AS tokensSaved
         FROM session_messages
         WHERE session_id = ?
         ORDER BY id ASC`
      )
      .all(sessionId) as unknown as ChatMessageRecord[];
  }

  deleteSession(id: string): void {
    this.db.prepare(`DELETE FROM session_messages WHERE session_id = ?`).run(id);
    this.db.prepare(`DELETE FROM sessions WHERE id = ?`).run(id);
  }

  close(): void {
    this.db.close();
  }
}
