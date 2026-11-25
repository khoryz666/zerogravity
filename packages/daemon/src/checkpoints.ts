import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import crypto from 'node:crypto';

const execFileAsync = promisify(execFile);

export interface CheckpointRecord {
  id: string;
  label: string;
  createdAt: string;
  treeHash: string;
}

export interface FileDiffSummary {
  path: string;
  status: string;
  additions: number;
  deletions: number;
}

async function runGit(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    windowsHide: true,
    maxBuffer: 8 * 1024 * 1024,
  });
  return stdout.trimEnd();
}

/**
 * Lightweight Git-backed checkpoint & diff manager.
 * Captures working-tree snapshots via `git stash create` + shadow ref without
 * mutating the user's branch history or staging area.
 */
export class CheckpointManager {
  private readonly cwd: string;
  private readonly checkpoints: CheckpointRecord[] = [];

  constructor(cwd: string) {
    this.cwd = cwd;
  }

  async isGitRepo(): Promise<boolean> {
    try {
      const out = await runGit(this.cwd, ['rev-parse', '--is-inside-work-tree']);
      return out === 'true';
    } catch {
      return false;
    }
  }

  async createCheckpoint(label: string): Promise<CheckpointRecord> {
    const id = `cp-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;

    // Stage-independent snapshot: if working tree is dirty, `git stash create` produces a commit hash;
    // if clean, fall back to HEAD.
    let commitHash = await runGit(this.cwd, ['stash', 'create', `zerogravity:${id}:${label}`]);
    if (!commitHash) {
      commitHash = await runGit(this.cwd, ['rev-parse', 'HEAD']);
    }

    await runGit(this.cwd, ['update-ref', `refs/zerogravity/checkpoints/${id}`, commitHash]);

    const record: CheckpointRecord = {
      id,
      label,
      createdAt: new Date().toISOString(),
      treeHash: commitHash,
    };
    this.checkpoints.unshift(record);
    return record;
  }

  listCheckpoints(): CheckpointRecord[] {
    return [...this.checkpoints];
  }

  async restoreCheckpoint(id: string): Promise<CheckpointRecord> {
    const found = this.checkpoints.find((c) => c.id === id);
    if (!found) {
      throw new Error(`Checkpoint "${id}" not found.`);
    }
    await runGit(this.cwd, ['checkout', found.treeHash, '--', '.']);
    return found;
  }

  async getFilesChanged(): Promise<{ files: FileDiffSummary[]; unifiedDiff: string }> {
    const isRepo = await this.isGitRepo();
    if (!isRepo) {
      return { files: [], unifiedDiff: '' };
    }

    const statusOut = await runGit(this.cwd, ['status', '--porcelain']);
    const numstatOut = await runGit(this.cwd, ['diff', '--numstat']);
    const unifiedDiff = await runGit(this.cwd, ['diff', '--no-color']);

    const statMap = new Map<string, { additions: number; deletions: number }>();
    for (const line of numstatOut.split(/\r?\n/).filter(Boolean)) {
      const [add, del, filePath] = line.split('\t');
      if (filePath) {
        statMap.set(filePath, {
          additions: Number.parseInt(add, 10) || 0,
          deletions: Number.parseInt(del, 10) || 0,
        });
      }
    }

    const files: FileDiffSummary[] = [];
    for (const line of statusOut.split(/\r?\n/).filter(Boolean)) {
      const status = line.slice(0, 2).trim() || 'M';
      const filePath = line.slice(3).trim();
      const stats = statMap.get(filePath) ?? { additions: 0, deletions: 0 };
      files.push({
        path: filePath,
        status,
        additions: stats.additions,
        deletions: stats.deletions,
      });
    }

    return { files, unifiedDiff };
  }
}
