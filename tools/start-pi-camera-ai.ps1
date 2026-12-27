param(
  [string]$PiWebUrl = "https://taptakego.tail9f43b5.ts.net",
  [int]$AiPort = 5001,
  [string]$ShelfCam = "auto",
  [string]$PersonCam = "auto",
  [string]$DeviceKey = $env:TTG_DEVICE_API_KEY,
  [switch]$NoOpenBrowser,
  [switch]$SkipTray
)

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$PythonExe = Join-Path $RepoRoot "ai\.venv\Scripts\python.exe"
$AiScript = Join-Path $RepoRoot "server\scripts\camera_ai_service.py"
$TrayScript = Join-Path $PSScriptRoot "tray-controller.ps1"
$LogsDir = Join-Path $RepoRoot "logs"
if (-not (Test-Path $LogsDir)) {
  New-Item -ItemType Directory -Path $LogsDir -Force | Out-Null
}

Write-Host "========================================================" -ForegroundColor Cyan
Write-Host "  DUNG WEB TREN PI + CAMERA AI GPU CHAY NGAM (AN CUA SO)" -ForegroundColor Cyan
Write-Host "========================================================" -ForegroundColor Cyan

# 1. Start Camera AI HIDDEN on Laptop GPU if not already responding
$aiRunning = $false
try {
  $st = Invoke-RestMethod -Uri "http://127.0.0.1:${AiPort}/api/status" -TimeoutSec 2
  if ($st) { $aiRunning = $true }
} catch {}

if (-not $aiRunning) {
  if (-not (Test-Path $PythonExe)) {
    Write-Host "[CHU Y] Khong tim thay $PythonExe. Chi mo giao dien Web Pi..." -ForegroundColor Yellow
  } else {
    Write-Host "[1/3] Dang khoi dong Camera AI ngam (RTX GPU) tai cong $AiPort..." -ForegroundColor Yellow
    $argList = @(
      "-u",
      "`"$AiScript`"",
      "--port", "$AiPort",
      "--source", "$ShelfCam",
      "--dual-cam",
      "--person-source", "$PersonCam"
    )
    $aiOutLog = Join-Path $LogsDir "camera_ai.log"
    $aiErrLog = Join-Path $LogsDir "camera_ai.err.log"
    $aiProc = Start-Process -FilePath $PythonExe `
      -ArgumentList $argList `
      -WorkingDirectory (Split-Path $AiScript) `
      -WindowStyle Hidden `
      -RedirectStandardOutput $aiOutLog `
      -RedirectStandardError $aiErrLog `
      -PassThru
    Set-Content -Path (Join-Path $LogsDir "camera_ai.pid") -Value "$($aiProc.Id)" -Encoding ASCII

    for ($i = 0; $i -lt 20; $i++) {
      Start-Sleep -Milliseconds 700
      try {
        $st = Invoke-RestMethod -Uri "http://127.0.0.1:${AiPort}/api/status" -TimeoutSec 2
        if ($st) { $aiRunning = $true; break }
      } catch {}
    }
    if ($aiRunning) {
      Write-Host "[OK] Camera AI dang chay ngam (PID $($aiProc.Id)). Log: logs\camera_ai.log" -ForegroundColor Green
    } else {
      Write-Host "[CHU Y] Camera AI dang khoi dong nen (kiem tra logs\camera_ai.log neu chua len)." -ForegroundColor Yellow
    }
  }
} else {
  Write-Host "[OK] Camera AI tren Laptop da dang chay o cong $AiPort." -ForegroundColor Green
}

# 2. Register Laptop's Tailscale IP with Raspberry Pi Web Server
$tailscaleExe = "D:\Tailscale\App\tailscale.exe"
$laptopIp = $null
if (Test-Path $tailscaleExe) {
  try {
    $laptopIp = (& $tailscaleExe ip -4 2>$null | Select-Object -First 1).Trim()
  } catch {}
}
if (-not $laptopIp) {
  $laptopIp = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -like "100.*" -or $_.IPAddress -like "192.168.*" } | Select-Object -First 1 -ExpandProperty IPAddress)
}

if ($laptopIp) {
  Write-Host "[2/3] Dang lien ket Camera AI ($laptopIp`:$AiPort) voi Web Raspberry Pi..." -ForegroundColor Yellow
  try {
    $body = @{ host = $laptopIp; port = $AiPort } | ConvertTo-Json
    $headers = @{}
    if ($DeviceKey) { $headers["X-Device-Key"] = $DeviceKey }
    $res = Invoke-RestMethod -Method POST -Uri "$PiWebUrl/api/ai/remote-host" -Headers $headers -Body $body -ContentType "application/json" -TimeoutSec 6
    Write-Host "[OK] Pi da ket noi Camera AI: host=$($res.host):$($res.port) (online=$($res.running))" -ForegroundColor Green
  } catch {
    Write-Host "[CHU Y] Chua lien ket duoc remote-host toi Pi: $($_.Exception.Message)" -ForegroundColor Yellow
  }
}

# 3. Launch System Tray Icon (green "T" near clock) so user can open Kiosk/Camera or Stop anytime
if (-not $SkipTray -and (Test-Path $TrayScript)) {
  Start-Process -FilePath "powershell.exe" `
    -ArgumentList @("-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-STA", "-File", "`"$TrayScript`"", "-Mode", "pi", "-WebUrl", "`"$PiWebUrl`"", "-AiPort", "$AiPort") `
    -WindowStyle Hidden
}

# 4. Open only 1 clean Web Portal tab (Kiosk & Camera window are 1 click away in Tray Icon)
if (-not $NoOpenBrowser) {
  Write-Host "[3/3] Dang mo Web Quan Tri (Kiosk & Cua so Camera mo nhanh o bieu tuong T goc phai)..." -ForegroundColor Yellow
  Start-Process "$PiWebUrl"
}
Write-Host "[XONG] He thong da chay ngam! Bieu tuong chu T xanh o goc duoi phai (hoac TAT_HE_THONG.bat) de tat." -ForegroundColor Green
