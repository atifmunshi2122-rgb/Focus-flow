$ErrorActionPreference = 'Stop'

$TempDir = Join-Path $env:TEMP 'ff-phase9-manifests'
$ChromeHost = 'com.focusflow.wellbeing.phase9test.chrome'
$EdgeHost = 'com.focusflow.wellbeing.phase9test.edge'
$ChromeReg = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$ChromeHost"
$EdgeReg = "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\$EdgeHost"

foreach ($key in @($ChromeReg, $EdgeReg)) {
  if (Test-Path $key) {
    Remove-Item -Path $key -Recurse -Force
  }
  if (Test-Path $key) {
    throw "Failed to remove test registry key: $key"
  }
}

if (Test-Path $TempDir) {
  Remove-Item -Path $TempDir -Recurse -Force
}

Write-Output (@{
  ok            = $true
  chromePresent = (Test-Path $ChromeReg)
  edgePresent   = (Test-Path $EdgeReg)
  tempPresent   = (Test-Path $TempDir)
} | ConvertTo-Json -Compress)

