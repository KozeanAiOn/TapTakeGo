param(
  [string]$Mode = "pi",
  [string]$WebUrl = "https://taptakego.tail9f43b5.ts.net",
  [int]$AiPort = 5001
)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$LogsDir = Join-Path $RepoRoot "logs"
if (-not (Test-Path $LogsDir)) {
  New-Item -ItemType Directory -Path $LogsDir -Force | Out-Null
}

# Replace any previously running tray instance so there is only 1 tray icon
$trayPidFile = Join-Path $LogsDir "tray.pid"
if (Test-Path $trayPidFile) {
  $oldRaw = (Get-Content $trayPidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
  if ($oldRaw -and ($oldRaw.Trim() -match '^\d+$')) {
    $oldPid = [int]$oldRaw.Trim()
    if ($oldPid -ne $PID) {
      Stop-Process -Id $oldPid -Force -ErrorAction SilentlyContinue
      Start-Sleep -Milliseconds 150
    }
  }
}
Set-Content -Path $trayPidFile -Value "$PID" -Encoding ASCII

# Draw a crisp 32x32 green circle badge with white "T"
function New-TrayIcon {
  $bmp = New-Object System.Drawing.Bitmap 32, 32
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.Clear([System.Drawing.Color]::Transparent)
  $bgBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 16, 185, 129))
  $g.FillEllipse($bgBrush, 1, 1, 30, 30)
  $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(255, 255, 255, 255)), 2
  $g.DrawEllipse($pen, 2, 2, 28, 28)
  $font = New-Object System.Drawing.Font ("Segoe UI", 16, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  $textBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)
  $sf = New-Object System.Drawing.StringFormat
  $sf.Alignment = [System.Drawing.StringAlignment]::Center
  $sf.LineAlignment = [System.Drawing.StringAlignment]::Center
  $rect = New-Object System.Drawing.RectangleF (0, 1, 32, 31)
  $g.DrawString("T", $font, $textBrush, $rect, $sf)
  $g.Dispose()
  $bgBrush.Dispose()
  $pen.Dispose()
  $font.Dispose()
  $textBrush.Dispose()
  $sf.Dispose()
  $hIcon = $bmp.GetHicon()
  $icon = [System.Drawing.Icon]::FromHandle($hIcon)
  return @{ Icon = $icon; Bitmap = $bmp }
}

$iconObj = New-TrayIcon
$notifyIcon = New-Object System.Windows.Forms.NotifyIcon
$notifyIcon.Icon = $iconObj.Icon
$modeLabel = if ($Mode -eq "local") { "Cục bộ (localhost:5000)" } else { "Web Pi + Camera AI GPU" }
$notifyIcon.Text = "Tap Take Go - $modeLabel"
$notifyIcon.Visible = $true

$menu = New-Object System.Windows.Forms.ContextMenuStrip

$statusItem = New-Object System.Windows.Forms.ToolStripMenuItem
$statusItem.Text = "Tap Take Go ($modeLabel) — Đang chạy ngầm"
$statusItem.Enabled = $false
[void]$menu.Items.Add($statusItem)

[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))

$openWebItem = New-Object System.Windows.Forms.ToolStripMenuItem "Mở Web Quản trị"
$openWebItem.Add_Click({ Start-Process $WebUrl })
[void]$menu.Items.Add($openWebItem)

$openCamItem = New-Object System.Windows.Forms.ToolStripMenuItem "Mở Cửa sổ Camera riêng (/camera)"
$openCamItem.Add_Click({ Start-Process "$WebUrl/camera" })
[void]$menu.Items.Add($openCamItem)

$openKioskItem = New-Object System.Windows.Forms.ToolStripMenuItem "Mở Màn hình Kiosk (/kiosk)"
$openKioskItem.Add_Click({ Start-Process "$WebUrl/kiosk" })
[void]$menu.Items.Add($openKioskItem)

[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))

$restartAiItem = New-Object System.Windows.Forms.ToolStripMenuItem "Khởi động lại Camera AI"
$restartAiItem.Add_Click({
  try {
    $stopScript = Join-Path $PSScriptRoot "stop-system.ps1"
    if ($Mode -eq "pi") {
      & $stopScript -KeepTray -Quiet
      Start-Sleep -Milliseconds 500
      $startScript = Join-Path $PSScriptRoot "start-pi-camera-ai.ps1"
      Start-Process -FilePath "powershell.exe" -ArgumentList @("-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", "`"$startScript`"", "-NoOpenBrowser", "-SkipTray") -WindowStyle Hidden
      $notifyIcon.ShowBalloonTip(2500, "Tap Take Go", "Đang khởi động lại Camera AI ngầm...", [System.Windows.Forms.ToolTipIcon]::Info)
    } else {
      Start-Process "$WebUrl"
    }
  } catch {}
})
[void]$menu.Items.Add($restartAiItem)

$openLogItem = New-Object System.Windows.Forms.ToolStripMenuItem "Xem log Camera AI / Server"
$openLogItem.Add_Click({
  $camLog = Join-Path $LogsDir "camera_ai.log"
  $srvLog = Join-Path $LogsDir "server.log"
  if (Test-Path $camLog) { Start-Process "notepad.exe" "`"$camLog`"" }
  elseif (Test-Path $srvLog) { Start-Process "notepad.exe" "`"$srvLog`"" }
  else { Start-Process "explorer.exe" "`"$LogsDir`"" }
})
[void]$menu.Items.Add($openLogItem)

[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))

$stopAllItem = New-Object System.Windows.Forms.ToolStripMenuItem "Tắt toàn bộ Tap Take Go & Thoát"
$stopAllItem.ForeColor = [System.Drawing.Color]::DarkRed
$stopAllItem.Add_Click({
  try {
    $stopScript = Join-Path $PSScriptRoot "stop-system.ps1"
    & $stopScript -KeepTray -Quiet
  } catch {}
  $notifyIcon.Visible = $false
  $notifyIcon.Dispose()
  if (Test-Path $trayPidFile) { Remove-Item $trayPidFile -Force -ErrorAction SilentlyContinue }
  [System.Windows.Forms.Application]::Exit()
})
[void]$menu.Items.Add($stopAllItem)

$notifyIcon.ContextMenuStrip = $menu

# Also open menu on Left-Click so user never struggles to find right-click
$notifyIcon.Add_MouseUp({
  param($sender, $e)
  if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) {
    $mi = [System.Windows.Forms.NotifyIcon].GetMethod("ShowContextMenu", [System.Reflection.BindingFlags]::Instance -bor [System.Reflection.BindingFlags]::NonPublic)
    if ($mi) { $mi.Invoke($notifyIcon, $null) }
  }
})

# Show one concise startup balloon tip pointing to the system tray icon
$notifyIcon.ShowBalloonTip(
  3500,
  "Tap Take Go đang chạy ngầm",
  "Bấm vào biểu tượng chữ T màu xanh ở góc dưới phải (cạnh đồng hồ) để mở Web/Camera hoặc Tắt hệ thống.",
  [System.Windows.Forms.ToolTipIcon]::Info
)

# Refresh Camera AI status periodically in menu header
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 5000
$timer.Add_Tick({
  try {
    $st = Invoke-RestMethod -Uri "http://127.0.0.1:${AiPort}/api/status" -TimeoutSec 1
    if ($st -and $st.running) {
      $fpsVal = [math]::Round([double]$st.fps, 1)
      $statusItem.Text = "Camera AI: Đang chạy ($fpsVal FPS) | $modeLabel"
      return
    }
    if ($st -and $st.service_online) {
      $statusItem.Text = "Camera AI: Đã tắt camera (chờ bật lại trên Web)"
      return
    }
  } catch {}
  if ($Mode -eq "local") {
    $statusItem.Text = "Server cục bộ: Đang chạy (localhost:5000)"
  } else {
    $statusItem.Text = "Camera AI: Đang khởi động / Tạm dừng"
  }
})
$timer.Start()

[System.Windows.Forms.Application]::Run()

$timer.Stop()
$timer.Dispose()
$notifyIcon.Visible = $false
$notifyIcon.Dispose()
$iconObj.Bitmap.Dispose()
if (Test-Path $trayPidFile) { Remove-Item $trayPidFile -Force -ErrorAction SilentlyContinue }
