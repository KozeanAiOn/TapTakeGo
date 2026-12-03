param([string]$PiUser = "taptakego")

$ErrorActionPreference = "Stop"
$sshDir = Join-Path $env:USERPROFILE ".ssh"
$keyPath = Join-Path $sshDir "id_ed25519"

if (-not (Test-Path $sshDir)) { New-Item -ItemType Directory -Path $sshDir | Out-Null }
if (-not (Test-Path "$keyPath.pub")) {
  Write-Host "Dang tao SSH key moi tai $keyPath..." -ForegroundColor Yellow
  ssh-keygen -t ed25519 -f $keyPath -N '""'
}

$pubKey = (Get-Content "$keyPath.pub" -Raw).Trim()
$candidates = @("100.120.228.72", "taptakego", "taptakego.local", "192.168.1.184")
$piHost = $null
foreach ($c in $candidates) {
  try {
    $tcp = New-Object System.Net.Sockets.TcpClient
    $ar = $tcp.BeginConnect($c, 22, $null, $null)
    if ($ar.AsyncWaitHandle.WaitOne(1200, $false) -and $tcp.Connected) {
      $tcp.Close(); $piHost = $c; break
    }
    $tcp.Close()
  } catch {}
}

if (-not $piHost) { throw "Khong tim thay Raspberry Pi qua SSH!" }

Write-Host "Dang gui SSH Public Key sang ${PiUser}@${piHost} (nhap mat khau Pi 1 lan nay thoi)..." -ForegroundColor Cyan
$cmd = "mkdir -p ~/.ssh && chmod 700 ~/.ssh && grep -qxF '$pubKey' ~/.ssh/authorized_keys 2>/dev/null || echo '$pubKey' >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys && echo 'SSH_KEY_INSTALLED_OK'"
ssh -t "${PiUser}@${piHost}" $cmd
