# `contrib/zerogravity` Workbench Module

All Zerogravity-specific UI code lives in this isolated directory so upstream `Code - OSS` / VSCodium merges remain conflict-free:

- `ipc/` — JSON-RPC client connecting the Electron workbench to `@zerogravity/daemon`
- `statusBar/` — Live token ticker (`in / cache / out`, waste warnings, budget bar)
- `chat/` — Sidebar Chat, `@` mentions with live pre-send token counts, Planning Mode
- `diffs/` — Inline visual hunk diffs and git checkpoint rewind controls
- `auxPane/` — Subagents, Artifacts Viewer, Files Changed, Managed Terminals
