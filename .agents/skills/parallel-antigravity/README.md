# parallel-antigravity

A skill that fans coding tasks out to Antigravity worker agents running in parallel, with one dashboard window to watch them. An orchestrator plans the work, writes a brief for each task, and reviews, tests and commits what the workers write.

- **Orchestrator:** Gemini 4 Neon (Medium) in Antigravity, or Claude in Claude Code.
- **Workers:** Gemini 4 Hydrogen (Medium) by default, or Gemini 4 Carbon (Medium).

Workers run `agy -p` in accept-edits mode. They can read and write files, and Antigravity denies their terminal commands, so they can't run git or tests.

Needs Windows and the Antigravity CLI (`agy`), signed in.

## Install

Clone the repo, then link it where your orchestrator looks for skills (in PowerShell or cmd):

```
:: Antigravity, all projects
mklink /J "%USERPROFILE%\.gemini\config\skills\parallel-antigravity" "<clone path>"

:: Claude Code, one project
mklink /J "<project>\.claude\skills\parallel-antigravity" "<clone path>"
```

Then run `scripts/check-cli.ps1` once. See [SKILL.md](SKILL.md) for the workflow.
