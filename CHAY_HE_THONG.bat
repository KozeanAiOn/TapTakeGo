@echo off
title Tap Take Go - Smart Retailing Store
cd /d "%~dp0"

echo ========================================================
echo       TAP TAKE GO - SMART RETAILING STORE
echo ========================================================
echo   Chon che do hoat dong:
echo.
echo   [1] Dung Web Raspberry Pi (24/7) + Camera AI GPU (Laptop)
echo   [2] Day code moi tu Laptop ^& Cap nhat Web len Raspberry Pi
echo   [3] Chay toan bo Cuc Bo tren Laptop (localhost:5000)
echo   [4] Cai dang nhap SSH khong mat khau cho Pi (chi lam 1 lan)
echo ========================================================
set "CHOICE="
set /p CHOICE="Nhap so (1/2/3/4, nhan Enter de chon mac dinh [1]): "
if "%CHOICE%"=="" set CHOICE=1

if "%CHOICE%"=="1" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\start-pi-camera-ai.ps1"
    pause
    exit /b 0
)

if "%CHOICE%"=="2" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\update-pi.ps1"
    pause
    exit /b 0
)

if "%CHOICE%"=="4" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\setup-pi-ssh-key.ps1"
    pause
    exit /b 0
)

:: Che do [3]: Chay Cuc Bo tren Laptop
echo.
echo Dang khoi dong may chu Web, MQTT Broker va API tren Laptop...
echo Trinh duyet se tu dong mo Web & Man Hinh Cua Ra (/kiosk) sau vai giay.
echo.
cd /d "%~dp0\server"
start http://localhost:5000
start http://localhost:5000/kiosk
node src/index.js
pause
