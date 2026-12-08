# Prerequisite check: is the Antigravity CLI (agy) installed on this host, and signed in?
$ErrorActionPreference = 'Continue'
$agy = @((Join-Path $env:LOCALAPPDATA 'agy\bin\agy.exe'), (Join-Path $env:USERPROFILE '.gemini\bin\agy.exe')) |
    Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $agy) {
    Write-Host "MISSING agy (Antigravity CLI). Install Antigravity, then run 'agy install' once." -ForegroundColor Red
    exit 1
}
Write-Host "agy: $agy"
& $agy --version
Write-Host ''
Write-Host 'Models (pass one with -Model or name:model):'
& $agy models
Write-Host ''
Write-Host "If a run fails to sign in, run 'agy' once interactively and sign in with Google." -ForegroundColor Yellow
Write-Host "Quota left: run 'agy usage'." -ForegroundColor Yellow
