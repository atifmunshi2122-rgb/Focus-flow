$ErrorActionPreference = 'Stop'
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$TauriDir = Join-Path $RepoRoot 'desktop-companion\src-tauri'

Push-Location $TauriDir
try {
  rustc --version
  cargo --version
  cargo check
  if ($LASTEXITCODE -ne 0) { throw "cargo check failed with $LASTEXITCODE" }
  cargo test
  if ($LASTEXITCODE -ne 0) { throw "cargo test failed with $LASTEXITCODE" }
  cargo build --release
  if ($LASTEXITCODE -ne 0) { throw "cargo build --release failed with $LASTEXITCODE" }
  $ExePath = Join-Path $TauriDir 'target\release\focusflow-wellbeing-companion.exe'
  if (-not (Test-Path $ExePath)) { throw "Missing release exe: $ExePath" }
  Write-Output (@{ ok = $true; exePath = $ExePath } | ConvertTo-Json -Compress)
} finally {
  Pop-Location
}

