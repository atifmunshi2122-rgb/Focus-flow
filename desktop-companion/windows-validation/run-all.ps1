$ErrorActionPreference = 'Stop'

$steps = @()
$overall = $true

function Invoke-Step($name, $scriptPath) {
  try {
    $out = & powershell -NoProfile -ExecutionPolicy Bypass -File $scriptPath | Out-String
    $script:steps += [ordered]@{ name = $name; status = 'PASSED'; details = $out.Trim() }
  } catch {
    $script:overall = $false
    $script:steps += [ordered]@{ name = $name; status = 'FAILED'; details = $_.Exception.Message }
  }
}

Invoke-Step 'preflight' (Join-Path $PSScriptRoot 'preflight.ps1')
Invoke-Step 'toolchain' (Join-Path $PSScriptRoot 'validate-toolchain.ps1')
Invoke-Step 'host-protocol' (Join-Path $PSScriptRoot 'validate-host-protocol.ps1')
Invoke-Step 'host-registration' (Join-Path $PSScriptRoot 'validate-host-registration.ps1')
Invoke-Step 'host-cleanup' (Join-Path $PSScriptRoot 'validate-host-cleanup.ps1')

$report = [ordered]@{
  timestampUtc      = (Get-Date).ToUniversalTime().ToString('o')
  os                = [System.Environment]::OSVersion.VersionString
  arch              = $env:PROCESSOR_ARCHITECTURE
  powershellVersion = $PSVersionTable.PSVersion.ToString()
  steps             = $steps
  overallPassed     = $overall
}

$outFile = Join-Path $PSScriptRoot 'phase9-windows-report.json'
$report | ConvertTo-Json -Depth 5 | Set-Content -Path $outFile -Encoding UTF8
Write-Output ($report | ConvertTo-Json -Depth 5)
if (-not $overall) { exit 1 }

