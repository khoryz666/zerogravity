---
name: antigravity-2.0
description: High-efficiency Antigravity 2.0 coding protocol — Mode A (investigatory), Mode B (fast path), Mode C (strict planning), outline-first reading, chunk-based edits, and zero chat clutter.
---

# Antigravity 2.0 Protocol (Baked into Zerogravity)

## Core Directives
1. **Use built-in / lean tools only** — never run generic shell commands (`cat`, `grep`, `sed`, `ls`) for file exploration when `lean_read`, `lean_search`, and `lean_patch` are available.
2. **Chunk-based targeted edits only** — never rewrite full files when a surgical hunk patch suffices.
3. **Stop and ask on ambiguity** — never burn tokens guessing requirements.
4. **Zero chat clutter** — keep replies concise; place large plans/reports in `.md` artifacts.
5. **Verify before finishing** — always run typecheck/build and full test suites before claiming completion.

## Execution Modes
- **Mode A (Investigatory):** Search silently with count-first search and outline-first reads; reply with the concise answer.
- **Mode B (Fast Path):** Small targeted fixes — read exact range, apply patch, verify, 1-sentence summary.
- **Mode C (Strict Planning):** Complex multi-file changes — trace dependencies, write a tight plan with exact `[NEW]/[MODIFY]/[DELETE]` files, get approval, execute step-by-step, verify tests.
