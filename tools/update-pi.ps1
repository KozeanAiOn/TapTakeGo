param(
  [string]$PiUser = "taptakego",
  [string]$CommitMessage = ""
)

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
Set-Location $RepoRoot

Write-Host "========================================================" -ForegroundColor Cyan
Write-Host "  TAP TAKE GO - DAY CODE & CAP NHAT WEB LEN RASPBERRY PI" -ForegroundColor Cyan
Write-Host "========================================================" -ForegroundColor Cyan
Write-Host ""

# 1. Commit & push changes from Laptop (protect live Pi store.json by skipping local store.json)
Write-Host "[1/3] Kiem tra & day code tu Laptop len GitHub..." -ForegroundColor Yellow
git add -A
git reset -q HEAD -- server/data/store.json 2>$null

$staged = git diff --cached --name-only
if ($staged) {
  if ([string]::IsNullOrWhiteSpace($CommitMessage)) {
    $CommitMessage = Read-Host "Nhap ghi chu commit (nhan Enter de dung mac dinh)"
    if ([string]::IsNullOrWhiteSpace($CommitMessage)) {
      $CommitMessage = "Cap nhat web Tap Take Go ($(Get-Date -Format 'dd/MM HH:mm'))"
    }
  }
  git commit -m $CommitMessage
  if ($LASTEXITCODE -ne 0) { throw "Git commit that bai!" }
} else {
  Write-Host "-> Khong co thay doi code moi tren Laptop (chi kiem tra push)." -ForegroundColor DarkGray
}

git push origin main
if ($LASTEXITCODE -ne 0) { throw "Git push len GitHub that bai!" }
Write-Host "[OK] Da dong bo len GitHub." -ForegroundColor Green
Write-Host ""

# 2. Resolve Raspberry Pi address (Tailscale first, then mDNS, then LAN)
Write-Host "[2/3] Dang tim Raspberry Pi ($PiUser)..." -ForegroundColor Yellow
$candidates = @("100.120.228.72", "taptakego", "taptakego.local", "192.168.1.184")
$piHost = $null
foreach ($c in $candidates) {
  try {
    $tcp = New-Object System.Net.Sockets.TcpClient
    $ar = $tcp.BeginConnect($c, 22, $null, $null)
    $ok = $ar.AsyncWaitHandle.WaitOne(1200, $false)
    if ($ok -and $tcp.Connected) {
      $tcp.Close()
      $piHost = $c
      break
    }
    $tcp.Close()
  } catch {}
}

if (-not $piHost) {
  throw "Khong ket noi duoc SSH (port 22) toi Raspberry Pi. Hay kiem tra Pi da bat va ket noi Tailscale/Wi-Fi chua."
}
Write-Host "[OK] Tim thay Pi tai: $piHost" -ForegroundColor Green
Write-Host ""

# 3. Run remote update on Pi (preserve Pi store.json, pull, build, pm2 restart & wait for health)
Write-Host "[3/3] Dang cap nhat Web tren Raspberry Pi..." -ForegroundColor Yellow
$remoteCmd = "cd ~/TapTakeGo && cp server/data/store.json /tmp/store_backup.json && git fetch origin main && git reset --hard origin/main && mv /tmp/store_backup.json server/data/store.json && cd ~/TapTakeGo/server && npm install && cd ~/TapTakeGo/client && npm install && npm run build && pm2 restart taptakego && (ok=0; for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do sleep 1; if curl -fsS http://127.0.0.1:5000/api/health; then echo ''; ok=1; break; fi; done; [ `$ok -eq 1 ])"
ssh -t "${PiUser}@${piHost}" $remoteCmd
if ($LASTEXITCODE -ne 0) {
  throw "Cap nhat tren Raspberry Pi gap loi (Exit code $LASTEXITCODE)."
}

Write-Host ""
Write-Host "========================================================" -ForegroundColor Green
Write-Host "  [THANH CONG] Web tren Raspberry Pi da duoc cap nhat!" -ForegroundColor Green
Write-Host "  Truy cap: https://taptakego.tail9f43b5.ts.net" -ForegroundColor Green
Write-Host "========================================================" -ForegroundColor Green
