param(
  [ValidateSet('chrome', 'edge')]
  [string]$Browser = 'edge',

  [Parameter(Mandatory = $true)]
  [ValidatePattern('^[a-p]{32}$')]
  [string]$ExtensionId,

  [string]$HostExePath = ''
)

$ErrorActionPreference = 'Stop'
$HostName = 'com.focusflow.wellbeing'

if ([string]::IsNullOrWhiteSpace($HostExePath)) {
  $RepoRoot = Resolve-Path (Join-Path $PSScriptRoot '..\..')
  $HostExePath = Join-Path $RepoRoot 'desktop-companion\src-tauri\target\release\focusflow-wellbeing-companion.exe'
}

$ResolvedExe = (Resolve-Path $HostExePath).Path
if (-not (Test-Path $ResolvedExe -PathType Leaf)) {
  throw "Native host executable not found: $ResolvedExe"
}

$DataDir = Join-Path $env:LOCALAPPDATA 'FocusFlow\DigitalWellbeing'
New-Item -ItemType Directory -Path $DataDir -Force | Out-Null

$ManifestPath = Join-Path $DataDir "$HostName.$Browser.json"
$ManifestObj = @{
  name            = $HostName
  description     = "FocusFlow Digital Wellbeing Native Messaging Host ($Browser)"
  path            = $ResolvedExe
  type            = 'stdio'
  allowed_origins = @("chrome-extension://$ExtensionId/")
}
$ManifestObj | ConvertTo-Json -Depth 4 | Set-Content -Path $ManifestPath -Encoding UTF8

$RegPath = if ($Browser -eq 'edge') {
  "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\$HostName"
} else {
  "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HostName"
}

New-Item -Path $RegPath -Force | Out-Null
Set-ItemProperty -Path $RegPath -Name '(default)' -Value $ManifestPath

Write-Output (@{
  ok           = $true
  browser      = $Browser
  extensionId  = $ExtensionId
  manifestPath = $ManifestPath
  registryKey  = $RegPath
  hostExePath  = $ResolvedExe
} | ConvertTo-Json -Compress)

