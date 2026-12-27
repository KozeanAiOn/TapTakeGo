param(
  [switch]$KeepTray,
  [switch]$Quiet
)

$ErrorActionPreference = "SilentlyContinue"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$LogsDir = Join-Path $RepoRoot "logs"

$stopped = New-Object System.Collections.Generic.List[string]

function Stop-ByPidFile([string]$PidFile, [string]$Label) {
  if (-not (Test-Path $PidFile)) { return }
  $raw = (Get-Content $PidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
  Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
  if ($raw -and ($raw.Trim() -match '^\d+$')) {
    $targetPid = [int]$raw.Trim()
    if ($targetPid -eq $PID) { return }
    $proc = Get-Process -Id $targetPid -ErrorAction SilentlyContinue
    if ($proc) {
      Stop-Process -Id $targetPid -Force -ErrorAction SilentlyContinue
      $stopped.Add("$Label (PID $targetPid)")
    }
  }
}

# 1. Stop tracked PIDs first
Stop-ByPidFile (Join-Path $LogsDir "camera_ai.pid") "Camera AI"
Stop-ByPidFile (Join-Path $LogsDir "server.pid") "Local Server"
if (-not $KeepTray) {
  Stop-ByPidFile (Join-Path $LogsDir "tray.pid") "Tray Icon"
}

# 2. Catch any untracked TapTakeGo background Camera AI / Local Node Server / Tray processes
$wmiProcs = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue
foreach ($p in $wmiProcs) {
  if ($p.ProcessId -eq $PID) { continue }
  $cmd = [string]$p.CommandLine
  if (-not $cmd) { continue }

  if ($p.Name -match '^pythonw?\.exe$' -and $cmd -like '*camera_ai_service.py*') {
    Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
    $stopped.Add("Camera AI (PID $($p.ProcessId))")
  } elseif ($p.Name -eq 'node.exe' -and $cmd -like '*TapTakeGo*' -and $cmd -like '*index.js*') {
    Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
    $stopped.Add("Local Server (PID $($p.ProcessId))")
  } elseif (-not $KeepTray -and $p.Name -match '^powershell\.exe$' -and $cmd -like '*tray-controller.ps1*') {
    Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
    $stopped.Add("Tray Icon (PID $($p.ProcessId))")
  }
}

if (-not $Quiet) {
  if ($stopped.Count -gt 0) {
    Write-Host "[OK] Da tat cac tien trinh Tap Take Go:" -ForegroundColor Green
    foreach ($item in ($stopped | Select-Object -Unique)) {
      Write-Host "  - $item" -ForegroundColor Gray
    }
  } else {
    Write-Host "[INFO] Khong co tien trinh Tap Take Go nao dang chay ngam." -ForegroundColor Yellow
  }
}
