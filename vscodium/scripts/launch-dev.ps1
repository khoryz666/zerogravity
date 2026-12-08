<#
.SYNOPSIS
  Launches a dedicated Extension Development Host window with Zerogravity's native UI loaded.
#>
param(
  [string]$Workspace = (Resolve-Path "$PSScriptRoot\..\..").Path,
  [string]$IdeExe = ""
)

$ErrorActionPreference = "Stop"
$repoRoot = (Resolve-Path "$PSScriptRoot\..\..").Path
$extPath = Join-Path $repoRoot "packages\vscode-extension"
$devProfile = Join-Path $repoRoot ".zerogravity\dev-profile"
New-Item -ItemType Directory -Force -Path $devProfile | Out-Null

if (-not $IdeExe) {
  $searchPaths = @(
    "$env:LOCALAPPDATA\Programs\VSCodium\VSCodium.exe",
    "$env:LOCALAPPDATA\Programs\Microsoft VS Code\Code.exe",
    "$env:ProgramFiles\VSCodium\VSCodium.exe",
    "$env:ProgramFiles\Microsoft VS Code\Code.exe",
    "$env:LOCALAPPDATA\Programs\cursor\Cursor.exe",
    "$env:LOCALAPPDATA\Programs\Antigravity\Antigravity.exe"
  )

  foreach ($name in @("codium", "code")) {
    $cmd = Get-Command $name -ErrorAction SilentlyContinue
    if ($cmd -and $cmd.Source) {
      $IdeExe = $cmd.Source
      break
    }
  }

  if (-not $IdeExe) {
    foreach ($p in $searchPaths) {
      if ($p -and (Test-Path -LiteralPath $p)) {
        $IdeExe = $p
        break
      }
    }
  }
}

if (-not $IdeExe) {
  throw "No VS Code / VSCodium-compatible IDE binary found. Pass -IdeExe <path> or run bootstrap-vscodium.ps1."
}

Write-Host "[Zerogravity] Launching dedicated Extension Dev Host ($IdeExe)..."
$argList = @(
  "--new-window",
  "--user-data-dir=`"$devProfile`"",
  "--extensionDevelopmentPath=`"$extPath`"",
  "`"$Workspace`""
)
Start-Process -FilePath $IdeExe -ArgumentList $argList
