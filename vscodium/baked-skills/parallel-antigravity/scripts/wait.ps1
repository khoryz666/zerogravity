param(
    [Parameter(Mandatory)][string]$Repo,     # repo root (absolute)
    [Parameter(Mandatory)][string]$Names,    # same list given to launch.ps1 (`name` or `name:model`)
    [int]$TimeoutMinutes = 30
)

# Blocks until every agent has written .agents/runs/<name>.done (or the timeout passes), then
# prints each agent's result line and `git status --short`. For orchestrators whose shell is
# PowerShell (Antigravity on Windows); a bash orchestrator can use the loop in SKILL.md instead.

$ErrorActionPreference = 'Continue'
$names = @($Names -split '[,\s]+' | Where-Object { $_ -ne '' } | ForEach-Object { ($_ -split ':', 2)[0] })
$runs = Join-Path $Repo '.agents\runs'
$deadline = (Get-Date).AddMinutes($TimeoutMinutes)

while ((Get-Date) -lt $deadline) {
    $missing = @($names | Where-Object { -not (Test-Path -LiteralPath (Join-Path $runs "$_.done")) })
    if ($missing.Count -eq 0) { break }
    Start-Sleep -Seconds 5
}

foreach ($n in $names) {
    Write-Output "--- $n ---"
    $done = Join-Path $runs "$n.done"
    if (Test-Path -LiteralPath $done) { Get-Content -LiteralPath $done } else { Write-Output 'STILL RUNNING (timed out waiting)' }
    $state = Join-Path $runs "$n.feed.state"
    if (Test-Path -LiteralPath $state) { Write-Output ("state: " + (Get-Content -LiteralPath $state -Raw).Trim()) }
}
Write-Output '--- git status ---'
git -C $Repo status --short
