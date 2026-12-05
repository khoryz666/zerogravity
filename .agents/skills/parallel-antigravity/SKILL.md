---
name: parallel-antigravity
description: >-
  Fan implementation out to Antigravity worker agents (Gemini 4 Hydrogen or Carbon,
  Medium, through the agy CLI) running hidden in parallel and watched in one dashboard
  window, while the orchestrator (Gemini 4 Neon Medium in Antigravity, or Claude) plans,
  reviews, tests and commits. Use this whenever the user wants to save tokens by
  delegating coding, run work across several agents in parallel, or "fan out" a batch of
  independent tasks. Trigger on "use antigravity", "offload to gemini", "run this on agy",
  "parallel agents", "fan out", "split this up", "spawn N agents", even when the user
  doesn't name the skill. Windows + agy on the host; adapt the test command per project.
---

# parallel-antigravity

The orchestrator writes a tight brief per task and reviews the diff. Each worker does
the token-heavy file reading and writing in its own `agy -p` process, so none of that
enters the orchestrator's context, and several workers turn a run of sequential tasks
into one parallel batch.

## Models
| Role | Model | How |
|---|---|---|
| **Orchestrator** | `gemini-4-neon-medium` (Gemini 4 Neon, Medium) | Start Antigravity on it: `agy --model gemini-4-neon-medium`, or pick it in the IDE's model menu. When Claude Code is the orchestrator, Claude takes this role. |
| **Worker (default)** | `gemini-4-hydrogen-medium` (Gemini 4 Hydrogen, Medium) | `launch.ps1` default. |
| **Worker (alternative)** | `gemini-4-carbon-medium` (Gemini 4 Carbon, Medium) | `-Model gemini-4-carbon-medium`, or per agent with `name:gemini-4-carbon-medium`. Use it for a brief whose Hydrogen diff needed real rework. |

`agy models` lists what the account offers. The quality bar is the brief plus the
orchestrator's review, not the worker model.

## Roles
- **Orchestrator:** decompose the work, write one brief per task, launch the workers,
  then review every diff, run the formatter and tests, check UI changes in a browser,
  and commit.
- **Worker (`agy -p … --mode accept-edits`):** reads its brief and writes files. File
  reads and edits are approved; anything that needs a permission (terminal commands,
  network) is **denied automatically**, because print mode can't ask. So workers can't
  run shell, git or tests and can't commit. Verified: a worker told to `echo hi > cmd.txt`
  skipped it, and the result event lists `denied_actions`.

## Why the mechanics are the way they are
- Workers start as **hidden detached processes**, so the launch call returns at once.
  That also keeps them alive when the orchestrator's terminal cancels long commands (the
  Claude Code desktop panel sends Ctrl-C after ~2s).
- Workers don't read the orchestrator's rules files (CLAUDE.md, GEMINI.md, AGENTS.md
  beyond what Antigravity loads itself). Put every rule they must follow in the brief.
- Workers run in the real working tree. Don't launch while anyone has unsaved edits in
  files a worker will touch.

## Prerequisites (check once)
`powershell -File <skill>/scripts/check-cli.ps1` finds `agy.exe`
(`%LOCALAPPDATA%\agy\bin` or `~/.gemini/bin`), prints the version and the models. If a run
fails to sign in, run `agy` once interactively. `agy usage` shows the quota left.

## Workflow

### 1. Decompose into file-disjoint tasks
No two workers may create or edit the same file (separate modules, separate endpoints
and models, docs vs code). Tasks sharing a file (a provider or registration file, the
same migration) go in one brief or run one after another; a shared registration file is
best edited by the orchestrator afterwards. Give each task a short `name`.

### 2. Write one brief per task
Write each to `.agents/briefs/<name>.md` (keep `.agents/` gitignored), following
`references/brief-template.md`: exact field lists, the sibling files to mirror, the tests
to write, and the "only read and write files" rules. The brief is the whole prompt, so the
user can open it to see what each worker was told.

### 3. Launch all workers in parallel
```
powershell -ExecutionPolicy Bypass -File <skill>/scripts/launch.ps1 -Repo <REPO_ROOT> -Names topics,questions,import
```
Mix models in the same call: `-Names core:gemini-4-carbon-medium,pages,import`. One call
means one dashboard for all of them.

The launch opens **one** window, "PTM agents (Antigravity)" (`scripts/dashboard.ps1`),
with a pane per worker (2 side by side, up to 4 in 2×2, up to 6 in 3×2, stacked when
narrower than 100 columns). Each pane has a header with name, model, state, files, reads,
minutes and tokens (green when done, red when failed), then a feed: `+ new` / `~ edit`
per file, dimmed `read` / `find` lines, red `!` errors and denials, and the worker's final
report. `q` or closing the window closes only the dashboard; the workers keep running.
Reopen it with `powershell -File <skill>/scripts/dashboard.ps1 -Repo <REPO_ROOT> -Names <same list>`.
`-NoDashboard` skips the window; `-Replay` replays each `.agents/runs/<name>.log` without
spending quota.

Per worker, in `.agents/runs/`: `<name>.log` (raw stream-json, what you review),
`<name>.feed` + `.feed.state` (the dashboard's), `<name>.done` (the marker).

### 4. Wait for all of them
PowerShell orchestrator (Antigravity on Windows):
```
powershell -ExecutionPolicy Bypass -File <skill>/scripts/wait.ps1 -Repo <REPO_ROOT> -Names topics,questions,import
```
Bash orchestrator (Claude Code), as one background command so the harness wakes you:
```
cd <REPO_ROOT>; names="topics questions import"; \
for i in $(seq 1 360); do m=0; for n in $names; do [ -f .agents/runs/$n.done ] || m=1; done; \
[ $m -eq 0 ] && { echo ALLDONE; break; }; sleep 5; done; \
for n in $names; do echo "--- $n ---"; cat .agents/runs/$n.done 2>/dev/null; done; git status --short
```
The last line of each `<name>.log` is the `result` event: `status`, `response` (the
worker's report), `usage` and `denied_actions`. A worker that tried a command lists it
there; check it didn't leave the task half done because of it.

### 5. Review, test, commit
Read each worker's new files and the diff. Run the project's formatter and the narrowest
tests, then the full suite, and check frontend changes in a live browser. Fix what fails.
Then make small, logical commits following the repo's own commit rules, and ask before
pushing. Never let a worker's output reach a commit untested.

## Guardrails
- Keep workers in `--mode accept-edits` and never add `--dangerously-skip-permissions`:
  that is what blocks shell, git and network.
- Keep architecture, security-sensitive code and tricky trade-offs with the orchestrator.
- Everything the workflow writes lives under `.agents/`.

## Files
- `scripts/launch.ps1` — start N hidden workers and open the dashboard (`name:model`, `-Replay`, `-NoDashboard`).
- `scripts/run-agent.ps1` — one hidden `agy -p` worker: raw log, readable feed and state, `.done` marker.
- `scripts/dashboard.ps1` — the single dashboard window; safe to close and reopen.
- `scripts/wait.ps1` — wait for all workers from PowerShell and print their results.
- `scripts/check-cli.ps1` — prerequisite check and model list.
- `references/brief-template.md` — the brief format and how to split tasks.
