# Zerogravity

A token-minimal AI IDE built on **VSCodium** (`Code - OSS`) that drives **Claude Code CLI** (`claude`) and **Antigravity CLI** (`agy`) with zero-token local pre-processing, outline-first reading, deduplicated context caching, fuzzy patching, and strict token/quota guardrails.

## Key Features
- **Zero-Token Pre-Processing (`@zerogravity/lean-mcp`):** Local symbol outlining, compact repo maps, count-first `@vscode/ripgrep` search, content-hash slice deduplication, indentation-tolerant fuzzy patching, and ANSI-stripped tail-30 log condensing with spill-to-file.
- **CLI-Only Tiered Routing (`@zerogravity/cli-adapters`):** Switch between **Antigravity (`agy`)** and **Claude Code (`claude`)** with live `agy models` discovery, native `/` slash commands, and a separate Tier-1 **Context AI** model.
- **Daemon & Guardrails (`@zerogravity/daemon`):** Built-in `node:sqlite` token/cache/savings ledger, persistent session history (`--resume`), hard per-task/session/daily budgets, git checkpoints, permission policies, conditional `.agents/` rules/skills loader, lazy MCP registry, and isolated git worktree subagents.
- **Native VSCodium Integration (`packages/vscode-extension` + `vscodium/`):** Native Activity Bar sidebar with docked History & Context AI panels, Antigravity-style model selector with hover effort submenus, Status Bar token ticker, `Ctrl+I` lean inline commands, CodeLenses, and Diagnostic Quick Fixes.
- **Baked-In Skills:** Includes `antigravity-2.0`, `ponytail`, and `parallel-antigravity` (visible console windows).

## Quick Start
```powershell
npm install
npm run typecheck
npm test

# Package & install standalone Zerogravity.exe from VSCodium
.\vscodium\scripts\package-zerogravity.ps1
```
