param(
  [string]$Port = "COM3",
  [string]$ServerUrl = "https://taptakego.tail9f43b5.ts.net/api/gate/scan",
  [int]$BaudRate = 115200,
  [string]$DeviceKey = $env:TTG_DEVICE_API_KEY
)

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Write-Host "=============================================================" -ForegroundColor Cyan
Write-Host "  CAU NOI USB RFID -> TAP TAKE GO ($Port)" -ForegroundColor Cyan
Write-Host "=============================================================" -ForegroundColor Cyan
Write-Host "  Cong Serial : $Port ($BaudRate baud)"
Write-Host "  Server API  : $ServerUrl"
Write-Host "  (Nhan Ctrl + C de dung va giai phong cong COM)" -ForegroundColor DarkGray
Write-Host ""

$availablePorts = [System.IO.Ports.SerialPort]::GetPortNames()
if ($availablePorts -notcontains $Port) {
  Write-Host "[!] Khong tim thay $Port. Cac cong hien co: $($availablePorts -join ', ')" -ForegroundColor Yellow
  if ($availablePorts.Count -eq 0) { exit 1 }
}

$serial = New-Object System.IO.Ports.SerialPort($Port, $BaudRate, [System.IO.Ports.Parity]::None, 8, [System.IO.Ports.StopBits]::One)
$serial.NewLine = "`n"
$serial.ReadTimeout = 500
$serial.DtrEnable = $false
$serial.RtsEnable = $false

try {
  $serial.Open()
  Write-Host "[OK] Da mo cong $Port. Dang cho quet the RFID tu ESP32..." -ForegroundColor Green

  while ($true) {
    try {
      $line = $serial.ReadLine().Trim()
    } catch [System.TimeoutException] {
      continue
    }

    if (-not $line) { continue }
    $uid = $null
    if ($line.StartsWith("{") -and $line.EndsWith("}")) {
      try {
        $data = $line | ConvertFrom-Json
        if ($data.uid) { $uid = [string]$data.uid }
        else { Write-Host "[ESP32] $line" -ForegroundColor DarkGray }
      } catch {}
    } elseif ($line -match "^[0-9A-Fa-f\s:-]{8,24}$") {
      $uid = $line
    }

    if ($uid) {
      Write-Host "[RFID] Nhan the: $uid -> Gui len server..." -ForegroundColor Cyan
      try {
        $body = @{ uid = $uid; source = "USB_RFID_BRIDGE" } | ConvertTo-Json -Compress
        $headers = @{}
        if ($DeviceKey) { $headers["X-Device-Key"] = $DeviceKey }
        $resp = Invoke-RestMethod -Uri $ServerUrl -Method Post -Headers $headers -ContentType "application/json" -Body $body -TimeoutSec 5
        Write-Host "[SERVER] $($resp.notice -or $resp.message -or 'OK')" -ForegroundColor Green
      } catch {
        Write-Host "[CANH BAO] $($_.Exception.Message)" -ForegroundColor Yellow
      }
    }
  }
} finally {
  if ($serial.IsOpen) { $serial.Close() }
}
