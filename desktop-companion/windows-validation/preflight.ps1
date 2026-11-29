$ErrorActionPreference = 'Stop'

function Get-CmdVersion($cmd, $argList) {
  try {
    $out = & $cmd @argList 2>$null
    return ($out | Select-Object -First 1)
  } catch {
    return $null
  }
}

$osInfo = Get-CimInstance Win32_OperatingSystem
$sysDrive = Get-PSDrive -Name ($env:SystemDrive.TrimEnd(':'))
$wv2Key = 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
$wv2Ver = if (Test-Path $wv2Key) { (Get-ItemProperty $wv2Key -ErrorAction SilentlyContinue).pv } else { $null }

$chromeExe = "${env:ProgramFiles}\Google\Chrome\Application\chrome.exe"
$edgeExe = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
if (-not (Test-Path $edgeExe)) { $edgeExe = "${env:ProgramFiles}\Microsoft\Edge\Application\msedge.exe" }

$result = [ordered]@{
  os                = "$($osInfo.Caption) ($($osInfo.Version))"
  arch              = $env:PROCESSOR_ARCHITECTURE
  powershellVersion = $PSVersionTable.PSVersion.ToString()
  rustc             = Get-CmdVersion 'rustc' @('--version')
  cargo             = Get-CmdVersion 'cargo' @('--version')
  msvcCl            = [bool](Get-Command 'cl.exe' -ErrorAction SilentlyContinue)
  webView2Version   = $wv2Ver
  chromeInstalled   = (Test-Path $chromeExe)
  edgeInstalled     = (Test-Path $edgeExe)
  localAppData      = $env:LOCALAPPDATA
  freeDiskGb        = [math]::Round($sysDrive.Free / 1GB, 2)
}

Write-Output ($result | ConvertTo-Json -Depth 3)

