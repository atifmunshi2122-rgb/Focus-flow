param(
  [string]$ExePath = ''
)

$ErrorActionPreference = 'Stop'
if ([string]::IsNullOrWhiteSpace($ExePath)) {
  $RepoRoot = Resolve-Path (Join-Path $PSScriptRoot '..\..')
  $ExePath = Join-Path $RepoRoot 'desktop-companion\src-tauri\target\release\focusflow-wellbeing-companion.exe'
}
if (-not (Test-Path $ExePath)) { throw "Missing native host exe: $ExePath" }

$TempDir = Join-Path $env:TEMP 'ff-phase9-manifests'
New-Item -ItemType Directory -Path $TempDir -Force | Out-Null

$ChromeHost = 'com.focusflow.wellbeing.phase9test.chrome'
$EdgeHost = 'com.focusflow.wellbeing.phase9test.edge'
$ChromeReg = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$ChromeHost"
$EdgeReg = "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\$EdgeHost"

$ChromeManifest = Join-Path $TempDir "$ChromeHost.json"
$EdgeManifest = Join-Path $TempDir "$EdgeHost.json"

@{ name = $ChromeHost; description = 'Phase 9 Chrome Test'; path = $ExePath; type = 'stdio'; allowed_origins = @('chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/') } | ConvertTo-Json -Depth 3 | Set-Content -Path $ChromeManifest -Encoding UTF8
@{ name = $EdgeHost; description = 'Phase 9 Edge Test'; path = $ExePath; type = 'stdio'; allowed_origins = @('chrome-extension://bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/') } | ConvertTo-Json -Depth 3 | Set-Content -Path $EdgeManifest -Encoding UTF8

# First & repeated registration
1..2 | ForEach-Object {
  New-Item -Path $ChromeReg -Force | Out-Null
  Set-ItemProperty -Path $ChromeReg -Name '(default)' -Value $ChromeManifest
  New-Item -Path $EdgeReg -Force | Out-Null
  Set-ItemProperty -Path $EdgeReg -Name '(default)' -Value $EdgeManifest
}

$cVal = (Get-ItemProperty -Path $ChromeReg).'(default)'
$eVal = (Get-ItemProperty -Path $EdgeReg).'(default)'
if ($cVal -ne $ChromeManifest) { throw "Chrome registry mismatch: $cVal" }
if ($eVal -ne $EdgeManifest) { throw "Edge registry mismatch: $eVal" }

Write-Output (@{ ok = $true; chromeReg = $ChromeReg; edgeReg = $EdgeReg; manifestDir = $TempDir } | ConvertTo-Json -Compress)

