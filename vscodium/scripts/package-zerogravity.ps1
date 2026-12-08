<#
.SYNOPSIS
  Bakes Zerogravity as a standalone branded IDE installation from VSCodium,
  with the Zerogravity extension built into resources\app\extensions\zerogravity,
  custom Antigravity-style icon, product.json branding, and Start Menu / Desktop shortcuts.
#>
param(
  [string]$VscodiumDir = "$env:LOCALAPPDATA\Programs\VSCodium",
  [string]$InstallDir = "$env:LOCALAPPDATA\Programs\Zerogravity"
)

$ErrorActionPreference = "Stop"
$repoRoot = (Resolve-Path "$PSScriptRoot\..\..").Path

if (-not (Test-Path $VscodiumDir)) {
  throw "VSCodium not found at $VscodiumDir. Install VSCodium first."
}

# 1. Stop any running Zerogravity / VSCodium instances
Stop-Process -Name "Zerogravity" -Force -ErrorAction SilentlyContinue
Stop-Process -Name "VSCodium" -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 600

# 2. Build all Zerogravity packages
Write-Host "[Zerogravity] Building all packages..."
Push-Location $repoRoot
try {
  npm run typecheck
  if ($LASTEXITCODE -ne 0) { throw "Build failed." }
} finally {
  Pop-Location
}

# 3. Clone VSCodium runtime into Zerogravity install dir (first time only, or refresh if missing)
if (-not (Test-Path (Join-Path $InstallDir "Zerogravity.exe"))) {
  Write-Host "[Zerogravity] Creating standalone Zerogravity installation at $InstallDir..."
  if (Test-Path $InstallDir) { Remove-Item -Recurse -Force $InstallDir }
  Copy-Item -Recurse -Force $VscodiumDir $InstallDir
  Rename-Item -Path (Join-Path $InstallDir "VSCodium.exe") -NewName "Zerogravity.exe"
} else {
  Write-Host "[Zerogravity] Updating existing Zerogravity installation at $InstallDir..."
}

# 4. Patch product.json with full Zerogravity branding (preserving upstream commit/version/gallery)
$productPath = Join-Path $InstallDir "resources\app\product.json"
$product = Get-Content -Raw -Path $productPath | ConvertFrom-Json
$product.nameShort = "Zerogravity"
$product.nameLong = "Zerogravity"
$product.applicationName = "zerogravity"
$product.dataFolderName = ".zerogravity"
$product.win32DirName = "Zerogravity"
$product.win32NameVersion = "Zerogravity"
$product.win32RegValueName = "Zerogravity"
$product.win32ShellNameShort = "Zerogravity"
$product.win32MutexName = "zerogravity"
$product.win32AppUserModelId = "Zerogravity.Zerogravity"
$product.serverApplicationName = "zerogravity-server"
$product.serverDataFolderName = ".zerogravity-server"
$product.tunnelApplicationName = "zerogravity-tunnel"
$product.darwinBundleIdentifier = "dev.zerogravity.ide"
$product.linuxIconName = "zerogravity"
$product.urlProtocol = "zerogravity"
$product | ConvertTo-Json -Depth 16 | Set-Content -Path $productPath -Encoding UTF8
Write-Host "[Zerogravity] Branded product.json -> Zerogravity"

# 5. Bake Zerogravity extension directly into resources\app\extensions\zerogravity
$extDst = Join-Path $InstallDir "resources\app\extensions\zerogravity"
if (Test-Path $extDst) { Remove-Item -Recurse -Force $extDst }
New-Item -ItemType Directory -Force -Path $extDst | Out-Null

$extSrc = Join-Path $repoRoot "packages\vscode-extension"
Copy-Item -Force (Join-Path $extSrc "package.json") $extDst
Copy-Item -Recurse -Force (Join-Path $extSrc "dist") (Join-Path $extDst "dist")
Copy-Item -Recurse -Force (Join-Path $extSrc "media") (Join-Path $extDst "media")
Write-Host "[Zerogravity] Baked first-party extension -> $extDst"

# 5b. Bake global Zerogravity skills (antigravity-2.0, ponytail, parallel-antigravity with visible windows)
$bakedSkillsSrc = Join-Path $repoRoot "vscodium\baked-skills"
if (Test-Path $bakedSkillsSrc) {
  $globalSkillsDst = Join-Path $env:USERPROFILE ".zerogravity\skills"
  $repoSkillsDst = Join-Path $repoRoot ".agents\skills"
  New-Item -ItemType Directory -Force -Path $globalSkillsDst | Out-Null
  New-Item -ItemType Directory -Force -Path $repoSkillsDst | Out-Null
  Copy-Item -Recurse -Force (Join-Path $bakedSkillsSrc "*") $globalSkillsDst
  Copy-Item -Recurse -Force (Join-Path $bakedSkillsSrc "*") $repoSkillsDst
  Write-Host "[Zerogravity] Baked skills (antigravity-2.0, ponytail, parallel-antigravity) -> $globalSkillsDst"
}

# 6. Build multi-resolution ICO from logos\png\icon and replace icons EVERYWHERE
$iconDir = Join-Path $repoRoot "logos\png\icon"
$logoIco = Join-Path $repoRoot "vscodium\assets\zerogravity.ico"
$markSvg = Join-Path $repoRoot "logos\mark.svg"
$monoSvg = Join-Path $repoRoot "packages\vscode-extension\media\zerogravity.svg"
$pngSizes = @("icon-16.png", "icon-32.png", "icon-48.png", "icon-192.png", "icon-512.png") |
  ForEach-Object { Join-Path $iconDir $_ } |
  Where-Object { Test-Path $_ }

if ($pngSizes.Count -gt 0) {
  python (Join-Path $PSScriptRoot "png2ico.py") $logoIco @pngSizes
  $win32Dir = Join-Path $InstallDir "resources\app\resources\win32"
  if (Test-Path $win32Dir) {
    Copy-Item -Force $logoIco (Join-Path $win32Dir "code.ico")
    $png192 = Join-Path $iconDir "icon-192.png"
    if (Test-Path $png192) {
      Copy-Item -Force $png192 (Join-Path $win32Dir "code_150x150.png")
      Copy-Item -Force $png192 (Join-Path $win32Dir "code_70x70.png")
    }
  }
  Copy-Item -Force $logoIco (Join-Path $InstallDir "zerogravity.ico")

  # Replace workbench titlebar & empty-editor letterpress SVGs
  if (Test-Path $markSvg) {
    Get-ChildItem -Path (Join-Path $InstallDir "resources\app") -Recurse -Include "code-icon.svg","vscode-icon.svg" -ErrorAction SilentlyContinue |
      ForEach-Object { Copy-Item -Force $markSvg $_.FullName }
  }
  if (Test-Path $monoSvg) {
    Get-ChildItem -Path (Join-Path $InstallDir "resources\app") -Recurse -Include "letterpress-*.svg" -ErrorAction SilentlyContinue |
      ForEach-Object { Copy-Item -Force $monoSvg $_.FullName }
  }

  # Embed multi-res ICO directly into Zerogravity.exe PE resources (Taskbar / Alt+Tab / Window icon)
  Write-Host "[Zerogravity] Embedding icon & version metadata into Zerogravity.exe..."
  node (Join-Path $PSScriptRoot "patch-exe-icon.mjs") (Join-Path $InstallDir "Zerogravity.exe") $logoIco
  if ($LASTEXITCODE -ne 0) { throw "Failed to embed PE icon into Zerogravity.exe" }
  Write-Host "[Zerogravity] Applied Zerogravity logo everywhere (EXE, titlebar, watermark, tiles, shortcuts)"
}

# 7. Create CLI shim (bin\zerogravity.cmd)
$binDir = Join-Path $InstallDir "bin"
New-Item -ItemType Directory -Force -Path $binDir | Out-Null
$cliCmd = "@echo off`r`n`"$InstallDir\Zerogravity.exe`" %*`r`n"
Set-Content -Path (Join-Path $binDir "zerogravity.cmd") -Value $cliCmd -Encoding ASCII

# 8. Create Desktop & Start Menu shortcuts with custom icon
$wsh = New-Object -ComObject WScript.Shell
$shortcutTargets = @(
  (Join-Path ([Environment]::GetFolderPath("Desktop")) "Zerogravity.lnk"),
  (Join-Path "$env:APPDATA\Microsoft\Windows\Start Menu\Programs" "Zerogravity.lnk")
)
foreach ($lnkPath in $shortcutTargets) {
  $sc = $wsh.CreateShortcut($lnkPath)
  $sc.TargetPath = (Join-Path $InstallDir "Zerogravity.exe")
  $sc.WorkingDirectory = $repoRoot
  if (Test-Path (Join-Path $InstallDir "zerogravity.ico")) {
    $sc.IconLocation = (Join-Path $InstallDir "zerogravity.ico")
  }
  $sc.Description = "Zerogravity - Token-Minimal AI IDE"
  $sc.Save()
  Write-Host "[Zerogravity] Created shortcut: $lnkPath"
}

# 9. Flush Windows shell icon cache so taskbar & shortcuts show updated icon immediately
ie4uinit.exe -show 2>$null
Write-Host "[Zerogravity] Packaging complete! Launch: $InstallDir\Zerogravity.exe"
