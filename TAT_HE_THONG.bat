@echo off
title Tat He Thong Tap Take Go
cd /d "%~dp0"
echo Dang tat toan bo Camera AI, Server cuc bo va bieu tuong chay ngam...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\stop-system.ps1"
timeout /t 2 /nobreak >nul
