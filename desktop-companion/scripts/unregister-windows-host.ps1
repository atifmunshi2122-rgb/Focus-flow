param(
  [ValidateSet('chrome', 'edge')]
  [string]$Browser = 'edge'
)

$ErrorActionPreference = 'Stop'
$HostName = 'com.focusflow.wellbeing'

$RegPath = if ($Browser -eq 'edge') {
  "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\$HostName"
} else {
  "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HostName"
}

$RemovedReg = $false
if (Test-Path $RegPath) {
  Remove-Item -Path $RegPath -Recurse -Force
  $RemovedReg = -not (Test-Path $RegPath)
}

$DataDir = Join-Path $env:LOCALAPPDATA 'FocusFlow\DigitalWellbeing'
$ManifestPath = Join-Path $DataDir "$HostName.$Browser.json"
$RemovedManifest = $false
if (Test-Path $ManifestPath) {
  Remove-Item -Path $ManifestPath -Force
  $RemovedManifest = -not (Test-Path $ManifestPath)
}

Write-Output (@{
  ok              = $true
  browser         = $Browser
  registryKey     = $RegPath
  removedRegistry = $RemovedReg
  manifestPath    = $ManifestPath
  removedManifest = $RemovedManifest
} | ConvertTo-Json -Compress)

