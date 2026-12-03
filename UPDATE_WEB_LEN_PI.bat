@echo off
title Cap nhat Web Tap Take Go len Raspberry Pi
color 0b
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\update-pi.ps1"
echo.
pause
