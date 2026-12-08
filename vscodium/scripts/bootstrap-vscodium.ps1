<#
.SYNOPSIS
  Bootstraps the VSCodium + Code - OSS build tree for Zerogravity IDE.
.DESCRIPTION
  Clones VSCodium build scripts (shallow), pins a stable release tag, overlays
  Zerogravity's product.json, and bundles packages/vscode-extension as a built-in
  first-party extension inside VSCodium.
#>
param(
  [string]$VscodiumTag = "1.99.32846",
  [string]$WorkDir = "$PSScriptRoot\..\build"
)

$ErrorActionPreference = "Stop"
$repoRoot = Resolve-Path "$PSScriptRoot\..\.."

Write-Host "[Zerogravity] Preparing VSCodium build directory at $WorkDir"
New-Item -ItemType Directory -Force -Path $WorkDir | Out-Null

$vscodiumDir = Join-Path $WorkDir "vscodium"
if (-not (Test-Path $vscodiumDir)) {
  git clone --depth 1 --branch $VscodiumTag https://github.com/VSCodium/vscodium.git $vscodiumDir
  if ($LASTEXITCODE -ne 0) { throw "Failed to clone VSCodium at tag $VscodiumTag" }
} else {
  Write-Host "[Zerogravity] Existing VSCodium clone found at $vscodiumDir"
}

Copy-Item -Force (Join-Path $PSScriptRoot "..\product.json") (Join-Path $vscodiumDir "product.json")
Write-Host "[Zerogravity] Applied Zerogravity product.json overlay"

$extSrc = Join-Path $repoRoot "packages\vscode-extension"
$extDst = Join-Path $vscodiumDir "extensions\zerogravity"
New-Item -ItemType Directory -Force -Path $extDst | Out-Null
Copy-Item -Recurse -Force (Join-Path $extSrc "*") $extDst
Write-Host "[Zerogravity] Bundled native Zerogravity extension -> $extDst"

Write-Host "[Zerogravity] Bootstrap complete."
