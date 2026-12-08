import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BudgetExceededError,
  ZerogravityOrchestrator,
  buildPreFlightBrief,
} from '../src/index.js';

describe('@zerogravity/daemon orchestrator & pre-flight brief', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zg-orch-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('builds a zero-token pre-flight brief with outline-first file compression and search hints', async () => {
    const bigFile = path.join(tmpDir, 'service.ts');
    const lines = ['export function targetFn() { return 42; }'];
    for (let i = 0; i < 170; i++) {
      lines.push(`// comment filler ${i}`);
    }
    fs.writeFileSync(bigFile, lines.join('\n'), 'utf8');

    const brief = await buildPreFlightBrief({
      userTask: 'Update targetFn to return 99',
      cwd: tmpDir,
      includeRepoMap: true,
      attachedFiles: [{ filePath: 'service.ts' }],
      searchHints: ['targetFn'],
    });

    expect(brief.prompt).toContain('[ZEROGRAVITY LEAN PROTOCOL]');
    expect(brief.prompt).toContain('[REPO MAP]');
    expect(brief.prompt).toContain('[SEARCH:count]');
    expect(brief.prompt).toContain('[OUTLINE]');
    expect(brief.tokensSavedByPreFlight).toBeGreaterThan(200);
  });

  it('executes a CLI task via mock binary, records exact ledger stats, and enforces hard budgets', async () => {
    // Create a cross-platform mock CLI launcher (.cmd on Windows, .sh on POSIX)
    const mockJs = path.join(tmpDir, 'mock-cli.mjs');
    fs.writeFileSync(
      mockJs,
      `
      const line = JSON.stringify({
        type: 'result',
        session_id: 'cli-sess-99',
        result: 'Done with minimal tokens.',
        usage: { input_tokens: 250, cache_read_input_tokens: 750, output_tokens: 50 }
      });
      console.log(line);
      `,
      'utf8'
    );

    const mockBin =
      process.platform === 'win32'
        ? path.join(tmpDir, 'mock-cli.cmd')
        : path.join(tmpDir, 'mock-cli.sh');

    if (process.platform === 'win32') {
      fs.writeFileSync(mockBin, `@echo off\r\n"${process.execPath}" "${mockJs}"\r\n`, 'utf8');
    } else {
      fs.writeFileSync(mockBin, `#!/bin/sh\n"${process.execPath}" "${mockJs}"\n`, 'utf8');
      fs.chmodSync(mockBin, 0o755);
    }

    const orch = new ZerogravityOrchestrator({
      dbPath: ':memory:',
      budgetConfig: {
        maxTokensPerTask: 2000,
        maxTokensPerSession: 300, // First run uses 250 + 50 = 300 -> blocks second run!
        maxTokensPerDay: 10000,
        warnAtPercent: 80,
      },
    });

    try {
      const res = await orch.executeTask({
        sessionId: 'zg-sess-1',
        userTask: 'Say hello concisely',
        cwd: tmpDir,
        tier: 'tier1-cheap',
        providerOverride: 'claude-cli',
        binaryOverride: mockBin,
      });

      expect(res.cliResult.exitCode).toBe(0);
      expect(res.cliResult.sessionId).toBe('cli-sess-99');
      expect(res.cliResult.text).toBe('Done with minimal tokens.');
      expect(res.sessionSummary.inputTokens).toBe(250);
      expect(res.sessionSummary.cachedInputTokens).toBe(750);
      expect(res.sessionSummary.cacheHitPercent).toBe(75);
      expect(res.budgetStatus.state).toBe('blocked');

      // Second call must be blocked BEFORE spawning CLI
      await expect(
        orch.executeTask({
          sessionId: 'zg-sess-1',
          userTask: 'Another turn',
          cwd: tmpDir,
          tier: 'tier1-cheap',
          providerOverride: 'claude-cli',
          binaryOverride: mockBin,
        })
      ).rejects.toThrow(BudgetExceededError);
    } finally {
      orch.close();
    }
  });
});
