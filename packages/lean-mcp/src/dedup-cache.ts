import crypto from 'node:crypto';
import path from 'node:path';

export interface CachedSlice {
  filePath: string;
  startLine: number;
  endLine: number;
  sha256: string;
  turnSeen: number;
  tokenCount: number;
}

export class DedupContextCache {
  private readonly entries = new Map<string, CachedSlice>();
  private turnCounter = 0;

  private makeKey(filePath: string, startLine: number, endLine: number): string {
    return `${path.resolve(filePath)}::${startLine}-${endLine}`;
  }

  hashContent(content: string): string {
    return crypto.createHash('sha256').update(content).digest('hex').slice(0, 16);
  }

  checkAndRecord(
    filePath: string,
    startLine: number,
    endLine: number,
    content: string,
    tokenCount: number
  ): { hit: boolean; previousTurn?: number; tokensSaved: number } {
    const key = this.makeKey(filePath, startLine, endLine);
    const sha256 = this.hashContent(content);
    const existing = this.entries.get(key);

    if (existing && existing.sha256 === sha256) {
      return {
        hit: true,
        previousTurn: existing.turnSeen,
        tokensSaved: Math.max(0, tokenCount - 12),
      };
    }

    this.turnCounter++;
    this.entries.set(key, {
      filePath: path.resolve(filePath),
      startLine,
      endLine,
      sha256,
      turnSeen: this.turnCounter,
      tokenCount,
    });

    return { hit: false, tokensSaved: 0 };
  }

  invalidateFile(filePath: string): number {
    const resolved = path.resolve(filePath);
    let removed = 0;
    for (const [key, entry] of this.entries.entries()) {
      if (entry.filePath === resolved) {
        this.entries.delete(key);
        removed++;
      }
    }
    return removed;
  }

  clear(): void {
    this.entries.clear();
    this.turnCounter = 0;
  }

  size(): number {
    return this.entries.size;
  }
}
