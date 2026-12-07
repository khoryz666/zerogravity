# Zerogravity Benchmarks

All numbers below are **measured directly on this repository** using the real `@zerogravity/lean-mcp` engine and Zerogravity's conservative code token estimator (`~3.7 chars/token` in `packages/shared/src/tokenizer.ts`). Zero LLM calls are used during pre-processing — every optimization runs locally in milliseconds.

## Reproduce Locally

```bash
npm install
npm run benchmark
# Or JSON output:
node scripts/benchmark.mjs --json
```

## Measured Results

| Scenario | Naive Tokens | Zerogravity Tokens | Token Savings | Local Latency |
|---|---:|---:|---:|---:|
| **Workspace Discovery** (43 source files) | 62,483 | 800 | **-98.7%** | 61.7 ms |
| **Large File Inspection** (`server.ts` outline + 50-line slice) | 4,425 | 820 | **-81.5%** | 2.6 ms |
| **Unchanged File Re-Read** (SHA-256 dedup pointer) | 573 | 37 | **-93.5%** | 0.32 ms |
| **Codebase Search** (count-first vs. full line dump) | 3,779 | 384 | **-89.8%** | 69.1 ms |
| **Noisy Test Output Condensing** (400 ANSI lines → tail-30) | 9,920 | 573 | **-94.2%** | 3.15 ms |
| **Composite Multi-Turn Bugfix Session** (5 turns) | 27,740 | 3,902 | **-85.9%** | 136.8 ms |

## Token Consumption Comparison

```mermaid
xychart-beta
    title "Token Usage: Naive IDE Workflow vs. Zerogravity (Lower is Better)"
    x-axis ["Repo Map", "Large File", "Re-Read", "Search", "Test Log", "5-Turn Session"]
    y-axis "Estimated Tokens" 0 --> 65000
    bar [62483, 4425, 573, 3779, 9920, 27740]
    bar [800, 820, 37, 384, 573, 3902]
```

## Methodology

1. **Workspace Discovery (`generateRepoMap`)**: Compares loading all 43 TypeScript/JavaScript source files under `packages/` against Zerogravity's compact symbol-indexed repo map capped at an 800-token budget.
2. **Large File Inspection (`leanRead`)**: Compares reading the entire `packages/daemon/src/server.ts` file against Zerogravity's outline-first AST summary plus a targeted 50-line slice (`L115-L165`).
3. **Unchanged File Re-Read (`DedupContextCache`)**: Compares re-sending an unchanged 50-line slice on a subsequent turn against Zerogravity's SHA-256 content-hash pointer (`[UNCHANGED ...]`).
4. **Codebase Search (`leanSearch`)**: Compares dumping every matching line for `export` across `packages/` against Zerogravity's default count-first `@vscode/ripgrep` summary.
5. **Noisy Test Output Condensing (`condenseLogOutput`)**: Compares a 400-line ANSI-colored test log with a failure stack trace against Zerogravity's ANSI-stripped, error-highlighted tail-30 output (with full raw log spilled to disk on demand).
6. **Composite Multi-Turn Bugfix Session**: Models a realistic 5-turn bugfix workflow across `server.ts`, `orchestrator.ts`, and `ledger.ts` (discovery + search + reading 3 files + 2 unchanged re-reads + running tests), achieving **85.9% fewer tokens** (`27,740 → 3,902`) with only **136.8 ms** total local overhead.
