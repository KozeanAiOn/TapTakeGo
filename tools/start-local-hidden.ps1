param(
  [int]$Port = 5000,
  [switch]$NoOpenBrowser,
  [switch]$SkipTray
)

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$ServerDir = Join-Path $RepoRoot "server"
$TrayScript = Join-Path $PSScriptRoot "tray-controller.ps1"
$LogsDir = Join-Path $RepoRoot "logs"
if (-not (Test-Path $LogsDir)) {
  New-Item -ItemType Directory -Path $LogsDir -Force | Out-Null
}

$WebUrl = "http://localhost:$Port"

Write-Host "========================================================" -ForegroundColor Cyan
Write-Host "  KHOI DONG TAP TAKE GO CUC BO CHAY NGAM (AN CUA SO)" -ForegroundColor Cyan
Write-Host "========================================================" -ForegroundColor Cyan

# Check if already running on port 5000
$running = $false
try {
  $h = Invoke-RestMethod -Uri "http://127.0.0.1:${Port}/api/health" -TimeoutSec 2
  if ($h) { $running = $true }
} catch {}

if (-not $running) {
  $srvOut = Join-Path $LogsDir "server.log"
  $srvErr = Join-Path $LogsDir "server.err.log"
  Write-Host "[1/2] Dang khoi dong Web Server + MQTT Broker ngam o cong $Port..." -ForegroundColor Yellow
  $proc = Start-Process -FilePath "node.exe" `
    -ArgumentList @("src/index.js") `
    -WorkingDirectory $ServerDir `
    -WindowStyle Hidden `
    -RedirectStandardOutput $srvOut `
    -RedirectStandardError $srvErr `
    -PassThru
  Set-Content -Path (Join-Path $LogsDir "server.pid") -Value "$($proc.Id)" -Encoding ASCII

  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 500
    try {
      $h = Invoke-RestMethod -Uri "http://127.0.0.1:${Port}/api/health" -TimeoutSec 2
      if ($h) { $running = $true; break }
    } catch {}
  }
  if ($running) {
    Write-Host "[OK] Server cuc bo dang chay ngam (PID $($proc.Id)). Log: logs\server.log" -ForegroundColor Green
  } else {
    Write-Host "[CHU Y] Server dang khoi dong nen (xem logs\server.log neu can)." -ForegroundColor Yellow
  }
} else {
  Write-Host "[OK] Server cuc bo da dang chay tai $WebUrl." -ForegroundColor Green
}

if (-not $SkipTray -and (Test-Path $TrayScript)) {
  Start-Process -FilePath "powershell.exe" `
    -ArgumentList @("-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-STA", "-File", "`"$TrayScript`"", "-Mode", "local", "-WebUrl", "`"$WebUrl`"", "-AiPort", "5001") `
    -WindowStyle Hidden
}

if (-not $NoOpenBrowser) {
  Write-Host "[2/2] Dang mo Web tai $WebUrl ..." -ForegroundColor Yellow
  Start-Process "$WebUrl"
}
Write-Host "[XONG] He thong da chay ngam! Bieu tuong chu T xanh o goc duoi phai (hoac TAT_HE_THONG.bat) de tat." -ForegroundColor Green
