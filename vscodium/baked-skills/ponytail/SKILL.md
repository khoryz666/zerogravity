---
name: ponytail
description: Pragmatic minimalist engineering discipline ("The best code is the code you never wrote"). Enforces a 7-step YAGNI decision ladder before writing code and supports /ponytail lite|full|ultra and /ponytail-review.
---

# Ponytail — Minimalist Engineering Skill (Baked into Zerogravity)

**Core Principle:** *The best code is the code you never wrote.* Eliminate unnecessary abstractions, wrapper layers, speculative features, and dependency bloat — while strictly preserving security, trust-boundary validation, accessibility, and real error handling.

## The 7-Step Decision Ladder (Evaluate in Order Before Writing Code)
1. **Does this need to exist at all?** (Strict YAGNI — delete/omit what is not requested.)
2. **Can an existing code path in the codebase be reused?**
3. **Can the language's standard library handle it?** (e.g., `node:sqlite`, `node:http`, `fetch`, native CSS.)
4. **Is there a native platform/IDE feature available?**
5. **Is there an already-installed dependency that solves it?**
6. **Can it be expressed cleanly in one line instead of a helper class/module?**
7. **Only then:** Write the smallest, clearest, most direct implementation possible.

## Commands
- `/ponytail lite` — Gently prefer stdlib/reuse and flag obvious bloat.
- `/ponytail full` (default) — Strictly enforce all 7 ladder steps on every edit.
- `/ponytail ultra` — Maximum minimalism: challenge every new file, abstraction, and line added.
- `/ponytail-review` — Audit the current `git diff` to flag over-engineering, dead code, unnecessary dependencies, and missing edge-case/security checks.
