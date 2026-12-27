@echo off
title Tap Take Go - Smart Retailing Store
cd /d "%~dp0"

echo ========================================================
echo       TAP TAKE GO - SMART RETAILING STORE
echo ========================================================
echo   Chon che do hoat dong:
echo.
echo   [1] Dung Web Raspberry Pi (24/7) + Camera AI chay ngam (an cua so)
echo   [2] Day code moi tu Laptop ^& Cap nhat Web len Raspberry Pi
echo   [3] Chay toan bo Cuc Bo tren Laptop chay ngam (localhost:5000)
echo   [4] Cai dang nhap SSH khong mat khau cho Pi (chi lam 1 lan)
echo   [5] Tat toan bo Camera AI / Server dang chay ngam
echo ========================================================
set "CHOICE="
set /p CHOICE="Nhap so (1/2/3/4/5, nhan Enter de chon mac dinh [1]): "
if "%CHOICE%"=="" set CHOICE=1

if "%CHOICE%"=="1" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\start-pi-camera-ai.ps1"
    timeout /t 2 /nobreak >nul
    exit /b 0
)

if "%CHOICE%"=="2" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\update-pi.ps1"
    pause
    exit /b 0
)

if "%CHOICE%"=="3" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\start-local-hidden.ps1"
    timeout /t 2 /nobreak >nul
    exit /b 0
)

if "%CHOICE%"=="4" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\setup-pi-ssh-key.ps1"
    pause
    exit /b 0
)

if "%CHOICE%"=="5" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\stop-system.ps1"
    timeout /t 2 /nobreak >nul
    exit /b 0
)

echo Lua chon khong hop le!
pause
