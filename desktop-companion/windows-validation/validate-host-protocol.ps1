param(
  [string]$ExePath = ''
)

$ErrorActionPreference = 'Stop'
if ([string]::IsNullOrWhiteSpace($ExePath)) {
  $RepoRoot = Resolve-Path (Join-Path $PSScriptRoot '..\..')
  $ExePath = Join-Path $RepoRoot 'desktop-companion\src-tauri\target\release\focusflow-wellbeing-companion.exe'
}
if (-not (Test-Path $ExePath)) { throw "Missing native host exe: $ExePath" }

$TempDir = Join-Path $env:TEMP ("ff-phase9-proto-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $TempDir -Force | Out-Null
$DbPath = Join-Path $TempDir 'test-companion.db'

try {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $ExePath
  $psi.Arguments = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop/'
  $psi.UseShellExecute = $false
  $psi.RedirectStandardInput = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.EnvironmentVariables['FOCUSFLOW_DB_PATH'] = $DbPath
  $psi.EnvironmentVariables['FOCUSFLOW_ALLOWED_EXT_IDS'] = 'abcdefghijklmnopabcdefghijklmnop'

  $proc = [System.Diagnostics.Process]::Start($psi)
  $inStream = $proc.StandardInput.BaseStream
  $outStream = $proc.StandardOutput.BaseStream

  function Send-Frame([string]$json) {
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
    $len = [BitConverter]::GetBytes([uint32]$bytes.Length)
    $inStream.Write($len, 0, 4)
    $inStream.Write($bytes, 0, $bytes.Length)
    $inStream.Flush()
  }

  function Read-Frame() {
    $lenBuf = New-Object byte[] 4
    $read = $outStream.Read($lenBuf, 0, 4)
    if ($read -ne 4) { throw "Expected 4-byte frame header, got $read" }
    $len = [BitConverter]::ToUInt32($lenBuf, 0)
    $buf = New-Object byte[] $len
    $offset = 0
    while ($offset -lt $len) {
      $r = $outStream.Read($buf, $offset, $len - $offset)
      if ($r -le 0) { throw 'Unexpected EOF reading frame body' }
      $offset += $r
    }
    return ([System.Text.Encoding]::UTF8.GetString($buf) | ConvertFrom-Json)
  }

  Send-Frame '{"protocol":"ff-wb-2.0","msg_type":"ping","message_id":"win_p1","browser_profile_id":"default","platform":"edge","payload":{}}'
  $r1 = Read-Frame
  if (-not $r1.ok -or $r1.msg_type -ne 'pong') { throw "Ping failed: $($r1 | ConvertTo-Json -Compress)" }

  $utf8Note = "Study " + [char]0x65E5 + [char]0x672C + [char]0x8A9E + " " + [char]::ConvertFromUtf32(0x1F680) + "`nline2"
  $utf8Ev = @{
    protocol = 'ff-wb-2.0'
    msg_type = 'wellbeing_event'
    message_id = 'win_e1'
    browser_profile_id = 'default'
    platform = 'edge'
    payload = @{
      event_id = 'win_synth_1'
      device_id = 'win_dev'
      domain = 'docs.rs'
      duration_seconds = 45
      note = $utf8Note
    }
  } | ConvertTo-Json -Compress -Depth 4
  Send-Frame $utf8Ev
  $r2 = Read-Frame
  if (-not $r2.ok -or -not $r2.persisted -or $r2.duplicate) { throw "Event insert failed: $($r2 | ConvertTo-Json -Compress)" }

  Send-Frame $utf8Ev
  $r3 = Read-Frame
  if (-not $r3.ok -or -not $r3.duplicate) { throw "Duplicate replay failed: $($r3 | ConvertTo-Json -Compress)" }

  Send-Frame '{"protocol":"ff-wb-2.0","msg_type":"wellbeing_event","message_id":"win_bad1","browser_profile_id":"default","platform":"edge","payload":{"fullUrl":"https://secret"}}'
  $r4 = Read-Frame
  if ($r4.ok -or $r4.error -ne 'FORBIDDEN_PAYLOAD_FIELD') { throw "Forbidden key check failed: $($r4 | ConvertTo-Json -Compress)" }

  $inStream.Close()
  $proc.WaitForExit(5000) | Out-Null
  if ($proc.ExitCode -ne 0) { throw "Expected clean exit 0, got $($proc.ExitCode)" }

  Write-Output (@{ ok = $true; framesVerified = 4; dbCreated = (Test-Path $DbPath) } | ConvertTo-Json -Compress)
} finally {
  Remove-Item -Path $TempDir -Recurse -Force -ErrorAction SilentlyContinue
}

