param(
    [Parameter(Mandatory)][string]$Repo,    # repo root (absolute)
    [Parameter(Mandatory)][string]$Brief,   # brief path, relative to repo
    [Parameter(Mandatory)][string]$Marker,  # completion marker path, relative to repo
    [Parameter(Mandatory)][string]$Log,     # raw stream-json transcript (absolute)
    [Parameter(Mandatory)][string]$Feed,    # readable feed for the dashboard (absolute); <Feed>.state holds the status
    [string]$Model = 'gemini-4-hydrogen-medium',
    # Preview only: render an existing transcript instead of calling agy (no quota spent;
    # the marker and log go to %TEMP%, the real ones are left alone).
    [string]$Replay = ''
)

# One Antigravity (Gemini) implementation agent, run HIDDEN in the background by launch.ps1.
# It runs `agy -p` in accept-edits mode: file reads and edits are approved, and anything that
# needs a permission (shell commands, network) is denied automatically, because print mode
# can't ask. So the agent can only read and write files; a reviewer runs tests and commits.
#
# Outputs:
#   $Log         raw stream-json, for the reviewer
#   $Feed        one readable line per event, "<Color>`t<text>", for dashboard.ps1
#   $Feed.state  "state|files|reads|startedIso|endedIso|tokens", rewritten as the run goes
#   $Marker      RUN_DONE line when the agent exits

$ErrorActionPreference = 'Continue'
# agy writes UTF-8; without this PowerShell decodes it with the OEM code page and garbles dashes.
[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
$agy = @((Join-Path $env:LOCALAPPDATA 'agy\bin\agy.exe'), (Join-Path $env:USERPROFILE '.gemini\bin\agy.exe')) |
    Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
$markerAbs = Join-Path $Repo $Marker
if ($Replay) {
    $leaf = [IO.Path]::GetFileNameWithoutExtension($Feed)
    $markerAbs = Join-Path $env:TEMP "replay-$leaf.done"
    $Log = Join-Path $env:TEMP "replay-$leaf.log"
}
$statePath = "$Feed.state"
foreach ($p in $markerAbs, $Log, $Feed, $statePath) { Remove-Item -LiteralPath $p -ErrorAction SilentlyContinue }
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $Feed) | Out-Null
Set-Location -LiteralPath $Repo

function Open-Shared([string]$Path) {
    $fs = [IO.File]::Open($Path, [IO.FileMode]::Create, [IO.FileAccess]::Write, [IO.FileShare]::ReadWrite)
    $w = New-Object IO.StreamWriter($fs, (New-Object Text.UTF8Encoding($false)))
    $w.AutoFlush = $true
    $w
}
$logWriter = Open-Shared $Log
$feedWriter = Open-Shared $Feed

$stats = @{ reads = 0; files = @{}; tokens = 0; started = Get-Date }
$result = $null

function Write-State([string]$State, [string]$Ended = '') {
    $tok = if ($stats.tokens -gt 0) { '{0:N0}k tokens' -f ($stats.tokens / 1000) } else { '' }
    $line = '{0}|{1}|{2}|{3}|{4}|{5}' -f $State, $stats.files.Count, $stats.reads, $stats.started.ToString('o'), $Ended, $tok
    try { [IO.File]::WriteAllText($statePath, $line) } catch { }
}

function Add-Feed([string]$Color, [string]$Text) {
    $indent = if ($Text -match '^( *)') { $Matches[1] } else { '' }
    $clean = ($Text.Trim() -replace '\s+', ' ')
    if ($clean) { $feedWriter.WriteLine("$Color`t$((Get-Date).ToString('HH:mm'))  $indent$clean") }
}

function Get-RelPath([string]$Path) {
    if (-not $Path) { return '' }
    $p = $Path -replace '/', '\'
    if ($p.StartsWith($Repo, [StringComparison]::OrdinalIgnoreCase)) { $p = $p.Substring($Repo.Length).TrimStart('\') }
    $p -replace '\\', '/'
}

# The tool's file path, whichever parameter name it uses.
function Get-ToolPath($Params) {
    foreach ($k in 'Path', 'TargetFile', 'AbsolutePath', 'FilePath', 'File', 'DirectoryPath', 'SearchPath') {
        if ($Params.$k) { return Get-RelPath ([string]$Params.$k) }
    }
    ''
}

function Show-Event([string]$Line) {
    if (-not $Line.StartsWith('{')) { Add-Feed 'DarkYellow' $Line; return }
    try { $e = $Line | ConvertFrom-Json } catch { return }

    switch ($e.event) {
        'init' { Add-Feed 'DarkCyan' "  model $($e.init.model)" }
        'step_update' {
            $s = $e.step_update
            if ($s.usage.total_tokens) { $stats.tokens += [int]$s.usage.total_tokens }
            if ($s.step_type -ne 'tool' -or $s.state -eq 'ACTIVE') { Write-State 'running'; return }

            $i = $s.tool_info.parameters
            $f = Get-ToolPath $i
            if ($s.state -eq 'ERROR') {
                Add-Feed 'Red' "! $($s.tool_name): $((([string]$s.tool_info.error.message) -split "`n")[0])"
            }
            else {
                switch -Regex ($s.tool_name) {
                    '^(write_to_file|write_file|create_file)$' {
                        $tag = if ($stats.files.ContainsKey($f)) { 'write' } else { 'new  ' }
                        $stats.files[$f] = $true
                        Add-Feed 'Green' "+ $tag $f"
                    }
                    '^(replace_file_content|multi_replace_file_content|edit_file|sed_file|notebook_edit)$' {
                        $stats.files[$f] = $true
                        Add-Feed 'Yellow' "~ edit  $f"
                    }
                    '^(read_file|view_file|view_file_outline|view_code_item|list_dir)$' { $stats.reads++; Add-Feed 'DarkGray' "  read  $f" }
                    '^(grep_search|find_by_name|codebase_search)$' {
                        $stats.reads++
                        $q = @($i.Query, $i.Pattern, $i.SearchPattern | Where-Object { $_ })[0]
                        Add-Feed 'DarkGray' "  find  $q"
                    }
                    '^manage_task$' { Add-Feed 'DarkCyan' '  plan  updated task list' }
                    default { Add-Feed 'DarkGray' "  $($s.tool_name)" }
                }
            }
            Write-State 'running'
        }
        'result' { $script:result = $e.result }
    }
}

Write-State 'starting'
Add-Feed 'DarkCyan' "  brief $($Brief -replace '\\', '/')"

if (-not $Replay -and -not $agy) {
    Add-Feed 'Red' '! agy.exe not found. Install the Antigravity CLI (see check-cli.ps1).'
}

$source = if ($Replay) {
    { Get-Content -LiteralPath $Replay -Encoding UTF8 | ForEach-Object { $_; Start-Sleep -Milliseconds 15 } }
} else {
    $prompt = "Read the file $Brief in this repository and implement everything it " +
        "specifies, following it exactly. Only read and write files: do not run any " +
        "terminal commands (shell, artisan, composer, npm, git or tests), do not browse, " +
        "do not start subagents, and do not commit. Commands are blocked in this run, so " +
        "don't try them. Mirror the existing modules and conventions already in this repo. " +
        "When finished, reply with a short list of the files you created or changed, any " +
        "TODOs, and DONE on its own line."
    { & $agy -p $prompt --model $Model --mode accept-edits --output-format stream-json 2>&1 }
}

if ($Replay -or $agy) {
    & $source | ForEach-Object {
        $line = "$_"
        $logWriter.WriteLine($line)
        Show-Event $line
    }
}

$code = if ($Replay) { 0 } elseif ($agy) { $LASTEXITCODE } else { 127 }
$ok = ($code -eq 0) -and ($null -eq $result -or $result.status -eq 'SUCCESS')
$state = if ($Replay -and $null -eq $result) { 'replayed' } elseif ($ok) { 'done' } else { "failed (exit $code)" }
if ($result.usage.total_tokens -and $stats.tokens -eq 0) { $stats.tokens = [int]$result.usage.total_tokens }

if ($result) {
    foreach ($d in @($result.denied_actions)) { if ($d) { Add-Feed 'Red' "! denied: $($d.action) ($($d.display_name))" } }
    if ($result.response) {
        Add-Feed 'DarkGray' '  ---- final report ----'
        foreach ($t in (([string]$result.response).Trim() -split "`n" | Where-Object { $_.Trim() } | Select-Object -Last 12)) { Add-Feed 'Gray' "  $t" }
    }
}
Add-Feed $(if ($ok) { 'Green' } else { 'Red' }) "== $($state.ToUpper()): $($stats.files.Count) files changed. Reviewer will test and commit. =="

Write-State $state (Get-Date).ToString('o')
$logWriter.Close()
$feedWriter.Close()
"RUN_DONE exit=$code at $(Get-Date -Format o)" | Out-File -LiteralPath $markerAbs -Encoding utf8
