param(
  [string]$PiWebUrl = "https://taptakego.tail9f43b5.ts.net",
  [int]$AiPort = 5001,
  [string]$ShelfCam = "auto",
  [string]$PersonCam = "auto",
  [string]$DeviceKey = $env:TTG_DEVICE_API_KEY
)

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$PythonExe = Join-Path $RepoRoot "ai\.venv\Scripts\python.exe"
$AiScript = Join-Path $RepoRoot "server\scripts\camera_ai_service.py"

Write-Host "========================================================" -ForegroundColor Cyan
Write-Host "  DUNG WEB TREN PI + CAMERA AI GPU TREN LAPTOP" -ForegroundColor Cyan
Write-Host "========================================================" -ForegroundColor Cyan

# 1. Start Camera AI locally on Laptop GPU if not already responding
$aiRunning = $false
try {
  $st = Invoke-RestMethod -Uri "http://127.0.0.1:${AiPort}/api/status" -TimeoutSec 2
  if ($st) { $aiRunning = $true }
} catch {}

if (-not $aiRunning) {
  if (-not (Test-Path $PythonExe)) {
    Write-Host "[CHU Y] Khong tim thay $PythonExe. Chi mo giao dien Web Pi..." -ForegroundColor Yellow
  } else {
    Write-Host "[1/3] Dang khoi dong Camera AI (RTX GPU) tai cong $AiPort..." -ForegroundColor Yellow
    $argList = @(
      "`"$AiScript`"",
      "--port", "$AiPort",
      "--source", "$ShelfCam",
      "--dual-cam",
      "--person-source", "$PersonCam"
    )
    Start-Process -FilePath $PythonExe -ArgumentList $argList -WorkingDirectory (Split-Path $AiScript)
    for ($i = 0; $i -lt 15; $i++) {
      Start-Sleep -Milliseconds 700
      try {
        $st = Invoke-RestMethod -Uri "http://127.0.0.1:${AiPort}/api/status" -TimeoutSec 2
        if ($st) { $aiRunning = $true; break }
      } catch {}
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
    Write-Host "[CHU Y] Chua lien ket duoc remote-host toi Pi (co the Pi chua cap nhat code moi): $($_.Exception.Message)" -ForegroundColor Yellow
  }
}

# 3. Open Web Portal & Exit Kiosk on Pi
Write-Host "[3/3] Dang mo Web Quan Tri & Man Hinh Cua Ra (Kiosk)..." -ForegroundColor Yellow
Start-Process "$PiWebUrl"
Start-Process "$PiWebUrl/kiosk"
Write-Host "[XONG] Da san sang!" -ForegroundColor Green
