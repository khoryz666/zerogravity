import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DedupContextCache,
  condenseLogOutput,
  generateRepoMap,
  leanPatch,
  leanRead,
  leanRun,
  leanSearch,
} from '../src/index.js';

describe('@zerogravity/lean-mcp token-minimal tools', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zg-lean-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('enforces outline-first on >150-line files and deduplicates unchanged range re-reads', () => {
    const bigFile = path.join(tmpDir, 'big.ts');
    const lines: string[] = [
      'export class AuthService {',
      '  login(user: string): boolean {',
      '    return user.length > 0;',
      '  }',
    ];
    for (let i = 0; i < 160; i++) {
      lines.push(`  // filler line ${i}`);
    }
    lines.push('  logout(): void {');
    lines.push('    // done');
    lines.push('  }');
    lines.push('}');
    fs.writeFileSync(bigFile, lines.join('\n'), 'utf8');

    const cache = new DedupContextCache();

    // 1. Reading without a range must return an outline, saving tokens
    const outlineRes = leanRead({ filePath: bigFile, dedupCache: cache });
    expect(outlineRes.mode).toBe('outline');
    expect(outlineRes.text).toContain('[OUTLINE]');
    expect(outlineRes.text).toContain('AuthService');
    expect(outlineRes.tokensSaved).toBeGreaterThan(200);

    // 2. Reading an explicit slice returns the lines
    const firstSlice = leanRead({
      filePath: bigFile,
      startLine: 1,
      endLine: 5,
      dedupCache: cache,
    });
    expect(firstSlice.mode).toBe('range');
    expect(firstSlice.text).toContain('1: export class AuthService');

    // 3. Re-reading the exact same unchanged slice hits dedup cache
    const secondSlice = leanRead({
      filePath: bigFile,
      startLine: 1,
      endLine: 5,
      dedupCache: cache,
    });
    expect(secondSlice.mode).toBe('dedup_hit');
    expect(secondSlice.text).toContain('[DEDUP HIT]');
    expect(secondSlice.tokensSaved).toBeGreaterThan(0);

    // 4. Patching the file invalidates the cache so next read returns fresh code
    leanPatch({
      filePath: bigFile,
      hunks: [{ target: 'return user.length > 0;', replacement: 'return Boolean(user.trim());' }],
      dedupCache: cache,
    });

    const afterPatch = leanRead({
      filePath: bigFile,
      startLine: 1,
      endLine: 5,
      dedupCache: cache,
    });
    expect(afterPatch.mode).toBe('range');
    expect(afterPatch.text).toContain('Boolean(user.trim())');
  });

  it('recovers from minor indentation drift in leanPatch without wasting a retry turn', () => {
    const file = path.join(tmpDir, 'patch.ts');
    fs.writeFileSync(
      file,
      [
        'function calc() {',
        '    const x = 1;',
        '    return x + 2;',
        '}',
      ].join('\n'),
      'utf8'
    );

    // Target has 2-space indent instead of 4-space indent
    const res = leanPatch({
      filePath: file,
      hunks: [
        {
          target: '  const x = 1;\n  return x + 2;',
          replacement: '  const x = 10;\n  return x + 20;',
        },
      ],
    });

    expect(res.applied).toBe(1);
    expect(res.fuzzyRecoveries).toBe(1);
    const updated = fs.readFileSync(file, 'utf8');
    expect(updated).toContain('    const x = 10;');
    expect(updated).toContain('    return x + 20;');
  });

  it('searches count-first and ignores node_modules & lockfiles', async () => {
    fs.mkdirSync(path.join(tmpDir, 'src'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'node_modules', 'pkg'), { recursive: true });

    fs.writeFileSync(
      path.join(tmpDir, 'src', 'app.ts'),
      'const TOKEN_KEY = "abc";\nconsole.log(TOKEN_KEY);\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'node_modules', 'pkg', 'index.js'),
      'const TOKEN_KEY = "ignored";\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'package-lock.json'),
      '{"TOKEN_KEY": "ignored"}\n',
      'utf8'
    );

    const countRes = await leanSearch({ pattern: 'TOKEN_KEY', cwd: tmpDir });
    expect(countRes.mode).toBe('count');
    expect(countRes.filesMatched).toBe(1);
    expect(countRes.totalMatches).toBe(2);
    expect(countRes.text).toContain('src/app.ts: 2');
    expect(countRes.text).not.toContain('node_modules');
    expect(countRes.text).not.toContain('package-lock.json');

    const linesRes = await leanSearch({
      pattern: 'TOKEN_KEY',
      cwd: tmpDir,
      mode: 'lines',
    });
    expect(linesRes.mode).toBe('lines');
    expect(linesRes.totalMatches).toBe(2);
    expect(linesRes.text).toContain('src');
  });

  it('condenses verbose logs, strips ANSI, highlights errors, and spills full log to file', async () => {
    const noisyLines: string[] = [];
    for (let i = 1; i <= 80; i++) {
      if (i === 12) {
        noisyLines.push('\x1b[31mFAIL src/auth.test.ts: AssertionError expected 1 to be 2\x1b[0m');
      } else {
        noisyLines.push(`\x1b[32mPASS\x1b[0m noisy build line ${i}`);
      }
    }

    const spillDir = path.join(tmpDir, 'logs');
    const res = condenseLogOutput(noisyLines.join('\n'), { tailLines: 10, spillDir });

    expect(res.originalLines).toBe(80);
    expect(res.spillFilePath).toBeTruthy();
    expect(fs.existsSync(res.spillFilePath!)).toBe(true);
    expect(res.condensedText).toContain('[LOG CONDENSED]');
    expect(res.condensedText).toContain('AssertionError');
    expect(res.condensedText).not.toContain('\x1b[');
    expect(res.tokensSaved).toBeGreaterThan(100);

    // Also verify leanRun executes a real command cleanly
    const runRes = await leanRun({
      command: 'node -e "console.log(\'hello-zerogravity\')"',
      cwd: tmpDir,
      spillDir,
    });
    expect(runRes.exitCode).toBe(0);
    expect(runRes.condensedText).toContain('hello-zerogravity');
  });

  it('generates a compact repo map with symbol signatures and ignores vendor dirs', () => {
    fs.mkdirSync(path.join(tmpDir, 'src'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'dist'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, 'src', 'math.ts'),
      'export function add(a: number, b: number) { return a + b; }\nexport interface Vector { x: number; }\n',
      'utf8'
    );
    fs.writeFileSync(path.join(tmpDir, 'dist', 'math.js'), 'exports.add = () => 0;\n', 'utf8');

    const map = generateRepoMap({ rootDir: tmpDir });
    expect(map.filesIncluded).toBe(1);
    expect(map.mapText).toContain('src/math.ts: add(L1), Vector(L2)');
    expect(map.mapText).not.toContain('dist/math.js');
  });
});
